import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

/** True only when both Supabase environment variables are present. */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

/**
 * Shared client instance when `.env.local` is configured, or `null` in local-demo mode.
 * Returning `null` instead of throwing at import time keeps the LocalStorage fallback usable.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;

/** Returns the configured Supabase client, or throws a clear setup message. */
export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Copy .env.example to .env.local and set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY."
    );
  }
  return supabase;
}

/*
Mentor Defense Sheet
1. Responsibility: the single place that creates the Supabase client from Vite env variables.
2. Security note: VITE_SUPABASE_ANON_KEY is safe for the browser ONLY because Row Level Security
   (RLS) policies in PostgreSQL protect every table. Never put the service_role key in Vite env vars.
3. Fallback design: when env vars are missing, `supabase` is `null` instead of crashing the app,
   so `services/db.ts` can keep running the LocalStorage demo until a Supabase project is connected.
*/
