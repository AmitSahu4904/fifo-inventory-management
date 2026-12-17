import { loginSchema } from '../schemas/auth.schema.js';
import { loginAdmin } from '../services/auth.service.js';
import { asyncHandler, parseWithSchema } from '../utils/httpError.js';

export const postLogin = asyncHandler(async (req, res) => {
  const credentials = parseWithSchema(loginSchema, req.body);
  const result = await loginAdmin(credentials);
  res.status(200).json(result);
});
