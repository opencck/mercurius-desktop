// A newer version of the desktop client: asked of the releases of its repository (a fixed address, never one a server
// names) at most once a day and offered to the person. Where the updater can install it — the Windows installer, the
// AppImage, the deb — the app installs it when the person says so; elsewhere the person opens the page of the
// release. Nothing is downloaded or installed without the person.
// spec: brief/client-app.md#выпуск-клиента-для-рабочего-стола (main repository)
// ref: references/hermes-agent/apps/desktop/electron-builder.config.cjs@e96221fa:L89-L101 (publish) — hermes feeds
//      electron-updater from the releases; here too, with the repository fixed in the build
// ref: references/hermes-agent/apps/desktop/electron/updater/mac.ts@e96221fa:L39-L41, L83-L96 — the version of the
//      feed must be the one offered, then download, verify and quitAndInstall; macOS is left out here: Squirrel takes
//      only a signed app, and this one has an ad-hoc signature

export const REPOSITORY = 'opencck/mercurius-desktop';
const LATEST = `https://api.github.com/repos/${REPOSITORY}/releases/latest`;
/** how often the releases are asked */
export const EVERY = 24 * 60 * 60 * 1000;
const TIMEOUT = 10_000;
const MAX_BODY = 256 * 1024;
const TAG = /^v(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;

export type Release = { version: string; url: string };

/** Whether version `b` (v1.2.3) is newer than `a` (1.2.3 or v1.2.3). */
export function newer(a: string, b: string): boolean {
  const pa = TAG.exec(a.startsWith('v') ? a : 'v' + a);
  const pb = TAG.exec(b);
  if (pa === null || pb === null) {
    return false;
  }
  for (let i = 1; i <= 3; i++) {
    const d = Number(pb[i]) - Number(pa[i]);
    if (d !== 0) {
      return d > 0;
    }
  }
  return false;
}

/** The release of an answer of GitHub, if it is one of this repository and not a draft or a pre-release. */
export function releaseOf(v: unknown): Release | null {
  if (typeof v !== 'object' || v === null) {
    return null;
  }
  const { tag_name: tag, draft, prerelease } = v as Record<string, unknown>;
  if (typeof tag !== 'string' || !TAG.test(tag) || draft === true || prerelease === true) {
    return null;
  }
  // the page is built here from the tag, not taken from the answer
  return { version: tag, url: `https://github.com/${REPOSITORY}/releases/tag/${tag}` };
}

/** The latest release, or null when there is none or the answer is not one. */
export async function latest(fetcher: typeof fetch = fetch): Promise<Release | null> {
  try {
    const res = await fetcher(LATEST, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'mercurius-desktop' },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!res.ok) {
      return null;
    }
    const text = await res.text();
    return text.length > MAX_BODY ? null : releaseOf(JSON.parse(text));
  } catch {
    return null;
  }
}

export type UpdateWay = 'install' | 'page';

/**
 * How this build takes a newer version: the updater installs it (the Windows installer; on Linux the AppImage, the
 * environment names its file, or the deb, the build marks it in resources/package-type), or the person opens the page.
 */
export function updateWay(platform: NodeJS.Platform, env: Record<string, string | undefined>, packageType: string | null): UpdateWay {
  if (platform === 'win32') {
    return 'install';
  }
  if (platform === 'linux' && ((env.APPIMAGE ?? '') !== '' || packageType === 'deb')) {
    return 'install';
  }
  return 'page';
}

/** Whether the version the updater found (1.2.3) is the release the person agreed to (v1.2.3). */
export function sameRelease(offered: Release | null, found: string): boolean {
  return offered !== null && offered.version === 'v' + found;
}

/**
 * The image of a release for macOS that fits the processor: the release page offers two, and an Intel one taken on
 * Apple Silicon runs under Rosetta and drags. `translated` — this app is an Intel build running under Rosetta now
 * (`app.runningUnderARM64Translation`): the computer is Apple Silicon all the same. null — not a tag of a release.
 */
export function macDownload(tag: string, arch: string, translated: boolean): string | null {
  if (!TAG.test(tag)) {
    return null;
  }
  const cpu = arch === 'arm64' || translated ? 'arm64' : 'x64';
  return `https://github.com/${REPOSITORY}/releases/download/${tag}/mercurius-desktop-${tag.slice(1)}-mac-${cpu}.dmg`;
}
