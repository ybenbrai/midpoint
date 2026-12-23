import { closeAccount, gate, handle } from '../_shared/service.ts';
import { serve } from '../_shared/serve.ts';

/** Shuffles must not be predictable from earlier deals, so avoid Math.random here. */
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

serve(async (rpc, user, body, admin) => {
  await gate(rpc, user.id, body.op);
  if (body.op === 'delete_account') {
    // The match goes with the account, so the opponent's screen gets a moment to show that they won.
    if (await closeAccount(rpc, secureRandom, user)) await new Promise((r) => setTimeout(r, 5000));
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return {};
  }
  return handle(rpc, secureRandom, user, body);
});
