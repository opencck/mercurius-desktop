// spec: brief/client-app.md#окна-приложения (main repository)
import { describe, expect, it } from 'vitest';
import { areaOfPlace, boundsAtPoint, boundsOfPlace, over, placeOfBounds } from '../electron/window-place.js';

const left = { x: 0, y: 0, width: 1920, height: 1040 };
const right = { x: 1920, y: 0, width: 2560, height: 1400 };

describe('the place of a window', () => {
  it('keeps a window as shares of the work area of its screen and puts it back there', () => {
    const place = placeOfBounds({ x: 1920 + 256, y: 70, width: 1280, height: 1260 }, right, false);
    expect(place).toEqual({ screen: { x: 1920, y: 0, w: 2560, h: 1400 }, x: 0.1, y: 0.05, w: 0.5, h: 0.9, maximized: false });
    expect(boundsOfPlace(place, [left, right])).toEqual({ x: 2176, y: 70, width: 1280, height: 1260 });
  });

  it('puts a window of a screen that is gone on the nearest one, in the same shares', () => {
    const place = placeOfBounds({ x: 1920, y: 0, width: 1280, height: 1400 }, right, true);
    expect(areaOfPlace(place, [left])).toEqual(left);
    expect(boundsOfPlace(place, [left])).toEqual({ x: 0, y: 0, width: 960, height: 1040 });
    expect(boundsOfPlace(place, [])).toBeNull();
  });

  it('keeps a window within its screen and not smaller than a window may be', () => {
    const tiny = { screen: { x: 0, y: 0, w: 1920, h: 1040 }, x: 0.98, y: 0.98, w: 0.05, h: 0.05, maximized: false };
    expect(boundsOfPlace(tiny, [left])).toEqual({ x: 1200, y: 560, width: 720, height: 480 });
  });

  it('opens a new window under the pointer on the screen of the pointer', () => {
    expect(boundsAtPoint({ x: 3000, y: 500 }, { width: 1100, height: 760 }, [left, right])).toEqual({ x: 2450, y: 484, width: 1100, height: 760 });
    expect(boundsAtPoint({ x: 10, y: 1030 }, { width: 1100, height: 760 }, [left, right])).toEqual({ x: 0, y: 280, width: 1100, height: 760 });
    expect(over({ x: 10, y: 10 }, [left])).toBe(true);
    expect(over({ x: 1930, y: 10 }, [left])).toBe(false);
  });
});
