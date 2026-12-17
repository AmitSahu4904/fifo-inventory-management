import { z } from 'zod';

export const simulatorRequestSchema = z.object({
  count: z.coerce
    .number()
    .int()
    .min(5, 'count must be at least 5')
    .max(10, 'count cannot exceed 10')
    .default(7),
});
