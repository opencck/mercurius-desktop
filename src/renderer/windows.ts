// The windows of the desktop: windows of the system made by the main process, each with the page of the app. The page
// says which window it is by its address (`?window=<id>`, none — the first one); the main process opens, places and
// closes them, and tells where the pointer was let go, so a tab dragged out of every window opens a new one there.
// spec: brief/client-app.md#окна-приложения (main repository)
import { decodePlace, MAIN_WINDOW, validWindowId } from '@opencck/mercurius-ui/protocol';
import type { WindowHost } from '@opencck/mercurius-ui/app';
import type { Bridge } from '../shared/bridge.js';

export function desktopWindowHost(bridge: Bridge, search: string): WindowHost {
  const asked = new URLSearchParams(search).get('window');
  const id = validWindowId(asked) ? asked : MAIN_WINDOW;
  return {
    id,
    places: true,
    dragOut: true,
    open: (other, at, place) => {
      void bridge.windowOpen(other, at, place).catch(() => undefined);
    },
    focus: (other) => bridge.windowFocus(other),
    close: () => bridge.windowClose(),
    pointer: () => bridge.windowPointer().catch(() => null),
    place: async () => decodePlace(await bridge.windowPlace().catch(() => null)),
    setPlace: (place) => bridge.windowSetPlace(place),
    onMoved: (fn) => bridge.onWindowMoved(fn),
    closeOther: (other) => bridge.windowCloseOther(other),
    onClosed: (fn) => bridge.onWindowClosed(fn),
  };
}
