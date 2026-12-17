export async function insertSale(
  db,
  { productId, eventId = null, quantitySold, totalCostNumeric, saleTimestamp }
) {
  const { rows } = await db.query(
    `
      INSERT INTO sales (product_id, event_id, quantity_sold, total_cost, sale_timestamp)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, product_id, event_id, quantity_sold, total_cost, sale_timestamp, created_at;
    `,
    [productId, eventId, quantitySold, totalCostNumeric, saleTimestamp]
  );
  return rows[0];
}

/**
 * Persists exact batch-level FIFO cost breakdown for a sale in one parameterized multi-row INSERT.
 */
export async function insertSaleAllocations(db, saleId, allocations) {
  if (allocations.length === 0) {
    return [];
  }

  const values = [];
  const placeholders = allocations.map((alloc, index) => {
    const offset = index * 5;
    values.push(
      saleId,
      alloc.batchId,
      alloc.quantityConsumed,
      alloc.unitCostNumeric,
      alloc.totalCostNumeric
    );
    return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5})`;
  });

  const { rows } = await db.query(
    `
      INSERT INTO sale_batch_allocations (
        sale_id,
        batch_id,
        quantity_consumed,
        unit_cost,
        total_cost
      )
      VALUES ${placeholders.join(', ')}
      RETURNING id, sale_id, batch_id, quantity_consumed, unit_cost, total_cost;
    `,
    values
  );
  return rows;
}

/**
 * Returns unified chronological purchases and sales ordered newest-first.
 */
export async function listUnifiedTransactions(db, { limit = 50, offset = 0, productId = null } = {}) {
  const { rows } = await db.query(
    `
      WITH unified AS (
        SELECT
          b.id AS source_id,
          'purchase' AS type,
          1 AS type_order,
          b.product_id,
          p.product_name,
          b.quantity AS quantity,
          b.unit_price::text AS unit_price,
          (b.quantity * b.unit_price)::text AS total_cost,
          b.purchase_timestamp AS timestamp
        FROM inventory_batches b
        JOIN products p ON p.product_id = b.product_id
        WHERE ($1::varchar IS NULL OR b.product_id = $1)

        UNION ALL

        SELECT
          s.id AS source_id,
          'sale' AS type,
          2 AS type_order,
          s.product_id,
          p.product_name,
          s.quantity_sold AS quantity,
          NULL::text AS unit_price,
          s.total_cost::text AS total_cost,
          s.sale_timestamp AS timestamp
        FROM sales s
        JOIN products p ON p.product_id = s.product_id
        WHERE ($1::varchar IS NULL OR s.product_id = $1)
      )
      SELECT source_id, type, product_id, product_name, quantity, unit_price, total_cost, timestamp
      FROM unified
      ORDER BY timestamp DESC, type_order DESC, source_id DESC
      LIMIT $2 OFFSET $3;
    `,
    [productId, limit, offset]
  );
  return rows;
}

export async function countUnifiedTransactions(db, { productId = null } = {}) {
  const { rows } = await db.query(
    `
      SELECT (
        (SELECT COUNT(*) FROM inventory_batches WHERE ($1::varchar IS NULL OR product_id = $1)) +
        (SELECT COUNT(*) FROM sales WHERE ($1::varchar IS NULL OR product_id = $1))
      )::int AS total;
    `,
    [productId]
  );
  return rows[0]?.total ?? 0;
}

export async function findAllocationsBySaleIds(db, saleIds) {
  if (saleIds.length === 0) {
    return [];
  }

  const { rows } = await db.query(
    `
      SELECT
        sale_id,
        batch_id,
        quantity_consumed,
        unit_cost::text AS unit_cost,
        total_cost::text AS total_cost
      FROM sale_batch_allocations
      WHERE sale_id = ANY($1::int[])
      ORDER BY sale_id ASC, id ASC;
    `,
    [saleIds]
  );
  return rows;
}
