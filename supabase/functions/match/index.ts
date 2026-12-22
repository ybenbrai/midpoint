import { createClient } from '@supabase/supabase-js';
import { handle, UserError, type Rpc } from '../_shared/service.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: cors });

const rpc: Rpc = async (name, args) => {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw error;
  return data;
};

/** Shuffles must not be predictable from earlier deals, so avoid Math.random here. */
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  try {
    const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
    const { data } = await admin.auth.getUser(token);
    if (!data.user) return reply(401, { error: 'Please sign in again.' });
    const body = await request.json();

    if (body.op === 'delete_account') {
      const { error } = await admin.auth.admin.deleteUser(data.user.id);
      if (error) throw error;
      return reply(200, {});
    }
    const user = { id: data.user.id, isGuest: data.user.is_anonymous ?? false };
    return reply(200, await handle(rpc, secureRandom, user, body));
  } catch (e) {
    if (e instanceof UserError) return reply(400, { error: e.message });
    console.error(e);
    return reply(500, { error: 'Something went wrong on the server. Try again.' });
  }
});
