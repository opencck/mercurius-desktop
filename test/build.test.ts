import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
const text = (file: string): Promise<string> => readFile(join(root, file), 'utf8');

describe('the build', () => {
  // Nuxt UI turns on its own colour mode by default: useDark() follows the theme of the system and takes the class
  // `dark` off the root after the settings put it there, so a light macOS opened every theme as light
  it('leaves the theme to the settings of the app, not to the colour mode of Nuxt UI', async () => {
    expect(await text('vite.config.ts')).toMatch(/ui\(\{[^)]*colorMode: false/);
  });

  // under the hardened runtime macOS gives silence instead of the microphone to an app without the entitlement: the
  // voice input of the page and the commands of the machine client (children of the app) heard nothing
  it('lets the macOS app and its children take the microphone', async () => {
    const builder = await text('electron-builder.yml');
    expect(builder).toMatch(/entitlements: resources\/entitlements\.mac\.plist/);
    expect(builder).toMatch(/entitlementsInherit: resources\/entitlements\.mac\.inherit\.plist/);
    expect(builder).toContain('NSMicrophoneUsageDescription');
    for (const file of ['resources/entitlements.mac.plist', 'resources/entitlements.mac.inherit.plist']) {
      const plist = await text(file);
      for (const key of ['com.apple.security.device.audio-input', 'com.apple.security.cs.allow-jit']) {
        expect(plist, file).toMatch(new RegExp(`<key>${key.replaceAll('.', '\\.')}</key>\\s*<true/>`));
      }
    }
  });

  // a photo or a video taken in the input: the app itself asks for the camera, its children never
  it('lets the macOS app, and not its children, take the camera', async () => {
    expect(await text('electron-builder.yml')).toContain('NSCameraUsageDescription');
    expect(await text('resources/entitlements.mac.plist')).toMatch(/<key>com\.apple\.security\.device\.camera<\/key>\s*<true\/>/);
    expect(await text('resources/entitlements.mac.inherit.plist')).not.toContain('device.camera');
  });
});
