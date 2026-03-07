# Crypto Log — Danish SKAT tax reporting

A single place to collect, normalize, and view your cryptocurrency transactions so you can report them correctly to **SKAT** (Danish Tax Agency). Everything lives in this app: raw exchange exports, normalization scripts, and the master ledger that feeds the web UI.

---

## Why this exists

In Denmark, cryptocurrency is taxable. You must:

- **Report gains and losses** when you buy, sell, or exchange crypto (SKAT treats this as “speculation”).
- **Use FIFO** (First In, First Out) to work out cost basis when you dispose of an asset.
- **Report gains and losses separately** — SKAT does not allow netting; total gains and total losses go in different boxes.
- **Keep full records** — SKAT can ask for documentation of all transactions.

Exchange exports (Coinbase, Bittrex, etc.) all look different and are in UTC. This project:

1. **Normalizes** every export into one schema.
2. **Stores** everything in a single **master sheet** (one source of truth).
3. **Uses Copenhagen time** for every timestamp (for consistent Danish tax-year and reporting).
4. **Exposes** the ledger in a simple web UI so you can review and filter before doing FIFO and filling in SKAT.

Transfers between your own accounts (e.g. Coinbase → Binance) are not taxable; the master sheet is the basis for later marking or excluding those when you compute gains/losses.

---

## How it works

### 1. Raw data: `exchanges-logs/`

Put your **export CSVs** from each exchange here, in a folder per exchange:

- `exchanges-logs/Coinbase/` — Coinbase transaction exports (CSV).
- `exchanges-logs/Bittrex/` — Bittrex transaction history (CSV). *Bittrex closed down (liquidation); historical exports only — see that folder's README.*
- `exchanges-logs/Ledger Crypto Wallet/` — Ledger Live operations export (CSV).
- `exchanges-logs/Binance/` — Binance exports (XLSX).

Add more folders (e.g. `Binance/`) when you have more sources. Do not edit these files by hand; they are the raw evidence.

### 2. Normalization scripts: `scripts/`

Scripts read from `exchanges-logs/` and write (or merge) into **one** master sheet.

- **`scripts/normalize-coinbase.js`** — Reads the Coinbase CSV, maps transaction types (buy, sell, send, receive, reward, staking_income, convert, etc.) to a canonical set, converts timestamps to **Copenhagen time**, and writes `public/master-sheet.csv`. Converts are expanded into `convert_out` + `convert_in` rows.
- **`scripts/normalize-bittrex.js`** — Reads the Bittrex CSV, maps DEPOSIT → receive, WITHDRAWAL → send, same Copenhagen time and schema, then **merges** new rows into `public/master-sheet.csv` (dedupes by source + transaction ID, sorts by timestamp).
- **`scripts/normalize-bittrex-orders.js`** — Reads Bittrex Order History CSV(s), maps trades to convert_out + convert_in, merges into the master sheet.
- **`scripts/normalize-ledger.js`** — Reads Ledger Live operations CSV(s) from `Ledger Crypto Wallet/`, maps IN → receive, OUT → send, FEES → fee, uses Operation Hash as blockchain_tx_id and countervalue when present; **merges** into `public/master-sheet.csv`.
- **`scripts/normalize-binance.js`** — Reads Binance XLSX exports from `Binance/` (spot trades, convert history, account transaction history, crypto deposit/withdraw, fiat histories), maps them into the canonical schema, interprets export times as `UTC+1`, and **merges** into `public/master-sheet.csv`.

Shared helper:

- **`scripts/lib/timestamp.js`** — Converts UTC (or timezone-less) timestamps to **Copenhagen (Europe/Copenhagen)** and returns ISO-style strings with offset (e.g. `2025-01-04T00:32:33+01:00`). Ensures hour is never `24` (invalid in ISO 8601) so the UI never shows “Invalid Date”.

All timestamps in the master sheet are therefore **Copenhagen time**, suitable for Danish tax-year and reporting.

### 3. Master sheet: `public/master-sheet.csv`

Single CSV used by the web app. Columns:

| Column | Meaning |
|--------|--------|
| `timestamp` | When the transaction happened (Copenhagen time, ISO with offset). |
| `source` | Exchange name (e.g. Coinbase, Bittrex). |
| `source_tx_id` | Exchange’s own transaction ID (for dedupe and audit). |
| `type` | Normalized type: buy, sell, send, receive, reward, staking_income, convert_out, convert_in, etc. |
| `asset` | Ticker (BTC, ETH, ADA, USDC, etc.). |
| `quantity` | Signed amount (+ receive, − send). |
| `price_currency` | Currency of the unit price (usually USD). |
| `price_per_unit` | Price per unit in that currency. |
| `total_value` | Total value of the leg (e.g. in USD). |
| `total_value_currency` | Currency of `total_value`. |
| `total_value_dkk` | Total value in DKK (filled by `fill-dkk-values.js`). |
| `fee_value` | Fee amount. |
| `fee_currency` | Currency of the fee. |
| `fee_dkk` | Fee in DKK (filled by `fill-dkk-values.js`). |
| `notes` | Original description or note. |

