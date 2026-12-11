import { describe, expect, it } from 'vitest';
import { allocatePayment, ageing, ageingBucket, creditLimitCheck, daysBetween } from '../src';

const bills = [
  { id: 'b2', date: '2026-02-10', balance: '300.00', number: 'INV-2' },
  { id: 'b1', date: '2026-01-05', balance: '200.00', number: 'INV-1' },
  { id: 'b3', date: '2026-03-01', balance: '500.00', number: 'INV-3' },
];

describe('payment allocation', () => {
  it('allocates oldest first', () => {
    const r = allocatePayment('400', bills);
    expect(r.allocations.map((a) => [a.document_id, a.amount.toFixed(2)])).toEqual([['b1', '200.00'], ['b2', '200.00']]);
    expect(r.advance.toFixed(2)).toBe('0.00');
  });
  it('excess becomes an advance', () => {
    expect(allocatePayment('1200', bills).advance.toFixed(2)).toBe('200.00');
  });
  it('manual override first, rest oldest-first', () => {
    const r = allocatePayment('600', bills, [{ document_id: 'b3', amount: '500' }]);
    expect(r.allocations.find((a) => a.document_id === 'b3')!.amount.toFixed(2)).toBe('500.00');
    expect(r.allocations.find((a) => a.document_id === 'b1')!.amount.toFixed(2)).toBe('100.00');
  });
  it('rejects over-allocation', () => {
    expect(() => allocatePayment('100', bills, [{ document_id: 'b1', amount: '300' }])).toThrow();
  });
});

describe('ageing', () => {
  it('buckets', () => {
    expect(ageingBucket(0)).toBe('0-30');
    expect(ageingBucket(30)).toBe('0-30');
    expect(ageingBucket(31)).toBe('31-60');
    expect(ageingBucket(61)).toBe('61-90');
    expect(ageingBucket(91)).toBe('90+');
  });
  it('days between', () => expect(daysBetween('2026-01-01', '2026-03-01')).toBe(59));
  it('groups by party', () => {
    const rows = ageing([
      { party_id: 'p', date: '2026-03-20', balance: 100 },
      { party_id: 'p', date: '2025-12-01', due_date: '2025-12-31', balance: 50 },
    ], '2026-04-01');
    expect(rows[0].buckets['0-30'].toFixed(2)).toBe('100.00');
    expect(rows[0].buckets['90+'].toFixed(2)).toBe('50.00');
    expect(rows[0].overdue.toFixed(2)).toBe('50.00');
  });
});

describe('credit limit', () => {
  it('warns when exceeded', () => {
    expect(creditLimitCheck(900, 200, 1000).exceeded).toBe(true);
    expect(creditLimitCheck(900, 50, 1000).exceeded).toBe(false);
    expect(creditLimitCheck(900, 5000, 0).exceeded).toBe(false);
  });
});
