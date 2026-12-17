-- Local order identity and durable idempotence shared by direct and relay webhooks.
CREATE TABLE IF NOT EXISTS payment_orders (
  order_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  price_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  session_id TEXT UNIQUE,
  subscription_id TEXT,
  payment_intent_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_orders_subscription ON payment_orders(subscription_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_payment_intent ON payment_orders(payment_intent_id);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_refunds (
  refund_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
