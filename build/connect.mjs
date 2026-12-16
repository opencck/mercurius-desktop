// The machine client the desktop client carries: `resources/bin/<arch>/mercurius-connect[.exe]` (arch as Electron
// names it: x64, arm64), taken into the installer as `resources/bin/`.
//   node build/connect.mjs --source [x64|arm64]           builds it from ../connect for this system (development)
//   node build/connect.mjs --release <os> <x64|arm64>...  takes the released binaries of the system and checks their
//                                                        SHA-256 against connect.json (installers)
// The same binary as by hand, never a second implementation; a binary whose hash differs is not carried.
// connect.json repeats clients/connect.json of the main repository (a test there keeps them equal).
// spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента (main repository)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OS = ['darwin', 'linux', 'windows'];
/** Electron's names of the processors → Go's */
const GOARCH = { x64: 'amd64', arm64: 'arm64' };
const [mode, ...rest] = process.argv.slice(2);

const fileName = (os) => (os === 'windows' ? 'mercurius-connect.exe' : 'mercurius-connect');

function out(os, arch) {
  const dir = join(root, 'resources', 'bin', arch);
  mkdirSync(dir, { recursive: true });
  return join(dir, fileName(os));
}

function fail(message) {
  console.error(message);
  process.exit(2);
}

/** The file, asked for again when the network or GitHub fails for a moment (5xx, 429); what is not there is not. */
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    let why;
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(60_000) });
      if (res.ok) {
        return Buffer.from(await res.arrayBuffer());
      }
      why = String(res.status);
      if (res.status < 500 && res.status !== 429) {
        fail(`${url}: ${why}`);
      }
    } catch (e) {
      why = e instanceof Error ? e.message : String(e);
    }
    if (attempt === 5) {
      fail(`${url}: ${why}`);
    }
    console.error(`${url}: ${why}, again in ${attempt * 10} s`);
    await new Promise((done) => setTimeout(done, attempt * 10_000));
  }
}

if (mode === '--source') {
  const arch = rest[0] ?? process.arch;
  if (!(arch in GOARCH)) {
    fail('arch: x64 or arm64');
  }
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const file = out(os, arch);
  execFileSync('go', ['build', '-trimpath', '-o', file, './cmd/mercurius-connect'], {
    cwd: join(root, '..', 'connect'),
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: os, GOARCH: GOARCH[arch] },
  });
  console.log('built ' + file);
} else if (mode === '--release' && OS.includes(rest[0] ?? '') && rest.length > 1) {
  const [os, ...arches] = rest;
  const pin = JSON.parse(readFileSync(join(root, 'connect.json'), 'utf8'));
  if (typeof pin.version !== 'string' || !/^v\d+\.\d+\.\d+$/.test(pin.version)) {
    fail('connect.json: no version');
  }
  for (const arch of arches) {
    if (!(arch in GOARCH)) {
      fail('arch: x64 or arm64');
    }
    const target = `${os}-${GOARCH[arch]}`;
    const want = pin.sha256?.[target];
    if (typeof want !== 'string' || !/^[0-9a-f]{64}$/.test(want)) {
      fail(`connect.json: no hash for ${target}`);
    }
    const asset = `mercurius-connect-${target}${os === 'windows' ? '.exe' : ''}`;
    // a fixed address: the release of the repository of the client, never one a server names
    const url = `https://github.com/opencck/mercurius-connect/releases/download/${pin.version}/${asset}`;
    const bytes = await download(url);
    const got = createHash('sha256').update(bytes).digest('hex');
    if (got !== want) {
      fail(`${asset}: sha256 ${got}, connect.json says ${want}`);
    }
    const file = out(os, arch);
    writeFileSync(file, bytes);
    chmodSync(file, 0o755);
    console.log(`${asset} ${pin.version} sha256 ok -> ${file}`);
  }
} else {
  fail('usage: node build/connect.mjs --source [x64|arm64] | --release <darwin|linux|windows> <x64|arm64>...');
}
