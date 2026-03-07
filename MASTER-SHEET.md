# Master sheet (normalized ledger)

The file **`public/master-sheet.csv`** is the single normalized ledger of all crypto transactions used for the app and for SKAT (Danish tax) reporting. It is generated from exchange exports by the scripts in `scripts/`.

## Schema

| Column | Description |
|--------|-------------|
| **timestamp** | Transaction time (Copenhagen timezone, ISO 8601). |
| **source** | Exchange or origin: `Coinbase`, `Bittrex`, etc. |
| **exchange_tx_id** | **Exchange/internal transaction ID.** Use for the exchange’s own API (e.g. Coinbase API) to fetch or reference the transaction. Empty for sources that only provide an on-chain id. |
| **blockchain_tx_id** | **On-chain transaction hash.** Use for blockchain explorers or chain APIs (e.g. blockstream.info, etherscan.io) to look up the transaction. Empty for trades that don’t have a chain tx (e.g. in-exchange buy/sell). |
| **type** | Normalized type: `buy`, `sell`, `send`, `receive`, `convert_in`, `convert_out`, `staking_income`, `reward`, `other`. |
| **asset** | Asset symbol (e.g. `BTC`, `ETH`, `USD`, `EUR`). |
| **quantity** | Signed amount; negative for outflows (sell, send). |
| **price_currency** | Currency for price (e.g. `USD`). |
| **price_per_unit** | Price per unit of the asset at transaction time. |
| **total_value** | Total value in `price_currency` (signed). |
| **total_value_currency** | Same as `price_currency` in practice. |
| **total_value_dkk** | Total value in DKK (historical FX conversion). Filled by `fill-dkk-values.js`. |
| **fee_value** | Fee amount. |
| **fee_currency** | Fee currency (e.g. `USD`, `EUR`, `BNB`). |
| **fee_dkk** | Fee amount in DKK (historical FX conversion). Filled by `fill-dkk-values.js`. |
| **notes** | Human-readable note or export description. |
| **to_addresses** | Destination address(es); pipe-separated when multiple. Filled by Bittrex/Binance/Coinbase when available; Ledger rows use `ledgerlive-operation-details.json` when present. |
| **from_addresses** | Source address(es); pipe-separated when multiple. Ledger rows use `ledgerlive-operation-details.json` when present; other sources leave empty. |
| **memo_tag** | Memo or destination tag. **Only Bittrex (Transaction History)** provides this; from column `Memo/Tag`. Other sources leave it empty. Stored in the sheet but not shown in the UI. |
| **status** | Operation status (e.g. Confirmed, Pending). **Ledger Live and Binance** provide this; from column `Status`. Other sources leave it empty. Stored in the sheet but not shown in the UI. |
| **row_id** | Stable UUID v4 assigned to every row. Once assigned, never changes. Used to uniquely identify rows for transfer matching. |
| **matched_row_id** | The `row_id` of the counterpart row when this row is part of a matched self-transfer (e.g. a Ledger send paired with a Binance receive). Empty if unmatched. Recomputed on each run of `match-transfers.js`. |

### Source-specific columns (who fills what)

Some columns are only populated by certain exports; others leave them empty:

| Column | Populated by | Empty for |
|--------|----------------|-----------|
| **memo_tag** | Bittrex Transaction History (`Memo/Tag`) | Coinbase, Bittrex Order History, Ledger Live, Binance |
| **status** | Ledger Live and Binance (`Status`) | Coinbase, Bittrex (both CSVs) |
| **to_addresses** | Bittrex Transaction History (`Address`, except `SWAP-FROM`); Coinbase Send (parsed from `Notes`); Binance crypto deposit/withdraw (`Address`); Ledger via `ledgerlive-operation-details.json` | Bittrex Order History, Ledger (when no details), Binance spot/convert/fiat |
| **from_addresses** | Ledger via `ledgerlive-operation-details.json` only | All other sources |

## Why two ID columns?

- **Exchange TX ID** comes from the exchange (e.g. Coinbase `ID`). It is the right id for that exchange’s API and support.
- **Blockchain TX ID** is the on-chain transaction hash (e.g. from Bittrex `TxId` for deposits/withdrawals). It is the right id for blockchain explorers and chain APIs.

They are different kinds of identifiers, so the master sheet keeps them in separate columns.

## How each source fills the IDs

| Source       | exchange_tx_id                          | blockchain_tx_id   |
|--------------|------------------------------------------|---------------------|
| Coinbase     | From export `ID`                         | Empty               |
| Coinbase Pro | `coinbase-pro-{trade_id}-out/in` or `coinbase-pro-transfer-{transfer_id}` | Empty               |
| Bittrex      | Empty                                    | From export `TxId`  |

Other sources can be added in the same way: put the exchange’s own id in `exchange_tx_id` and the on-chain hash (if any) in `blockchain_tx_id`.

## Regenerating the master sheet

Scripts read from `exchanges-logs/<Source>/` and write or merge into `public/master-sheet.csv`. Run from the **app** directory:

```bash
cd app

# 1) Rebuild from Coinbase export (overwrites master-sheet)
npm run normalize:coinbase

# 2) Merge in Coinbase Pro (fills + account) – dedupes, sorts
npm run normalize:coinbase-pro

# 3) Merge in Bittrex (dedupes by source + exchange_tx_id + blockchain_tx_id, sorts by timestamp)
npm run normalize:bittrex
```

