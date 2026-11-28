// Ajustes → Diagnóstico: log de erros deste aparelho para baixar e mandar.
import { Bug, DownloadSimple, Trash } from '@phosphor-icons/react';
import { invoke } from '@tauri-apps/api/core';
import { useState } from 'react';
import { aiPrefs, isDesktop, session } from '../api/client';
import { errorLog } from '../lib/errlog';
import { SectionTitle } from '../ui/common';
import { ConfirmButton } from '../ui/Dialog';
import { toast } from '../ui/toast';

/** Salva um texto como arquivo: no desktop vai para Downloads, na web vira um download comum. */
export async function saveText(name: string, text: string) {
  if (isDesktop) {
    const path = await invoke<string>('save_download', { name, contents: text });
    toast(`Salvo em ${path}`);
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadErrorLog() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const report = errorLog.report({
    desktop: isDesktop,
    servidor: session.server || location.origin,
    ia: { provedor: aiPrefs.provider, temChave: !!aiPrefs.key(aiPrefs.provider), modelo: aiPrefs.model(aiPrefs.provider) || 'padrão' },
  });
  try {
    await saveText(`caderno-erros-${stamp}.json`, report);
  } catch (e) {
    // último recurso: área de transferência
    await navigator.clipboard.writeText(report).then(
      () => toast('Não deu para salvar o arquivo; o log foi copiado.'),
      () => toast(`Não deu para salvar o log: ${(e as Error).message}`),
    );
  }
}

export function DownloadLogButton({ className = 'btn' }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => void downloadErrorLog()}>
      <DownloadSimple /> Baixar log de erros
    </button>
  );
}

export function Diagnostics() {
  const [entries, setEntries] = useState(errorLog.entries);
  const recent = entries.slice(-8).reverse();
  return (
    <section>
      <SectionTitle icon={<Bug />}>Diagnóstico</SectionTitle>
      <p className="muted">
        Os erros deste aparelho ficam guardados aqui (os últimos 200). O arquivo leva versão, sistema e a mensagem de cada erro; chaves, tokens e senhas nunca entram.
      </p>
      <div className="actions">
        <DownloadLogButton />
        <ConfirmButton
          className="btn ghost"
          onConfirm={() => {
            errorLog.clear();
            setEntries([]);
          }}
        >
          <Trash /> Limpar
        </ConfirmButton>
      </div>
      {recent.length === 0 ? (
        <p className="muted small">Nenhum erro registrado.</p>
      ) : (
        <>
          <h3 className="subhead">Últimos erros</h3>
          {recent.map((e, i) => (
            <div key={i} className="row line log-line">
              <span className="muted small mono">{new Date(e.at).toLocaleString()}</span>
              <span className="log-kind">{e.kind}</span>
              <span className="grow small">
                {e.method && e.path ? <code>{`${e.method} ${e.path}${e.status ? ` → ${e.status}` : ''}`}</code> : null} {e.message}
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** Edição local: o servidor embutido não subiu. Mostra onde olhar e deixa tentar de novo. */
export function LocalFailed() {
  const last = errorLog.entries().filter((e) => e.message.startsWith('servidor local')).pop();
  return (
    <main className="connect">
      <div className="connect-choice">
        <img src="/icon.svg" alt="" width={40} height={40} />
        <h1>O Caderno não conseguiu abrir</h1>
        <p className="muted">O servidor que vem junto com o app não respondeu.</p>
        {last && <p className="error">{last.message.replace(/^servidor local: /, '')}</p>}
        <button className="btn primary" onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
        <DownloadLogButton />
      </div>
    </main>
  );
}
