import { useEffect, useState } from 'react';
import { exportBackup } from '@fabricbooks/db';
import { todayDubai } from '@fabricbooks/core';
import { desktop } from '../lib/platform';
import { useApp } from './session';
import { Button } from '../components/ui';

const DAYS = { daily: 1, weekly: 7, monthly: 30 } as const;

/** Windows only: "update ready" banner and the automatic backup into the Excel folder. */
export function DesktopExtras() {
  const { ctx } = useApp();
  const [update, setUpdate] = useState<string | null>(null);
  const d = desktop();

  useEffect(() => { d?.onUpdateReady((v) => setUpdate(v)); }, [d]);

  useEffect(() => {
    if (!d || !ctx || !ctx.settings.backup.auto) return;
    const key = `fb.backup.last.${ctx.companyId}`;
    const last = localStorage.getItem(key);
    const due = !last || (Date.now() - new Date(last).getTime()) / 86_400_000 >= DAYS[ctx.settings.backup.frequency];
    if (!due) return;
    (async () => {
      const b = await exportBackup(ctx);
      const folder = ctx.settings.excel.folder || (await d.defaultFolder());
      await d.writeFile(folder, `Backups/FabricBooks backup ${todayDubai()}.json`, new TextEncoder().encode(JSON.stringify(b)));
      localStorage.setItem(key, new Date().toISOString());
    })().catch((e) => console.warn('Automatic backup failed', e));
  }, [d, ctx]);

  if (!update) return null;
  return (
    <div className="no-print flex items-center justify-between gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-900">
      <span>FabricBooks {update} is ready. Restart to update – your data stays as it is.</span>
      <Button size="sm" onClick={() => d?.installUpdate()}>Restart now</Button>
    </div>
  );
}
