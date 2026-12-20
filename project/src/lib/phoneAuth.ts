import { supabase } from './supabase';

// Phone number + one-time code (OTP) sign-in. Needs an SMS provider set up
// in Supabase (Authentication → Providers → Phone; for India also DLT
// registration), so it stays hidden until VITE_PHONE_LOGIN=on.
export const PHONE_LOGIN_ENABLED = import.meta.env.VITE_PHONE_LOGIN === 'on';

/** "98765 43210", "+91-9876543210", "09876543210" → "+919876543210"; null if not a valid number. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '');
  if (/^\+\d{10,15}$/.test(digits)) return digits;
  const d = digits.replace(/\D/g, '').replace(/^0+/, '');
  if (/^[6-9]\d{9}$/.test(d)) return `+91${d}`;
  if (/^91[6-9]\d{9}$/.test(d)) return `+${d}`;
  return null;
}

const friendly = (m: string) =>
  /provider|sms|twilio|disabled|not enabled/i.test(m) ? 'Phone sign-in is not set up yet (no SMS service connected).'
    : /not found|signups not allowed|user not found/i.test(m) ? 'No account uses this phone number yet. Sign in with email, then add your phone in Change Password.'
    : /expired|invalid|token/i.test(m) ? 'That code is wrong or has expired. Ask for a new code.'
    : m;

/** Send a sign-in code to an existing account's phone. */
export async function sendLoginOtp(phone: string) {
  const { error } = await supabase.auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
  return { error: error ? friendly(error.message) : null };
}
export async function verifyLoginOtp(phone: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ phone, token: token.trim(), type: 'sms' });
  return { error: error ? friendly(error.message) : null };
}

/** Signed in: link a phone to the account (a code is sent to confirm it). */
export async function startPhoneLink(phone: string) {
  const { error } = await supabase.auth.updateUser({ phone });
  return { error: error ? friendly(error.message) : null };
}
export async function verifyPhoneLink(phone: string, token: string) {
  const { error } = await supabase.auth.verifyOtp({ phone, token: token.trim(), type: 'phone_change' });
  return { error: error ? friendly(error.message) : null };
}
