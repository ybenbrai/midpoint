import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { FunctionsHttpError, createClient, type Provider } from '@supabase/supabase-js';
import type { PlayerView } from '@engine';
import type { MatchRequest } from '../../supabase/functions/_shared/service.ts';
import { storage } from './storage';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const native = Capacitor.isNativePlatform();
const NATIVE_REDIRECT = 'com.midpoint.cards://auth';

/** Null when no project is configured. The game then runs offline only. */
export const supabase =
  url && key
    ? createClient(url, key, { auth: { storage, flowType: 'pkce', detectSessionInUrl: !native } })
    : null;

function client() {
  if (!supabase) throw new Error('Online play is not set up in this build.');
  return supabase;
}

export interface Opponent {
  name: string;
  cardBack: string;
  avatar: string;
  /** Their flame colour, or null if they never chose one. */
  flame?: string | null;
  elo?: number;
}

export interface MatchRow {
  mode: 'private' | 'ranked';
  /** The host's cards, table and numbers, fixed when the match starts. */
  deck: string;
  tabletop: string;
  numbers: string;
  view: PlayerView;
  opponent: Opponent;
  deadline: string | null;
}

/** Calls the match server. Throws an Error with a message fit to show the player. */
export async function callMatch<T = Record<string, never>>(req: MatchRequest | { op: 'delete_account' }): Promise<T> {
  const { data, error } = await client().functions.invoke('match', { body: req });
  if (!error) return data as T;
  if (error instanceof FunctionsHttpError) {
    const body = await (error.context as Response).json().catch(() => null);
    throw new Error(body?.error ?? 'Something went wrong on the server. Try again.');
  }
  throw new Error('Could not reach the server. Check your connection.');
}

/** Guests get an anonymous session the first time they go online. */
export async function ensureSession(name: string): Promise<void> {
  const { data } = await client().auth.getSession();
  if (data.session) return;
  const { error } = await client().auth.signInAnonymously({ options: { data: { name } } });
  if (error) throw error;
}

export async function fetchMatch(matchId: string): Promise<MatchRow | null> {
  const { data, error } = await client()
    .from('match_views').select('mode, deck, tabletop, numbers, view, opponent, deadline').eq('match_id', matchId).maybeSingle();
  if (error) throw error;
  return data as MatchRow | null;
}

/** Realtime updates, with polling to cover dropped sockets and backgrounded apps. */
export function watchMatch(matchId: string, onRow: (row: MatchRow) => void) {
  const refresh = () => fetchMatch(matchId).then((r) => { if (r) onRow(r); }, () => {});
  const channel = client()
    .channel(`match:${matchId}`)
    .on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'match_views', filter: `match_id=eq.${matchId}` },
      (change) => onRow(change.new as MatchRow))
    .subscribe();
  const timer = setInterval(refresh, 4000);
  void refresh();
  return {
    refresh,
    stop: () => {
      clearInterval(timer);
      void client().removeChannel(channel);
    },
  };
}

export async function signInWith(provider: Provider): Promise<void> {
  const { data, error } = await client().auth.signInWithOAuth({
    provider,
    options: { redirectTo: native ? NATIVE_REDIRECT : window.location.origin, skipBrowserRedirect: native },
  });
  if (error) throw error;
  if (native && data.url) await Browser.open({ url: data.url });
}

if (native && supabase) {
  void App.addListener('appUrlOpen', async ({ url: opened }) => {
    if (!opened.startsWith(NATIVE_REDIRECT)) return;
    const code = new URL(opened).searchParams.get('code');
    if (code) await supabase!.auth.exchangeCodeForSession(code);
    await Browser.close().catch(() => {});
  });
}
