// A newer version of the desktop client: asked of the releases of its repository (a fixed address, never one a server
// names) at most once a day, and only offered — the person opens the page of the release and installs it. Nothing is
// downloaded or installed by itself.
// spec: brief/client-app.md#выпуск-клиента-для-рабочего-стола (main repository)
// ref: references/hermes-agent/apps/desktop/electron-builder.config.cjs@e96221fa:L89-L101 (publish) — hermes feeds
//      electron-updater, which downloads and installs; here only the version is asked and offered to the person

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
