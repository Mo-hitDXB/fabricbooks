import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { DOC_LABELS, DOC_PREFIX, EMIRATES, formatDateDMY, todayDubai, type Company, type CompanySettings, type DocType, type Emirate, type RoleName, ROLE_LABELS, type StaffAccess } from '@fabricbooks/core';
import {
  displayNumber, exportBackup, live, put, recycleBin, restoreBackup, saveCompany, saveExpenseCategory, saveLocation, saveRecurringExpense, tx, updateSettings, uuid,
  type BackupFile, type CompanyUser, type LocalAudit, type Location, type Named, type RecurringExpense,
} from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { money, useCompany, useExpenseCats, useLocations, useParties, useQ } from '../app/hooks';
import { Badge, Button, Card, Check, DataTable, Field, Input, Modal, PageHeader, Select, Textarea, useAction } from '../components/ui';
import { MIME, desktop, pickFile, saveFile } from '../lib/platform';
import { supabase } from '../lib/supabase';
import { hashPin } from './LockScreen';
import { listLocalUsers, removeLocalUser, saveLocalUser } from '../lib/localUsers';

const SECTIONS = [
  ['company', 'Company'], ['transactions', 'Transactions & numbering'], ['print', 'Printing'], ['taxes', 'VAT & tax'], ['items', 'Items, units & parties'],
  ['locations', 'Locations & expense categories'], ['messages', 'Messages'], ['reminders', 'Reminders & recurring'], ['excel', 'Excel'], ['users', 'Users & roles'],
  ['security', 'Security & account'], ['backup', 'Backup & restore'], ['recycle', 'Recycle bin'], ['audit', 'Audit log'],
] as const;
type Sec = (typeof SECTIONS)[number][0];

async function toDataUrl(file: File, max = 400): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

