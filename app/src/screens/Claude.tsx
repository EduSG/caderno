// Inteligência artificial: o botão de gerar nas páginas (com a chave de cada
// pessoa) e a conexão MCP para agentes como Claude Code e Codex.
import { CircleNotch, Copy, Plus, Sparkle, Trash } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { aiPrefs, api, session, type AIProvider, type ApiError } from '../api/client';
import { logError } from '../lib/errlog';
import { DownloadLogButton } from './Diagnostics';
import { refresh } from '../api/queries';
import type { Block } from '../api/types';
import { ago } from '../lib/format';
import { pageText } from '../lib/materialize';
import { SectionTitle } from '../ui/common';
import { ConfirmButton, Dialog, Field } from '../ui/Dialog';
import { toast } from '../ui/toast';

interface Token {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export const PROVIDERS: Record<AIProvider, { label: string; prefix: string; where: string; models: [string, string][] }> = {
  claude: { label: 'Claude', prefix: 'sk-ant-', where: 'platform.claude.com, em API keys', models: [] },
  deepseek: {
    label: 'DeepSeek',
    prefix: 'sk-',
    where: 'platform.deepseek.com, em API keys',
    models: [
      ['deepseek-v4-pro', 'V4 Pro: mais capaz'],
      ['deepseek-flash', 'Flash: mais rápido e barato'],
    ],
  },
};

/** Mantém o provedor e a chave sincronizados entre as telas. */
function usePrefs() {
  const [provider, setProviderState] = useState<AIProvider>(() => aiPrefs.provider);
  const [, bump] = useState(0);
  return {
    provider,
    setProvider: (p: AIProvider) => {
      aiPrefs.provider = p;
      setProviderState(p);
    },
    key: aiPrefs.key(provider),
    setKey: (v: string) => {
      aiPrefs.setKey(provider, v);
      bump((n) => n + 1);
    },
    model: aiPrefs.model(provider) || PROVIDERS[provider].models[0]?.[0] || '',
    setModel: (v: string) => {
      aiPrefs.setModel(provider, v);
      bump((n) => n + 1);
    },
  };
}

function ProviderPicker({ value, onChange }: { value: AIProvider; onChange: (p: AIProvider) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Provedor">
      {(Object.keys(PROVIDERS) as AIProvider[]).map((p) => (
        <button type="button" key={p} className={value === p ? 'on' : ''} onClick={() => onChange(p)}>
          {PROVIDERS[p].label}
          {aiPrefs.key(p) && <i className="dot-ok" aria-label="chave salva" />}
        </button>
      ))}
    </div>
  );
}

const masked = (k: string) => `${k.slice(0, Math.min(10, k.length - 4))}…${k.slice(-4)}`;

/** Pede a chave da API do provedor e guarda só neste aparelho. */
function KeyForm({ provider, onSaved }: { provider: AIProvider; onSaved: (key: string) => void }) {
  const p = PROVIDERS[provider];
  const [value, setValue] = useState('');
  const valid = value.trim().startsWith(p.prefix) && value.trim().length >= 20;
  return (
    <form
      className="key-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSaved(value.trim());
      }}
    >
      <Field label={`Sua chave da API do ${p.label}`}>
        <input type="password" autoComplete="off" spellCheck={false} autoFocus placeholder={`${p.prefix}…`} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <p className="muted small">
        Crie uma em <code>{p.where}</code>. Ela fica só neste aparelho: o servidor usa na hora de gerar e não guarda. O uso é cobrado na sua conta da API do {p.label}.
      </p>
      <footer>
        <span className="spacer" />
        <button className="btn primary" disabled={!valid}>
          Salvar neste aparelho
        </button>
      </footer>
    </form>
  );
}

type GenResult = { title: string; blocks: Block[] };
type JobStatus = { status: 'running' | 'done' | 'error'; error?: string; result?: GenResult };

