import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Ban, FileCode2, FileSpreadsheet, MessageCircle, Pencil, Printer, Share2, Wallet } from 'lucide-react';
import {
  D, DOC_LABELS, UblPintAeAdapter, canCreateDoc, canSeePrices, fillTemplate, formatAED, formatDateDMY, toStructuredInvoice, type CompanySettings, type Document, type Payment,
} from '@fabricbooks/core';
import { CONVERSIONS, billToExcel, cancelDocument, displayNumber, documentChain, live } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { money, qty, useCompany, useItems, useParties, useQ } from '../app/hooks';
import { Badge, Button, Card, Field, Modal, PageHeader, Select, Textarea, useAction } from '../components/ui';
import { statusBadge } from './DocList';
import { docTitle, invoiceDefinition, pdfBytes } from '../lib/pdf';
import { MIME, openUrl, saveFile, shareFile } from '../lib/platform';

export function DocView() {
  const { id } = useParams<{ id: string }>();
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const company = useCompany().data;
  const parties = useParties().data ?? [];
  const items = useItems().data ?? [];
  const doc = useQ(['doc', id], (c) => c.db.documents.get(id!)).data;
  const chain = (useQ(['chain', id], (c) => documentChain(c, id!)).data ?? []).filter((c) => c.id !== id);
  const pays = useQ(['docpays', id], async (c) => (await live<Payment>(c.db, 'payments', c.companyId)).filter((p) => p.allocations.some((a) => a.document_id === id))).data ?? [];
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [paper, setPaper] = useState<CompanySettings['print']['paper']>(ctx.settings.print.paper);
  if (!doc || !company) return <p className="p-4 text-slate-500">Loading…</p>;
  const party = parties.find((p) => p.id === doc.party_id) ?? null;
  const prices = canSeePrices(ctx.role);
  const live_ = doc.status === 'posted' || doc.status === 'open';
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const sources = chain.filter((c) => doc.source_ids?.includes(c.id));
  const fileBase = `${docTitle(doc, ctx.settings.taxes.vatRegistered).replace(/\s+/g, '-')}_${displayNumber(doc).replace(/[\\/]/g, '-')}`;

  const pdf = () => pdfBytes(invoiceDefinition({ doc, company, party, items: itemMap, settings: { ...ctx.settings, print: { ...ctx.settings.print, paper } }, sourceNumbers: sources.map(displayNumber), hidePrices: !prices }));
  const message = () => fillTemplate(ctx.settings.messages.invoiceWhatsApp, { party: party?.name ?? doc.party_name ?? 'Customer', number: displayNumber(doc), date: formatDateDMY(doc.date), amount: formatAED(doc.grand_total), balance: formatAED(doc.balance), company: company.name });

  const actions = (
    <>
      <Select className="w-28" value={paper} onChange={(e) => setPaper(e.target.value as typeof paper)} options={[{ value: 'A4', label: 'A4' }, { value: 'A5', label: 'A5' }, { value: '80mm', label: '80 mm' }]} aria-label="Paper size" />
      <Button variant="outline" disabled={busy} onClick={() => run(async () => { await saveFile(`${fileBase}.pdf`, await pdf(), MIME.pdf); }, 'PDF saved')}><Printer size={16} />PDF / Print</Button>
      <Button variant="outline" disabled={busy} onClick={() => run(async () => shareFile(`${fileBase}.pdf`, await pdf(), MIME.pdf, message()))}><Share2 size={16} />Share</Button>
      {(party?.whatsapp || party?.phone) && <Button variant="outline" onClick={() => openUrl(`https://wa.me/${(party.whatsapp || party.phone)!.replace(/\D/g, '')}?text=${encodeURIComponent(message())}`)}><MessageCircle size={16} />WhatsApp</Button>}
      {prices && <Button variant="outline" disabled={busy} onClick={() => run(async () => { const f = await billToExcel(ctx, doc, DOC_LABELS[doc.doc_type]); await saveFile(f.fileName, f.data, MIME.xlsx); }, 'Excel saved')}><FileSpreadsheet size={16} />Excel</Button>}
    </>
  );

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={`${DOC_LABELS[doc.doc_type]} ${displayNumber(doc)}`} subtitle={`${formatDateDMY(doc.date)} · ${party?.name ?? doc.party_name ?? (doc.doc_type === 'expense' ? '' : 'Cash Customer')}`} actions={actions} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {statusBadge(doc)}
        {doc.temp_number && !doc.number && <Badge color="amber">Offline number – final number assigned on sync</Badge>}
        {doc.cancel_reason && <span className="text-sm text-red-600">Reason: {doc.cancel_reason}</span>}
        <span className="flex-1" />
        {live_ && (CONVERSIONS[doc.doc_type] ?? []).filter((t) => canCreateDoc(ctx.role, t, ctx.settings.staffAccess)).map((t) => (
          <Button key={t} variant="secondary" size="sm" onClick={() => nav(`/docs/${t}/new?from=${doc.id}`)}>→ {DOC_LABELS[t]}</Button>
        ))}
        {doc.status === 'posted' && ['sale_invoice', 'purchase_bill', 'expense'].includes(doc.doc_type) && D(doc.balance).greaterThan(0) && app.can('payments', 'create') && (
          <Button size="sm" onClick={() => nav(`/payments/${doc.doc_type === 'sale_invoice' ? 'in' : 'out'}/new?doc=${doc.id}`)}><Wallet size={14} />Record payment</Button>
        )}
        {['open', 'posted', 'draft'].includes(doc.status) && app.can(doc.doc_type.startsWith('sale') || ['estimate', 'proforma', 'delivery_challan'].includes(doc.doc_type) ? 'sales' : doc.doc_type === 'expense' ? 'expenses' : 'purchases', doc.status === 'posted' && ctx.role === 'staff' ? 'cancel' : 'edit') && (
          <Button size="sm" variant="outline" onClick={() => nav(`/doc/${doc.id}/edit`)}><Pencil size={14} />Edit</Button>
        )}
        {doc.doc_type === 'sale_invoice' && doc.status === 'posted' && prices && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(async () => {
            const a = new UblPintAeAdapter();
            const inv = toStructuredInvoice(doc, company, party);
            const v = a.validate(inv);
            if (!v.ok) throw new Error(`E-invoice not ready: ${v.errors.join('; ')}`);
            await saveFile(`${displayNumber(doc)}.xml`, new TextEncoder().encode(a.serialize(inv)), 'application/xml');
          }, 'E-invoice XML saved')}><FileCode2 size={14} />E-invoice XML</Button>
        )}
        {['open', 'posted', 'draft'].includes(doc.status) && app.can(doc.doc_type.startsWith('purchase') || doc.doc_type === 'grn' ? 'purchases' : doc.doc_type === 'expense' ? 'expenses' : 'sales', 'cancel') && (
          <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}><Ban size={14} />Cancel</Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Lines">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Item</th><th className="text-right">Qty</th>{prices && <><th className="text-right">Rate</th><th className="text-right">Amount</th><th className="text-right">VAT</th></>}</tr></thead>
              <tbody>
                {doc.lines.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="py-1.5">{l.description}</td>
                    <td className="num text-right">{qty(l.qty)} {l.unit}</td>
                    {prices && <><td className="num text-right">{money(l.rate)}</td><td className="num text-right">{money(l.taxable)}</td><td className="num text-right">{money(l.vat)}</td></>}
                  </tr>
                ))}
                {prices && doc.charges.map((c) => <tr key={c.id} className="border-t text-slate-600"><td className="py-1.5">{c.name}</td><td /><td /><td className="num text-right">{money(c.amount)}</td><td /></tr>)}
              </tbody>
            </table>
          </div>
          {doc.notes && <p className="mt-3 text-sm text-slate-600">Notes: {doc.notes}</p>}
        </Card>
        <div className="flex flex-col gap-4">
          {prices && (
            <Card title="Totals">
              <dl className="num space-y-1 text-sm">
                <div className="flex justify-between"><dt>Excl. VAT</dt><dd>{money(doc.subtotal)}</dd></div>
                <div className="flex justify-between"><dt>VAT</dt><dd>{money(doc.vat_total)}</dd></div>
                {!D(doc.round_off).isZero() && <div className="flex justify-between"><dt>Round off</dt><dd>{money(doc.round_off)}</dd></div>}
                <div className="flex justify-between border-t pt-1 text-base font-bold text-brand"><dt>Total {doc.currency}</dt><dd>{money(doc.grand_total)}</dd></div>
                {['sale_invoice', 'purchase_bill', 'expense'].includes(doc.doc_type) && <>
                  <div className="flex justify-between"><dt>Paid</dt><dd>{money(doc.paid)}</dd></div>
                  <div className="flex justify-between font-semibold"><dt>Balance</dt><dd>{money(doc.balance)}</dd></div>
                </>}
                {doc.currency !== 'AED' && <div className="flex justify-between text-slate-500"><dt>Rate</dt><dd>1 {doc.currency} = {doc.fx_rate} AED</dd></div>}
              </dl>
            </Card>
          )}
          {chain.length > 0 && (
            <Card title="Linked documents">
              <ul className="space-y-1 text-sm">{chain.map((c) => <li key={c.id}><Link className="text-brand" to={`/doc/${c.id}`}>{DOC_LABELS[c.doc_type]} {displayNumber(c)}</Link> <span className="text-slate-500">{formatDateDMY(c.date)}</span></li>)}</ul>
            </Card>
          )}
          {pays.length > 0 && prices && (
            <Card title="Payments">
              <ul className="space-y-1 text-sm">{pays.map((p) => <li key={p.id} className="flex justify-between"><span>{formatDateDMY(p.date)} · {p.splits.map((s) => s.mode).join('+')} {p.status === 'cancelled' && <Badge color="red">Cancelled</Badge>}</span><span className="num">{money(p.allocations.find((a) => a.document_id === doc.id)?.amount)}</span></li>)}</ul>
            </Card>
          )}
        </div>
      </div>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title={`Cancel ${displayNumber(doc)}`} footer={<>
        <Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep</Button>
        <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => run(async () => { await cancelDocument(ctx, doc.id, reason); app.changed('documents'); setCancelOpen(false); }, 'Cancelled')}>Cancel document</Button>
      </>}>
        <p className="mb-3 text-sm text-slate-600">The document stays on record marked CANCELLED. Stock and accounts are reversed automatically.</p>
        <Field label="Reason (required)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}
