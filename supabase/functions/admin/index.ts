import { handleAdmin } from '../_shared/admin.ts';
import { serve } from '../_shared/serve.ts';
import { UserError, gate } from '../_shared/service.ts';

serve(async (rpc, user, body) => {
  await gate(rpc, user.id, 'admin');
  if (user.needsCode) throw new UserError('Log in again with the code from your phone.');
  return handleAdmin(rpc, user.id, body);
});
