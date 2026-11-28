import { isDesktop } from '../api/client';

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
