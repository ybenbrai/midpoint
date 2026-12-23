import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { UserError, type Rpc } from './service.ts';

/** Only the parts used here, so this file can be type-checked with the rest. */
declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

/** True if the account asks for a code from a phone at login and this login skipped it. Only for tokens that were already checked. */
export function skippedCode(token: string, factors: { status: string }[] = []): boolean {
  if (!factors.some((f) => f.status === 'verified')) return false;
  const claims = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
  return claims.aal !== 'aal2';
}

/** Answers signed-in requests. Errors the player can do something about are passed on, anything else is only logged. */
export function serve(answer: (rpc: Rpc, user: { id: string; isGuest: boolean; needsCode: boolean }, body: any, admin: SupabaseClient) => Promise<unknown>) {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const rpc: Rpc = async (name, args) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw error;
    return data;
  };
  Deno.serve(async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    try {
      const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
      const { data } = await admin.auth.getUser(token);
      if (!data.user) return reply(401, { error: 'Please sign in again.' });
      const text = await request.text();
      if (text.length > 10_000) return reply(413, { error: 'Unknown request.' });
      let body: unknown;
      try { body = JSON.parse(text); } catch { body = null; }
      if (body === null || typeof body !== 'object') return reply(400, { error: 'Unknown request.' });
      return reply(200, await answer(rpc, { id: data.user.id, isGuest: data.user.is_anonymous ?? false, needsCode: skippedCode(token, data.user.factors) }, body, admin));
    } catch (e) {
      if (e instanceof UserError) return reply(400, { error: e.message });
      console.error(e);
      return reply(500, { error: 'Something went wrong on the server. Try again.' });
    }
  });
}
