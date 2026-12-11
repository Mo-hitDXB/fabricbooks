import { useState } from 'react';
import { Building2, Plus, Sparkles } from 'lucide-react';
import { EMIRATES, type Emirate } from '@fabricbooks/core';
import { createCompany, loadSettings, seedDemo, uuid } from '@fabricbooks/db';
import { useApp } from '../app/session';
import { Button, Card, Field, Input, Select, useAction } from '../components/ui';

export function CompanyPicker() {
  const app = useApp();
  const { run, busy } = useAction();
  const [form, setForm] = useState({ name: '', trn: '', emirate: 'DXB' as Emirate, address: '', phone: '' });
  const base = () => ({ db: app.db!, userId: app.mode === 'cloud' ? app.userId : null, role: 'owner' as const, deviceId: localStorage.getItem('fb.deviceId')!, deviceLabel: localStorage.getItem('fb.deviceLabel')!, isOnline: () => navigator.onLine && app.mode === 'cloud', localNumbers: app.mode === 'local' });

  const create = () => run(async () => {
    if (!form.name.trim()) throw new Error('Enter the company name');
    if (form.trn && !/^\d{15}$/.test(form.trn)) throw new Error('TRN must be 15 digits');
    const id = uuid();
    await createCompany({ ...base(), companyId: id, settings: await loadSettings(app.db!, id) }, { ...form, name: form.name.trim(), legal_name: form.name.trim() }, app.email ?? 'owner');
    await app.reloadCompanies();
    await app.openCompany(id);
    app.changed();
  }, 'Company created');

  const demo = () => run(async () => {
    const c = await seedDemo(base(), new Date().getFullYear());
    await app.reloadCompanies();
    await app.openCompany(c.companyId);
    app.changed();
  }, 'Demo company loaded');

  return (
    <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-4 p-4 pt-10">
      <h1 className="text-2xl font-bold text-brand">Choose a company</h1>
      {app.companies.length > 0 && (
        <Card title="Your companies">
          <div className="flex flex-col gap-2">
            {app.companies.map((c) => (
              <button key={c.id} type="button" onClick={() => app.openCompany(c.id)} className="flex items-center gap-3 rounded-lg border p-3 text-left hover:border-brand hover:bg-brand-50">
                <Building2 className="text-brand" /><div><div className="font-semibold">{c.name}</div><div className="text-xs text-slate-500">{c.trn ? `TRN ${c.trn}` : 'No TRN'} · {EMIRATES[c.emirate as Emirate] ?? c.emirate}</div></div>
              </button>
            ))}
          </div>
        </Card>
      )}
      {app.mode === 'cloud' && app.companies.length === 0 && <p className="text-sm text-slate-600">If your employer invited you, their company appears here after the first sync. Otherwise create your own below.</p>}
      <Card title={<span className="flex items-center gap-2"><Plus size={18} />New company</span>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Company / trade name" className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Al Noor Textiles Trading LLC" /></Field>
          <Field label="TRN (VAT number)" hint="15 digits; leave empty if not VAT registered"><Input inputMode="numeric" maxLength={15} value={form.trn} onChange={(e) => setForm({ ...form, trn: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Emirate"><Select value={form.emirate} onChange={(e) => setForm({ ...form, emirate: e.target.value as Emirate })} options={Object.entries(EMIRATES).map(([value, label]) => ({ value, label }))} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={create} disabled={busy}>Create company</Button>
          <Button variant="secondary" onClick={demo} disabled={busy}><Sparkles size={16} />Try with demo data</Button>
          <Button variant="ghost" onClick={app.signOut}>Sign out</Button>
        </div>
      </Card>
    </div>
  );
}
