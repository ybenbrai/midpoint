import { Capacitor, SystemBars } from '@capacitor/core';

type Lockable = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };

/** Phones in a browser get more room without the address bar. iPhones don't allow it, and the apps don't need it. */
export const canFill = !Capacitor.isNativePlatform() && document.fullscreenEnabled && matchMedia('(pointer: coarse)').matches;

export async function toggleFull() {
  if (document.fullscreenElement) return document.exitFullscreen();
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  // Only allowed in full screen, and only on some phones.
  await (screen.orientation as Lockable).lock?.('landscape').catch(() => {});
}

/** The apps use the whole screen, because a phone on its side isn't tall. */
export const hideBars = () => { if (Capacitor.isNativePlatform()) void SystemBars.hide().catch(() => {}); };