export function Settings() {
  const { section = 'company' } = useParams<{ section: Sec }>();
  const nav = useNavigate();
  const app = useApp();
  const visible = SECTIONS.filter(([id]) => (['users', 'backup', 'recycle', 'audit', 'company', 'transactions', 'taxes'].includes(id) ? app.can('settings', 'edit') : true));
  return (
    <div>
      <PageHeader title="Settings" />
      <div className="flex flex-col gap-4 lg:flex-row">
        <nav className="flex gap-1 overflow-x-auto lg:w-56 lg:flex-col">
          {visible.map(([id, label]) => (
            <button key={id} type="button" onClick={() => nav(`/settings/${id}`)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm ${section === id ? 'bg-brand-50 font-semibold text-brand' : 'hover:bg-slate-100'}`}>{label}</button>
          ))}
        </nav>
        <div className="min-w-0 flex-1">{PANELS[section as Sec]?.() ?? null}</div>
      </div>
    </div>
  );
}

/** Edit a settings group and save it. */
function useSettingsGroup<K extends keyof CompanySettings>(key: K) {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const [v, setV] = useState<CompanySettings[K]>(structuredClone(ctx.settings[key]));
  const save = () => run(async () => { await updateSettings(ctx, { [key]: v } as Partial<CompanySettings>); await app.reloadSettings(); app.changed('settings'); }, 'Settings saved');
  const SaveBar = () => <div className="mt-4 flex justify-end"><Button onClick={save} disabled={busy || !app.can('settings', 'edit')}>Save</Button></div>;
  return { v, setV, SaveBar, ctx };
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid gap-3 sm:grid-cols-2">{children}</div>;

const PANELS: Record<Sec, () => ReactNode> = {
  company: () => <CompanyPanel />,
  transactions: () => <TransactionsPanel />,
  print: () => <PrintPanel />,
  taxes: () => <TaxPanel />,
  items: () => <ItemsPanel />,
  locations: () => <LocationsPanel />,
  messages: () => <MessagesPanel />,
  reminders: () => <RemindersPanel />,
  excel: () => <ExcelPanel />,
  users: () => <UsersPanel />,
  security: () => <SecurityPanel />,
  backup: () => <BackupPanel />,
  recycle: () => <RecyclePanel />,
  audit: () => <AuditPanel />,
};

function CompanyPanel() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const company = useCompany().data;
  const [c, setC] = useState<Company | null>(null);
  const cur = c ?? company;
  if (!cur) return null;
  const set = (x: Partial<Company>) => setC({ ...cur, ...x });
  return (
    <Card title="Company details">
      <Grid>
        <Field label="Trade name"><Input value={cur.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Legal name (on invoices)"><Input value={cur.legal_name ?? ''} onChange={(e) => set({ legal_name: e.target.value })} /></Field>
        <Field label="TRN" hint="15 digits"><Input inputMode="numeric" maxLength={15} value={cur.trn ?? ''} onChange={(e) => set({ trn: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Emirate"><Select value={cur.emirate} onChange={(e) => set({ emirate: e.target.value as Emirate })} options={Object.entries(EMIRATES).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Phone"><Input value={cur.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Email"><Input value={cur.email ?? ''} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Address"><Textarea value={cur.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
        <Field label="Bank details (printed on invoices)"><Textarea value={cur.bank_details ?? ''} onChange={(e) => set({ bank_details: e.target.value })} /></Field>
        <Field label="Default invoice terms"><Textarea value={cur.invoice_terms ?? ''} onChange={(e) => set({ invoice_terms: e.target.value })} /></Field>
        <Field label="Financial year starts in"><Select value={String(cur.fy_start_month)} onChange={(e) => set({ fy_start_month: +e.target.value })} options={['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => ({ value: String(i + 1), label: m }))} /></Field>
        <div className="flex items-center gap-3">
          {cur.logo_url && <img src={cur.logo_url} alt="Logo" className="h-14 rounded border" />}
          <Button variant="outline" size="sm" onClick={async () => { const f = await pickFile('image/*'); if (f) set({ logo_url: await toDataUrl(f) }); }}><Upload size={14} />Logo</Button>
          {cur.logo_url && <Button variant="ghost" size="sm" onClick={() => set({ logo_url: undefined })}>Remove</Button>}
        </div>
        <div className="flex items-center gap-3">
          {cur.signature_url && <img src={cur.signature_url} alt="Signature" className="h-14 rounded border" />}
          <Button variant="outline" size="sm" onClick={async () => { const f = await pickFile('image/*'); if (f) set({ signature_url: await toDataUrl(f, 300) }); }}><Upload size={14} />Signature / stamp</Button>
        </div>
      </Grid>
      <div className="mt-4 flex justify-end"><Button disabled={busy || !c || !app.can('settings', 'edit')} onClick={() => run(async () => {
        if (cur.trn && !/^\d{15}$/.test(cur.trn)) throw new Error('TRN must be 15 digits');
        await saveCompany(ctx, cur); await app.reloadCompanies(); app.changed('companies'); setC(null);
      }, 'Saved')}>Save</Button></div>
    </Card>
  );
}

const NUMBERED: DocType[] = ['sale_invoice', 'estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_return', 'purchase_order', 'grn', 'purchase_bill', 'purchase_return', 'expense'];
function TransactionsPanel() {
  const { v, setV, SaveBar } = useSettingsGroup('transaction');
  return (
    <Card title="Transactions">
      <Grid>
        <Field label="Discount on"><Select value={v.discountLevel} onChange={(e) => setV({ ...v, discountLevel: e.target.value as typeof v.discountLevel })} options={[{ value: 'both', label: 'Lines and whole bill' }, { value: 'line', label: 'Lines only' }, { value: 'bill', label: 'Whole bill only' }]} /></Field>
        <Field label="Default payment mode"><Select value={v.defaultPaymentMode} onChange={(e) => setV({ ...v, defaultPaymentMode: e.target.value as typeof v.defaultPaymentMode })} options={['cash', 'bank', 'card', 'cheque'].map((m) => ({ value: m, label: m }))} /></Field>
        <Field label="Default credit days"><Input inputMode="numeric" value={v.defaultCreditDays} onChange={(e) => setV({ ...v, defaultCreditDays: Number(e.target.value) || 0 })} /></Field>
        <Field label="Round off to"><Select value={v.roundOff.to} onChange={(e) => setV({ ...v, roundOff: { ...v.roundOff, to: e.target.value } })} options={['1', '0.5', '0.25', '0.05'].map((x) => ({ value: x, label: `AED ${x}` }))} /></Field>
        <Field label="Round off direction"><Select value={v.roundOff.mode} onChange={(e) => setV({ ...v, roundOff: { ...v.roundOff, mode: e.target.value as 'nearest' } })} options={[{ value: 'nearest', label: 'Nearest' }, { value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }]} /></Field>
        <div className="flex flex-col gap-2 pt-6">
          <Check label="Round off new bills" checked={v.roundOff.enabled} onChange={(x) => setV({ ...v, roundOff: { ...v.roundOff, enabled: x } })} />
          <Check label="Rates include VAT by default" checked={v.taxInclusiveDefault} onChange={(x) => setV({ ...v, taxInclusiveDefault: x })} />
          <Check label="Allow selling more than stock" checked={v.allowNegativeStock} onChange={(x) => setV({ ...v, allowNegativeStock: x })} />
          <Check label="Online-only numbering (no offline numbers)" checked={v.onlineOnlyNumbering} onChange={(x) => setV({ ...v, onlineOnlyNumbering: x })} />
        </div>
      </Grid>
      <h3 className="mb-2 mt-6 font-semibold">Number prefixes</h3>
      <p className="mb-2 text-sm text-slate-500">Numbers look like INV-2026-0001. Offline bills get a temporary number (TMP-…) and the final number when they sync.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {NUMBERED.map((t) => <Field key={t} label={DOC_LABELS[t]}><Input value={v.prefixes[t] ?? DOC_PREFIX[t]} onChange={(e) => setV({ ...v, prefixes: { ...v.prefixes, [t]: e.target.value.toUpperCase() } })} /></Field>)}
        <Field label="Payment in"><Input value={v.prefixes.payment_in ?? 'RCPT'} onChange={(e) => setV({ ...v, prefixes: { ...v.prefixes, payment_in: e.target.value.toUpperCase() } })} /></Field>
        <Field label="Payment out"><Input value={v.prefixes.payment_out ?? 'PAY'} onChange={(e) => setV({ ...v, prefixes: { ...v.prefixes, payment_out: e.target.value.toUpperCase() } })} /></Field>
      </div>
      <SaveBar />
    </Card>
  );
}

function PrintPanel() {
  const { v, setV, SaveBar } = useSettingsGroup('print');
  return (
    <Card title="Printing">
      <Grid>
        <Field label="Template"><Select value={v.template} onChange={(e) => setV({ ...v, template: e.target.value as typeof v.template })} options={[{ value: 'classic', label: 'Classic' }, { value: 'modern', label: 'Modern' }, { value: 'compact', label: 'Compact (challans without prices)' }]} /></Field>
        <Field label="Default paper"><Select value={v.paper} onChange={(e) => setV({ ...v, paper: e.target.value as typeof v.paper })} options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }, { value: '80mm', label: '80 mm thermal' }]} /></Field>
        <Field label="Accent colour"><Input type="color" value={v.accentColor} onChange={(e) => setV({ ...v, accentColor: e.target.value })} className="h-10 p-1" /></Field>
        <Field label="Footer note"><Input value={v.footerNote} onChange={(e) => setV({ ...v, footerNote: e.target.value })} /></Field>
        <div className="flex flex-col gap-2">
          <Check label="Logo" checked={v.showLogo} onChange={(x) => setV({ ...v, showLogo: x })} />
          <Check label="Signature / stamp" checked={v.showSignature} onChange={(x) => setV({ ...v, showSignature: x })} />
          <Check label="Bank details" checked={v.showBankDetails} onChange={(x) => setV({ ...v, showBankDetails: x })} />
          <Check label="Terms" checked={v.showTerms} onChange={(x) => setV({ ...v, showTerms: x })} />
        </div>
        <div className="flex flex-col gap-2">
          <Check label="Design no. and colour under item name" checked={v.showDesignColour} onChange={(x) => setV({ ...v, showDesignColour: x })} />
          <Check label="HS code column" checked={v.showHsn} onChange={(x) => setV({ ...v, showHsn: x })} />
        </div>
      </Grid>
      <SaveBar />
    </Card>
  );
}

function TaxPanel() {
  const { v, setV, SaveBar } = useSettingsGroup('taxes');
  return (
    <Card title="VAT & corporate tax">
      <Grid>
        <div className="flex flex-col gap-2 pt-2">
          <Check label="VAT registered (prints TAX INVOICE and TRN)" checked={v.vatRegistered} onChange={(x) => setV({ ...v, vatRegistered: x })} />
          <Check label="Claim Small Business Relief (corporate tax)" checked={v.ctSmallBusinessRelief} onChange={(x) => setV({ ...v, ctSmallBusinessRelief: x })} />
        </div>
        <Field label="Standard VAT rate %"><Input inputMode="decimal" value={v.standardVatRate} onChange={(e) => setV({ ...v, standardVatRate: e.target.value })} /></Field>
        <Field label="Small Business Relief revenue limit (AED)"><Input inputMode="decimal" value={v.ctSbrThreshold} onChange={(e) => setV({ ...v, ctSbrThreshold: e.target.value })} /></Field>
      </Grid>
      <h3 className="mb-2 mt-5 font-semibold">Corporate tax bands</h3>
      {v.ctBands.map((b, i) => (
        <div key={i} className="mb-2 flex gap-2">
          <Input placeholder="Up to (empty = no limit)" value={b.upTo ?? ''} onChange={(e) => setV({ ...v, ctBands: v.ctBands.map((x, n) => (n === i ? { ...x, upTo: e.target.value || null } : x)) })} />
          <Input placeholder="Rate %" value={b.ratePct} onChange={(e) => setV({ ...v, ctBands: v.ctBands.map((x, n) => (n === i ? { ...x, ratePct: e.target.value } : x)) })} />
        </div>
      ))}
      <p className="text-xs text-slate-500">UAE default: 0 % up to AED 375,000, 9 % above. Always confirm with your tax agent.</p>
      <SaveBar />
    </Card>
  );
}

function FieldList({ list, onChange, label }: { list: { key: string; label: string }[]; onChange: (l: { key: string; label: string }[]) => void; label: string }) {
  const [n, setN] = useState('');
  return (
    <div>
      <div className="mb-1 text-sm font-medium">{label}</div>
      <div className="mb-2 flex flex-wrap gap-2">{list.map((f) => <Badge key={f.key}>{f.label} <button type="button" className="ml-1" onClick={() => onChange(list.filter((x) => x.key !== f.key))} aria-label="Remove">×</button></Badge>)}</div>
      <div className="flex gap-2"><Input value={n} onChange={(e) => setN(e.target.value)} placeholder="New field name" /><Button size="sm" variant="secondary" onClick={() => { if (n.trim()) { onChange([...list, { key: n.trim().toLowerCase().replace(/\W+/g, '_'), label: n.trim() }]); setN(''); } }}><Plus size={14} /></Button></div>
    </div>
  );
}

function ItemsPanel() {
  const ctx = useCtx();
  const app = useApp();
  const { run } = useAction();
  const item = useSettingsGroup('item');
  const party = useSettingsGroup('party');
  const cur = useSettingsGroup('currency');
  const [unit, setUnit] = useState('');
  const [cur3, setCur3] = useState('');
  const cats = useQ(['itemcats'], (c) => live<Named>(c.db, 'item_categories', c.companyId)).data ?? [];
  const groups = useQ(['pgroups'], (c) => live<Named>(c.db, 'party_groups', c.companyId)).data ?? [];
  const addNamed = (table: 'item_categories' | 'party_groups') => { const name = prompt('Name?'); if (name) run(async () => { await tx(ctx, () => put(ctx, table, { id: uuid(), company_id: ctx.companyId, created_at: '', updated_at: '', version: 0, name })); app.changed(table); }); };
  return (
    <div className="flex flex-col gap-4">
      <Card title="Items">
        <Grid>
          <Field label="Stock valuation"><Select value={item.v.stockMethod} onChange={(e) => item.setV({ ...item.v, stockMethod: e.target.value as 'WAC' | 'FIFO' })} options={[{ value: 'WAC', label: 'Weighted average (recommended)' }, { value: 'FIFO', label: 'FIFO' }]} /></Field>
          <Field label="Default unit"><Select value={item.v.defaultUnit} onChange={(e) => item.setV({ ...item.v, defaultUnit: e.target.value })} options={item.v.units.map((u) => ({ value: u, label: u }))} /></Field>
          <div>
            <div className="mb-1 text-sm font-medium">Units</div>
            <div className="mb-2 flex flex-wrap gap-1">{item.v.units.map((u) => <Badge key={u}>{u} <button type="button" className="ml-1" onClick={() => item.setV({ ...item.v, units: item.v.units.filter((x) => x !== u) })} aria-label="Remove">×</button></Badge>)}</div>
            <div className="flex gap-2"><Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="e.g. bundle" /><Button size="sm" variant="secondary" onClick={() => { if (unit) { item.setV({ ...item.v, units: [...new Set([...item.v.units, unit.trim()])] }); setUnit(''); } }}><Plus size={14} /></Button></div>
          </div>
          <FieldList label="Extra item fields" list={item.v.additionalFields} onChange={(l) => item.setV({ ...item.v, additionalFields: l })} />
          <Field label="QR link address (optional)" hint="If the app is online at a web address, item QR codes open the item's stock page from any phone camera. Leave empty to scan only inside the app."><Input type="url" placeholder="https://books.yourshop.ae" value={item.v.qrLinkBase ?? ''} onChange={(e) => item.setV({ ...item.v, qrLinkBase: e.target.value })} /></Field>
        </Grid>
        <item.SaveBar />
      </Card>
      <Card title="Categories & party groups">
        <Grid>
          <div><div className="mb-1 text-sm font-medium">Item categories</div><div className="flex flex-wrap gap-1">{cats.map((c) => <Badge key={c.id}>{c.name}</Badge>)}</div><Button size="sm" variant="secondary" className="mt-2" onClick={() => addNamed('item_categories')}><Plus size={14} />Category</Button></div>
          <div><div className="mb-1 text-sm font-medium">Party groups</div><div className="flex flex-wrap gap-1">{groups.map((c) => <Badge key={c.id}>{c.name}</Badge>)}</div><Button size="sm" variant="secondary" className="mt-2" onClick={() => addNamed('party_groups')}><Plus size={14} />Group</Button></div>
        </Grid>
      </Card>
      <Card title="Parties">
        <FieldList label="Extra party fields" list={party.v.additionalFields} onChange={(l) => party.setV({ ...party.v, additionalFields: l })} />
        <party.SaveBar />
      </Card>
      <Card title="Currencies">
        <div className="mb-2 flex flex-wrap gap-1">{cur.v.enabled.map((c) => <Badge key={c}>{c}{c !== 'AED' && <button type="button" className="ml-1" onClick={() => cur.setV({ ...cur.v, enabled: cur.v.enabled.filter((x) => x !== c) })} aria-label="Remove">×</button>}</Badge>)}</div>
        <div className="flex max-w-xs gap-2"><Input value={cur3} maxLength={3} onChange={(e) => setCur3(e.target.value.toUpperCase())} placeholder="e.g. EUR" /><Button size="sm" variant="secondary" onClick={() => { if (cur3.length === 3) { cur.setV({ ...cur.v, enabled: [...new Set([...cur.v.enabled, cur3])] }); setCur3(''); } }}><Plus size={14} /></Button></div>
        <p className="mt-2 text-xs text-slate-500">Foreign-currency purchases ask for the exchange rate on the bill; everything is posted in AED.</p>
        <cur.SaveBar />
      </Card>
    </div>
  );
}

function LocationsPanel() {
  const ctx = useCtx();
  const app = useApp();
  const { run } = useAction();
  const locs = useLocations().data ?? [];
  const cats = useExpenseCats().data ?? [];
  return (
    <div className="flex flex-col gap-4">
      <Card title="Locations" actions={<Button size="sm" onClick={() => { const name = prompt('Location name?'); if (name) run(async () => { await saveLocation(ctx, { name, kind: 'other' }); app.changed('locations'); }); }}><Plus size={14} />Add</Button>}>
        <DataTable rows={locs} rowKey={(l: Location) => l.id} cols={[{ key: 'n', header: 'Name', render: (l) => l.name }, { key: 'k', header: 'Type', render: (l) => l.kind }]} />
      </Card>
      <Card title="Expense categories" actions={<Button size="sm" onClick={() => { const name = prompt('Category name?'); if (name) run(async () => { await saveExpenseCategory(ctx, { name }); app.changed('expense_categories'); }); }}><Plus size={14} />Add</Button>}>
        <DataTable rows={cats} rowKey={(c) => c.id} cols={[{ key: 'n', header: 'Name', render: (c) => c.name }, { key: 'a', header: 'Account', render: (c) => c.account_code }, { key: 'd', header: 'Tax-deductible', align: 'right', render: (c) => `${c.deductible_pct}%` }]} />
      </Card>
    </div>
  );
}

function MessagesPanel() {
  const { v, setV, SaveBar } = useSettingsGroup('messages');
  return (
    <Card title="WhatsApp / SMS templates">
      <p className="mb-3 text-sm text-slate-500">Placeholders: {'{party} {number} {date} {amount} {balance} {company}'}</p>
      <div className="flex flex-col gap-3">
        <Field label="Invoice"><Textarea value={v.invoiceWhatsApp} onChange={(e) => setV({ ...v, invoiceWhatsApp: e.target.value })} /></Field>
        <Field label="Payment reminder"><Textarea value={v.reminderWhatsApp} onChange={(e) => setV({ ...v, reminderWhatsApp: e.target.value })} /></Field>
        <Field label="Payment receipt"><Textarea value={v.paymentReceiptWhatsApp} onChange={(e) => setV({ ...v, paymentReceiptWhatsApp: e.target.value })} /></Field>
      </div>
      <SaveBar />
    </Card>
  );
}

function RemindersPanel() {
  const { v, setV, SaveBar, ctx } = useSettingsGroup('reminders');
  const app = useApp();
  const { run, busy } = useAction();
  const cats = useExpenseCats().data ?? [];
  const parties = useParties().data ?? [];
  const list = useQ(['recurring'], (c) => live<RecurringExpense>(c.db, 'recurring_expenses', c.companyId)).data ?? [];
  const [r, setR] = useState<{ name: string; amount: string; vat: string; category: string; party: string; frequency: RecurringExpense['frequency']; next_date: string } | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <Card title="Reminders">
        <Grid>
          <Field label="Remind about unpaid bills … days after due"><Input inputMode="numeric" value={v.overdueDays} onChange={(e) => setV({ ...v, overdueDays: Number(e.target.value) || 0 })} /></Field>
          <Field label="Remind … days before a cheque date"><Input inputMode="numeric" value={v.pdcDaysBefore} onChange={(e) => setV({ ...v, pdcDaysBefore: Number(e.target.value) || 0 })} /></Field>
          <Check label="Low stock" checked={v.lowStock} onChange={(x) => setV({ ...v, lowStock: x })} />
          <Check label="Recurring expenses due" checked={v.recurringExpenses} onChange={(x) => setV({ ...v, recurringExpenses: x })} />
        </Grid>
        <SaveBar />
      </Card>
      <Card title="Recurring expenses (rent, salaries…)" actions={app.can('expenses', 'create') && <Button size="sm" onClick={() => setR({ name: '', amount: '', vat: '0', category: cats[0]?.id ?? '', party: '', frequency: 'monthly', next_date: todayDubai() })}><Plus size={14} />Add</Button>}>
        <DataTable rows={list} rowKey={(x) => x.id} cols={[
          { key: 'n', header: 'Name', render: (x) => x.name }, { key: 'f', header: 'Every', render: (x) => x.frequency }, { key: 'd', header: 'Next', render: (x) => formatDateDMY(x.next_date) },
          { key: 'a', header: 'Amount', align: 'right', render: (x) => money(x.template.lines?.[0]?.rate) },
          { key: 's', header: '', render: (x) => <Button size="sm" variant="ghost" onClick={() => run(async () => { await saveRecurringExpense(ctx, { ...x, active: !x.active }); app.changed('recurring_expenses'); })}>{x.active ? 'Pause' : 'Resume'}</Button> },
        ]} empty="None. Add rent or salaries to have them created automatically each month." />
      </Card>
      <Modal open={!!r} onClose={() => setR(null)} title="Recurring expense" footer={<Button disabled={busy} onClick={() => run(async () => {
        await saveRecurringExpense(ctx, { name: r!.name, frequency: r!.frequency, next_date: r!.next_date, active: true, template: { doc_type: 'expense', expense_category_id: r!.category, party_id: r!.party || null, notes: r!.name, lines: [{ id: uuid(), description: r!.name, qty: '1', unit: '', rate: r!.amount, discount_type: 'amt', discount_value: '0', vat_rate: r!.vat, vat_category: r!.vat === '0' ? 'exempt' : 'standard' }] } });
        app.changed('recurring_expenses'); setR(null);
      }, 'Saved')}>Save</Button>}>
        {r && <Grid>
          <Field label="Name"><Input value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Shop rent" /></Field>
          <Field label="Amount (excl. VAT)"><Input inputMode="decimal" value={r.amount} onChange={(e) => setR({ ...r, amount: e.target.value })} /></Field>
          <Field label="VAT %"><Select value={r.vat} onChange={(e) => setR({ ...r, vat: e.target.value })} options={[{ value: '0', label: 'No VAT' }, { value: ctx.settings.taxes.standardVatRate, label: `${ctx.settings.taxes.standardVatRate}%` }]} /></Field>
          <Field label="Category"><Select value={r.category} onChange={(e) => setR({ ...r, category: e.target.value })} options={cats.map((c) => ({ value: c.id, label: c.name }))} /></Field>
          <Field label="Supplier (optional)"><Select value={r.party} onChange={(e) => setR({ ...r, party: e.target.value })} options={parties.filter((p) => p.kind !== 'customer').map((p) => ({ value: p.id, label: p.name }))} placeholder="—" /></Field>
          <Field label="Every"><Select value={r.frequency} onChange={(e) => setR({ ...r, frequency: e.target.value as RecurringExpense['frequency'] })} options={[{ value: 'monthly', label: 'Month' }, { value: 'weekly', label: 'Week' }, { value: 'yearly', label: 'Year' }]} /></Field>
          <Field label="First date"><Input type="date" value={r.next_date} onChange={(e) => setR({ ...r, next_date: e.target.value })} /></Field>
        </Grid>}
      </Modal>
    </div>
  );
}

function ExcelPanel() {
  const { v, setV, SaveBar } = useSettingsGroup('excel');
  const d = desktop();
  return (
    <Card title="Automatic Excel books">
      <div className="flex flex-col gap-3">
        <Check label="Update the Excel books automatically after every change" checked={v.autoExport} onChange={(x) => setV({ ...v, autoExport: x })} />
        <Check label="Also keep a copy in the cloud (download on any device)" checked={v.uploadToCloud} onChange={(x) => setV({ ...v, uploadToCloud: x })} />
        {d && <Field label="Folder on this PC"><div className="flex gap-2"><Input readOnly value={v.folder || '(Documents\\FabricBooks\\Excel)'} /><Button variant="outline" onClick={async () => { const f = await d.chooseFolder(); if (f) setV({ ...v, folder: f }); }}>Choose…</Button></div></Field>}
        <Field label="Header colour"><Input type="color" className="h-10 w-24 p-1" value={`#${v.themeColor}`} onChange={(e) => setV({ ...v, themeColor: e.target.value.slice(1).toUpperCase() })} /></Field>
      </div>
      <SaveBar />
    </Card>
  );
}

const STAFF_SWITCHES: { key: keyof StaffAccess; label: string; help: string }[] = [
  { key: 'profit', label: 'Profit and costs', help: 'Purchase prices, average cost, profit and margin reports' },
  { key: 'salesReports', label: 'Sales totals and reports', help: "Today's / this month's sales on the dashboard and the Reports menu" },
  { key: 'bank', label: 'Bank accounts and balances', help: 'Cash & Bank, cheques, loans, cash and bank balances' },
  { key: 'purchases', label: 'Purchases', help: 'Purchase orders, goods received, supplier bills, payment out' },
  { key: 'expenses', label: 'Expenses', help: 'Record shop expenses' },
  { key: 'cancel', label: 'Cancel or edit saved bills', help: 'Otherwise only an Admin can cancel or change a saved bill' },
];
const MAIN_ROLES: RoleName[] = ['owner', 'staff'];
const roleOptions = (current: RoleName) => [...new Set([...MAIN_ROLES, current])].map((r) => ({ value: r, label: ROLE_LABELS[r] }));

function StaffAccessCard() {
  const { v, setV, SaveBar } = useSettingsGroup('staffAccess');
  return (
    <Card title="What Staff can see and do">
      <p className="mb-3 text-sm text-slate-600">Staff can always make sales bills, receive payments, check and move stock, and add customers and items. Switch on anything else they need.</p>
      <div className="flex flex-col gap-3">
        {STAFF_SWITCHES.map((s) => (
          <div key={s.key}><Check label={s.label} checked={v[s.key]} onChange={(x) => setV({ ...v, [s.key]: x })} /><p className="ml-6 text-xs text-slate-500">{s.help}</p></div>
        ))}
      </div>
      <SaveBar />
    </Card>
  );
}

function DeviceProfiles() {
  const app = useApp();
  const { run, busy } = useAction();
  const [list, setList] = useState(listLocalUsers);
  const [f, setF] = useState<{ id?: string; name: string; role: 'owner' | 'staff'; pin: string } | null>(null);
  const refresh = () => setList(listLocalUsers());
  const admins = list.filter((u) => u.role === 'owner').length;
  return (
    <Card title="People using this device" actions={<Button size="sm" onClick={() => setF({ name: '', role: admins ? 'staff' : 'owner', pin: '' })}><Plus size={14} />{admins ? 'Add staff' : 'Add Admin'}</Button>}>
      <p className="mb-3 text-sm text-slate-600">
        {list.length ? 'Each person signs in with their own PIN when the app opens. ' : 'Nobody needs to sign in yet. Add yourself as Admin first, then add staff – from then on everyone signs in with a PIN. '}
        With cloud sync each person can instead use their own email login on their own phone.
      </p>
      <DataTable rows={list} rowKey={(u) => u.id} cols={[
        { key: 'n', header: 'Name', render: (u) => <span>{u.name}{u.id === app.localUser?.id && <span className="ml-2 text-xs text-slate-500">(you)</span>}</span> },
        { key: 'r', header: 'Role', render: (u) => <Badge color={u.role === 'owner' ? 'teal' : 'slate'}>{ROLE_LABELS[u.role]}</Badge> },
        { key: 'x', header: '', render: (u) => <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setF({ id: u.id, name: u.name, role: u.role, pin: '' })}>Edit</Button>
          {u.id !== app.localUser?.id && <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => run(async () => { if (!confirm(`Remove ${u.name}?`)) return; removeLocalUser(u.id); refresh(); }, 'Removed')}><Trash2 size={14} /></Button>}
        </div> },
      ]} empty="No profiles yet." />
      <Modal open={!!f} onClose={() => setF(null)} title={f?.id ? `Edit ${f.name}` : f?.role === 'owner' ? 'Add Admin' : 'Add staff'} footer={<Button disabled={busy} onClick={() => run(async () => {
        const u = await saveLocalUser(f!);
        if (!app.localUser) app.localLogin(u); // the first Admin is signed in straight away
        refresh(); setF(null);
      }, 'Saved')}>Save</Button>}>
        {f && <Grid>
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Rahul" /></Field>
          <Field label="Role" hint={f.role === 'owner' ? 'Sees and changes everything' : 'Limited – see the switches below'}><Select value={f.role} disabled={!admins && !f.id} onChange={(e) => setF({ ...f, role: e.target.value as 'owner' | 'staff' })} options={[{ value: 'owner', label: 'Admin' }, { value: 'staff', label: 'Staff' }]} /></Field>
          <Field label={f.id ? 'New PIN (leave empty to keep)' : 'PIN (4–8 digits)'}><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} /></Field>
        </Grid>}
      </Modal>
    </Card>
  );
}

function UsersPanel() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const users = useQ(['users'], (c) => live<CompanyUser>(c.db, 'company_users', c.companyId)).data ?? [];
  const [inv, setInv] = useState({ email: '', role: 'staff' as RoleName, display_name: '' });
  const ROLE_HELP: Partial<Record<RoleName, string>> = { owner: 'Sees and changes everything, manages users', staff: 'Limited – choose below what Staff can see and do' };
  if (!app.can('users', 'edit')) return <Card title="Users"><p className="text-sm text-slate-500">Only an Admin can manage users.</p></Card>;
  return (
    <div className="flex flex-col gap-4">
      {app.mode === 'local' ? <DeviceProfiles /> : <>
        <Card title="People in this company">
          <DataTable rows={users} rowKey={(u) => u.id} cols={[
            { key: 'e', header: 'Email', render: (u) => u.email }, { key: 'n', header: 'Name', render: (u) => u.display_name },
            { key: 'r', header: 'Role', render: (u) => (u.user_id !== app.userId ? <Select className="h-8 w-36" value={u.role} onChange={(e) => run(async () => { await tx(ctx, () => put(ctx, 'company_users', { ...u, role: e.target.value as RoleName })); app.changed('company_users'); }, 'Role changed')} options={roleOptions(u.role)} /> : <Badge>{ROLE_LABELS[u.role]}</Badge>) },
            { key: 'a', header: '', render: (u) => (u.active ? <Badge color="green">active</Badge> : <Badge color="red">removed</Badge>) },
            { key: 'x', header: '', render: (u) => u.user_id !== app.userId && u.active && <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => run(async () => { if (!confirm(`Remove ${u.email}?`)) return; await tx(ctx, () => put(ctx, 'company_users', { ...u, active: false, deleted_at: new Date().toISOString() })); app.changed('company_users'); }, 'Removed')}><Trash2 size={14} /></Button> },
          ]} />
        </Card>
        <Card title="Add Admin or Staff">
          <Grid>
            <Field label="Email"><Input type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
            <Field label="Name"><Input value={inv.display_name} onChange={(e) => setInv({ ...inv, display_name: e.target.value })} /></Field>
            <Field label="Role" hint={ROLE_HELP[inv.role]}><Select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value as RoleName })} options={roleOptions('staff')} /></Field>
          </Grid>
          <Button className="mt-3" disabled={busy || !inv.email} onClick={() => run(async () => {
            const { error, data } = await supabase!.functions.invoke('invite-user', { body: { company_id: ctx.companyId, ...inv } });
            if (error || data?.error) throw new Error(data?.error ?? error?.message);
            await app.sync?.sync(); app.changed('company_users'); setInv({ ...inv, email: '', display_name: '' });
          }, 'Invitation sent – Staff use "Staff login", Admins use "Admin login", with an email code')}>Send invite</Button>
        </Card>
      </>}
      <StaffAccessCard />
    </div>
  );
}

