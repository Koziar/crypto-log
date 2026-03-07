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
  "total_value_dkk",
  "fee_value",
  "fee_currency",
  "notes",
  "to_addresses",
  "from_addresses",
  "memo_tag",
  "status",
];

const SOURCE = "Ledger";
const ADDRESS_DELIMITER = "|";

function loadOperationDetails(ledgerDir) {
  const detailsPath = path.join(ledgerDir, "ledgerlive-operation-details.json");
  if (!fs.existsSync(detailsPath)) return new Map();
  const raw = fs.readFileSync(detailsPath, "utf-8");
  let list;
  try {
    list = JSON.parse(raw);
  } catch {
    return new Map();
  }
  if (!Array.isArray(list)) return new Map();
  const map = new Map();
  for (const op of list) {
    const hash = (op.blockchain_tx_id || "").trim();
    const type = (op.type || "").trim().toLowerCase();
    const asset = (op.asset || "").trim().toUpperCase();
    if (!hash || !type || !asset) continue;
    const key = `${hash}:${type}:${asset}`;
    map.set(key, {
      from_addresses: Array.isArray(op.from_addresses) ? op.from_addresses : [],
      to_addresses: Array.isArray(op.to_addresses) ? op.to_addresses : [],
    });
  }
  return map;
}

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

  // Addresses from details file when provided (pipe-separated for multiple)
  const to_addresses = (record._details?.to_addresses && record._details.to_addresses.length)
    ? record._details.to_addresses.join("|")
    : "";
  const from_addresses = (record._details?.from_addresses && record._details.from_addresses.length)
    ? record._details.from_addresses.join("|")
    : "";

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
    "", // total_value_dkk: filled by fill-dkk-values.js
    feeValue,
    feeCurrency,
    notes,
    to_addresses,
    from_addresses,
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
  const ledgerDir = path.join(APP_ROOT, "exchanges-logs", "Ledger Crypto Wallet");
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  console.log("--- normalize-ledger ---");

  if (!fs.existsSync(ledgerDir)) {
    console.log("Ledger Crypto Wallet directory not found; skipping.");
    return;
  }

  const detailsMap = loadOperationDetails(ledgerDir);
  console.log("Loaded operation details:", detailsMap.size, "entries.");
  const idx = {
    source: MASTER_HEADER.indexOf("source"),
    blockchain_tx_id: MASTER_HEADER.indexOf("blockchain_tx_id"),
    type: MASTER_HEADER.indexOf("type"),
    asset: MASTER_HEADER.indexOf("asset"),
    to_addresses: MASTER_HEADER.indexOf("to_addresses"),
    from_addresses: MASTER_HEADER.indexOf("from_addresses"),
  };

  const files = fs.readdirSync(ledgerDir).filter((f) => f.startsWith("ledgerlive-operations-") && f.endsWith(".csv"));
  let allRows = [];
  for (const file of files.sort()) {
    const filePath = path.join(ledgerDir, file);
    const records = readLedgerCsv(filePath);
    for (const rec of records) {
      const opType = (rec["Operation Type"] || "").trim().toUpperCase();
      const amountRaw = parseNum(rec["Operation Amount"]);
      if ((opType === "OUT" || opType === "FEES") && (amountRaw === "0" || parseFloat(amountRaw) === 0)) continue;
      const hash = (rec["Operation Hash"] || "").trim();
      const type_ = mapType(rec["Operation Type"]);
      const asset = (rec["Currency Ticker"] || "").trim().toUpperCase();
      const detailsKey = `${hash}:${type_}:${asset}`;
      rec._details = detailsMap.get(detailsKey) || null;
      allRows.push(rowToNormalized(rec));
    }
  }

  console.log("Read", files.length, "Ledger operation file(s):", allRows.length, "rows.");

  const { header, rows: existingRows } = readMasterSheet(masterFile);
  const typeIdx = MASTER_HEADER.indexOf("type");
  const quantityIdx = MASTER_HEADER.indexOf("quantity");
  const sourceIdx = MASTER_HEADER.indexOf("source");
  const rowsWithoutZeroLedgerOut = existingRows.filter((r) => {
    if (r[sourceIdx] !== SOURCE) return true;
    const type_ = (r[typeIdx] || "").trim().toLowerCase();
    const qty = parseFloat(String(r[quantityIdx] || "").replace(/,/g, ""));
    if ((type_ === "send" || type_ === "fee") && (qty === 0 || qty === -0)) return false;
    return true;
  });
  const existingKeys = new Set(
    rowsWithoutZeroLedgerOut.map((r) => `${r[1]}:${r[2]}:${r[3]}`)
  );

  const newRows = allRows.filter((r) => {
    const key = `${r[1]}:${r[2]}:${r[3]}`;
    return !existingKeys.has(key);
  });

  console.log(
    "Existing:", rowsWithoutZeroLedgerOut.length, ". New:", newRows.length, ". Merged:", rowsWithoutZeroLedgerOut.length + newRows.length, "."
  );

  let merged = [...rowsWithoutZeroLedgerOut, ...newRows];
  merged.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  // Enrich every Ledger row with details when available (new and existing)
  let enriched = 0;
  for (const row of merged) {
    if (row[idx.source] !== SOURCE) continue;
    const hash = (row[idx.blockchain_tx_id] || "").trim();
    const type_ = (row[idx.type] || "").trim().toLowerCase();
    const asset = (row[idx.asset] || "").trim().toUpperCase();
    if (!hash || !type_ || !asset) continue;
    const details = detailsMap.get(`${hash}:${type_}:${asset}`);
    if (!details) continue;
    if (details.to_addresses.length) row[idx.to_addresses] = details.to_addresses.join(ADDRESS_DELIMITER);
    if (details.from_addresses.length) row[idx.from_addresses] = details.from_addresses.join(ADDRESS_DELIMITER);
    enriched++;
  }

  console.log("Enriched", enriched, "Ledger rows with addresses.");

  const csv = stringify([MASTER_HEADER, ...merged]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(`Ledger Live: ${files.length} file(s), ${allRows.length} rows, ${newRows.length} new; ${enriched} rows enriched with addresses; master-sheet now ${merged.length} rows.`);
}

main();
