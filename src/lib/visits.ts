import { Capacitor } from '@capacitor/core';
import { supabase } from './backend';

const NEW_AFTER = 30 * 60_000;

/** Tells the server that the game is open, and for how long. The id stays in memory, so nothing is left on the device. */
export function countVisit() {
  // Browsers run by a program, such as the tests and simple bots, aren't players.
  if (!supabase || import.meta.env.DEV || navigator.webdriver) return () => {};
  let id = crypto.randomUUID();
  let left = 0;
  const side = Math.min(screen.width, screen.height);
  const device = !matchMedia('(pointer: coarse)').matches ? 'desktop' : side < 600 ? 'phone' : 'tablet';
  const beat = (visible: boolean) => void supabase!.rpc('track_visit', {
    p_id: id, p_visible: visible, p_platform: Capacitor.getPlatform(), p_device: device, p_language: navigator.language, p_version: __VERSION__,
  }).then(() => {}, () => {});
  const change = () => {
    if (document.hidden) { left = Date.now(); return beat(true); }
    // Coming back after a long break is a new visit.
    if (left && Date.now() - left > NEW_AFTER) id = crypto.randomUUID();
    beat(false);
  };
  beat(false);
  const timer = setInterval(() => { if (!document.hidden) beat(true); }, 30_000);
  document.addEventListener('visibilitychange', change);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', change); };
}
