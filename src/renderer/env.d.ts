import type { Bridge } from '../shared/bridge.js';

declare global {
  interface Window {
    mercurius: Bridge;
  }
}

export {};
