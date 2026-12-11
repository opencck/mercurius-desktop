<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef, watch } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import { AppShell, CAPABILITIES, LinkConfirm, ProjectList, SignIn, t, useLinkConfirm, useSettings } from '@opencck/mercurius-ui';
import type { View, ViewKind } from '@opencck/mercurius-ui';
import { own, personalChat } from '@opencck/mercurius-ui/state';
import { DESKTOP_CAPABILITIES } from './capabilities.js';
import ChatPane from './components/ChatPane.vue';
import ChatsPane from './components/ChatsPane.vue';
import { bridgeFetch, createImages } from './images.js';
import { ipcDial } from './ipc-dial.js';
import { createSession, type Session } from './session.js';

// The desktop client: the shared shell, settings, protocol client and state of mercurius-ui; the main process holds
// the key and the socket and passes the texts of JSON-RPC over the bridge.
// spec: brief/client-app.md#носители-и-возможности (main repository)
// spec: brief/connections.md#клиент-для-рабочего-стола (main repository)
const bridge = window.mercurius;
const settings = useSettings();
provide(CAPABILITIES, ref(DESKTOP_CAPABILITIES));

const signedIn = ref(false);
const remembered = ref(true);
const waiting = ref(false);
const server = ref('');
const signInNotice = ref('');
const section = ref<View>('private');
const mode = ref<ViewKind>(settings.state.view);
const opened = ref<string | null>(null);
const session = shallowRef<Session | null>(null);

const images = createImages((chat, file) => session.value!.fileUrl(chat, file), bridgeFetch(path => bridge.image(path)));
const agent = computed(() => session.value?.agent.value ?? null);
const personal = computed(() => (agent.value === null || agent.value.member === null ? null : personalChat(agent.value.member.id)));
const openedChat = computed(() => (opened.value === null ? null : own(agent.value?.chats ?? {}, opened.value) ?? null));
const projects = computed(() => Object.values(agent.value?.projects ?? {}));
// the shell's badge has no word for a device waiting for the owner (the alert below says it): shown as connecting
const shellState = computed(() => (agent.value === null ? 'connecting' : agent.value.connection));

// the member's own chat is known after the hello: it is shown first
watch(personal, (chat) => {
  if (chat !== null) {
    void session.value?.open(chat);
  }
});

/** Starts the protocol client over the links the main process dials for its account. */
function connect(address: string): void {
  signedIn.value = true;
  server.value = address;
  const s = createSession({
    server: address,
    dial: ipcDial(bridge, (policy) => s.usePolicy(policy)),
    onState: (next) => {
      // a device that waits for the owner's card: the agent closes the link on the decision, the next one is served
      waiting.value = next === 'pending';
      if (next === 'online') {
        // a new device is saved once the agent lets it in: ask again whether it was remembered
        void bridge.account().then((a) => { remembered.value = a.remembered; });
      }
      if (next === 'refused') {
        // a revoked or refused device: back to the sign-in form
        end(t('state.refused'));
      }
    },
  });
  session.value = s;
  // the main process knows where the agent is: the address here is only what the shell shows
  s.start(address);
}

function end(why = ''): void {
  session.value?.stop();
  session.value = null;
  images.clear();
  signedIn.value = false;
  waiting.value = false;
  opened.value = null;
  section.value = 'private';
  signInNotice.value = why;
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

async function signOut(): Promise<void> {
  end();
  await bridge.signOut();
}

function select(next: View): void {
  section.value = next;
  opened.value = null;
  if (next === 'chats') {
    void session.value?.refreshChats();
  } else if (next === 'projects') {
    void session.value?.refreshProjects();
  }
}

function openChat(chat: string): void {
  opened.value = chat;
  void session.value?.open(chat);
}

function setMode(next: ViewKind): void {
  mode.value = next;
  // the switch in the header is the choice the device remembers
  settings.set('view', next);
}

/**
 * A link of an answer opens in the system browser (the main process allows only http(s)), after the person agreed in
 * the dialog of the shared library.
 */
const links = useLinkConfirm((url) => window.open(url, '_blank', 'noopener,noreferrer'));
const openLink = (url: string): void => links.ask(url);

onMounted(async () => {
  const account = await bridge.account();
  remembered.value = account.remembered;
  if (account.signedIn) {
    connect(account.server);
  }
});

onUnmounted(() => session.value?.stop());
</script>

<template>
  <UApp>
    <LinkConfirm :links="links" :question="t('openLink')" />
    <AppShell v-if="!signedIn || session === null || agent === null" :signed-in="false">
      <SignIn :with-address="false" :notice="signInNotice" :sign-in="signIn" />
    </AppShell>
    <AppShell v-else :server="server" :state="shellState" :view="section" :mode="mode" @select="select" @sign-out="signOut" @update:mode="setMode">
      <UAlert v-if="!remembered" color="warning" variant="subtle" :description="t('notRemembered')" class="m-3" />
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="m-3" />
      <UAlert v-if="session.error.value !== ''" color="neutral" variant="subtle" :description="session.error.value" close class="m-3" @update:open="session.error.value = ''" />
      <template v-if="!waiting">
        <template v-if="section === 'private'">
          <ChatPane v-if="personal !== null" :session="session" :chat="personal" :title="t('privateChat')" can-write buttons :images="images" :open-link="openLink" :download="null" />
          <p v-else class="p-4 text-sm text-muted">{{ t('state.' + agent.connection) }}</p>
        </template>
        <template v-else-if="section === 'chats'">
          <ChatPane v-if="opened !== null" :session="session" :chat="opened" :title="openedChat?.title ?? ''" :can-write="openedChat?.canWrite ?? false" :buttons="false" :images="images" :open-link="openLink" :download="null" @back="opened = null" />
          <ChatsPane v-else :agent="agent" @open="openChat" @refresh="session.refreshChats()" />
        </template>
        <ProjectList v-else :projects="projects" @refresh="session.refreshProjects()" />
      </template>
    </AppShell>
  </UApp>
</template>
