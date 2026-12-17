import { formatDateTime, formatINR } from '../utils/formatters.js';

export default function TransactionLedger({
  transactions,
  pagination,
  products,
  filterProductId,
  onFilterChange,
  onLoadMore,
  onResetLimit,
  defaultLimit,
  isLoading,
  isLoadingMore,
}) {
  const total = pagination?.total ?? transactions.length;
  const hasMore = Boolean(pagination?.hasMore);
  const canReset = transactions.length > defaultLimit;

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Transaction Ledger</h2>
          <p className="panel-subtitle">
            Chronological purchases &amp; sales (newest first) with exact FIFO batch allocations
          </p>
        </div>

        <div className="panel-controls">
          <label className="sr-only" htmlFor="ledger-product-filter">
            Filter by product
          </label>
          <select
            id="ledger-product-filter"
            className="select-input"
            value={filterProductId}
            onChange={(e) => onFilterChange(e.target.value)}
          >
            <option value="">All Products</option>
            {products.map((product) => (
              <option key={product.product_id} value={product.product_id}>
                {product.product_id} — {product.product_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isLoading ? (
        <p className="empty-state">Loading transaction ledger...</p>
      ) : transactions.length === 0 ? (
        <p className="empty-state">
          No transactions recorded yet. Publish an event or click &ldquo;Simulate Transactions&rdquo;.
        </p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Type</th>
                  <th>Product</th>
                  <th className="num">Quantity</th>
                  <th className="num">Unit Price</th>
                  <th className="num">Total / FIFO Cost</th>
                  <th>Batch Breakdown</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => {
                  const isSale = tx.type === 'sale';
                  return (
                    <tr key={tx.id}>
                      <td>{formatDateTime(tx.timestamp)}</td>
                      <td>
                        <span className={`badge ${isSale ? 'badge-sale' : 'badge-purchase'}`}>
                          {isSale ? 'Sale' : 'Purchase'}
                        </span>
                      </td>
                      <td>
                        <span className="mono">{tx.product_id}</span>{' '}
                        <span className="muted">({tx.product_name})</span>
                      </td>
                      <td className="num tabular-nums">{tx.quantity}</td>
                      <td className="num tabular-nums">
                        {tx.unit_price !== null ? formatINR(tx.unit_price) : '—'}
                      </td>
                      <td className="num tabular-nums strong">{formatINR(tx.total_cost)}</td>
                      <td>
                        {isSale && tx.allocations?.length ? (
                          <div className="alloc-list">
                            {tx.allocations.map((alloc) => (
                              <span className="alloc-chip" key={`${tx.id}-${alloc.batch_id}`}>
                                B#{alloc.batch_id}: {alloc.quantity_consumed} &times;{' '}
                                {formatINR(alloc.unit_cost)}
                              </span>
                            ))}
                          </div>
                        ) : !isSale && tx.batch_id ? (
                          <span className="alloc-chip alloc-chip-created">
                            Created B#{tx.batch_id}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="ledger-footer">
            <span className="muted ledger-count tabular-nums">
              Showing {transactions.length} of {total} transactions
            </span>

            <div className="ledger-footer-actions">
              {canReset && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={onResetLimit}
                  disabled={isLoadingMore}
                >
                  Show Latest {defaultLimit}
                </button>
              )}

              {hasMore && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onLoadMore}
                  disabled={isLoadingMore}
                >
                  {isLoadingMore ? 'Loading...' : `Load More (+${defaultLimit})`}
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
