import { z } from 'zod';

export const transactionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  product_id: z.string().trim().min(1).max(50).optional(),
});

export const failedEventsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const productIdParamSchema = z.object({
  id: z.string().trim().min(1, 'product id is required').max(50),
});

export const eventStatusQuerySchema = z.object({
  ids: z
    .string()
    .trim()
    .min(1, 'ids query parameter is required')
    .transform((val) =>
      Array.from(
        new Set(
          val
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      )
    )
    .refine((arr) => arr.length >= 1 && arr.length <= 20, {
      message: 'Provide between 1 and 20 valid event IDs',
    })
    .refine((arr) => arr.every((id) => id.length <= 100), {
      message: 'Each event_id must be at most 100 characters',
    }),
});
