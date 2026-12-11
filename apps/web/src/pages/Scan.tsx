import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Camera, CameraOff, ImageUp, Plus, QrCode, Search } from 'lucide-react';
import { D, canSeePrices, findScannedItem, type Item } from '@fabricbooks/core';
import { stockPosition } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { itemLabel, money, qtyWithAlt, useItems, useLocations, useQ } from '../app/hooks';
import { makeReader } from '../lib/qr';
import { Badge, Button, Card, Input, PageHeader } from '../components/ui';

/**
 * Scan an item's QR code (or barcode) with the camera and see straight away how much is left in each location.
 * Works offline: the stock comes from this device's copy of the books.
 */
export function Scan() {
  const items = useItems().data ?? [];
  const [sp, setSp] = useSearchParams();
  const [manual, setManual] = useState('');
  const [miss, setMiss] = useState('');
  const item = items.find((i) => i.id === sp.get('i')) ?? null;

  const found = (text: string) => {
    const hit = findScannedItem(text, items.filter((i) => !i.deleted_at));
    if (hit) { setMiss(''); setSp({ i: hit.id }, { replace: true }); navigator.vibrate?.(60); } else setMiss(text);
    return !!hit;
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Scan QR code" subtitle="Point the camera at the label on a roll or shelf" />
      {item ? (
        <ScanResult item={item} onNext={() => setSp({}, { replace: true })} />
      ) : (
        <>
          <Scanner onText={found} paused={!items.length} />
          {miss && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No item matches “{miss.length > 60 ? miss.slice(0, 60) + '…' : miss}”. Is the label from this company?</p>}
          <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (found(manual)) setManual(''); }}>
            <Input placeholder="…or type / scan a barcode or design no." value={manual} onChange={(e) => setManual(e.target.value)} aria-label="Barcode or design number" />
            <Button type="submit" variant="secondary"><Search size={16} />Find</Button>
          </form>
          <p className="mt-2 text-xs text-slate-500">A USB / Bluetooth barcode scanner works too: click the box above and scan.</p>
        </>
      )}
    </div>
  );
}

function Scanner({ onText, paused }: { onText: (t: string) => boolean; paused: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'off' | 'starting' | 'on' | 'denied' | 'none'>('off');
  const [err, setErr] = useState('');
  const stream = useRef<MediaStream | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };

  const start = async () => {
    setErr('');
    if (!navigator.mediaDevices?.getUserMedia) { setState('none'); return; }
    setState('starting');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      const v = video.current!;
      v.srcObject = stream.current;
      await v.play();
      setState('on');
    } catch (e) {
      stop();
      const name = (e as Error).name;
      setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'none');
      setErr((e as Error).message);
    }
  };

  // read frames ~6 times a second while the camera is on
  useEffect(() => {
    if (state !== 'on' || paused) return;
    let alive = true;
    let timer = 0;
    (async () => {
      const read = await makeReader();
      const tick = async () => {
        if (!alive || !video.current) return;
        const text = await read(video.current).catch(() => null);
        if (text && cb.current(text)) { stop(); return; }
        timer = window.setTimeout(tick, 160);
      };
      tick();
    })();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [state, paused]);

  useEffect(() => { start(); return stop; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromPhoto = async (file: File) => {
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode();
    const text = await (await makeReader())(img);
    URL.revokeObjectURL(img.src);
    if (!text) setErr('No QR code found in that picture. Try again closer, with the label flat and in good light.');
    else if (!cb.current(text)) setErr('');
  };

  return (
    <Card>
      <div className="relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-xl bg-slate-900">
        <video ref={video} playsInline muted className={state === 'on' ? 'h-full w-full object-cover' : 'hidden'} />
        {state === 'on' && <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-4 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />}
        {state !== 'on' && (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/80">
            {state === 'starting' ? <><Camera className="animate-pulse" size={36} />Starting camera…</> : state === 'denied' ? <><CameraOff size={36} />Camera permission was refused. Allow the camera for this app in your phone or browser settings, or use a photo below.</> : state === 'none' ? <><CameraOff size={36} />No camera found on this device. Use a photo, or type the code below.</> : <><QrCode size={36} />Camera is off</>}
            {state !== 'starting' && <Button variant="secondary" onClick={start}><Camera size={16} />Start camera</Button>}
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-center">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:border-brand hover:text-brand">
          <ImageUp size={16} />Scan from a photo
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) fromPhoto(f); e.target.value = ''; }} />
        </label>
      </div>
      {err && state !== 'denied' && <p className="mt-2 text-center text-xs text-slate-500">{err}</p>}
    </Card>
  );
}

function ScanResult({ item, onNext }: { item: Item; onNext: () => void }) {
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const locs = (useLocations().data ?? []).filter((l) => !l.deleted_at);
  const pos = useQ(['itempos', item.id], (c) => stockPosition(c, item.id)).data;
  const total = pos?.qty ?? D(0);
  const low = D(item.low_stock_level ?? 0).greaterThan(0) && total.lessThanOrEqualTo(D(item.low_stock_level!));
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="mb-1 text-xl font-semibold">{item.name}</div>
        <div className="mb-4 text-sm text-slate-500">{[item.design_no && `Design ${item.design_no}`, item.colour, item.fabric_type].filter(Boolean).join(' · ') || '—'}</div>
        <div className="rounded-xl bg-brand-50 p-4 text-center">
          <div className="text-sm text-slate-600">Left in stock</div>
          <div className={`num text-3xl font-bold ${total.isNegative() || total.isZero() ? 'text-red-600' : low ? 'text-orange-600' : 'text-brand'}`}>{pos ? qtyWithAlt(total.toString(), item) : '…'}</div>
          {low && <Badge color="amber">Low stock – reorder level {item.low_stock_level}</Badge>}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {locs.map((l) => (
            <div key={l.id} className="flex items-center justify-between rounded-lg border px-3 py-2">
              <span className="text-sm">{l.name}</span>
              <span className="num font-semibold">{pos ? qtyWithAlt(pos.byLocation.get(l.id)?.toString() ?? '0', item) : '…'}</span>
            </div>
          ))}
        </div>
        {canSeePrices(ctx.role) && item.sale_price && <p className="mt-3 text-sm text-slate-600">Sale price AED {money(item.sale_price)}{item.wholesale_price ? ` · wholesale ${money(item.wholesale_price)}` : ''} per {item.unit}</p>}
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onNext}><QrCode size={16} />Scan next</Button>
        {app.can('sales', 'create') && <Button variant="secondary" onClick={() => nav(`/docs/sale_invoice/new?item=${item.id}`)}><Plus size={16} />Sell this</Button>}
        <Link to={`/items/${item.id}`} className="inline-flex items-center rounded-lg border px-3 py-2 text-sm hover:border-brand hover:text-brand">Full item history – {itemLabel(item)}</Link>
      </div>
    </div>
  );
}
