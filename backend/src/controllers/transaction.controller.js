import {
  eventStatusQuerySchema,
  failedEventsQuerySchema,
  transactionsQuerySchema,
} from '../schemas/query.schema.js';
import {
  getEventsLifecycleStatus,
  listFailedEvents,
  listTransactions,
} from '../services/dashboard.service.js';
import { asyncHandler, parseWithSchema } from '../utils/httpError.js';

export const getTransactions = asyncHandler(async (req, res) => {
  const { limit, offset, product_id: productId } = parseWithSchema(transactionsQuerySchema, req.query);
  const result = await listTransactions({ limit, offset, productId: productId ?? null });
  res.status(200).json(result);
});

export const getFailedEvents = asyncHandler(async (req, res) => {
  const { limit } = parseWithSchema(failedEventsQuerySchema, req.query);
  const failedEvents = await listFailedEvents(limit);
  res.status(200).json({ failedEvents });
});

export const getEventStatuses = asyncHandler(async (req, res) => {
  const { ids } = parseWithSchema(eventStatusQuerySchema, req.query);
  const statuses = await getEventsLifecycleStatus(ids);
  res.status(200).json({ statuses });
});
