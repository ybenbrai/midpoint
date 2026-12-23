import { App } from '@capacitor/app';
import { t } from '@/lib/i18n';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { FunctionsHttpError, createClient, type Provider } from '@supabase/supabase-js';
import type { Counters, Mode, PlayerView } from '@engine';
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
  if (!supabase) throw new Error(t('Online play is not set up in this build.'));
  return supabase;
}

export interface Opponent {
  name: string;
  cardBack: string;
  avatar: string;
  /** Their flame colour, or null if they never chose one. */
  flame?: string | null;
  elo?: number;
  /** Played by the computer. */
  bot?: boolean;
}

/** What a finished match paid. */
export interface Earned { xp: number; coins: number; level: number; levelUp: boolean; bonus: number; /** Rating gained or lost, and the new rating. */ elo?: number; rating?: number }

export interface Friend { id: string; name: string; avatar: string; elo: number; xp: number; online: boolean; state: 'friend' | 'asked' | 'asks' }

/** Something an admin has planned: bonuses, a gift, or only news. */
export interface GameEvent { id: string; title: string; message: string; starts: string; ends: string; live: boolean; xp: number; coins: number; cup: number; gift: number; collected: boolean }

/** This player's side of the server: coins, progress and friends. */
export interface Wallet {
  coins: number; xp: number; elo: number; wins: number; losses: number; season: string;
  lastSeason: { season: string; elo: number; coins: number } | null;
  friendCode: string; imported: boolean; tournament: string | null;
  streak: number; dailyReady: boolean; counters: Counters; claimed: string[];
  banned: boolean; events: GameEvent[];
  social: { friends: Friend[]; invites: { code: string; venue: string; from: string }[] };
}

export interface MatchRow {
  mode: Mode;
  venue: string;
  /** The host's cards and numbers, and the venue's table, fixed when the match starts. */
  deck: string;
  tabletop: string;
  numbers: string;
  view: PlayerView;
  opponent: Opponent;
  deadline: string | null;
  bet: number;
  /** The other player asked for another match. */
  rematch: boolean;
  emote: { id: number; at: string } | null;
  result: Earned | null;
}

/** Calls the match server. Throws an Error with a message fit to show the player. */
export async function callMatch<T = Record<string, never>>(req: MatchRequest | { op: 'delete_account' }): Promise<T> {
  const { data, error } = await client().functions.invoke('match', { body: req });
  if (!error) return data as T;
  if (error instanceof FunctionsHttpError) {
    const body = await (error.context as Response).json().catch(() => null);
    throw new Error(t(body?.error ?? 'Something went wrong on the server. Try again.'));
  }
  throw new Error(t('Could not reach the server. Check your connection.'));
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
    .from('match_views').select('mode, venue, deck, tabletop, numbers, view, opponent, deadline, bet, rematch, emote, result').eq('match_id', matchId).maybeSingle();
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

export async function reportOpponent(matchId: string): Promise<void> {
  const { error } = await client().rpc('report_opponent', { p_match: matchId });
  if (error) throw new Error(t('Could not send the report. Try again.'));
}

/** Where links in emails and sign-in pages lead back to. */
export const returnTo = native ? NATIVE_REDIRECT : window.location.origin;

/** The other ways to sign in that are switched on in the Supabase dashboard. */
export async function providers(): Promise<Provider[]> {
  const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key! } }).catch(() => null);
  const { external = {} } = res?.ok ? await res.json() : {};
  return (['apple', 'google'] as const).filter((p) => external[p]);
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Wrong email or password.',
  user_already_exists: 'That email already has an account. Log in instead.',
  email_exists: 'That email already has an account. Log in instead.',
  email_not_confirmed: 'Open the link in your confirmation email first.',
  email_address_invalid: 'That email address doesn\'t look right.',
  email_address_not_authorized: 'We can\'t send email to that address yet.',
  over_email_send_rate_limit: 'Too many emails sent. Try again in an hour.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes.',
  weak_password: 'Choose a longer password, 8 or more characters.',
  same_password: 'That is already your password.',
};
/** Turns a sign-in error into something fit to show the player. */
export function authMessage(e: unknown): string {
  const { code, name } = e as { code?: string; name?: string };
  if (name === 'AuthRetryableFetchError') return t('Could not reach the server. Check your connection.');
  return t((code && MESSAGES[code]) || 'That didn\'t work. Try again.');
}

/** Signs up. A guest's own account is upgraded, so their coins, level and friends stay with them. */
export async function register(email: string, password: string, name: string): Promise<boolean> {
  const { auth } = client();
  const guest = (await auth.getSession()).data.session?.user.is_anonymous;
  if (!guest) {
    const { data, error } = await auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: returnTo } });
    if (error) throw error;
    return data.session !== null;
  }
  const { data, error } = await auth.updateUser({ email, password }, { emailRedirectTo: returnTo });
  if (error) throw error;
  if (!data.user.email) return false;
  const fresh = await auth.refreshSession();
  if (fresh.error) throw fresh.error;
  return true;
}

export async function signInWith(provider: Provider): Promise<void> {
  const { data, error } = await client().auth.signInWithOAuth({
    provider,
    options: { redirectTo: returnTo, skipBrowserRedirect: native },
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
