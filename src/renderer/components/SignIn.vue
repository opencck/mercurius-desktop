<script setup lang="ts">
import { ref } from 'vue';
import { t } from '../i18n.js';

const props = defineProps<{ server: string; notice: string }>();
const emit = defineEmits<{ signedIn: [server: string, remembered: boolean] }>();

const address = ref(props.server);
const key = ref('');
const error = ref(props.notice);
const busy = ref(false);

async function submit(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const result = await window.mercurius.signIn(address.value, key.value);
    if (result.ok) {
      key.value = '';
      emit('signedIn', result.server, result.remembered);
    } else {
      error.value = t('error.' + result.error);
    }
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="flex h-screen items-center justify-center p-6">
    <UCard class="w-full max-w-md">
      <template #header>
        <h1 class="text-lg font-semibold">{{ t('signInTitle') }}</h1>
        <p class="mt-1 text-sm text-muted">{{ t('signInHint') }}</p>
      </template>
      <form class="flex flex-col gap-4" @submit.prevent="submit">
        <UFormField :label="t('server')">
          <UInput v-model="address" placeholder="https://agent.example" autocomplete="url" class="w-full" />
        </UFormField>
        <UFormField :label="t('key')">
          <UInput v-model="key" type="password" placeholder="mdc1.… / mk_…" autocomplete="off" class="w-full" />
        </UFormField>
        <p v-if="error !== ''" class="text-sm text-error">{{ error }}</p>
        <UButton type="submit" :loading="busy" block>{{ t('connect') }}</UButton>
      </form>
    </UCard>
  </div>
</template>
