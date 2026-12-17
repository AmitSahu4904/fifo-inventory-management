export default function Navbar({ user, health, onLogout }) {
  const kafkaConnected = health?.kafkaConsumer === 'connected';
  const dbConnected = health?.database === 'connected';

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <div className="brand">
          <svg
            className="brand-icon"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <rect x="2.5" y="3.5" width="15" height="3" rx="1" fill="#60a5fa" />
            <rect x="2.5" y="8.5" width="11" height="3" rx="1" fill="#93c5fd" />
            <rect x="2.5" y="13.5" width="7" height="3" rx="1" fill="#bfdbfe" />
          </svg>
          <h1 className="brand-title">Inventory Ledger</h1>
          <span className="brand-tag">FIFO</span>
        </div>

        <div className="navbar-actions">
          <div className="nav-telemetry" aria-label="System connectivity">
            <span
              className={`nav-status ${dbConnected ? '' : 'nav-status-warn'}`}
              title={`PostgreSQL: ${health?.database || 'checking'}`}
            >
              <span className={`dot ${dbConnected ? 'dot-green' : 'dot-red'}`} aria-hidden="true" />
              DB
            </span>
            <span
              className="nav-status"
              title={`Kafka consumer: ${health?.kafkaConsumer || 'checking'}`}
            >
              <span
                className={`dot ${kafkaConnected ? 'dot-green' : 'dot-gray'}`}
                aria-hidden="true"
              />
              Kafka
            </span>
          </div>

          <span className="nav-divider" aria-hidden="true" />

          <span className="admin-label">{user?.adminId || 'admin'}</span>

          <button type="button" className="btn btn-nav-outline btn-sm" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
