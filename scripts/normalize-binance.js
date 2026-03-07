/**
 * Normalize Binance XLSX exports to master-sheet schema.
 * Reads Binance-*.xlsx files from exchanges-logs/Binance/, merges into public/master-sheet.csv.
 * Input times are interpreted as UTC+1 (per export header "Period(UTC+1)"), then normalized to Copenhagen ISO.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import XLSX from "xlsx";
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

const SOURCE = "Binance";

const KNOWN_QUOTES = [
  "USDT",
  "USDC",
  "FDUSD",
  "BUSD",
  "TUSD",
  "EUR",
  "USD",
  "BTC",
  "ETH",
  "BNB",
  "TRY",
  "GBP",
  "AUD",
  "BRL",
  "RUB",
  "UAH",
  "JPY",
];

function clean(v) {
  if (v == null) return "";
  return String(v).trim();
}

function parseNumberToken(v) {
  const s = clean(v).replace(/,/g, "");
  if (!s) return "";
  return /^[-+]?\d+(?:\.\d+)?$/.test(s) ? s : "";
}

function parseAmountAsset(v) {
  const s = clean(v).replace(/,/g, "");
  if (!s) return { amount: "", asset: "" };
  const m = s.match(/^([-+]?\d+(?:\.\d+)?)(?:\s*([A-Za-z0-9._-]+))?$/);
  if (!m) return { amount: "", asset: "" };
  return {
    amount: m[1] || "",
    asset: m[2] ? m[2].toUpperCase() : "",
  };
}

function parsePriceField(v) {
  const s = clean(v).replace(/,/g, "");
  if (!s) return { value: "", base: "", quote: "" };

  // e.g. "1 USDT=0.99974 USDC"
  let m = s.match(/^1\s*([A-Za-z0-9._-]+)\s*=\s*([-+]?\d+(?:\.\d+)?)\s*([A-Za-z0-9._-]+)$/);
  if (m) {
    return {
      value: m[2],
      base: m[1].toUpperCase(),
      quote: m[3].toUpperCase(),
    };
  }

  // e.g. "25889.215 BTC/EUR"
  m = s.match(/^([-+]?\d+(?:\.\d+)?)\s*([A-Za-z0-9._-]+)\s*\/\s*([A-Za-z0-9._-]+)$/);
  if (m) {
    return {
      value: m[1],
      base: m[2].toUpperCase(),
      quote: m[3].toUpperCase(),
    };
  }

  // e.g. "1.1766"
  m = s.match(/^([-+]?\d+(?:\.\d+)?)$/);
  if (m) return { value: m[1], base: "", quote: "" };

  return { value: "", base: "", quote: "" };
}

function splitPair(pairRaw, fallbackBase = "", fallbackQuote = "") {
  const p = clean(pairRaw).toUpperCase();
  if (!p) return { base: fallbackBase, quote: fallbackQuote };

  if (p.includes("/")) {
    const [base, quote] = p.split("/");
    return { base: clean(base), quote: clean(quote) };
  }
  if (p.includes("-")) {
    const [base, quote] = p.split("-");
    return { base: clean(base), quote: clean(quote) };
  }
  if (p.includes("_")) {
    const [base, quote] = p.split("_");
    return { base: clean(base), quote: clean(quote) };
  }

  for (const q of KNOWN_QUOTES) {
    if (p.endsWith(q) && p.length > q.length) {
      return { base: p.slice(0, -q.length), quote: q };
    }
  }

  return { base: fallbackBase, quote: fallbackQuote };
}

function toNegative(amount) {
  if (!amount) return "";
  return amount.startsWith("-") ? amount : `-${amount}`;
}

function stableId(prefix, parts) {
  const key = parts.map((x) => clean(x)).join("|");
  const digest = crypto.createHash("sha1").update(key).digest("hex").slice(0, 16);
  return `${prefix}-${digest}`;
}

function parseBinanceTimeUtcPlus1(v) {
  const s = clean(v);
  if (!s) return "";

  // Binance exports in these files use YY-MM-DD HH:mm:ss.
  let m = s.match(/^(\d{2})-(\d{2})-(\d{2})\s+(\d{2}:\d{2}:\d{2})$/);
  if (m) {
    const yyyy = `20${m[1]}`;
    const iso = `${yyyy}-${m[2]}-${m[3]}T${m[4]}+01:00`;
    return toCopenhagenISO(iso);
  }

  // Fallback: YYYY-MM-DD HH:mm:ss
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}:\d{2}:\d{2})$/);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}+01:00`;
    return toCopenhagenISO(iso);
  }

  // If already ISO-like, still treat as UTC+1 if no timezone is present.
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && !/[zZ]|[+-]\d{2}:\d{2}$/.test(s)) {
    return toCopenhagenISO(`${s}+01:00`);
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return toCopenhagenISO(s);

  return "";
}

function mkRow({
  timestamp = "",
  exchange_tx_id = "",
  blockchain_tx_id = "",
  type = "other",
  asset = "",
  quantity = "",
  price_currency = "",
  price_per_unit = "",
  total_value = "",
  total_value_currency = "",
  total_value_dkk = "",
  fee_value = "",
  fee_currency = "",
  notes = "",
  to_addresses = "",
  from_addresses = "",
  memo_tag = "",
  status = "",
}) {
  return [
    timestamp,
    SOURCE,
    exchange_tx_id,
    blockchain_tx_id,
    type,
    asset,
    quantity,
    price_currency,
    price_per_unit,
    total_value,
    total_value_currency,
    total_value_dkk,
    fee_value,
    fee_currency,
    notes,
    to_addresses,
    from_addresses,
    memo_tag,
    status,
  ];
}

function detectReportType(fileName) {
  const n = fileName.toLowerCase();
  if (n.includes("transaction-history")) return "transaction_history";
  if (n.includes("spot-trade-history")) return "spot_trade";
  if (n.includes("convert-order-history")) return "convert_history";
  if (n.includes("deposit-history") && !n.includes("fiat-")) return "crypto_deposit";
  if (n.includes("withdraw-history") && !n.includes("fiat-")) return "crypto_withdraw";
  if (n.includes("fiat-buy-history")) return "fiat_buy";
  if (n.includes("fiat-sell-history")) return "fiat_sell";
  if (n.includes("fiat-deposit-history")) return "fiat_deposit";
  if (n.includes("fiat-withdraw-history")) return "fiat_withdraw";
  if (n.includes("fiat-exchange-history")) return "fiat_exchange";
  return "unknown";
}

function requiredHeadersFor(type) {
  switch (type) {
    case "transaction_history":
      return ["User ID", "Time", "Account", "Operation", "Coin", "Change", "Remark"];
    case "spot_trade":
      return ["Time", "Pair", "Side", "Price", "Executed", "Amount", "Fee"];
    case "convert_history":
      return ["Time", "Wallet", "Pair", "Type", "Sell", "Buy", "Status"];
    case "crypto_deposit":
      return ["Time", "Coin", "Network", "Amount", "Address", "TXID", "Status"];
    case "crypto_withdraw":
      return ["Time", "Coin", "Network", "Amount", "Fee", "Address", "TXID", "Status"];
    case "fiat_buy":
      return ["Time", "Method", "Spend Amount", "Receive Amount", "Fee", "Price", "Status", "Transaction ID"];
    case "fiat_sell":
      return ["Time", "Method", "Spend Amount", "Receive Amount", "Fee", "Price", "Status", "Transaction ID"];
    case "fiat_deposit":
      return ["Time", "Method", "Deposit Amount", "Receive Amount", "Fee", "Status", "Transaction ID"];
    case "fiat_withdraw":
      return ["Time", "Method", "Withdraw Amount", "Receive Amount", "Fee", "Status", "Transaction ID"];
    case "fiat_exchange":
      return ["Method", "Amount", "Price", "Final Amount", "Created Time", "Status", "Transaction ID"];
    default:
      return [];
  }
}

function mapTransactionHistory(records, fileName) {
  const out = [];

  // These operations are already captured by dedicated Binance exports we import.
  const coveredElsewhere = new Set([
    "Deposit",
    "Sell",
    "Buy",
    "Fee",
    "Binance Convert",
    "Transaction Fee",
    "Transaction Spend",
    "Transaction Buy",
    "Transaction Revenue",
    "Transaction Sold",
    "Buy Crypto With Fiat",
    "Fiat Withdraw",
  ]);

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const operation = clean(rec.Operation);
    if (!operation || coveredElsewhere.has(operation)) continue;

    const timestamp = parseBinanceTimeUtcPlus1(rec.Time);
    const asset = clean(rec.Coin).toUpperCase();
    const quantity = parseNumberToken(rec.Change);
    if (!timestamp || !asset || !quantity) continue;

    let type = "other";
    if (/airdrop/i.test(operation)) {
      type = "reward";
    } else if (/subscription\/redemption|exchange|convert/i.test(operation)) {
      type = quantity.startsWith("-") ? "convert_out" : "convert_in";
    } else {
      type = quantity.startsWith("-") ? "send" : "receive";
    }

    const notes = [
      "Binance Transaction History",
      clean(rec.Account) ? `Account: ${clean(rec.Account)}` : null,
      `Operation: ${operation}`,
      clean(rec.Remark) ? `Remark: ${clean(rec.Remark)}` : null,
    ]
      .filter(Boolean)
      .join("; ");

    out.push(
      mkRow({
        timestamp,
        exchange_tx_id: stableId("binance-th", [
          fileName,
          rec.Time,
          rec["User ID"],
          rec.Account,
          rec.Operation,
          rec.Coin,
          rec.Change,
          rec.Remark,
          i,
        ]),
        type,
        asset,
        quantity,
        notes,
      })
    );
  }

  return out;
}

function readBinanceTable(filePath, reportType) {
  const workbook = XLSX.readFile(filePath, { raw: false });
  const ws = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", blankrows: false });

  const required = requiredHeadersFor(reportType);
  if (!required.length) return [];

  let headerIndex = -1;
  let headerCols = [];
  for (let i = 0; i < rows.length; i++) {
    const row = Array.isArray(rows[i]) ? rows[i] : [];
    const normalized = row.map((v) => clean(v));
    const nonEmptyHeaders = normalized
      .map((h, idx) => ({ h, idx }))
      .filter((x) => x.h !== "");
    const present = new Set(nonEmptyHeaders.map((x) => x.h));
    if (required.every((h) => present.has(h))) {
      headerIndex = i;
      headerCols = nonEmptyHeaders;
      break;
    }
  }

  if (headerIndex < 0) return [];

  const records = [];
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = Array.isArray(rows[i]) ? rows[i] : [];
    const record = {};
    for (const { h, idx } of headerCols) {
      record[h] = clean(row[idx]);
    }

    const values = Object.values(record).map((v) => clean(v));
    if (!values.some((v) => v !== "")) continue;
    if (values[0] === "No data matches the criteria.") continue;
    records.push(record);
  }

  return records;
}

function mapConvertHistory(records, fileName) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const sell = parseAmountAsset(rec.Sell);
    const buy = parseAmountAsset(rec.Buy);
    if (!sell.amount || !buy.amount) continue;

    const timestamp = parseBinanceTimeUtcPlus1(rec.Time);
    const status = clean(rec.Status);
    const pair = clean(rec.Pair);
    const wallet = clean(rec.Wallet);
    const orderType = clean(rec.Type);
    const priceInfo = parsePriceField(rec.Price);
    const txid = stableId("binance-convert", [
      fileName,
      rec.Time,
      rec["Date Updated"],
      pair,
      rec.Sell,
      rec.Buy,
    ]);
    const notes = [
      "Binance Convert",
      wallet ? `Wallet: ${wallet}` : null,
      pair ? `Pair: ${pair}` : null,
      orderType ? `Type: ${orderType}` : null,
    ]
      .filter(Boolean)
      .join("; ");

    const sellToBuyRate =
      parseFloat(sell.amount) !== 0 ? String(parseFloat(buy.amount) / parseFloat(sell.amount)) : "";
    const buyToSellRate =
      parseFloat(buy.amount) !== 0 ? String(parseFloat(sell.amount) / parseFloat(buy.amount)) : "";

    const outPriceCurrency =
      (priceInfo.base === sell.asset && priceInfo.quote) || buy.asset || "";
    const outPricePerUnit =
      (priceInfo.base === sell.asset && priceInfo.value) || sellToBuyRate || "";

    out.push(
      mkRow({
        timestamp,
        exchange_tx_id: `${txid}-out`,
        type: "convert_out",
        asset: sell.asset,
        quantity: toNegative(sell.amount),
        price_currency: outPriceCurrency,
        price_per_unit: outPricePerUnit,
        total_value: buy.amount,
        total_value_currency: buy.asset,
        notes,
        status,
      })
    );

    out.push(
      mkRow({
        timestamp,
        exchange_tx_id: `${txid}-in`,
        type: "convert_in",
        asset: buy.asset,
        quantity: buy.amount,
        price_currency: sell.asset,
        price_per_unit: buyToSellRate,
        total_value: buy.amount,
        total_value_currency: buy.asset,
        notes,
        status,
      })
    );
  }
  return out;
}

function mapCryptoDeposits(records) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const amount = parseNumberToken(rec.Amount);
    if (!amount) continue;
    const status = clean(rec.Status);
    const network = clean(rec.Network);
    const notes = ["Binance Deposit", network ? `Network: ${network}` : null].filter(Boolean).join("; ");
    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec.Time),
        blockchain_tx_id: clean(rec.TXID),
        type: "receive",
        asset: clean(rec.Coin).toUpperCase(),
        quantity: amount,
        notes,
        to_addresses: clean(rec.Address),
        status,
      })
    );
  }
  return out;
}

function mapCryptoWithdrawals(records) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const amount = parseNumberToken(rec.Amount);
    if (!amount) continue;
    const fee = parseNumberToken(rec.Fee);
    const coin = clean(rec.Coin).toUpperCase();
    const status = clean(rec.Status);
    const network = clean(rec.Network);
    const notes = ["Binance Withdrawal", network ? `Network: ${network}` : null].filter(Boolean).join("; ");
    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec.Time),
        blockchain_tx_id: clean(rec.TXID),
        type: "send",
        asset: coin,
        quantity: toNegative(amount),
        fee_value: fee,
        fee_currency: fee ? coin : "",
        notes,
        to_addresses: clean(rec.Address),
        status,
      })
    );
  }
  return out;
}

function mapSpotTrades(records, fileName) {
  const out = [];
  for (const rec of records) {
    const timestamp = parseBinanceTimeUtcPlus1(rec.Time);
    const side = clean(rec.Side).toUpperCase();
    if (!timestamp || !["BUY", "SELL"].includes(side)) continue;

    const executed = parseAmountAsset(rec.Executed);
    const amount = parseAmountAsset(rec.Amount);
    const fee = parseAmountAsset(rec.Fee);
    const pairRaw = clean(rec.Pair).toUpperCase();
    const pair = splitPair(pairRaw, executed.asset, amount.asset);
    const base = executed.asset || pair.base;
    const quote = amount.asset || pair.quote;
    const priceValue = parseNumberToken(rec.Price);

    if (!base || !quote || !executed.amount || !amount.amount) continue;

    const txid = stableId("binance-spot", [
      fileName,
      rec.Time,
      pairRaw,
      side,
      rec.Price,
      rec.Executed,
      rec.Amount,
      rec.Fee,
    ]);
    const notes = `Binance Spot Trade; Pair: ${pairRaw}; Side: ${side}`;

    if (side === "BUY") {
      out.push(
        mkRow({
          timestamp,
          exchange_tx_id: `${txid}-out`,
          type: "convert_out",
          asset: quote,
          quantity: toNegative(amount.amount),
          total_value: amount.amount,
          total_value_currency: quote,
          fee_value: fee.amount,
          fee_currency: fee.asset,
          notes,
        })
      );
      out.push(
        mkRow({
          timestamp,
          exchange_tx_id: `${txid}-in`,
          type: "convert_in",
          asset: base,
          quantity: executed.amount,
          price_currency: quote,
          price_per_unit: priceValue,
          total_value: amount.amount,
          total_value_currency: quote,
          notes,
        })
      );
    } else {
      out.push(
        mkRow({
          timestamp,
          exchange_tx_id: `${txid}-out`,
          type: "convert_out",
          asset: base,
          quantity: toNegative(executed.amount),
          price_currency: quote,
          price_per_unit: priceValue,
          total_value: amount.amount,
          total_value_currency: quote,
          fee_value: fee.amount,
          fee_currency: fee.asset,
          notes,
        })
      );
      out.push(
        mkRow({
          timestamp,
          exchange_tx_id: `${txid}-in`,
          type: "convert_in",
          asset: quote,
          quantity: amount.amount,
          total_value: amount.amount,
          total_value_currency: quote,
          notes,
        })
      );
    }
  }
  return out;
}

function mapFiatBuy(records) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const recv = parseAmountAsset(rec["Receive Amount"]);
    const spend = parseAmountAsset(rec["Spend Amount"]);
    const fee = parseAmountAsset(rec.Fee);
    if (!recv.amount || !recv.asset) continue;
    const price = parsePriceField(rec.Price);
    const priceCurrency = spend.asset || price.quote || "";
    let pricePerUnit = price.value || "";
    if (!pricePerUnit && spend.amount && recv.amount && parseFloat(recv.amount) !== 0) {
      pricePerUnit = String(parseFloat(spend.amount) / parseFloat(recv.amount));
    }

    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec.Time),
        exchange_tx_id: clean(rec["Transaction ID"]),
        type: "buy",
        asset: recv.asset,
        quantity: recv.amount,
        price_currency: priceCurrency,
        price_per_unit: pricePerUnit,
        total_value: spend.amount,
        total_value_currency: spend.asset,
        fee_value: fee.amount,
        fee_currency: fee.asset,
        notes: `Binance Fiat Buy; Method: ${clean(rec.Method)}`,
        status: clean(rec.Status),
      })
    );
  }
  return out;
}

function mapFiatSell(records) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const spend = parseAmountAsset(rec["Spend Amount"]);
    const recv = parseAmountAsset(rec["Receive Amount"]);
    const fee = parseAmountAsset(rec.Fee);
    if (!spend.amount || !spend.asset) continue;
    const price = parsePriceField(rec.Price);
    const priceCurrency = recv.asset || price.quote || "";
    let pricePerUnit = price.value || "";
    if (!pricePerUnit && recv.amount && spend.amount && parseFloat(spend.amount) !== 0) {
      pricePerUnit = String(parseFloat(recv.amount) / parseFloat(spend.amount));
    }

    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec.Time),
        exchange_tx_id: clean(rec["Transaction ID"]),
        type: "sell",
        asset: spend.asset,
        quantity: toNegative(spend.amount),
        price_currency: priceCurrency,
        price_per_unit: pricePerUnit,
        total_value: recv.amount,
        total_value_currency: recv.asset,
        fee_value: fee.amount,
        fee_currency: fee.asset,
        notes: `Binance Fiat Sell; Method: ${clean(rec.Method)}`,
        status: clean(rec.Status),
      })
    );
  }
  return out;
}

function mapFiatDeposit(records) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const deposit = parseAmountAsset(rec["Deposit Amount"]);
    const receive = parseAmountAsset(rec["Receive Amount"]);
    const fee = parseAmountAsset(rec.Fee);
    const asset = receive.asset || deposit.asset;
    const qty = receive.amount || deposit.amount;
    if (!asset || !qty) continue;

    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec.Time),
        exchange_tx_id: clean(rec["Transaction ID"]),
        type: "receive",
        asset,
        quantity: qty,
        total_value: qty,
        total_value_currency: asset,
        fee_value: fee.amount,
        fee_currency: fee.asset,
        notes: `Binance Fiat Deposit; Method: ${clean(rec.Method)}`,
        status: clean(rec.Status),
      })
    );
  }
  return out;
}

function mapFiatWithdraw(records) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const withdraw = parseAmountAsset(rec["Withdraw Amount"]);
    const fee = parseAmountAsset(rec.Fee);
    if (!withdraw.amount || !withdraw.asset) continue;

    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec.Time),
        exchange_tx_id: clean(rec["Transaction ID"]),
        type: "send",
        asset: withdraw.asset,
        quantity: toNegative(withdraw.amount),
        total_value: toNegative(withdraw.amount),
        total_value_currency: withdraw.asset,
        fee_value: fee.amount,
        fee_currency: fee.asset,
        notes: `Binance Fiat Withdraw; Method: ${clean(rec.Method)}`,
        status: clean(rec.Status),
      })
    );
  }
  return out;
}

function mapFiatExchange(records, fileName) {
  const out = [];
  for (const rec of records) {
    if (clean(rec.Status).toLowerCase() === "failed") continue;
    const amount = parseAmountAsset(rec.Amount);
    const finalAmount = parseAmountAsset(rec["Final Amount"]);
    if (!amount.amount || !amount.asset || !finalAmount.amount || !finalAmount.asset) continue;

    const price = parsePriceField(rec.Price);
    const txidRaw = clean(rec["Transaction ID"]);
    const txid =
      txidRaw ||
      stableId("binance-fiat-exchange", [
        fileName,
        rec.Method,
        rec.Amount,
        rec.Price,
        rec["Final Amount"],
        rec["Created Time"],
      ]);

    const notes = `Binance Fiat Exchange; Method: ${clean(rec.Method)}`;
    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec["Created Time"]),
        exchange_tx_id: `${txid}-out`,
        type: "convert_out",
        asset: amount.asset,
        quantity: toNegative(amount.amount),
        price_currency: price.quote || finalAmount.asset,
        price_per_unit: price.value || "",
        total_value: finalAmount.amount,
        total_value_currency: finalAmount.asset,
        notes,
        status: clean(rec.Status),
      })
    );
    out.push(
      mkRow({
        timestamp: parseBinanceTimeUtcPlus1(rec["Created Time"]),
        exchange_tx_id: `${txid}-in`,
        type: "convert_in",
        asset: finalAmount.asset,
        quantity: finalAmount.amount,
        total_value: finalAmount.amount,
        total_value_currency: finalAmount.asset,
        notes,
        status: clean(rec.Status),
      })
    );
  }
  return out;
}

function mapByType(reportType, records, fileName) {
  switch (reportType) {
    case "transaction_history":
      return mapTransactionHistory(records, fileName);
    case "convert_history":
      return mapConvertHistory(records, fileName);
    case "crypto_deposit":
      return mapCryptoDeposits(records);
    case "crypto_withdraw":
      return mapCryptoWithdrawals(records);
    case "spot_trade":
      return mapSpotTrades(records, fileName);
    case "fiat_buy":
      return mapFiatBuy(records);
    case "fiat_sell":
      return mapFiatSell(records);
    case "fiat_deposit":
      return mapFiatDeposit(records);
    case "fiat_withdraw":
      return mapFiatWithdraw(records);
    case "fiat_exchange":
      return mapFiatExchange(records, fileName);
    default:
      return [];
  }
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
  const binanceDir = path.join(APP_ROOT, "exchanges-logs", "Binance");
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");

  console.log("--- normalize-binance ---\nBinance dir:", binanceDir);

  if (!fs.existsSync(binanceDir)) {
    console.log("Binance directory not found; skipping.");
    return;
  }

  const files = fs
    .readdirSync(binanceDir)
    .filter((f) => f.toLowerCase().endsWith(".xlsx"))
    .sort();

  console.log(`Reading ${files.length} XLSX file(s)...`);

  let allRows = [];
  const perTypeCounts = {};

  for (const file of files) {
    const reportType = detectReportType(file);
    const filePath = path.join(binanceDir, file);
    if (reportType === "unknown") continue;
    const records = readBinanceTable(filePath, reportType);
    const rows = mapByType(reportType, records, file);
    allRows.push(...rows);
    perTypeCounts[reportType] = (perTypeCounts[reportType] || 0) + rows.length;
    console.log("  Processed", file, "→", reportType, `(${rows.length} rows)`);
  }

  const { rows: existingRows } = readMasterSheet(masterFile);
  const statusIdx = MASTER_HEADER.indexOf("status");
  const sourceIdx = MASTER_HEADER.indexOf("source");
  const rowsWithoutFailedBinance = existingRows.filter((r) => {
    if (r[sourceIdx] !== "Binance") return true;
    const st = (r[statusIdx] || "").trim().toLowerCase();
    return st !== "failed";
  });
  const existingKeys = new Set(rowsWithoutFailedBinance.map((r) => `${r[1]}:${r[2]}:${r[3]}`));

  const newRows = allRows.filter((r) => {
    const key = `${r[1]}:${r[2]}:${r[3]}`;
    return !existingKeys.has(key);
  });

  console.log(
    `Existing master: ${rowsWithoutFailedBinance.length} rows. New: ${newRows.length}. Merged: ${rowsWithoutFailedBinance.length + newRows.length}.`
  );

  const merged = [...rowsWithoutFailedBinance, ...newRows];
  merged.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  console.log("Writing master-sheet...");
  const csv = stringify([MASTER_HEADER, ...merged]);
  fs.writeFileSync(masterFile, csv, "utf-8");
  console.log(
    `Binance XLSX: ${files.length} file(s), ${allRows.length} rows, ${newRows.length} new; master-sheet now ${merged.length} rows.`
  );
  console.log(`Binance breakdown: ${JSON.stringify(perTypeCounts)}`);
}

main();
