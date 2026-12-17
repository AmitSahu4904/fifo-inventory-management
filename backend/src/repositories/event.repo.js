/**
 * Atomically claims an event_id inside the active transaction.
 * Returns true if newly claimed, false if already processed earlier.
 */
export async function claimEventId(db, { eventId, eventType, productId }) {
  const result = await db.query(
    `
      INSERT INTO processed_events (event_id, event_type, product_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (event_id) DO NOTHING
      RETURNING event_id;
    `,
    [eventId, eventType, productId]
  );
  return result.rowCount === 1;
}

export async function insertFailedEvent(
  db,
  { eventId = null, productId = null, eventType = null, rawPayload, errorReason }
) {
  const serializedPayload =
    typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload ?? null);

  const { rows } = await db.query(
    `
      INSERT INTO failed_events (event_id, product_id, event_type, raw_payload, error_reason)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, event_id, product_id, event_type, error_reason, created_at;
    `,
    [eventId, productId, eventType, serializedPayload, errorReason]
  );
  return rows[0];
}

export async function listRecentFailedEvents(db, limit = 20) {
  const { rows } = await db.query(
    `
      SELECT id, event_id, product_id, event_type, error_reason, created_at
      FROM failed_events
      ORDER BY created_at DESC, id DESC
      LIMIT $1;
    `,
    [limit]
  );
  return rows;
}

export async function findEventStatusesByIds(db, eventIds) {
  if (!eventIds.length) {
    return { processedRows: [], failedRows: [] };
  }

  const [processedResult, failedResult] = await Promise.all([
    db.query(
      `
        SELECT event_id, event_type, product_id, processed_at
        FROM processed_events
        WHERE event_id = ANY($1::varchar[]);
      `,
      [eventIds]
    ),
    db.query(
      `
        SELECT event_id, event_type, product_id, error_reason, created_at
        FROM failed_events
        WHERE event_id = ANY($1::varchar[])
        ORDER BY created_at DESC, id DESC;
      `,
      [eventIds]
    ),
  ]);

  return {
    processedRows: processedResult.rows,
    failedRows: failedResult.rows,
  };
}
