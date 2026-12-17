# Inventory Management System (FIFO) — Real-Time Ingestion & Live Dashboard

A production-structured, event-driven Inventory Management & Costing System built with **Node.js (Express.js)**, **PostgreSQL**, **Apache Kafka (`kafkajs`)**, and **React (Vite)**. Purchase and sale events stream through Kafka (`inventory-events`), execute atomically inside PostgreSQL transactions using **First-In, First-Out (FIFO)** batch allocation, and surface live stock valuations and auditable batch-level breakdowns on an authenticated dashboard.

---

## Live Links & Demo Credentials

> **Update these placeholders with your deployed Render / Vercel URLs after deployment:**

- **Live Frontend (Vercel):** `<YOUR_VERCEL_FRONTEND_URL>`
- **Live Backend API (Render):** `<YOUR_RENDER_BACKEND_URL>` (`GET /api/health` for status)
- **Demo Admin ID:** `admin`
- **Demo Password:** `<YOUR_ADMIN_PASSWORD>`

---

## Technology Stack

- **Backend:** Node.js (ES Modules), Express.js, Zod validation, `bcryptjs`, `jsonwebtoken`
- **Database:** PostgreSQL (`pg` parameterized SQL, `NUMERIC(12,2)` precision, `SELECT ... FOR UPDATE` row locking)
- **Messaging:** Managed Apache Kafka (`kafkajs`, SASL/SSL, topic `inventory-events`, keyed by `product_id`)
- **Frontend:** React 19, Vite, responsive FinTech CSS (`tabular-nums`)
- **Testing & Quality:** Vitest, Supertest, ESLint

---

## System Architecture

```text
  [React Dashboard (Vite)]        [Standalone CLI Simulator]
     │               ▲                       │
     │ HTTP + JWT    │ Smart Polling (4s)    │ Kafka Produce (key: product_id)
     ▼               │                       ▼
  [Express API Server] ───(Producer)──▶ [Kafka Topic: inventory-events]
     │                                       │
     │ Read Queries                          │ Consume (eachMessage)
     ▼                                       ▼
  [PostgreSQL (Neon)] ◀────(ACID Tx)──── [Kafka Consumer Service]
     ▲                                       │
     └───────(Shared Service Layer)──────────┘
       inventory.service.js + fifo.calculator.js
```

For full architectural contracts, ERD, and trade-offs, see [ARCHITECTURE.md](./ARCHITECTURE.md) and [PRD.md](./PRD.md).

---

## FIFO Costing Logic (Core Business Engine)

### How FIFO Works
When a product is purchased multiple times at different unit prices, each purchase creates an immutable batch record in `inventory_batches` (`quantity`, `remaining_quantity`, `unit_price`, `purchase_timestamp`).

When a sale occurs, the backend runs an atomic PostgreSQL transaction (`BEGIN ... COMMIT`):
1. Locks active batches oldest-first:
   ```sql
   SELECT id, remaining_quantity, unit_price, purchase_timestamp
   FROM inventory_batches
   WHERE product_id = $1 AND remaining_quantity > 0
   ORDER BY purchase_timestamp ASC, id ASC
   FOR UPDATE;
   ```
2. Verifies total available units `>=` requested sale quantity (rejects and logs to `failed_events` if insufficient — stock never goes negative).
3. Allocates quantities sequentially starting from the oldest batch using **integer-paise arithmetic** (`Math.round(amount * 100)`) to eliminate JavaScript floating-point drift.
4. Persists updated `remaining_quantity` values in one bulk `UPDATE`, inserts the `sales` record, and inserts per-batch rows in `sale_batch_allocations`.

### Worked Example
| Purchase Batch | Qty Purchased | Unit Price |
| :--- | :--- | :--- |
| Batch 1 (Earliest) | `10` | `₹100.00` |
| Batch 2 | `20` | `₹120.00` |
| Batch 3 (Latest) | `15` | `₹150.00` |

Selling **`25` units** consumes:
- `10` units from Batch 1 (`10 × ₹100 = ₹1,000.00`) → `0` left
- `15` units from Batch 2 (`15 × ₹120 = ₹1,800.00`) → `5` left

**Result:**
- **Sale FIFO Cost (COGS):** **`₹2,800.00`**
- **Remaining Stock:** `20` units (`5 @ ₹120` + `15 @ ₹150`)
- **Remaining Inventory Cost:** **`₹2,850.00`**
- **Average Cost per Unit:** `₹2,850.00 / 20` = **`₹142.50`**

### Production Safeguards
- **Concurrency Safety:** `SELECT ... FOR UPDATE` serializes concurrent sales on the same product to prevent overselling.
- **Idempotency:** Optional `event_id` is claimed atomically via `processed_events` (`ON CONFLICT DO NOTHING`) inside the transaction; rolled-back rejections never stick as processed.
- **Poison-Pill Protection:** Malformed JSON, Zod errors, and business rejections are logged to `failed_events` while committing the Kafka offset so ingestion never stalls; transient DB failures rethrow without committing offsets.

---

## Database Schema Overview

| Table | Purpose |
| :--- | :--- |
| `users` | Single seeded Admin credentials (`bcrypt` password hash) |
| `products` | Product catalog (`PRD001` Laptop, `PRD002` Mouse, `PRD003` Keyboard, plus auto-create on purchase) |
| `inventory_batches` | Purchase lots with `quantity`, `remaining_quantity`, `unit_price`, and partial FIFO index |
| `sales` | Summarized sales with FIFO-calculated `total_cost` |
| `sale_batch_allocations` | Exact audit trail mapping each sale to consumed batches and unit costs |
| `processed_events` | DB-backed `event_id` deduplication table |
| `failed_events` | Dead-letter audit log for rejected or malformed payloads |

