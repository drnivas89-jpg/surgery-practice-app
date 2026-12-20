import { useState } from 'react';
import { Phone } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { normalizePhone, startPhoneLink, verifyPhoneLink } from '@/lib/phoneAuth';

// Signed in: add a mobile number to the account so you can sign in by OTP.
export default function PhoneLinkSection() {
  const { user } = useAuth();
  const [phone, setPhone] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const linked = user?.phone ? `+${user.phone.replace(/^\+/, '')}` : null;

  const send = async () => {
    const p = normalizePhone(phone);
    if (!p) { setMsg('Enter a valid mobile number.'); return; }
    const { error } = await startPhoneLink(p);
    if (error) { setMsg(error); return; }
    setPending(p); setMsg(null);
  };
  const verify = async () => {
    if (!pending) return;
    const { error } = await verifyPhoneLink(pending, code);
    if (error) { setMsg(error); return; }
    setPending(null); setCode(''); setMsg(`${pending} can now be used to sign in with a code.`);
  };

  return (
    <div className="mt-5 pt-4 border-t border-slate-100 space-y-2">
      <p className="text-sm font-semibold text-slate-700 flex items-center gap-1.5"><Phone className="w-4 h-4 text-sky-500" /> Sign in with mobile (OTP)</p>
      {linked && !pending && <p className="text-xs text-slate-500">Linked number: <strong>{linked}</strong></p>}
      {!pending ? (
        <div className="flex gap-2">
          <input aria-label="Mobile number" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={linked ? 'Change number' : 'e.g. 98765 43210'} className="form-input py-2 text-sm flex-1" />
          <button type="button" onClick={send} className="px-3 py-2 rounded-lg bg-sky-600 text-white text-sm font-semibold">Send code</button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input aria-label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" className="form-input py-2 text-sm flex-1 tracking-widest" />
          <button type="button" onClick={verify} disabled={code.length < 6} className="px-3 py-2 rounded-lg bg-sky-600 text-white text-sm font-semibold disabled:opacity-50">Confirm</button>
        </div>
      )}
      {msg && <p className="text-xs text-slate-500">{msg}</p>}
    </div>
  );
}
