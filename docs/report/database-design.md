# 5. Database Design

![ERD](../diagrams/erd.png)

Editable source: `docs/diagrams/erd.drawio` · SQL schema: `database/schema.sql`

The database is **SQLite**, used by the web service only. The mobile app never accesses it
directly. Four tables store users, wallet balances, completed transactions, and a copy of the
NBP exchange rates.

## 5.1. Data type conventions

| Data | Stored as | Example | Reason |
|---|---|---|---|
| Money | `INTEGER`, minor units (grosze, cents) | 12.50 PLN → `1250` | Integers have no floating-point rounding errors (N9) |
| Exchange rate | `INTEGER`, rate × 10 000 | 4.3012 → `43012` | NBP publishes rates with 4 decimal places; exact storage |
| Date / time | `TEXT`, ISO 8601, UTC | `2026-11-18T14:05:00Z` | SQLite has no date type; ISO text sorts correctly |
| Currency | `TEXT`, ISO 4217 code | `EUR` | Standard 3-letter code, same as NBP |
| Request ID | `TEXT`, UUID v4 | `3f2b…-9c1a` | Created on the phone before the first attempt |

In the class diagram, `rate: decimal(4)` is the logical type; in the database it is stored as
`rate_x10000 INTEGER`.

## 5.2. Tables

### users
| Column | Type | Key | Constraints | Description |
|---|---|---|---|---|
| id | INTEGER | PK | auto increment | User identifier |
| email | TEXT | UQ | NOT NULL | Login, unique across the system |
| password_hash | TEXT | | NOT NULL | bcrypt hash; the password itself is never stored |
| created_at | TEXT | | NOT NULL | Registration time |

### wallet_balances
| Column | Type | Key | Constraints | Description |
|---|---|---|---|---|
| id | INTEGER | PK | auto increment | Row identifier |
| user_id | INTEGER | FK → users.id | NOT NULL, ON DELETE CASCADE | Owner of the balance |
| currency_code | TEXT | | NOT NULL, length = 3 | Currency, e.g. PLN, EUR |
| amount_minor | INTEGER | | NOT NULL, DEFAULT 0, **≥ 0** | Balance in minor units |
| updated_at | TEXT | | NOT NULL | Time of last change |
| (user_id, currency_code) | | UQ | | One balance row per currency per user |

### transactions
| Column | Type | Key | Constraints | Description |
|---|---|---|---|---|
| id | INTEGER | PK | auto increment | Transaction identifier |
| user_id | INTEGER | FK → users.id | NOT NULL, ON DELETE CASCADE | Who made the operation |
| request_id | TEXT | | NOT NULL | UUID sent by the phone |
| type | TEXT | | IN ('TOP_UP', 'BUY', 'SELL') | Kind of operation |
| currency_code | TEXT | | NULL only for TOP_UP | Foreign currency bought or sold |
| foreign_amount_minor | INTEGER | | NULL only for TOP_UP, > 0 | Amount of foreign currency |
| pln_amount_minor | INTEGER | | NOT NULL, > 0 | PLN paid, received or added |
| rate_x10000 | INTEGER | | NULL only for TOP_UP, > 0 | Rate used (snapshot) |
| rate_date | TEXT | | NULL only for TOP_UP | Date of the NBP table used |
| created_at | TEXT | | NOT NULL | Time the operation was committed |
| (user_id, request_id) | | UQ | | **Duplicate-request protection** |

An additional CHECK constraint enforces that a TOP_UP has no exchange fields and that a BUY or
SELL has all of them. An index on `(user_id, created_at)` speeds up the history screen.

### exchange_rates
| Column | Type | Key | Constraints | Description |
|---|---|---|---|---|
| currency_code | TEXT | PK (part 1) | length = 3 | Currency |
| effective_date | TEXT | PK (part 2) | | Date of the NBP table |
| table_number | TEXT | | NOT NULL | NBP table number, e.g. 223/A/NBP/2026 |
| mid_rate_x10000 | INTEGER | | NOT NULL, > 0 | Average rate × 10 000 |
| fetched_at | TEXT | | NOT NULL | When the service obtained it from NBP |

## 5.3. Relationships

| Relationship | Cardinality | Meaning |
|---|---|---|
| users → wallet_balances | 1 : 0..* | A user has a balance row for each currency they hold |
| users → transactions | 1 : 0..* | A user makes any number of operations |

`exchange_rates` is intentionally **not** linked to `transactions` by a foreign key. Each
transaction stores its own copy of the rate and table date (a snapshot), so the history
always shows the rate that was actually used, even if stored rates are later refreshed or
removed.

## 5.4. How the design supports consistency

| Requirement | Database mechanism |
|---|---|
| N5 Duplicate protection | `UNIQUE (user_id, request_id)` – a repeated request cannot create a second row |
| N6 Atomic operations | Balance updates and the transaction insert run in one SQLite transaction |
| N7 Balance integrity | `CHECK (amount_minor >= 0)` – the database rejects any update that would make a balance negative |
| N9 Monetary precision | Integer minor units and scaled integer rates |
| N14 NBP unavailable | Stored rates in `exchange_rates` are returned with their date |
| Data validity | CHECK constraints on transaction type and on fields required per type |

The schema was tested by inserting valid rows and attempting nine kinds of invalid data
(duplicate email, duplicate request ID, negative balance, duplicate currency row, unknown type,
BUY without rate, TOP_UP with currency, balance for a non-existent user, duplicate daily rate).
All invalid inserts were rejected by the database.
