import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const [adminId, setAdminId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const trimmedId = adminId.trim();
    if (!trimmedId || !password) {
      setError('Please enter both Admin ID and Password.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login({ adminId: trimmedId, password });
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-heading">
        <div className="login-brand">
          <svg
            className="brand-icon"
            width="28"
            height="28"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <rect x="2.5" y="3.5" width="15" height="3" rx="1" fill="#1d4ed8" />
            <rect x="2.5" y="8.5" width="11" height="3" rx="1" fill="#3b82f6" />
            <rect x="2.5" y="13.5" width="7" height="3" rx="1" fill="#93c5fd" />
          </svg>
          <div>
            <h1 id="login-heading">Inventory Ledger</h1>
            <p className="muted">Sign in to inspect stock valuations and FIFO transactions</p>
          </div>
        </div>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="adminId">Admin ID</label>
            <input
              id="adminId"
              name="adminId"
              type="text"
              autoComplete="username"
              placeholder="Enter admin ID"
              value={adminId}
              onChange={(e) => setAdminId(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={isSubmitting}>
            {isSubmitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </section>
    </main>
  );
}
