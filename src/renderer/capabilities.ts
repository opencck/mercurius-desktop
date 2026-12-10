// What this carrier can do. The code asks a capability, never the carrier.
// spec: brief/client-app.md#носители-и-возможности (main repository)
import type { InjectionKey, Ref } from 'vue';

export type Capability = 'telegramInitData' | 'telegramOidc' | 'install' | 'systemNotifications' | 'tray' | 'autostart'
  | 'globalShortcut' | 'saveDialog' | 'encryptedStore' | 'multiAgent' | 'machineAccess';

export type Capabilities = Readonly<Record<Capability, boolean>>;

export const NO_CAPABILITIES: Capabilities = {
  telegramInitData: false, telegramOidc: false, install: false, systemNotifications: false, tray: false, autostart: false,
  globalShortcut: false, saveDialog: false, encryptedStore: false, multiAgent: false, machineAccess: false,
};

/** what the carrier can do now; the web learns part of it from the agent after start */
export const CAPABILITIES: InjectionKey<Readonly<Ref<Capabilities>>> = Symbol('capabilities');

/**
 * The desktop client as it is now: no tray, system notifications, save dialog, encrypted history, several agents or
 * access to the machine yet (later stages build them); autostart and the global shortcut come with stage 9.
 */
export const DESKTOP_CAPABILITIES: Capabilities = { ...NO_CAPABILITIES };
