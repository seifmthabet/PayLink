-- Mock billers schema (spec section 6.3). The database is disposable: when
-- schema_version in `meta` differs from the version in connection.ts, every
-- table is dropped and this file runs again.
--
-- Money is INTEGER piasters, never floating point. Timestamps are ISO 8601 UTC
-- strings with milliseconds. Business dates (YYYY-MM-DD) are Cairo dates.

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE bills (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  biller              TEXT NOT NULL CHECK (biller IN ('ELECTROCO','AQUACO','TOPUPNET','NETCO')),
  account_ref         TEXT NOT NULL,
  customer_name       TEXT,
  amount_due_piasters INTEGER NOT NULL CHECK (amount_due_piasters >= 0),
  due_date            TEXT,
  status              TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PAID','SUSPENDED')),
  UNIQUE (biller, account_ref)
);

CREATE TABLE payments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  biller            TEXT NOT NULL,
  reference         TEXT NOT NULL,
  account_ref       TEXT NOT NULL,
  amount_piasters   INTEGER NOT NULL CHECK (amount_piasters > 0),
  status            TEXT NOT NULL CHECK (status IN ('PAID','REFUSED','PENDING','FAILED')),
  error_code        TEXT,
  biller_reference  TEXT UNIQUE,
  request_hash      TEXT NOT NULL,
  api_version       TEXT,
  created_at        TEXT NOT NULL,
  completed_at      TEXT,
  business_date     TEXT,
  UNIQUE (biller, reference)
);
CREATE INDEX payments_settlement ON payments (biller, business_date, status);

CREATE TABLE behaviors (
  id                        INTEGER PRIMARY KEY AUTOINCREMENT,
  biller                    TEXT NOT NULL,
  operation                 TEXT,
  account_ref               TEXT,
  reference                 TEXT,
  delay_ms                  INTEGER,
  delay_mode                TEXT NOT NULL DEFAULT 'after' CHECK (delay_mode IN ('before','after')),
  fail_with                 TEXT,
  http_status               INTEGER,
  close_connection          INTEGER NOT NULL DEFAULT 0,
  callback_delay_ms         INTEGER,
  callback_status           TEXT CHECK (callback_status IN ('SUCCESS','FAILED')),
  callback_count            INTEGER,
  callback_before_response  INTEGER NOT NULL DEFAULT 0,
  no_callback               INTEGER NOT NULL DEFAULT 0,
  remaining                 INTEGER,
  block_event_loop_ms       INTEGER NOT NULL DEFAULT 0 CHECK (block_event_loop_ms BETWEEN 0 AND 10000),
  created_at                TEXT NOT NULL
);

CREATE TABLE callbacks (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id       INTEGER NOT NULL REFERENCES payments(id),
  delivery_id      TEXT NOT NULL,
  url              TEXT NOT NULL,
  body             TEXT NOT NULL,
  due_at           TEXT NOT NULL,
  attempts         INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENDING','SENT','FAILED')),
  claimed_at       TEXT,
  last_http_status INTEGER,
  last_error       TEXT,
  sent_at          TEXT
);
CREATE INDEX callbacks_due ON callbacks (status, due_at);

CREATE TABLE request_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL,
  request_id  TEXT NOT NULL,
  biller      TEXT NOT NULL,
  method      TEXT NOT NULL,
  path        TEXT NOT NULL,
  headers     TEXT,
  body        TEXT,
  status      INTEGER,
  response    TEXT,
  latency_ms  INTEGER,
  behavior_id INTEGER
);

CREATE TABLE nonces (
  key_id  TEXT NOT NULL,
  nonce   TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (key_id, nonce)
);

CREATE TABLE settlement_overrides (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  biller           TEXT NOT NULL,
  business_date    TEXT NOT NULL,
  mode             TEXT NOT NULL CHECK (mode IN ('ADD','REMOVE','REPLACE')),
  reference        TEXT NOT NULL,
  account_ref      TEXT,
  amount_piasters  INTEGER,
  status           TEXT,
  biller_reference TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE batches (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id       TEXT NOT NULL UNIQUE,
  file_name      TEXT,
  content        TEXT NOT NULL,
  received_at    TEXT NOT NULL,
  ready_at       TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('RECEIVED','PROCESSED')),
  result_content TEXT
);
