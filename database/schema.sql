-- Mobile Currency Exchange System – database schema (SQLite)
-- Money is stored as INTEGER in minor units (grosze, cents): 12.50 PLN = 1250.
-- Exchange rates are stored as INTEGER multiplied by 10 000: 4.3012 = 43012.
-- Dates and times are stored as ISO 8601 text in UTC, e.g. '2026-11-18T14:05:00Z'.

PRAGMA foreign_keys = ON;

-- Registered user accounts
CREATE TABLE users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT    NOT NULL UNIQUE,
    password_hash   TEXT    NOT NULL,
    created_at      TEXT    NOT NULL
);

-- Balance of one currency for one user
CREATE TABLE wallet_balances (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    currency_code   TEXT    NOT NULL CHECK (length(currency_code) = 3),
    amount_minor    INTEGER NOT NULL DEFAULT 0 CHECK (amount_minor >= 0),
    updated_at      TEXT    NOT NULL,
    UNIQUE (user_id, currency_code)
);

-- One completed operation: top-up, buy or sell
CREATE TABLE transactions (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id               INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id            TEXT    NOT NULL,
    type                  TEXT    NOT NULL CHECK (type IN ('TOP_UP', 'BUY', 'SELL')),
    currency_code         TEXT    CHECK (currency_code IS NULL OR length(currency_code) = 3),
    foreign_amount_minor  INTEGER CHECK (foreign_amount_minor IS NULL OR foreign_amount_minor > 0),
    pln_amount_minor      INTEGER NOT NULL CHECK (pln_amount_minor > 0),
    rate_x10000           INTEGER CHECK (rate_x10000 IS NULL OR rate_x10000 > 0),
    rate_date             TEXT,
    created_at            TEXT    NOT NULL,
    -- the same request repeated by the same user can be stored only once
    UNIQUE (user_id, request_id),
    -- a top-up has no foreign currency, a buy or sell must have all exchange fields
    CHECK (
        (type = 'TOP_UP' AND currency_code IS NULL AND foreign_amount_minor IS NULL
                         AND rate_x10000 IS NULL AND rate_date IS NULL)
        OR
        (type IN ('BUY', 'SELL') AND currency_code IS NOT NULL
                         AND foreign_amount_minor IS NOT NULL
                         AND rate_x10000 IS NOT NULL AND rate_date IS NOT NULL)
    )
);

CREATE INDEX idx_transactions_user_created ON transactions (user_id, created_at);

-- Copy of NBP table A average rates (current and historical)
CREATE TABLE exchange_rates (
    currency_code   TEXT    NOT NULL CHECK (length(currency_code) = 3),
    effective_date  TEXT    NOT NULL,
    table_number    TEXT    NOT NULL,
    mid_rate_x10000 INTEGER NOT NULL CHECK (mid_rate_x10000 > 0),
    fetched_at      TEXT    NOT NULL,
    PRIMARY KEY (currency_code, effective_date)
);
