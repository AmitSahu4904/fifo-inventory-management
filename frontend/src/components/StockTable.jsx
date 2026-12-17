import { formatDateTime, formatINR, multiplyCurrency } from '../utils/formatters.js';

export default function StockTable({
  products,
  isLoading,
  selectedProductId,
  selectedProductDetails,
  isLoadingDetails,
  onSelectProduct,
}) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Product Stock Overview</h2>
          <p className="panel-subtitle">Click a product row to inspect remaining oldest-first FIFO batches</p>
        </div>
      </div>

      {isLoading ? (
        <p className="empty-state">Loading product inventory...</p>
      ) : products.length === 0 ? (
        <p className="empty-state">No products found yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product ID</th>
                <th>Product Name</th>
                <th className="num">Current Quantity</th>
                <th className="num">Total Inventory Cost</th>
                <th className="num">Avg. Cost / Unit</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const isSelected = selectedProductId === product.product_id;
                return (
                  <tr
                    key={product.product_id}
                    className={`clickable-row ${isSelected ? 'selected-row' : ''}`}
                    tabIndex={0}
                    aria-expanded={isSelected}
                    onClick={() => onSelectProduct(product.product_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectProduct(product.product_id);
                      }
                    }}
                  >
                    <td className="mono">{product.product_id}</td>
                    <td>{product.product_name}</td>
                    <td className="num tabular-nums">{product.current_quantity}</td>
                    <td className="num tabular-nums">{formatINR(product.total_inventory_cost)}</td>
                    <td className="num tabular-nums">{formatINR(product.average_cost_per_unit)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedProductId && (
        <div className="batch-drawer">
          <div className="batch-drawer-header">
            <h3>
              Active FIFO Batches — <span className="mono">{selectedProductId}</span>
              {selectedProductDetails?.batches?.length
                ? ` (${selectedProductDetails.batches.length})`
                : ''}
            </h3>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onSelectProduct(null)}
            >
              Close
            </button>
          </div>

          {isLoadingDetails ? (
            <p className="empty-state">Loading active batches...</p>
          ) : !selectedProductDetails?.batches?.length ? (
            <p className="empty-state">No active remaining batches for this product.</p>
          ) : (
            <div className="table-wrap batch-table-scroll">
              <table className="data-table compact">
                <thead>
                  <tr>
                    <th>Batch ID</th>
                    <th>Purchase Timestamp</th>
                    <th className="num">Original Qty</th>
                    <th className="num">Remaining Qty</th>
                    <th className="num">Unit Price</th>
                    <th className="num">Remaining Value</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedProductDetails.batches.map((batch, index) => (
                    <tr
                      key={batch.batch_id}
                      className={index === 0 ? 'batch-next-row' : undefined}
                    >
                      <td className="mono batch-id-cell">
                        <span>#{batch.batch_id}</span>
                        {index === 0 && (
                          <span
                            className="next-out-badge"
                            title="Oldest active batch — consumed first on next sale"
                          >
                            Next Out (FIFO)
                          </span>
                        )}
                      </td>
                      <td>{formatDateTime(batch.purchase_timestamp)}</td>
                      <td className="num tabular-nums">{batch.quantity}</td>
                      <td className="num tabular-nums">{batch.remaining_quantity}</td>
                      <td className="num tabular-nums">{formatINR(batch.unit_price)}</td>
                      <td className="num tabular-nums">
                        {formatINR(multiplyCurrency(batch.remaining_quantity, batch.unit_price))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
