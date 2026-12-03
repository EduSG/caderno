import { logError } from '../lib/errlog';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
/** App do Tauri no celular (Android): sem servidor embutido nem barra de janela, sempre conectado a um servidor. */
export const isMobileApp = isDesktop && /Android|iPhone|iPad/i.test(navigator.userAgent);
/** Servidor da Seygo, usado de partida no login do app. */
export const DEFAULT_SERVER = 'https://caderno.seygo.dev.br';

function read(key: string) {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export const session = {
  /** vazio na web (mesma origem); no desktop é o endereço do servidor */
  get server() {
    return isDesktop ? read('caderno.server') : '';
  },
  set server(v: string) {
    localStorage.setItem('caderno.server', v.replace(/\/+$/, ''));
  },
  /** chave do caderno desta pessoa, usada nas URLs das imagens */
  get owner() {
    return read('caderno.owner');
  },
  set owner(v: string) {
    localStorage.setItem('caderno.owner', v);
  },
  /** desktop usando o servidor embutido (dados neste computador, sem login) */
  get local() {
    return isDesktop && read('caderno.local') === '1';
  },
  set local(v: boolean) {
    if (v) localStorage.setItem('caderno.local', '1');
    else localStorage.removeItem('caderno.local');
  },
  get token() {
    return read('caderno.token');
  },
  set token(v: string) {
    localStorage.setItem('caderno.token', v);
  },
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let onUnauthorized = () => {};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

async function request(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
  const headers: Record<string, string> = { ...extra };
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${session.server}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch (e) {
    // "Load failed" / "Failed to fetch": a resposta nem chegou (rede, CORS, servidor reiniciando, tempo esgotado)
    logError({ kind: 'rede', method, path, message: (e as Error).message, detail: { servidor: session.server || location.origin, online: navigator.onLine } });
    throw new ApiError(0, `sem resposta do servidor (${(e as Error).message}). Confira a conexão e tente de novo; se repetir, baixe o log de erros em Ajustes → Diagnóstico.`);
  }
  if (!res.ok) {
    const msg = await res
      .json()
      .then((j) => j.error as string)
      .catch(() => res.statusText || `erro ${res.status}`);
    if (res.status !== 401) logError({ kind: 'api', method, path, status: res.status, message: msg, detail: { cloudflare: res.headers.get('cf-ray') ? 'sim' : undefined } });
    if (res.status === 401 && path !== '/auth/login') onUnauthorized();
    throw new ApiError(res.status, msg);
  }
  return res;
}

async function json<T>(method: string, path: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  const res = await request(method, path, body, extra);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => json<T>('GET', path),
  post: <T = void>(path: string, body?: unknown, headers?: Record<string, string>) => json<T>('POST', path, body ?? {}, headers),
  put: <T = void>(path: string, body: unknown) => json<T>('PUT', path, body),
  patch: <T = void>(path: string, body: unknown) => json<T>('PATCH', path, body),
  del: (path: string) => json<void>('DELETE', path),
  blob: (path: string) => request('GET', path).then((r) => r.blob()),
  async upload(file: File) {
    const form = new FormData();
    form.append('file', file);
    return (await json<{ id: string }>('POST', '/assets', form)).id;
  },
};

export const assetURL = (id: string) => `${session.server}/api/assets/${id}${session.owner ? `?o=${session.owner}` : ''}`;

export type AIProvider = 'claude' | 'deepseek';

/** Provedor e chaves de IA desta pessoa. Ficam só neste aparelho; o servidor não guarda. */
export const aiPrefs = {
  get provider(): AIProvider {
    return read('caderno.aiProvider') === 'deepseek' ? 'deepseek' : 'claude';
  },
  set provider(v: AIProvider) {
    localStorage.setItem('caderno.aiProvider', v);
  },
  key(p: AIProvider) {
    // a 0.4.0 guardava a chave do Claude neste nome
    return read(`caderno.aiKey.${p}`) || (p === 'claude' ? read('caderno.anthropicKey') : '');
  },
  setKey(p: AIProvider, v: string) {
    if (v) localStorage.setItem(`caderno.aiKey.${p}`, v);
    else localStorage.removeItem(`caderno.aiKey.${p}`);
    if (p === 'claude') localStorage.removeItem('caderno.anthropicKey');
  },
  model(p: AIProvider) {
    return read(`caderno.aiModel.${p}`);
  },
  setModel(p: AIProvider, v: string) {
    localStorage.setItem(`caderno.aiModel.${p}`, v);
  },
};
