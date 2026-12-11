import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { canOpenReport, formatDateDMY, todayDubai } from '@fabricbooks/core';
import { REPORTS, reportById, reportToExcel, type ReportFilter } from '@fabricbooks/db';
import { useCtx } from '../app/session';
import { useAccounts, useCategories, useCompany, useItems, useLocations, useParties, useQ, itemLabel } from '../app/hooks';
import { Button, Card, Field, Input, PageHeader, Select, useAction } from '../components/ui';
import { ReportTable } from './Parties';
import { pdfBytes, reportDefinition } from '../lib/pdf';
import { MIME, saveFile } from '../lib/platform';

export function ReportsIndex() {
  const ctx = useCtx();
  const groups = useMemo(() => {
    const g = new Map<string, typeof REPORTS>();
    for (const r of REPORTS.filter((r) => canOpenReport(ctx.role, r.group, r.id, r.costs, ctx.settings.staffAccess))) g.set(r.group, [...(g.get(r.group) ?? []), r]);
    return [...g.entries()];
  }, [ctx.role, ctx.settings.staffAccess]);
  return (
    <div>
      <PageHeader title="Reports" subtitle="Every report can be filtered, opened, and exported to PDF or Excel" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map(([g, rs]) => (
          <Card key={g} title={g}>
            <ul className="space-y-1 text-sm">{rs.map((r) => <li key={r.id}><Link to={`/reports/${r.id}`} className="text-brand hover:underline">{r.title}</Link></li>)}</ul>
          </Card>
        ))}
      </div>
    </div>
  );
}

const PRESETS = () => {
  const t = todayDubai();
  const y = +t.slice(0, 4);
  const m = t.slice(0, 7);
  const q = Math.floor((+t.slice(5, 7) - 1) / 3);
  const qs = `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`;
  const qe = new Date(Date.UTC(y, q * 3 + 3, 0)).toISOString().slice(0, 10);
  const lm = new Date(Date.UTC(y, +t.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  return {
    'This month': [`${m}-01`, t], 'Last month': [`${lm}-01`, new Date(Date.UTC(+lm.slice(0, 4), +lm.slice(5, 7), 0)).toISOString().slice(0, 10)],
    'This quarter': [qs, qe], 'This year': [`${y}-01-01`, `${y}-12-31`], 'Last year': [`${y - 1}-01-01`, `${y - 1}-12-31`], Today: [t, t],
  } as Record<string, [string, string]>;
};

export function ReportView() {
  const { id } = useParams<{ id: string }>();
  const [sp] = useSearchParams();
  const ctx = useCtx();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const def = reportById(id!);
  const company = useCompany().data;
  const parties = useParties().data ?? [];
  const items = useItems().data ?? [];
  const cats = useCategories().data ?? [];
  const locs = useLocations().data ?? [];
  const accts = useAccounts().data ?? [];
  const y = new Date().getFullYear();
  const [f, setF] = useState<ReportFilter>({ from: `${y}-01-01`, to: todayDubai(), days: 90, account_code: sp.get('account') ?? undefined });
  const res = useQ(['report', id, f], (c) => def!.run(c, f), !!def).data;
  if (!def) return <p>Unknown report.</p>;
  if (!canOpenReport(ctx.role, def.group, def.id, def.costs, ctx.settings.staffAccess)) return <p>You don't have access to this report.</p>;
  const period = def.filters.includes('from') ? `${formatDateDMY(f.from)} – ${formatDateDMY(f.to)}` : `As of ${formatDateDMY(f.to)}`;
  const has = (k: keyof ReportFilter) => def.filters.includes(k);
  const fileTitle = `${def.title}${f.party_id ? ' – ' + (parties.find((p) => p.id === f.party_id)?.name ?? '') : ''}`;

  return (
    <div>
      <PageHeader title={def.title} subtitle={period} actions={res && <>
        <Button variant="outline" disabled={busy} onClick={() => run(async () => saveFile(`${fileTitle}.pdf`, await pdfBytes(reportDefinition(company?.name ?? '', fileTitle, period, res, ctx.settings.print.accentColor)), MIME.pdf))}><Printer size={16} />PDF</Button>
        <Button variant="outline" disabled={busy} onClick={() => run(async () => { const x = await reportToExcel(ctx, fileTitle, period, res); await saveFile(x.fileName, x.data, MIME.xlsx); })}><FileSpreadsheet size={16} />Excel</Button>
      </>} />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          {has('from') && <Field label="Period"><Select className="w-40" value="" onChange={(e) => { const p = PRESETS()[e.target.value]; if (p) setF({ ...f, from: p[0], to: p[1] }); }} options={Object.keys(PRESETS()).map((k) => ({ value: k, label: k }))} placeholder="Quick pick…" /></Field>}
          {has('from') && <Field label="From"><Input type="date" className="w-40" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>}
          {(has('to') || has('from')) && <Field label={has('from') ? 'To' : 'As of'}><Input type="date" className="w-40" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>}
          {has('party_id') && <Field label="Party"><Select className="w-52" value={f.party_id ?? ''} onChange={(e) => setF({ ...f, party_id: e.target.value || undefined })} options={parties.map((p) => ({ value: p.id, label: p.name }))} placeholder="All" /></Field>}
          {has('item_id') && <Field label="Item"><Select className="w-52" value={f.item_id ?? ''} onChange={(e) => setF({ ...f, item_id: e.target.value || undefined })} options={items.map((i) => ({ value: i.id, label: itemLabel(i) }))} placeholder="All" /></Field>}
          {has('category_id') && <Field label="Category"><Select className="w-40" value={f.category_id ?? ''} onChange={(e) => setF({ ...f, category_id: e.target.value || undefined })} options={cats.map((c) => ({ value: c.id, label: c.name }))} placeholder="All" /></Field>}
          {has('location_id') && <Field label="Location"><Select className="w-40" value={f.location_id ?? ''} onChange={(e) => setF({ ...f, location_id: e.target.value || undefined })} options={locs.map((l) => ({ value: l.id, label: l.name }))} placeholder="All" /></Field>}
          {has('account_code') && <Field label="Account"><Select className="w-56" value={f.account_code ?? ''} onChange={(e) => setF({ ...f, account_code: e.target.value || undefined })} options={accts.map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }))} placeholder="Choose…" /></Field>}
          {has('days') && <Field label="Not sold for (days)"><Input className="w-28" inputMode="numeric" value={f.days ?? 90} onChange={(e) => setF({ ...f, days: Number(e.target.value) || 0 })} /></Field>}
        </div>
      </Card>
      <Card>{res ? <ReportTable r={res} onDrill={(i) => { const d = res.drill?.[i]; if (d?.kind === 'document') nav(`/doc/${d.id}`); }} /> : <p className="text-slate-500">Loading…</p>}</Card>
    </div>
  );
}
