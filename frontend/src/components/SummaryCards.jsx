import { formatINR } from '../utils/formatters.js';

export default function SummaryCards({ summary, isLoading }) {
  const cards = [
    {
      label: 'Total Products',
      value: isLoading ? '...' : String(summary?.totalProducts ?? 0).padStart(2, '0'),
      hint: 'Tracked SKUs in catalog',
    },
    {
      label: 'Total Units in Stock',
      value: isLoading ? '...' : String(summary?.totalUnits ?? 0),
      hint: 'Sum of remaining FIFO batches',
    },
    {
      label: 'Total Inventory Cost',
      value: isLoading ? '...' : formatINR(summary?.totalInventoryCost ?? 0),
      hint: 'Valuation of remaining stock',
    },
    {
      label: 'Avg. Cost per Unit',
      value: isLoading ? '...' : formatINR(summary?.averageUnitCost ?? 0),
      hint: 'Weighted by remaining batches',
    },
  ];

  return (
    <section className="kpi-grid" aria-label="Inventory summary">
      {cards.map((card) => (
        <article className="kpi-card" key={card.label}>
          <p className="kpi-label">{card.label}</p>
          <p className="kpi-value tabular-nums">{card.value}</p>
          <p className="kpi-hint">{card.hint}</p>
        </article>
      ))}
    </section>
  );
}
