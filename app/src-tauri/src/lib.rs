use tauri::Manager;

/// Grava um arquivo de texto na pasta Downloads (o WebView não baixa arquivos sozinho).
#[tauri::command]
fn save_download(app: tauri::AppHandle, name: String, contents: String) -> Result<String, String> {
    let name = std::path::Path::new(&name)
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

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_download])
        .run(tauri::generate_context!())
        .expect("falha ao iniciar o Caderno");
}
