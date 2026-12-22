// The mark on the icon of the tray while the agent works on this computer or its screen or sound goes out: a round dot
// in the corner, its colour says what — the strip over the screen hides by itself, the dot stays until it is over.
// spec: brief/connections.md#живой-экран-и-звук (main repository)

export type Going = 'screen' | 'sound' | 'both' | 'work' | null;

/** red, green, blue of the dot */
export const COLOURS: Record<NonNullable<Going>, [number, number, number]> = {
  screen: [59, 130, 246],
  sound: [245, 158, 11],
  both: [239, 68, 68],
  work: [34, 197, 94],
};

export const goingOf = (screen: boolean, sound: boolean, work = false): Going => (screen && sound ? 'both' : screen ? 'screen' : sound ? 'sound' : work ? 'work' : null);

/** The unread count a page says, as the system takes it: a whole number up to 99; null — not a count. */
export const countOf = (n: unknown): number | null => (typeof n === 'number' && Number.isInteger(n) && n >= 0 ? Math.min(99, n) : null);

/** Draws the dot into a bitmap (BGRA, premultiplied) of an icon, in its lower right corner, with a clear rim. */
export function withDot(bitmap: Uint8Array, width: number, height: number, going: NonNullable<Going>): Uint8Array {
  const out = Uint8Array.from(bitmap);
  const [r, g, b] = COLOURS[going];
  const radius = Math.max(3, Math.round(Math.min(width, height) * 0.27));
  const cx = width - radius - 0.5;
  const cy = height - radius - 0.5;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const away = Math.hypot(x - cx, y - cy);
      const at = (y * width + x) * 4;
      if (away <= radius) {
        out.set([b, g, r, 255], at);
      } else if (away <= radius + 1.2) {
        out.set([0, 0, 0, 0], at);
      }
    }
  }
  return out;
}
