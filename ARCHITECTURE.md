# System Architecture & Technical Contracts
## Inventory Management System (FIFO) — Real-Time Ingestion & Live Dashboard

**Document Status:** Locked (Phase 4 Approved)  
**Related Spec:** [PRD.md](./PRD.md)  
**Language & Module System:** Pure JavaScript (`.js` / `.jsx`), ES Modules (`"type": "module"`)  

---

## 1. High-Level Architecture & Data Flow

```text
  [React Dashboard (Vite)]        [Standalone CLI Simulator]
     │               ▲                       │
     │ HTTP + JWT    │ Polling (3-5s)        │ Kafka Produce (key: product_id)
     ▼               │                       ▼
  [Express API Server] ───(Producer)──▶ [Kafka Topic: inventory-events]
     │                                       │
     │ Read Queries                          │ Consume (eachMessage)
     ▼                                       ▼
  [PostgreSQL (Neon/Cloud)] ◀──(ACID Tx)── [Kafka Consumer Service]
     ▲                                       │
     └───────(Shared Service Layer)──────────┘
       inventory.service.js + fifo.calculator.js
```

### Architectural Principles
1. **Strict Layer Separation:** HTTP routes/controllers never contain SQL queries or FIFO logic. Both Express controllers and the Kafka consumer share the exact same domain service (`inventory.service.js`).
2. **Pure Domain Math Isolation:** `fifo.calculator.js` has zero database/network imports and performs exact integer-paise arithmetic, enabling ultra-fast deterministic unit tests.
3. **Single-Process Free-Tier Deployment:** `src/kafka/consumer.js` is modularly isolated in code and started alongside Express in `src/server.js` (controlled by `RUN_CONSUMER` env flag so tests and CLI runs never accidentally start background consumers).

---

## 2. Repository Folder Structure

```text
e:\Fundtec\
├── PRD.md
├── ARCHITECTURE.md
├── README.md
├── .gitignore
├── backend/
│   ├── package.json                  # "type": "module"
│   ├── eslint.config.js
│   ├── .env.example
│   ├── src/
│   │   ├── config/
│   │   │   ├── env.js                # Zod-validated environment configuration
│   │   │   ├── db.js                 # pg.Pool + withTransaction() helper
│   │   │   └── kafka.js              # KafkaJS client (TLS + SASL support)
│   │   ├── db/
│   │   │   ├── migrations/
│   │   │   │   └── 001_initial_schema.sql
│   │   │   ├── migrate.js            # Idempotent SQL migration runner
│   │   │   └── seed.js               # Seeds Admin user + PRD001, PRD002, PRD003
│   │   ├── schemas/
│   │   │   ├── event.schema.js       # Zod schema for purchase/sale events
│   │   │   └── auth.schema.js        # Zod schema for login payload
│   │   ├── repositories/
│   │   │   ├── user.repo.js
│   │   │   ├── product.repo.js
│   │   │   ├── batch.repo.js
│   │   │   ├── sale.repo.js
│   │   │   └── event.repo.js         # processed_events + failed_events
│   │   ├── services/
│   │   │   ├── auth.service.js       # bcrypt compare + JWT sign/verify
│   │   │   ├── fifo.calculator.js    # Pure paise-safe FIFO allocation logic
│   │   │   ├── inventory.service.js  # Atomic DB purchase/sale + idempotency + locking
│   │   │   ├── dashboard.service.js  # Summary KPIs, product stock, ledger queries
│   │   │   └── simulator.service.js  # Ordered realistic event generator
│   │   ├── kafka/
│   │   │   ├── producer.js           # Publishes keyed events to inventory-events
│   │   │   └── consumer.js           # Consumer loop + status tracking + poison-pill guard
│   │   ├── middleware/
│   │   │   ├── auth.middleware.js    # Bearer JWT guard
│   │   │   └── error.middleware.js   # Centralized safe JSON error handler
│   │   ├── controllers/
│   │   │   ├── health.controller.js
│   │   │   ├── auth.controller.js
│   │   │   ├── dashboard.controller.js
│   │   │   ├── product.controller.js
│   │   │   ├── transaction.controller.js
│   │   │   └── simulator.controller.js
│   │   ├── routes/
│   │   │   └── index.js
│   │   ├── app.js                    # Express app factory (testable without port binding)
│   │   └── server.js                 # Process entrypoint (migrate/seed check, HTTP + Kafka)
│   └── tests/
│       ├── unit/
│       │   └── fifo.calculator.test.js
│       └── integration/
│           ├── inventory.service.test.js
│           └── api.test.js
├── frontend/
│   ├── package.json
│   ├── .env.example
│   ├── index.html
│   └── src/
│       ├── api/client.js             # Fetch wrapper with Bearer token + 401 handling
│       ├── context/AuthContext.jsx
│       ├── components/
│       │   ├── Navbar.jsx
│       │   ├── SummaryCards.jsx
│       │   ├── StockTable.jsx
│       │   ├── TransactionLedger.jsx
│       │   ├── FailedEventsPanel.jsx
│       │   └── SimulateButton.jsx
│       ├── pages/
│       │   ├── LoginPage.jsx
│       │   └── DashboardPage.jsx
│       ├── App.jsx
│       └── main.jsx
└── kafka-simulator/
    ├── package.json
    ├── .env.example
    └── simulate.js                   # Standalone CLI producer script
```

