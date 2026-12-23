// Stands in for Supabase's HTTP layer. The match service, the admin service and the SQL are the real ones.
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { handleAdmin } from '../supabase/functions/_shared/admin.ts';
import { skippedCode } from '../supabase/functions/_shared/serve.ts';
import { closeAccount, gate, handle, UserError } from '../supabase/functions/_shared/service.ts';

export async function startStub(port) {
  const db = new PGlite();
  await db.exec(readFileSync('tests/supabase-stub.sql', 'utf8'));
  await db.exec(`create or replace function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.uid', true), '')::uuid $$`);
  for (const file of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  const rpc = async (name, args) => {
    const keys = Object.keys(args);
    const values = Object.values(args).map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    return (await db.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`)}) as r`, values)).rows[0]?.r ?? null;
  };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const userOf = (req) => { try { return JSON.parse(Buffer.from(req.headers.authorization.split('.')[1], 'base64url')).sub; } catch { return null; } };

  const emails = {}, factors = {};
  const tokenOf = (req) => (req.headers.authorization ?? '').replace(/^Bearer /, '');
  const api = createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(200, {});
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://x');
    try {
      const session = (id, user, aal = 'aal1') => {
        const exp = Math.floor(Date.now() / 1000) + 3600;
        return {
          access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated', aal, amr: [] })}.c2ln`,
          refresh_token: id, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: { id, user_metadata: {}, email: emails[id] ?? '', is_anonymous: !emails[id], factors: factors[id] ?? [], ...user },
        };
      };
      if (url.pathname === '/auth/v1/signup') {
        const id = randomUUID(), { email, data } = JSON.parse(raw);
        if (email) emails[id] = email;
        await db.query('insert into auth.users values ($1, $2, $3, $4)', [id, JSON.stringify(data), email ?? null, !email]);
        return send(200, session(id));
      }
      if (url.pathname === '/auth/v1/user' && req.method === 'PUT') { emails[userOf(req)] = JSON.parse(raw).email; return send(200, session(userOf(req)).user); }
      if (url.pathname === '/auth/v1/user') return send(200, session(userOf(req)).user);
      if (url.pathname.startsWith('/auth/v1/factors')) {
        const me = userOf(req), [, id, step] = url.pathname.split('/factors')[1].split('/');
        const mine = (factors[me] ??= []);
        if (!id) { const f = { id: randomUUID(), factor_type: 'totp', status: 'unverified' }; mine.push(f); return send(200, { ...f, type: 'totp', totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9H0z"/></svg>', secret: 'ABCD', uri: 'otpauth://x' } }); }
        if (req.method === 'DELETE') { factors[me] = mine.filter((f) => f.id !== id); return send(200, { id }); }
        if (step === 'challenge') return send(200, { id: randomUUID(), type: 'totp', expires_at: Date.now() / 1000 + 300 });
        if (JSON.parse(raw).code !== '123456') return send(422, { code: 'mfa_verification_failed', msg: 'no' });
        mine.find((f) => f.id === id).status = 'verified';
        return send(200, session(me, {}, 'aal2'));
      }
      if (url.pathname === '/auth/v1/logout') return send(200, {});
      if (url.pathname === '/auth/v1/token') {
        const { refresh_token, email } = JSON.parse(raw);
        const id = refresh_token ?? Object.keys(emails).find((k) => emails[k] === email);
        return id ? send(200, session(id)) : send(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'no' });
      }
      if (url.pathname === '/rest/v1/rpc/track_visit') {
        const uid = userOf(req);
        await db.transaction(async (tx) => { await tx.query(`select set_config('request.uid', $1, true)`, [uid ?? '']); const a = JSON.parse(raw); await tx.query('select public.track_visit($1, $2, $3, $4, $5, $6)', [a.p_id, a.p_visible, a.p_platform, a.p_device, a.p_language, a.p_version]); });
        return send(200, null);
      }
      if (url.pathname === '/functions/v1/admin' && skippedCode(tokenOf(req), factors[userOf(req)])) return send(400, { error: 'Log in again with the code from your phone.' });
      if (url.pathname === '/functions/v1/admin') return send(200, await handleAdmin(rpc, userOf(req), JSON.parse(raw)));
      if (url.pathname === '/auth/v1/settings') return send(200, { external: {} });
      if (url.pathname === '/rest/v1/match_history') return send(200, (await db.query('select id, mode, opponent, won, my_score, their_score, midpoints, played_at from match_history where user_id=$1', [userOf(req)])).rows);
      if (url.pathname === '/rest/v1/match_views') {
        const { rows } = await db.query(`select ${url.searchParams.get('select')} from match_views where match_id=$1 and user_id=$2`,
          [url.searchParams.get('match_id').slice(3), userOf(req)]);
        return send(200, rows);
      }
      if (url.pathname === '/rest/v1/profiles' && req.method === 'PATCH') {
        const { name, card_back, deck, tabletop, numbers, flame, avatar } = JSON.parse(raw);
        await db.query('update profiles set name=$2, card_back=$3, deck=$4, avatar=$5, tabletop=$6, numbers=$7, flame=$8 where id=$1', [userOf(req), name, card_back, deck, avatar, tabletop, numbers, flame]);
        return send(200, []);
      }
      if (url.pathname === '/rest/v1/profiles') {
        const id = url.searchParams.get('id')?.slice(3);
        const { rows } = await db.query(`select ${url.searchParams.get('select')} from profiles where ${id ? 'id = $1' : '$1::text is null and ranked_wins + ranked_losses > 0'}`, [id ?? null]);
        return send(200, id ? rows[0] : rows);
      }
      if (url.pathname === '/functions/v1/match') {
        const user = { id: userOf(req), isGuest: !emails[userOf(req)] }, body = JSON.parse(raw);
        await gate(rpc, user.id, body.op);
        if (body.op !== 'delete_account') return send(200, await handle(rpc, Math.random, user, body));
        if (await closeAccount(rpc, Math.random, user)) await new Promise((r) => setTimeout(r, 5000));
        await db.query('delete from auth.users where id = $1', [user.id]);
        return send(200, {});
      }
      send(404, {});
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      send(e instanceof UserError ? 400 : 500, { error: e.message });
    }
  }).listen(port);
    return { db, api, emails };
}
