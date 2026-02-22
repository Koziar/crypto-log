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
  fee_value: string;
  fee_currency: string;
  notes: string;
  /** Destination address when available from source (e.g. Bittrex Address, parsed from Coinbase Send notes). */
  to_address?: string;
  /** Memo/destination tag when present (e.g. Bittrex Memo/Tag). Stored in master sheet, not shown in UI. */
  memo_tag?: string;
  /** Operation status when present (e.g. Ledger Live Status: Confirmed, Pending). Stored in master sheet, not shown in UI. */
  status?: string;
}
