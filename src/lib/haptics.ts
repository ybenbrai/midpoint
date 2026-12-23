import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

let enabled = true;
const native = Capacitor.isNativePlatform();
/** Android browsers can vibrate too. Desktop ones only say so. */
export const canVibrate = native || ('vibrate' in navigator && matchMedia('(pointer: coarse)').matches);
export const setHapticsEnabled = (on: boolean) => { enabled = on; };
const run = (job: () => Promise<void>, web: number | number[]) => {
  if (!enabled || !canVibrate) return;
  if (native) void job().catch(() => {}); else navigator.vibrate(web);
};

export const buzz = {
  /** The dragged card found a place. */
  snap: () => run(() => Haptics.selectionChanged(), 6),
  land: () => run(() => Haptics.impact({ style: ImpactStyle.Light }), 14),
  big: () => run(() => Haptics.impact({ style: ImpactStyle.Heavy }), 40),
  end: (won: boolean) => run(() => Haptics.notification({ type: won ? NotificationType.Success : NotificationType.Warning }), won ? [30, 60, 30] : 80),
};
