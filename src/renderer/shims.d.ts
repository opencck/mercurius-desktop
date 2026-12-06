declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

declare module 'virtual:icons' {
  import type { IconifyJSON } from '@iconify/types';
  const icons: IconifyJSON;
  export default icons;
}
