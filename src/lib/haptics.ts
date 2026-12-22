import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

let enabled = true;
export const canVibrate = Capacitor.isNativePlatform();
export const setHapticsEnabled = (on: boolean) => { enabled = on; };
const run = (job: () => Promise<void>) => { if (enabled && canVibrate) void job().catch(() => {}); };

export const buzz = {
  land: () => run(() => Haptics.impact({ style: ImpactStyle.Light })),
  big: () => run(() => Haptics.impact({ style: ImpactStyle.Heavy })),
  end: (won: boolean) => run(() => Haptics.notification({ type: won ? NotificationType.Success : NotificationType.Warning })),
};
