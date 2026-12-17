import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { requirePool } from '../config/db.js';
import { findUserByAdminId } from '../repositories/user.repo.js';
import { HttpError } from '../utils/httpError.js';

function getJwtSecret() {
  if (!env.JWT_SECRET || env.JWT_SECRET.trim().length < 8) {
    throw new Error('JWT_SECRET must be configured with at least 8 characters');
  }
  return env.JWT_SECRET;
}

export async function loginAdmin({ adminId, password }) {
  const user = await findUserByAdminId(requirePool(), adminId);
  const passwordValid = user ? await bcrypt.compare(password, user.password_hash) : false;

  if (!user || !passwordValid) {
    throw new HttpError(401, 'Invalid credentials');
  }

  const token = jwt.sign(
    {
      sub: user.id,
      adminId: user.admin_id,
      role: user.role,
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: '24h',
    }
  );

  return {
    token,
    user: {
      adminId: user.admin_id,
      role: user.role,
    },
  };
}

export function verifyAuthToken(token) {
  try {
    return jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
      throw new HttpError(401, 'Invalid or expired authentication token');
    }
    throw err;
  }
}
