import { describe, expect, it } from 'vitest';
import { calcLine, calcBill, roundTo, amountInWords, D } from '../src';

describe('VAT maths', () => {
  it('exclusive rate: 10 yd × 12.50 @5% = 125 + 6.25', () => {
    const r = calcLine({ qty: '10', rate: '12.50', vat_rate: '5' });
    expect(r.taxable.toFixed(2)).toBe('125.00');
    expect(r.vat.toFixed(2)).toBe('6.25');
    expect(r.total.toFixed(2)).toBe('131.25');
  });

  it('inclusive rate: 105 incl. 5% → 100 + 5', () => {
    const r = calcLine({ qty: '1', rate: '105', vat_rate: '5' }, true);
    expect(r.taxable.toFixed(2)).toBe('100.00');
    expect(r.vat.toFixed(2)).toBe('5.00');
    expect(r.total.toFixed(2)).toBe('105.00');
  });

  it('inclusive keeps total exact for awkward prices', () => {
    const r = calcLine({ qty: '3', rate: '9.99', vat_rate: '5' }, true);
    expect(r.taxable.plus(r.vat).toFixed(2)).toBe('29.97');
  });

  it('zero-rated and exempt lines carry no VAT', () => {
    expect(calcLine({ qty: 2, rate: 50, vat_rate: 5, vat_category: 'zero' }).vat.toFixed(2)).toBe('0.00');
    expect(calcLine({ qty: 2, rate: 50, vat_rate: 5, vat_category: 'exempt' }).vat.toFixed(2)).toBe('0.00');
  });

  it('never uses floats: 0.1 + 0.2 style amounts are exact', () => {
    const r = calcBill({ lines: [{ qty: '1', rate: '0.10', vat_rate: '0' }, { qty: '1', rate: '0.20', vat_rate: '0' }] });
    expect(r.grand_total.toFixed(2)).toBe('0.30');
  });
});

describe('discounts', () => {
  it('line discount %', () => {
    const r = calcLine({ qty: 10, rate: 20, discount_type: 'pct', discount_value: 10, vat_rate: 5 });
    expect(r.discount.toFixed(2)).toBe('20.00');
    expect(r.taxable.toFixed(2)).toBe('180.00');
    expect(r.vat.toFixed(2)).toBe('9.00');
  });

  it('line discount AED is capped at the line value', () => {
    const r = calcLine({ qty: 1, rate: 20, discount_type: 'amt', discount_value: 50, vat_rate: 5 });
    expect(r.taxable.toFixed(2)).toBe('0.00');
  });

  it('bill discount is spread pro-rata before VAT and sums exactly', () => {
    const r = calcBill({
      lines: [{ qty: 1, rate: 100, vat_rate: 5 }, { qty: 1, rate: 200, vat_rate: 5 }, { qty: 1, rate: 33.33, vat_rate: 5 }],
      bill_discount_type: 'amt', bill_discount_value: '10',
    });
    expect(r.bill_discount.toFixed(2)).toBe('10.00');
    expect(r.lines_taxable.toFixed(2)).toBe('323.33');
    const shares = r.lines.reduce((a, l) => a.plus(l.bill_discount), D(0));
    expect(shares.toFixed(2)).toBe('10.00');
    expect(r.vat_total.toFixed(2)).toBe('16.17');
  });
});

describe('round off', () => {
  it('nearest dirham', () => {
    const r = calcBill({ lines: [{ qty: 1, rate: '100.40', vat_rate: 5 }], round_off: { enabled: true } });
    // 100.40 + 5.02 = 105.42 → 105.00, round off −0.42
    expect(r.grand_total.toFixed(2)).toBe('105.00');
    expect(r.round_off.toFixed(2)).toBe('-0.42');
  });
  it('up to 0.25', () => {
    expect(roundTo(D('10.01'), { enabled: true, mode: 'up', to: '0.25' }).toFixed(2)).toBe('10.25');
  });
  it('disabled leaves value alone', () => {
    expect(roundTo(D('10.01'), { enabled: false }).toFixed(2)).toBe('10.01');
  });
  it('charges carry VAT and paid/balance', () => {
    const r = calcBill({ lines: [{ qty: 1, rate: 100, vat_rate: 5 }], charges: [{ amount: 20, vat_rate: 5 }], paid: 50 });
    expect(r.subtotal.toFixed(2)).toBe('120.00');
    expect(r.vat_total.toFixed(2)).toBe('6.00');
    expect(r.grand_total.toFixed(2)).toBe('126.00');
    expect(r.balance.toFixed(2)).toBe('76.00');
  });
});

describe('amount in words', () => {
  it('dirhams and fils', () => {
    expect(amountInWords('1234.50')).toBe('UAE Dirhams One Thousand Two Hundred Thirty-Four and Fils Fifty Only');
    expect(amountInWords('0')).toBe('UAE Dirhams Zero Only');
    expect(amountInWords('2000000')).toBe('UAE Dirhams Two Million Only');
  });
});
