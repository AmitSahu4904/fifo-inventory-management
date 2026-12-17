import { describe, it, expect } from 'vitest';
import { inventoryEventSchema } from '../../src/schemas/event.schema.js';

describe('inventoryEventSchema', () => {
  it('accepts exact PDF purchase payload without event_id', () => {
    const parsed = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 50,
      unit_price: 100.0,
      timestamp: '2025-07-12T10:00:00Z',
    });

    expect(parsed.success).toBe(true);
  });

  it('accepts exact PDF sale payload without unit_price or event_id', () => {
    const parsed = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'sale',
      quantity: 20,
      timestamp: '2025-07-13T10:00:00Z',
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects purchase event missing unit_price', () => {
    const parsed = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 10,
      timestamp: '2025-07-12T10:00:00Z',
    });

    expect(parsed.success).toBe(false);
  });

  it('rejects non-integer or negative quantity', () => {
    const floatQty = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'sale',
      quantity: 2.5,
      timestamp: '2025-07-12T10:00:00Z',
    });
    const negQty = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'sale',
      quantity: -5,
      timestamp: '2025-07-12T10:00:00Z',
    });

    expect(floatQty.success).toBe(false);
    expect(negQty.success).toBe(false);
  });

  it('rejects invalid timestamps and unsupported event_type', () => {
    const badType = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'refund',
      quantity: 5,
      timestamp: '2025-07-12T10:00:00Z',
    });
    const badTime = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'sale',
      quantity: 5,
      timestamp: 'not-a-date',
    });

    expect(badType.success).toBe(false);
    expect(badTime.success).toBe(false);
  });

  it('rejects overflow values and unit_price with more than 2 decimal places', () => {
    const hugeQty = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 3_000_000_000,
      unit_price: 10,
      timestamp: '2025-07-12T10:00:00Z',
    });
    const hugePrice = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 1,
      unit_price: 1_000_000,
      timestamp: '2025-07-12T10:00:00Z',
    });
    const threeDecimals = inventoryEventSchema.safeParse({
      product_id: 'PRD001',
      event_type: 'purchase',
      quantity: 1,
      unit_price: 10.129,
      timestamp: '2025-07-12T10:00:00Z',
    });

    expect(hugeQty.success).toBe(false);
    expect(hugePrice.success).toBe(false);
    expect(threeDecimals.success).toBe(false);
  });
});