/**
 * Pede em segundo plano e consulta até ficar pronto: a Cloudflare corta respostas que
 * demoram mais de 100 s, e um documento com desenhos pode passar disso.
 */
async function generateDoc(body: object, headers: Record<string, string>): Promise<GenResult> {
  const { job } = await api.post<{ job: string }>('/ai/document?async=1', body, headers);
  const deadline = Date.now() + 6 * 60_000;
  let misses = 0;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    let s: JobStatus;
    try {
      s = await api.get<JobStatus>(`/ai/document/${job}`);
      misses = 0;
    } catch (e) {
      // uma falha de rede no meio não perde a geração: tenta de novo algumas vezes
      if ((e as ApiError).status === 0 && ++misses < 5) continue;
      throw e;
    }
    if (s.status === 'done' && s.result) return s.result;
    if (s.status === 'error') throw new Error(s.error || 'a geração falhou');
  }
  throw new Error('a geração passou de 6 minutos; tente um pedido menor');
}

const SUGGESTIONS = ['Explique o tema desta página com um diagrama', 'Resumo para revisar, com exemplos e armadilhas comuns', 'Compare as alternativas lado a lado com um desenho'];

/** Pede um documento à IA escolhida e devolve os blocos já posicionados abaixo do conteúdo atual. */
export function GenerateDialog({ title, blocks, startY, onDone, onClose }: { title: string; blocks: Block[]; startY: number; onDone: (title: string, blocks: Block[]) => void; onClose: () => void }) {
  const prefs = usePrefs();
  const p = PROVIDERS[prefs.provider];
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy]);

  async function submit() {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setError('');
    const started = Date.now();
    try {
      const headers: Record<string, string> = { 'X-AI-Provider': prefs.provider, 'X-AI-Key': prefs.key };
      if (prefs.model) headers['X-AI-Model'] = prefs.model;
      const out = await generateDoc({ prompt, pageTitle: title, pageText: pageText(blocks), startY }, headers);
      onDone(out.title, out.blocks);
      onClose();
    } catch (e) {
      logError({ kind: 'geracao', message: (e as Error).message, detail: { provedor: prefs.provider, modelo: prefs.model || 'padrão', segundos: Math.floor((Date.now() - started) / 1000) } });
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Gerar com ${p.label}`} onClose={() => !busy && onClose()} className="generate-dialog">
      {!busy && <ProviderPicker value={prefs.provider} onChange={prefs.setProvider} />}
      {!prefs.key ? (
        <KeyForm key={prefs.provider} provider={prefs.provider} onSaved={prefs.setKey} />
      ) : busy ? (
        <div className="generating" role="status">
          <span className="generating-icon">
            <Sparkle weight="fill" />
          </span>
          <strong>Escrevendo e desenhando…</strong>
          <span className="muted small">{elapsed < 20 ? 'Documentos com desenhos levam de meio minuto a alguns minutos.' : `${elapsed} s. Pode continuar esperando; o resultado entra no fim da página.`}</span>
          <i className="shimmer" />
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
          }}
        >
          <Field label="O que deve ser escrito?">
            <textarea rows={4} autoFocus value={prompt} placeholder="Ex.: Documente como o escalonador do Go distribui goroutines, com um diagrama do modelo GMP" onChange={(e) => setPrompt(e.target.value)} />
          </Field>
          <div className="suggestions">
            {SUGGESTIONS.map((s) => (
              <button type="button" key={s} className="chip" onClick={() => setPrompt(s)}>
                {s}
              </button>
            ))}
          </div>
          {p.models.length > 0 && (
            <Field label="Modelo">
              <select value={prefs.model} onChange={(e) => prefs.setModel(e.target.value)}>
                {p.models.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <p className="muted small">O conteúdo atual da página vai junto como contexto, e o resultado entra no fim dela. Dá para desfazer pelo histórico. Usa a sua chave: o custo vai para a sua conta da API do {p.label}.</p>
          {error && (
            <div className="error-box">
              <p className="error">{error}</p>
              <DownloadLogButton className="btn small" />
            </div>
          )}
          <footer>
            <span className="spacer" />
            <button type="button" className="btn ghost" onClick={onClose}>
              Cancelar
            </button>
            <button className="btn primary" disabled={!prompt.trim()}>
              <Sparkle weight="fill" /> Gerar
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}

function copy(text: string) {
  void navigator.clipboard.writeText(text).then(() => toast('Copiado.'), () => toast('Não foi possível copiar; selecione o texto.'));
}

function CommandBox({ text }: { text: string }) {
  return (
    <div className="command">
      <code>{text}</code>
      <button className="btn ghost icon small" title="Copiar" onClick={() => copy(text)}>
        <Copy />
      </button>
    </div>
  );
}

type Client = 'claude' | 'codex' | 'outro';

/** Pede o token sem mostrar na tela e sem gravar no histórico do terminal. */
const ASK_TOKEN = 'read -rsp "Token do Caderno (cad_...): " T; echo';

/** Configuração de cada cliente MCP. O token recém-criado aparece à parte, nunca dentro do comando. */
function ClientSetup({ client, url, token, auth }: { client: Client; url: string; token: string; auth: boolean }) {
  const tokenBox = auth && token && (
    <>
      <p className="muted small">Seu token (cole quando o terminal pedir):</p>
      <CommandBox text={token} />
    </>
  );
  const needToken = auth && !token && <p className="muted small">Crie um token abaixo; o terminal vai pedir o valor dele.</p>;
  if (client === 'claude')
    return (
      <>
        <p className="muted small">No terminal. Com <code>--scope user</code>, vale em qualquer pasta.</p>
        {tokenBox}
        {needToken}
        <CommandBox
          text={
            auth
              ? `${ASK_TOKEN}\nclaude mcp add --scope user --transport http caderno ${url} --header "Authorization: Bearer $T"; unset T`
              : `claude mcp add --scope user --transport http caderno ${url}`
          }
        />
      </>
    );
  if (client === 'codex')
    return (
      <>
        <p className="muted small">
          O Codex lê o token da variável <code>CADERNO_TOKEN</code>. O primeiro comando guarda o token no seu <code>~/.bashrc</code> (ou equivalente); o segundo registra a conexão uma vez.
        </p>
        {tokenBox}
        {needToken}
        {auth && <CommandBox text={`${ASK_TOKEN}\necho "export CADERNO_TOKEN=$T" >> ~/.bashrc; export CADERNO_TOKEN=$T; unset T`} />}
        <CommandBox text={`codex mcp add caderno --url ${url}${auth ? ' --bearer-token-env-var CADERNO_TOKEN' : ''}`} />
      </>
    );
  return (
    <>
      <p className="muted small">
        Qualquer cliente com MCP por HTTP (opencode, Cline, Cursor e outros) usa estes dados. Para usar os modelos da <strong>DeepSeek</strong> como agente, use um desses clientes com a sua chave da DeepSeek, ou o Claude Code apontado para a API compatível com a Anthropic que a DeepSeek oferece.
      </p>
      {tokenBox}
      <div className="kv">
        <span>Tipo</span>
        <code>HTTP (streamable)</code>
        <span>URL</span>
        <code>{url}</code>
        {auth && (
          <>
            <span>Cabeçalho</span>
            <code>Authorization: Bearer {token ? '<o token acima>' : '<seu token>'}</code>
          </>
        )}
      </div>
    </>
  );
}

/** Ajustes → Inteligência artificial. */
export function AISettings() {
  const prefs = usePrefs();
  const auth = useQuery({ queryKey: ['auth-status'], queryFn: () => api.get<{ authRequired?: boolean }>('/auth/status') }).data?.authRequired ?? true;
  const tokens = useQuery({ queryKey: ['tokens'], queryFn: () => api.get<Token[]>('/tokens'), enabled: auth });
  const [created, setCreated] = useState('');
  const [client, setClient] = useState<Client>('claude');
  const [busy, setBusy] = useState(false);
  const url = `${session.server || window.location.origin}/mcp`;

  async function create() {
    setBusy(true);
    try {
      const names: Record<Client, string> = { claude: 'Claude Code', codex: 'Codex', outro: 'Agente' };
      setCreated((await api.post<{ token: string }>('/tokens', { name: names[client] })).token);
      void refresh('tokens');
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <section>
        <SectionTitle icon={<Sparkle />}>Agentes (MCP)</SectionTitle>
        <p className="muted">Conecte um agente ao caderno: ele lê suas páginas e escreve documentações com texto e desenhos do Excalidraw. Usa a assinatura do próprio agente, sem chave da API aqui.</p>
        <div className="segmented" role="tablist" aria-label="Cliente">
          {(
            [
              ['claude', 'Claude Code'],
              ['codex', 'Codex'],
              ['outro', 'Outros'],
            ] as [Client, string][]
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={client === id} className={client === id ? 'on' : ''} onClick={() => setClient(id)}>
              {label}
            </button>
          ))}
        </div>
        {auth && created && (
          <p className="token-note">
            <strong>Copie agora:</strong> o token não aparece de novo. Ele dá leitura e escrita a este caderno; se vazar, revogue abaixo.
          </p>
        )}
        <ClientSetup client={client} url={url} token={created} auth={auth} />
        {auth && (
          <div className="actions">
            {created ? (
              <button className="btn small" onClick={() => setCreated('')}>
                Pronto, já copiei
              </button>
            ) : (
              <button className="btn" disabled={busy} onClick={() => void create()}>
                {busy ? <CircleNotch className="spin" /> : <Plus />} Criar token para conectar
              </button>
            )}
          </div>
        )}
        {auth && !!tokens.data?.length && <h3 className="subhead">Conexões ativas</h3>}
        {auth &&
          tokens.data?.map((t) => (
            <div key={t.id} className="row line">
              <span className="grow">{t.name}</span>
              <span className="muted small">
                criado {ago(t.createdAt)} · {t.lastUsedAt ? `usado ${ago(t.lastUsedAt)}` : 'nunca usado'}
              </span>
              <ConfirmButton className="btn ghost small danger icon" title="Revogar" onConfirm={() => void api.del(`/tokens/${t.id}`).then(() => refresh('tokens'), (e: Error) => toast(e.message))}>
                <Trash />
              </ConfirmButton>
            </div>
          ))}
      </section>

      <section>
        <SectionTitle icon={<Sparkle weight="fill" />}>Botão “Gerar” nas páginas</SectionTitle>
        <p className="muted">Escreve direto na página. Cada pessoa usa a própria chave da API, guardada só neste aparelho.</p>
        <ProviderPicker value={prefs.provider} onChange={prefs.setProvider} />
        <ProviderKey provider={prefs.provider} keyValue={prefs.key} onChange={prefs.setKey}>
          {PROVIDERS[prefs.provider].models.length > 0 && (
            <Field label="Modelo">
              <select value={prefs.model} onChange={(e) => prefs.setModel(e.target.value)}>
                {PROVIDERS[prefs.provider].models.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </ProviderKey>
      </section>
    </>
  );
}

function ProviderKey({ provider, keyValue, onChange, children }: { provider: AIProvider; keyValue: string; onChange: (v: string) => void; children?: ReactNode }) {
  if (!keyValue) return <KeyForm key={provider} provider={provider} onSaved={onChange} />;
  return (
    <>
      <div className="row line">
        <span className="grow">
          Chave do {PROVIDERS[provider].label} neste aparelho: <code>{masked(keyValue)}</code>
        </span>
        <ConfirmButton className="btn ghost small danger" onConfirm={() => onChange('')}>
          Remover
        </ConfirmButton>
      </div>
      {children}
    </>
  );
}
