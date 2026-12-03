// Barra da janela no app de desktop: a do sistema é desligada (tauri.conf.json,
// "decorations": false) e esta entra no lugar, com as bolinhas à direita.
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { isDesktop as isTauri, isMobileApp } from '../api/client';

const isDesktop = isTauri && !isMobileApp;

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isDesktop) return;
    const win = getCurrentWindow();
    const sync = () => void win.isMaximized().then(setMaximized, () => {});
    void win.isFullscreen?.().then((full) => full && setMaximized(true), () => {});
    sync();
    const stops: (() => void)[] = [];
    void win.onResized(sync).then((fn) => stops.push(fn), () => {});
    void win
      .onFocusChanged(({ payload }) => {
        if (payload) delete document.documentElement.dataset.windowBlur;
        else document.documentElement.dataset.windowBlur = '';
      })
      .then((fn) => stops.push(fn), () => {});
    return () => stops.forEach((fn) => fn());
  }, []);

  // maximizada, a janela perde os cantos arredondados
  useEffect(() => {
    if (maximized) document.documentElement.dataset.maximized = '';
    else delete document.documentElement.dataset.maximized;
  }, [maximized]);

  if (!isDesktop) return null;
  const win = () => getCurrentWindow();
  return (
    // a área de arrastar precisa estar no próprio elemento clicado; duplo clique maximiza
    <header className="titlebar" data-tauri-drag-region>
      {/* o nome já está no topo do menu lateral; aqui fica só a área de arrastar */}
      <span className="titlebar-space" data-tauri-drag-region />
      <div className="window-controls" aria-label="Controles da janela">
        <button type="button" className="wc-minimize" aria-label="Minimizar" onClick={() => void win().minimize()}>
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 5h6" />
          </svg>
        </button>
        <button type="button" className="wc-maximize" aria-label={maximized ? 'Restaurar' : 'Maximizar'} onClick={() => void win().toggleMaximize().then(() => win().isMaximized()).then(setMaximized, () => {})}>
          <svg viewBox="0 0 10 10" aria-hidden="true">
            {maximized ? <path d="M3 7l4-4M3 4v3h3" /> : <path d="M3 7l4-4M4 3h3v3" />}
          </svg>
        </button>
        <button type="button" className="wc-close" aria-label="Fechar" onClick={() => void win().close()}>
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2.8 2.8l4.4 4.4M7.2 2.8l-4.4 4.4" />
          </svg>
        </button>
      </div>
    </header>
  );
}
