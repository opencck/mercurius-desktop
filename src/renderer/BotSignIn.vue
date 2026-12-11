<script setup lang="ts">
import { onUnmounted, ref, shallowRef } from 'vue';
import UButton from '@nuxt/ui/components/Button.vue';
import UFormField from '@nuxt/ui/components/FormField.vue';
import UInput from '@nuxt/ui/components/Input.vue';
import { t, TelegramSignIn } from '@opencck/mercurius-ui';
import { createBotLogin, type BotLogin, type LoginCode } from '@opencck/mercurius-ui/app';
import type { Bridge } from '../shared/bridge.js';

// The sign-in through the bot on the desktop: the address of the agent first, then the link to the bot with its QR and
// the number to pick there. The page connects nowhere: the main process asks the agent and keeps the key.
// spec: brief/client-app.md#экран-входа (main repository)
const props = defineProps<{ bridge: Bridge; openLink: (url: string) => void }>();
const emit = defineEmits<{ signedIn: [server: string] }>();

const address = ref('');
const error = ref('');
const busy = ref(false);
const bot = shallowRef<BotLogin | null>(null);

/** A fetch for the shared sign-in that goes through the main process, to the address the person typed only. */
function fetchFor(server: string): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = new URL(input instanceof Request ? input.url : input.toString()).pathname;
    const answer = await props.bridge.loginFetch(server, path, typeof init?.body === 'string' ? init.body : null);
    if (answer.status === 0) {
      throw new TypeError('network');
    }
    return new Response(answer.body, { status: answer.status });
  };
}

async function next(): Promise<void> {
  error.value = '';
  bot.value?.cancel();
  bot.value = null;
  busy.value = true;
  try {
    const server = address.value.trim().replace(/\/+$/, '');
    const key = await props.bridge.newKey(server);
    if ('error' in key) {
      error.value = t('error.' + key.error);
      return;
    }
    const origin = /^https?:\/\//i.test(server) ? server : 'https://' + server;
    const fetchFn = fetchFor(server);
    const ways = await fetchFn(origin + '/web/login/ways').then(r => r.json() as Promise<Record<string, unknown>>).catch(() => null);
    if (ways === null || ways.bot !== true) {
      error.value = t(ways === null ? 'error.network' : 'error.unavailable');
      return;
    }
    const login = createBotLogin({
      origin, publicPem: key.publicPem, device: 'Mercurius desktop', fetch: fetchFn,
      onCode: (code: LoginCode) => void enroll(server, code),
    });
    bot.value = login;
    await login.begin();
  } finally {
    busy.value = false;
  }
}

async function enroll(server: string, code: LoginCode): Promise<void> {
  const result = await props.bridge.enrollBot(server, code.code, code.serverKey);
  if (!result.ok) {
    error.value = t('error.' + result.error);
    return;
  }
  emit('signedIn', result.server);
}

onUnmounted(() => bot.value?.cancel());
</script>

<template>
  <div class="flex flex-col gap-3" data-bot-sign-in>
    <!-- the shared block of the bot has its own separator -->
    <div v-if="bot === null" class="flex items-center gap-2 text-xs text-muted">
      <span class="h-px flex-1 bg-(--ui-border)" /><span>{{ t('login.or') }}</span><span class="h-px flex-1 bg-(--ui-border)" />
    </div>
    <form v-if="bot === null" class="flex flex-col gap-2" @submit.prevent="next">
      <UFormField :label="t('server')">
        <UInput v-model="address" placeholder="https://agent.example" autocomplete="url" class="w-full" data-bot-address />
      </UFormField>
      <UButton type="submit" color="neutral" variant="outline" icon="i-lucide-qr-code" block :loading="busy" :disabled="address.trim() === ''">
        {{ t('login.bot') }}
      </UButton>
    </form>
    <TelegramSignIn v-else :bot="bot" :oidc="null" :open-link="openLink" />
    <p v-if="error !== ''" class="text-sm text-error" role="alert">{{ error }}</p>
  </div>
</template>
