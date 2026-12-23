import { Capacitor } from '@capacitor/core';

/** The website's address. The apps have none of their own to share. */
const SITE = Capacitor.isNativePlatform() ? 'https://midpoint.yoben.workers.dev' : window.location.origin;

/** What an opened link leads to: a private room, or a player to befriend. */
export type Opened = { room?: string; friend?: string };
export const linkTo = (to: Opened) => `${SITE}/?${new URLSearchParams(to as Record<string, string>)}`;

function read(): Opened {
  const query = new URLSearchParams(window.location.search);
  const room = query.get('room') ?? '', friend = query.get('friend') ?? '';
  const opened: Opened = /^\d{4}$/.test(room) ? { room } : /^[a-z0-9]{8}$/i.test(friend) ? { friend: friend.toUpperCase() } : {};
  // Reloading later shouldn't open the same room again.
  if (query.has('room') || query.has('friend')) history.replaceState(null, '', window.location.pathname);
  return opened;
}
export const opened = read();

export const canShare = 'share' in navigator;
/** Opens the phone's share menu, or copies the link. True if it was copied. */
export async function shareLink(text: string, to: Opened): Promise<boolean> {
  const url = linkTo(to);
  try {
    if (canShare) await navigator.share({ text, url });
    else { await (navigator as Navigator).clipboard.writeText(url); return true; }
  } catch { /* The player closed the menu. */ }
  return false;
}
