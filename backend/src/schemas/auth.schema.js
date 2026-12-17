import { z } from 'zod';

export const loginSchema = z.object({
  adminId: z.string().trim().min(1, 'adminId is required').max(50),
  password: z.string().min(1, 'password is required').max(200),
});
