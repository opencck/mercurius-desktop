// Where a window of the app stands, as the server keeps it: the frame of the screen it was on (its work area) and its
// place there in shares of that frame. A window comes back on the same screen; when that screen is gone — on the one
// nearest to where it was, in the same shares, so a window of the left half stays the left half of another screen.
// spec: brief/client-app.md#окна-приложения (main repository)
import type { WindowPlace } from '@opencck/mercurius-ui/protocol';

export type Rect = { x: number; y: number; width: number; height: number };

export const MIN_WIDTH = 720;
export const MIN_HEIGHT = 480;

const round4 = (n: number): number => Math.round(Math.min(1, Math.max(0, n)) * 10_000) / 10_000;

/** The place of a window on the work area of its screen. */
export function placeOfBounds(bounds: Rect, area: Rect, maximized: boolean): WindowPlace {
  return {
    screen: { x: area.x, y: area.y, w: area.width, h: area.height },
    x: round4((bounds.x - area.x) / area.width),
    y: round4((bounds.y - area.y) / area.height),
    w: round4(bounds.width / area.width),
    h: round4(bounds.height / area.height),
    maximized,
  };
}

const centre = (r: Rect): { x: number; y: number } => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** The work area a place belongs to: the same frame, else the nearest one to it; null — no screens. */
export function areaOfPlace(place: WindowPlace, areas: Rect[]): Rect | null {
  const same = areas.find(a => a.x === place.screen.x && a.y === place.screen.y && a.width === place.screen.w && a.height === place.screen.h);
  if (same !== undefined) {
    return same;
  }
  const was = centre({ x: place.screen.x, y: place.screen.y, width: place.screen.w, height: place.screen.h });
  let best: Rect | null = null;
  let distance = Infinity;
  for (const a of areas) {
    const c = centre(a);
    const d = (c.x - was.x) ** 2 + (c.y - was.y) ** 2;
    if (d < distance) {
      distance = d;
      best = a;
    }
  }
  return best;
}

/** The bounds of a window at its place, within its work area and not smaller than a window may be. */
export function boundsOfPlace(place: WindowPlace, areas: Rect[]): Rect | null {
  const area = areaOfPlace(place, areas);
  if (area === null) {
    return null;
  }
  const width = Math.min(area.width, Math.max(MIN_WIDTH, Math.round(place.w * area.width)));
  const height = Math.min(area.height, Math.max(MIN_HEIGHT, Math.round(place.h * area.height)));
  const x = Math.min(area.x + area.width - width, Math.max(area.x, area.x + Math.round(place.x * area.width)));
  const y = Math.min(area.y + area.height - height, Math.max(area.y, area.y + Math.round(place.y * area.height)));
  return { x, y, width, height };
}

/** A new window where a tab was let go: its title bar under the pointer, within the screen of the pointer. */
export function boundsAtPoint(point: { x: number; y: number }, size: { width: number; height: number }, areas: Rect[]): Rect {
  const area = areas.find(a => point.x >= a.x && point.x < a.x + a.width && point.y >= a.y && point.y < a.y + a.height) ?? areas[0]
    ?? { x: 0, y: 0, width: size.width, height: size.height };
  const width = Math.min(area.width, size.width);
  const height = Math.min(area.height, size.height);
  const x = Math.min(area.x + area.width - width, Math.max(area.x, Math.round(point.x - width / 2)));
  const y = Math.min(area.y + area.height - height, Math.max(area.y, Math.round(point.y - 16)));
  return { x, y, width, height };
}

/** the smallest window of the viewer, and the step a next one stands aside by */
export const VIEWER_SIZE = { width: 360, height: 280 };
const ASIDE = 24;

/** Where a window of the viewer opens: where the last one stood, a step aside for each that is open; null — in the middle. */
export function viewerBounds(last: Rect | null, open: number, areas: Rect[]): Rect | null {
  const area = last === null ? undefined : areas.find(a => last.x + last.width / 2 >= a.x && last.x + last.width / 2 < a.x + a.width && last.y >= a.y - ASIDE && last.y < a.y + a.height);
  if (last === null || area === undefined) {
    return null;
  }
  const width = Math.min(area.width, Math.max(VIEWER_SIZE.width, last.width));
  const height = Math.min(area.height, Math.max(VIEWER_SIZE.height, last.height));
  return {
    x: Math.min(area.x + area.width - width, Math.max(area.x, last.x + ASIDE * open)),
    y: Math.min(area.y + area.height - height, Math.max(area.y, last.y + ASIDE * open)),
    width, height,
  };
}

/** Whether a point of the desktop is over one of the rectangles (the windows of the app). */
export const over = (point: { x: number; y: number }, rects: Rect[]): boolean =>
  rects.some(r => point.x >= r.x && point.x < r.x + r.width && point.y >= r.y && point.y < r.y + r.height);
