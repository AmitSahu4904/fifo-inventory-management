import { requirePool, withTransaction } from '../config/db.js';
import { inventoryEventSchema } from '../schemas/event.schema.js';
import { ensureProductExists, findProductById } from '../repositories/product.repo.js';
import {
  insertBatch,
  lockAvailableBatchesForFifo,
  bulkUpdateRemainingQuantities,
} from '../repositories/batch.repo.js';
import { insertSale, insertSaleAllocations } from '../repositories/sale.repo.js';
import { claimEventId, insertFailedEvent } from '../repositories/event.repo.js';
import {
  InsufficientInventoryError,
  calculateFifoAllocation,
  fromPaise,
  paiseToDbNumeric,
  toPaise,
} from './fifo.calculator.js';

export class BusinessRejectionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BusinessRejectionError';
  }
}

function extractMeta(rawPayload) {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return { eventId: null, productId: null, eventType: null };
  }
  return {
    eventId: typeof rawPayload.event_id === 'string' ? rawPayload.event_id : null,
    productId: typeof rawPayload.product_id === 'string' ? rawPayload.product_id : null,
    eventType: typeof rawPayload.event_type === 'string' ? rawPayload.event_type : null,
  };
}

/**
 * Logs malformed or rejected payloads to failed_events so poison-pill messages never crash ingestion.
 */
export async function recordFailedRawEvent({ rawPayload, errorReason, meta = {} }) {
  return insertFailedEvent(requirePool(), {
    eventId: meta.eventId ?? null,
    productId: meta.productId ?? null,
    eventType: meta.eventType ?? null,
    rawPayload,
    errorReason,
  });
}

async function handlePurchase(client, event) {
  await ensureProductExists(client, event.product_id, event.product_name);
  const unitPricePaise = toPaise(event.unit_price);
  const batch = await insertBatch(client, {
    productId: event.product_id,
    eventId: event.event_id ?? null,
    quantity: event.quantity,
    unitPriceNumeric: paiseToDbNumeric(unitPricePaise),
    purchaseTimestamp: event.timestamp,
  });

  return {
    status: 'processed',
    eventType: 'purchase',
    batchId: batch.id,
    productId: batch.product_id,
    quantity: batch.quantity,
    unitPrice: fromPaise(unitPricePaise),
    timestamp: batch.purchase_timestamp,
  };
}

async function handleSale(client, event) {
  const product = await findProductById(client, event.product_id);
  if (!product) {
    throw new BusinessRejectionError(`Unknown product_id for sale: ${event.product_id}`);
  }

  const availableBatches = await lockAvailableBatchesForFifo(client, event.product_id);
  const fifo = calculateFifoAllocation(availableBatches, event.quantity);

  await bulkUpdateRemainingQuantities(client, fifo.allocations);

  const sale = await insertSale(client, {
    productId: event.product_id,
    eventId: event.event_id ?? null,
    quantitySold: event.quantity,
    totalCostNumeric: fifo.totalCostNumeric,
    saleTimestamp: event.timestamp,
  });

  await insertSaleAllocations(client, sale.id, fifo.allocations);

  return {
    status: 'processed',
    eventType: 'sale',
    saleId: sale.id,
    productId: sale.product_id,
    quantitySold: sale.quantity_sold,
    totalCost: fifo.totalCost,
    timestamp: sale.sale_timestamp,
    allocations: fifo.allocations.map((alloc) => ({
      batchId: alloc.batchId,
      quantityConsumed: alloc.quantityConsumed,
      unitCost: alloc.unitCost,
      totalCost: alloc.totalCost,
    })),
  };
}

/**
 * Validates and processes a single purchase or sale inventory event atomically.
 * Business/validation failures are logged to failed_events and returned as rejected;
 * infrastructure/database failures throw so callers (e.g., Kafka) do not commit offsets.
 */
export async function processInventoryEvent(rawPayload) {
  const parsed = inventoryEventSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const errorReason = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'payload'}: ${issue.message}`)
      .join('; ');
    await recordFailedRawEvent({
      rawPayload,
      errorReason,
      meta: extractMeta(rawPayload),
    });
    return { status: 'rejected', reason: errorReason };
  }

  const event = parsed.data;

  try {
    return await withTransaction(async (client) => {
      if (event.event_id) {
        const claimed = await claimEventId(client, {
          eventId: event.event_id,
          eventType: event.event_type,
          productId: event.product_id,
        });
        if (!claimed) {
          return { status: 'duplicate', eventId: event.event_id };
        }
      }

      if (event.event_type === 'purchase') {
        return handlePurchase(client, event);
      }
      return handleSale(client, event);
    });
  } catch (err) {
    if (err instanceof BusinessRejectionError || err instanceof InsufficientInventoryError) {
      await recordFailedRawEvent({
        rawPayload: event,
        errorReason: err.message,
        meta: extractMeta(event),
      });
      return { status: 'rejected', reason: err.message };
    }
    throw err;
  }
}
