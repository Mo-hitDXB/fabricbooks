import { useRef, useState } from 'react';
import { Camera, CheckCircle2, ImageUp, TriangleAlert } from 'lucide-react';
import { matchScannedBill, type BillFill, type Item, type Party, type ScannedBill } from '@fabricbooks/core';
import { useApp, useCtx } from '../app/session';
import { preparePhoto, readBillInCloud, readBillOnDevice, type PreparedPhoto } from '../lib/billPhoto';
import { supabase } from '../lib/supabase';
import { Badge, Button, Modal } from './ui';

type Stage = { s: 'pick' } | { s: 'reading'; label: string; pct: number } | { s: 'review'; bill: ScannedBill; fill: BillFill; how: 'cloud' | 'device' } | { s: 'error'; message: string };

/**
 * "Fill from photo": take or choose a photo of a bill, read it, show what was found, then fill the form.
 * The form is only filled – the person still checks everything and presses Save.
 */
export function BillPhotoDialog({ side, parties, items, onApply, onClose }: {
  /** whose name to look for on the paper: the buyer on sales documents, the seller on purchase bills / expenses */
  side: 'buyer' | 'seller';
  parties: Party[];
  items: Item[];
  onApply: (fill: BillFill) => void;
  onClose: () => void;
}) {
  const ctx = useCtx();
  const app = useApp();
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [stage, setStage] = useState<Stage>({ s: 'pick' });
  const cloudOk = app.mode === 'cloud' && !!supabase && navigator.onLine;
  const s = ctx.settings;

  const read = async (p: PreparedPhoto, how: 'cloud' | 'device') => {
    try {
      let bill: ScannedBill;
      if (how === 'cloud') {
        setStage({ s: 'reading', label: 'Reading the bill…', pct: -1 });
        bill = await readBillInCloud(ctx.companyId, p, side);
      } else {
        setStage({ s: 'reading', label: 'Starting the reader', pct: 0 });
        bill = (await readBillOnDevice(p, (pct, label) => setStage({ s: 'reading', label, pct }))).bill;
      }
      const fill = matchScannedBill(bill, {
        side, parties: parties.filter((x) => !x.deleted_at), items: items.filter((x) => !x.deleted_at),
        vatRegistered: s.taxes.vatRegistered, defaultVat: s.taxes.vatRegistered ? s.taxes.standardVatRate : '0',
      });
      setStage({ s: 'review', bill, fill, how });
    } catch (e) {
      setStage({ s: 'error', message: (e as Error).message || 'The photo could not be read' });
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const p = await preparePhoto(f);
      setPhoto(p);
      await read(p, cloudOk ? 'cloud' : 'device');
    } catch (e) {
      setStage({ s: 'error', message: (e as Error).message });
    }
  };

  const who = side === 'buyer' ? 'Customer' : 'Supplier';
  const footer = stage.s === 'review'
    ? <>
        <Button variant="ghost" onClick={() => { setPhoto(null); setStage({ s: 'pick' }); }}>Another photo</Button>
        <Button onClick={() => onApply(stage.fill)} disabled={!stage.fill.lines.length && !stage.fill.party && !stage.fill.newParty && !stage.fill.reference_no}>Fill the bill</Button>
      </>
    : <Button variant="ghost" onClick={onClose}>Close</Button>;

  return (
    <Modal open onClose={onClose} title="Fill from photo" wide footer={footer}>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" data-testid="bill-photo-camera" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="hidden" data-testid="bill-photo-file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />

      {stage.s === 'pick' && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Take a clear photo of the whole bill, flat and in good light. The details are read and filled into the form for you to check.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => camRef.current?.click()} className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-slate-700 hover:border-brand hover:bg-slate-50">
              <Camera size={32} /><span className="font-medium">Take photo</span>
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-slate-700 hover:border-brand hover:bg-slate-50">
              <ImageUp size={32} /><span className="font-medium">Upload image</span><span className="text-xs text-slate-500">JPEG, PNG</span>
            </button>
          </div>
          <p className="text-xs text-slate-500">
            {cloudOk
              ? 'The photo is sent securely to the reading service (Claude by Anthropic) and is not kept.'
              : 'Read on this device (no internet needed). Works best with clear printed bills; handwriting needs cloud sync and internet.'}
          </p>
        </div>
      )}

      {stage.s === 'reading' && (
        <div className="flex flex-col items-center gap-3 py-8">
          {photo && <img src={photo.preview} alt="Bill photo" className="max-h-48 rounded border" />}
          <p className="text-sm text-slate-700" role="status">{stage.label}{stage.pct >= 0 ? ` ${Math.round(stage.pct * 100)}%` : ''}</p>
          <div className="h-2 w-64 overflow-hidden rounded bg-slate-200">
            <div className={stage.pct < 0 ? 'h-full w-1/3 animate-pulse rounded bg-brand' : 'h-full rounded bg-brand transition-all'} style={stage.pct >= 0 ? { width: `${Math.max(5, stage.pct * 100)}%` } : undefined} />
          </div>
        </div>
      )}

      {stage.s === 'error' && (
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700"><TriangleAlert size={18} className="shrink-0" />{stage.message}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setStage({ s: 'pick' })}>Try another photo</Button>
            {photo && cloudOk && <Button variant="secondary" onClick={() => read(photo, 'device')}>Read on this device instead</Button>}
          </div>
        </div>
      )}

      {stage.s === 'review' && (
        <div className="grid gap-4 md:grid-cols-[180px_1fr]">
          {photo && <img src={photo.preview} alt="Bill photo" className="max-h-72 w-full rounded border object-contain" />}
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-slate-500">{who}</dt>
              <dd data-testid="scan-party">
                {stage.fill.party ? <>{stage.fill.party.name} <Badge color="green">in your list</Badge></>
                  : stage.fill.newParty ? <>{stage.fill.newParty.name ?? `TRN ${stage.fill.newParty.trn}`} <Badge color="amber">new – will be added</Badge></>
                  : <span className="text-slate-400">not found</span>}
              </dd>
              <dt className="text-slate-500">Bill no.</dt><dd>{stage.fill.reference_no ?? '—'}</dd>
              <dt className="text-slate-500">Date</dt><dd>{stage.fill.date ?? '—'}{stage.fill.due_date ? ` · due ${stage.fill.due_date}` : ''}</dd>
              {stage.bill.total && <><dt className="text-slate-500">Total on paper</dt><dd>{stage.bill.currency ?? 'AED'} {stage.bill.total}{stage.bill.vat ? ` (VAT ${stage.bill.vat})` : ''}</dd></>}
            </dl>
            {stage.fill.lines.length > 0 && (
              <div className="overflow-x-auto rounded border">
                <table className="w-full text-xs" data-testid="scan-lines">
                  <thead className="bg-slate-50 text-slate-500"><tr><th className="p-2 text-left">Item</th><th className="p-2 text-right">Qty</th><th className="p-2 text-right">Rate</th><th className="p-2 text-right">VAT</th></tr></thead>
                  <tbody>
                    {stage.fill.lines.map((l, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-2">{l.matched ? <CheckCircle2 size={14} className="mr-1 inline text-green-600" /> : <TriangleAlert size={14} className="mr-1 inline text-amber-500" />}{l.description}</td>
                        <td className="p-2 text-right">{l.qty} {l.unit}</td>
                        <td className="p-2 text-right">{l.rate}</td>
                        <td className="p-2 text-right">{l.vat_rate}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {stage.fill.warnings.map((w) => <p key={w} className="flex items-start gap-2 rounded bg-amber-50 p-2 text-xs text-amber-800"><TriangleAlert size={14} className="shrink-0" />{w}</p>)}
            <p className="text-xs text-slate-500">
              {stage.how === 'device' ? 'Read on this device. ' : ''}Nothing is saved yet: check the filled form before you press Save.
              {stage.how === 'cloud' && <> <button type="button" className="underline" onClick={() => photo && read(photo, 'device')}>Read on this device instead</button></>}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
