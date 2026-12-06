<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { ConnectionState } from '../shared/bridge.js';
import type { Chat, Project, ServerFrame } from '../shared/frames.js';
import { applyFrame, notSent, sent, type Line } from './chat.js';
import { t } from './i18n.js';
import SignIn from './components/SignIn.vue';
import ChatView from './components/ChatView.vue';
import ChatList from './components/ChatList.vue';
import ProjectList from './components/ProjectList.vue';

const bridge = window.mercurius;

const signedIn = ref(false);
const remembered = ref(true);
const server = ref('');
const state = ref<ConnectionState>('idle');
const view = ref<'private' | 'chats' | 'projects'>('private');
const lines = ref<Line[]>([]);
const typing = ref(false);
const notice = ref('');
const signInNotice = ref('');
const projects = ref<Project[]>([]);
const chats = ref<Chat[]>([]);

let typingTimer: ReturnType<typeof setTimeout> | undefined;
const off: (() => void)[] = [];

const stateColor = computed(() => (state.value === 'online' ? 'success' : state.value === 'refused' ? 'error' : 'neutral'));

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

function clearSession(): void {
  lines.value = [];
  projects.value = [];
  chats.value = [];
  notice.value = '';
  typing.value = false;
  clearTimeout(typingTimer);
}

function signedInNow(address: string, isRemembered: boolean): void {
  server.value = address;
  remembered.value = isRemembered;
  signInNotice.value = '';
  clearSession();
  signedIn.value = true;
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
    <SignIn v-if="!signedIn" :server="server" :notice="signInNotice" @signed-in="signedInNow" />
    <div v-else class="flex h-screen">
      <nav class="flex w-56 flex-col gap-1 border-r border-default p-3">
        <div class="mb-2 truncate text-sm text-muted" :title="server">{{ server }}</div>
        <UBadge :color="stateColor" variant="subtle" class="mb-3 self-start">{{ t('state.' + state) }}</UBadge>
        <UButton :variant="view === 'private' ? 'soft' : 'ghost'" icon="i-lucide-message-circle" @click="view = 'private'">{{ t('privateChat') }}</UButton>
        <UButton :variant="view === 'chats' ? 'soft' : 'ghost'" icon="i-lucide-messages-square" @click="view = 'chats'">{{ t('chats') }}</UButton>
        <UButton :variant="view === 'projects' ? 'soft' : 'ghost'" icon="i-lucide-folder" @click="view = 'projects'">{{ t('projects') }}</UButton>
        <div class="flex-1" />
        <UButton variant="ghost" color="neutral" icon="i-lucide-log-out" @click="signOut">{{ t('signOut') }}</UButton>
      </nav>
      <main class="flex min-w-0 flex-1 flex-col">
        <UAlert v-if="!remembered" color="warning" variant="subtle" :description="t('notRemembered')" class="m-3" />
        <UAlert v-if="notice !== ''" color="neutral" variant="subtle" :description="notice" close class="m-3" @update:open="notice = ''" />
        <ChatView v-if="view === 'private'" :lines="lines" :typing="typing" :online="state === 'online'" :submit="send" @press="press" />
        <ChatList v-else-if="view === 'chats'" :chats="chats" @refresh="refresh" />
        <ProjectList v-else :projects="projects" @refresh="refresh" />
      </main>
    </div>
  </UApp>
</template>
