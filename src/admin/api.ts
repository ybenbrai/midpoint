import { useCallback, useEffect, useRef, useState } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import type { AdminRequest } from '../../supabase/functions/_shared/admin.ts';
import { supabase } from '@/lib/backend';

export async function ask<T>(req: AdminRequest): Promise<T> {
  const { data, error } = await supabase!.functions.invoke('admin', { body: req });
  if (!error) return data as T;
  const body = error instanceof FunctionsHttpError ? await (error.context as Response).json().catch(() => null) : null;
  throw new Error(body?.error ?? 'Could not reach the server. Try again.');
}

/** Loads something, keeps the old answer on screen while a new one is on its way, and optionally repeats. */
export function useData<T>(req: AdminRequest, every?: number) {
  const key = JSON.stringify(req);
  const [state, setState] = useState<{ data: T | null; error: string | null; busy: boolean }>({ data: null, error: null, busy: true });
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    setState((s) => ({ ...s, busy: true }));
    try {
      const data = await ask<T>(JSON.parse(key));
      if (turn === latest.current) setState({ data, error: null, busy: false });
    } catch (e) {
      if (turn === latest.current) setState((s) => ({ ...s, error: (e as Error).message, busy: false }));
    }
  }, [key]);
  useEffect(() => {
    void load();
    const timer = every ? setInterval(() => { if (!document.hidden) void load(); }, every) : undefined;
    return () => { clearInterval(timer); latest.current++; };
  }, [load, every]);
  return { ...state, reload: load };
}

export const num = (n: number) => n.toLocaleString('en');
export const compact = (n: number) => (n < 10_000 ? num(Math.round(n)) : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n));
/** 45s, 12m, 3h 20m. */
export function time(seconds: number) {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${num(Math.floor(minutes / 60))}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`;
}
export const when = (at: string) => new Date(at).toLocaleString('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
export function ago(at: string) {
  const s = (Date.now() - Date.parse(at)) / 1000;
  return s < 90 ? 'now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129_600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86_400)} days ago`;
}
