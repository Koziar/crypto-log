/**
 * Normalize Bittrex Order History exports (trades) to master-sheet schema.
 * Reads BittrexOrderHistory_*.csv from exchanges-logs/Bittrex/, emits convert_out + convert_in
 * rows per trade, merges into public/master-sheet.csv.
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

function parseNum(s) {
  if (s == null || String(s).trim() === "") return "";
  return String(s).trim().replace(/,/g, "");
}

function row(record, leg, opts) {
  const { type_, asset, quantity, price_currency, price_per_unit, total_value, total_value_currency, fee_value, fee_currency, exchange_tx_id } = opts;
  const ts = record["Time (UTC)"] || "";
  let timestamp = ts;
  if (ts && ts.length >= 19) {
    const normalized = ts.trim().replace(" ", "T");
    const withZ = /Z$/i.test(normalized) ? normalized : normalized + "Z";
    timestamp = toCopenhagenISO(withZ);
  }
  const notes = (record.Notes || "").trim();

  return [
    timestamp,
    SOURCE,
    exchange_tx_id,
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
    "", // to_addresses: Bittrex Order History has no address column (trades only)
    "", // from_addresses
    "", // no Memo/Tag
    "", // no Status
  ];
}

function tradeToRows(record) {
  const txid = (record.TXID || "").trim();
  const transaction = (record.Transaction || "").trim();
  const base = (record.Base || "").trim();
  const quote = (record.Quote || "").trim();
  const quantityBase = parseNum(record["Quantity (Base)"]);
  const price = parseNum(record.Price);
  const totalQuote = parseNum(record["Total (Quote)"]);
  const feesQuote = parseNum(record["Fees (Quote)"]);
  const out = [];

  const totalValueCurrency = quote;
  const feeCurrency = quote;
  const feeValue = feesQuote;

  if (transaction === "Sold") {
    // You sold Base for Quote: convert_out Base, convert_in Quote
    const totalValueOut = totalQuote;
    const pricePerUnitBase = price;
    out.push(
      row(record, "out", {
        type_: "convert_out",
        asset: base,
        quantity: quantityBase.startsWith("-") ? quantityBase : "-" + quantityBase,
        price_currency: quote,
        price_per_unit: pricePerUnitBase,
        total_value: totalValueOut,
        total_value_currency: totalValueCurrency,
        fee_value: feeValue,
        fee_currency: feeCurrency,
        exchange_tx_id: txid ? `${txid}-out` : "",
      })
    );
    const qQuote = totalQuote;
    out.push(
      row(record, "in", {
        type_: "convert_in",
        asset: quote,
        quantity: qQuote,
        price_currency: "",
        price_per_unit: "",
        total_value: totalValueOut,
        total_value_currency: totalValueCurrency,
        fee_value: "",
        fee_currency: "",
        exchange_tx_id: txid ? `${txid}-in` : "",
      })
    );
  } else if (transaction === "Bought") {
    // You bought Base with Quote: convert_out Quote (you pay Quote), convert_in Base (you receive Base)
    const totalValueOut = totalQuote;
    const quoteQuantity = totalQuote
      ? (totalQuote.startsWith("-") ? totalQuote : "-" + totalQuote)
      : "";
    out.push(
      row(record, "out", {
        type_: "convert_out",
        asset: quote,
        quantity: quoteQuantity,
        price_currency: "",
        price_per_unit: "",
        total_value: totalValueOut,
        total_value_currency: totalValueCurrency,
        fee_value: feeValue,
        fee_currency: feeCurrency,
        exchange_tx_id: txid ? `${txid}-out` : "",
      })
    );
    out.push(
      row(record, "in", {
        type_: "convert_in",
        asset: base,
        quantity: quantityBase,
        price_currency: quote,
        price_per_unit: price,
        total_value: totalValueOut,
        total_value_currency: totalValueCurrency,
        fee_value: "",
        fee_currency: "",
        exchange_tx_id: txid ? `${txid}-in` : "",
      })
    );
  }
  return out;
}

function readOrderHistoryCsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8");
  const lines = raw.split(/\r?\n/);
  let start = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes("TXID") && lines[i].includes("Time (UTC)")) {
      start = i;
      break;
    }
  }
  const csvContent = lines.slice(start).join("\n");
  const rows = parse(csvContent, { columns: true, skip_empty_lines: true });
  return rows.filter((r) => r.TXID && r["Time (UTC)"]);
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
  console.log("--- normalize-bittrex-orders ---");

  const bittrexDir = path.join(APP_ROOT, "exchanges-logs", "Bittrex");
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  const orderFiles = fs.readdirSync(bittrexDir).filter((f) => f.startsWith("BittrexOrderHistory_") && f.endsWith(".csv"));
  console.log("Found", orderFiles.length, "order history file(s).");

  let allRows = [];
  for (const file of orderFiles.sort()) {
    const filePath = path.join(bittrexDir, file);
    const records = readOrderHistoryCsv(filePath);
    const rowsFromFile = records.flatMap((rec) => tradeToRows(rec));
    allRows.push(...rowsFromFile);
    console.log("  Read", file, ":", rowsFromFile.length, "rows");
  }

  const { header, rows: existingRows } = readMasterSheet(masterFile);
  const existingKeys = new Set(
    existingRows.map((r) => `${r[1]}:${r[2]}:${r[3]}`)
  );

  const newRows = allRows.filter((r) => {
    const key = `${r[1]}:${r[2]}:${r[3]}`;
    return !existingKeys.has(key);
  });

  console.log("Existing:", existingRows.length, ". New:", newRows.length, ". Merged:", existingRows.length + newRows.length, ".");

  const merged = [...existingRows, ...newRows];
  merged.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const csv = stringify([MASTER_HEADER, ...merged]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(`Bittrex Order History: ${orderFiles.length} file(s), ${allRows.length} rows (${allRows.length / 2} trades), ${newRows.length} new; master-sheet now ${merged.length} rows.`);
}

main();
