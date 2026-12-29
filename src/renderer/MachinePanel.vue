<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import UBadge from '@nuxt/ui/components/Badge.vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UCheckbox from '@nuxt/ui/components/Checkbox.vue';
import UInput from '@nuxt/ui/components/Input.vue';
import USelect from '@nuxt/ui/components/Select.vue';
import USwitch from '@nuxt/ui/components/Switch.vue';
import { t } from '@opencck/mercurius-ui';
import type { Session } from '@opencck/mercurius-ui/app';
import type { Bridge, MachineChange, MachineEvent, MachineView } from '../shared/bridge.js';
import { takenFrom } from './unbound.js';

// The access of the agent to this computer: connect it with one button (a code of the agent, then the dialog of the
// main process), see whether the agent is here and what it did, pause it or switch it off, and choose what it may use.
// Every change that gives more goes through a dialog of the main process; this page cannot widen anything itself.
// spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента (main repository)
const props = defineProps<{ bridge: Bridge; session: Session }>();

const view = ref<MachineView | null>(null);
const error = ref('');
const busy = ref(false);
const network = ref('');
const project = ref('');

const agent = computed(() => props.session.agent.value);
const projects = computed(() => Object.values(agent.value.projects).map(p => ({ label: p.name, value: String(p.id) })));
const nameOf = (id: string): string => agent.value.projects[Number(id)]?.name ?? '#' + id;
const color = computed(() => {
  const s = view.value?.state;
  return view.value?.paused === true ? 'warning' : s === 'online' ? 'success' : s === 'refused' ? 'error' : s === 'pending' ? 'warning' : 'neutral';
});

async function connect(): Promise<void> {
  error.value = '';
  busy.value = true;
  try {
    const platform = await props.bridge.machinePlatform();
    const got = await props.session.machineCode(platform.os, platform.arch);
    if ('error' in got) {
      error.value = got.error;
      return;
    }
    // the main process asks the person in its own dialog before the client joins
    await props.bridge.machineJoin(got.server, got.serverKey, got.code);
  } finally {
    busy.value = false;
  }
}

async function change(c: MachineChange): Promise<void> {
  error.value = '';
  const next = await props.bridge.machineChange(c);
  if (next !== null) {
    view.value = next;
    // a folder chosen anew for a project it was taken from: the person means it, the agent hears it too
    if (c.op === 'projectFolder' && unbound.value[c.project] === true) {
      await giveBack(c.project);
    }
  }
}

// The agent may have been told, in its panel «Machines», that a project no longer gets the folder of this computer. The
// setting here stays the person's own, so it says what the agent does with it.
// spec: brief/connections.md#список-машин-и-отзыв (main repository)
/** projects the folder was taken from: whether this member may give it back */
const unbound = ref<Record<string, boolean>>({});
const bound = computed(() => Object.keys(view.value?.policy.projects ?? {}));
const online = computed(() => agent.value.connection === 'online' && agent.value.features.includes('machines'));
let reads = 0;
async function readUnbound(): Promise<void> {
  const id = view.value?.device?.id ?? null;
  const n = ++reads;
  if (id === null || !online.value) {
    return;
  }
  const out = await takenFrom(c => props.session.machines(c), id, bound.value);
  if (n === reads) {
    unbound.value = out;
  }
}
async function giveBack(p: string): Promise<void> {
  const id = view.value?.device?.id ?? null;
  if (id !== null) {
    const got = await props.session.machineAct('project:' + p, id, 'rebind');
    error.value = 'error' in got ? got.error : '';
    await readUnbound();
  }
}
// read again when the folders, the link or the machines of one of these projects change
watch(() => [online.value, view.value?.device?.id ?? 0, ...bound.value.map(p => `${p}:${String(agent.value.panels['machines:project:' + p] ?? 0)}`)].join('|'), () => void readUnbound(), { immediate: true });

function toggleShell(shell: string, on: boolean): void {
  const now = view.value?.policy.shells ?? [];
  const all = ['bash', 'cmd', 'powershell'];
  // an empty list means every shell: unticking one from it leaves the others
  const base = now.length === 0 ? all : now;
  void change({ op: 'shells', shells: on ? [...base, shell] : base.filter(s => s !== shell) });
}

