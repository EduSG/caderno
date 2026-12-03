import { CloudArrowUp, Database, Desktop, Trash } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { api, ApiError, DEFAULT_SERVER, isDesktop, isMobileApp, session } from '../api/client';
import { refresh, useBackupStatus, useTrash } from '../api/queries';
import { mutate } from '../lib/actions';
import { saveBytes, startLocalServer } from '../lib/desktop';
import { logError } from '../lib/errlog';
import { ago, pageLabel } from '../lib/format';
import { dayKey } from '../lib/stats';
import { Empty, Header, SectionTitle } from '../ui/common';
import { ConfirmButton, Field } from '../ui/Dialog';
import { toast } from '../ui/toast';

export function TrashScreen() {
  const { data: pages } = useTrash();
  return (
    <>
      <Header title="Lixeira" icon={<Trash weight="duotone" />} />
      <div className="scroll">
        {pages?.length === 0 && <Empty icon={<Trash />}>A lixeira está vazia.</Empty>}
        {!!pages?.length && (
          <table className="table">
            <tbody>
              {pages.map((p) => (
                <tr key={p.id}>
                  <td className="title-cell">{pageLabel(p)}</td>
                  <td className="muted num">excluída {ago(p.deletedAt!)}</td>
                  <td className="col-actions">
                    <button className="btn small" onClick={() => void mutate(api.post(`/pages/${p.id}/restore`), 'pages', 'cards')}>
                      Restaurar
                    </button>
                    <ConfirmButton className="btn ghost small danger" onConfirm={() => void mutate(api.del(`/pages/${p.id}?forever=1`), 'pages', 'cards')}>
                      Apagar de vez
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

export const SHORTCUTS: [string, string][] = [
  ['Ctrl + K', 'Buscar páginas e comandos'],
  ['Alt + N', 'Nova página'],
  ['Alt + C', 'Anotar uma tarefa na caixa de entrada'],
  ['/', 'Inserir desenho, tabela, código e outros blocos'],
  ['[[', 'Ligar a outra página'],
  ['Ctrl + Shift + K', 'Cartão com lacuna a partir da seleção'],
  ['Ctrl + Z (fora do texto)', 'Desfazer mudança de layout'],
  ['Duplo clique no vazio', 'Criar texto naquele ponto'],
];

export async function download(path: string, name: string) {
  try {
    if (isDesktop) {
      toast(`Salvo em ${await saveBytes(name, await api.blob(path))}`);
      return;
    }
    const url = URL.createObjectURL(await api.blob(path));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    toast((e as Error).message);
  }
}

export function Backup() {
  const { data } = useBackupStatus();
  const [busy, setBusy] = useState(false);
  const today = dayKey(Date.now());
  return (
    <section>
      <SectionTitle icon={<Database />}>Backup</SectionTitle>
      <p className="muted">O servidor copia o banco uma vez por dia, confere a cópia e guarda as 14 mais recentes. Com a cópia externa ligada, ela também vai criptografada para fora, onde ficam as 30 mais recentes.</p>
      {data && (
        <>
          <div className="row line">
            <span>Último backup</span>
            <span>{data.lastAt ? new Date(data.lastAt).toLocaleString('pt-BR') : 'nenhum ainda'}</span>
          </div>
          <div className="row line">
            <span>Cópias guardadas</span>
            <span>{data.count}</span>
          </div>
          <p className="muted small">
            Pasta no servidor: <code>{data.dir}</code>.{!data.remote && ' Se o disco falhar, ela vai junto.'}
          </p>
          {data.error && <p className="error">O último backup falhou: {data.error}</p>}
          <div className="row line">
            <span>Cópia externa</span>
            <span>
              {!data.remote
                ? 'desligada'
                : data.remoteError
                  ? 'com erro'
                  : data.remoteLastAt
                    ? `${new Date(data.remoteLastAt).toLocaleString('pt-BR')}, em ${data.remote}`
                    : `configurada em ${data.remote}`}
            </span>
          </div>
          {data.remoteError && <p className="error">A cópia externa falhou: {data.remoteError}</p>}
          {!data.remote && <p className="muted small">Sem cópia fora do servidor: se o disco falhar, os backups vão junto. Veja DEPLOY.md.</p>}
        </>
      )}
      <div className="actions">
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api
              .post('/backup/run')
              .then(() => toast('Backup feito.'), (e: Error) => toast(e.message))
              .finally(() => {
                setBusy(false);
                void refresh('backup');
              });
          }}
        >
          Fazer backup agora
        </button>
        <button className="btn" onClick={() => void download('/backup', `caderno-${today}.db`)}>
          Baixar uma cópia
        </button>
      </div>
    </section>
  );
}


export function Connect({ onDone }: { onDone: () => void }) {
  const [server, setServer] = useState(session.server || DEFAULT_SERVER);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [remote, setRemote] = useState(isMobileApp || (!!session.server && !session.local));

  async function local() {
    setError('');
    setBusy(true);
    try {
      await startLocalServer();
      onDone();
    } catch (err) {
      logError({ kind: 'app', message: 'servidor local: ' + String((err as Error)?.message ?? err) });
      setError(String((err as Error)?.message ?? err));
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isDesktop) {
        session.server = server.trim();
        session.local = false;
      }
      const status = await api.get<{ app: string; authRequired?: boolean }>('/auth/status');
      if (status.app !== 'caderno') throw new Error('Esse endereço não é um servidor do Caderno.');
      const previous = session.owner;
      const login = status.authRequired ? await api.post<{ token: string; owner: string }>('/auth/login', { username, password }) : { token: '', owner: '' };
      session.token = login.token;
      session.owner = login.owner;
      // outra pessoa no mesmo navegador: recarrega para não sobrar nada da anterior
      // na memória, como rascunhos ainda por salvar
      if (previous && previous !== login.owner) return window.location.assign('/');
      onDone();
    } catch (err) {
      // a mensagem do servidor diz de onde veio o bloqueio
      setError(err instanceof ApiError ? err.message : 'Não foi possível falar com o servidor.');
      setBusy(false);
    }
  }

  if (isDesktop && !remote)
    return (
      <main className="connect">
        <div className="connect-choice">
          <img src="/icon.svg" alt="" width={40} height={40} />
          <h1>Caderno</h1>
          <button className="choice primary" disabled={busy} onClick={() => void local()}>
            <Desktop weight="duotone" />
            <span>
              <strong>{busy ? 'Abrindo…' : 'Usar neste computador'}</strong>
              <small>Os dados ficam nesta máquina. Sem conta e sem internet.</small>
            </span>
          </button>
          <button className="choice" disabled={busy} onClick={() => setRemote(true)}>
            <CloudArrowUp weight="duotone" />
            <span>
              <strong>Conectar a um servidor</strong>
              <small>Para usar o mesmo caderno em vários aparelhos.</small>
            </span>
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      </main>
    );

  return (
    <main className="connect">
      <form onSubmit={submit}>
        <img src="/icon.svg" alt="" width={40} height={40} />
        <h1>Caderno</h1>
        {isDesktop && (
          <Field label="Endereço do servidor">
            <input type="url" required value={server} onChange={(e) => setServer(e.target.value)} />
          </Field>
        )}
        <Field label="CPF ou e-mail">
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label="Senha">
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
        <p className="muted small">A mesma conta Seygo dos outros sistemas.</p>
        {isDesktop && !isMobileApp && (
          <button type="button" className="btn ghost small" onClick={() => setRemote(false)}>
            Voltar
          </button>
        )}
      </form>
    </main>
  );
}