- **Coinbase:** Reads the Coinbase CSV path configured in the script, normalizes all rows, **overwrites** `public/master-sheet.csv`, and sorts by timestamp.
- **Coinbase Pro:** Reads `*fills*.csv` and `*account*.csv` from `exchanges-logs/Coinbase/`, emits trades (convert_out/convert_in) and transfer legs (send/receive). **Merges** into the existing master-sheet. Source `Coinbase Pro` pairs with Consumer `Coinbase` Pro Deposit/Pro Withdrawal via `match-transfers` (internal transfers, non-taxable).
- **Bittrex:** Reads the Bittrex CSV, normalizes rows, **merges** into the existing master-sheet (adds only rows whose `source:exchange_tx_id:blockchain_tx_id` is not already present), then sorts the whole file by timestamp.

After adding or updating exchange exports, run the relevant script(s) and copy or commit the updated `public/master-sheet.csv` as needed.

## App behaviour

- The UI table shows **Exchange TX ID** and **Blockchain TX ID** (truncated, full value in tooltip).
- Old CSVs that still have a single `source_tx_id` column are supported: the app shows Coinbase’s id under Exchange TX ID and Bittrex’s id under Blockchain TX ID when the new columns are missing.

## Self-transfer matching (`match-transfers.js`)

Many transactions represent crypto moving between the user's own accounts (e.g. Ledger → Binance). These are **not taxable events** under Danish tax law. The script `scripts/match-transfers.js` identifies and pairs them.

### How it works

Three passes run in priority order. Once a row is paired in an earlier pass it is excluded from later ones.

| Pass | Signal | Confidence |
|------|--------|------------|
| **1** | Same non-empty `blockchain_tx_id` across two sources, one `send` + one `receive`, same `asset` | Highest (deterministic) |
| **2** | Same `to_addresses` (first address) on both sides, same `asset`, receive within 30 min of send, amounts compatible (≤ 8% fee) | High |
| **3** | Same `asset`, different source, receive within 10 min of send (30 s clock-skew tolerance), amounts compatible | Medium (heuristic) |

### Safeguards

- Same-source rows are never paired.
- Fiat assets (EUR, USD, etc.) are excluded.
- Dust amounts (< 0.000001) are excluded.
- Each row gets at most one match (one-to-one).
- Only `send` ↔ `receive` pairs; never same-type.
- Amount reconciliation accounts for network fees (up to 8% for moderate amounts, 2% for amounts ≥ 1000).

### Running

```bash
cd app
npm run match-transfers
```

`row_id` is assigned once and preserved across runs. `matched_row_id` is recomputed from scratch every time.

## Filling missing prices (`fill-missing-prices.js`)

Some sources (e.g. Bittrex Transaction History) do not include USD values. After running `match-transfers`, rows that still lack `total_value` can be filled using historical price data.

### How it works

- Reads `master-sheet.csv`, finds rows with empty `total_value` or `price_per_unit` (excluding fiat assets).
- Fetches historical daily close price from **Binance** (free, no API key) for the transaction date.
- Falls back to **CoinGecko** for assets not listed on Binance (CoinGecko free tier limits historical to last 365 days).
- Stablecoins (USDT, USDC, etc.) use price 1.
- Writes updated rows back to `master-sheet.csv`.

### Running

```bash
cd app
npm run fill-missing-prices
```

Run after `match-transfers` so paired rows get values from each other first; the script only fetches for rows still missing data. Uses ~550 ms delay between API requests to respect rate limits.

## Filling DKK values (`fill-dkk-values.js`)

For SKAT reporting, transactions need values in DKK. The script converts `total_value` to `total_value_dkk` and `fee_value` to `fee_dkk` using historical FX rates at the transaction date.

### How it works

- Reads `master-sheet.csv`, finds rows with non-empty `total_value` and `total_value_currency`.
- **Total value:** **Fiat/stablecoin** (USD, EUR, USDT, etc.): fetches `{currency}→DKK` from **Frankfurter** (free, no API key). **Crypto** (BTC, ETH, etc.): fetches crypto USD price via Binance/CoinGecko, then USD→DKK from Frankfurter. Writes `total_value_dkk` (signed) back to the master sheet.
- **Fees:** Same logic. For each row with non-empty `fee_value` and `fee_currency`, converts to DKK using Frankfurter (fiat/stablecoin) or Binance/CoinGecko + Frankfurter (crypto fees like BNB, BTC). Fees are always positive. Writes `fee_dkk` back to the master sheet.

### Running

```bash
cd app
npm run fill-dkk-values
```

Run after `fill-missing-prices` so `total_value` is populated first. Uses ~400 ms delay between API requests.

## File location

- **Path:** `app/public/master-sheet.csv`
- The app loads it at runtime via `fetch("/master-sheet.csv")`, so it must be under `public/` (or otherwise served at that URL).

## Suspicious transactions

See **`app/SUSPICIOUS-TRANSACTIONS.md`** for a log of transactions that need manual verification (e.g. not visible in exchange UI, failed status, possible duplicates, missing values). Update that file as you review items.
