/**
 * Historical crypto price lookup for filling missing total_value / price_per_unit.
 *
 * APIs (in order): Binance → CryptoCompare → CoinGecko.
 * Binance: best for listed pairs, data from listing date.
 * CryptoCompare: no 365-day limit, good coverage.
 * CoinGecko: fallback; free tier limits historical to last 365 days.
 */

const BINANCE_BASE = "https://api.binance.com/api/v3";
const CRYPTOCOMPARE_BASE = "https://min-api.cryptocompare.com/data/v2";
const COINGECKO_BASE = "https://api.coingecko.com/api/v3";

// Stablecoins: assume 1 USD
const STABLECOINS = new Set(
  ["USDT", "USDC", "BUSD", "FDUSD", "TUSD", "DAI", "USDP", "FRAX"].map((s) =>
    s.toUpperCase()
  )
);

// Asset symbol → Binance symbol (USDT pair). Add as needed when new assets appear.
const BINANCE_SYMBOLS = {
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  BNB: "BNBUSDT",
  XRP: "XRPUSDT",
  ADA: "ADAUSDT",
  SOL: "SOLUSDT",
  DOGE: "DOGEUSDT",
  DOT: "DOTUSDT",
  LTC: "LTCUSDT",
  AVAX: "AVAXUSDT",
  LINK: "LINKUSDT",
  MATIC: "MATICUSDT",
  UNI: "UNIUSDT",
  ATOM: "ATOMUSDT",
  XLM: "XLMUSDT",
  EOS: "EOSUSDT",
  TRX: "TRXUSDT",
  NEAR: "NEARUSDT",
  APT: "APTUSDT",
  ARB: "ARBUSDT",
  OP: "OPUSDT",
  FIL: "FILUSDT",
  INJ: "INJUSDT",
  SUI: "SUIUSDT",
  SEI: "SEIUSDT",
  APE: "APEUSDT",
  SAND: "SANDUSDT",
  MANA: "MANAUSDT",
  AXS: "AXSUSDT",
  FLOW: "FLOWUSDT",
  AAVE: "AAVEUSDT",
  MKR: "MKRUSDT",
  CRV: "CRVUSDT",
  COMP: "COMPUSDT",
  SNX: "SNXUSDT",
  GRT: "GRTUSDT",
  RUNE: "RUNEUSDT",
  FTM: "FTMUSDT",
  ALGO: "ALGOUSDT",
  HBAR: "HBARUSDT",
  VET: "VETUSDT",
  ICP: "ICPUSDT",
  RENDER: "RENDERUSDT",
  TIA: "TIAUSDT",
  WLD: "WLDUSDT",
  JUP: "JUPUSDT",
  PENDLE: "PENDLEUSDT",
  STRK: "STRKUSDT",
  W: "WUSDT",
  ETHW: "ETHWUSDT",
  UBT: "UBTUSDT",
  BAT: "BATUSDT",
  USUAL: "USUALUSDT",
  // Add more as needed when new assets appear
};