---

## 3. Database Schema & Entity-Relationship Diagram (PostgreSQL)

### ERD
```text
products (1) ────────< (N) inventory_batches (1) ────────< (N) sale_batch_allocations
    │                                                                  ▲
    └────────< (N) sales (1) ──────────────────────────────────────────┘

users (admin auth)   |   processed_events (idempotency)   |   failed_events (dead-letter audit)
```

### Table Definitions (`001_initial_schema.sql`)

1. **`users`**
   - `id` `SERIAL PRIMARY KEY`
   - `admin_id` `VARCHAR(50) UNIQUE NOT NULL`
   - `password_hash` `TEXT NOT NULL`
   - `role` `VARCHAR(20) NOT NULL DEFAULT 'admin'`
   - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

2. **`products`**
   - `id` `SERIAL PRIMARY KEY`
   - `product_id` `VARCHAR(50) UNIQUE NOT NULL`
   - `product_name` `VARCHAR(150) NOT NULL`
   - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

3. **`inventory_batches`**
   - `id` `SERIAL PRIMARY KEY`
   - `product_id` `VARCHAR(50) NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT`
   - `event_id` `VARCHAR(100) NULL`
   - `quantity` `INTEGER NOT NULL CHECK (quantity > 0)`
   - `remaining_quantity` `INTEGER NOT NULL CHECK (remaining_quantity >= 0 AND remaining_quantity <= quantity)`
   - `unit_price` `NUMERIC(12, 2) NOT NULL CHECK (unit_price > 0)`
   - `purchase_timestamp` `TIMESTAMPTZ NOT NULL`
   - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
   - **Partial FIFO Index:** `CREATE INDEX idx_batches_fifo_lookup ON inventory_batches (product_id, purchase_timestamp ASC, id ASC) WHERE remaining_quantity > 0;`

4. **`sales`**
   - `id` `SERIAL PRIMARY KEY`
   - `product_id` `VARCHAR(50) NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT`
   - `event_id` `VARCHAR(100) NULL`
   - `quantity_sold` `INTEGER NOT NULL CHECK (quantity_sold > 0)`
   - `total_cost` `NUMERIC(14, 2) NOT NULL CHECK (total_cost >= 0)`
   - `sale_timestamp` `TIMESTAMPTZ NOT NULL`
   - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
   - **Index:** `CREATE INDEX idx_sales_product_time ON sales (product_id, sale_timestamp DESC, id DESC);`

5. **`sale_batch_allocations`**
   - `id` `SERIAL PRIMARY KEY`
   - `sale_id` `INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE`
   - `batch_id` `INTEGER NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT`
   - `quantity_consumed` `INTEGER NOT NULL CHECK (quantity_consumed > 0)`
   - `unit_cost` `NUMERIC(12, 2) NOT NULL CHECK (unit_cost > 0)`
   - `total_cost` `NUMERIC(14, 2) NOT NULL CHECK (total_cost >= 0)`
   - **Index:** `CREATE INDEX idx_allocations_sale_id ON sale_batch_allocations (sale_id);`

