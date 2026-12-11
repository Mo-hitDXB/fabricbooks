// Edge Function: in-app account deletion (required by Google Play and the App Store).
// Deletes the caller's auth user. Companies where the caller is the ONLY owner are deleted
// with all their data (cascade). Runs with the service role key, which never leaves Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const authHeader = req.headers.get('Authorization') ?? '';
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error } = await userClient.auth.getUser();
    if (error || !user) return new Response(JSON.stringify({ error: 'Not signed in' }), { status: 401, headers: cors });

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: memberships } = await admin.from('company_users').select('company_id, role').eq('user_id', user.id);
    for (const m of memberships ?? []) {
      if (m.role !== 'owner') continue;
      const { count } = await admin.from('company_users').select('id', { count: 'exact', head: true }).eq('company_id', m.company_id).eq('role', 'owner').neq('user_id', user.id);
      if (!count) {
        // remove stored files for the company, then the company (cascades to all tables)
        for (const bucket of ['attachments', 'excel', 'backups', 'branding']) {
          const { data: files } = await admin.storage.from(bucket).list(m.company_id, { limit: 1000 });
          if (files?.length) await admin.storage.from(bucket).remove(files.map((f) => `${m.company_id}/${f.name}`));
        }
        await admin.from('companies').delete().eq('id', m.company_id);
      }
    }
    await admin.from('company_users').delete().eq('user_id', user.id);
    const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
    if (delErr) throw delErr;
    return new Response(JSON.stringify({ ok: true }), { headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: cors });
  }
});
