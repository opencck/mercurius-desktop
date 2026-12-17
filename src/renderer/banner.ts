// The banner "the agent is connected to this computer": seen when the access starts, closed by the person, and not
// shown again for the same key of the computer — the tray and the button in the header keep telling the state.
// spec: brief/connections.md#окно-и-система-клиента-для-рабочего-стола (main repository)

type Online = { enabled: boolean; state: string; paused: boolean; device: { name: string; fingerprint: string } | null };
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

const KEY = 'mercurius.machineBannerClosed';

const online = (v: Online | null): v is Online => v !== null && v.enabled && v.state === 'online' && !v.paused;

/** Whether the banner is shown: the agent is connected and the person did not close it for this key. */
export function bannerShown(v: Online | null, storage: Storage): boolean {
  if (!online(v)) {
    return false;
  }
  try {
    return storage.getItem(KEY) !== (v.device?.fingerprint ?? '');
  } catch {
    return true;
  }
}

/** The person closed the banner: not shown again until the computer joins with another key. */
export function dismissBanner(v: Online | null, storage: Storage): void {
  try {
    storage.setItem(KEY, v?.device?.fingerprint ?? '');
  } catch {
    // no storage: closed until the window reloads
  }
}
