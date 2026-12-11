import { useState } from 'react';
import { BRANDING } from '../../../../branding.config';
import { supabase } from '../lib/supabase';
import { useApp } from '../app/session';
import { Button, Card, Field, Input, Tabs, useAction } from '../components/ui';

/** Sign in. Passwords go straight to Supabase Auth; the app never stores them. */
export function Login() {
  const { startLocal } = useApp();
  const { run, busy } = useAction();
  const [tab, setTab] = useState<'password' | 'code' | 'signup'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [otpType, setOtpType] = useState<'email' | 'signup'>('email');
  const [msg, setMsg] = useState('');

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand to-brand-dark p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-white">
          <img src="./favicon.svg" alt="" className="mb-3 h-16 w-16 rounded-2xl shadow-lg" />
          <h1 className="text-2xl font-bold">{BRANDING.appName}</h1>
          <p className="text-sm text-white/80">{BRANDING.tagline}</p>
        </div>
        <Card>
          {supabase ? (
            <>
              <Tabs tabs={[{ id: 'password', label: 'Sign in' }, { id: 'code', label: 'Email code' }, { id: 'signup', label: 'Create account' }]} value={tab} onChange={(t) => { setTab(t); setMsg(''); }} />
              <form className="flex flex-col gap-3" onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  if (tab === 'password') {
                    const { error } = await supabase!.auth.signInWithPassword({ email, password });
                    if (error) throw error;
                  } else if (tab === 'signup') {
                    const { data, error } = await supabase!.auth.signUp({ email, password });
                    if (error) throw error;
                    if (!data.session) { setOtpType('signup'); setTab('code'); setCodeSent(true); setMsg('Account created. Enter the 6-digit code we emailed you to confirm it.'); }
                  } else if (!codeSent) {
                    setOtpType('email');
                    const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
                    if (error) throw error;
                    setCodeSent(true);
                    setMsg('We emailed you a 6-digit code.');
                  } else {
                    const { error } = await supabase!.auth.verifyOtp({ email, token: code.trim(), type: otpType });
                    if (error) throw error;
                  }
                });
              }}>
                <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
                {tab !== 'code' && <Field label="Password" hint={tab === 'signup' ? 'At least 8 characters.' : undefined}><Input type="password" autoComplete={tab === 'signup' ? 'new-password' : 'current-password'} minLength={tab === 'signup' ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>}
                {tab === 'code' && codeSent && <Field label="6-digit code"><Input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
                {msg && <p className="rounded-lg bg-brand-50 p-2 text-sm text-brand">{msg}</p>}
                <Button type="submit" disabled={busy}>{tab === 'password' ? 'Sign in' : tab === 'signup' ? 'Create account' : codeSent ? 'Verify code' : 'Send code'}</Button>
                {tab === 'password' && <p className="text-center text-xs text-slate-500">Forgot your password? Use <b>Email code</b> to sign in, then change it in Settings → Account.</p>}
              </form>
            </>
          ) : (
            <p className="mb-3 text-sm text-slate-600">Cloud sync is not set up in this build (no Supabase keys). You can still use the app on this device. See SETUP_GUIDE.md to turn on phone ↔ PC sync.</p>
          )}
          <div className="mt-4 border-t pt-4">
            <Button variant="outline" className="w-full" onClick={startLocal}>Use on this device only (no sync)</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
