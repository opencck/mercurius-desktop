// What this carrier can do; the list and the way to provide it are the shared library's.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import { NO_CAPABILITIES, type Capabilities } from '@opencck/mercurius-ui/carrier';
import type { DesktopPrefsView } from '../shared/bridge.js';

/**
 * The desktop client: several agents and the save dialog always; the tray, notifications, starting with the system,
 * the shortcut and the encrypted store of chats as the main process says the system offers them (null — not asked
 * yet). Access to the machine comes with the built-in machine client.
 */
export function desktopCapabilities(available: DesktopPrefsView['available'] | null): Capabilities {
  return {
    ...NO_CAPABILITIES,
    multiAgent: true,
    saveDialog: true,
    tray: available?.tray ?? false,
    systemNotifications: available?.notifications ?? false,
    autostart: available?.autostart ?? false,
    globalShortcut: available?.shortcut ?? false,
    encryptedStore: available?.encrypted ?? false,
  };
}
