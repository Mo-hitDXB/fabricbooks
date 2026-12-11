import { describe, expect, it } from 'vitest';
import { D, landedCost, replayWac, wacIssue, wacReceive, wacUnitCost, fifoIssue, fifoReceive, toBaseQty, convertLength } from '../src';

describe('weighted average cost', () => {
  it('averages two receipts and issues at average', () => {
    let s = { qty: D(0), value: D(0) };
    s = wacReceive(s, 100, '5.00'); // 500
    s = wacReceive(s, 50, '8.00'); // 400 → 900 / 150 = 6
    expect(wacUnitCost(s).toFixed(4)).toBe('6.0000');
    const r = wacIssue(s, 30);
    expect(r.cost.toFixed(2)).toBe('180.00');
    expect(r.state.qty.toString()).toBe('120');
    expect(r.state.value.toFixed(2)).toBe('720.00');
  });

  it('issuing all stock leaves zero value (no residue)', () => {
    let s = { qty: D(0), value: D(0) };
    s = wacReceive(s, 3, '3.33');
    s = wacReceive(s, 3, '3.34');
    const r = wacIssue(s, 6);
    expect(r.state.value.toFixed(2)).toBe('0.00');
  });

  it('replays a movement history', () => {
    const { state, issueCosts } = replayWac([{ qty: 10, unit_cost: 2 }, { qty: -4 }, { qty: 10, unit_cost: 3 }, { qty: -16 }]);
    expect(issueCosts[0].toFixed(2)).toBe('8.00');
    expect(state.qty.toString()).toBe('0');
    expect(state.value.toFixed(2)).toBe('0.00');
  });
});

describe('FIFO', () => {
  it('issues oldest layers first', () => {
    let layers = fifoReceive([], 10, 2);
    layers = fifoReceive(layers, 10, 3);
    const r = fifoIssue(layers, 15);
    expect(r.cost.toFixed(2)).toBe('35.00');
    expect(r.layers[0].qty.toString()).toBe('5');
  });
});

describe('landed cost', () => {
  it('spreads duty, freight & clearing by value', () => {
    const r = landedCost({
      lines: [{ item_id: 'a', qty: 1000, foreign_amount: 2000 }, { item_id: 'b', qty: 500, foreign_amount: 1000 }],
      fx_rate: '3.6725', customs_duty: '551.25', freight: '400', clearing: '150',
    });
    expect(r.goods_aed.toFixed(2)).toBe('11017.50');
    expect(r.extra_costs.toFixed(2)).toBe('1101.25');
    expect(r.lines[0].allocated.plus(r.lines[1].allocated).toFixed(2)).toBe('1101.25');
    expect(r.total.toFixed(2)).toBe('12118.75');
    // a: 7345 + 734.17 = 8079.17 / 1000
    expect(r.lines[0].unit_cost.toFixed(4)).toBe('8.0792');
  });

  it('can allocate by quantity', () => {
    const r = landedCost({ lines: [{ item_id: 'a', qty: 1, foreign_amount: 10 }, { item_id: 'b', qty: 3, foreign_amount: 10 }], fx_rate: 1, customs_duty: 0, freight: 40, clearing: 0, basis: 'qty' });
    expect(r.lines[0].allocated.toFixed(2)).toBe('10.00');
    expect(r.lines[1].allocated.toFixed(2)).toBe('30.00');
  });
});

describe('units', () => {
  it('converts rolls to yards and meters to yards', () => {
    expect(toBaseQty(2, 'roll', { unit: 'yard', alt_unit: 'roll', alt_factor: '50' }).toString()).toBe('100');
    expect(convertLength(100, 'meter', 'yard').toFixed(3)).toBe('109.361');
  });
});
