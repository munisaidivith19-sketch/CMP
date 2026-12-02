import { useState } from 'react';
import { AlertTriangle, LogIn, ShieldCheck } from 'lucide-react';
import { explainProblem } from '../lib/explain.js';
import { Button, Card } from '../ui.jsx';

// The gate kiosk starts at the e-mail box (focus once, when it mounts).
const focusOnMount = (el) => {
  el?.focus();
};

/** Security sign-in against the existing J.N.N accounts. The server refuses every other role. */
export default function Login({ info, notice, onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setBusy(true);
    setError(null);
    const r = await window.gate.auth.login(email, password);
    setBusy(false);
    setPassword('');
    if (r.ok) return onSignedIn(r.guard);
    // Credential failures keep the server's own wording (attempts left, lock time).
    const explained = explainProblem(r.kind === 'auth' ? 'validation' : r.kind, r.message);
    setError(r.kind === 'auth' ? { title: 'Sign-in failed', action: r.message || 'Check the email and password.' } : explained);
  };

  const shown = error || notice;
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Brand panel: the same dark console rail as the signed-in sidebar. */}
      <aside className="dark relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-500 text-slate-950">
            <ShieldCheck className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <p className="font-extrabold leading-tight">J.N.N Institute of Engineering</p>
            <p className="text-sm text-slate-400">Campus gate · Security</p>
          </div>
        </div>
        <div className="max-w-md">
          <p className="text-4xl font-extrabold leading-tight tracking-tight">Every exit and return, recorded at the gate.</p>
          <ul className="mt-6 space-y-3 text-sm text-slate-300">
            <li className="flex gap-3"><Check /> Scan a gate pass QR — OUT or IN is decided by the QR.</li>
            <li className="flex gap-3"><Check /> The server checks approval and records it once, even on repeat scans.</li>
            <li className="flex gap-3"><Check /> Parents are told automatically when a student leaves.</li>
          </ul>
        </div>
        <p className="text-xs text-slate-500">Gate Scanner {info.version ? `v${info.version}` : ''} · Security accounts only</p>
      </aside>
      <div className="flex items-center justify-center p-6">
      <Card className="w-full max-w-md !p-8">
        <div className="mb-7">
          <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary-600 text-white lg:hidden dark:bg-primary-500 dark:text-slate-950">
            <ShieldCheck className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight">Sign in to the gate</h1>
          <p className="mt-1 text-sm muted">Use your J.N.N Security account.</p>
        </div>
        {shown && (
          <div role="alert" className="mb-5 flex gap-2 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-800 ring-1 ring-inset ring-rose-600/20 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <div>
              <p className="font-bold">{shown.title}</p>
              <p>{shown.action}</p>
            </div>
          </div>
        )}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label" htmlFor="email">College email</label>
            <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} ref={focusOnMount} required />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <Button type="submit" className="min-h-[44px] w-full" icon={LogIn} loading={busy}>
            Sign in
          </Button>
        </form>
        <p className="mt-4 text-xs muted">
          Only Security accounts can use this app. You stay signed in on this PC until you sign out or switch guard; the server can end the session at any time.
          {!info.secureStorage && ' Windows secure storage is unavailable here, so you will be asked to sign in again after restarting.'}
        </p>
      </Card>
      </div>
    </div>
  );
}

function Check() {
  return (
    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary-500/20 text-primary-300" aria-hidden>
      <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );
}
