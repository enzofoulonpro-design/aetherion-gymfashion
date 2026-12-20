-- Migration : table des commandes pour le paiement via gateway
CREATE TABLE IF NOT EXISTS orders (
  order_id    TEXT PRIMARY KEY,
  articles    TEXT NOT NULL,          -- IDs séparés par des virgules (ex: "H1,H2")
  amount      REAL NOT NULL,          -- montant total en EUR
  currency    TEXT NOT NULL DEFAULT 'EUR',
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | paid
  payment_id  TEXT UNIQUE,            -- ID de paiement gateway (idempotence)
  email       TEXT,                   -- e-mail du client (renseigné au callback si disponible)
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_payment_id ON orders(payment_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
