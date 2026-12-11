import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** null when the app was built without Supabase keys (local-only mode). */
export const supabase: SupabaseClient | null =
  url && anon && !url.includes('YOUR-PROJECT')
    ? createClient(url, anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
    : null;

export const cloudConfigured = () => supabase !== null;
