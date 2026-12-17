# Product Requirements Document (PRD)
## Inventory Management System (FIFO) — Real-Time Ingestion & Live Dashboard

**Document Status:** Locked (Phase 2 Approved)  
**Target Stack:** Pure JavaScript (`.js` / `.jsx`), Node.js, Express.js, PostgreSQL (`pg` parameterized SQL), Managed Apache Kafka, React (Vite), Zod  
**Target Deadline:** 2026-12-17 Evening  

---

## 1. Problem Statement
A small trading business purchases the same products at varying prices over time and receives real-time purchase and sale events asynchronously. Traditional CRUD inventory systems only store aggregate stock counts and lose per-batch cost history, making it impossible to calculate accurate Cost of Goods Sold (COGS) or true remaining inventory valuation.

This system ingests real-time `purchase` and `sale` events via Apache Kafka (`inventory-events` topic), processes them atomically in PostgreSQL using **First-In, First-Out (FIFO)** batch allocation, prevents negative inventory or race conditions, and presents live stock valuation and an auditable transaction ledger on an authenticated React dashboard.

---

## 2. Target Personas
1. **Operations / Inventory Admin (Primary User & Evaluator):**
   - Logs into the dashboard with a single pre-seeded Admin ID and password.
   - Monitors live product stock quantities, total inventory value, average unit cost, time-series transaction ledger, and any rejected events.
   - Triggers real-time Kafka test runs via the **"Simulate Transactions"** button.
2. **Event Producer / Simulator (System Actor):**
   - Publishes purchase and sale JSON events onto the Kafka `inventory-events` topic (via the backend simulator API or the standalone CLI simulator script).

---

## 3. Scope Definition

### 3.1 In-Scope (MVP)
- **Authentication:** Single pre-seeded Admin account with `bcrypt` hashed password and JWT authentication protecting dashboard routes and APIs.
- **Kafka Ingestion (`inventory-events`):**
  - Kafka consumer listening to `inventory-events`.
  - Compatible with the assignment's exact JSON event structure (without requiring `event_id` or `product_name`), while supporting optional `event_id` for idempotency.
  - Kafka producers always attach `key: product_id` for per-product partition ordering and a UUID `event_id`.
- **FIFO Costing & Ledger Engine:**
  - Pre-seeded sample products (`PRD001`, `PRD002`, `PRD003`).
  - Auto-create unknown `product_id` on valid `purchase` events; reject and log unknown `product_id` on `sale` events.
  - Atomic PostgreSQL transactions (`BEGIN ... SELECT ... FOR UPDATE ... COMMIT`) allocating oldest batches first (`purchase_timestamp ASC, id ASC`).
  - Exact batch-level allocation audit trail (`sale_batch_allocations`).
  - Strict prevention of negative stock (insufficient-stock sales are rolled back and logged to `failed_events` without crashing the consumer).
- **REST APIs:** Health check, auth login, dashboard KPI summary, per-product stock overview, time-series transaction ledger, recent failed/rejected events, and simulator trigger.
- **Standalone Kafka Simulator CLI:** Required deliverable script (`kafka-simulator/`) to publish dummy events independently.
- **React Dashboard:** Login page, KPI summary cards, Product Stock Overview table, Transaction Ledger table, Recent Rejected Events panel, Simulate Transactions button, and smart polling (3–5 seconds).
- **Automated Verification & Deployment:** Unit/integration tests for FIFO & APIs, public deployment (Vercel + Render/Railway + Cloud PostgreSQL + Cloud Kafka), and comprehensive `README.md`.

### 3.2 Out-of-Scope (Explicitly Excluded)
- Multi-user registration, signup, password reset flows, or multi-role RBAC.
- Alternative costing methods (LIFO, Weighted Average).
- Manual UI CRUD forms for editing or deleting past batches/sales (append-only ledger via Kafka).
- Multi-warehouse or multi-currency support (single currency `₹`).
- WebSockets / Server-Sent Events (smart polling used for MVP deployment reliability).
- Exporting reports to CSV/PDF or heavy charting libraries.
- Running the consumer on a separate paid worker dyno (code will be cleanly decoupled into its own module, runnable both alongside the API server on free-tier hosting and independently via CLI).

