import { invoke } from '@tauri-apps/api/core';
import { isDesktop, session } from '../api/client';

/** No app de desktop, links externos abrem no navegador do sistema. */
export function openLinksExternally() {
  if (!isDesktop) return;
  const open = async (url: string) => {
    if (/^https?:\/\//i.test(url)) await (await import('@tauri-apps/plugin-opener')).openUrl(url);
  };
  document.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[target="_blank"]');
    if (!link) return;
    e.preventDefault();
    void open(link.href);
  });
  window.open = (url) => {
    void open(String(url ?? ''));
    return null;
  };
}

/**
 * Liga o servidor que vem junto do app e passa a usá-lo. Os dados ficam neste
 * computador, sem login. A porta pode mudar se a padrão estiver ocupada.
 */
export async function startLocalServer() {
  const url = await invoke<string>('start_local');
  session.server = url;
  session.local = true;
  session.token = '';
  session.owner = '';
  return url;
}

export const localDataDir = () => invoke<string>('local_data_dir');

/** Salva bytes na pasta Downloads (o WebView do desktop não baixa arquivos). */
export async function saveBytes(name: string, blob: Blob) {
  const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
  return invoke<string>('save_download_bytes', { name, contents: bytes });
}
