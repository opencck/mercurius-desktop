<script setup lang="ts">
import { bannerShown, dismissBanner } from './banner.js';
import { computed, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import UButton from '@nuxt/ui/components/Button.vue';
import USlideover from '@nuxt/ui/components/Slideover.vue';
import {
  AgentMenu, AppShell, CAPABILITIES, ChatScreen, ConsoleScreen, LinkConfirm, ManageScreen, NoticeBar, NoticeSettings, SignIn, t, useLinkConfirm, useSettings, ViewerWindow } from '@opencck/mercurius-ui';
import type { ShellMode } from '@opencck/mercurius-ui';
import { clearDrafts, VIEWER_HOST, viewerId, createAppWindow, createImages, createSession, NOTICE_SETTINGS, unreadOfProject, watchNotices, type AppWindow, type OfflineStore, type Session } from '@opencck/mercurius-ui/app';
import { desktopWindowHost } from './windows.js';
import type { FileRef } from '@opencck/mercurius-ui/protocol';
import { CARRIER_EDIT, type Capabilities } from '@opencck/mercurius-ui/carrier';
import { LOCAL_DICTATION, type DictationModel } from '@opencck/mercurius-ui/app';
import BotSignIn from './BotSignIn.vue';
import DesktopSettings from './DesktopSettings.vue';
import MachinePanel from './MachinePanel.vue';
import { desktopCapabilities } from './capabilities.js';
import { bridgeFetch, bridgePut, mediaAddress } from './files.js';
import { ipcDial } from './ipc-dial.js';
import type { AgentView, MachineView } from '../shared/bridge.js';

// The desktop client: the shared shell, settings, protocol client and state of mercurius-ui; the main process holds
// the keys of the agents and the socket and passes the texts of JSON-RPC over the bridge. Several agents, the tray,
// notifications, starting with the system, the shortcut and saving files are the main process's; this page asks.
// spec: brief/client-app.md#носители-и-возможности (main repository)
// spec: brief/connections.md#клиент-для-рабочего-стола (main repository)
const bridge = window.mercurius;
const settings = useSettings();
// spec: brief/client-app.md#окна-приложения (main repository) — this page is a window of the app
const windowHost = desktopWindowHost(bridge, location.search);
const win = shallowRef<AppWindow | null>(null);
// spec: brief/client-app.md#окно-просмотра (main repository) — or a window that shows one thing of a chat: not a window of the app
const viewing = viewerId(location.search);
provide(VIEWER_HOST, {
  open: (id) => {
    void bridge.viewerOpen(id).catch(() => undefined);
    return true;
  },
  close: () => bridge.windowClose(),
});
const capabilities = ref<Capabilities>(desktopCapabilities(null));
provide(CAPABILITIES, capabilities);
// spec: brief/client-app.md#вид-чат (main repository) — the menu of the right button asks the main process to copy, paste,
//      put a word of the spelling, copy a picture; the main process takes it only right after its own menu event
provide(CARRIER_EDIT, {
  edit: (command) => bridge.edit(command),
  replaceMisspelling: (word) => bridge.replaceMisspelling(word),
  copyImage: () => bridge.copyImage(),
  onSpelling: (fn) => bridge.onSpelling(fn),
});

// spec: brief/client-app.md#локальная-диктовка (main repository) — the models of this computer and their stream: the
//      sound goes to the companion through the main process and nowhere else
let localModels: DictationModel[] = [];
const localListeners = new Set<() => void>();
const readLocalModels = async (): Promise<void> => {
  localModels = (await bridge.localDictationModels().catch(() => [])).map(m => ({ ...m, local: true }));
  localListeners.forEach(fn => fn());
};
void readLocalModels();
bridge.onLocalDictationModels(() => void readLocalModels());
provide(LOCAL_DICTATION, {
  models: () => localModels,
  changed: (fn) => {
    localListeners.add(fn);
    return () => localListeners.delete(fn);
  },
  open: async (model) => {
    if (!(await bridge.localDictationOpen(model).catch(() => false))) {
      return null;
    }
    return {
      send: (pcm) => bridge.localDictationSend(pcm).catch(() => null),
      close: () => bridge.localDictationClose().catch(() => null),
      cancel: () => bridge.localDictationCancel(),
    };
  },
});

const signedIn = ref(false);
const remembered = ref(true);
const waiting = ref(false);
const server = ref('');
const signInNotice = ref('');
const mode = ref<ShellMode>(settings.state.view);
const session = shallowRef<Session | null>(null);
const agentList = ref<AgentView[]>([]);
const currentAgent = ref<string | null>(null);
/** a chat a notification named: the chat view opens it, then forgets it */
const startChat = ref<string | null>(null);
/** the access of the agent to this computer: the panel, and its state for the header and the banner */
const machineOpen = ref(false);
const machine = ref<MachineView | null>(null);
const machineOnline = computed(() => machine.value !== null && machine.value.enabled && machine.value.state === 'online' && !machine.value.paused);
/** the banner of the access: closed by the person, not shown again for the same key of the computer */
const bannerClosed = ref(0);
const machineBanner = computed(() => bannerClosed.value >= 0 && bannerShown(machine.value, localStorage));
function closeBanner(): void {
  dismissBanner(machine.value, localStorage);
  bannerClosed.value += 1;
}
/** the last file saved, to show in its folder */
const savedFile = ref<{ id: number; name: string } | null>(null);

const images = createImages((chat, file) => session.value!.fileUrl(chat, file), bridgeFetch((path, want) => bridge.image(path, want)), undefined,
  async (chat, file) => mediaAddress(await session.value!.streamUrl(chat, file)));
const agent = computed(() => session.value?.agent.value ?? null);
const shellState = computed(() => (agent.value === null ? 'connecting' : agent.value.connection));

/** The chats of the agent shown now, kept by the main process encrypted by the system. */
const offlineStore: OfflineStore = {
  readAll: async () => new Map(await bridge.offlineRead()),
  write: (key, value) => bridge.offlineWrite(key, value),
  remove: (key) => bridge.offlineRemove(key),
  clear: () => bridge.offlineClear(),
};

async function loadAgents(): Promise<void> {
  const list = await bridge.agents();
  agentList.value = list.items;
  currentAgent.value = list.current;
}

/** Starts the protocol client over the links the main process dials for the agent shown. */
function connect(address: string): void {
  signedIn.value = true;
  server.value = address;
  const s = createSession({
    server: address,
    putFile: bridgePut(bridge),
    looks: () => document.hasFocus(),
    ...(capabilities.value.encryptedStore ? { offline: offlineStore } : {}),
    dial: ipcDial(bridge, (policy) => s.usePolicy(policy)),
    onState: (next) => {
      // a device that waits for the owner's card: the agent closes the link on the decision, the next one is served
      waiting.value = next === 'pending';
      if (next === 'online') {
        // a new device is saved once the agent lets it in: ask again whether it was remembered
        void bridge.account().then((a) => { remembered.value = a.remembered; });
        void loadAgents();
      }
      if (next === 'refused') {
        // a revoked or refused device: the main process forgot it; the next agent, or the sign-in form
        end(t('state.refused'));
        void resume();
      }
    },
  });
  session.value = s;
  win.value?.dispose();
  win.value = viewing !== null ? null : createAppWindow({ session: s, host: windowHost, view: mode.value === 'console' ? 'console' : 'chat' });
  // the main process knows where the agent is: the address here is only what the shell shows
  s.start(address);
}

// a window other than the first opens in the view kept for it
watch(() => win.value?.self.value.view, (view) => {
  if (view !== undefined && win.value?.main === false && mode.value !== 'manage' && view !== mode.value) {
    mode.value = view;
  }
});

function end(why = ''): void {
  session.value?.stop();
  session.value = null;
  win.value?.dispose();
  win.value = null;
  images.clear();
  // drafts stay with the person who wrote them: the next one on this device does not read them
  clearDrafts();
  signedIn.value = false;
  waiting.value = false;
  signInNotice.value = why;
}

/** Shows the agent the main process has now, or the sign-in form. */
async function resume(): Promise<void> {
  await loadAgents();
  const account = await bridge.account();
  remembered.value = account.remembered;
  if (account.signedIn) {
    connect(account.server);
  } else if (currentAgent.value === null && agentList.value.length > 0) {
    await select(agentList.value[0]!.id);
  }
}

async function signIn(_address: string, line: string): Promise<string | null> {
  const result = await bridge.signIn(line);
  if (!result.ok) {
    return result.error;
  }
  remembered.value = result.remembered;
  signInNotice.value = '';
  connect(result.server);
  return null;
}

function signedInByBot(address: string): void {
  remembered.value = false;
  signInNotice.value = '';
  connect(address);
}

async function signOut(): Promise<void> {
  end();
  await bridge.signOut();
  await resume();
}

async function select(id: string): Promise<void> {
  end();
  if (await bridge.selectAgent(id)) {
    await resume();
  }
}

async function addAgent(): Promise<void> {
  end();
  await bridge.addAgent();
  await loadAgents();
}

async function forgetAgent(id: string): Promise<void> {
  end();
  await bridge.forgetAgent(id);
  await resume();
}

function setMode(next: ShellMode): void {
  mode.value = next;
  // the view of the chats chosen in the header is the one the device remembers (the first window) or the window keeps;
  // the management is not a view at start
  if (next !== 'manage') {
    if (win.value === null || win.value.main) {
      settings.set('view', next);
    }
    win.value?.update({ view: next });
  }
}

/**
 * A link of an answer opens in the system browser (the main process allows only http(s)), after the person agreed in
 * the dialog of the shared library.
 */
const openExternal = (url: string): void => {
  window.open(url, '_blank', 'noopener,noreferrer');
};
const links = useLinkConfirm(openExternal);
const openLink = (url: string): void => links.ask(url);

/** A file of a chat: the main process saves it where the person chose in the system dialog. */
async function download(chat: string, file: FileRef): Promise<void> {
  if (file.file === null || session.value === null) {
    return;
  }
  const result = await bridge.saveFile(await session.value.fileUrl(chat, file.file), file.name);
  if (result.saved) {
    savedFile.value = { id: result.id, name: result.name };
  } else if (!result.cancelled) {
    session.value.error.value = t('desktop.saveFailed');
  }
}

const stops: (() => void)[] = [];

onMounted(async () => {
  const prefs = await bridge.prefs();
  capabilities.value = desktopCapabilities(prefs.available);
  stops.push(watchNotices(agent, (n) => bridge.notify(n), () => ({
    card: t('desktop.noticeCard'), finished: t('desktop.noticeFinished'), file: t('desktop.noticeFile'), agent: 'Mercurius',
  }), { wants: kind => settings.state[NOTICE_SETTINGS[kind]] === 'on' }));
  // spec: brief/client-app.md#уведомления-и-отметки (main repository) — the unread of the project chosen on the icon, and a chat read when the window is looked at
  if (viewing === null) {
    stops.push(watch(() => unreadOfProject(agent.value, win.value?.self.value.project ?? null), n => bridge.unread(n)));
  }
  const seen = (): void => session.value?.seen();
  window.addEventListener('focus', seen);
  stops.push(() => window.removeEventListener('focus', seen));
  stops.push(bridge.onOpenChat((chat) => {
    mode.value = 'chat';
    startChat.value = chat;
  }));
  stops.push(bridge.onSelectAgent((id) => void select(id)));
  machine.value = await bridge.machine();
  stops.push(bridge.onMachine((v) => {
    machine.value = v;
  }));
  await resume();
});

onUnmounted(() => {
  session.value?.stop();
  stops.forEach(stop => stop());
});
</script>

<template>
  <UApp>
    <LinkConfirm :links="links" :question="t('openLink')" />
    <AppShell v-if="!signedIn || session === null || agent === null" :signed-in="false">
      <template #settings>
        <DesktopSettings :bridge="bridge" />
      </template>
      <SignIn :with-address="false" :notice="signInNotice" :sign-in="signIn">
        <BotSignIn :bridge="bridge" :open-link="openExternal" @signed-in="signedInByBot" />
        <p v-if="agentList.length > 0" class="mt-3 text-xs text-muted">
          <button v-for="a in agentList" :key="a.id" type="button" class="me-3 underline" data-other-agent @click="select(a.id)">
            {{ a.title !== '' ? a.title : a.server.replace(/^https:\/\//, '') }}
          </button>
        </p>
      </SignIn>
    </AppShell>
    <ViewerWindow v-else-if="viewing !== null" :id="viewing" :session="session" :images="images" :download="download" :open-link="openLink" />
    <AppShell v-else :server="server" :state="shellState" :mode="mode" :session="session" :open-link="openLink" @sign-out="signOut" @update:mode="setMode">
      <template #agent>
        <AgentMenu :agents="agentList" :current="currentAgent" @select="select" @add="addAgent" @forget="forgetAgent" />
      </template>
      <!-- spec: brief/client-app.md#доступ-агента-к-устройству-из-клиента (main repository) — beside the dictation -->
      <template #device>
        <UButton
          size="sm" variant="ghost" :color="machineOnline ? 'success' : 'neutral'" icon="i-lucide-monitor-smartphone"
          :aria-label="t('machine.title')" :title="t('machine.title')" data-machine-button @click="machineOpen = true"
        />
      </template>
      <template #settings>
        <NoticeSettings v-if="capabilities.systemNotifications" :settings="settings" />
        <DesktopSettings :bridge="bridge" />
      </template>
      <USlideover v-model:open="machineOpen" side="right" :title="t('machine.title')" :ui="{ body: 'p-0 sm:p-0' }">
        <template #body>
          <MachinePanel :bridge="bridge" :session="session" />
        </template>
      </USlideover>
      <UAlert v-if="machineBanner" color="success" variant="subtle" icon="i-lucide-monitor-smartphone" :description="t('machine.banner')" class="mx-3 mt-3 w-auto" close data-machine-banner @update:open="closeBanner" />
      <UAlert v-if="!remembered" color="warning" variant="subtle" :description="t('notRemembered')" class="mx-3 mt-3 w-auto" />
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="mx-3 mt-3 w-auto" />
      <!-- the error of the session: a strip with room on every side, a passing one closes by itself -->
      <NoticeBar :text="session.error.value" :seconds="12" @close="session.error.value = ''" />
      <UAlert
        v-if="savedFile !== null" color="success" variant="subtle" icon="i-lucide-file-check" class="mx-3 mt-3 w-auto" close data-saved-file
        :description="t('desktop.saved') + ' ' + savedFile.name"
        :actions="[{ label: t('desktop.showInFolder'), onClick: () => bridge.showSaved(savedFile!.id) }]"
        @update:open="savedFile = null"
      />
      <template v-if="!waiting">
        <ConsoleScreen v-if="mode === 'console'" :session="session" :images="images" :open-link="openLink" :download="download" :win="win ?? undefined" />
        <ManageScreen v-else-if="mode === 'manage'" :session="session" :open-link="openLink" v-bind="win === null ? {} : { placeStore: win.place }" />
        <ChatScreen v-else :session="session" :images="images" :open-link="openLink" :download="download" :start="startChat" :win="win ?? undefined" @started="startChat = null" />
      </template>
    </AppShell>
  </UApp>
</template>
