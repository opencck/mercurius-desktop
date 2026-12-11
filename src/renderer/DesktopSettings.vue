<script setup lang="ts">
import { onMounted, ref } from 'vue';
import UButton from '@nuxt/ui/components/Button.vue';
import USwitch from '@nuxt/ui/components/Switch.vue';
import { t } from '@opencck/mercurius-ui';
import type { Bridge, DesktopPrefs, DesktopPrefsView } from '../shared/bridge.js';

// The settings of this computer under the shared ones: keep the app in the tray, start with the system, the shortcut
// that calls the window, notifications. Only those the system offers are shown.
// spec: brief/client-app.md#носители-и-возможности (main repository) — tray, notifications, autostart, shortcut (В12)
const props = defineProps<{ bridge: Bridge }>();
const prefs = ref<DesktopPrefsView | null>(null);

type Row = { key: keyof DesktopPrefs; available: keyof DesktopPrefsView['available'] };
const rows: Row[] = [
  { key: 'notifications', available: 'notifications' },
  { key: 'closeToTray', available: 'tray' },
  { key: 'autostart', available: 'autostart' },
  { key: 'shortcut', available: 'shortcut' },
  { key: 'updates', available: 'updates' },
];

async function set(key: keyof DesktopPrefs, value: boolean): Promise<void> {
  prefs.value = await props.bridge.setPref(key, value);
}

onMounted(async () => {
  prefs.value = await props.bridge.prefs();
});
</script>

<template>
  <div v-if="prefs !== null" class="flex flex-col gap-2 border-t border-default pt-3" data-desktop-settings>
    <template v-for="row in rows" :key="row.key">
      <USwitch
        v-if="prefs.available[row.available]" :model-value="prefs[row.key]" size="sm"
        :label="t('desktop.' + row.key)" :data-pref="row.key" @update:model-value="set(row.key, $event)"
      />
    </template>
    <div v-if="prefs.newer !== null" class="flex items-center gap-2 text-sm" data-newer>
      <span class="flex-1">{{ t('desktop.newer') }} {{ prefs.newer }} ({{ prefs.version }})</span>
      <UButton size="xs" color="primary" variant="soft" icon="i-lucide-external-link" @click="bridge.openRelease()">{{ t('desktop.openRelease') }}</UButton>
    </div>
    <p class="text-xs text-muted">Mercurius {{ prefs.version }}</p>
  </div>
</template>
