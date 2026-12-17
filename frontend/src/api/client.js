const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
const TOKEN_STORAGE_KEY = 'fifo_admin_token';
const USER_STORAGE_KEY = 'fifo_admin_user';

let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

function isTokenExpired(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return true;
    }
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    return typeof payload?.exp === 'number' && payload.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
}

export function getStoredSession() {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const rawUser = localStorage.getItem(USER_STORAGE_KEY);
    const user = rawUser ? JSON.parse(rawUser) : null;
    if (!token || !user || isTokenExpired(token)) {
      clearStoredSession();
      return { token: null, user: null };
    }
    return { token, user };
  } catch {
    return { token: null, user: null };
  }
}

export function saveStoredSession(token, user) {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

export function clearStoredSession() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
}

export async function apiRequest(path, { method = 'GET', body, token, signal, skipAuthRedirect = false } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw err;
    }
    throw new Error('Unable to reach backend server. Please verify the API is running.');
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json().catch(() => null);
  }

  if (response.status === 401 && !skipAuthRedirect && typeof unauthorizedHandler === 'function') {
    unauthorizedHandler();
  }

  if (!response.ok) {
    const firstDetail = Array.isArray(payload?.details) && payload.details[0]?.message;
    const message = firstDetail || payload?.error || `Request failed with status ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.details = payload?.details || null;
    throw error;
  }

  return payload;
}

export function loginApi(credentials) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: credentials,
    skipAuthRedirect: true,
  });
}

export function fetchHealthApi(signal) {
  return apiRequest('/api/health', { signal, skipAuthRedirect: true });
}

export function fetchSummaryApi(token, signal) {
  return apiRequest('/api/dashboard/summary', { token, signal });
}

export function fetchProductsApi(token, signal) {
  return apiRequest('/api/products', { token, signal });
}

export function fetchProductStockApi(productId, token, signal) {
  return apiRequest(`/api/products/${encodeURIComponent(productId)}/stock`, { token, signal });
}

export function fetchTransactionsApi({ limit = 15, offset = 0, productId = '' } = {}, token, signal) {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (productId) {
    params.set('product_id', productId);
  }
  return apiRequest(`/api/transactions?${params.toString()}`, { token, signal });
}

export function fetchFailedEventsApi(limit = 15, token, signal) {
  const params = new URLSearchParams({ limit: String(limit) });
  return apiRequest(`/api/events/failed?${params.toString()}`, { token, signal });
}

export function fetchEventStatusesApi(eventIds, token, signal) {
  const params = new URLSearchParams({ ids: eventIds.join(',') });
  return apiRequest(`/api/events/status?${params.toString()}`, { token, signal });
}

export function runSimulatorApi(count, token) {
  return apiRequest('/api/simulator/run', {
    method: 'POST',
    body: { count },
    token,
  });
}

export function publishEventApi(eventPayload, token) {
  return apiRequest('/api/events/publish', {
    method: 'POST',
    body: eventPayload,
    token,
  });
}
