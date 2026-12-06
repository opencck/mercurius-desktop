<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import type { Line } from '../chat.js';
import { t } from '../i18n.js';

// Text of the agent is shown only through text bindings: never v-html (plan Б50).
const props = defineProps<{ lines: Line[]; typing: boolean; online: boolean; submit: (text: string) => Promise<boolean> }>();
const emit = defineEmits<{ press: [data: string, messageId: string] }>();

const draft = ref('');
const list = ref<HTMLElement | null>(null);

watch(() => props.lines.length, async () => {
  await nextTick();
  list.value?.scrollTo({ top: list.value.scrollHeight });
});

const busy = ref(false);

// The draft is cleared only when the message really left: a send without a link keeps the text.
async function onSubmit(): Promise<void> {
  const text = draft.value.trim();
  if (text === '' || !props.online || busy.value) {
    return;
  }
  busy.value = true;
  try {
    if (await props.submit(text)) {
      draft.value = '';
    }
  } finally {
    busy.value = false;
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    void onSubmit();
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div ref="list" class="flex-1 space-y-2 overflow-y-auto p-4">
      <p v-if="lines.length === 0" class="text-sm text-muted">{{ t('empty') }}</p>
      <div v-for="(line, i) in lines" :key="line.id + ':' + i" class="flex" :class="line.from === 'me' ? 'justify-end' : 'justify-start'">
        <div class="max-w-[75%] rounded-lg px-3 py-2" :class="[line.from === 'me' ? 'bg-primary/15' : 'bg-elevated', line.pending ? 'opacity-60' : '']">
          <p class="whitespace-pre-wrap break-words text-sm">{{ line.text }}</p>
          <p v-if="line.failed" class="mt-1 text-xs text-error">{{ t('notSent') }}</p>
          <div v-for="(row, r) in line.buttons" :key="r" class="mt-2 flex flex-wrap gap-2">
            <UButton v-for="(b, j) in row" :key="j" size="xs" variant="outline" :disabled="!online" @click="emit('press', b.data, line.id)">{{ b.text }}</UButton>
          </div>
        </div>
      </div>
      <p v-if="typing" class="text-xs text-muted">…</p>
    </div>
    <form class="flex gap-2 border-t border-default p-3" @submit.prevent="onSubmit">
      <UTextarea v-model="draft" :placeholder="t('write')" :rows="1" autoresize :maxrows="8" class="flex-1" @keydown="onKey" />
      <UButton type="submit" icon="i-lucide-send" :disabled="!online || draft.trim() === ''">{{ t('send') }}</UButton>
    </form>
  </div>
</template>
