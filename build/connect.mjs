// The machine client the desktop client carries: `resources/bin/mercurius-connect[.exe]`.
//   node build/connect.mjs --source              builds it from ../connect for this computer (development)
//   node build/connect.mjs --release <os>-<arch>  takes the released binary of that target and checks its SHA-256
//                                                 against clients/connect.json of the main repository (installers)
// The same binary as by hand, never a second implementation; a binary whose hash differs is not carried.
// spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента (main repository)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = ['darwin-amd64', 'darwin-arm64', 'linux-amd64', 'linux-arm64', 'windows-amd64', 'windows-arm64'];
const [mode, target] = process.argv.slice(2);

/** The file name of the binary of a target. */
export const binaryName = (os) => (os === 'windows' ? 'mercurius-connect.exe' : 'mercurius-connect');

function out(os) {
  const dir = join(root, 'resources', 'bin');
  mkdirSync(dir, { recursive: true });
  return join(dir, binaryName(os));
}

if (mode === '--source') {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const file = out(os);
  execFileSync('go', ['build', '-trimpath', '-o', file, './cmd/mercurius-connect'], { cwd: join(root, '..', 'connect'), stdio: 'inherit' });
  console.log('built ' + file);
} else if (mode === '--release' && TARGETS.includes(target ?? '')) {
  const pin = JSON.parse(readFileSync(join(root, '..', 'connect.json'), 'utf8'));
  const want = pin.sha256?.[target];
  if (typeof want !== 'string' || !/^[0-9a-f]{64}$/.test(want) || typeof pin.version !== 'string') {
    throw new Error(`no pinned hash for ${target} in clients/connect.json`);
  }
  const [os, arch] = target.split('-');
  const asset = `mercurius-connect-${os}-${arch}${os === 'windows' ? '.exe' : ''}`;
  const url = `https://github.com/opencck/mercurius-connect/releases/download/${pin.version}/${asset}`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`${url}: ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== want) {
    throw new Error(`${asset}: sha256 ${got}, clients/connect.json says ${want}`);
  }
  const file = out(os);
  writeFileSync(file, bytes);
  chmodSync(file, 0o755);
  console.log(`${asset} ${pin.version} sha256 ok -> ${file}`);
} else {
  console.error('usage: node build/connect.mjs --source | --release <' + TARGETS.join('|') + '>');
  process.exit(2);
}
