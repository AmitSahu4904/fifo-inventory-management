import { verifyAuthToken } from '../services/auth.service.js';
import { HttpError } from '../utils/httpError.js';

export function requireAuth(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new HttpError(401, 'Authentication required'));
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return next(new HttpError(401, 'Authentication required'));
  }

  try {
    req.user = verifyAuthToken(token);
    return next();
  } catch (err) {
    return next(err);
  }
}
