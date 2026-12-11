// What this carrier can do; the list and the way to provide it are the shared library's.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import { NO_CAPABILITIES, type Capabilities } from '@opencck/mercurius-ui/carrier';

/**
 * The desktop client as it is now: no tray, system notifications, save dialog, encrypted history, several agents or
 * access to the machine yet (later stages build them); autostart and the global shortcut come with stage 9.
 */
export const DESKTOP_CAPABILITIES: Capabilities = { ...NO_CAPABILITIES };
