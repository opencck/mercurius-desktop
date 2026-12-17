// The companion of local dictation the desktop client carries: `resources/bin/<arch>/mercurius-tinyasr[.exe]` (next
// to the machine client, taken into the installer as `resources/bin/`), its model in `resources/tinyasr/` with the
// text of its licence (GPL-3.0-or-later) and the address of its source.
//   node build/tinyasr.mjs --source                        builds it from ../tinyasr for this system and takes the
//                                                          model (development)
//   node build/tinyasr.mjs --release <os> <x64|arm64>...   takes the released binaries and the model and checks their
//                                                          SHA-256 against tinyasr.json (installers)
// A file whose hash differs is not carried. With no release pinned yet the installer carries no local dictation and
// says so. tinyasr.json repeats clients/tinyasr.json of the main repository (a test there keeps them equal).
// spec: brief/client-app.md#локальная-диктовка (main repository)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OS = ['darwin', 'linux', 'windows'];
const ARCH = { x64: 'amd64', arm64: 'arm64' };
const [mode, ...rest] = process.argv.slice(2);
const pin = JSON.parse(readFileSync(join(root, 'tinyasr.json'), 'utf8'));
const fileName = (os) => (os === 'windows' ? 'mercurius-tinyasr.exe' : 'mercurius-tinyasr');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fail(message) {
  console.error(message);
  process.exit(2);
}

function bin(os, arch) {
  const dir = join(root, 'resources', 'bin', arch);
  mkdirSync(dir, { recursive: true });
  return join(dir, fileName(os));
}

/** The file, asked for again when the network fails for a moment (5xx, 429); what is not there is not. */
async function download(url) {
  for (let attempt = 1; ; attempt++) {
    let why;
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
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

/** The model files of the pinned commit of tinyasr, each checked; a local copy is taken when it is the same. */
async function model(local) {
  const dir = join(root, 'resources', 'tinyasr');
  mkdirSync(dir, { recursive: true });
  if (!/^[0-9a-f]{40}$/.test(pin.commit ?? '')) {
    fail('tinyasr.json: no commit of the companion');
  }
  const { repository, commit, sha256 } = pin.model ?? {};
  if (repository !== 'dkaraush/tinyasr' || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
    fail('tinyasr.json: no pinned model');
  }
  for (const [name, want] of Object.entries(sha256)) {
    if (!/^\w[\w.-]*$/.test(name) || name.includes('..') || !/^[0-9a-f]{64}$/.test(want)) {
      fail(`tinyasr.json: a bad model file ${name}`);
    }
    const near = local === null ? null : join(local, name);
    // a fixed address: the pinned commit of the repository of tinyasr, never one a server names
    const bytes = near !== null && existsSync(near) ? readFileSync(near) : await download(`https://raw.githubusercontent.com/${repository}/${commit}/models/${name}`);
    const got = sha(bytes);
    if (got !== want) {
      fail(`${name}: sha256 ${got}, tinyasr.json says ${want}`);
    }
    writeFileSync(join(dir, name), bytes);
    console.log(`${name} sha256 ok -> ${dir}`);
  }
  // the licence of the companion and its model, and where their source is
  const license = existsSync(join(root, '..', 'tinyasr', 'LICENSE'))
    ? readFileSync(join(root, '..', 'tinyasr', 'LICENSE'))
    : await download(`https://raw.githubusercontent.com/opencck/mercurius-tinyasr/${pin.commit}/LICENSE`);
  writeFileSync(join(dir, 'LICENSE'), license);
  writeFileSync(
    join(dir, 'SOURCE.txt'),
    `mercurius-tinyasr ${pin.version ?? '(development)'}, GPL-3.0-or-later: https://github.com/opencck/mercurius-tinyasr/tree/${pin.commit}\n` +
      `The model and the recogniser: tinyasr, GPL-3.0-or-later: https://github.com/${repository}/tree/${commit}\n`,
  );
}

if (mode === '--source') {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const source = join(root, '..', 'tinyasr');
  execFileSync('cargo', ['build', '--release', '--locked'], { cwd: source, stdio: 'inherit' });
  const file = bin(os, process.arch);
  copyFileSync(join(source, 'target', 'release', fileName(os)), file);
  chmodSync(file, 0o755);
  console.log('built ' + file);
  await model(join(source, 'references', 'tinyasr', 'models'));
} else if (mode === '--release' && OS.includes(rest[0] ?? '') && rest.length > 1) {
  const [os, ...arches] = rest;
  if (pin.version === null) {
    console.log('tinyasr.json pins no release yet: the installer carries no local dictation');
    mkdirSync(join(root, 'resources', 'tinyasr'), { recursive: true });
    process.exit(0);
  }
  if (typeof pin.version !== 'string' || !/^v\d+\.\d+\.\d+$/.test(pin.version)) {
    fail('tinyasr.json: a bad version');
  }
  for (const arch of arches) {
    if (!(arch in ARCH)) {
      fail('arch: x64 or arm64');
    }
    const target = `${os}-${ARCH[arch]}`;
    const want = pin.sha256?.[target];
    if (typeof want !== 'string' || !/^[0-9a-f]{64}$/.test(want)) {
      fail(`tinyasr.json: no hash for ${target}`);
    }
    const asset = `mercurius-tinyasr-${target}${os === 'windows' ? '.exe' : ''}`;
    const bytes = await download(`https://github.com/opencck/mercurius-tinyasr/releases/download/${pin.version}/${asset}`);
    const got = sha(bytes);
    if (got !== want) {
      fail(`${asset}: sha256 ${got}, tinyasr.json says ${want}`);
    }
    const file = bin(os, arch);
    writeFileSync(file, bytes);
    chmodSync(file, 0o755);
    console.log(`${asset} ${pin.version} sha256 ok -> ${file}`);
  }
  await model(null);
} else {
  fail('usage: node build/tinyasr.mjs --source | --release <darwin|linux|windows> <x64|arm64>...');
}
