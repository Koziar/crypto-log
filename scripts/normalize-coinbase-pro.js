/**
 * Normalize Coinbase Pro exports to master-sheet schema.
 * Reads exchanges-logs/Coinbase/*fills*.csv and *account*.csv, merges into public/master-sheet.csv.
 * - Fills: emit convert_out + convert_in per trade (taxable events)
 * - Account deposit/withdrawal: emit send/receive for transfer legs (pair with Consumer Pro Deposit/Pro Withdrawal)
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { toCopenhagenISO } from "./lib/timestamp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

const MASTER_HEADER = [
  "timestamp",
  "source",
  "exchange_tx_id",
  "blockchain_tx_id",
  "type",
  "asset",
  "quantity",
  "price_currency",
  "price_per_unit",
  "total_value",
  "total_value_currency",
  "total_value_dkk",
  "fee_value",
  "fee_currency",
  "notes",
  "to_addresses",
  "from_addresses",
  "memo_tag",
  "status",
];

const SOURCE = "Coinbase Pro";

function parseNum(s) {
  if (s == null || String(s).trim() === "") return 0;
  const n = parseFloat(String(s).replace(/[$,]/g, "").trim());
  return Number.isNaN(n) ? 0 : n;
}

function isEmpty(s) {
  return s == null || String(s).trim() === "";
}

/** Detect if file is fills format (has trade id, product) or account format (has transfer id, type) */
function detectFileType(record) {
  const keys = Object.keys(record || {}).map((k) => k.toLowerCase());
  if (keys.some((k) => k.includes("trade id")) && keys.some((k) => k.includes("product"))) return "fills";
  if (keys.some((k) => k.includes("transfer id")) && keys.some((k) => k === "type")) return "account";
  return null;
}

function readCsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8");
  return parse(raw, { columns: true, skip_empty_lines: true });
}

/** Parse product like "BTC-USDC" into [base, quote] */
function parseProduct(product) {
  const p = (product || "").trim();
  const dash = p.indexOf("-");
  if (dash < 0) return [null, null];
  return [p.slice(0, dash).trim(), p.slice(dash + 1).trim()];
}

function getColumn(record, ...names) {
  for (const n of names) {
    const v = record[n];
    if (v != null && String(v).trim() !== "") return String(v).trim();
  }
  for (const key of Object.keys(record)) {
    const keyNorm = key.toLowerCase().replace(/\s+/g, " ");
    for (const n of names) {
      const nNorm = n.toLowerCase().replace(/\s+/g, " ");
      if (keyNorm === nNorm || keyNorm.includes(nNorm)) {
        return record[key] != null ? String(record[key]).trim() : "";
      }
    }
  }
  return "";
}

/** Convert fills records to master-sheet rows (convert_out + convert_in per trade) */
function fillsToRows(records) {
  const out = [];
  for (const rec of records) {
    const tradeId = getColumn(rec, "trade id");
    const product = getColumn(rec, "product");
    const side = (getColumn(rec, "side") || "").toUpperCase();
    const createdAt = getColumn(rec, "created at");
    const size = parseNum(getColumn(rec, "size"));
    const sizeUnit = getColumn(rec, "size unit") || "";
    const price = parseNum(getColumn(rec, "price"));
    const fee = parseNum(getColumn(rec, "fee"));
    const total = parseNum(getColumn(rec, "total"));
    const unit = getColumn(rec, "price/fee/total unit", "price fee total unit") || "USD";

    if (!tradeId || !product || !createdAt || size <= 0) continue;

    const [base, quote] = parseProduct(product);
    if (!base || !quote) continue;

    const timestamp = toCopenhagenISO(createdAt, { withMs: true }) || createdAt;
    const txIdOut = `coinbase-pro-${tradeId}-out`;
    const txIdIn = `coinbase-pro-${tradeId}-in`;
    const notes = `Coinbase Pro; ${base}-${quote}; ${side}`;

    if (side === "SELL") {
      // convert_out: sell base for quote. total = net proceeds; gross = total + fee
      const grossTotal = Math.abs(total) + fee;
      out.push([
        timestamp,
        SOURCE,
        txIdOut,
        "",
        "convert_out",
        base,
        `-${size}`,
        quote,
        String(price),
        String(grossTotal),
        quote,
        "",
        String(fee),
        unit,
        notes,
        "",
        "",
        "",
        "",
      ]);
      out.push([
        timestamp,
        SOURCE,
        txIdIn,
        "",
        "convert_in",
        quote,
        String(Math.abs(total)),
        base,
        price ? String(size / Math.abs(total)) : "",
        String(Math.abs(total)),
        quote,
        "",
        "0",
        unit,
        notes,
        "",
        "",
        "",
        "",
      ]);
    } else if (side === "BUY") {
      // convert_out: spend quote; convert_in: receive base. total is negative (cost); gross cost = |total| + fee
      const absTotal = Math.abs(total);
      const grossCost = absTotal + fee;
      out.push([
        timestamp,
        SOURCE,
        txIdOut,
        "",
        "convert_out",
        quote,
        `-${absTotal}`,
        base,
        price ? String(absTotal / size) : "",
        String(absTotal),
        quote,
        "",
        "0",
        unit,
        notes,
        "",
        "",
        "",
        "",
      ]);
      out.push([
        timestamp,
        SOURCE,
        txIdIn,
        "",
        "convert_in",
        base,
        String(size),
        quote,
        String(price),
        String(grossCost),
        quote,
        "",
        String(fee),
        unit,
        notes,
        "",
        "",
        "",
        "",
      ]);
    }
  }
  return out;
}

