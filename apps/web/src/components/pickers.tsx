import { useMemo, useRef, useState } from 'react';
import type { Item, Party } from '@fabricbooks/core';
import { cn } from './ui';
import { itemLabel } from '../app/hooks';

/** Searchable dropdown (type to filter, arrow keys + Enter, mouse). */
export function Combo<T>({ items, value, onChange, label, search, placeholder, render, onCreate, className }: {
  items: T[]; value: T | null; onChange: (v: T | null) => void; label: (v: T) => string; search: (v: T) => string; placeholder?: string;
  render?: (v: T) => React.ReactNode; onCreate?: (text: string) => void; className?: string;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((i) => { const s = search(i).toLowerCase(); return words.every((w) => s.includes(w)); }).slice(0, 50);
  }, [items, q, search]);
  const pick = (v: T | null) => { onChange(v); setOpen(false); setQ(''); };
  return (
    <div className={cn('relative', className)}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        ref={ref}
        className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
        placeholder={placeholder}
        value={open ? q : value ? label(value) : ''}
        onFocus={() => { setOpen(true); setHi(0); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi(Math.min(hi + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(Math.max(hi - 1, 0)); }
          else if (e.key === 'Enter' && open) { e.preventDefault(); if (list[hi]) pick(list[hi]); else if (onCreate && q) { onCreate(q); setOpen(false); } }
          else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && (
        <div role="listbox" className="absolute z-40 mt-1 max-h-72 w-full min-w-64 overflow-y-auto rounded-lg border bg-white shadow-lg">
          {list.map((i, n) => (
            <button key={n} type="button" role="option" aria-selected={n === hi} onMouseDown={(e) => { e.preventDefault(); pick(i); }} className={cn('block w-full px-3 py-2 text-left text-sm', n === hi ? 'bg-brand-50' : 'hover:bg-slate-50')}>
              {render ? render(i) : label(i)}
            </button>
          ))}
          {!list.length && <div className="px-3 py-2 text-sm text-slate-500">No match</div>}
          {onCreate && q && <button type="button" onMouseDown={(e) => { e.preventDefault(); onCreate(q); setOpen(false); }} className="block w-full border-t px-3 py-2 text-left text-sm text-brand hover:bg-slate-50">+ Add “{q}”</button>}
        </div>
      )}
    </div>
  );
}

export const PartyPicker = ({ parties, value, onChange, kind, onCreate, placeholder }: { parties: Party[]; value: string | null | undefined; onChange: (p: Party | null) => void; kind?: 'customer' | 'supplier'; onCreate?: (name: string) => void; placeholder?: string }) => (
  <Combo
    items={parties.filter((p) => !kind || p.kind === kind || p.kind === 'both')}
    value={parties.find((p) => p.id === value) ?? null}
    onChange={onChange}
    label={(p) => p.name}
    search={(p) => `${p.name} ${p.phone ?? ''} ${p.trn ?? ''}`}
    render={(p) => <div className="flex justify-between gap-2"><span>{p.name}{p.flagged && <span className="ml-1 text-xs text-red-600">⚑ bounced cheque</span>}</span><span className="text-xs text-slate-500">{p.phone}</span></div>}
    placeholder={placeholder ?? 'Search party…'}
    onCreate={onCreate}
  />
);

export const ItemPicker = ({ items, value, onChange, stock }: { items: Item[]; value: string | null | undefined; onChange: (i: Item | null) => void; stock?: Map<string, string> }) => (
  <Combo
    items={items}
    value={items.find((i) => i.id === value) ?? null}
    onChange={onChange}
    label={itemLabel}
    search={(i) => `${i.name} ${i.design_no ?? ''} ${i.colour ?? ''} ${i.barcode ?? ''} ${i.fabric_type ?? ''}`}
    render={(i) => <div className="flex justify-between gap-2"><span>{itemLabel(i)}</span>{stock && <span className="text-xs text-slate-500">{stock.get(i.id) ?? '0'} {i.unit}</span>}</div>}
    placeholder="Search item, design no, colour…"
  />
);
