import { useState } from 'react';
import { AlertCircle, ArrowLeft, Phone, ShieldCheck } from 'lucide-react';
import { normalizePhone, sendLoginOtp, verifyLoginOtp } from '@/lib/phoneAuth';

// Sign in with phone number + one-time code. Also the way back in when the
// password is forgotten: sign in by code, then set a new password.
export default function PhoneSignIn({ onBack }: { onBack: () => void }) {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    const p = normalizePhone(phone);
    if (!p) { setError('Enter a valid mobile number.'); return; }
    setLoading(true);
    const { error } = await sendLoginOtp(p);
    setLoading(false);
    if (error) { setError(error); return; }
    setSentTo(p);
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sentTo) return;
    setError(null);
    setLoading(true);
    const { error } = await verifyLoginOtp(sentTo, code);
    setLoading(false);
    if (error) setError(error);
  };

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="w-3.5 h-3.5" /> Back to email sign-in</button>
      {!sentTo ? (
        <form onSubmit={send} className="space-y-4">
          <div>
            <label htmlFor="otp-phone" className="block text-sm font-medium text-slate-600 mb-1.5">Mobile number</label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input id="otp-phone" type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="e.g. 98765 43210" autoFocus />
            </div>
          </div>
          {error && <p className="flex items-center gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}</p>}
          <button type="submit" disabled={loading} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 disabled:opacity-60">{loading ? 'Sending…' : 'Send code'}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-4">
          <p className="text-sm text-slate-500">Enter the 6-digit code sent to <strong>{sentTo}</strong>.</p>
          <div className="relative">
            <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input aria-label="Code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none tracking-[0.4em]" autoFocus />
          </div>
          {error && <p className="flex items-center gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg"><AlertCircle className="w-4 h-4 flex-shrink-0" />{error}</p>}
          <button type="submit" disabled={loading || code.length < 6} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 disabled:opacity-60">{loading ? 'Checking…' : 'Sign in'}</button>
          <button type="button" onClick={() => send()} disabled={loading} className="w-full text-sm text-sky-600">Send a new code</button>
        </form>
      )}
      <p className="text-xs text-slate-400">Forgot your password? Sign in with a code, then use Change Password in the menu.</p>
    </div>
  );
}
