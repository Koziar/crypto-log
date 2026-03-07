# Suspicious transactions / transactions to verify

Transactions needing manual review or clarification. Update status as you verify.

**Legend:** ⬜ = unchecked | ✅ = resolved/verified OK | ⚠️ = needs adjustment

---

## Checklist (numbered for reference)

### 1. Failed transaction still in ledger

| exchange_tx_id | Date | Type | Asset | Amount | Issue | Status |
|----------------|------|------|-------|--------|-------|--------|
| Binance f98619ec... | 2019-11-27 | receive | EUR | 250 | Status: Failed – deposit did not complete; should not affect tax | ✅ |

**Resolution:** Binance normalizer now skips rows with `Status = Failed` at ingestion. Failed rows are also purged from the master-sheet when re-running `normalize:binance`.

---

### 2. Zero-value transactions (Ledger Live)

| row_id / exchange_tx_id | Date | Type | Asset | Issue | Status |
|-------------------------|------|------|-------|-------|--------|
| 949219b2... | 2025-09-28 17:19 | send | USDT | Quantity -0 (no amount sent) | ✅ |
| 337759db... | 2025-09-28 18:57 | send | USDT | Quantity -0 (no amount sent) | ✅ |

**Resolution:** Ledger normalizer now skips OUT/FEES rows with Operation Amount 0 at ingestion. These were 0-value ERC-20 Transfer events (e.g. phishing tx dust); non-taxable. Existing zero-value Ledger send/fee rows are purged when re-running `normalize:ledger`.

---

### 3. Duplicate BTC sends (possible double-count)

| exchange_tx_id | Date | Amount (BTC) | Issue | Status |
|----------------|------|--------------|-------|--------|
| 5ff1d224... | 2021-01-03 15:18 | -0.01906129 | Two ~0.019 BTC sends within 9 hours | ✅ |
| 5ff10291... | 2021-01-04 00:32 | -0.0190613 | Same as above | ✅ |

**Resolution:** These were Pro Deposits (Consumer→Pro transfers), not sales. Now paired via `normalize-coinbase-pro` + `match-transfers`. Actual taxable sells are in Pro fills.

---

### 4. Unmatched USDC flow (same day, same amount)

| exchange_tx_id | Date | Type | Amount (USDC) | Issue | Status |
|----------------|------|------|---------------|-------|--------|
| 5ff1e50d... | 2021-01-03 16:38 | receive | +1281.93 | Same-day receive + send | ✅ |
| 5ff1e8bb... | 2021-01-03 16:54 | send | -1281.93 | Pro Withdrawal / Pro Deposit | ✅ |

**Resolution:** Consumer Pro Withdrawal (receive) and Pro Deposit (send) now paired with Coinbase Pro account withdrawal/deposit via `match-transfers`. Internal transfers, non-taxable.

---

### 5. Missing price/value – rewards

| Asset | Date(s) | Issue | Status |
|-------|---------|-------|--------|
| USUAL | 2024-11-16 to 19 | ~1.68 USUAL; no price_per_unit, total_value, total_value_dkk | ⬜ |
| YFED | 2025-08-04 | Receive 0.00001; price 0, total 0 (dust airdrop) | ⬜ |
| ETHW | 2022-09-17 | Receive +0.00000001; no value (ETHPoW fork dust) | ⬜ |

**Action:** Add historical prices for USUAL if needed for reporting; YFED/ETHW may be negligible.

---

### 6. Negative fees on Coinbase convert_out

| Date | Assets | Issue | Status |
|------|--------|-------|--------|
| 2024-11 | ALEO, NEAR, XLM, COMP, GRT, UNI, MATIC | fee_value negative (e.g. -0.09 USD) | ⬜ |
| 2025-01 | FORTH | fee_value negative | ⬜ |

**Action:** Verify if rebate or parsing quirk; check Coinbase export.

---

### 7. Small Assets Exchange (Binance)

| Date | Operation | Issue | Status |
|------|-----------|-------|--------|
| 2021-05-05 | USDT→BNB, BAT→BNB | "Small Assets Exchange BNB" – dust converted to BNB | ⬜ |

**Action:** Confirm tax treatment (disposal + acquisition).

---

### 8. BNB Launchpool – timing and matching

| Date | Operation | Amount | Issue | Status |
|------|------------|--------|-------|--------|
| 2024-11-15 23:59 | convert_out BNB | -0.1608 | 3-day gap before return | ⬜ |
| 2024-11-19 01:25 | convert_in BNB | +0.1608 | Launchpool redemption | ⬜ |

**Action:** Clarify tax treatment (lock vs taxable events).

---

### 9. Dust / near-zero amounts

| Source | Date | Asset | Amount | Issue | Status |
|--------|------|-------|--------|-------|--------|
| Bittrex | 2025-04-11 | ETHW | -0.00000001 | Dust withdrawal | ⬜ |
| Bittrex | 2025-04-11 | ETH | -0.00000001 | Dust withdrawal | ⬜ |
| Bittrex | 2025-04-11 | ADA | -0.05726571 | ~0.04 USD | ⬜ |
| Bittrex | 2025-04-11 | UBT | -341.78 | Leftover from 2021 trade | ⬜ |

**Action:** Exclude as dust or consolidate if needed.

---

### 10. 1inch router address

| Date | Operation | Address | Issue | Status |
|------|------------|---------|-------|--------|
| 2024-03-15 | send ETH, receive USDT | 0x1111...582 | Same tx: swap via 1inch router | ✅ |

**Action:** Resolved – both legs correctly valued as taxable swap (convert_out/convert_in semantics). No changes needed.

---

### 11. Fiat sends without clear counterpart

| Date | Asset | Amount | Issue | Status |
|------|-------|--------|-------|--------|
| 2021-01-22 | EUR | -330, -379.99 | Withdrawals to bank | ⬜ |
| 2025-09-29 | EUR | -3856.66 | Binance fiat withdraw | ⬜ |
| 2025-10-01 | EUR | -17908.80 | Binance fiat withdraw | ⬜ |

**Action:** Ensure not double-counted; match to real-world movements.

---

## Resolved / fixed (reference)

### Sell total_value (Coinbase) – gross vs net

**Fixed in:** `scripts/normalize-coinbase.js` (2025-02)

For Sells, `total_value` now uses Subtotal (gross) not Total (net). Example 2017-12-09: total_value = 131.07 (was 127.55), fee = 3.52.

### Pro Deposit / Pro Withdrawal

**Resolved in:** `scripts/normalize-coinbase-pro.js` (2025-02)

Consumer Pro Deposit/Pro Withdrawal now paired with Coinbase Pro account deposit/withdrawal. Taxable events come from Pro fills.

---

## How to update

1. Set status to ⬜, ✅, or ⚠️ as you review.
2. Add notes under **Action** when resolved.
3. Add new items using the next number (12, 13, …).
