<script setup lang="ts">
import type { Chat } from '../../shared/frames.js';
import { t } from '../i18n.js';

defineProps<{ chats: Chat[] }>();
const emit = defineEmits<{ refresh: [] }>();
</script>

<template>
  <div class="flex-1 overflow-y-auto p-4">
    <div class="mb-3 flex items-center justify-between">
      <h2 class="font-semibold">{{ t('chats') }}</h2>
      <UButton size="xs" variant="ghost" icon="i-lucide-refresh-cw" @click="emit('refresh')">{{ t('refresh') }}</UButton>
    </div>
    <p class="mb-3 text-sm text-muted">{{ t('projectChatNote') }}</p>
    <p v-if="chats.length === 0" class="text-sm text-muted">{{ t('empty') }}</p>
    <ul class="space-y-1">
      <li v-for="c in chats" :key="c.id" class="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-elevated">
        <UIcon :name="c.kind === 'private' ? 'i-lucide-message-circle' : 'i-lucide-folder'" />
        <span class="truncate">{{ c.kind === 'private' ? t('privateChat') : c.title }}</span>
        <UBadge v-if="c.channel" variant="subtle" color="neutral" size="sm">{{ c.channel }}</UBadge>
      </li>
    </ul>
  </div>
</template>
