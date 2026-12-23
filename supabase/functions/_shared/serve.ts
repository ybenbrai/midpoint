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

/** Answers signed-in requests. Errors the player can do something about are passed on, anything else is only logged. */
export function serve(answer: (rpc: Rpc, user: { id: string; isGuest: boolean }, body: any, admin: SupabaseClient) => Promise<unknown>) {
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
      return reply(200, await answer(rpc, { id: data.user.id, isGuest: data.user.is_anonymous ?? false }, await request.json(), admin));
    } catch (e) {
      if (e instanceof UserError) return reply(400, { error: e.message });
      console.error(e);
      return reply(500, { error: 'Something went wrong on the server. Try again.' });
    }
  });
}
