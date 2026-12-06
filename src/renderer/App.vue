<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import UApp from '@nuxt/ui/components/App.vue';
import UAlert from '@nuxt/ui/components/Alert.vue';
import { AppShell, ChatList, ChatView, ProjectList, SignIn, applyFrame, notSent, sent, t } from '@opencck/mercurius-ui';
import type { Chat, ConnectionState, Line, Project, ServerFrame, View } from '@opencck/mercurius-ui';

// The desktop client: the shared components of mercurius-ui over the bridge of the main process, which holds the key
// and the connection (spec: brief/connections.md#клиент-для-рабочего-стола, main repository).
const bridge = window.mercurius;

const signedIn = ref(false);
const remembered = ref(true);
const server = ref('');
const state = ref<ConnectionState>('idle');
const view = ref<View>('private');
const lines = ref<Line[]>([]);
const typing = ref(false);
const notice = ref('');
const signInNotice = ref('');
const projects = ref<Project[]>([]);
const chats = ref<Chat[]>([]);

let typingTimer: ReturnType<typeof setTimeout> | undefined;
const off: (() => void)[] = [];

function onFrame(frame: ServerFrame): void {
  switch (frame.type) {
    case 'projects':
      projects.value = frame.items;
      return;
    case 'chats':
      chats.value = frame.items;
      return;
    case 'typing':
      typing.value = true;
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => { typing.value = false; }, 6000);
      return;
    case 'answer':
    case 'error':
      notice.value = frame.type === 'answer' ? frame.text : frame.message;
      return;
    default:
      typing.value = false;
      lines.value = applyFrame(lines.value, frame);
  }
}

function clearSession(): void {
  lines.value = [];
  projects.value = [];
  chats.value = [];
  notice.value = '';
  typing.value = false;
  clearTimeout(typingTimer);
}

function onState(next: ConnectionState): void {
  state.value = next;
  if (next === 'offline' || next === 'refused' || next === 'idle') {
    lines.value = notSent(lines.value);
  }
  if (next === 'refused') {
    // the main process has forgotten the key: back to the sign-in form, address kept
    clearSession();
    signedIn.value = false;
    signInNotice.value = t('state.refused');
  }
  if (next === 'online') {
    // a new device is saved once the agent lets it in: ask again whether it was remembered
    void bridge.account().then((a) => { remembered.value = a.remembered; });
    void bridge.ask('projects');
    void bridge.ask('chats');
  }
}

onMounted(async () => {
  off.push(bridge.onFrame(onFrame), bridge.onState(onState));
  const account = await bridge.account();
  signedIn.value = account.signedIn;
  remembered.value = account.remembered;
  server.value = account.server;
  onState(account.state);
  await bridge.ready();
});

onUnmounted(() => off.forEach(f => f()));

async function signIn(address: string, secret: string): Promise<string | null> {
  const result = await bridge.signIn(address, secret);
  if (!result.ok) {
    return result.error;
  }
  server.value = result.server;
  remembered.value = result.remembered;
  signInNotice.value = '';
  clearSession();
  signedIn.value = true;
  return null;
}

async function signOut(): Promise<void> {
  await bridge.signOut();
  clearSession();
  signedIn.value = false;
}

async function send(text: string): Promise<boolean> {
  if (!(await bridge.send(text))) {
    return false;
  }
  lines.value = sent(lines.value, text);
  return true;
}

function press(data: string, messageId: string): void {
  void bridge.press(data, messageId);
}

function refresh(): void {
  void bridge.ask('projects');
  void bridge.ask('chats');
}
</script>

<template>
  <UApp>
    <SignIn v-if="!signedIn" :server="server" :notice="signInNotice" :sign-in="signIn" />
    <AppShell v-else :server="server" :state="state" :view="view" @select="view = $event" @sign-out="signOut">
      <UAlert v-if="!remembered" color="warning" variant="subtle" :description="t('notRemembered')" class="m-3" />
      <UAlert v-if="notice !== ''" color="neutral" variant="subtle" :description="notice" close class="m-3" @update:open="notice = ''" />
      <ChatView v-if="view === 'private'" :lines="lines" :typing="typing" :online="state === 'online'" :submit="send" @press="press" />
      <ChatList v-else-if="view === 'chats'" :chats="chats" @refresh="refresh" />
      <ProjectList v-else :projects="projects" @refresh="refresh" />
    </AppShell>
  </UApp>
</template>
