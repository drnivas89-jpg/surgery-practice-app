import { createClient } from '@supabase/supabase-js';
import { offlineFetch } from './offlineWrites';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    flowType: 'implicit',
    detectSessionInUrl: true,
  },
  // Writes made without internet are kept on the phone and sent later.
  global: { fetch: offlineFetch },
});
