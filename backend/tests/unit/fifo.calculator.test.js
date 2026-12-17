import { describe, it, expect } from 'vitest';
import {
  InsufficientInventoryError,
  calculateFifoAllocation,
  summarizeBatches,
  toPaise,
  fromPaise,
} from '../../src/services/fifo.calculator.js';

describe('fifo.calculator', () => {
  it('summarizes single purchase batch accurately', () => {
    const summary = summarizeBatches([
      { id: 1, remaining_quantity: 10, unit_price: '100.00' },
    ]);
    expect(summary).toEqual({
      currentQuantity: 10,
      totalInventoryCost: 1000,
      averageCostPerUnit: 100,
    });
  });

  it('summarizes multiple purchase batches accurately', () => {
    const summary = summarizeBatches([
      { id: 1, remaining_quantity: 10, unit_price: '100.00' },
      { id: 2, remaining_quantity: 20, unit_price: '120.00' },
    ]);
    expect(summary).toEqual({
      currentQuantity: 30,
      totalInventoryCost: 3400,
      averageCostPerUnit: 113.33,
    });
  });

  it('allocates a partial FIFO sale from the oldest batch only', () => {
    const result = calculateFifoAllocation(
      [
        { id: 1, remaining_quantity: 10, unit_price: '100.00' },
        { id: 2, remaining_quantity: 20, unit_price: '120.00' },
      ],
      5
    );

    expect(result.totalCost).toBe(500);
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0]).toMatchObject({
      batchId: 1,
      quantityConsumed: 5,
      unitCost: 100,
      totalCost: 500,
      newRemainingQuantity: 5,
    });
  });

  it('computes the exact PDF reference scenario across batch boundaries (25 units sold = ₹2,800, remaining = ₹2,850, avg = ₹142.50)', () => {
    const batches = [
      { id: 1, remaining_quantity: 10, unit_price: '100.00' },
      { id: 2, remaining_quantity: 20, unit_price: '120.00' },
      { id: 3, remaining_quantity: 15, unit_price: '150.00' },
    ];

    const saleResult = calculateFifoAllocation(batches, 25);

    expect(saleResult.totalCost).toBe(2800);
    expect(saleResult.allocations).toHaveLength(2);
    expect(saleResult.allocations[0]).toMatchObject({
      batchId: 1,
      quantityConsumed: 10,
      unitCost: 100,
      totalCost: 1000,
      newRemainingQuantity: 0,
    });
    expect(saleResult.allocations[1]).toMatchObject({
      batchId: 2,
      quantityConsumed: 15,
      unitCost: 120,
      totalCost: 1800,
      newRemainingQuantity: 5,
    });

    const postSaleBatches = [
      { id: 1, remaining_quantity: 0, unit_price: '100.00' },
      { id: 2, remaining_quantity: 5, unit_price: '120.00' },
      { id: 3, remaining_quantity: 15, unit_price: '150.00' },
    ];
    expect(summarizeBatches(postSaleBatches)).toEqual({
      currentQuantity: 20,
      totalInventoryCost: 2850,
      averageCostPerUnit: 142.5,
    });
  });

  it('handles full stock depletion down to zero safely', () => {
    const result = calculateFifoAllocation(
      [
        { id: 1, remaining_quantity: 10, unit_price: '100.00' },
        { id: 2, remaining_quantity: 15, unit_price: '120.00' },
      ],
      25
    );

    expect(result.totalCost).toBe(2800);
    expect(result.allocations.every((a) => a.newRemainingQuantity === 0)).toBe(true);
    expect(summarizeBatches([])).toEqual({
      currentQuantity: 0,
      totalInventoryCost: 0,
      averageCostPerUnit: 0,
    });
  });

  it('throws InsufficientInventoryError when requested quantity exceeds available stock', () => {
    expect(() =>
      calculateFifoAllocation(
        [{ id: 1, remaining_quantity: 10, unit_price: '100.00' }],
        15
      )
    ).toThrow(InsufficientInventoryError);
  });

  it('avoids JavaScript floating-point precision drift using integer paise arithmetic', () => {
    expect(fromPaise(toPaise(0.1) + toPaise(0.2))).toBe(0.3);

    const result = calculateFifoAllocation(
      [
        { id: 1, remaining_quantity: 3, unit_price: '10.10' },
        { id: 2, remaining_quantity: 7, unit_price: '19.99' },
      ],
      10
    );

    // 3 * 10.10 = 30.30, 7 * 19.99 = 139.93 => total 170.23
    expect(result.totalCost).toBe(170.23);
    expect(result.totalCostNumeric).toBe('170.23');
  });

  it('rejects empty or non-numeric monetary amounts in toPaise', () => {
    expect(() => toPaise('')).toThrow();
    expect(() => toPaise('   ')).toThrow();
    expect(() => toPaise(null)).toThrow();
    expect(() => toPaise(-5)).toThrow();
  });
});