6. **`processed_events`** (Atomic Idempotency)
   - `event_id` `VARCHAR(100) PRIMARY KEY`
   - `event_type` `VARCHAR(20) NOT NULL`
   - `product_id` `VARCHAR(50) NOT NULL`
   - `processed_at` `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

7. **`failed_events`** (Dead-Letter / Audit Log)
   - `id` `SERIAL PRIMARY KEY`
   - `event_id` `VARCHAR(100) NULL`
   - `product_id` `VARCHAR(50) NULL`
   - `event_type` `VARCHAR(20) NULL`
   - `raw_payload` `TEXT NOT NULL`
   - `error_reason` `TEXT NOT NULL`
   - `created_at` `TIMESTAMPTZ NOT NULL DEFAULT NOW()`

---

## 4. Core Transactional & FIFO Logic Flows

### Purchase Flow
1. Start DB transaction (`BEGIN`).
2. If `event_id` is provided: `INSERT INTO processed_events ... ON CONFLICT (event_id) DO NOTHING RETURNING event_id`. If 0 rows returned → commit/end immediately as `{ status: 'duplicate' }`.
3. `INSERT INTO products (product_id, product_name) VALUES ($1, $2) ON CONFLICT (product_id) DO NOTHING` (auto-creates unknown `product_id` safely).
4. `INSERT INTO inventory_batches (product_id, event_id, quantity, remaining_quantity, unit_price, purchase_timestamp) ...`.
5. `COMMIT`.

### Sale Flow (Pessimistic Row Locking)
1. Start DB transaction (`BEGIN`).
2. If `event_id` is provided: check/claim via `processed_events ... ON CONFLICT DO NOTHING`. If duplicate → exit cleanly.
3. Verify product exists in `products` (`SELECT product_id FROM products WHERE product_id = $1 FOR SHARE` or check existence). If missing → `ROLLBACK`, log into `failed_events`, return rejected status.
4. Lock active batches in FIFO order:
   ```sql
   SELECT id, remaining_quantity, unit_price, purchase_timestamp
   FROM inventory_batches
   WHERE product_id = $1 AND remaining_quantity > 0
   ORDER BY purchase_timestamp ASC, id ASC
   FOR UPDATE;
   ```
5. Pass locked batches + `quantity` into pure `calculateFifoAllocation()` (using integer paise arithmetic).
6. If insufficient stock → `ROLLBACK` (releasing locks & rolling back `processed_events`), record rejection in `failed_events`, return `{ status: 'rejected', reason: 'Insufficient inventory...' }`.
7. Update each consumed batch's `remaining_quantity`, insert `sales` row, insert `sale_batch_allocations` rows.
8. `COMMIT`.

---

## 5. REST API Contracts (Base Path: `/api`)

| Method | Path | Auth | Request / Query | Response (`2xx`) | Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | — | `200` `{ status: "ok", uptimeSeconds, database, kafkaConsumer, timestamp }` | `503` if DB down |
| `POST` | `/api/auth/login` | Public | `{ adminId, password }` | `200` `{ token, user: { adminId, role } }` | `400`, `401` |
| `GET` | `/api/dashboard/summary` | Bearer | — | `200` `{ totalProducts, totalUnits, totalInventoryCost, averageUnitCost }` | `401` |
| `GET` | `/api/products` | Bearer | — | `200` `{ products: [{ product_id, product_name, current_quantity, total_inventory_cost, average_cost_per_unit }] }` | `401` |
| `GET` | `/api/products/:id/stock` | Bearer | `:id` = `product_id` | `200` `{ product_id, product_name, current_quantity, total_inventory_cost, average_cost_per_unit, batches: [...] }` | `401`, `404` |
| `GET` | `/api/transactions` | Bearer | `?limit=50&product_id=...` | `200` `{ transactions: [...] }` *(Sorted **Newest-First `DESC`** by timestamp, then id)* | `400`, `401` |
| `GET` | `/api/events/failed` | Bearer | `?limit=20` | `200` `{ failedEvents: [...] }` *(Newest-First)* | `401` |
| `POST` | `/api/simulator/run` | Bearer | Optional `{ count }` | `202` `{ publishedCount, events: [...] }` | `401`, `503` if Kafka down |

---

## 6. Kafka Topic & Error Handling Contract

- **Topic:** `inventory-events`
- **Consumer Group:** `inventory-fifo-consumer-group`
- **Partition Key:** `product_id` (enforces chronological ordering per product across partitions)
- **Message Schema (Zod):**
  - `product_id`: non-empty string
  - `event_type`: `"purchase"` | `"sale"`
  - `quantity`: positive integer (`> 0`)
  - `unit_price`: positive number (`> 0`, required when `event_type === "purchase"`)
  - `timestamp`: ISO-8601 datetime string
  - `event_id`: optional string (always sent by our simulator/producer; optional for external PDF-format tests)
  - `product_name`: optional string (used when auto-creating a product on purchase)
- **Error Classification (Poison-Pill Guard):**
  - *Validation / Business rejection* (malformed JSON, Zod error, unknown product on sale, insufficient stock): persisted to `failed_events` and handler returns normally so KafkaJS commits offset and continues.
  - *Transient Infrastructure failure* (PostgreSQL unreachable/timeout): throws error so KafkaJS retries without committing offset.

---

## 7. Authentication & Security Contract

- Single pre-seeded Admin user in `users` (`ADMIN_ID`, `ADMIN_PASSWORD` hashed via `bcrypt` cost 10).
- HS256 JWT (`JWT_SECRET`, `24h` expiration) verified by `requireAuth` middleware.
- SQL queries strictly parameterized (`$1, $2`).
- Express CORS locked to `FRONTEND_URL` (supporting localhost during dev and Vercel origin in production).
- Secrets managed exclusively via `.env` (never committed; `.env.example` provided).

---

## 8. Key Architectural Trade-Offs

| Decision | Trade-Off & Justification |
| :--- | :--- |
| **ES Modules (`.js` + `"type": "module"`)** | Unified `import`/`export` syntax across Node backend, simulator, and React frontend. |
| **Single-Process Consumer in Prod** | Decoupled module (`src/kafka/consumer.js`) started in `server.js` (togglable via `RUN_CONSUMER`). Avoids paid background worker tiers on free hosting while staying cleanly extractable. |
| **Integer Paise Math (`Math.round(x * 100)`)** | Zero floating-point drift (`0.1 + 0.2`) without needing a heavy decimal dependency, paired with PostgreSQL `NUMERIC(12, 2)`. |
| **Transactions Ledger Default `DESC`** | Shows newest simulated purchases/sales immediately at the top of the live dashboard without scrolling. |
