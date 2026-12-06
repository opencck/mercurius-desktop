import './main.css';
import { createApp } from 'vue';
import { addCollection } from '@iconify/vue';
import ui from '@nuxt/ui/vue-plugin';
import icons from 'virtual:icons';
import App from './App.vue';

addCollection(icons);
// dark is the default of the design system (DESIGN.md in mercurius-ui)
document.documentElement.classList.add('dark');
createApp(App).use(ui).mount('#app');
