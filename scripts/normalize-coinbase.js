/**
 * Normalize Coinbase transaction export to master-sheet schema.
 * Reads exchanges-logs/Coinbase/*.csv and writes normalized rows to public/master-sheet.csv.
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

const SOURCE = "Coinbase";

function parseUsd(s) {
  if (!s || (typeof s === "string" && s.trim() === "") || s === "$") return "0";
  const cleaned = String(s).trim().replace(/\$/g, "").replace(/,/g, "").trim();
  return cleaned;
}

function parseQuantity(s) {
  return s != null ? String(s).trim() : "0";
}

function mapType(txType, quantity) {
  const t = (txType || "").trim();
  const q = Number(quantity) || 0;
  if (t === "Buy") return "buy";
  if (t === "Sell") return "sell";
  if (t === "Convert") return "convert_out";
  if (t === "Send") return "send";
  if (t === "Receive") return "receive";
  if (t === "Staking Income") return "staking_income";
  if (t === "Learning Reward" || t === "Reward Income") return "reward";
  if (t === "Retail Unstaking Transfer") return q > 0 ? "receive" : "send";
  if (t === "Retail Staking Transfer") return q > 0 ? "receive" : "send";
  if (t === "Pro Withdrawal") return "receive";
  if (t === "Pro Deposit") return "send";
  return "other";
}

function parseConvertNote(notes) {
  if (!notes) return [null, null];
  const m = String(notes).trim().match(/\bto\s+([0-9.]+)\s+([A-Za-z0-9]+)\s*$/);
  return m ? [m[2].trim(), m[1].trim()] : [null, null];
}

function rowToNormalized(record, options = {}) {
  const {
    emitConvertIn = false,
    convertInAsset = null,
    convertInQty = null,
    convertInValue = null,
  } = options;

  const ts = record.Timestamp || "";
  const timestamp = toCopenhagenISO(ts);
  const txTypeRaw = record["Transaction Type"] || "";
  const quantityStr = parseQuantity(record["Quantity Transacted"]);
  const price_currency = (record["Price Currency"] || "USD").trim();
  let type_, asset, quantity, total_value, price_per_unit, fee_value, notes;

  if (
    emitConvertIn &&
    convertInAsset &&
    convertInQty != null &&
    convertInValue != null
  ) {
    type_ = "convert_in";
    asset = convertInAsset;
    quantity = convertInQty;
    total_value = String(convertInValue);
    const qF = Number(convertInQty);
    price_per_unit = qF ? String(Number(convertInValue) / qF) : "0";
    fee_value = "0";
    notes = record.Notes || "";
  } else {
    type_ = mapType(txTypeRaw, quantityStr);
    asset = (record.Asset || "").trim();
    quantity = quantityStr;
    // For Sell: total_value must be gross (Subtotal), not net (Total). Coinbase's "Total"
    // is net (Subtotal - Fee); for tax we need the gross disposal value.
    if (txTypeRaw === "Sell") {
      total_value = parseUsd(record.Subtotal || "") || parseUsd(record.Total || "");
    } else {
      total_value =
        parseUsd(
          record["Total (inclusive of fees and/or spread)"] || record.Total || ""
        ) || parseUsd(record.Subtotal || "");
    }
    price_per_unit = parseUsd(record["Price at Transaction"] || "");
    fee_value = parseUsd(record["Fees and/or Spread"] || "");
    notes = (record.Notes || "").trim();
  }

  const total_value_currency = price_currency;
  const fee_currency = price_currency;

  // Coinbase has no Address column; for Send, address appears in Notes: "Sent ... to <addr> (to ...)"
  let to_addresses = "";
  if (txTypeRaw === "Send" && notes) {
    const m = notes.match(/\bto\s+([^\s(]+)\s*\(/);
    if (m && m[1]) to_addresses = m[1].trim();
  }

  return [
    timestamp,
    SOURCE,
    (record.ID || "").trim(),
    "",
    type_,
    asset,
    quantity,
    price_currency,
    price_per_unit,
    total_value,
    total_value_currency,
    "", // total_value_dkk: filled by fill-dkk-values.js
    fee_value,
    fee_currency,
    notes,
    to_addresses,
    "", // from_addresses: Coinbase has no source address
    "", // Coinbase has no Memo/Tag
    "", // Coinbase has no Status in export
  ];
}

function readCoinbaseCsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8");
  const lines = raw.split(/\r?\n/);
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("ID,") || (line.includes("Timestamp") && line.includes("Transaction Type"))) {
      start = i;
      break;
    }
  }
  const csvContent = lines.slice(start).join("\n");
  const rows = parse(csvContent, { columns: true, skip_empty_lines: true });
  return rows.filter((r) => r.ID && r.Timestamp);
}

function normalizeAll(records) {
  const out = [];
  for (const rec of records) {
    const txType = (rec["Transaction Type"] || "").trim();
    if (txType === "Convert") {
      out.push(rowToNormalized(rec));
      const [toAsset, toQty] = parseConvertNote(rec.Notes || "");
      const totalUsd = parseUsd(
        rec["Total (inclusive of fees and/or spread)"] || rec.Total || ""
      );
      const totalF = Number(totalUsd) || 0;
      if (toAsset && toQty) {
        out.push(
          rowToNormalized(rec, {
            emitConvertIn: true,
            convertInAsset: toAsset,
            convertInQty: toQty,
            convertInValue: totalF,
          })
        );
      }
    } else {
      out.push(rowToNormalized(rec));
    }
  }
  return out;
}

function main() {
  const coinbaseDir = path.join(APP_ROOT, "exchanges-logs", "Coinbase");
  const coinbaseFile = path.join(
    coinbaseDir,
    "02c12953-17ff-50b0-b961-4d9a4d56e50e_2016_db593fb2-6e82-5932-9786-5bec2bfec377__csv.csv"
  );
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  console.log("--- normalize-coinbase ---");
  console.log("Coinbase dir:", coinbaseDir);
  console.log("Reading", coinbaseFile);

  const records = readCoinbaseCsv(coinbaseFile);
  const rows = normalizeAll(records);
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  console.log(`Normalized ${rows.length} rows from Coinbase. Writing...`);
  const csv = stringify([MASTER_HEADER, ...rows]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(`Wrote ${rows.length} rows to ${masterFile}`);
}

main();