Some columns are only populated by certain sources: **memo_tag** comes from Bittrex Transaction History (`Memo/Tag`); **status** comes from Ledger Live and Binance exports (`Status`). Other sources leave them empty. These columns are stored in the master sheet but not shown in the UI. See **MASTER-SHEET.md** for the full schema and a table of which source fills which column.

Exchanges that don’t provide prices (e.g. Bittrex in this setup) have `total_value` / `price_per_unit` as 0; you can later add a DKK/USD rate step to fill value in DKK for SKAT.

### 4. Web app: `src/`

React + TypeScript + Vite app that loads `public/master-sheet.csv` and shows a filterable table (by source, type, asset, year). Dates and numbers are formatted for Danish locale (da-DK). Use it to check that imports and merges look correct before you do FIFO and tax reporting.

---

## Project layout

```
app/
├── exchanges-logs/          # Raw export CSVs (Coinbase, Bittrex, …)
├── public/
│   └── master-sheet.csv    # Single normalized ledger (used by the UI)
├── scripts/
│   ├── lib/
│   │   └── timestamp.js    # UTC → Copenhagen time
│   ├── normalize-coinbase.js
│   ├── normalize-bittrex.js
│   ├── normalize-bittrex-orders.js
│   ├── normalize-ledger.js
│   └── normalize-binance.js
├── src/                    # Web app (React, Zustand, shadcn/ui)
└── package.json
```

---

## Commands

From the **app** directory:

| Command | Purpose |
|--------|--------|
| `npm install` | Install dependencies (including csv-parse, csv-stringify for scripts). |
| `npm run dev` | Start the web app dev server. |
| `npm run build` | Production build. |
| `npm run preview` | Preview the production build. |
| `npm run normalize:coinbase` | Re-run Coinbase normalization and overwrite `public/master-sheet.csv` with Coinbase-only data. |
| `npm run normalize:bittrex` | Re-run Bittrex normalization and **merge** new Bittrex rows into `public/master-sheet.csv` (existing rows are kept, sorted by timestamp). |
| `npm run normalize:bittrex-orders` | Merge Bittrex Order History (trades) into the master sheet. |
| `npm run normalize:ledger` | Merge Ledger Live operations into the master sheet. |
| `npm run normalize:binance` | Merge Binance XLSX exports into the master sheet. |
| `npm run match-transfers` | Match self-transfers across exchanges, propagate value between paired rows. |
| `npm run fill-missing-prices` | Fetch historical prices (Binance/CoinGecko) for rows missing total_value. |
| `npm run fill-dkk-values` | Convert total_value and fee_value to DKK using historical FX rates (Frankfurter API). |

**Typical workflow:**
Add or update a CSV in `exchanges-logs/<Exchange>/`, then run the corresponding `normalize:<exchange>` script. Run `match-transfers` to pair self-transfers and propagate value between them. Run `fill-missing-prices` to fetch historical prices for rows still missing total_value (e.g. Bittrex deposits/withdrawals). Run `fill-dkk-values` to convert all totals to DKK for SKAT. Then open the app and check the table.

---

## SKAT reporting (what you do with this)

The app and master sheet do **not** compute tax or FIFO. They give you:

- One list of all transactions in Copenhagen time.
- Consistent types and values so you can:
  - Mark or exclude **self-transfers** (same owner, different exchange).
  - Run **FIFO** (e.g. in a spreadsheet or a future script) to get gains/losses per disposal.
  - Convert amounts to **DKK** (e.g. using a date-based USD/DKK rate) if required.
  - Fill in **SKAT’s boxes** for total gains and total losses (and any other income from staking/rewards) on your tax return.

So: this project is the **ledger and tooling** for getting your crypto data SKAT-ready; the actual tax numbers and submission are your responsibility (or your accountant’s).

---

## Tech stack

- **App:** React 19, TypeScript, Vite, Zustand, shadcn/ui, Tailwind, PapaParse (CSV load).
- **Scripts:** Node (ESM), csv-parse, csv-stringify, `Intl` for Copenhagen time.
