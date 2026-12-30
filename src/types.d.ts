import type { LanForgeApi } from '../electron/preload';

declare global {
  interface Window {
    lanforge: LanForgeApi;
  }
}

export {};
