import { randomUUID } from 'node:crypto';
import { inventoryEventSchema } from '../schemas/event.schema.js';
import { publishCustomInventoryEvent } from '../services/simulator.service.js';
import { asyncHandler, HttpError, parseWithSchema } from '../utils/httpError.js';

export function createEventsController(deps = {}) {
  const publishEvent = deps.publishEvent || publishCustomInventoryEvent;

  return asyncHandler(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw new HttpError(400, 'Request body must be a JSON object');
    }

    const candidate = {
      ...req.body,
      event_id: req.body.event_id ?? randomUUID(),
      timestamp: req.body.timestamp ?? new Date().toISOString(),
    };

    const validatedEvent = parseWithSchema(inventoryEventSchema, candidate);
    const result = await publishEvent(validatedEvent);
    res.status(202).json(result);
  });
}