---

## REST API Endpoints

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server uptime, PostgreSQL status, and Kafka consumer status |
| `POST` | `/api/auth/login` | Public | Verifies Admin ID & password and issues HS256 JWT (rate-limited) |
| `GET` | `/api/dashboard/summary` | Bearer JWT | Total products, units in stock, total inventory valuation, avg unit cost |
| `GET` | `/api/products` | Bearer JWT | Per-product current quantity, remaining inventory cost, and average unit cost |
| `GET` | `/api/products/:id/stock` | Bearer JWT | Product summary plus oldest-first active FIFO batches |
| `GET` | `/api/transactions` | Bearer JWT | Newest-first chronological ledger with `limit`/`offset` pagination & batch allocations |
| `GET` | `/api/events/failed` | Bearer JWT | Recent rejected/failed events |
| `GET` | `/api/events/status` | Bearer JWT | Live lifecycle lookup (`published` / `processed` / `failed`) by `?ids=...` |
| `POST` | `/api/events/publish` | Bearer JWT | Validates and publishes a custom purchase/sale event to Kafka |
| `POST` | `/api/simulator/run` | Bearer JWT | Publishes `5–10` ordered realistic purchase & sale events to Kafka |

---

## Local Setup Instructions

### Prerequisites
- Node.js `>= 20`
- PostgreSQL database URL (e.g., Neon)
- Apache Kafka cluster & `inventory-events` topic (e.g., Aiven / Redpanda / Confluent)

### 1. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
```
Fill in `backend/.env` (`DATABASE_URL`, `JWT_SECRET`, `ADMIN_ID`, `ADMIN_PASSWORD`, `KAFKA_BROKERS`, `KAFKA_USERNAME`, `KAFKA_PASSWORD`, `KAFKA_SASL_MECHANISM`, `KAFKA_CA_CERT_PATH` or `KAFKA_CA_CERT`, and `RUN_CONSUMER=true`).

Run migrations, seed Admin + baseline products, and start the server:
```bash
npm run migrate
npm run seed
npm run dev
```
Backend runs on `http://localhost:5000` (`http://localhost:5000/api/health`).

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Frontend runs on `http://localhost:5173`.

---

## How to Run the Kafka Producer / Simulator Locally

The repository includes a standalone Kafka CLI simulator in [kafka-simulator/simulate.js](./kafka-simulator/simulate.js):

```bash
cd kafka-simulator
npm install
cp .env.example .env
```
Fill in `kafka-simulator/.env` with your Kafka broker URL, SASL credentials, and CA certificate (`KAFKA_CA_CERT_PATH=./ca.pem` or `KAFKA_CA_CERT`), then run:
```bash
npm run simulate
```
It publishes 7 ordered purchase and sale events (keyed by `product_id`, including the `10 @ ₹100 + 20 @ ₹120 + 15 @ ₹150` → `25` unit sale FIFO benchmark) to topic `inventory-events`.

### Supported Kafka Event Payload Format
```json
{
  "product_id": "PRD001",
  "event_type": "purchase",
  "quantity": 50,
  "unit_price": 100.0,
  "timestamp": "2025-07-12T10:00:00Z"
}
```
*(For `"sale"` events, `unit_price` is omitted and calculated via FIFO. Optional `event_id` enables idempotent deduplication.)*

---

## Environment Variables Reference

### Backend (`backend/.env`)
| Variable | Required | Description |
| :--- | :--- | :--- |
| `PORT` | No | HTTP port (default `5000`; Render sets automatically) |
| `FRONTEND_URL` | Yes | Allowed CORS origin(s), e.g. `https://your-app.vercel.app` |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`?sslmode=require`) |
| `JWT_SECRET` | Yes | Random secret (minimum 8+ chars; 32+ recommended) |
| `ADMIN_ID` | Yes | Seeded Admin login ID (default `admin`) |
| `ADMIN_PASSWORD` | Yes | Seeded Admin password (hashed with `bcryptjs` on seed) |
| `KAFKA_BROKERS` | Yes | Comma-separated Kafka broker host:port |
| `KAFKA_TOPIC` | Yes | Topic name (`inventory-events`) |
| `KAFKA_GROUP_ID` | Yes | Consumer group ID (`inventory-fifo-consumer-group`) |
| `KAFKA_USERNAME` / `KAFKA_PASSWORD` | Yes (SASL) | SASL credentials |
| `KAFKA_SASL_MECHANISM` | Yes (SASL) | `scram-sha-256`, `scram-sha-512`, or `plain` |
| `KAFKA_SSL` | Yes | `true` for TLS-enabled cloud Kafka |
| `KAFKA_CA_CERT` / `KAFKA_CA_CERT_PATH` | Cloud TLS | Inline PEM (`\n`-escaped or multiline) or local file path |
| `RUN_CONSUMER` | Yes | Set `true` to run the Kafka consumer alongside the API |

### Frontend (`frontend/.env`)
| Variable | Description |
| :--- | :--- |
| `VITE_API_BASE_URL` | Public URL of deployed backend (e.g., `https://your-api.onrender.com`) |

---

## Automated Tests

```bash
cd backend
npm run lint
npm test
```
The test suite covers pure paise-safe FIFO unit tests, Zod schema boundaries, JWT/rate-limit/CORS middleware checks, live PostgreSQL concurrency (`SELECT ... FOR UPDATE`), idempotency, REST API integration, and Kafka consumer poison-pill handling.