// Asset symbol → CoinGecko id (for fallback when Binance has no pair)
const COINGECKO_IDS = {
  BTC: "bitcoin",
  ETH: "ethereum",
  BNB: "binancecoin",
  XRP: "ripple",
  ADA: "cardano",
  SOL: "solana",
  DOGE: "dogecoin",
  DOT: "polkadot",
  LTC: "litecoin",
  AVAX: "avalanche-2",
  LINK: "chainlink",
  MATIC: "matic-network",
  UNI: "uniswap",
  ATOM: "cosmos",
  XLM: "stellar",
  EOS: "eos",
  TRX: "tron",
  NEAR: "near",
  APT: "aptos",
  ARB: "arbitrum",
  OP: "optimism",
  FIL: "filecoin",
  INJ: "injective-protocol",
  SUI: "sui",
  SEI: "sei-network",
  USDC: "usd-coin",
  USDT: "tether",
  ETHW: "ethereum-pow-iou",
  UBT: "unibright",
  BAT: "basic-attention-token",
  USUAL: "usual",
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extract UTC date (YYYY-MM-DD) from Copenhagen ISO timestamp.
 */
function toUtcDate(isoTimestamp) {
  if (!isoTimestamp || typeof isoTimestamp !== "string") return null;
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Get Unix timestamp in ms for start of UTC day.
 */
function dateToStartMs(dateStr) {
  const d = new Date(dateStr + "T00:00:00.000Z");
  return d.getTime();
}

/**
 * Fetch daily close price from Binance for asset on date.
 * Returns { price, currency } or null.
 */
async function fetchBinancePrice(asset, dateStr) {
  const sym = (asset && asset.toUpperCase && asset.toUpperCase()) || "";
  const binanceSymbol = BINANCE_SYMBOLS[sym];
  if (!binanceSymbol) return null;

  const startMs = dateToStartMs(dateStr);
  const endMs = startMs + 86400000 - 1; // end of day

  const url = `${BINANCE_BASE}/klines?symbol=${binanceSymbol}&interval=1d&startTime=${startMs}&endTime=${endMs}&limit=1`;
  let resp;
  try {
    resp = await fetch(url);
  } catch (err) {
    return null;
  }
  if (!resp.ok) return null;

  const data = await resp.json();
  if (!Array.isArray(data) || data.length === 0) return null;

  // klines: [ openTime, open, high, low, close, volume, ... ]
  const close = parseFloat(data[0][4]);
  if (Number.isNaN(close) || close <= 0) return null;

  return { price: close, currency: "USD" };
}

/**
 * Fetch daily close price from CryptoCompare for asset on date.
 * No 365-day limit; uses standard ticker symbols.
 * Returns { price, currency } or null. Returns null if close is 0 (no market that day).
 */
async function fetchCryptoComparePrice(asset, dateStr) {
  const sym = (asset && asset.toUpperCase && asset.toUpperCase()) || "";
  if (!sym) return null;

  // End of day UTC in seconds
  const d = new Date(dateStr + "T23:59:59.999Z");
  const toTs = Math.floor(d.getTime() / 1000);

  const url = `${CRYPTOCOMPARE_BASE}/histoday?fsym=${sym}&tsym=USD&toTs=${toTs}&limit=1`;
  let resp;
  try {
    resp = await fetch(url);
  } catch (err) {
    return null;
  }
  if (!resp.ok) return null;

  const data = await resp.json();
  const items = data?.Data?.Data;
  if (!Array.isArray(items) || items.length === 0) return null;

  const close = parseFloat(items[0].close);
  if (Number.isNaN(close) || close <= 0) return null;

  return { price: close, currency: "USD" };
}

/**
 * Fetch price from CoinGecko for asset on date.
 * Free tier: ~30 calls/min; historical limited to last 365 days.
 * Retries on 429 (rate limit) with exponential backoff.
 * Returns { price, currency } or null.
 */
async function fetchCoinGeckoPrice(asset, dateStr, options = {}) {
  const { maxRetries = 3, retryDelayMs = 65000 } = options;
  const sym = (asset && asset.toUpperCase && asset.toUpperCase()) || "";
  const id = COINGECKO_IDS[sym];
  if (!id) return null;

  // CoinGecko uses dd-mm-yyyy
  const [y, m, d] = dateStr.split("-");
  const geckoDate = `${d}-${m}-${y}`;

  const url = `${COINGECKO_BASE}/coins/${id}/history?date=${geckoDate}`;
  const apiKey = process.env.COINGECKO_API_KEY;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let resp;
    try {
      const headers = apiKey ? { "x-cg-demo-api-key": apiKey } : {};
      resp = await fetch(url, { headers });
    } catch (err) {
      return null;
    }

    if (resp.status === 429 && attempt < maxRetries) {
      const waitMs = retryDelayMs * Math.pow(2, attempt);
      console.warn(`  CoinGecko 429: waiting ${Math.round(waitMs / 1000)}s before retry (${asset} ${dateStr})`);
      await sleep(waitMs);
      continue;
    }

    if (!resp.ok) return null;

    const data = await resp.json();
    const usd = data?.market_data?.current_price?.usd;
    if (usd == null || Number.isNaN(parseFloat(usd))) return null;

    const price = parseFloat(usd);
    if (price <= 0) return null;

    return { price, currency: "USD" };
  }
  return null;
}

/**
 * Get historical price for asset on date.
 * Order: Binance → CryptoCompare → CoinGecko.
 * Stablecoins return price 1.
 * Returns null if no market or price is 0.
 */
export async function getHistoricalPrice(asset, dateStr, options = {}) {
  const {
    cache = new Map(),
    delayMs = 600,
    cryptoCompareDelayMs = 1000,
    coinGeckoDelayMs = 2500,
  } = options;

  if (!asset || !dateStr) return null;

  const sym = String(asset).trim().toUpperCase();
  if (!sym) return null;

  if (STABLECOINS.has(sym)) {
    return { price: 1, currency: "USD" };
  }

  const cacheKey = `${sym}:${dateStr}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) return cached;

  let result = await fetchBinancePrice(sym, dateStr);
  if (!result) {
    await sleep(delayMs);
    result = await fetchCryptoComparePrice(sym, dateStr);
    if (result && cryptoCompareDelayMs > 0) {
      await sleep(cryptoCompareDelayMs);
    }
  }
  if (!result && COINGECKO_IDS[sym]) {
    await sleep(delayMs);
    result = await fetchCoinGeckoPrice(sym, dateStr, options);
    if (result && coinGeckoDelayMs > 0) {
      await sleep(coinGeckoDelayMs);
    }
  }

  if (result) cache.set(cacheKey, result);
  return result;
}

/**
 * Add days to a YYYY-MM-DD date string.
 */
function addDays(dateStr, days) {
  const d = new Date(dateStr + "T12:00:00.000Z");
  d.setUTCDate(d.getUTCDate() + days);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * For pre-listing airdrops: when no market exists on receipt date, use the first
 * available price once the asset becomes tradable. Only for inflow types (reward,
 * staking_income, receive, convert_in).
 *
 * Returns { price, currency, sourceDate } or null. sourceDate is the date we got
 * the price from (may differ from startDateStr).
 */
export async function getFirstAvailablePrice(asset, startDateStr, options = {}) {
  const {
    cache = new Map(),
    maxDaysForward = 60,
    delayMs = 800,
  } = options;

  if (!asset || !startDateStr) return null;

  const sym = String(asset).trim().toUpperCase();
  if (!sym || STABLECOINS.has(sym)) return null;

  for (let d = 0; d <= maxDaysForward; d++) {
    const dateStr = addDays(startDateStr, d);
    const result = await getHistoricalPrice(asset, dateStr, {
      cache,
      delayMs,
      cryptoCompareDelayMs: 400,
      coinGeckoDelayMs: 1500,
    });
    if (result && result.price > 0) {
      return { ...result, sourceDate: dateStr };
    }
    await sleep(delayMs);
  }
  return null;
}
