-- Migration : réservations d'appels (1 h) payées via la gateway
CREATE TABLE IF NOT EXISTS appels (
  order_id    TEXT PRIMARY KEY,
  appel       TEXT NOT NULL,          -- identifiant du type d'appel (voir functions/_appels.js)
  creneau     TEXT NOT NULL,          -- "AAAA-MM-JJ HH", heure de Paris
  amount      REAL NOT NULL,
  nom         TEXT NOT NULL,
  email       TEXT NOT NULL,
  telephone   TEXT,
  format      TEXT NOT NULL,          -- Visio | Téléphone
  message     TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | expire | paid | conflit | annule
  payment_id  TEXT UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  expire_at   TEXT NOT NULL,
  paid_at     TEXT
);
-- Un créneau ne peut être retenu ou payé qu'une fois
CREATE UNIQUE INDEX IF NOT EXISTS idx_appels_creneau_actif ON appels(creneau) WHERE status IN ('pending','paid');
CREATE INDEX IF NOT EXISTS idx_appels_status ON appels(status);
