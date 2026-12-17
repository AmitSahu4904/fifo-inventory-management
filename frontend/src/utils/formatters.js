const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

export function formatINR(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return '₹0.00';
  }
  return inrFormatter.format(numeric);
}

export function multiplyCurrency(quantity, unitPrice) {
  const qty = Number(quantity);
  const pricePaise = Math.round(Number(unitPrice) * 100);
  if (!Number.isFinite(qty) || !Number.isFinite(pricePaise)) {
    return 0;
  }
  return (qty * pricePaise) / 100;
}

export function formatDateTime(isoString) {
  if (!isoString) {
    return '—';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  return dateTimeFormatter.format(date);
}
