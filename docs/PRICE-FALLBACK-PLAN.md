# Price Fallback Plan: First-Available Price for Pre-Listing Airdrops

## Problem

Some rows have no price because:
1. **CoinGecko 365-day limit** – Free tier only returns historical data for the last 365 days.
2. **Pre-listing airdrops** – Token received (e.g. USUAL from Binance Launchpool) before it was tradable; no market existed on the receipt date.
3. **Delisted/illiquid** – Asset no longer trades; no current API has data for that date.

For case (2), the tax-sound approach is to use the **first available market price** once the asset becomes tradable as a proxy for FMV at receipt.

---

## Scope

### When to use first-available-price fallback

| Row type          | Direction | Fallback applicable? | Rationale                                                  |
|-------------------|-----------|----------------------|-------------------------------------------------------------|
| `reward`          | inflow    | Yes                  | Airdrop before listing – use first tradable price          |
| `staking_income`  | inflow    | Yes                  | Same as above                                              |
| `receive`         | inflow    | Yes                  | Could be airdrop/gift before listing                       |
| `convert_in`     | inflow    | Yes                  | Swap; we value the asset received                          |
| `buy`             | inflow    | No                   | Fiat spent = cost basis; price known from exchange         |
| `send`            | outflow   | No                   | Need FMV at disposal; "first after" doesn't apply           |
| `sell`            | outflow   | No                   | Exchange provides price                                    |
| `convert_out`     | outflow   | No                   | Swap; counterpart leg has price                            |

**Rule:** Use first-available-price fallback only for **inflow** types (`reward`, `staking_income`, `receive`, `convert_in`) when the exact-date price is null or zero.

### Out of scope (for now)

- **Outflow with no price** (e.g. send of delisted token) – would need "last known price before disposal". Defer.
- **Dust** – Quantities below `DUST_THRESHOLD` are already excluded from matching; we could skip fetch for negligible amounts. Optional.

---

## API Strategy

### 1. Add CryptoCompare

- **URL:** `https://min-api.cryptocompare.com/data/v2/histoday`
- **Params:** `fsym={ASSET}&tsym=USD&toTs={unixEndOfDay}&limit=1`
- **Pros:** No 365-day limit; no API key required; good coverage.
- **Cons:** May return `close: 0` when asset wasn't traded that day.

**Symbol handling:** Use asset symbol as-is (USUAL, BTC, etc.). CryptoCompare accepts common tickers. Add a small override map only if needed.

### 2. New API order

1. **Binance** – Best for pairs it lists; data from listing date.
2. **CryptoCompare** – Unlimited history; fills gaps Binance misses.
3. **CoinGecko** – Fallback; limited to last 365 days on free tier.

---

## Implementation

### A. `scripts/lib/price-api.js`

1. **Add `fetchCryptoComparePrice(asset, dateStr)`**
   - Convert `dateStr` (YYYY-MM-DD) to Unix timestamp of end-of-day UTC.
   - Call `histoday?fsym=X&tsym=USD&toTs=...&limit=1`.
   - Parse `Data.Data[0].close`; return `{ price, currency: "USD" }` or null.
   - Treat `close === 0` as "no market" → return null (so caller can trigger fallback).

2. **Add `getFirstAvailablePrice(asset, startDateStr, options)`**
   - Parameters: `asset`, `startDateStr`, `{ maxDaysForward = 60, cache, delayMs }`.
   - Loop: `startDate`, `startDate+1`, ... up to `maxDaysForward` days.
   - For each date, call the main price fetch (Binance → CryptoCompare → CoinGecko).
   - Return first result with `price > 0`.
   - Return null if none found within the window.
   - Reuse cache to avoid duplicate fetches when the same (asset, date) is requested.
   - Use `delayMs` between requests for rate limiting.

3. **Update `getHistoricalPrice`**
   - After Binance, try CryptoCompare before CoinGecko.
   - Add delay after CryptoCompare calls (e.g. 1s) to respect rate limits.

4. **Export `getFirstAvailablePrice`** for use by `fill-missing-prices.js`.

### B. `scripts/fill-missing-prices.js`

1. **Define inflow types:**
   ```js
   const INFLOW_TYPES = new Set(["reward", "staking_income", "receive", "convert_in"]);
   ```

2. **Fetch logic (per row):**
   ```
   result = getHistoricalPrice(asset, dateStr)
   if (!result || result.price === 0) && INFLOW_TYPES.has(row.type):
     result = getFirstAvailablePrice(asset, dateStr, { cache, maxDaysForward: 60 })
     if (result):
       log "  First-available fallback: {asset} on {dateStr} → price from {actualDate}"
   if (!result): skip row
   else: fill row with result
   ```

3. **Treat `price === 0` as "no data"** for inflow types, so we attempt the fallback. (Current APIs return null when there's no market; CryptoCompare may return 0.)

### C. Constants

| Constant           | Value | Reason                                      |
|--------------------|-------|---------------------------------------------|
| `maxDaysForward`   | 60    | Launchpool tokens usually list within weeks |
| CryptoCompare delay| 1000  | Avoid burst rate limits                     |

---

## Edge Cases

| Case                          | Behavior                                                    |
|-------------------------------|-------------------------------------------------------------|
| Asset never lists             | `getFirstAvailablePrice` returns null after 60 days → skip   |
| Wrong/missing symbol          | APIs return null → skip; no wrong-coin price                |
| All APIs rate-limited (429)   | Existing retry logic; fallback only when we get null/0      |
| Exact date has price         | Use it; no fallback                                         |
| Fallback finds price on +1d  | Use it; log "first-available" for traceability              |

---

## Logging

When using first-available fallback, log something like:

```
  First-available: USUAL on 2024-11-16 → 0.8456 USD (from 2024-12-16)
```

So it's clear the price is not from the transaction date.

---

## Testing

1. **USUAL rewards (Nov 16–19, 2024):** After implementation, run `fill-missing-prices`; rows should get ~0.84 USD.
2. **Normal case:** Row with exact-date price should still use it (no fallback).
3. **Outflow:** Send row with no price should not trigger fallback; skip as today.

---

## Files to Modify

1. `scripts/lib/price-api.js` – CryptoCompare, `getFirstAvailablePrice`, updated `getHistoricalPrice`
2. `scripts/fill-missing-prices.js` – Inflow check, fallback call, logging
3. `MASTER-SHEET.md` – Short note on first-available fallback (optional)
