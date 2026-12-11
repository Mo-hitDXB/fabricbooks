/**
 * Admin / Staff profiles for "this device only" mode (one shop PC or phone shared by several people).
 * Each profile has a 4–8 digit PIN, stored only as a salted SHA-256 hash on this device.
 * With cloud sync, each person has their own login instead (Supabase) and roles are enforced on the server too.
 */
export interface LocalUser { id: string; name: string; role: 'owner' | 'staff'; salt: string; hash: string }

const KEY = 'fb.localUsers';
const CURRENT = 'fb.localUser';

export const listLocalUsers = (): LocalUser[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as LocalUser[]; } catch { return []; }
};
const write = (list: LocalUser[]) => localStorage.setItem(KEY, JSON.stringify(list));

async function sha(pin: string, salt: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function saveLocalUser(u: { id?: string; name: string; role: 'owner' | 'staff'; pin?: string }): Promise<LocalUser> {
  const list = listLocalUsers();
  const old = list.find((x) => x.id === u.id);
  if (!u.name.trim()) throw new Error('Enter a name');
  if (!old && !u.pin) throw new Error('Enter a PIN');
  if (u.pin && !/^\d{4,8}$/.test(u.pin)) throw new Error('The PIN must be 4–8 digits');
  if (old?.role === 'owner' && u.role !== 'owner' && list.filter((x) => x.role === 'owner').length === 1) throw new Error('Keep at least one Admin');
  const salt = u.pin ? crypto.randomUUID() : old!.salt;
  const user: LocalUser = { id: old?.id ?? crypto.randomUUID(), name: u.name.trim(), role: u.role, salt, hash: u.pin ? await sha(u.pin, salt) : old!.hash };
  write([...list.filter((x) => x.id !== user.id), user]);
  return user;
}

export function removeLocalUser(id: string) {
  const list = listLocalUsers();
  const u = list.find((x) => x.id === id);
  if (u?.role === 'owner' && list.filter((x) => x.role === 'owner').length === 1 && list.length > 1) throw new Error('Remove the staff profiles first, or add another Admin');
  write(list.filter((x) => x.id !== id));
}

export async function checkLocalPin(id: string, pin: string): Promise<LocalUser | null> {
  const u = listLocalUsers().find((x) => x.id === id);
  return u && (await sha(pin, u.salt)) === u.hash ? u : null;
}

/** The profile signed in on this device right now (cleared when the app closes). */
export const currentLocalUser = (): LocalUser | null => listLocalUsers().find((u) => u.id === sessionStorage.getItem(CURRENT)) ?? null;
export const setCurrentLocalUser = (id: string | null) => (id ? sessionStorage.setItem(CURRENT, id) : sessionStorage.removeItem(CURRENT));
