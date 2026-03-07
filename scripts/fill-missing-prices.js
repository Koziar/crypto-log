/**
 * Fill missing total_value and price_per_unit using historical price APIs.
 *
 * APIs: Binance → CryptoCompare → CoinGecko. For pre-listing airdrops (reward,
 * staking_income, receive, convert_in) with no market on receipt date, uses
 * first-available-price fallback (price from first tradable day).
 *
 * Usage: node scripts/fill-missing-prices.js
 * Optional: COINGECKO_API_KEY=xxx for higher rate limits (CoinGecko Pro).
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { getHistoricalPrice, getFirstAvailablePrice } from "./lib/price-api.js";

const INFLOW_TYPES = new Set(["reward", "staking_income", "receive", "convert_in"]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

const FIAT_ASSETS = new Set([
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
]);

function absQty(q) {
  if (!q) return 0;
  const n = parseFloat(String(q).replace(/,/g, ""));
  return Number.isNaN(n) ? 0 : Math.abs(n);
}

function needsPrice(row) {
  const total = (row.total_value || "").trim();
  if (total !== "") return false; // Never overwrite existing total_value

  const asset = (row.asset || "").trim().toUpperCase();
  if (!asset || FIAT_ASSETS.has(asset)) return false;

  const qty = absQty(row.quantity);
  if (qty <= 0) return false;

  return true;
}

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

  console.log("--- fill-missing-prices ---\nRead", masterFile, `(${rows.length} rows).`);

  const header = Object.keys(rows[0]);
  const toFill = rows.filter(needsPrice);

  if (toFill.length === 0) {
    console.log("No rows need price data. Exiting.");
    return;
  }

  const skippedByFilter = rows.length - toFill.length;
  if (skippedByFilter > 0) {
    console.log(
      `Skipping ${skippedByFilter} rows (already have total_value, fiat, or zero qty).`
    );
  }
  console.log(`Found ${toFill.length} rows missing price/total value.`);
  console.log("Fetching: Binance → CryptoCompare → CoinGecko\n");


  const cache = new Map();
  let filled = 0;
  let skipped = 0;
  let fallbackUsed = 0;

  for (let i = 0; i < toFill.length; i++) {
    const row = toFill[i];
    const asset = (row.asset || "").trim();
    const rowType = (row.type || "").trim();
    const dateStr = toUtcDate(row.timestamp);

    if (!dateStr) {
      console.warn(`  Skip (no date): ${row.source} ${rowType} ${asset} ${row.quantity}`);
      skipped++;
      continue;
    }

    let result = await getHistoricalPrice(asset, dateStr, { cache, delayMs: 650 });

    if ((!result || result.price === 0) && INFLOW_TYPES.has(rowType)) {
      const fallback = await getFirstAvailablePrice(asset, dateStr, {
        cache,
        maxDaysForward: 60,
        delayMs: 800,
      });
      if (fallback) {
        result = fallback;
        fallbackUsed++;
        console.log(
          `  First-available fallback: ${asset} on ${dateStr} → ${result.price} USD (from ${result.sourceDate})`
        );
      }
    }

    if (!result || result.price <= 0) {
      console.warn(`  No price: ${asset} on ${dateStr} (${row.source} ${rowType})`);
      skipped++;
      continue;
    }

    const qty = absQty(row.quantity);
    const magnitude = qty * result.price;
    // total_value is signed per schema: negative for outflows (send, convert_out, sell)
    const qtyNum = parseFloat(String(row.quantity).replace(/,/g, ""));
    const totalValue = qtyNum < 0 ? -magnitude : magnitude;

    row.price_per_unit = String(result.price);
    row.price_currency = result.currency || "USD";
    row.total_value = String(totalValue);
    row.total_value_currency = row.price_currency;

    filled++;
    console.log(
      `  [${i + 1}/${toFill.length}] ${row.source || ""} ${rowType} ${asset} ${row.quantity} @ ${result.price} USD (${dateStr})`
    );

    await sleep(550);
  }

  // Correct sign for send rows: total_value should be negative (outflow)
  console.log("\nCorrecting sign for send rows...");
  let corrected = 0;
  for (const row of rows) {
    if ((row.type || "").trim() !== "send") continue;
    const totalVal = parseFloat(String(row.total_value || "").replace(/,/g, ""));
    const qty = parseFloat(String(row.quantity || "").replace(/,/g, ""));
    if (qty < 0 && totalVal > 0) {
      row.total_value = String(-totalVal);
      corrected++;
    }
  }
  if (corrected > 0) {
    console.log(`Corrected sign for ${corrected} outflow row(s).`);
  }

  console.log(`\nFilled ${filled} rows, skipped ${skipped} (no price data).`);
  if (fallbackUsed > 0) {
    console.log(`  (${fallbackUsed} via first-available-price fallback)`);
  }

  if (filled > 0 || corrected > 0) {
    const csv = stringify(rows, { header: true, columns: header });
    fs.writeFileSync(masterFile, csv, "utf-8");
    console.log(`Wrote ${masterFile}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
