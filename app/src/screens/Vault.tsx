import { ArrowSquareOut, ArrowsClockwise, Copy, Eye, EyeSlash, Key, LockKey, LockKeyOpen, MagnifyingGlass, PencilSimple, Plus, User } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError } from '../api/client';
import { deriveKey, generatePassword, MIN_MASTER_LENGTH, open, seal, strength, WrongPassword, type GenOptions, type VaultEntry, type VaultEnvelope, type VaultKey } from '../lib/vault';
import { Empty, Header } from '../ui/common';
import { ConfirmButton, Field, FormDialog } from '../ui/Dialog';
import { toast } from '../ui/toast';

type Remote = { exists: false } | { exists: true; data: VaultEnvelope; version: number };
type State = { phase: 'loading' } | { phase: 'error'; message: string } | { phase: 'none' } | { phase: 'locked'; env: VaultEnvelope; version: number } | { phase: 'open'; key: VaultKey; entries: VaultEntry[]; version: number };

/** Tranca sozinho depois deste tempo sem mexer no app. */
const IDLE_MS = 5 * 60_000;
/** A senha copiada sai da área de transferência depois deste tempo. */
const CLIPBOARD_MS = 30_000;
const safeURL = (u: string) => (/^https?:\/\//i.test(u) ? u : '');

let clearTimer: ReturnType<typeof setTimeout> | undefined;
function copySecret(text: string, what: 'Senha copiada' | 'Usuário copiado') {
  navigator.clipboard.writeText(text).then(
    () => {
      toast(`${what}; sai da área de transferência em 30 s.`);
      clearTimeout(clearTimer);
      clearTimer = setTimeout(async () => {
        // só limpa se ainda for o que o cofre copiou; sem permissão de leitura, limpa mesmo assim
        const now = await navigator.clipboard.readText().catch(() => text);
        if (now === text) await navigator.clipboard.writeText('').catch(() => {});
      }, CLIPBOARD_MS);
    },
    () => toast('Não foi possível copiar.'),
  );
}

export function Vault() {
  const [state, setState] = useState<State>({ phase: 'loading' });

  const load = useCallback(() => {
    api.get<Remote>('/vault').then(
      (r) => setState(r.exists ? { phase: 'locked', env: r.data, version: r.version } : { phase: 'none' }),
      (e) => setState({ phase: 'error', message: (e as Error).message }),
    );
  }, []);
  useEffect(load, [load]);

  const lock = useCallback(() => {
    setState((s) => (s.phase === 'open' ? { phase: 'loading' } : s));
    load();
  }, [load]);

  // tranca por inatividade
  const open_ = state.phase === 'open';
  useEffect(() => {
    if (!open_) return;
    let t = setTimeout(lock, IDLE_MS);
    const reset = () => {
      clearTimeout(t);
      t = setTimeout(lock, IDLE_MS);
    };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(t);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [open_, lock]);

  async function save(entries: VaultEntry[], key?: VaultKey) {
    if (state.phase !== 'open') return;
    const k = key ?? state.key;
    try {
      const r = await api.put<{ version: number }>('/vault', { data: await seal(k, entries), version: state.version });
      setState({ phase: 'open', key: k, entries, version: r.version });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) lock();
      throw e;
    }
  }

  const title = (
    <Header title="Cofre" icon={<LockKey weight="duotone" />}>
      {state.phase === 'open' && <OpenActions state={state} save={save} lock={lock} onDeleted={() => setState({ phase: 'none' })} />}
    </Header>
  );

  return (
    <>
      {title}
      <div className="scroll">
        {state.phase === 'error' && <Empty>{state.message}</Empty>}
        {state.phase === 'none' && <CreateVault onCreated={(key, version) => setState({ phase: 'open', key, entries: [], version })} />}
        {state.phase === 'locked' && (
          <Unlock env={state.env} onOpen={(key, entries) => setState({ phase: 'open', key, entries, version: state.version })} onDeleted={() => setState({ phase: 'none' })} />
        )}
        {state.phase === 'open' && <EntryList entries={state.entries} save={save} />}
      </div>
    </>
  );
}

function MasterForm({ submit, busyLabel, children, onSubmit }: { submit: string; busyLabel: string; children: ReactNode; onSubmit: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="vault-gate" onSubmit={go}>
      {children}
      {error && <p className="error">{error}</p>}
      <button className="btn primary" disabled={busy}>
        {busy ? busyLabel : submit}
      </button>
    </form>
  );
}

function CreateVault({ onCreated }: { onCreated: (key: VaultKey, version: number) => void }) {
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const s = strength(pw);
  return (
    <MasterForm
      submit="Criar cofre"
      busyLabel="Criando…"
      onSubmit={async () => {
        if (pw.length < MIN_MASTER_LENGTH) throw new Error(`A senha mestra precisa de pelo menos ${MIN_MASTER_LENGTH} caracteres.`);
        if (pw !== again) throw new Error('As duas senhas não são iguais.');
        const key = await deriveKey(pw);
        const r = await api.put<{ version: number }>('/vault', { data: await seal(key, []), version: 0 });
        onCreated(key, r.version);
      }}
    >
      <span className="empty-icon">
        <LockKey weight="duotone" />
      </span>
      <h2>Criar o cofre de senhas</h2>
      <p className="muted">
        As senhas são cifradas neste aparelho (AES-256) com uma chave tirada da sua senha mestra. O servidor e os backups guardam só o texto cifrado.
      </p>
      <p className="vault-warning">
        <strong>Não há como recuperar a senha mestra.</strong> Se esquecer, o cofre só pode ser apagado.
      </p>
      <Field label="Senha mestra">
        <input type="password" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
      {pw && (
        <small className={`vault-strength s-${s.label.replace(' ', '-')}`}>
          Força: {s.label} (~{s.bits} bits). Uma frase com 4 ou mais palavras é fácil de lembrar e difícil de adivinhar.
        </small>
      )}
      <Field label="Repita a senha mestra">
        <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </Field>
    </MasterForm>
  );
}

function Unlock({ env, onOpen, onDeleted }: { env: VaultEnvelope; onOpen: (key: VaultKey, entries: VaultEntry[]) => void; onDeleted: () => void }) {
  const [pw, setPw] = useState('');
  const input = useRef<HTMLInputElement>(null);
  return (
    <MasterForm
      submit="Abrir"
      busyLabel="Abrindo…"
      onSubmit={async () => {
        try {
          const r = await open(env, pw);
          setPw('');
          onOpen(r.key, r.entries);
        } catch (e) {
          if (e instanceof WrongPassword) {
            input.current?.select();
            throw new Error('Senha mestra incorreta.');
          }
          throw e;
        }
      }}
    >
      <span className="empty-icon">
        <LockKey weight="duotone" />
      </span>
      <h2>Cofre trancado</h2>
      <Field label="Senha mestra">
        <input ref={input} type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
      <small className="muted">
        Esqueceu?{' '}
        <ConfirmButton className="btn ghost small danger" onConfirm={() => void api.del('/vault').then(onDeleted, (e) => toast((e as Error).message))}>
          Apagar o cofre e todas as senhas
        </ConfirmButton>
      </small>
    </MasterForm>
  );
}

type OpenState = Extract<State, { phase: 'open' }>;
type Save = (entries: VaultEntry[], key?: VaultKey) => Promise<void>;

function OpenActions({ state, save, lock, onDeleted }: { state: OpenState; save: Save; lock: () => void; onDeleted: () => void }) {
  const [editing, setEditing] = useState<VaultEntry | null>(null);
  const [changing, setChanging] = useState(false);
  return (
    <>
      <button className="btn ghost" onClick={() => setChanging(true)}>
        <Key /> Trocar senha mestra
      </button>
      <button className="btn" onClick={lock}>
        <LockKey /> Trancar
      </button>
      <button className="btn primary" onClick={() => setEditing(blank())}>
        <Plus /> Nova senha
      </button>
      {editing && <EntryForm entry={editing} entries={state.entries} save={save} onClose={() => setEditing(null)} />}
      {changing && <ChangeMaster state={state} save={save} onClose={() => setChanging(false)} onDeleted={onDeleted} />}
    </>
  );
}

const blank = (): VaultEntry => ({ id: crypto.randomUUID(), title: '', username: '', password: '', url: '', notes: '', updatedAt: 0 });

function EntryList({ entries, save }: { entries: VaultEntry[]; save: Save }) {
  const [q, setQ] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState<VaultEntry | null>(null);
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const list = entries
    .filter((e) => !q || norm(`${e.title} ${e.username} ${e.url}`).includes(norm(q)))
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));

  if (!entries.length) return <Empty icon={<LockKeyOpen weight="duotone" />}>O cofre está aberto e vazio. Use “Nova senha” para guardar a primeira.</Empty>;
  return (
    <>
      <div className="filters vault-filter">
        <MagnifyingGlass className="muted" />
        <input placeholder="Filtrar por nome, usuário ou site" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <span className="muted">{entries.length === 1 ? '1 senha' : `${entries.length} senhas`}</span>
      </div>
      <table className="table vault-table">
        <tbody>
          {list.map((e) => (
            <tr key={e.id}>
              <td className="title-cell">
                <strong>{e.title || '(sem nome)'}</strong>
                <small>{e.username}</small>
              </td>
              <td className="mono vault-secret">{shown === e.id ? e.password : '••••••••••'}</td>
              <td className="col-actions">
                {e.username && (
                  <button className="btn ghost icon small" title="Copiar usuário" onClick={() => copySecret(e.username, 'Usuário copiado')}>
                    <User />
                  </button>
                )}
                <button className="btn ghost icon small" title="Copiar senha" onClick={() => copySecret(e.password, 'Senha copiada')}>
                  <Copy />
                </button>
                <button className="btn ghost icon small" title={shown === e.id ? 'Esconder' : 'Mostrar'} onClick={() => setShown(shown === e.id ? null : e.id)}>
                  {shown === e.id ? <EyeSlash /> : <Eye />}
                </button>
                {safeURL(e.url) && (
                  <a className="btn ghost icon small" title="Abrir site" href={safeURL(e.url)} target="_blank" rel="noreferrer">
                    <ArrowSquareOut />
                  </a>
                )}
                <button className="btn ghost icon small" title="Editar" onClick={() => setEditing(e)}>
                  <PencilSimple />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && <EntryForm entry={editing} entries={entries} save={save} onClose={() => setEditing(null)} />}
    </>
  );
}

function EntryForm({ entry, entries, save, onClose }: { entry: VaultEntry; entries: VaultEntry[]; save: Save; onClose: () => void }) {
  const [e, setE] = useState(entry);
  const [visible, setVisible] = useState(!entry.password);
  const [gen, setGen] = useState<GenOptions>({ length: 20, upper: true, digits: true, symbols: true });
  const set = (patch: Partial<VaultEntry>) => setE((cur) => ({ ...cur, ...patch }));
  const exists = entries.some((x) => x.id === entry.id);
  const s = strength(e.password);
  return (
    <FormDialog
      title={exists ? 'Editar senha' : 'Nova senha'}
      submit="Salvar"
      onClose={onClose}
      onSubmit={async () => {
        if (!e.title.trim()) throw new Error('Dê um nome (ex.: o site ou serviço).');
        const next = { ...e, title: e.title.trim(), updatedAt: Date.now() };
        await save(exists ? entries.map((x) => (x.id === e.id ? next : x)) : [...entries, next]);
      }}
      danger={
        exists && (
          <ConfirmButton className="btn ghost danger" onConfirm={() => void save(entries.filter((x) => x.id !== e.id)).then(onClose, (err) => toast((err as Error).message))}>
            Excluir
          </ConfirmButton>
        )
      }
    >
      <Field label="Nome">
        <input value={e.title} autoFocus autoComplete="off" placeholder="Ex.: Banco, e-mail, GitHub" onChange={(ev) => set({ title: ev.target.value })} />
      </Field>
      <div className="cols">
        <Field label="Usuário ou e-mail">
          <input value={e.username} autoComplete="off" onChange={(ev) => set({ username: ev.target.value })} />
        </Field>
        <Field label="Site">
          <input type="url" value={e.url} autoComplete="off" placeholder="https://" onChange={(ev) => set({ url: ev.target.value })} />
        </Field>
      </div>
      <Field label="Senha">
        <span className="vault-password">
          <input type={visible ? 'text' : 'password'} className="mono" autoComplete="new-password" value={e.password} onChange={(ev) => set({ password: ev.target.value })} />
          <button type="button" className="btn ghost icon" title={visible ? 'Esconder' : 'Mostrar'} onClick={() => setVisible(!visible)}>
            {visible ? <EyeSlash /> : <Eye />}
          </button>
          <button type="button" className="btn" title="Gerar uma senha aleatória" onClick={() => (set({ password: generatePassword(gen) }), setVisible(true))}>
            <ArrowsClockwise /> Gerar
          </button>
        </span>
      </Field>
      <div className="vault-gen">
        <label>
          Tamanho <input type="range" min={8} max={64} value={gen.length} onChange={(ev) => setGen({ ...gen, length: Number(ev.target.value) })} /> <span className="mono">{gen.length}</span>
        </label>
        {(['upper', 'digits', 'symbols'] as const).map((k) => (
          <label key={k} className="check">
            <input type="checkbox" checked={gen[k]} onChange={(ev) => setGen({ ...gen, [k]: ev.target.checked })} />
            {{ upper: 'A-Z', digits: '0-9', symbols: '!@#' }[k]}
          </label>
        ))}
        {e.password && <small className={`vault-strength s-${s.label.replace(' ', '-')}`}>{s.label}</small>}
      </div>
      <Field label="Notas">
        <textarea rows={3} value={e.notes} autoComplete="off" onChange={(ev) => set({ notes: ev.target.value })} />
      </Field>
    </FormDialog>
  );
}

function ChangeMaster({ state, save, onClose, onDeleted }: { state: OpenState; save: Save; onClose: () => void; onDeleted: () => void }) {
  const [cur, setCur] = useState('');
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  return (
    <FormDialog
      title="Trocar a senha mestra"
      submit="Trocar"
      onClose={onClose}
      onSubmit={async () => {
        // confere a atual abrindo o cofre de novo com ela
        try {
          await open(await seal(state.key, []), cur);
        } catch {
          throw new Error('A senha mestra atual está incorreta.');
        }
        if (pw.length < MIN_MASTER_LENGTH) throw new Error(`A nova senha precisa de pelo menos ${MIN_MASTER_LENGTH} caracteres.`);
        if (pw !== again) throw new Error('As duas senhas novas não são iguais.');
        await save(state.entries, await deriveKey(pw));
        toast('Senha mestra trocada.');
      }}
      danger={
        <ConfirmButton className="btn ghost danger" onConfirm={() => void api.del('/vault').then(() => (onClose(), onDeleted()), (e) => toast((e as Error).message))}>
          Apagar o cofre
        </ConfirmButton>
      }
    >
      <Field label="Senha mestra atual">
        <input type="password" autoComplete="current-password" autoFocus value={cur} onChange={(e) => setCur(e.target.value)} />
      </Field>
      <Field label="Nova senha mestra">
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      </Field>
      <Field label="Repita a nova senha mestra">
        <input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
