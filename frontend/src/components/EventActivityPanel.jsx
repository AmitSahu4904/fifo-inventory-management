import { useState } from 'react';
import { formatDateTime } from '../utils/formatters.js';

const STATUS_META = {
  published: {
    label: 'Published',
    pillClass: 'status-published',
    detail: 'Queued in Kafka topic inventory-events',
  },
  processed: {
    label: 'Processed',
    pillClass: 'status-processed',
    detail: 'Committed to PostgreSQL FIFO ledger',
  },
  failed: {
    label: 'Failed',
    pillClass: 'status-failed',
    detail: 'Rejected by validation or FIFO stock check',
  },
};

export default function EventActivityPanel({
  trackedEvents,
  failedEvents,
  onClearTracked,
}) {
  const [activeTab, setActiveTab] = useState('live');
  const [isExpanded, setIsExpanded] = useState(false);

  const hasLive = trackedEvents.length > 0;
  const hasFailed = failedEvents.length > 0;

  const publishedCount = trackedEvents.filter((e) => e.status === 'published').length;
  const processedCount = trackedEvents.filter((e) => e.status === 'processed').length;
  const liveFailedCount = trackedEvents.filter((e) => e.status === 'failed').length;

  const resolvedTab =
    activeTab === 'rejected' && hasFailed
      ? 'rejected'
      : hasLive
        ? 'live'
        : hasFailed
          ? 'rejected'
          : 'live';

  const latestLiveFail = trackedEvents.find((e) => e.status === 'failed');
  const latestDbFail = failedEvents[0];

  function renderHeadline() {
    if (publishedCount > 0) {
      return (
        <span className="activity-headline">
          Waiting on Kafka consumer for <strong>{publishedCount}</strong> event
          {publishedCount > 1 ? 's' : ''}...
        </span>
      );
    }
    if (latestLiveFail) {
      return (
        <span className="activity-headline error-text">
          <strong>{latestLiveFail.product_id}</strong> ({latestLiveFail.event_type}) failed:{' '}
          {latestLiveFail.error_reason}
        </span>
      );
    }
    if (hasLive && processedCount > 0 && liveFailedCount === 0) {
      return (
        <span className="activity-headline success-text">
          All {processedCount} recent event{processedCount > 1 ? 's' : ''} committed to FIFO ledger.
        </span>
      );
    }
    if (latestDbFail) {
      return (
        <span className="activity-headline error-text">
          Latest rejection — <strong>{latestDbFail.product_id || 'Unknown'}</strong> (
          {latestDbFail.event_type || 'payload'}): {latestDbFail.error_reason}
        </span>
      );
    }
    return (
      <span className="activity-headline muted">
        All Kafka events passed validation and FIFO stock checks.
      </span>
    );
  }

  function handleTabClick(tabName) {
    if (resolvedTab === tabName && isExpanded) {
      setIsExpanded(false);
    } else {
      setActiveTab(tabName);
      setIsExpanded(true);
    }
  }

  const showTable = isExpanded && (hasLive || hasFailed);

  return (
    <section
      className={`panel activity-panel ${hasFailed || liveFailedCount > 0 ? 'activity-panel-warn' : ''}`}
      aria-label="Kafka event activity and rejected log"
    >
      <div className="activity-bar">
        <div className="activity-left">
          <div className="activity-pills">
            {hasLive && (
              <>
                <span className="status-pill status-published tabular-nums">
                  <span className="dot dot-blue" aria-hidden="true" />
                  Published: {publishedCount}
                </span>
                <span className="status-pill status-processed tabular-nums">
                  <span className="dot dot-green" aria-hidden="true" />
                  Processed: {processedCount}
                </span>
              </>
            )}
            <span
              className={`status-pill tabular-nums ${hasFailed || liveFailedCount > 0 ? 'status-failed' : 'status-processed'}`}
            >
              <span
                className={`dot ${hasFailed || liveFailedCount > 0 ? 'dot-red' : 'dot-green'}`}
                aria-hidden="true"
              />
              Failed: {failedEvents.length}
            </span>
          </div>

          {renderHeadline()}
        </div>

        <div className="activity-controls">
          {hasLive && (
            <button
              type="button"
              className={`tab-btn ${showTable && resolvedTab === 'live' ? 'tab-btn-active' : ''}`}
              onClick={() => handleTabClick('live')}
            >
              Live Feed ({trackedEvents.length})
            </button>
          )}
          {hasFailed && (
            <button
              type="button"
              className={`tab-btn ${showTable && resolvedTab === 'rejected' ? 'tab-btn-active' : ''}`}
              onClick={() => handleTabClick('rejected')}
            >
              Rejected Log ({failedEvents.length})
            </button>
          )}
          {hasLive && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClearTracked}>
              Clear
            </button>
          )}
        </div>
      </div>

      {showTable && resolvedTab === 'live' && hasLive && (
        <div className="table-wrap activity-table-wrap">
          <table className="data-table compact">
            <thead>
              <tr>
                <th>Status</th>
                <th>Type</th>
                <th>Product</th>
                <th className="num">Qty / Price</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {trackedEvents.map((evt) => {
                const meta = STATUS_META[evt.status] || STATUS_META.published;
                const outcomeText =
                  evt.status === 'failed' ? evt.error_reason || meta.detail : meta.detail;

                return (
                  <tr key={evt.event_id}>
                    <td>
                      <span className={`status-pill ${meta.pillClass}`}>{meta.label}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${evt.event_type === 'sale' ? 'badge-sale' : 'badge-purchase'}`}
                      >
                        {evt.event_type === 'sale' ? 'Sale' : 'Purchase'}
                      </span>
                    </td>
                    <td className="mono">{evt.product_id}</td>
                    <td className="num tabular-nums">
                      {evt.quantity}
                      {evt.unit_price ? ` @ ₹${evt.unit_price}` : ''}
                    </td>
                    <td className={evt.status === 'failed' ? 'error-text' : 'muted'}>
                      {outcomeText}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showTable && resolvedTab === 'rejected' && hasFailed && (
        <div className="table-wrap activity-table-wrap">
          <table className="data-table compact">
            <thead>
              <tr>
                <th>Status</th>
                <th>Recorded At</th>
                <th>Product</th>
                <th>Type</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {failedEvents.map((evt) => (
                <tr key={evt.id}>
                  <td>
                    <span className="status-pill status-failed">Failed</span>
                  </td>
                  <td>{formatDateTime(evt.created_at)}</td>
                  <td className="mono">{evt.product_id || '—'}</td>
                  <td>{evt.event_type || '—'}</td>
                  <td className="error-text">{evt.error_reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
