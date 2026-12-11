import { useState, type ReactNode } from 'react';
import { ArrowLeft, ShieldCheck, UserPlus, UserRound } from 'lucide-react';
import { BRANDING } from '../../../../branding.config';
import { supabase } from '../lib/supabase';
import { useApp } from '../app/session';
import { checkLocalPin, listLocalUsers, saveLocalUser } from '../lib/localUsers';
import { Button, Card, Field, Input, Select, Tabs, useAction } from '../components/ui';

type Screen = 'start' | 'admin' | 'staff' | 'signup';
export type LoginAs = 'admin' | 'staff';

/**
 * Start page with three ways in: Admin login, Staff login and Create account.
 * With cloud sync, sign-in goes straight to Supabase Auth (the app never stores passwords) and the role comes from the
 * company's user list – the login page only says which one the person expects. Without cloud sync, people pick their
 * device profile and type their PIN.
 */
export function Login() {
  const app = useApp();
  const [screen, setScreen] = useState<Screen>(() => (app.mode === 'local' ? 'admin' : 'start'));
  const local = app.mode === 'local' || !supabase;
  const profiles = listLocalUsers();

  const shell = (title: string, sub: string, body: ReactNode, back = true) => (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand to-brand-dark p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-white">
          <img src="./favicon.svg" alt="" className="mb-3 h-16 w-16 rounded-2xl shadow-lg" />
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-center text-sm text-white/80">{sub}</p>
        </div>
        <Card>
          {back && screen !== 'start' && (
            <button type="button" onClick={() => setScreen('start')} className="mb-3 flex items-center gap-1 text-sm text-slate-500 hover:text-brand"><ArrowLeft size={14} />All sign-in options</button>
          )}
          {body}
        </Card>
      </div>
    </div>
  );

  if (screen === 'start') {
    return shell(BRANDING.appName, BRANDING.tagline, (
      <div className="flex flex-col gap-3">
        <Choice icon={<ShieldCheck />} title="Admin login" sub="Owner / manager – sees and changes everything" onClick={() => setScreen('admin')} />
        <Choice icon={<UserRound />} title="Staff login" sub="Shop staff – billing, payments in and stock" onClick={() => setScreen('staff')} />
        <Choice icon={<UserPlus />} title="Create account" sub="New here? Set up your business – you become its Admin" onClick={() => setScreen('signup')} />
        {supabase && (
          <div className="mt-1 border-t pt-3">
            <Button variant="ghost" className="w-full" onClick={app.startLocal}>Use on this device only (no sync)</Button>
          </div>
        )}
      </div>
    ), false);
  }

  if (local) {
    if (screen === 'signup') return shell('Create account', 'Set up the Admin for this device', <LocalSignup onDone={() => setScreen('admin')} />);
    const role = screen === 'admin' ? 'owner' : 'staff';
    const list = profiles.filter((p) => p.role === role);
    return shell(screen === 'admin' ? 'Admin login' : 'Staff login', 'Pick your name and type your PIN',
      list.length ? <LocalPinLogin key={screen} users={list} /> : profiles.length === 0 && screen === 'admin' ? (
        <div className="flex flex-col gap-3 text-sm text-slate-600">
          <p>No Admin has been set up on this device yet. Create one now, or carry on without a PIN (you can add Admin and Staff PINs later in Settings → Users).</p>
          <Button onClick={() => setScreen('signup')}>Create Admin account</Button>
          <Button variant="outline" onClick={app.startLocal}>Continue without a PIN</Button>
        </div>
      ) : <p className="text-sm text-slate-600">{screen === 'staff' ? 'No staff have been added on this device yet. Ask your Admin to add you in Settings → Users.' : 'No Admin profile found.'}</p>);
  }

  return shell(screen === 'admin' ? 'Admin login' : screen === 'staff' ? 'Staff login' : 'Create account',
    screen === 'signup' ? 'For the business owner. Staff are added by the Admin.' : 'Sign in with your email',
    <CloudForm key={screen} screen={screen} />);
}

