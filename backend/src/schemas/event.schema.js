import { z } from 'zod';

/**
 * Validates incoming Kafka/simulator inventory events.
 * Compatible with the assignment's baseline JSON (without event_id) while
 * supporting optional event_id for deduplication and product_name on auto-create.
 */
export const inventoryEventSchema = z
  .object({
    event_id: z.string().trim().min(1).max(100).optional(),
    product_id: z.string().trim().min(1, 'product_id is required').max(50),
    product_name: z.string().trim().min(1).max(150).optional(),
    event_type: z.enum(['purchase', 'sale']),
    quantity: z
      .number()
      .finite()
      .int()
      .positive('quantity must be a positive integer')
      .max(1_000_000, 'quantity cannot exceed 1,000,000'),
    unit_price: z
      .number()
      .finite()
      .positive('unit_price must be positive')
      .max(500_000, 'unit_price cannot exceed 500,000')
      .nullable()
      .optional(),
    timestamp: z.string().datetime({ offset: true, message: 'timestamp must be a valid ISO-8601 datetime' }),
  })
  .superRefine((data, ctx) => {
    if (data.event_type === 'purchase') {
      if (data.unit_price === undefined || data.unit_price === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['unit_price'],
          message: 'unit_price is required for purchase events',
        });
        return;
      }

      const scaled = data.unit_price * 100;
      if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['unit_price'],
          message: 'unit_price supports up to 2 decimal places',
        });
        return;
      }

      if (Math.round(scaled) < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['unit_price'],
          message: 'unit_price must be at least 0.01',
        });
      }
    }
  });
