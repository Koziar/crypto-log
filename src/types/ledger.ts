export interface LedgerRow {
  timestamp: string;
  source: string;
  /** Exchange/internal transaction ID (e.g. Coinbase API). */
  exchange_tx_id?: string;
  /** On-chain transaction hash (e.g. for blockchain explorers). */
  blockchain_tx_id?: string;
  /** @deprecated Use exchange_tx_id / blockchain_tx_id. Kept for old CSV compat. */
  source_tx_id?: string;
  type: string;
  asset: string;
  quantity: string;
  price_currency: string;
  price_per_unit: string;
  total_value: string;
  total_value_currency: string;
  /** Total value in DKK (historical FX conversion). Filled by fill-dkk-values.js. */
  total_value_dkk?: string;
  fee_value: string;
  fee_currency: string;
  /** Fee in DKK (historical FX conversion). Filled by fill-dkk-values.js. */
  fee_dkk?: string;
  notes: string;
  /** Destination address(es); pipe-separated when multiple. Prefer over legacy to_address. */
  to_addresses?: string;
  /** Source address(es); pipe-separated when multiple. */
  from_addresses?: string;
  /** @deprecated Use to_addresses. Kept for backward compat with older CSV. */
  to_address?: string;
  /** Memo/destination tag when present (e.g. Bittrex Memo/Tag). Stored in master sheet, not shown in UI. */
  memo_tag?: string;
  /** Operation status when present (e.g. Ledger Live Status: Confirmed, Pending). Stored in master sheet, not shown in UI. */
  status?: string;
  /** Stable UUID v4 identifying this row. Assigned by match-transfers.js. */
  row_id?: string;
  /** row_id of the counterpart row if this is a matched self-transfer. Empty if unmatched. */
  matched_row_id?: string;
}
