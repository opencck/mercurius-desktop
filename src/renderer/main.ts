import './main.css';
import { createApp } from 'vue';
import { addCollection } from '@iconify/vue';
import ui from '@nuxt/ui/vue-plugin';
import icons from 'virtual:icons';
import App from './App.vue';

addCollection(icons);
createApp(App).use(ui).mount('#app');
