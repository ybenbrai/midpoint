import { handle } from '../_shared/service.ts';
import { serve } from '../_shared/serve.ts';

/** Shuffles must not be predictable from earlier deals, so avoid Math.random here. */
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

serve(async (rpc, user, body, admin) => {
  if (body.op === 'delete_account') {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return {};
  }
  return handle(rpc, secureRandom, user, body);
});