function SecurityPanel() {
  const { v, setV, SaveBar } = useSettingsGroup('security');
  const app = useApp();
  const { run, busy } = useAction();
  const [pin, setPin] = useState('');
  const [pw, setPw] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const hasPin = !!localStorage.getItem('fb.pinHash');
  return (
    <div className="flex flex-col gap-4">
      <Card title="App lock">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-600">A PIN for this device. The screen locks on start and after the idle time.</p>
          <div className="flex max-w-sm gap-2">
            <Input type="password" inputMode="numeric" maxLength={8} placeholder={hasPin ? 'New PIN' : '4–8 digit PIN'} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            <Button variant="secondary" disabled={pin.length < 4} onClick={() => run(async () => { localStorage.setItem('fb.pinHash', await hashPin(pin)); setPin(''); setV({ ...v, appLock: true }); }, 'PIN set – press Save')}>Set PIN</Button>
            {hasPin && <Button variant="ghost" onClick={() => { localStorage.removeItem('fb.pinHash'); setV({ ...v, appLock: false }); }}>Remove</Button>}
          </div>
          <Check label="Lock the app" checked={v.appLock} onChange={(x) => setV({ ...v, appLock: x })} />
          <Field label="Lock after (minutes idle)" className="max-w-xs"><Input inputMode="numeric" value={v.lockAfterMinutes} onChange={(e) => setV({ ...v, lockAfterMinutes: Number(e.target.value) || 5 })} /></Field>
        </div>
        <SaveBar />
      </Card>
      {app.mode === 'cloud' && (
        <Card title="Account">
          <p className="mb-2 text-sm text-slate-600">Signed in as <b>{app.email}</b></p>
          <div className="flex max-w-sm gap-2">
            <Input type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
            <Button variant="secondary" disabled={busy || pw.length < 8} onClick={() => run(async () => { const { error } = await supabase!.auth.updateUser({ password: pw }); if (error) throw error; setPw(''); }, 'Password changed')}>Change</Button>
          </div>
        </Card>
      )}
      {app.mode === 'cloud' && (
        <Card title="Delete my account" className="border-red-200">
          <p className="mb-2 text-sm text-slate-600">Deletes your login and every company where you are the only owner, including all bills, stock, accounts and files on the server. Companies you were invited to are not deleted – you are removed from them. This cannot be undone. Download a backup first.</p>
          <div className="flex max-w-md gap-2">
            <Input placeholder='Type DELETE to confirm' value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
            <Button variant="danger" disabled={busy || confirmText !== 'DELETE'} onClick={() => run(async () => {
              const { error, data } = await supabase!.functions.invoke('delete-account', { body: { confirm: true } });
              if (error || data?.error) throw new Error(data?.error ?? error?.message);
              if (app.db) await app.db.delete();
              await app.signOut();
            }, 'Account deleted')}>Delete account</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

function BackupPanel() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const { v, setV, SaveBar } = useSettingsGroup('backup');
  return (
    <div className="flex flex-col gap-4">
      <Card title="Backup">
        <p className="mb-3 text-sm text-slate-600">A backup file contains every record of this company. Keep it somewhere safe (email it to yourself, Google Drive, USB).</p>
        <Button disabled={busy} onClick={() => run(async () => { const b = await exportBackup(ctx); await saveFile(`FabricBooks backup ${todayDubai()}.json`, new TextEncoder().encode(JSON.stringify(b)), MIME.json); }, 'Backup saved')}><Download size={16} />Download backup</Button>
        {desktop() && <div className="mt-4 flex flex-col gap-2">
          <Check label="Automatic backup to the Excel folder" checked={v.auto} onChange={(x) => setV({ ...v, auto: x })} />
          <Field label="How often" className="max-w-xs"><Select value={v.frequency} onChange={(e) => setV({ ...v, frequency: e.target.value as typeof v.frequency })} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} /></Field>
          <SaveBar />
        </div>}
      </Card>
      <Card title="Restore">
        <p className="mb-3 text-sm text-slate-600">Loads a backup file into this device. With cloud sync on, the restored records are uploaded again.</p>
        <Button variant="outline" disabled={busy} onClick={() => run(async () => {
          const f = await pickFile('.json,application/json');
          if (!f) return;
          const b = JSON.parse(await f.text()) as BackupFile;
          if (!confirm(`Restore backup from ${new Date(b.exported_at).toLocaleString()}? Records with the same id are replaced.`)) return;
          const id = await restoreBackup(ctx, b);
          await app.reloadCompanies();
          await app.openCompany(id);
          app.changed();
        }, 'Backup restored')}><Upload size={16} />Restore from file</Button>
      </Card>
    </div>
  );
}

function RecyclePanel() {
  const nav = useNavigate();
  const rows = useQ(['recycle'], (c) => recycleBin(c)).data ?? [];
  return (
    <Card title="Recycle bin">
      <p className="mb-3 text-sm text-slate-500">Cancelled documents and old versions are never deleted – they stay here and in the audit log.</p>
      <DataTable rows={rows} rowKey={(d) => d.id} onRow={(d) => nav(`/doc/${d.id}`)} cols={[
        { key: 'd', header: 'Date', render: (d) => formatDateDMY(d.date) }, { key: 't', header: 'Type', render: (d) => DOC_LABELS[d.doc_type] }, { key: 'n', header: 'Number', render: (d) => displayNumber(d) },
        { key: 'a', header: 'Total', align: 'right', render: (d) => money(d.grand_total) }, { key: 'r', header: 'Reason', render: (d) => d.cancel_reason }, { key: 's', header: '', render: (d) => <Badge color={d.status === 'cancelled' ? 'red' : 'slate'}>{d.status}</Badge> },
      ]} empty="Empty." />
    </Card>
  );
}

function AuditPanel() {
  const app = useApp();
  const ctx = useCtx();
  const rows = useQ(['audit', app.mode], async (c) => {
    if (app.mode === 'cloud' && supabase && navigator.onLine) {
      const { data } = await supabase.from('audit_log').select('*').eq('company_id', c.companyId).order('at', { ascending: false }).limit(300);
      if (data) return data.map((r) => ({ at: r.at as string, table: r.table_name as string, action: r.action as string, record_id: r.record_id as string, who: (r.user_id as string) ?? '', where: 'server' }));
    }
    const local = (await c.db.audit_local.where('company_id').equals(c.companyId).toArray()) as LocalAudit[];
    return local.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300).map((r) => ({ at: r.at, table: r.table, action: r.action, record_id: r.record_id, who: r.user_id ?? '', where: `device ${r.device_id.slice(0, 6)}` }));
  }, app.can('accounts')).data ?? [];
  void ctx;
  if (!app.can('accounts')) return <Card title="Audit log"><p className="text-sm text-slate-500">Only the owner and accountant can see the audit log.</p></Card>;
  return (
    <Card title="Audit log">
      <p className="mb-3 text-sm text-slate-500">Who changed what and when. Server entries cannot be edited from the app.</p>
      <DataTable rows={rows} rowKey={(r) => `${r.at}${r.record_id}${r.action}`} cols={[
        { key: 'at', header: 'When', render: (r) => new Date(r.at).toLocaleString() }, { key: 't', header: 'What', render: (r) => r.table.replace(/_/g, ' ') },
        { key: 'a', header: 'Action', render: (r) => <Badge color={r.action === 'delete' || r.action === 'cancel' ? 'red' : r.action === 'create' || r.action === 'INSERT' ? 'green' : 'slate'}>{r.action}</Badge> },
        { key: 'w', header: 'User', render: (r) => r.who.slice(0, 8) }, { key: 'x', header: 'Recorded', render: (r) => r.where },
      ]} empty="No changes recorded yet." />
    </Card>
  );
}

export type { Sec };
