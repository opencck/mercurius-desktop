<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, shallowRef } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import { AppShell, CAPABILITIES, ChatScreen, ConsoleScreen, LinkConfirm, ManageScreen, SignIn, t, useLinkConfirm, useSettings } from '@opencck/mercurius-ui';
import type { ShellMode } from '@opencck/mercurius-ui';
import { clearDrafts, createImages, createSession, type Session } from '@opencck/mercurius-ui/app';
import { DESKTOP_CAPABILITIES } from './capabilities.js';
import { bridgeFetch, bridgePut } from './files.js';
import { ipcDial } from './ipc-dial.js';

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
const mode = ref<ShellMode>(settings.state.view);
const session = shallowRef<Session | null>(null);

const images = createImages((chat, file) => session.value!.fileUrl(chat, file), bridgeFetch(path => bridge.image(path)));
const agent = computed(() => session.value?.agent.value ?? null);
const shellState = computed(() => (agent.value === null ? 'connecting' : agent.value.connection));

/** Starts the protocol client over the links the main process dials for its account. */
function connect(address: string): void {
  signedIn.value = true;
  server.value = address;
  const s = createSession({
    server: address,
    putFile: bridgePut((path, bytes) => bridge.upload(path, bytes)),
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
  // drafts stay with the person who wrote them: the next one on this device does not read them
  clearDrafts();
  signedIn.value = false;
  waiting.value = false;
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

function setMode(next: ShellMode): void {
  mode.value = next;
  // the view of the chats chosen in the header is the one the device remembers; the management is not a view at start
  if (next !== 'manage') {
    settings.set('view', next);
  }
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
    <AppShell v-else :server="server" :state="shellState" :mode="mode" @sign-out="signOut" @update:mode="setMode">
      <UAlert v-if="!remembered" color="warning" variant="subtle" :description="t('notRemembered')" class="m-3" />
      <UAlert v-if="waiting" color="warning" variant="subtle" :description="t('waiting')" class="m-3" />
      <UAlert v-if="session.error.value !== ''" color="neutral" variant="subtle" :description="session.error.value" close class="m-3" @update:open="session.error.value = ''" />
      <!-- saving a file comes with the save dialog -->
      <template v-if="!waiting">
        <ConsoleScreen v-if="mode === 'console'" :session="session" :images="images" :open-link="openLink" />
        <ManageScreen v-else-if="mode === 'manage'" :session="session" :open-link="openLink" />
        <ChatScreen v-else :session="session" :images="images" :open-link="openLink" :download="null" />
      </template>
    </AppShell>
  </UApp>
</template>
