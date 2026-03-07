/**
 * Historical FX rate lookup for converting total_value to DKK.
 *
 * Uses Frankfurter API (free, no key) for fiat rates. Frankfurter uses ECB data
 * and supports 30+ currencies from 1999 onward.
 */

const FRANKFURTER_BASE = "https://api.frankfurter.dev";

// Stablecoins and crypto treated as USD for FX (we convert via crypto price separately)
const STABLECOINS = new Set(
  ["USDT", "USDC", "BUSD", "FDUSD", "TUSD", "DAI", "USDP", "FRAX"].map((s) =>
    s.toUpperCase()
  )
);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Normalize currency for Frankfurter: stablecoins → USD.
 * Frankfurter supports USD, EUR, GBP, CHF, DKK, etc.
 */
function normalizeCurrency(currency) {
  const c = (currency || "").trim().toUpperCase();
  if (!c) return null;
  if (STABLECOINS.has(c)) return "USD";
  return c;
}

/**
 * Fetch FX rate from source currency to DKK for a given date.
 * Returns the rate (e.g. 6.26 for USD→DKK) or null.
 * Retries on 429 (rate limit).
 */
export async function getFxRate(fromCurrency, dateStr, options = {}) {
  const { cache = new Map(), delayMs = 500, maxRetries = 2 } = options;

  const from = normalizeCurrency(fromCurrency);
  if (!from || !dateStr) return null;

  const cacheKey = `${from}:${dateStr}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  const url = `${FRANKFURTER_BASE}/v1/${dateStr}?from=${from}&to=DKK`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let resp;
    try {
      resp = await fetch(url);
    } catch (err) {
      console.warn(`  Frankfurter fetch failed (${from}→DKK ${dateStr}):`, err.message);
      await sleep(delayMs);
      return null;
    }

    if (resp.status === 429 && attempt < maxRetries) {
      const waitMs = 30000 * (attempt + 1);
      console.warn(`  Frankfurter 429: waiting ${waitMs / 1000}s before retry`);
      await sleep(waitMs);
      continue;
    }

    if (!resp.ok) {
      await sleep(delayMs);
      return null;
    }

    const data = await resp.json();
    const rate = data?.rates?.DKK;
    if (rate == null || Number.isNaN(parseFloat(rate))) {
      await sleep(delayMs);
      return null;
    }

    const rateNum = parseFloat(rate);
    if (rateNum <= 0) {
      await sleep(delayMs);
      return null;
    }

    cache.set(cacheKey, rateNum);
    return rateNum;
  }
  return null;
}