/** Convert account records to master-sheet rows (deposit=receive, withdrawal=send). Skip match and fee. */
function accountToRows(records) {
  const out = [];
  for (const rec of records) {
    const type = (getColumn(rec, "type") || "").toLowerCase();
    if (type !== "deposit" && type !== "withdrawal") continue;

    const time = getColumn(rec, "time");
    const amount = parseNum(getColumn(rec, "amount"));
    const unit = getColumn(rec, "amount/balance unit", "amount/balance unit") || "";
    const transferId = getColumn(rec, "transfer id");

    if (!time || !unit) continue;

    const timestamp = toCopenhagenISO(time, { withMs: true }) || time;
    const exchangeTxId = transferId
      ? `coinbase-pro-transfer-${transferId}`
      : `coinbase-pro-account-${time}-${amount}-${unit}`;
    const type_ = type === "deposit" ? "receive" : "send";
    const quantity = type === "withdrawal" ? `-${Math.abs(amount)}` : String(Math.abs(amount));
    const notes = `Coinbase Pro; ${type}`;

    out.push([
      timestamp,
      SOURCE,
      exchangeTxId,
      "",
      type_,
      unit,
      quantity,
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      notes,
      "",
      "",
      "",
      "",
    ]);
  }
  return out;
}

function readMasterSheet(filePath) {
  if (!fs.existsSync(filePath)) return { header: MASTER_HEADER, rows: [] };
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed = parse(raw, { columns: true, skip_empty_lines: true });
  const header = parsed.length ? Object.keys(parsed[0]) : MASTER_HEADER;
  const rows = parsed.map((r) =>
    MASTER_HEADER.map((col) => {
      if (col === "to_addresses") return r["to_addresses"] ?? r["to_address"] ?? "";
      if (col === "from_addresses") return r["from_addresses"] ?? r["from_address"] ?? "";
      return r[col] ?? "";
    })
  );
  return { header: MASTER_HEADER, rows };
}

function main() {
  const coinbaseDir = path.join(APP_ROOT, "exchanges-logs", "Coinbase");
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  console.log("--- normalize-coinbase-pro ---");

  if (!fs.existsSync(coinbaseDir)) {
    console.log("Coinbase directory not found; skipping Coinbase Pro.");
    return;
  }

  const allFiles = fs.readdirSync(coinbaseDir);
  const fillsFiles = allFiles.filter((f) => f.toLowerCase().includes("fills") && f.endsWith(".csv"));
  const accountFiles = allFiles.filter((f) => f.toLowerCase().includes("account") && f.endsWith(".csv"));

  console.log(`Found ${fillsFiles.length} fills file(s), ${accountFiles.length} account file(s).`);

  let allProRows = [];
  for (const f of fillsFiles) {
    const filePath = path.join(coinbaseDir, f);
    try {
      const records = readCsv(filePath);
      if (records.length && detectFileType(records[0]) === "fills") {
        const rows = fillsToRows(records);
        allProRows.push(...rows);
        console.log("  Read", f, ":", rows.length, "rows → fills");
      }
    } catch (err) {
      console.warn(`Skipping ${f}:`, err.message);
    }
  }
  for (const f of accountFiles) {
    const filePath = path.join(coinbaseDir, f);
    try {
      const records = readCsv(filePath);
      if (records.length && detectFileType(records[0]) === "account") {
        const rows = accountToRows(records);
        allProRows.push(...rows);
        console.log("  Read", f, ":", rows.length, "rows → account");
      }
    } catch (err) {
      console.warn(`Skipping ${f}:`, err.message);
    }
  }

  if (allProRows.length === 0) {
    console.log("Coinbase Pro: no fills or account rows found; skipping merge.");
    return;
  }

  const { rows: existingRows } = readMasterSheet(masterFile);
  const existingKeys = new Set(existingRows.map((r) => `${r[1]}:${r[2]}:${r[3]}`));

  const newRows = allProRows.filter((r) => {
    const key = `${r[1]}:${r[2]}:${r[3]}`;
    return !existingKeys.has(key);
  });

  console.log(
    `Existing: ${existingRows.length}. New: ${newRows.length}. Merged: ${existingRows.length + newRows.length}.`
  );

  const merged = [...existingRows, ...newRows];
  merged.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const csv = stringify([MASTER_HEADER, ...merged]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(
    `Coinbase Pro: ${fillsFiles.length} fills file(s), ${accountFiles.length} account file(s); ${allProRows.length} rows, ${newRows.length} new; master-sheet now ${merged.length} rows.`
  );
}

main();
