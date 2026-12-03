use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::Manager;

/// Porta fixa do servidor local: o endereço do MCP não muda entre uma abertura e outra.
const LOCAL_PORT: u16 = 3041;

/// Servidor local iniciado por este app (para encerrar junto) e o endereço em uso.
#[derive(Default)]
struct Local {
    child: Option<Child>,
    url: Option<String>,
}

/// Grava um arquivo de texto na pasta Downloads (o WebView não baixa arquivos sozinho).
#[tauri::command]
fn save_download(app: tauri::AppHandle, name: String, contents: String) -> Result<String, String> {
    save_bytes(&app, &name, contents.as_bytes())
}

/// Mesmo que save_download, para arquivos binários (backup, zip do Markdown).
#[tauri::command]
fn save_download_bytes(app: tauri::AppHandle, name: String, contents: Vec<u8>) -> Result<String, String> {
    save_bytes(&app, &name, &contents)
}

fn save_bytes(app: &tauri::AppHandle, name: &str, contents: &[u8]) -> Result<String, String> {
    let name = std::path::Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or("nome de arquivo inválido")?
        .to_string();
    let dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|e| e.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

/// Procura o servidor que vem junto do app: ao lado do executável (pacotes e instalador)
/// ou no caminho indicado em CADERNO_SERVER_BIN.
fn server_binary() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("CADERNO_SERVER_BIN") {
        return Some(PathBuf::from(p));
    }
    let name = if cfg!(windows) { "caderno-server.exe" } else { "caderno-server" };
    let dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let candidate = dir.join(name);
    candidate.exists().then_some(candidate)
}

/// Responde se em 127.0.0.1:port já roda um Caderno sem login (outra janela deste app).
fn is_local_caderno(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else {
        return false;
    };
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    let req = format!("GET /api/auth/status HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    if s.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut body = String::new();
    let _ = s.read_to_string(&mut body);
    body.contains("\"app\":\"caderno\"") && body.contains("\"authRequired\":false")
}

fn port_free(port: u16) -> bool {
    TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn free_port() -> Result<u16, String> {
    let l = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
    Ok(l.local_addr().map_err(|e| e.to_string())?.port())
}

/// Inicia (ou reaproveita) o servidor local e devolve o endereço dele.
#[tauri::command]
fn start_local(app: tauri::AppHandle, state: tauri::State<'_, Mutex<Local>>) -> Result<String, String> {
    let mut local = state.lock().map_err(|e| e.to_string())?;
    if let Some(url) = &local.url {
        return Ok(url.clone());
    }
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?.join("local");
    let (child, url) = launch(LOCAL_PORT, &data, server_binary)?;
    local.child = child;
    local.url = Some(url.clone());
    Ok(url)
}

/// Sobe o servidor em `port` (ou noutra porta livre, se ela estiver ocupada por outro programa)
/// com os dados em `data`. Se já houver um Caderno local na porta, reaproveita e não devolve processo.
fn launch(port: u16, data: &std::path::Path, bin: fn() -> Option<PathBuf>) -> Result<(Option<Child>, String), String> {
    let port = if port_free(port) {
        port
    } else if is_local_caderno(port) {
        // outra janela do Caderno já abriu o servidor: usa o mesmo
        return Ok((None, format!("http://127.0.0.1:{port}")));
    } else {
        free_port()?
    };

    let bin = bin().ok_or("o servidor local não veio junto com este app (caderno-server)")?;
    std::fs::create_dir_all(data).map_err(|e| format!("não foi possível criar {}: {e}", data.display()))?;
    let log = std::fs::File::create(data.join("servidor.log")).map_err(|e| e.to_string())?;
    let log_err = log.try_clone().map_err(|e| e.to_string())?;

    let mut cmd = Command::new(&bin);
    cmd.env("CADERNO_ADDR", format!("127.0.0.1:{port}"))
        .env("CADERNO_DATA", data)
        .env("CADERNO_PUBLIC_URL", format!("http://127.0.0.1:{port}"))
        .env_remove("AUTH_MANAGER_URL")
        .env_remove("CADERNO_STATIC")
        .stdin(Stdio::null())
        .stdout(log)
        .stderr(log_err);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: sem janela de console
    }
    let mut child = cmd.spawn().map_err(|e| format!("não foi possível iniciar {}: {e}", bin.display()))?;

    // espera o servidor responder; se ele cair na partida, o motivo está no log
    let started = Instant::now();
    loop {
        if is_local_caderno(port) {
            break;
        }
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("o servidor local parou ({status}); veja {}", data.join("servidor.log").display()));
        }
        if started.elapsed() > Duration::from_secs(20) {
            let _ = child.kill();
            return Err("o servidor local não respondeu em 20 segundos".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Ok((Some(child), format!("http://127.0.0.1:{port}")))
}

/// Pasta onde ficam os dados do modo local, para mostrar em Ajustes.
#[tauri::command]
fn local_data_dir(app: tauri::AppHandle) -> Result<String, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("local").display().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(Mutex::new(Local::default()))
        .invoke_handler(tauri::generate_handler![save_download, save_download_bytes, start_local, local_data_dir])
        .build(tauri::generate_context!())
        .expect("falha ao iniciar o Caderno")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                // encerra o servidor que este app iniciou
                if let Some(state) = app.try_state::<Mutex<Local>>() {
                    if let Ok(mut local) = state.lock() {
                        if let Some(mut child) = local.child.take() {
                            let _ = child.kill();
                            let _ = child.wait();
                        }
                    }
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_bin() -> Option<PathBuf> {
        std::env::var("CADERNO_TEST_SERVER").ok().map(PathBuf::from)
    }

    /// Sobe o servidor de verdade (CADERNO_TEST_SERVER aponta para o binário),
    /// reaproveita na segunda chamada e muda de porta se ela estiver ocupada por outro programa.
    #[test]
    fn launches_reuses_and_avoids_busy_port() {
        if test_bin().is_none() {
            eprintln!("CADERNO_TEST_SERVER não definido; teste pulado");
            return;
        }
        let data = std::env::temp_dir().join(format!("caderno-teste-{}", std::process::id()));
        let port = free_port().unwrap();

        let (child, url) = launch(port, &data, test_bin).unwrap();
        let mut child = child.expect("deveria iniciar um processo");
        assert_eq!(url, format!("http://127.0.0.1:{port}"));
        assert!(data.join("caderno.db").exists(), "o banco deveria estar na pasta de dados");

        let (again, url2) = launch(port, &data, test_bin).unwrap();
        assert!(again.is_none(), "deveria reaproveitar o servidor que já está rodando");
        assert_eq!(url2, url);
        child.kill().unwrap();
        child.wait().unwrap();

        // porta ocupada por outro programa: sobe em outra
        let other = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let busy = other.local_addr().unwrap().port();
        let (child, url3) = launch(busy, &data, test_bin).unwrap();
        let mut child = child.unwrap();
        assert_ne!(url3, format!("http://127.0.0.1:{busy}"));
        child.kill().unwrap();
        child.wait().unwrap();
        let _ = std::fs::remove_dir_all(&data);
    }
}