const Choice = ({ icon, title, sub, onClick }: { icon: ReactNode; title: string; sub: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex items-center gap-3 rounded-xl border p-4 text-left hover:border-brand hover:bg-brand-50">
    <span className="rounded-full bg-brand-50 p-2 text-brand">{icon}</span>
    <span><span className="block font-semibold">{title}</span><span className="block text-sm text-slate-500">{sub}</span></span>
  </button>
);

function CloudForm({ screen }: { screen: Exclude<Screen, 'start'> }) {
  const { run, busy } = useAction();
  const [tab, setTab] = useState<'password' | 'code'>(screen === 'staff' ? 'code' : 'password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [otpType, setOtpType] = useState<'email' | 'signup'>('email');
  const [msg, setMsg] = useState('');
  const signup = screen === 'signup' && !codeSent;
  const remember = () => localStorage.setItem('fb.loginAs', screen === 'staff' ? 'staff' : 'admin');

  return (
    <>
      {!signup && !(screen === 'signup' && codeSent) && <Tabs tabs={[{ id: 'password', label: 'Password' }, { id: 'code', label: 'Email code' }]} value={tab} onChange={(t) => { setTab(t); setMsg(''); setCodeSent(false); }} />}
      <form className="flex flex-col gap-3" onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (signup) {
            if (password !== password2) throw new Error('The two passwords are different');
            const { data, error } = await supabase!.auth.signUp({ email, password, options: { data: { display_name: name.trim() } } });
            if (error) throw error;
            remember();
            if (!data.session) { setOtpType('signup'); setTab('code'); setCodeSent(true); setMsg('Account created. Enter the 6-digit code we emailed you to confirm it.'); }
          } else if (tab === 'password' && !(screen === 'signup')) {
            remember();
            const { error } = await supabase!.auth.signInWithPassword({ email, password });
            if (error) throw error;
          } else if (!codeSent) {
            setOtpType('email');
            // staff are added by the Admin first, so they never create a new account here
            const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: screen === 'admin' } });
            if (error) throw new Error(screen === 'staff' && /signups? not allowed|not found/i.test(error.message) ? 'This email has not been added yet. Ask your Admin to add you in Settings → Users.' : error.message);
            setCodeSent(true);
            setMsg('We emailed you a 6-digit code.');
          } else {
            remember();
            const { error } = await supabase!.auth.verifyOtp({ email, token: code.trim(), type: otpType });
            if (error) throw error;
          }
        });
      }}>
        {signup && <Field label="Your name"><Input autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>}
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={codeSent} /></Field>
        {(signup || tab === 'password') && !codeSent && (
          <Field label="Password" hint={signup ? 'At least 8 characters.' : undefined}><Input type="password" autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        )}
        {signup && <Field label="Password again"><Input type="password" autoComplete="new-password" required value={password2} onChange={(e) => setPassword2(e.target.value)} /></Field>}
        {codeSent && <Field label="6-digit code"><Input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
        {msg && <p className="rounded-lg bg-brand-50 p-2 text-sm text-brand">{msg}</p>}
        <Button type="submit" disabled={busy}>{signup ? 'Create account' : codeSent ? 'Verify code' : tab === 'code' ? 'Send code' : 'Sign in'}</Button>
        {screen === 'staff' && <p className="text-center text-xs text-slate-500">First time? Your Admin adds your email in Settings → Users. Then choose <b>Email code</b> here.</p>}
        {screen === 'admin' && tab === 'password' && <p className="text-center text-xs text-slate-500">Forgot your password? Use <b>Email code</b>, then change it in Settings → Account.</p>}
      </form>
    </>
  );
}

function LocalPinLogin({ users }: { users: ReturnType<typeof listLocalUsers> }) {
  const app = useApp();
  const { run, busy } = useAction();
  const [id, setId] = useState(users[0].id);
  const [pin, setPin] = useState('');
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault();
      run(async () => {
        const u = await checkLocalPin(id, pin);
        if (!u) { setPin(''); throw new Error('Wrong PIN'); }
        app.startLocal();
        app.localLogin(u);
      });
    }}>
      <Field label="Name"><Select value={id} onChange={(e) => setId(e.target.value)} options={users.map((u) => ({ value: u.id, label: u.name }))} /></Field>
      <Field label="PIN"><Input type="password" inputMode="numeric" autoComplete="current-password" autoFocus required maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></Field>
      <Button type="submit" disabled={busy || pin.length < 4}>Sign in</Button>
    </form>
  );
}

function LocalSignup({ onDone }: { onDone: () => void }) {
  const app = useApp();
  const { run, busy } = useAction();
  const hasAdmin = listLocalUsers().some((u) => u.role === 'owner');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  if (hasAdmin) {
    return (
      <div className="flex flex-col gap-3 text-sm text-slate-600">
        <p>This device already has an Admin. Sign in as Admin and add more people in Settings → Users.</p>
        <Button onClick={onDone}>Go to Admin login</Button>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => {
      e.preventDefault();
      run(async () => {
        if (pin !== pin2) throw new Error('The two PINs are different');
        const u = await saveLocalUser({ name, role: 'owner', pin });
        app.startLocal();
        app.localLogin(u);
      }, 'Admin account created');
    }}>
      <p className="text-sm text-slate-600">Data stays on this device (no cloud sync). To use the app on your phone and PC together, set up cloud sync first – see SETUP_GUIDE.md.</p>
      <Field label="Your name"><Input autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="PIN (4–8 digits)" hint="You type this every time you open the app."><Input type="password" inputMode="numeric" autoComplete="new-password" required maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></Field>
      <Field label="PIN again"><Input type="password" inputMode="numeric" autoComplete="new-password" required maxLength={8} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} /></Field>
      <Button type="submit" disabled={busy || pin.length < 4}>Create Admin account</Button>
    </form>
  );
}

/** Someone used "Admin login" but is Staff in this company: say so instead of quietly letting them in. */
export function RoleMismatch() {
  const app = useApp();
  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-brand to-brand-dark p-4">
      <Card className="w-full max-w-md">
        <h1 className="mb-2 text-lg font-semibold">This is a Staff account</h1>
        <p className="mb-4 text-sm text-slate-600">{app.email} is Staff in this company, so it can't use Admin login. Ask the Admin if you need more access.</p>
        <div className="flex flex-col gap-2">
          <Button onClick={() => { localStorage.setItem('fb.loginAs', 'staff'); app.reloadSettings(); }}>Continue as Staff</Button>
          <Button variant="outline" onClick={app.signOut}>Sign out</Button>
        </div>
      </Card>
    </div>
  );
}
