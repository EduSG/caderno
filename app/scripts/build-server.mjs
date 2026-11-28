// Compila o servidor Go que vai junto do app desktop (modo "usar neste computador").
// O Tauri exige o nome com o alvo do Rust: src-tauri/binaries/caderno-server-<alvo>[.exe].
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const server = join(app, '..', 'server');
const triple = /host: (\S+)/.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))[1];
const ext = triple.includes('windows') ? '.exe' : '';
const out = join(app, 'src-tauri', 'binaries', `caderno-server-${triple}${ext}`);
mkdirSync(dirname(out), { recursive: true });
execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', out, '.'], {
  cwd: server,
  stdio: 'inherit',
  env: { ...process.env, CGO_ENABLED: '0', GOWORK: 'off' },
});
console.log('servidor local:', out);
