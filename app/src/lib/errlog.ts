// Log de erros deste aparelho, para baixar e mandar quando algo não funciona.
// Nunca guarda chaves, tokens nem cabeçalhos: só o que deu errado, onde e quando.

const KEY = 'caderno.errorLog';
const MAX = 200;

export interface LogEntry {
  at: string;
  kind: 'api' | 'rede' | 'geracao' | 'app';
  message: string;
  method?: string;
  path?: string;
  status?: number;
  detail?: Record<string, unknown>;
}

/** Tira qualquer coisa com cara de segredo de um texto antes de gravar. */
export function scrub(s: string) {
  return s
    .replace(/sk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
    .replace(/cad_[A-Za-z0-9_-]{6,}/g, 'cad_***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, 'jwt-***')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '***cpf***');
}

function load(): LogEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function logError(e: Omit<LogEntry, 'at'>) {
  const entry: LogEntry = { ...e, at: new Date().toISOString(), message: scrub(String(e.message)).slice(0, 2000) };
  if (entry.path) entry.path = scrub(entry.path.split('?')[0]);
  if (entry.detail) entry.detail = JSON.parse(scrub(JSON.stringify(entry.detail)));
  try {
    localStorage.setItem(KEY, JSON.stringify([...load(), entry].slice(-MAX)));
  } catch {
    /* sem armazenamento: o log é só uma ajuda */
  }
}

export const errorLog = {
  entries: load,
  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* nada a limpar */
    }
  },
  /** Arquivo para baixar: erros mais o contexto do aparelho, sem dados pessoais. */
  report(extra: Record<string, unknown> = {}) {
    return JSON.stringify(
      {
        gerado: new Date().toISOString(),
        versao: __APP_VERSION__,
        agente: navigator.userAgent,
        endereco: location.origin,
        ...extra,
        erros: load(),
      },
      null,
      2,
    );
  },
};

let installed = false;
/** Captura erros não tratados da interface. */
export function installErrorCapture() {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => logError({ kind: 'app', message: e.message, detail: { arquivo: e.filename?.split('/').pop(), linha: e.lineno } }));
  window.addEventListener('unhandledrejection', (e) => logError({ kind: 'app', message: e.reason instanceof Error ? e.reason.message : String(e.reason) }));
}
