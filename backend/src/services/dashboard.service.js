import { requirePool } from '../config/db.js';
import {
  findProductActiveBatches,
  findProductById,
  listProductsStockSummary,
} from '../repositories/product.repo.js';
import {
  countUnifiedTransactions,
  findAllocationsBySaleIds,
  listUnifiedTransactions,
} from '../repositories/sale.repo.js';
import {
  findEventStatusesByIds,
  listRecentFailedEvents,
} from '../repositories/event.repo.js';
import {
  calculateAverageUnitCostFromPaise,
  fromPaise,
  summarizeBatches,
  toPaise,
} from './fifo.calculator.js';
import { HttpError } from '../utils/httpError.js';

function formatProductSummaryRow(row) {
  const currentQuantity = Number(row.current_quantity);
  const totalCostPaise = toPaise(row.total_inventory_cost);

  return {
    product_id: row.product_id,
    product_name: row.product_name,
    current_quantity: currentQuantity,
    total_inventory_cost: fromPaise(totalCostPaise),
    average_cost_per_unit: calculateAverageUnitCostFromPaise(totalCostPaise, currentQuantity),
  };
}

export async function getDashboardSummary() {
  const rows = await listProductsStockSummary(requirePool());
  let totalUnits = 0;
  let totalCostPaise = 0;

  for (const row of rows) {
    totalUnits += Number(row.current_quantity);
    totalCostPaise += toPaise(row.total_inventory_cost);
  }

  return {
    totalProducts: rows.length,
    totalUnits,
    totalInventoryCost: fromPaise(totalCostPaise),
    averageUnitCost: calculateAverageUnitCostFromPaise(totalCostPaise, totalUnits),
  };
}

export async function listProductsWithStock() {
  const rows = await listProductsStockSummary(requirePool());
  return rows.map(formatProductSummaryRow);
}

export async function getProductStockDetails(productId) {
  const pool = requirePool();
  const product = await findProductById(pool, productId);
  if (!product) {
    throw new HttpError(404, 'Product not found');
  }

  const rawBatches = await findProductActiveBatches(pool, productId);
  const summary = summarizeBatches(rawBatches);

  return {
    product_id: product.product_id,
    product_name: product.product_name,
    current_quantity: summary.currentQuantity,
    total_inventory_cost: summary.totalInventoryCost,
    average_cost_per_unit: summary.averageCostPerUnit,
    batches: rawBatches.map((batch) => ({
      batch_id: batch.batch_id,
      quantity: batch.quantity,
      remaining_quantity: batch.remaining_quantity,
      unit_price: fromPaise(toPaise(batch.unit_price)),
      purchase_timestamp: new Date(batch.purchase_timestamp).toISOString(),
    })),
  };
}

export async function listTransactions({ limit = 50, offset = 0, productId = null } = {}) {
  const pool = requirePool();
  const [rows, total] = await Promise.all([
    listUnifiedTransactions(pool, { limit, offset, productId }),
    countUnifiedTransactions(pool, { productId }),
  ]);

  const saleIds = rows
    .filter((row) => row.type === 'sale')
    .map((row) => row.source_id);

  const allocations = await findAllocationsBySaleIds(pool, saleIds);
  const allocationsBySaleId = new Map();

  for (const alloc of allocations) {
    const list = allocationsBySaleId.get(alloc.sale_id) || [];
    list.push({
      batch_id: alloc.batch_id,
      quantity_consumed: alloc.quantity_consumed,
      unit_cost: fromPaise(toPaise(alloc.unit_cost)),
      total_cost: fromPaise(toPaise(alloc.total_cost)),
    });
    allocationsBySaleId.set(alloc.sale_id, list);
  }

  const transactions = rows.map((row) => ({
    id: `${row.type}-${row.source_id}`,
    type: row.type,
    batch_id: row.type === 'purchase' ? row.source_id : null,
    product_id: row.product_id,
    product_name: row.product_name,
    quantity: row.quantity,
    unit_price: row.unit_price !== null ? fromPaise(toPaise(row.unit_price)) : null,
    total_cost: fromPaise(toPaise(row.total_cost)),
    timestamp: new Date(row.timestamp).toISOString(),
    allocations: row.type === 'sale' ? allocationsBySaleId.get(row.source_id) || [] : [],
  }));

  return {
    transactions,
    pagination: {
      limit,
      offset,
      total,
      hasMore: offset + transactions.length < total,
    },
  };
}

export async function listFailedEvents(limit = 20) {
  const rows = await listRecentFailedEvents(requirePool(), limit);
  return rows.map((row) => ({
    id: row.id,
    event_id: row.event_id,
    product_id: row.product_id,
    event_type: row.event_type,
    error_reason: row.error_reason,
    created_at: new Date(row.created_at).toISOString(),
  }));
}

export async function getEventsLifecycleStatus(eventIds) {
  const { processedRows, failedRows } = await findEventStatusesByIds(requirePool(), eventIds);

  const processedById = new Map();
  for (const row of processedRows) {
    processedById.set(row.event_id, row);
  }

  const failedById = new Map();
  for (const row of failedRows) {
    if (!failedById.has(row.event_id)) {
      failedById.set(row.event_id, row);
    }
  }

  return eventIds.map((eventId) => {
    const processed = processedById.get(eventId);
    if (processed) {
      return {
        event_id: eventId,
        status: 'processed',
        event_type: processed.event_type,
        product_id: processed.product_id,
        processed_at: new Date(processed.processed_at).toISOString(),
      };
    }

    const failed = failedById.get(eventId);
    if (failed) {
      return {
        event_id: eventId,
        status: 'failed',
        event_type: failed.event_type,
        product_id: failed.product_id,
        error_reason: failed.error_reason,
        created_at: new Date(failed.created_at).toISOString(),
      };
    }

    return {
      event_id: eventId,
      status: 'published',
    };
  });
}
