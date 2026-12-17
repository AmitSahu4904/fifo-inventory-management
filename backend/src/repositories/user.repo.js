/**
 * Upserts the single seeded admin account. Password must already be bcrypt-hashed.
 */
export async function upsertAdminUser(db, { adminId, passwordHash }) {
  const { rows } = await db.query(
    `
      INSERT INTO users (admin_id, password_hash, role)
      VALUES ($1, $2, 'admin')
      ON CONFLICT (admin_id)
      DO UPDATE SET password_hash = EXCLUDED.password_hash
      RETURNING id, admin_id, role, created_at;
    `,
    [adminId, passwordHash]
  );
  return rows[0];
}

export async function findUserByAdminId(db, adminId) {
  const { rows } = await db.query(
    `
      SELECT id, admin_id, password_hash, role, created_at
      FROM users
      WHERE admin_id = $1;
    `,
    [adminId]
  );
  return rows[0] || null;
}
