import { getDashboardSummary } from '../services/dashboard.service.js';
import { asyncHandler } from '../utils/httpError.js';

export const getSummary = asyncHandler(async (_req, res) => {
  const summary = await getDashboardSummary();
  res.status(200).json(summary);
});
