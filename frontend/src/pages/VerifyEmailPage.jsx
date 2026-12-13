import React, { useEffect, useRef, useState } from 'react';
import { MailCheck, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import BrandLogo from '../components/BrandLogo';

/** After sign-up: enter the 6-digit code from the email before the CRM opens. */
export default function VerifyEmailPage() {
  const { profile, signOut, markEmailVerified } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [wait, setWait] = useState(60); // a code was just sent at sign-up
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const verify = async (e) => {
    e?.preventDefault();
    if (code.length !== 6) { setMsg({ type: 'error', text: 'Enter the 6-digit code from the email.' }); return; }
    setBusy('verify'); setMsg(null);
    try {
      await api.verifyEmail(code);
      markEmailVerified();
    } catch (err) {
      setMsg({ type: 'error', text: err.message || 'The code could not be checked. Try again.' });
      setBusy('');
    }
  };
  const resend = async () => {
    setBusy('resend'); setMsg(null);
    try {
      const r = await api.resendVerifyCode();
      setMsg({ type: 'success', text: r.message || 'A new code was sent.' });
      setWait(60); setCode('');
    } catch (err) {
      const s = String(err.message || '').match(/wait (\d+) seconds/);
      if (s) setWait(Number(s[1]));
      setMsg({ type: 'error', text: err.message || 'The email could not be sent. Try again.' });
    } finally { setBusy(''); }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md p-6 sm:p-8 bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100" data-verify-email>
        <div className="flex items-center gap-3 mb-4">
          <BrandLogo size={36} />
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Confirm your email</h1>
        </div>
        <div className="flex items-start gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-100 mb-5">
          <MailCheck size={20} className="text-emerald-600 shrink-0 mt-0.5" />
          <p className="text-sm text-slate-700">We sent a 6-digit code to <strong className="break-all">{profile?.email}</strong>. Enter it below to open your CRM. Check the spam folder if you do not see it.</p>
        </div>
        {msg && <div className={`p-3 mb-4 rounded-xl text-xs font-semibold border ${msg.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>{msg.text}</div>}
        <form onSubmit={verify} className="space-y-4">
          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">6-digit code
            <input
              ref={inputRef}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="mt-1.5 w-full px-4 py-3 rounded-xl border border-slate-200 text-center text-2xl font-bold tracking-[0.5em] text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              placeholder="••••••"
              aria-label="6-digit code"
              data-verify-code
            />
          </label>
          <button type="submit" disabled={busy !== '' || code.length !== 6} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2">
            {busy === 'verify' ? <Loader2 size={16} className="animate-spin" /> : null} Confirm and open my CRM
          </button>
        </form>
        <div className="flex items-center justify-between mt-5 text-xs">
          <button type="button" onClick={resend} disabled={busy !== '' || wait > 0} className="flex items-center gap-1.5 font-semibold text-emerald-700 disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed" data-verify-resend>
            {busy === 'resend' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
          </button>
          <button type="button" onClick={signOut} className="flex items-center gap-1.5 font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"><LogOut size={13} /> Use another account</button>
        </div>
      </div>
    </div>
  );
}
