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
| **fee_value** | Fee amount. |
| **fee_currency** | Fee currency (e.g. `USD`). |
| **notes** | Human-readable note or export description. |
| **to_address** | Destination address when present in the source (e.g. Bittrex/Binance `Address`, or parsed from Coinbase Send notes). Empty when not available. |
| **memo_tag** | Memo or destination tag. **Only Bittrex (Transaction History)** provides this; from column `Memo/Tag`. Other sources leave it empty. Stored in the sheet but not shown in the UI. |
| **status** | Operation status (e.g. Confirmed, Pending). **Ledger Live and Binance** provide this; from column `Status`. Other sources leave it empty. Stored in the sheet but not shown in the UI. |

### Source-specific columns (who fills what)

Some columns are only populated by certain exports; others leave them empty:

| Column | Populated by | Empty for |
|--------|----------------|-----------|
| **memo_tag** | Bittrex Transaction History (`Memo/Tag`) | Coinbase, Bittrex Order History, Ledger Live, Binance |
| **status** | Ledger Live and Binance (`Status`) | Coinbase, Bittrex (both CSVs) |
| **to_address** | Bittrex Transaction History (`Address`, except placeholder `SWAP-FROM`); Coinbase Send (parsed from `Notes`); Binance crypto deposit/withdraw (`Address`) | Bittrex Order History, Ledger Live, Binance spot/convert/fiat histories |

## Why two ID columns?

- **Exchange TX ID** comes from the exchange (e.g. Coinbase `ID`). It is the right id for that exchange’s API and support.
- **Blockchain TX ID** is the on-chain transaction hash (e.g. from Bittrex `TxId` for deposits/withdrawals). It is the right id for blockchain explorers and chain APIs.

They are different kinds of identifiers, so the master sheet keeps them in separate columns.

## How each source fills the IDs

| Source   | exchange_tx_id      | blockchain_tx_id   |
|----------|----------------------|---------------------|
| Coinbase | From export `ID`     | Empty               |
| Bittrex  | Empty                | From export `TxId`  |

Other sources can be added in the same way: put the exchange’s own id in `exchange_tx_id` and the on-chain hash (if any) in `blockchain_tx_id`.

## Regenerating the master sheet

Scripts read from `exchanges-logs/<Source>/` and write or merge into `public/master-sheet.csv`. Run from the **app** directory:

```bash
cd app

# 1) Rebuild from Coinbase export (overwrites master-sheet)
node scripts/normalize-coinbase.js

# 2) Merge in Bittrex (dedupes by source + exchange_tx_id + blockchain_tx_id, sorts by timestamp)
node scripts/normalize-bittrex.js
```

- **Coinbase:** Reads the Coinbase CSV path configured in the script, normalizes all rows, **overwrites** `public/master-sheet.csv`, and sorts by timestamp.
- **Bittrex:** Reads the Bittrex CSV, normalizes rows, **merges** into the existing master-sheet (adds only rows whose `source:exchange_tx_id:blockchain_tx_id` is not already present), then sorts the whole file by timestamp.

After adding or updating exchange exports, run the relevant script(s) and copy or commit the updated `public/master-sheet.csv` as needed.

## App behaviour

- The UI table shows **Exchange TX ID** and **Blockchain TX ID** (truncated, full value in tooltip).
- Old CSVs that still have a single `source_tx_id` column are supported: the app shows Coinbase’s id under Exchange TX ID and Bittrex’s id under Blockchain TX ID when the new columns are missing.

## File location

- **Path:** `app/public/master-sheet.csv`
- The app loads it at runtime via `fetch("/master-sheet.csv")`, so it must be under `public/` (or otherwise served at that URL).
