import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ArrowLeft, Lock, Mail, Eye, EyeOff, Loader2, KeyRound } from 'lucide-react';
import BrandLogo from '../components/BrandLogo';
import { api } from '../services/api';

const field = 'w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500';

/** Forgot password: email -> 6-digit code by email -> new password. */
function ForgotPassword({ initialEmail, onBack, onDone }) {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(initialEmail || '');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const sendCode = async (e) => {
    e?.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await api.forgotPassword(email.trim());
      setStep('code'); setMsg({ type: 'success', text: r.message });
    } catch (err) { setMsg({ type: 'error', text: err.message }); } finally { setBusy(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    if (pw.length < 6) { setMsg({ type: 'error', text: 'The new password must be at least 6 characters long.' }); return; }
    if (pw !== pw2) { setMsg({ type: 'error', text: 'The two passwords are not the same.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await api.resetPassword({ email: email.trim(), code, password: pw });
      onDone(email.trim(), r.message);
    } catch (err) { setMsg({ type: 'error', text: err.message }); setBusy(false); }
  };
  return (
    <div data-forgot-password>
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 mb-4 cursor-pointer"><ArrowLeft size={14} /> Back to sign in</button>
      <div className="flex items-center gap-3 mb-2"><KeyRound size={28} className="text-emerald-600" /><h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Set a new password</h1></div>
      <p className="text-xs text-slate-500 mb-5">{step === 'email' ? 'Enter the email you log in with. We will send you a 6-digit code.' : `Enter the code we sent to ${email.trim()} and choose a new password.`}</p>
      {msg && <div className={`p-3 mb-4 rounded-xl text-xs font-semibold border ${msg.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>{msg.text}</div>}
      {step === 'email' ? (
        <form onSubmit={sendCode} className="space-y-4">
          <input type="email" required className={field} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" data-forgot-email />
          <button type="submit" disabled={busy} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2">{busy && <Loader2 size={16} className="animate-spin" />} Send me a code</button>
        </form>
      ) : (
        <form onSubmit={save} className="space-y-3">
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className={`${field} text-center text-xl font-bold tracking-[0.4em] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal`} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-label="6-digit code" data-forgot-code />
          <div className="relative">
            <input type={show ? 'text' : 'password'} required autoComplete="new-password" className={`${field} pr-10`} placeholder="New password (at least 6 characters)" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="New password" />
            <button type="button" onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 pr-3.5 text-slate-400 cursor-pointer" aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
          <input type={show ? 'text' : 'password'} required autoComplete="new-password" className={field} placeholder="New password again" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label="New password again" />
          <button type="submit" disabled={busy || code.length !== 6} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2">{busy && <Loader2 size={16} className="animate-spin" />} Save new password</button>
          <button type="button" onClick={sendCode} disabled={busy} className="w-full text-xs font-semibold text-emerald-700 cursor-pointer">Send the code again</button>
        </form>
      )}
    </div>
  );
}

export default function LoginPage({ onSwitchToRegister, onBackToLanding, initialEmail = '' }) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState(() => initialEmail || localStorage.getItem('crm_remembered_email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem('crm_remembered_email')));
  // Show why the user was signed out (e.g. session ended) once, then forget it
  const [error, setError] = useState(() => {
    try {
      const reason = sessionStorage.getItem('crm_logout_reason');
      if (reason) {
        sessionStorage.removeItem('crm_logout_reason');
        return 'Your session ended. Please log in again.';
      }
    } catch {}
    return '';
  });
  const [loading, setLoading] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [notice, setNotice] = useState('');

  React.useEffect(() => {
    if (initialEmail) setEmail(initialEmail);
  }, [initialEmail]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signIn({ email, password });
      if (rememberMe) {
        localStorage.setItem('crm_remembered_email', email.trim());
      } else {
        localStorage.removeItem('crm_remembered_email');
      }
      window.history.pushState({}, '', '/');
    } catch (err) {
      const rawMsg = err.message || '';
      if (
        rawMsg.toLowerCase().includes("reading 'id'") ||
        rawMsg.toLowerCase().includes('cannot read') ||
        rawMsg.includes('500') ||
        rawMsg.toLowerCase().includes('internal server error')
      ) {
        setError('Login service had a problem. Please try again in a moment.');
      } else {
        setError(rawMsg || 'Invalid email or password');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md p-6 sm:p-8 bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 transition-all">
        {forgot ? (
          <ForgotPassword
            initialEmail={email}
            onBack={() => setForgot(false)}
            onDone={(mail, text) => { setForgot(false); setEmail(mail); setPassword(''); setError(''); setNotice(text || 'Password changed. Log in with your new password.'); }}
          />
        ) : (<>
        {onBackToLanding && (
          <button
            onClick={onBackToLanding}
            className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors mb-4 cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>Back to Home</span>
          </button>
        )}

        {/* Brand Header */}
        <div className="flex items-center gap-3 mb-2">
          <BrandLogo size={36} />
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Sign In to Your Workspace
            </h1>
          </div>
        </div>
        <p className="text-xs text-slate-500 mb-5">
          Enter your registered email and password to access your CRM workspace and trade leads.
        </p>

        {notice && !error && (
          <div className="p-3 mb-4 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl text-xs font-semibold" data-login-notice>{notice}</div>
        )}
        {error && (
          <div className="p-3 mb-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Work Email Address
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-slate-400">
                <Mail size={16} />
              </span>
              <input
                type="email"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                Password
              </label>
            </div>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none text-slate-400">
                <Lock size={16} />
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-600 focus:outline-none cursor-pointer transition-colors"
                title={showPassword ? 'Hide password' : 'Show password'}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {/* Remember Me Checkbox & Forgot Password */}
          <div className="flex items-center justify-between text-xs pt-0.5">
            <label className="flex items-center gap-2 cursor-pointer select-none text-slate-600 hover:text-slate-900 font-medium">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 focus:ring-offset-0 cursor-pointer accent-emerald-600"
              />
              <span>Remember me</span>
            </label>
            <button
              type="button"
              onClick={() => { setError(''); setNotice(''); setForgot(true); }}
              data-forgot-open
              className="text-emerald-600 hover:text-emerald-700 font-semibold cursor-pointer"
            >
              Forgot password?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-md shadow-emerald-600/20 hover:shadow-lg transition-all duration-200 disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Signing In...</span>
              </>
            ) : (
              <span>Sign In</span>
            )}
          </button>
        </form>

        <div className="text-center mt-6 text-sm text-slate-500">
          Don't have a company account?{' '}
          <button
            onClick={onSwitchToRegister}
            className="font-bold text-emerald-600 hover:text-emerald-700 transition-colors cursor-pointer"
          >
            Register Company
          </button>
        </div>
        </>)}
      </div>
    </div>
  );
}
