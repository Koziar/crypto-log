/**
 * Normalize Ledger Live operations export to master-sheet schema.
 * Reads ledgerlive-operations-*.csv from exchanges-logs/Ledger Crypto Wallet/,
 * merges into public/master-sheet.csv. Only uses fields present in the CSV; no invented values.
 *
 * Ledger Live CSV columns:
 * - Operation Date (UTC ISO with Z)
 * - Status
 * - Currency Ticker (asset)
 * - Operation Type: IN | OUT | FEES
 * - Operation Amount (positive number)
 * - Operation Fees (fee in same currency; can be empty)
 * - Operation Hash (blockchain tx id)
 * - Account Name, Account xpub
 * - Countervalue Ticker (e.g. USD)
 * - Countervalue at Operation Date (USD value at op time; can be empty)
 * - Countervalue at CSV Export (USD at export time; can be empty)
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
  "fee_value",
  "fee_currency",
  "notes",
  "to_address",
  "memo_tag",
  "status",
];

const SOURCE = "Ledger";

function parseNum(s) {
  if (s == null || String(s).trim() === "") return "";
  return String(s).trim().replace(/,/g, "");
}

function mapType(opType) {
  const t = (opType || "").trim().toUpperCase();
  if (t === "IN") return "receive";
  if (t === "OUT") return "send";
  if (t === "FEES") return "fee";
  return "other";
}

function rowToNormalized(record) {
  const opDate = (record["Operation Date"] || "").trim();
  const timestamp = opDate ? toCopenhagenISO(opDate, { withMs: true }) : "";
  const opType = (record["Operation Type"] || "").trim().toUpperCase();
  const asset = (record["Currency Ticker"] || "").trim();
  const amountRaw = parseNum(record["Operation Amount"]);
  const amount = amountRaw === "" ? "" : String(amountRaw);
  const feesRaw = parseNum(record["Operation Fees"]);
  const feeValue = feesRaw === "" ? "" : String(feesRaw);
  const hash = (record["Operation Hash"] || "").trim();
  const accountName = (record["Account Name"] || "").trim();
  const countervalueTicker = (record["Countervalue Ticker"] || "").trim();
  const countervalueAtOp = parseNum(record["Countervalue at Operation Date"]);
  const totalValue = countervalueAtOp === "" ? "" : String(countervalueAtOp);
  const totalValueCurrency = totalValue && countervalueTicker ? countervalueTicker : "";
  const feeCurrency = feeValue && asset ? asset : "";

  let quantity = amount;
  if (opType === "OUT" || opType === "FEES") {
    if (amount !== "" && !amount.startsWith("-")) quantity = "-" + amount;
  }

  const type_ = mapType(record["Operation Type"]);
  let priceCurrency = "";
  let pricePerUnit = "";
  if (totalValue !== "" && quantity !== "" && quantity !== "0" && quantity !== "-0") {
    const q = parseFloat(quantity.replace("-", ""));
    if (!Number.isNaN(q) && q !== 0 && countervalueAtOp !== "") {
      const cv = parseFloat(countervalueAtOp);
      if (!Number.isNaN(cv)) {
        priceCurrency = countervalueTicker || "";
        pricePerUnit = String(cv / q);
      }
    }
  }

  const notes = ["Ledger Live", accountName ? `Account: ${accountName}` : null].filter(Boolean).join("; ") || "";
  const status = (record.Status != null ? String(record.Status).trim() : "") || "";

  // Ledger Live export has no destination-address column (Account xpub is our wallet)
  return [
    timestamp,
    SOURCE,
    "",
    hash,
    type_,
    asset,
    quantity,
    priceCurrency,
    pricePerUnit,
    totalValue,
    totalValueCurrency,
    feeValue,
    feeCurrency,
    notes,
    "",
    "", // Ledger has no Memo/Tag
    status,
  ];
}

function readLedgerCsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8");
  const rows = parse(raw, { columns: true, skip_empty_lines: true });
  return rows.filter((r) => r["Operation Date"] && (r["Currency Ticker"] != null || r["Operation Type"] != null));
}

function readMasterSheet(filePath) {
  if (!fs.existsSync(filePath)) return { header: MASTER_HEADER, rows: [] };
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed = parse(raw, { columns: true, skip_empty_lines: true });
  const header = parsed.length ? Object.keys(parsed[0]) : MASTER_HEADER;
  const rows = parsed.map((r) => MASTER_HEADER.map((col) => r[col] ?? ""));
  return { header: MASTER_HEADER, rows };
}

function main() {
  const ledgerDir = path.join(APP_ROOT, "exchanges-logs", "Ledger Crypto Wallet");
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  if (!fs.existsSync(ledgerDir)) {
    console.log("Ledger Crypto Wallet directory not found; skipping.");
    return;
  }

  const files = fs.readdirSync(ledgerDir).filter((f) => f.startsWith("ledgerlive-operations-") && f.endsWith(".csv"));
  let allRows = [];
  for (const file of files.sort()) {
    const filePath = path.join(ledgerDir, file);
    const records = readLedgerCsv(filePath);
    for (const rec of records) {
      allRows.push(rowToNormalized(rec));
    }
  }

  const { header, rows: existingRows } = readMasterSheet(masterFile);
  const existingKeys = new Set(
    existingRows.map((r) => `${r[1]}:${r[2]}:${r[3]}`)
  );

  const newRows = allRows.filter((r) => {
    const key = `${r[1]}:${r[2]}:${r[3]}`;
    return !existingKeys.has(key);
  });

  const merged = [...existingRows, ...newRows];
  merged.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const csv = stringify([MASTER_HEADER, ...merged]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(`Ledger Live: ${files.length} file(s), ${allRows.length} rows, ${newRows.length} new; master-sheet now ${merged.length} rows.`);
}

main();
