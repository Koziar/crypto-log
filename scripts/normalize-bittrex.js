/**
 * Normalize Bittrex transaction export to master-sheet schema.
 * Reads Bittrex CSV, appends normalized rows to public/master-sheet.csv (merge, dedupe, sort).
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

const SOURCE = "Bittrex";

function mapType(bittrexType) {
  const t = (bittrexType || "").trim().toUpperCase();
  if (t === "DEPOSIT") return "receive";
  if (t === "WITHDRAWAL") return "send";
  return "other";
}

function rowToNormalized(record) {
  const ts = record.Date || "";
  const timestamp = toCopenhagenISO(ts, { withMs: true });
  const type_ = mapType(record.Type);
  const asset = (record.Currency || "").trim();
  const quantity = (record.Amount != null ? String(record.Amount).trim() : "0");
  const blockchainTxId = (record.TxId || "").trim();
  const address = (record.Address || "").trim();
  // Bittrex "Address" is destination for withdrawals / receiving address for deposits; skip placeholder "SWAP-FROM"
  const to_addresses = address && address !== "SWAP-FROM" ? address : "";
  const memo_tag = (record["Memo/Tag"] != null ? String(record["Memo/Tag"]).trim() : "") || "";
  const notes = [record.Type, to_addresses ? `Address: ${to_addresses}` : null].filter(Boolean).join("; ") || "";

  return [
    timestamp,
    SOURCE,
    "",
    blockchainTxId,
    type_,
    asset,
    quantity,
    "",
    "",
    "",
    "",
    "",
    "",
    "", // total_value_dkk: filled by fill-dkk-values.js
    notes,
    to_addresses,
    "", // from_addresses: Bittrex export has no source address
    memo_tag,
    "", // Bittrex Transaction History has no Status column
  ];
}

function readBittrexCsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8");
  const rows = parse(raw, { columns: true, skip_empty_lines: true });
  return rows.filter((r) => r.Date && (r.TxId || r.Date));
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
  console.log("--- normalize-bittrex ---");

  const bittrexFile = path.join(
    APP_ROOT,
    "exchanges-logs",
    "Bittrex",
    "Bittrex Transaction History - 2026-01-25_1502.csv"
  );
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  const records = readBittrexCsv(bittrexFile);
  console.log("Read", bittrexFile, ":", records.length, "rows.");

  const bittrexRows = records.map(rowToNormalized);

  const { header, rows: existingRows } = readMasterSheet(masterFile);
  const existingKeys = new Set(
    existingRows.map((r) => `${r[1]}:${r[2]}:${r[3]}`) // source:exchange_tx_id:blockchain_tx_id
  );

  const newRows = bittrexRows.filter((r) => {
    const key = `${r[1]}:${r[2]}:${r[3]}`;
    return !existingKeys.has(key);
  });

  console.log("Existing:", existingRows.length, ". New:", newRows.length, ".");

  const merged = [...existingRows, ...newRows];
  merged.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const csv = stringify([MASTER_HEADER, ...merged]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(`Bittrex: ${records.length} rows, ${newRows.length} new; master-sheet now ${merged.length} rows.`);
}

main();
