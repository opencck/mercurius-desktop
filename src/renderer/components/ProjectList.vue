<script setup lang="ts">
import type { Project } from '../../shared/frames.js';
import { t } from '../i18n.js';

defineProps<{ projects: Project[] }>();
const emit = defineEmits<{ refresh: [] }>();
</script>

<template>
  <div class="flex-1 overflow-y-auto p-4">
    <div class="mb-3 flex items-center justify-between">
      <h2 class="font-semibold">{{ t('projects') }}</h2>
      <UButton size="xs" variant="ghost" icon="i-lucide-refresh-cw" @click="emit('refresh')">{{ t('refresh') }}</UButton>
    </div>
    <p v-if="projects.length === 0" class="text-sm text-muted">{{ t('empty') }}</p>
    <div class="grid gap-3 md:grid-cols-2">
      <UCard v-for="p in projects" :key="p.id">
        <div class="flex items-center justify-between gap-2">
          <span class="truncate font-medium">{{ p.name }}</span>
          <UBadge variant="subtle" size="sm">{{ t('access.' + p.access) }}</UBadge>
        </div>
        <p class="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-muted">{{ p.goal }}</p>
        <p class="mt-2 text-xs text-dimmed">{{ p.status }}</p>
      </UCard>
    </div>
  </div>
</template>