---

## 4. Functional Requirements

| ID | Requirement | Details & Rules |
| :--- | :--- | :--- |
| **FR-1** | **Admin Authentication** | `POST /api/auth/login` verifies `adminId` + `password` against DB `bcrypt` hash and returns a signed JWT. All `/api/*` endpoints except `/api/health` and `/api/auth/login` require a valid `Authorization: Bearer <token>` header. |
| **FR-2** | **Kafka Event Validation** | Incoming messages on `inventory-events` are parsed and validated with Zod:<br>• `product_id`: non-empty string<br>• `event_type`: `"purchase"` or `"sale"`<br>• `quantity`: positive integer (`> 0`)<br>• `unit_price`: positive decimal (`> 0`, required for `"purchase"`, optional/ignored for `"sale"`)<br>• `timestamp`: valid ISO-8601 datetime string<br>• `event_id`: optional non-empty string (used for deduplication when present) |
| **FR-3** | **Purchase Processing** | On valid `purchase`, if `product_id` does not exist in `products`, insert it automatically (default name `Product <product_id>` unless `product_name` is provided). Insert a new row in `inventory_batches` with `quantity`, `remaining_quantity = quantity`, `unit_price`, and `purchase_timestamp`. |
| **FR-4** | **FIFO Sale Processing** | On valid `sale`:<br>1. Check product exists; if missing, reject & log to `failed_events`.<br>2. Lock available batches (`remaining_quantity > 0 ORDER BY purchase_timestamp ASC, id ASC FOR UPDATE`).<br>3. Verify total available quantity >= sale `quantity`; if insufficient, rollback, keep stock untouched, and log to `failed_events`.<br>4. Deduct oldest batches sequentially, calculate exact total cost in decimal-safe arithmetic, insert `sales` record, and insert per-batch rows in `sale_batch_allocations`. |
| **FR-5** | **Idempotency** | If an event includes `event_id` and that `event_id` has already been processed (stored in `processed_events`), skip database mutation safely without error. |
| **FR-6** | **Dashboard & Ledger APIs** | Provide:<br>• `GET /api/dashboard/summary` (total products, total units, total inventory cost, average cost/unit)<br>• `GET /api/products` & `GET /api/products/:id/stock` (product details, current quantity, remaining inventory cost, average unit cost)<br>• `GET /api/transactions` (chronological purchases & sales with FIFO cost and batch allocation details)<br>• `GET /api/events/failed` (recent rejected events for visibility/debugging) |
| **FR-7** | **Transaction Simulator** | • `POST /api/simulator/run` publishes 5–10 realistic, key-ordered events (`key: product_id`, UUID `event_id`) to `inventory-events` (with purchases preceding sales so demo inventory builds naturally).<br>• Standalone CLI script `kafka-simulator/simulate.js` pushes sample events directly to Kafka for local/evaluator testing. |
| **FR-8** | **Frontend Dashboard** | Authenticated React UI displaying Login screen, Summary KPIs, Product Stock Overview, Time-Series Transaction Ledger, Recent Rejected Events panel, Simulate button with status toast, and smart polling every 3–5 seconds. |

---

## 5. Non-Functional Requirements

