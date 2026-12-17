/**
 * Ensures a product row exists before inserting an inventory batch (auto-creates on purchase).
 */
export async function ensureProductExists(db, productId, productName) {
  const resolvedName = productName?.trim() || `Product ${productId}`;
  await db.query(
    `
      INSERT INTO products (product_id, product_name)
      VALUES ($1, $2)
      ON CONFLICT (product_id) DO NOTHING;
    `,
    [productId, resolvedName]
  );
}

export async function findProductById(db, productId) {
  const { rows } = await db.query(
    `
      SELECT id, product_id, product_name, created_at
      FROM products
      WHERE product_id = $1;
    `,
    [productId]
  );
  return rows[0] || null;
}

export async function listProductsStockSummary(db) {
  const { rows } = await db.query(
    `
      SELECT
        p.product_id,
        p.product_name,
        COALESCE(SUM(b.remaining_quantity), 0)::int AS current_quantity,
        COALESCE(SUM(b.remaining_quantity * b.unit_price), 0)::text AS total_inventory_cost
      FROM products p
      LEFT JOIN inventory_batches b
        ON b.product_id = p.product_id AND b.remaining_quantity > 0
      GROUP BY p.id, p.product_id, p.product_name
      ORDER BY p.product_id ASC;
    `
  );
  return rows;
}

export async function findProductActiveBatches(db, productId) {
  const { rows } = await db.query(
    `
      SELECT
        id AS batch_id,
        quantity,
        remaining_quantity,
        unit_price::text AS unit_price,
        purchase_timestamp
      FROM inventory_batches
      WHERE product_id = $1 AND remaining_quantity > 0
      ORDER BY purchase_timestamp ASC, id ASC;
    `,
    [productId]
  );
  return rows;
}
