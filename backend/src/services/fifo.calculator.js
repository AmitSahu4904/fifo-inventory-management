export class InsufficientInventoryError extends Error {
  constructor(requestedQuantity, availableQuantity) {
    super(
      `Insufficient inventory: requested ${requestedQuantity} units, only ${availableQuantity} available`
    );
    this.name = 'InsufficientInventoryError';
    this.requestedQuantity = requestedQuantity;
    this.availableQuantity = availableQuantity;
  }
}

/**
 * Converts a rupee value (number or PostgreSQL NUMERIC string) into integer paise
 * so arithmetic never suffers from IEEE-754 floating-point drift.
 */
export function toPaise(amount) {
  if (typeof amount === 'string' && amount.trim() === '') {
    throw new Error(`Invalid monetary amount: ${amount}`);
  }
  if (typeof amount !== 'number' && typeof amount !== 'string') {
    throw new Error(`Invalid monetary amount: ${amount}`);
  }
  const numeric = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new Error(`Invalid monetary amount: ${amount}`);
  }
  const paise = Math.round(numeric * 100);
  if (!Number.isSafeInteger(paise)) {
    throw new Error(`Monetary amount exceeds safe integer range: ${amount}`);
  }
  return paise;
}

export function fromPaise(paise) {
  return Number((paise / 100).toFixed(2));
}

export function paiseToDbNumeric(paise) {
  return (paise / 100).toFixed(2);
}

/**
 * Pure FIFO allocation engine. Assumes batches are already sorted oldest-first.
 */
export function calculateFifoAllocation(batches, saleQuantity) {
  if (!Number.isInteger(saleQuantity) || saleQuantity <= 0) {
    throw new Error('saleQuantity must be a positive integer');
  }

  let remainingToSell = saleQuantity;
  let totalCostPaise = 0;
  let totalAvailable = 0;
  const allocations = [];

  for (const batch of batches) {
    const available = Number(batch.remaining_quantity);
    if (!Number.isInteger(available) || available <= 0) {
      continue;
    }

    totalAvailable += available;
    if (remainingToSell <= 0) {
      continue;
    }

    const quantityConsumed = Math.min(available, remainingToSell);
    const unitCostPaise = toPaise(batch.unit_price);
    const allocationCostPaise = quantityConsumed * unitCostPaise;

    allocations.push({
      batchId: batch.id,
      quantityConsumed,
      unitCostPaise,
      unitCost: fromPaise(unitCostPaise),
      unitCostNumeric: paiseToDbNumeric(unitCostPaise),
      totalCostPaise: allocationCostPaise,
      totalCost: fromPaise(allocationCostPaise),
      totalCostNumeric: paiseToDbNumeric(allocationCostPaise),
      newRemainingQuantity: available - quantityConsumed,
    });

    totalCostPaise += allocationCostPaise;
    remainingToSell -= quantityConsumed;
  }

  if (remainingToSell > 0) {
    throw new InsufficientInventoryError(saleQuantity, totalAvailable);
  }

  return {
    totalCostPaise,
    totalCost: fromPaise(totalCostPaise),
    totalCostNumeric: paiseToDbNumeric(totalCostPaise),
    allocations,
  };
}

export function calculateAverageUnitCostFromPaise(totalCostPaise, quantity) {
  if (quantity <= 0) {
    return 0;
  }
  return Number((totalCostPaise / (quantity * 100)).toFixed(2));
}

/**
 * Computes current stock quantity, total valuation, and average cost per unit from active batches.
 */
export function summarizeBatches(batches) {
  let currentQuantity = 0;
  let totalCostPaise = 0;

  for (const batch of batches) {
    const remaining = Number(batch.remaining_quantity);
    if (!Number.isInteger(remaining) || remaining <= 0) {
      continue;
    }
    currentQuantity += remaining;
    totalCostPaise += remaining * toPaise(batch.unit_price);
  }

  return {
    currentQuantity,
    totalInventoryCost: fromPaise(totalCostPaise),
    averageCostPerUnit: calculateAverageUnitCostFromPaise(totalCostPaise, currentQuantity),
  };
}
