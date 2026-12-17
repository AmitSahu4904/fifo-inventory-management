import { useState } from 'react';

const CUSTOM_PRODUCT_OPTION = '__custom__';

export default function PublishEventCard({ products, onPublish }) {
  const [eventType, setEventType] = useState('purchase');
  const [selectedProduct, setSelectedProduct] = useState('PRD001');
  const [customProductId, setCustomProductId] = useState('');
  const [customProductName, setCustomProductName] = useState('');
  const [quantity, setQuantity] = useState('10');
  const [unitPrice, setUnitPrice] = useState('100');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isPurchase = eventType === 'purchase';
  const isCustomSku = isPurchase && selectedProduct === CUSTOM_PRODUCT_OPTION;
  const knownProductIds = products.length
    ? products
    : [
        { product_id: 'PRD001', product_name: 'Laptop' },
        { product_id: 'PRD002', product_name: 'Mouse' },
        { product_id: 'PRD003', product_name: 'Keyboard' },
      ];

  function handleTypeChange(nextType) {
    setEventType(nextType);
    setFormError('');
    if (nextType === 'sale' && selectedProduct === CUSTOM_PRODUCT_OPTION) {
      setSelectedProduct(knownProductIds[0]?.product_id || 'PRD001');
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError('');

    const resolvedProductId = (isCustomSku ? customProductId : selectedProduct).trim();
    if (!resolvedProductId) {
      setFormError('Please specify a Product ID.');
      return;
    }

    const parsedQty = Number(quantity);
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setFormError('Quantity must be a positive whole number.');
      return;
    }

    const payload = {
      product_id: resolvedProductId,
      event_type: eventType,
      quantity: parsedQty,
    };

    if (isPurchase) {
      const parsedPrice = Number(unitPrice);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        setFormError('Unit price must be greater than 0 for purchases.');
        return;
      }
      payload.unit_price = Number(parsedPrice.toFixed(2));
      if (isCustomSku && customProductName.trim()) {
        payload.product_name = customProductName.trim();
      }
    }

    setIsSubmitting(true);
    try {
      await onPublish(payload);
      if (isCustomSku) {
        setCustomProductId('');
        setCustomProductName('');
        setSelectedProduct(resolvedProductId);
      }
    } catch (err) {
      setFormError(err.message || 'Failed to publish event to Kafka.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="panel" aria-labelledby="publish-event-heading">
      <div className="panel-header compact-header">
        <div>
          <h2 id="publish-event-heading" className="panel-title">
            New Event (via Kafka)
          </h2>
          <p className="panel-subtitle">
            Publish a manual purchase or sale event directly to topic <span className="mono">inventory-events</span>
          </p>
        </div>

        <div className="segmented-control" role="group" aria-label="Event type">
          <button
            type="button"
            className={`segment-btn ${isPurchase ? 'active-purchase' : ''}`}
            onClick={() => handleTypeChange('purchase')}
            disabled={isSubmitting}
          >
            Purchase
          </button>
          <button
            type="button"
            className={`segment-btn ${!isPurchase ? 'active-sale' : ''}`}
            onClick={() => handleTypeChange('sale')}
            disabled={isSubmitting}
          >
            Sale (FIFO)
          </button>
        </div>
      </div>

      <form className="event-form-grid" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="event-product-select">Product</label>
          <select
            id="event-product-select"
            className="select-input"
            value={selectedProduct}
            onChange={(e) => setSelectedProduct(e.target.value)}
            disabled={isSubmitting}
          >
            {knownProductIds.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.product_id} — {p.product_name}
              </option>
            ))}
            {isPurchase && <option value={CUSTOM_PRODUCT_OPTION}>+ New Product ID...</option>}
          </select>
        </div>

        {isCustomSku && (
          <>
            <div className="field">
              <label htmlFor="custom-product-id">New Product ID</label>
              <input
                id="custom-product-id"
                type="text"
                placeholder="e.g. PRD004"
                value={customProductId}
                onChange={(e) => setCustomProductId(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div className="field">
              <label htmlFor="custom-product-name">Product Name (optional)</label>
              <input
                id="custom-product-name"
                type="text"
                placeholder="e.g. Monitor"
                value={customProductName}
                onChange={(e) => setCustomProductName(e.target.value)}
                disabled={isSubmitting}
              />
            </div>
          </>
        )}

        <div className="field">
          <label htmlFor="event-quantity">Quantity (Units)</label>
          <input
            id="event-quantity"
            type="number"
            min="1"
            step="1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="event-unit-price">
            {isPurchase ? 'Unit Price (₹)' : 'Unit Cost'}
          </label>
          {isPurchase ? (
            <input
              id="event-unit-price"
              type="number"
              min="0.01"
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              disabled={isSubmitting}
              required
            />
          ) : (
            <div className="fifo-readonly-box">Cost calculated via FIFO</div>
          )}
        </div>

        <div className="event-submit-wrap">
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting
              ? 'Publishing...'
              : isPurchase
                ? 'Publish Purchase'
                : 'Publish Sale'}
          </button>
        </div>
      </form>

      {formError && (
        <div className="alert alert-error form-error-banner" role="alert">
          <span>{formError}</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Dismiss form error"
            onClick={() => setFormError('')}
          >
            &times;
          </button>
        </div>
      )}
    </section>
  );
}
