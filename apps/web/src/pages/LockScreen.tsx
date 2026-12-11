import { useState } from 'react';
import { Lock } from 'lucide-react';
import { useApp } from '../app/session';
import { Button, Input } from '../components/ui';

/** PIN hash (SHA-256 with a per-install salt). The PIN only unlocks this device's screen; it is not the account password. */
export async function hashPin(pin: string) {
  let salt = localStorage.getItem('fb.pinSalt');
  if (!salt) { salt = crypto.randomUUID(); localStorage.setItem('fb.pinSalt', salt); }
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function LockScreen() {
  const { setLocked, signOut } = useApp();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [tries, setTries] = useState(0);
  const submit = async () => {
    if ((await hashPin(pin)) === localStorage.getItem('fb.pinHash')) { setLocked(false); return; }
    setTries(tries + 1);
    setPin('');
    setErr(tries >= 4 ? 'Too many wrong PINs. Sign out and sign in again to reset the PIN.' : 'Wrong PIN');
  };
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-brand p-6 text-white">
      <Lock size={40} />
      <h1 className="text-xl font-semibold">Enter your PIN</h1>
      <form className="flex w-60 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Input autoFocus type="password" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="text-center text-2xl tracking-[0.5em] text-slate-900" disabled={tries >= 5} />
        {err && <p className="text-center text-sm text-amber-200">{err}</p>}
        <Button type="submit" variant="secondary" disabled={tries >= 5}>Unlock</Button>
        <Button variant="ghost" className="text-white hover:bg-white/10" onClick={() => { localStorage.removeItem('fb.pinHash'); signOut(); }}>Forgot PIN – sign out</Button>
      </form>
    </div>
  );
}
