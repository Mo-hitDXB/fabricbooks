import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { AlertTriangle, Banknote, CalendarClock, MessageCircle, PackageMinus } from 'lucide-react';
import { formatDateDMY, todayDubai } from '@fabricbooks/core';
import { buildReminders, reminderMessage, type ReminderItem } from '@fabricbooks/db';
import { useCtx } from '../app/session';
import { useQ } from '../app/hooks';
import { Button, Card, PageHeader, useAction } from '../components/ui';
import { isNative, openUrl } from '../lib/platform';

const ICON = { overdue: <AlertTriangle className="text-red-600" size={18} />, pdc: <Banknote className="text-amber-600" size={18} />, low_stock: <PackageMinus className="text-orange-600" size={18} />, recurring: <CalendarClock className="text-brand" size={18} />, custom: null };

/** Phone notifications for today's reminders (once a day). */
export async function notifyReminders(list: ReminderItem[]) {
  if (!isNative() || !list.length) return;
  const key = `fb.notified.${todayDubai()}`;
  if (localStorage.getItem(key)) return;
  localStorage.setItem(key, '1');
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const perm = await LocalNotifications.requestPermissions();
  if (perm.display !== 'granted') return;
  await LocalNotifications.schedule({ notifications: [{ id: Date.now() % 100000, title: `${list.length} reminder(s) today`, body: list.slice(0, 3).map((r) => r.title).join(' · '), schedule: { at: new Date(Date.now() + 1000) } }] });
}

export function Reminders() {
  const ctx = useCtx();
  const nav = useNavigate();
  const { run } = useAction();
  const list = useQ(['reminders'], (c) => buildReminders(c)).data ?? [];
  useEffect(() => { notifyReminders(list).catch(() => {}); }, [list]);
  return (
    <div>
      <PageHeader title="Reminders" subtitle="Overdue payments, cheques to deposit, low stock and recurring expenses" />
      <Card>
        {list.length ? (
          <ul className="divide-y">
            {list.map((r, i) => (
              <li key={i} className="flex items-center gap-3 py-3">
                {ICON[r.kind]}
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.title}</div>
                  <div className="text-sm text-slate-500">{r.detail}{r.due && ` · ${formatDateDMY(r.due)}`}</div>
                </div>
                {r.kind === 'overdue' && r.party_id && <Button size="sm" variant="outline" onClick={() => run(async () => openUrl((await reminderMessage(ctx, r.party_id!)).url))}><MessageCircle size={14} />WhatsApp</Button>}
                {r.kind === 'overdue' && r.ref_id && <Button size="sm" variant="ghost" onClick={() => nav(`/doc/${r.ref_id}`)}>Open</Button>}
                {r.kind === 'pdc' && <Button size="sm" variant="ghost" onClick={() => nav('/cheques')}>Cheques</Button>}
                {r.kind === 'low_stock' && r.ref_id && <Button size="sm" variant="ghost" onClick={() => nav(`/items/${r.ref_id}`)}>Item</Button>}
              </li>
            ))}
          </ul>
        ) : <p className="py-6 text-center text-slate-500">Nothing needs attention. 🎉</p>}
      </Card>
    </div>
  );
}
