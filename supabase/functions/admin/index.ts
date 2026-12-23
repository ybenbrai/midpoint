import { handleAdmin } from '../_shared/admin.ts';
import { serve } from '../_shared/serve.ts';

serve((rpc, user, body) => handleAdmin(rpc, user.id, body));
