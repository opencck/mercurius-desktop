<script setup lang="ts">
import { computed } from 'vue';
import UBadge from '@nuxt/ui/components/Badge.vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UIcon from '@nuxt/ui/components/Icon.vue';
import { t } from '@opencck/mercurius-ui';
import type { ChatItem } from '@opencck/mercurius-ui/protocol';
import { own, type AgentState } from '@opencck/mercurius-ui/state';

// The chats the member sees (chats.list): without a project first, then by project; a click opens one.
// spec: brief/client-app.md#чаты-клиентского-приложения (main repository)
const props = defineProps<{ agent: AgentState }>();
const emit = defineEmits<{ open: [chat: string]; refresh: [] }>();

const groups = computed(() => {
  const all = Object.values(props.agent.chats);
  const byProject = new Map<number | null, ChatItem[]>();
  for (const c of all) {
    byProject.set(c.project, [...(byProject.get(c.project) ?? []), c]);
  }
  return [...byProject.entries()]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : a - b))
    .map(([project, chats]) => ({
      project,
      name: project === null ? '' : own(props.agent.projects, String(project))?.name ?? '#' + String(project),
      chats: chats.sort((x, y) => Number(x.archived) - Number(y.archived) || (y.lastMessageAt ?? '').localeCompare(x.lastMessageAt ?? '') || x.title.localeCompare(y.title)),
    }));
});

const icon = (c: ChatItem): string => (c.kind === 'place' ? 'i-lucide-hash' : c.kind === 'shared' ? 'i-lucide-users' : 'i-lucide-message-circle');
</script>

<template>
  <div class="flex-1 overflow-y-auto p-4" data-chats-pane>
    <div class="mb-3 flex items-center justify-between">
      <h2 class="font-semibold">{{ t('chats') }}</h2>
      <UButton size="xs" variant="ghost" icon="i-lucide-refresh-cw" @click="emit('refresh')">{{ t('refresh') }}</UButton>
    </div>
    <p v-if="groups.length === 0" class="text-sm text-muted">{{ t('empty') }}</p>
    <section v-for="g in groups" :key="String(g.project)" class="mb-4">
      <h3 v-if="g.project !== null" class="mb-1 flex items-center gap-1 text-xs text-dimmed"><UIcon name="i-lucide-folder" />{{ g.name }}</h3>
      <ul class="space-y-1">
        <li v-for="c in g.chats" :key="c.id">
          <button type="button" class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start hover:bg-elevated" :class="c.archived ? 'opacity-60' : ''" data-chat @click="emit('open', c.id)">
            <UIcon :name="icon(c)" />
            <span class="truncate">{{ c.title }}</span>
            <UBadge v-if="c.messenger !== null" variant="subtle" color="neutral" size="sm">{{ c.messenger }}</UBadge>
            <UBadge v-if="c.archived" variant="subtle" color="neutral" size="sm">{{ t('archived') }}</UBadge>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
