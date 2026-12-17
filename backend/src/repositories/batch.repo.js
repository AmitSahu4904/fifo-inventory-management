export async function insertBatch(
  db,
  { productId, eventId = null, quantity, unitPriceNumeric, purchaseTimestamp }
) {
  const { rows } = await db.query(
    `
      INSERT INTO inventory_batches (
        product_id,
        event_id,
        quantity,
        remaining_quantity,
        unit_price,
        purchase_timestamp
      )
      VALUES ($1, $2, $3, $3, $4, $5)
      RETURNING id, product_id, event_id, quantity, remaining_quantity, unit_price, purchase_timestamp, created_at;
    `,
    [productId, eventId, quantity, unitPriceNumeric, purchaseTimestamp]
  );
  return rows[0];
}

/**
 * Locks available batches oldest-first inside an active transaction to prevent overselling.
 */
export async function lockAvailableBatchesForFifo(db, productId) {
  const { rows } = await db.query(
    `
      SELECT id, product_id, quantity, remaining_quantity, unit_price, purchase_timestamp
      FROM inventory_batches
      WHERE product_id = $1 AND remaining_quantity > 0
      ORDER BY purchase_timestamp ASC, id ASC
      FOR UPDATE;
    `,
    [productId]
  );
  return rows;
}

export async function bulkUpdateRemainingQuantities(db, updates) {
  if (updates.length === 0) {
    return [];
  }

  const values = [];
  const placeholders = updates.map((item, index) => {
    const offset = index * 2;
    values.push(item.batchId, item.newRemainingQuantity);
    return `($${offset + 1}::integer, $${offset + 2}::integer)`;
  });

  const { rows } = await db.query(
    `
      UPDATE inventory_batches AS b
      SET remaining_quantity = v.new_remaining_quantity
      FROM (VALUES ${placeholders.join(', ')}) AS v(id, new_remaining_quantity)
      WHERE b.id = v.id
      RETURNING b.id, b.remaining_quantity;
    `,
    values
  );
  return rows;
}
