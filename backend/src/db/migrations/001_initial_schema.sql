-- Initial relational schema for FIFO Inventory Management System

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  admin_id VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  product_id VARCHAR(50) UNIQUE NOT NULL,
  product_name VARCHAR(150) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_batches (
  id SERIAL PRIMARY KEY,
  product_id VARCHAR(50) NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT,
  event_id VARCHAR(100) NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  remaining_quantity INTEGER NOT NULL CHECK (remaining_quantity >= 0 AND remaining_quantity <= quantity),
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price > 0),
  purchase_timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial index specifically tuned for oldest-first FIFO allocation lookups
CREATE INDEX IF NOT EXISTS idx_batches_fifo_lookup
  ON inventory_batches (product_id, purchase_timestamp ASC, id ASC)
  WHERE remaining_quantity > 0;

CREATE TABLE IF NOT EXISTS sales (
  id SERIAL PRIMARY KEY,
  product_id VARCHAR(50) NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT,
  event_id VARCHAR(100) NULL,
  quantity_sold INTEGER NOT NULL CHECK (quantity_sold > 0),
  total_cost NUMERIC(14, 2) NOT NULL CHECK (total_cost >= 0),
  sale_timestamp TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sales_product_time
  ON sales (product_id, sale_timestamp DESC, id DESC);

CREATE TABLE IF NOT EXISTS sale_batch_allocations (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
  quantity_consumed INTEGER NOT NULL CHECK (quantity_consumed > 0),
  unit_cost NUMERIC(12, 2) NOT NULL CHECK (unit_cost > 0),
  total_cost NUMERIC(14, 2) NOT NULL CHECK (total_cost >= 0)
);

CREATE INDEX IF NOT EXISTS idx_allocations_sale_id
  ON sale_batch_allocations (sale_id);

CREATE TABLE IF NOT EXISTS processed_events (
  event_id VARCHAR(100) PRIMARY KEY,
  event_type VARCHAR(20) NOT NULL,
  product_id VARCHAR(50) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS failed_events (
  id SERIAL PRIMARY KEY,
  event_id VARCHAR(100) NULL,
  product_id VARCHAR(50) NULL,
  event_type VARCHAR(20) NULL,
  raw_payload TEXT NOT NULL,
  error_reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
