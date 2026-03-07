/**
 * Fill total_value_dkk and fee_dkk by converting to DKK using historical FX rates.
 *
 * Runs after fill-missing-prices. For each row with total_value:
 * - Fiat/stablecoin (USD, EUR, USDT, etc.): fetch {currency}→DKK from Frankfurter
 * - Crypto (BTC, ETH, etc.): fetch crypto USD price, then USD→DKK
 *
 * Fees: same logic. For each row with non-empty fee_value and fee_currency,
 * converts to DKK using Frankfurter (fiat/stablecoin) or Binance/CoinGecko +
 * Frankfurter (crypto fees like BNB, BTC). Fees are always positive.
 *
 * Fiat rows with quantity but no total_value (e.g. Binance fiat deposit/withdraw)
 * are backfilled: total_value = quantity, total_value_currency = asset, then DKK.
 *
 * Usage: node scripts/fill-dkk-values.js
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { getFxRate } from "./lib/fx-rates.js";
import { getHistoricalPrice } from "./lib/price-api.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

const FIAT_OR_STABLECOIN = new Set([
  "EUR",
  "USD",
  "GBP",
  "DKK",
  "SEK",
  "NOK",
  "CHF",
  "PLN",
  "CZK",
  "TRY",
  "JPY",
  "AUD",
  "BRL",
  "RUB",
  "UAH",
  "USDT",
  "USDC",
  "BUSD",
  "FDUSD",
  "TUSD",
  "DAI",
  "USDP",
  "FRAX",
].map((s) => s.toUpperCase()));

function toUtcDate(isoTimestamp) {
  if (!isoTimestamp || typeof isoTimestamp !== "string") return null;
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseQty(s) {
  if (s == null || (typeof s === "string" && s.trim() === "")) return NaN;
  const n = parseFloat(String(s).replace(/,/g, ""));
  return Number.isNaN(n) ? NaN : n;
}

async function main() {
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");
  if (!fs.existsSync(masterFile)) {
    console.error("master-sheet.csv not found at", masterFile);
    process.exit(1);
  }

  const raw = fs.readFileSync(masterFile, "utf-8");
  const rows = parse(raw, { columns: true, skip_empty_lines: true });
  if (!rows.length) {
    console.error("master-sheet.csv is empty");
    process.exit(1);
  }

  console.log("--- fill-dkk-values ---\nRead", masterFile, `(${rows.length} rows).`);

  let header = Object.keys(rows[0]);
  if (!header.includes("total_value_dkk")) {
    const idx = header.indexOf("total_value_currency");
    header =
      idx >= 0
        ? [...header.slice(0, idx + 1), "total_value_dkk", ...header.slice(idx + 1)]
        : [...header, "total_value_dkk"];
  }
  if (!header.includes("fee_dkk")) {
    const idx = header.indexOf("fee_currency");
    header =
      idx >= 0
        ? [...header.slice(0, idx + 1), "fee_dkk", ...header.slice(idx + 1)]
        : [...header, "fee_dkk"];
  }

  // Backfill total_value for fiat rows that have quantity but no total_value
  let backfilled = 0;
  for (const row of rows) {
    const total = (row.total_value || "").trim();
    const currency = (row.total_value_currency || "").trim();
    if (total !== "" && currency !== "") continue;

    const asset = (row.asset || "").trim().toUpperCase();
    if (!FIAT_OR_STABLECOIN.has(asset)) continue;

    const qty = parseQty(row.quantity);
    if (Number.isNaN(qty) || qty === 0) continue;

    row.total_value = String(qty);
    row.total_value_currency = asset;
    backfilled++;
  }
  if (backfilled > 0) {
    console.log(`Backfilled total_value for ${backfilled} fiat row(s).\n`);
  } else {
    console.log("No rows needed backfill.\n");
  }

  const toFill = rows.filter((r) => {
    const total = (r.total_value || "").trim();
    const currency = (r.total_value_currency || "").trim();
    return total !== "" && currency !== "";
  });

  const fxCache = new Map();
  const priceCache = new Map();

  let filled = 0;
  let skipped = 0;

  if (toFill.length > 0) {
    console.log(
      `Converting ${toFill.length} total_value rows to DKK (Frankfurter for fiat/stablecoin, Binance→CoinGecko + Frankfurter for crypto)...\n`
    );
  }

  for (let i = 0; i < toFill.length; i++) {
    const row = toFill[i];
    const totalStr = (row.total_value || "").trim();
    const currency = (row.total_value_currency || "").trim().toUpperCase();
    const dateStr = toUtcDate(row.timestamp);

    if (!dateStr) {
      console.warn(`  Skip (no date): ${row.source} ${row.type} ${row.asset}`);
      skipped++;
      continue;
    }

    const totalNum = parseFloat(totalStr.replace(/,/g, ""));
    if (Number.isNaN(totalNum)) {
      console.warn(`  Skip (invalid total_value): ${row.source} ${row.type} ${row.asset} total_value="${totalStr}"`);
      skipped++;
      continue;
    }

    let dkkValue;
    if (FIAT_OR_STABLECOIN.has(currency)) {
      const rate = await getFxRate(currency, dateStr, { cache: fxCache, delayMs: 500 });
      if (rate == null) {
        console.warn(`  No FX rate: ${currency}→DKK on ${dateStr}`);
        skipped++;
        continue;
      }
      dkkValue = totalNum * rate;
    } else {
      const priceResult = await getHistoricalPrice(currency, dateStr, { cache: priceCache, delayMs: 550 });
      if (!priceResult) {
        console.warn(`  No USD price: ${currency} on ${dateStr}`);
        skipped++;
        continue;
      }
      const usdValue = Math.abs(totalNum) * priceResult.price;
      const usdDkkRate = await getFxRate("USD", dateStr, { cache: fxCache, delayMs: 500 });
      if (usdDkkRate == null) {
        console.warn(`  No USD→DKK rate on ${dateStr}`);
        skipped++;
        continue;
      }
      dkkValue = (totalNum < 0 ? -usdValue : usdValue) * usdDkkRate;
    }

    row.total_value_dkk = String(dkkValue);
    filled++;
    console.log(
      `  [${i + 1}/${toFill.length}] ${row.source || ""} ${row.type || ""} ${currency} ${totalStr} → ${dkkValue.toFixed(2)} DKK (${dateStr})`
    );

    await sleep(400);
  }

  if (toFill.length > 0) {
    console.log(`\nFilled ${filled} total_value rows, skipped ${skipped}.`);
  }

  // Fee DKK conversion pass
  const toFillFee = rows.filter((r) => {
    const feeVal = (r.fee_value || "").trim();
    const feeCur = (r.fee_currency || "").trim();
    if (feeVal === "" || feeCur === "") return false;
    const n = parseFloat(feeVal.replace(/,/g, ""));
    return !Number.isNaN(n) && n > 0;
  });

  let feeFilled = 0;
  let feeSkipped = 0;

  if (toFillFee.length > 0) {
    console.log(
      `\nConverting ${toFillFee.length} fee rows to DKK (Frankfurter for fiat/stablecoin, Binance→CoinGecko + Frankfurter for crypto)...\n`
    );

    for (let i = 0; i < toFillFee.length; i++) {
      const row = toFillFee[i];
      const feeStr = (row.fee_value || "").trim();
      const feeCurrency = (row.fee_currency || "").trim().toUpperCase();
      const dateStr = toUtcDate(row.timestamp);

      if (!dateStr) {
        console.warn(`  Skip fee (no date): ${row.source} ${row.type} ${row.asset}`);
        feeSkipped++;
        continue;
      }

      const feeNum = parseFloat(feeStr.replace(/,/g, ""));
      if (Number.isNaN(feeNum) || feeNum <= 0) {
        console.warn(
          `  Skip fee (invalid fee_value): ${row.source} ${row.type} ${row.asset} fee_value="${feeStr}"`
        );
        feeSkipped++;
        continue;
      }

      let feeDkk;
      if (FIAT_OR_STABLECOIN.has(feeCurrency)) {
        const rate = await getFxRate(feeCurrency, dateStr, { cache: fxCache, delayMs: 500 });
        if (rate == null) {
          console.warn(`  No FX rate for fee: ${feeCurrency}→DKK on ${dateStr}`);
          feeSkipped++;
          continue;
        }
        feeDkk = feeNum * rate;
      } else {
        const priceResult = await getHistoricalPrice(feeCurrency, dateStr, {
          cache: priceCache,
          delayMs: 550,
        });
        if (!priceResult) {
          console.warn(`  No USD price for fee: ${feeCurrency} on ${dateStr}`);
          feeSkipped++;
          continue;
        }
        const usdValue = feeNum * priceResult.price;
        const usdDkkRate = await getFxRate("USD", dateStr, { cache: fxCache, delayMs: 500 });
        if (usdDkkRate == null) {
          console.warn(`  No USD→DKK rate for fee on ${dateStr}`);
          feeSkipped++;
          continue;
        }
        feeDkk = usdValue * usdDkkRate;
      }

      row.fee_dkk = String(feeDkk);
      feeFilled++;
      console.log(
        `  [${i + 1}/${toFillFee.length}] ${row.source || ""} fee ${feeCurrency} ${feeStr} → ${feeDkk.toFixed(2)} DKK (${dateStr})`
      );

      await sleep(400);
    }

    console.log(`\nFilled ${feeFilled} fee rows, skipped ${feeSkipped}.`);
  }

  if (filled === 0 && backfilled === 0 && feeFilled === 0) {
    console.log("No changes; skipping write.");
    return;
  }

  const csv = stringify(rows, { header: true, columns: header });
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(`Wrote ${masterFile}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