- **NFR-1 (Financial Precision):** All monetary amounts stored as PostgreSQL `NUMERIC(12, 2)`. All JavaScript costing math performed using integer paise (`Math.round(amount * 100)`) or exact decimal logic to prevent floating-point drift.
- **NFR-2 (Concurrency & Data Integrity):** Sales execute inside `BEGIN ... COMMIT` PostgreSQL transactions with `SELECT ... FOR UPDATE` row locking so concurrent requests cannot oversell stock.
- **NFR-3 (Consumer Reliability):** Consumer commits Kafka offsets only after PostgreSQL commit succeeds (or after deterministic rejection is safely logged to `failed_events`). Malformed JSON or business rejections never crash the consumer process.
- **NFR-4 (Security):** `bcrypt` password hashing, signed JWT with expiration, parameterized SQL (`$1, $2`) to prevent SQL injection, strict server-side Zod validation, restricted CORS, and `.env`-only secret management.
- **NFR-5 (Observability):** `GET /api/health` reports service uptime, PostgreSQL connectivity, and Kafka consumer connection status.
- **NFR-6 (Automated Test Coverage):** Unit and integration tests cover single purchase, multi-batch purchase, partial FIFO sale, batch-boundary sale, full stock depletion, insufficient stock rejection, same-timestamp deterministic ordering, duplicate `event_id` idempotency, and concurrent sale locking.

---

## 6. Core Acceptance Flows

1. **Auth Flow:** Visiting `/` unauthenticated renders the Login page; invalid credentials return `401`; valid Admin credentials store JWT and load the live dashboard.
2. **Purchase Flow:** Producing `{ "product_id": "PRD001", "event_type": "purchase", "quantity": 50, "unit_price": 100.0, "timestamp": "2025-07-12T10:00:00Z" }` (without `event_id`) creates a 50-unit batch at `₹100.00`.
3. **Reference FIFO Calculation Flow:**
   - Purchases: `10 @ ₹100`, `20 @ ₹120`, `15 @ ₹150` → Total `45` units (`₹5,650.00`).
   - Sale of `25` units → Consumes `10` from Batch 1 (`₹1,000.00`) + `15` from Batch 2 (`₹1,800.00`) → Total Sale Cost = **`₹2,800.00`**.
   - Remaining Inventory: `20` units (`5 @ ₹120` + `15 @ ₹150`) → Remaining Cost = **`₹2,850.00`**, Average Cost per Unit = **`₹142.50`**.
4. **Insufficient Stock Rejection Flow:** Attempting to sell `25` units when `20` remain rolls back the transaction, leaves stock at `20`, logs a `failed_events` record, and keeps the consumer running.
5. **Duplicate Idempotency Flow:** Sending the exact same `event_id` twice applies the stock/cost mutation exactly once.
6. **Concurrent Sales Flow:** Firing two simultaneous `15`-unit sales against `20` available units succeeds for one (`5` units left) and rejects the second without negative inventory.
7. **Live Simulation Flow:** Clicking **Simulate Transactions** publishes 5–10 events via Kafka, consumer updates PostgreSQL, and polling updates the Dashboard KPIs, Stock Overview, and Transaction Ledger automatically.

---

## 7. Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Free-tier web host idle sleep** | Consumer temporarily disconnects when no HTTP traffic hits backend | Reconnect with exponential backoff; ping `/api/health` before demo; keep consumer cleanly decoupled so it restarts seamlessly on boot. |
| **Out-of-order Kafka partition delivery** | Sale arrives before purchase for the same product | Always publish with Kafka message `key: product_id` so all events for a product enter the same partition in chronological order. |
| **Floating-point rounding drift** | `10.10 * 3` becomes `30.299999999999997` | Convert prices to integer paise (`BigInt` / integer cents) during FIFO math and persist `NUMERIC(12, 2)` in PostgreSQL. |
| **Tight submission deadline (2026-12-17 evening)** | Incomplete deployment or untested edge cases | Strict MVP scope, cloud-managed Postgres + Kafka from Day 1, and FIFO test suite verified before UI work. |

---

## 8. Locked Phase 2 Decisions
1. **Quantity Type:** Positive integers (`> 0`); prices/costs stored with 2-decimal precision (`NUMERIC(12, 2)`).
2. **Idempotency Compatibility:** `event_id` is optional in the consumer schema (accepted PDF JSON works out of the box), deduplicated when provided, and always attached by our producers/simulator.
3. **Failed Events Observability:** Rejected events are persisted in `failed_events` and surfaced via a concise Recent Rejected Events panel in the UI.