function line(e: MachineEvent): string {
  const f = e.fields;
  const parts = [f.phase, f.op ?? f.shell ?? f.action, f.command ?? f.path ?? (f.host === undefined ? undefined : `${String(f.host)}:${String(f.port)}`), f.state, f.reason ?? f.message]
    .filter(x => x !== undefined && x !== null && x !== '');
  return parts.map(String).join(' · ');
}

const stops: (() => void)[] = [];
onMounted(async () => {
  view.value = await props.bridge.machine();
  stops.push(props.bridge.onMachine((v) => {
    view.value = v;
  }));
});
onUnmounted(() => stops.forEach(s => s()));
</script>

<template>
  <div v-if="view !== null" class="flex flex-col gap-4 p-4 text-sm" data-machine-panel>
    <p v-if="!view.available" class="text-muted">{{ t('machine.unavailable') }}</p>
    <template v-else>
      <div class="flex items-center gap-2">
        <UBadge :color="color" variant="subtle" data-machine-state>{{ view.paused ? t('machine.paused') : t('machine.state.' + view.state) }}</UBadge>
        <span v-if="view.device !== null" class="truncate text-xs text-muted" :title="view.device.fingerprint">{{ view.device.name }}</span>
      </div>
      <p class="text-xs text-muted">{{ t('machine.about') }}</p>

      <div v-if="!view.joined || view.state === 'refused'" class="flex flex-col gap-2">
        <UButton icon="i-lucide-monitor-smartphone" :loading="busy" data-machine-connect @click="connect">{{ t('machine.connect') }}</UButton>
      </div>
      <div v-else class="flex flex-wrap gap-2">
        <UButton v-if="!view.enabled" icon="i-lucide-power" data-machine-on @click="bridge.machineEnable(true)">{{ t('machine.on') }}</UButton>
        <template v-else>
          <UButton color="neutral" variant="outline" :icon="view.paused ? 'i-lucide-play' : 'i-lucide-pause'" data-machine-pause @click="bridge.machinePause(!view.paused)">
            {{ view.paused ? t('machine.resume') : t('machine.pause') }}
          </UButton>
          <UButton color="error" variant="soft" icon="i-lucide-power-off" data-machine-off @click="bridge.machineEnable(false)">{{ t('machine.off') }}</UButton>
        </template>
        <UButton v-if="view.screenActive" color="warning" variant="soft" icon="i-lucide-monitor-off" @click="bridge.machineScreenOff()">{{ t('machine.screenOff') }}</UButton>
        <UButton v-if="view.audioActive" color="warning" variant="soft" icon="i-lucide-mic-off" @click="bridge.machineAudioOff()">{{ t('machine.audioOff') }}</UButton>
        <UButton color="neutral" variant="ghost" icon="i-lucide-trash-2" data-machine-forget @click="bridge.machineForget()">{{ t('machine.forget') }}</UButton>
      </div>
      <p v-if="error !== ''" class="text-error" role="alert">{{ error }}</p>

      <section class="flex flex-col gap-2">
        <h3 class="font-medium">{{ t('machine.dir') }}</h3>
        <div class="flex items-center gap-2">
          <span class="min-w-0 flex-1 truncate font-mono text-xs" data-machine-dir>{{ view.dir ?? t('machine.dirDefault') }}</span>
          <UButton size="xs" color="neutral" variant="outline" @click="change({ op: 'workDir' })">{{ t('machine.choose') }}</UButton>
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-medium">{{ t('machine.projects') }}</h3>
        <div v-for="(path, id) in view.policy.projects" :key="id" class="flex items-center gap-2" data-machine-project>
          <span class="shrink-0">{{ nameOf(String(id)) }}</span>
          <span class="min-w-0 flex-1 truncate font-mono text-xs" :class="String(id) in unbound ? 'text-dimmed line-through' : ''" :title="path">{{ path }}</span>
          <template v-if="String(id) in unbound">
            <UBadge color="warning" variant="subtle" class="shrink-0" :title="t('machine.unboundAbout')" data-machine-unbound>{{ t('machine.unbound') }}</UBadge>
            <UButton v-if="unbound[String(id)]" size="xs" color="neutral" variant="outline" data-machine-give-back @click="giveBack(String(id))">{{ t('machine.giveBack') }}</UButton>
          </template>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :title="t('machine.unbind')" :aria-label="t('machine.unbind')" @click="change({ op: 'unbindProject', project: String(id) })" />
        </div>
        <div class="flex items-center gap-2">
          <USelect v-model="project" :items="projects" :placeholder="t('machine.project')" class="min-w-0 flex-1" />
          <UButton
            size="xs" color="neutral" variant="outline" :disabled="project === ''" data-machine-project-pick
            @click="change({ op: 'projectFolder', project: project, name: nameOf(project) })"
          >
            {{ t('machine.chooseFolder') }}
          </UButton>
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-medium">{{ t('machine.files') }}</h3>
        <p class="text-xs text-muted" data-machine-explorer>{{ t('machine.explorer') }}</p>
        <p v-if="view.policy.files.length === 0" class="text-xs text-muted">{{ t('machine.filesDefault') }}</p>
        <div v-for="f in view.policy.files" :key="f" class="flex items-center gap-2">
          <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ f }}</span>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('machine.remove')" @click="change({ op: 'removeFolder', path: f })" />
        </div>
        <UButton size="xs" color="neutral" variant="outline" icon="i-lucide-folder-plus" class="self-start" @click="change({ op: 'addFolder' })">{{ t('machine.addFolder') }}</UButton>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-medium">{{ t('machine.shells') }}</h3>
        <div class="flex flex-wrap gap-3">
          <UCheckbox
            v-for="s in ['bash', 'cmd', 'powershell']" :key="s" :label="s"
            :model-value="view.policy.shells.length === 0 || view.policy.shells.includes(s)" @update:model-value="toggleShell(s, $event === true)"
          />
        </div>
      </section>

      <section class="flex flex-col gap-2">
        <h3 class="font-medium">{{ t('machine.network') }}</h3>
        <p v-if="view.policy.network.length === 0" class="text-xs text-muted">{{ t('machine.networkNone') }}</p>
        <div v-for="n in view.policy.network" :key="n" class="flex items-center gap-2">
          <span class="min-w-0 flex-1 truncate font-mono text-xs">{{ n }}</span>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('machine.remove')" @click="change({ op: 'removeNetwork', entry: n })" />
        </div>
        <form class="flex gap-2" @submit.prevent="change({ op: 'addNetwork', entry: network }); network = ''">
          <UInput v-model="network" placeholder="host:port" class="min-w-0 flex-1" />
          <UButton type="submit" size="xs" color="neutral" variant="outline" :disabled="network.trim() === ''">{{ t('machine.add') }}</UButton>
        </form>
      </section>

      <USwitch :model-value="view.screen" :label="t('machine.screen')" @update:model-value="change({ op: 'screen', on: $event })" />
      <USwitch :model-value="view.audio" :label="t('machine.audio')" @update:model-value="change({ op: 'audio', on: $event })" />
      <USwitch :model-value="view.skills" :label="t('machine.skills')" data-machine-skills @update:model-value="change({ op: 'skills', on: $event })" />
      <USwitch :model-value="view.mcp" :label="t('machine.mcp')" data-machine-mcp @update:model-value="change({ op: 'mcp', on: $event })" />
      <USwitch :model-value="view.watch" :label="t('machine.watch')" data-machine-watch @update:model-value="change({ op: 'watch', on: $event })" />
      <USwitch :model-value="view.listen" :label="t('machine.listen')" data-machine-listen @update:model-value="change({ op: 'listen', on: $event })" />
      <USwitch :model-value="view.system" :label="t('machine.system')" data-machine-system @update:model-value="change({ op: 'system', on: $event })" />

      <section class="flex flex-col gap-1">
        <h3 class="font-medium">{{ t('machine.journal') }}</h3>
        <p v-if="view.journal.length === 0" class="text-xs text-muted">{{ t('machine.journalEmpty') }}</p>
        <ol class="flex max-h-64 flex-col-reverse gap-0.5 overflow-y-auto font-mono text-xs" data-machine-journal>
          <li v-for="(e, i) in view.journal" :key="i" class="break-words">
            <span class="text-muted">{{ e.at.slice(11, 19) }}</span> {{ e.event }} {{ line(e) }}
          </li>
        </ol>
      </section>
    </template>
  </div>
</template>
