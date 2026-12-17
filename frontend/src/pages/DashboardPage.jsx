import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchEventStatusesApi,
  fetchFailedEventsApi,
  fetchHealthApi,
  fetchProductStockApi,
  fetchProductsApi,
  fetchSummaryApi,
  fetchTransactionsApi,
  publishEventApi,
  runSimulatorApi,
} from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import Navbar from '../components/Navbar.jsx';
import SummaryCards from '../components/SummaryCards.jsx';
import PublishEventCard from '../components/PublishEventCard.jsx';
import EventActivityPanel from '../components/EventActivityPanel.jsx';
import StockTable from '../components/StockTable.jsx';
import TransactionLedger from '../components/TransactionLedger.jsx';
import SimulateButton from '../components/SimulateButton.jsx';

const POLL_INTERVAL_MS = 4000;
const STATUS_POLL_INTERVAL_MS = 900;
const DEFAULT_LEDGER_LIMIT = 15;
const LEDGER_LIMIT_MAX = 500;
const MAX_TRACKED_EVENTS = 10;

export default function DashboardPage() {
  const { token, user, logout } = useAuth();

  const [summary, setSummary] = useState(null);
  const [products, setProducts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [ledgerPagination, setLedgerPagination] = useState({
    limit: DEFAULT_LEDGER_LIMIT,
    offset: 0,
    total: 0,
    hasMore: false,
  });
  const [ledgerLimit, setLedgerLimit] = useState(DEFAULT_LEDGER_LIMIT);
  const [failedEvents, setFailedEvents] = useState([]);
  const [health, setHealth] = useState(null);

  const [filterProductId, setFilterProductId] = useState('');
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [selectedProductDetails, setSelectedProductDetails] = useState(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [trackedEvents, setTrackedEvents] = useState([]);

  const requestIdRef = useRef(0);
  const pollAbortRef = useRef(null);
  const followUpTimersRef = useRef([]);
  const selectedProductRef = useRef(selectedProductId);
  selectedProductRef.current = selectedProductId;

  const refreshDashboard = useCallback(
    async () => {
      if (!token) {
        return;
      }

      pollAbortRef.current?.abort();
      const controller = new AbortController();
      pollAbortRef.current = controller;
      const requestId = ++requestIdRef.current;

      try {
        const [summaryData, productsData, txData, failedData, healthData] = await Promise.all([
          fetchSummaryApi(token, controller.signal),
          fetchProductsApi(token, controller.signal),
          fetchTransactionsApi(
            { limit: ledgerLimit, offset: 0, productId: filterProductId },
            token,
            controller.signal
          ),
          fetchFailedEventsApi(15, token, controller.signal),
          fetchHealthApi(controller.signal).catch(() => ({
            database: 'unreachable',
            kafkaConsumer: 'unknown',
          })),
        ]);

        if (requestId !== requestIdRef.current) {
          return;
        }

        setSummary(summaryData);
        setProducts(productsData.products || []);
        setTransactions(txData.transactions || []);
        if (txData.pagination) {
          setLedgerPagination(txData.pagination);
        }
        setFailedEvents(failedData.failedEvents || []);
        setHealth(healthData);

        if (selectedProductRef.current) {
          const detailData = await fetchProductStockApi(
            selectedProductRef.current,
            token,
            controller.signal
          ).catch(() => null);
          if (detailData && requestId === requestIdRef.current) {
            setSelectedProductDetails(detailData);
          }
        }

        if (requestId === requestIdRef.current) {
          setLastUpdatedAt(new Date());
          setErrorMessage('');
        }
      } catch (err) {
        if (err.name !== 'AbortError' && requestId === requestIdRef.current) {
          setErrorMessage(err.message || 'Failed to load dashboard data.');
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setIsInitialLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [token, filterProductId, ledgerLimit]
  );

  useEffect(() => {
    refreshDashboard({ silent: false });

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshDashboard({ silent: true });
      }
    }, POLL_INTERVAL_MS);

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        refreshDashboard({ silent: true });
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      pollAbortRef.current?.abort();
    };
  }, [refreshDashboard]);

  useEffect(() => {
    return () => {
      for (const timerId of followUpTimersRef.current) {
        clearTimeout(timerId);
      }
      followUpTimersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!selectedProductId || !token) {
      setSelectedProductDetails(null);
      setIsLoadingDetails(false);
      return undefined;
    }

    const controller = new AbortController();
    setIsLoadingDetails(true);

    fetchProductStockApi(selectedProductId, token, controller.signal)
      .then((details) => {
        setSelectedProductDetails(details);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setErrorMessage(err.message || 'Failed to load product batch details.');
        }
      })
      .finally(() => {
        setIsLoadingDetails(false);
      });

    return () => controller.abort();
  }, [selectedProductId, token]);

  const pendingEventIdsKey = trackedEvents
    .filter((evt) => evt.status === 'published' && evt.event_id)
    .map((evt) => evt.event_id)
    .join(',');

  useEffect(() => {
    if (!token || !pendingEventIdsKey) {
      return undefined;
    }

    const pendingIds = pendingEventIdsKey.split(',');
    const controller = new AbortController();
    let cancelled = false;

    async function pollStatuses() {
      try {
        const data = await fetchEventStatusesApi(pendingIds, token, controller.signal);
        if (cancelled || !Array.isArray(data?.statuses)) {
          return;
        }

        const statusMap = new Map(data.statuses.map((item) => [item.event_id, item]));
        let hasTransition = false;

        setTrackedEvents((prev) =>
          prev.map((evt) => {
            const next = statusMap.get(evt.event_id);
            if (!next || next.status === evt.status) {
              return evt;
            }
            hasTransition = true;
            return {
              ...evt,
              status: next.status,
              error_reason: next.error_reason || null,
            };
          })
        );

        if (hasTransition) {
          refreshDashboard({ silent: true });
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          // Ignore transient status lookup errors; regular polling remains active.
        }
      }
    }

    const initialTimer = setTimeout(pollStatuses, 500);
    const intervalId = setInterval(pollStatuses, STATUS_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(intervalId);
      controller.abort();
    };
  }, [pendingEventIdsKey, token, refreshDashboard]);

  function enqueueTrackedEvents(events) {
    const incoming = events.map((ev) => ({
      event_id: ev.event_id,
      product_id: ev.product_id,
      event_type: ev.event_type,
      quantity: ev.quantity,
      unit_price: ev.unit_price ?? null,
      status: 'published',
      error_reason: null,
    }));
    setTrackedEvents((prev) => [...incoming, ...prev].slice(0, MAX_TRACKED_EVENTS));
  }

  function scheduleConsumerFollowUp() {
    for (const timerId of followUpTimersRef.current) {
      clearTimeout(timerId);
    }
    followUpTimersRef.current = [
      setTimeout(() => refreshDashboard({ silent: true }), 1200),
      setTimeout(() => refreshDashboard({ silent: true }), 2600),
    ];
  }

  async function handleSimulate() {
    setIsSimulating(true);
    setErrorMessage('');

    try {
      const result = await runSimulatorApi(7, token);
      if (Array.isArray(result.events)) {
        enqueueTrackedEvents(result.events);
      }
      scheduleConsumerFollowUp();
    } catch (err) {
      setErrorMessage(err.message || 'Failed to publish simulated Kafka events.');
    } finally {
      setIsSimulating(false);
    }
  }

  async function handlePublishCustomEvent(payload) {
    setErrorMessage('');
    const result = await publishEventApi(payload, token);
    const ev = result.event;
    if (ev?.event_id) {
      enqueueTrackedEvents([ev]);
    }
    scheduleConsumerFollowUp();
  }

  function handleFilterChange(nextProductId) {
    setFilterProductId(nextProductId);
    setLedgerLimit(DEFAULT_LEDGER_LIMIT);
  }

  function handleLoadMore() {
    setIsLoadingMore(true);
    setLedgerLimit((prev) => Math.min(prev + DEFAULT_LEDGER_LIMIT, LEDGER_LIMIT_MAX));
  }

  function handleResetLimit() {
    setLedgerLimit(DEFAULT_LEDGER_LIMIT);
  }

  return (
    <div className="app-shell">
      <Navbar user={user} health={health} onLogout={logout} />

      <main className="main-content">
        <div className="toolbar">
          <div className="live-indicator">
            <span className="live-dot" aria-hidden="true" />
            <span>
              Live updates active (4s polling)
              {lastUpdatedAt ? ` · Updated ${lastUpdatedAt.toLocaleTimeString()}` : ''}
            </span>
          </div>

          <SimulateButton isSimulating={isSimulating} onSimulate={handleSimulate} />
        </div>

        {errorMessage && (
          <div className="alert alert-error" role="alert">
            <span>{errorMessage}</span>
            <div className="alert-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => refreshDashboard({ silent: false })}
              >
                Retry
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label="Dismiss error"
                onClick={() => setErrorMessage('')}
              >
                &times;
              </button>
            </div>
          </div>
        )}

        <EventActivityPanel
          trackedEvents={trackedEvents}
          failedEvents={failedEvents}
          onClearTracked={() => setTrackedEvents([])}
        />

        <SummaryCards summary={summary} isLoading={isInitialLoading} />

        <PublishEventCard products={products} onPublish={handlePublishCustomEvent} />

        <StockTable
          products={products}
          isLoading={isInitialLoading}
          selectedProductId={selectedProductId}
          selectedProductDetails={selectedProductDetails}
          isLoadingDetails={isLoadingDetails}
          onSelectProduct={(id) => setSelectedProductId((prev) => (prev === id ? null : id))}
        />

        <TransactionLedger
          transactions={transactions}
          pagination={ledgerPagination}
          products={products}
          filterProductId={filterProductId}
          onFilterChange={handleFilterChange}
          onLoadMore={handleLoadMore}
          onResetLimit={handleResetLimit}
          defaultLimit={DEFAULT_LEDGER_LIMIT}
          isLoading={isInitialLoading}
          isLoadingMore={isLoadingMore}
        />
      </main>
    </div>
  );
}
