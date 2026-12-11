// Edge Function: owner invites a salesman / warehouse person / accountant by email.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { company_id, email, role, display_name, redirect_to } = await req.json();
    if (!['accountant', 'salesman', 'warehouse', 'owner', 'staff'].includes(role)) throw new Error('Invalid role');
    const url = Deno.env.get('SUPABASE_URL')!;
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: allowed } = await userClient.rpc('has_perm', { p_company: company_id, p_module: 'users', p_perm: 'edit' });
    if (!allowed) return new Response(JSON.stringify({ error: 'Only the owner can invite users' }), { status: 403, headers: cors });

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    let userId: string | null = null;
    const { data: invited, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: redirect_to });
    if (error && !String(error.message).includes('already been registered')) throw error;
    userId = invited?.user?.id ?? null;
    if (!userId) {
      const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
      userId = list.users.find((u) => u.email?.toLowerCase() === String(email).toLowerCase())?.id ?? null;
    }
    const { error: upErr } = await admin.from('company_users').upsert(
      { company_id, email, role, display_name, user_id: userId, active: true },
      { onConflict: 'company_id,email' },
    );
    if (upErr) throw upErr;
    return new Response(JSON.stringify({ ok: true, user_id: userId }), { headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: cors });
  }
});
