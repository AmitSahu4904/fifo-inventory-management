import { randomUUID } from 'node:crypto';
import { publishInventoryEvents } from '../kafka/producer.js';
import { HttpError } from '../utils/httpError.js';

const SIMULATOR_PRODUCTS = [
  { product_id: 'PRD001', product_name: 'Laptop', basePrice: 100 },
  { product_id: 'PRD002', product_name: 'Mouse', basePrice: 25 },
  { product_id: 'PRD003', product_name: 'Keyboard', basePrice: 60 },
];

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Generates an ordered batch of 5-10 realistic purchase and sale events where
 * purchases always precede sales for each product to demonstrate multi-batch FIFO costing.
 */
export function generateSimulationEvents(count = 7) {
  const total = Math.max(5, Math.min(10, Number(count) || 7));
  const purchaseCount = Math.max(3, Math.ceil(total * 0.6));
  const saleCount = total - purchaseCount;

  const baseTimeMs = Date.now();
  const events = [];
  const purchasedByProduct = new Map();

  for (let i = 0; i < purchaseCount; i += 1) {
    const product = SIMULATOR_PRODUCTS[i % SIMULATOR_PRODUCTS.length];
    const quantity = randomInt(8, 20);
    const priceStep = Math.floor(i / SIMULATOR_PRODUCTS.length) * 20 + randomInt(0, 15);
    const unitPrice = Number((product.basePrice + priceStep).toFixed(2));

    purchasedByProduct.set(
      product.product_id,
      (purchasedByProduct.get(product.product_id) || 0) + quantity
    );

    events.push({
      event_id: randomUUID(),
      product_id: product.product_id,
      product_name: product.product_name,
      event_type: 'purchase',
      quantity,
      unit_price: unitPrice,
      timestamp: new Date(baseTimeMs + events.length * 1000).toISOString(),
    });
  }

  const eligibleProductIds = Array.from(purchasedByProduct.keys());
  for (let j = 0; j < saleCount; j += 1) {
    const productId = eligibleProductIds[j % eligibleProductIds.length];
    const availableNow = purchasedByProduct.get(productId) || 0;
    if (availableNow <= 1) {
      continue;
    }
    const maxSale = Math.max(1, Math.floor(availableNow * 0.75));
    const quantity = randomInt(1, maxSale);
    purchasedByProduct.set(productId, availableNow - quantity);

    events.push({
      event_id: randomUUID(),
      product_id: productId,
      event_type: 'sale',
      quantity,
      timestamp: new Date(baseTimeMs + events.length * 1000).toISOString(),
    });
  }

  return events;
}

async function publishWithKafkaGuard(events, publishEvents) {
  try {
    return await publishEvents(events);
  } catch (err) {
    console.error('Kafka publish failed:', err.message);
    throw new HttpError(503, 'Kafka service is currently unavailable');
  }
}

export async function runTransactionSimulation(
  { count = 7 } = {},
  { publishEvents = publishInventoryEvents } = {}
) {
  const events = generateSimulationEvents(count);
  const { publishedCount, topic } = await publishWithKafkaGuard(events, publishEvents);
  return {
    publishedCount,
    topic,
    events,
  };
}

export async function publishCustomInventoryEvent(
  event,
  { publishEvents = publishInventoryEvents } = {}
) {
  const { publishedCount, topic } = await publishWithKafkaGuard([event], publishEvents);
  return {
    publishedCount,
    topic,
    event,
  };
}
