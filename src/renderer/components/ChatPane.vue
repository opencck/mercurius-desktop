<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import UTextarea from '@nuxt/ui/components/Textarea.vue';
import { MessageText, t } from '@opencck/mercurius-ui';
import type { FileRef } from '@opencck/mercurius-ui/protocol';
import { emptyConversation, liveStream, own, pendingOf } from '@opencck/mercurius-ui/state';
import { isImage, type Images } from '../images.js';
import { AGENT_NAME, type Session } from '../session.js';

// One conversation: the page of the history and the live events through the state reducers, the answer being
// written, own sends with their state, the input. Text of the agent and of people is drawn by MessageText or as
// text — never as markup; links open only after a confirmation.
// spec: brief/client-app.md#протокол-клиентского-приложения (main repository)
// spec: brief/client-app.md#вид-чат-и-вид-консоль — the full chat view comes later; this is its base
const props = defineProps<{
  session: Session;
  chat: string;
  title: string;
  canWrite: boolean;
  /** buttons of messages work in the member's own chat only */
  buttons: boolean;
  images: Images;
  openLink: (url: string) => void;
  /** null — files are named only (no way to save one here) */
  download: ((chat: string, file: FileRef) => void) | null;
}>();
const emit = defineEmits<{ back: [] }>();

const agent = computed(() => props.session.agent.value);
const conversation = computed(() => own(agent.value.conversations, props.chat) ?? emptyConversation(props.chat));
const draft = computed(() => liveStream(conversation.value));
const sends = computed(() => pendingOf(agent.value, props.chat).filter(p => p.status !== 'sent'));
const online = computed(() => agent.value.connection === 'online');
const working = computed(() => draft.value !== null || conversation.value.status === 'working');
const resolve = computed(() => props.images.resolver(props.chat));

const text = ref('');
const list = ref<HTMLElement | null>(null);

watch(() => [conversation.value.messages.length, draft.value?.text.length, sends.value.length], async () => {
  await nextTick();
  list.value?.scrollTo({ top: list.value.scrollHeight });
});

function submit(): void {
  if (props.session.send(props.chat, text.value)) {
    text.value = '';
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    submit();
  }
}

function imageOf(f: FileRef): string | null {
  // read the version so a picture that finished loading draws
  void props.images.version.value;
  return f.file !== null && isImage(f.name, f.mime) ? props.images.url(props.chat, f.file) : null;
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col" data-chat-pane>
    <div class="flex shrink-0 items-center gap-2 border-b border-default px-3 py-2">
      <UButton v-if="!buttons" size="xs" variant="ghost" color="neutral" icon="i-lucide-arrow-left" :aria-label="t('back')" @click="emit('back')" />
      <span class="truncate font-medium">{{ title }}</span>
      <div class="flex-1" />
      <UButton v-if="working" size="xs" color="error" variant="soft" icon="i-lucide-square" :disabled="!online" data-stop @click="session.stopRun(chat)">{{ t('stop') }}</UButton>
    </div>
    <div ref="list" class="flex-1 space-y-3 overflow-y-auto p-4">
      <div v-if="typeof conversation.older === 'number'" class="flex justify-center">
        <UButton size="xs" variant="ghost" icon="i-lucide-chevrons-up" @click="session.older(chat)">{{ t('olderMessages') }}</UButton>
      </div>
      <p v-if="conversation.messages.length === 0 && draft === null && sends.length === 0" class="text-sm text-muted">{{ t('empty') }}</p>
      <div v-for="m in conversation.messages" :key="m.id" class="flex" :class="m.author === 'person' ? 'justify-end' : 'justify-start'" data-message>
        <div class="max-w-[85%] min-w-0 rounded-lg px-3 py-2" :class="m.author === 'person' ? 'bg-primary/15' : 'bg-elevated'">
          <p class="mb-1 text-xs text-dimmed">{{ m.author === 'bot' ? (m.name || AGENT_NAME) : m.name }}<span v-if="m.editedAt !== null"> · {{ t('edited') }}</span></p>
          <MessageText v-if="m.author === 'bot'" :text="m.text" :open-link="openLink" :resolve-image="resolve" />
          <p v-else class="whitespace-pre-wrap break-words text-sm">{{ m.text }}</p>
          <div v-for="(f, i) in m.files" :key="i" class="mt-2 text-sm">
            <img v-if="imageOf(f) !== null" :src="imageOf(f) ?? undefined" :alt="f.name" class="max-h-80 max-w-full rounded" />
            <span v-else class="inline-flex items-center gap-1 text-muted">
              <UIcon name="i-lucide-paperclip" />
              <span class="truncate">{{ f.name }}</span>
              <UButton v-if="download !== null && f.file !== null" size="xs" variant="link" @click="download(chat, f)">{{ t('download') }}</UButton>
            </span>
          </div>
          <template v-if="buttons">
            <div v-for="(row, r) in m.buttons" :key="r" class="mt-2 flex flex-wrap gap-2">
              <UButton v-for="(b, j) in row" :key="j" size="xs" color="secondary" variant="outline" :disabled="!online" @click="session.press(m.id, b.data)">{{ b.text }}</UButton>
            </div>
          </template>
        </div>
      </div>
      <div v-if="draft !== null" class="flex justify-start" data-draft>
        <div class="max-w-[85%] min-w-0 rounded-lg bg-elevated px-3 py-2">
          <ul v-if="draft.steps.length > 0" class="mb-2 space-y-1 text-xs text-muted">
            <li v-for="s in draft.steps" :key="s.id" class="flex items-center gap-1">
              <UIcon :name="s.state === 'running' ? 'i-lucide-loader-circle' : s.state === 'done' ? 'i-lucide-check' : 'i-lucide-x'" :class="s.state === 'running' ? 'animate-spin' : s.state === 'failed' ? 'text-error' : ''" />
              <span class="truncate">{{ s.title }}</span>
            </li>
          </ul>
          <MessageText v-if="draft.text !== ''" :text="draft.text" streaming :open-link="openLink" :resolve-image="resolve" />
          <p v-else class="text-sm text-muted">{{ t('working') }}</p>
        </div>
      </div>
      <div v-for="p in sends" :key="p.clientId" class="flex justify-end" data-pending>
        <div class="max-w-[85%] rounded-lg bg-primary/15 px-3 py-2" :class="p.status === 'sending' ? 'opacity-60' : ''">
          <p class="whitespace-pre-wrap break-words text-sm">{{ p.text }}</p>
          <p v-if="p.status === 'failed'" class="mt-1 flex flex-wrap items-center gap-2 text-xs text-error">
            <span>{{ p.error }}</span>
            <UButton size="xs" variant="link" @click="session.retry(p.clientId)">{{ t('retry') }}</UButton>
            <UButton size="xs" variant="link" color="neutral" @click="session.drop(p.clientId)">{{ t('discard') }}</UButton>
          </p>
        </div>
      </div>
      <p v-if="conversation.answer !== null" class="text-center text-sm" :class="conversation.answer.alert ? 'text-warning' : 'text-muted'">{{ conversation.answer.text }}</p>
    </div>
    <form v-if="canWrite" class="flex shrink-0 items-end gap-2 border-t border-default p-3" @submit.prevent="submit">
      <UTextarea v-model="text" :rows="1" autoresize :maxrows="8" :placeholder="t('write')" class="flex-1" @keydown="onKey" />
      <UButton type="submit" icon="i-lucide-send" :disabled="text.trim() === ''" :aria-label="t('send')" />
    </form>
    <p v-else class="shrink-0 border-t border-default p-3 text-sm text-muted">{{ t('readOnly') }}</p>
  </div>
</template>
