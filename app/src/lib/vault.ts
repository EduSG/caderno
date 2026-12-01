// Cofre de senhas: tudo é cifrado aqui, no aparelho. O servidor só recebe o envelope.
//
// Senha mestra --PBKDF2-SHA256 (600 mil iterações, sal aleatório de 16 bytes)--> chave AES-256-GCM.
// Cada gravação usa um IV novo de 12 bytes. O GCM autentica o conteúdo: senha errada ou
// envelope adulterado fazem a abertura falhar, em vez de devolver lixo.

export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  updatedAt: number;
}

export interface VaultEnvelope {
  v: 1;
  kdf: { alg: 'PBKDF2-SHA256'; iterations: number; salt: string };
  iv: string;
  ct: string;
}

/** Recomendação atual da OWASP para PBKDF2-HMAC-SHA256. */
export const KDF_ITERATIONS = 600_000;
export const MIN_MASTER_LENGTH = 10;
// amarra o texto cifrado a este formato
const AAD = new TextEncoder().encode('caderno-cofre-v1');

const toB64 = (b: Uint8Array) => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class WrongPassword extends Error {
  constructor() {
    super('senha mestra incorreta');
  }
}

export interface VaultKey {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
}

export async function deriveKey(master: string, salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16)), iterations = KDF_ITERATIONS): Promise<VaultKey> {
  if (!crypto?.subtle) throw new Error('este navegador não oferece criptografia aqui (é preciso HTTPS ou localhost)');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(master.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false, // a chave não pode ser exportada nem pelo próprio app
    ['encrypt', 'decrypt'],
  );
  return { key, salt, iterations };
}

export async function seal(k: VaultKey, entries: VaultEntry[]): Promise<VaultEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ entries }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, k.key, plain));
  return { v: 1, kdf: { alg: 'PBKDF2-SHA256', iterations: k.iterations, salt: toB64(k.salt) }, iv: toB64(iv), ct: toB64(ct) };
}

/** Abre o envelope com a senha mestra. Devolve a chave para as próximas gravações. */
export async function open(env: VaultEnvelope, master: string): Promise<{ key: VaultKey; entries: VaultEntry[] }> {
  if (env.v !== 1 || env.kdf.alg !== 'PBKDF2-SHA256') throw new Error('formato de cofre desconhecido; atualize o app');
  const key = await deriveKey(master, fromB64(env.kdf.salt), env.kdf.iterations);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.iv) as BufferSource, additionalData: AAD }, key.key, fromB64(env.ct) as BufferSource);
  } catch {
    throw new WrongPassword();
  }
  const { entries } = JSON.parse(new TextDecoder().decode(plain)) as { entries: VaultEntry[] };
  return { key, entries };
}

const SETS = {
  lower: 'abcdefghijkmnopqrstuvwxyz',
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  digits: '23456789',
  symbols: '!@#$%&*-_=+?.:;',
};
export type GenOptions = { length: number; upper: boolean; digits: boolean; symbols: boolean };

/** Índice aleatório sem viés (rejeita o resto da divisão). */
function randomIndex(n: number) {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % n;
}

/** Gera uma senha com pelo menos um caractere de cada grupo escolhido. */
export function generatePassword(o: GenOptions): string {
  const groups = [SETS.lower, o.upper && SETS.upper, o.digits && SETS.digits, o.symbols && SETS.symbols].filter(Boolean) as string[];
  const length = Math.max(o.length, groups.length);
  const all = groups.join('');
  const out = groups.map((g) => g[randomIndex(g.length)]);
  while (out.length < length) out.push(all[randomIndex(all.length)]);
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

/** Estimativa simples, só para orientar: bits pelo tamanho do alfabeto usado. */
export function strength(pw: string): { bits: number; label: 'fraca' | 'razoável' | 'forte' | 'muito forte' } {
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/\d/.test(pw)) pool += 10;
  if (/[^a-zA-Z\d]/.test(pw)) pool += 33;
  const bits = Math.round(pw.length * Math.log2(pool || 1));
  return { bits, label: bits < 50 ? 'fraca' : bits < 70 ? 'razoável' : bits < 100 ? 'forte' : 'muito forte' };
}
