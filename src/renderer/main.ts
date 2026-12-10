import './main.css';
import { createApp } from 'vue';
import { addCollection } from '@iconify/vue';
import ui from '@nuxt/ui/vue-plugin';
import { createSettings, SETTINGS } from '@opencck/mercurius-ui';
import icons from 'virtual:icons';
import './words.js';
import App from './App.vue';

addCollection(icons);
// language, theme and view remembered on this device, applied before the first render — the sign-in screen too;
// English and dark until the person chooses (spec: brief/client-app.md#язык-тема-и-вид, main repository)
const settings = createSettings();
createApp(App).provide(SETTINGS, settings).use(ui).mount('#app');
