/**
 * Match self-transfers across sources in the master sheet.
 *
 * Reads public/master-sheet.csv, assigns a stable UUID to every row (row_id),
 * then identifies send↔receive pairs that represent the same crypto moving
 * between the user's own accounts (e.g. Ledger → Binance).
 *
 * Three matching passes run in priority order:
 *   Pass 1 – shared blockchain_tx_id (deterministic, highest confidence)
 *   Pass 2 – shared to_address + amount + time window (high confidence)
 *   Pass 3 – heuristic: same asset, close timestamp, compatible amounts (medium confidence)
 *
 * Output: the same CSV with two appended columns: row_id, matched_row_id.
 * matched_row_id is recomputed from scratch on every run.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "..");

const FIAT_ASSETS = new Set(["EUR", "USD", "GBP", "DKK", "SEK", "NOK", "CHF", "PLN", "CZK", "TRY", "JPY", "AUD", "BRL", "RUB", "UAH"]);
const DUST_THRESHOLD = 0.000001;

// ── helpers ──

function uuidV4() {
  const bytes = crypto.randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 1
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

function parseTS(s) {
  if (!s) return NaN;
  const d = new Date(s);
  return d.getTime();
}

function absQty(q) {
  if (!q) return 0;
  const n = parseFloat(String(q).replace(/,/g, ""));
  return Number.isNaN(n) ? 0 : Math.abs(n);
}

function normalizeAddress(addr) {
  if (!addr) return "";
  const trimmed = addr.trim();
  if (/^0x[0-9a-fA-F]+$/.test(trimmed)) return trimmed.toLowerCase();
  return trimmed;
}

// ── CSV I/O ──

function readMasterSheet(filePath) {
  if (!fs.existsSync(filePath)) {
    console.error("master-sheet.csv not found at", filePath);
    process.exit(1);
  }
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed = parse(raw, { columns: true, skip_empty_lines: true });
  if (!parsed.length) {
    console.error("master-sheet.csv is empty");
    process.exit(1);
  }
  return parsed;
}

function writeMasterSheet(filePath, rows, header) {
  const arrayRows = rows.map((r) => header.map((col) => r[col] ?? ""));
  const csv = stringify([header, ...arrayRows]);
  fs.writeFileSync(filePath, csv, "utf-8");
}

// ── eligibility ──

function isEligible(row) {
  const type = (row.type || "").trim();
  if (type !== "send" && type !== "receive") return false;

  const asset = (row.asset || "").trim().toUpperCase();
  if (FIAT_ASSETS.has(asset)) return false;

  const qty = absQty(row.quantity);
  if (qty < DUST_THRESHOLD) return false;

  return true;
}

// ── amount checks ──

function amountsCompatible(sendQty, recvQty) {
  if (sendQty <= 0 || recvQty <= 0) return false;
  // Send amount should be >= receive amount (sender pays the network fee)
  if (sendQty < recvQty * 0.99) return false; // allow tiny rounding where recv is slightly larger

  const diff = sendQty - recvQty;
  const ratio = diff / sendQty;

  if (sendQty >= 1000) {
    return ratio <= 0.02; // large amounts: 2% max fee
  }
  if (sendQty < 0.001) {
    return diff < 0.0001; // tiny amounts: absolute threshold
  }
  // Network fees on small crypto transfers (especially BTC) can be 5-8% of the amount.
  // 8% is conservative enough given the other constraints (same asset, diff source, close time).
  return ratio <= 0.08;
}

// ── Pass 1: shared blockchain_tx_id ──

function pass1(rows, paired) {
  const byTxId = new Map();
  for (let i = 0; i < rows.length; i++) {
    const txId = (rows[i].blockchain_tx_id || "").trim();
    if (!txId) continue;
    if (!byTxId.has(txId)) byTxId.set(txId, []);
    byTxId.get(txId).push(i);
  }

  let count = 0;
  for (const [, indices] of byTxId) {
    if (indices.length < 2) continue;

    const sends = indices.filter(
      (i) => !paired.has(i) && isEligible(rows[i]) && rows[i].type === "send"
    );
    const receives = indices.filter(
      (i) => !paired.has(i) && isEligible(rows[i]) && rows[i].type === "receive"
    );

    for (const si of sends) {
      const sr = rows[si];
      for (const ri of receives) {
        if (paired.has(si) || paired.has(ri)) continue;
        const rr = rows[ri];
        if (sr.source === rr.source) continue;
        if (sr.asset !== rr.asset) continue;

        rows[si].matched_row_id = rows[ri].row_id;
        rows[ri].matched_row_id = rows[si].row_id;
        paired.add(si);
        paired.add(ri);
        count++;
        break;
      }
    }
  }
  return count;
}

// ── Pass 2: shared to_addresses ──
// Match when any of the send's to_addresses equals any of a receive's to_addresses (pipe-separated in CSV).
function getToAddresses(row) {
  const raw = (row.to_addresses || "").trim();
  if (!raw) return [];
  return String(raw)
    .split("|")
    .map((a) => normalizeAddress(a.trim()))
    .filter(Boolean);
}

function pass2(rows, paired) {
  // Build an index: normalized address → list of row indices (receives that have this address in to_addresses)
  const recvByAddr = new Map();
  for (let i = 0; i < rows.length; i++) {
    if (paired.has(i)) continue;
    if (!isEligible(rows[i])) continue;
    if (rows[i].type !== "receive") continue;
    const addrs = getToAddresses(rows[i]);
    for (const addr of addrs) {
      if (!recvByAddr.has(addr)) recvByAddr.set(addr, []);
      recvByAddr.get(addr).push(i);
    }
  }

  let count = 0;
  const sendIndices = [];
  for (let i = 0; i < rows.length; i++) {
    if (paired.has(i)) continue;
    if (!isEligible(rows[i])) continue;
    if (rows[i].type !== "send") continue;
    if (getToAddresses(rows[i]).length === 0) continue;
    sendIndices.push(i);
  }

  for (const si of sendIndices) {
    if (paired.has(si)) continue;
    const sr = rows[si];
    const sendAddrs = getToAddresses(sr);
    const candidateSet = new Set();
    for (const addr of sendAddrs) {
      const list = recvByAddr.get(addr);
      if (list) for (const ri of list) candidateSet.add(ri);
    }
    const candidates = [...candidateSet];
    if (candidates.length === 0) continue;

    const sendTs = parseTS(sr.timestamp);
    const sendQty = absQty(sr.quantity);
    if (Number.isNaN(sendTs) || sendQty <= 0) continue;

    let bestRi = -1;
    let bestDelta = Infinity;

    for (const ri of candidates) {
      if (paired.has(ri)) continue;
      const rr = rows[ri];
      if (sr.source === rr.source) continue;
      if (sr.asset !== rr.asset) continue;

      const recvTs = parseTS(rr.timestamp);
      if (Number.isNaN(recvTs)) continue;

      // Receive should be after send (allow 30s clock skew before, 30 min after)
      const deltaSec = (recvTs - sendTs) / 1000;
      if (deltaSec < -30 || deltaSec > 1800) continue;

      const recvQty = absQty(rr.quantity);
      if (!amountsCompatible(sendQty, recvQty)) continue;

      const absDelta = Math.abs(deltaSec);
      if (absDelta < bestDelta) {
        bestDelta = absDelta;
        bestRi = ri;
      }
    }

    if (bestRi >= 0) {
      rows[si].matched_row_id = rows[bestRi].row_id;
      rows[bestRi].matched_row_id = rows[si].row_id;
      paired.add(si);
      paired.add(bestRi);
      count++;
    }
  }

  return count;
}

// ── Pass 3: heuristic (timestamp + amount) ──

function pass3(rows, paired, confirmedSourcePairs) {
  // Collect unpaired sends, sorted chronologically
  const sends = [];
  for (let i = 0; i < rows.length; i++) {
    if (paired.has(i)) continue;
    if (!isEligible(rows[i])) continue;
    if (rows[i].type !== "send") continue;
    sends.push(i);
  }
  sends.sort((a, b) => {
    const ta = parseTS(rows[a].timestamp);
    const tb = parseTS(rows[b].timestamp);
    return ta - tb;
  });

  // Collect unpaired receives
  const receives = [];
  for (let i = 0; i < rows.length; i++) {
    if (paired.has(i)) continue;
    if (!isEligible(rows[i])) continue;
    if (rows[i].type !== "receive") continue;
    receives.push(i);
  }

  let count = 0;

  for (const si of sends) {
    if (paired.has(si)) continue;
    const sr = rows[si];
    const sendTs = parseTS(sr.timestamp);
    const sendQty = absQty(sr.quantity);
    if (Number.isNaN(sendTs) || sendQty <= 0) continue;

    let bestRi = -1;
    let bestScore = Infinity; // lower is better

    for (const ri of receives) {
      if (paired.has(ri)) continue;
      const rr = rows[ri];
      if (sr.source === rr.source) continue;
      if (sr.asset !== rr.asset) continue;

      const recvTs = parseTS(rr.timestamp);
      if (Number.isNaN(recvTs)) continue;

      // Time window: recv between 30s before and 10 min after send
      const deltaSec = (recvTs - sendTs) / 1000;
      if (deltaSec < -30 || deltaSec > 600) continue;

      const recvQty = absQty(rr.quantity);
      if (!amountsCompatible(sendQty, recvQty)) continue;

      // Score: prefer smaller time delta, then smaller amount diff, then known source pair
      const absDelta = Math.abs(deltaSec);
      const amountDiff = Math.abs(sendQty - recvQty) / sendQty;

      // Bonus for confirmed source pairs from earlier passes
      const pairKey = [sr.source, rr.source].sort().join(":");
      const knownPairBonus = confirmedSourcePairs.has(pairKey) ? 0 : 100;

      const score = absDelta + amountDiff * 1000 + knownPairBonus;

      if (score < bestScore) {
        bestScore = score;
        bestRi = ri;
      }
    }

    if (bestRi >= 0) {
      rows[si].matched_row_id = rows[bestRi].row_id;
      rows[bestRi].matched_row_id = rows[si].row_id;
      paired.add(si);
      paired.add(bestRi);
      count++;
    }
  }

  return count;
}

// ── propagate value between matched send/receive pairs ──
// When one side has total_value but the other doesn't (e.g. Bittrex has no data, partner does),
// copy value from the side that has it to the side that doesn't.
function propagateValueBetweenMatchedPairs(rows) {
  let propagated = 0;
  const processed = new Set();

  for (let i = 0; i < rows.length; i++) {
    if (processed.has(i) || !rows[i].matched_row_id) continue;

    const partnerId = rows[i].matched_row_id;
    const pi = rows.findIndex((r) => r.row_id === partnerId);
    if (pi < 0) continue;

    const a = rows[i];
    const b = rows[pi];
    const sendRow = a.type === "send" ? a : b;
    const recvRow = a.type === "send" ? b : a;

    processed.add(i);
    processed.add(pi);

    const sendTotal = (sendRow.total_value || "").trim();
    const recvTotal = (recvRow.total_value || "").trim();
    const sendPrice = parseFloat(String(sendRow.price_per_unit || "").replace(/,/g, ""));
    const recvPrice = parseFloat(String(recvRow.price_per_unit || "").replace(/,/g, ""));
    const sendQty = absQty(sendRow.quantity);
    const recvQty = absQty(recvRow.quantity);

    if (sendQty <= 0 || recvQty <= 0) continue;

    let sourceRow, targetRow, sourceQty, targetQty;
    if (sendTotal !== "" || !Number.isNaN(sendPrice)) {
      sourceRow = sendRow;
      targetRow = recvRow;
      sourceQty = sendQty;
      targetQty = recvQty;
    } else if (recvTotal !== "" || !Number.isNaN(recvPrice)) {
      sourceRow = recvRow;
      targetRow = sendRow;
      sourceQty = recvQty;
      targetQty = sendQty;
    } else {
      continue;
    }

    if ((targetRow.total_value || "").trim() !== "") continue; // target already has value

    let pricePerUnit = parseFloat(String(sourceRow.price_per_unit || "").replace(/,/g, ""));
    const sourceTotal = parseFloat(String(sourceRow.total_value || "").replace(/,/g, ""));
    if (Number.isNaN(pricePerUnit) && !Number.isNaN(sourceTotal) && sourceTotal !== 0) {
      pricePerUnit = Math.abs(sourceTotal) / sourceQty;
    }
    if (Number.isNaN(pricePerUnit) || pricePerUnit <= 0) continue;

    const currency = (sourceRow.price_currency || sourceRow.total_value_currency || "USD").trim() || "USD";

    targetRow.price_per_unit = String(pricePerUnit);
    targetRow.price_currency = currency;
    const magnitude = targetQty * pricePerUnit;
    // total_value is signed: negative for sends (outflows), positive for receives
    targetRow.total_value =
      targetRow.type === "send" ? String(-magnitude) : String(magnitude);
    targetRow.total_value_currency = currency;
    propagated++;
  }

  return propagated;
}

// ── main ──

function main() {
  const masterFile = path.join(APP_ROOT, "public", "master-sheet.csv");
  const rows = readMasterSheet(masterFile);

  console.log("--- match-transfers ---\nRead", masterFile, `(${rows.length} rows).`);

  // Determine header from first row, adding new columns if missing
  const existingHeader = Object.keys(rows[0]);
  const header = [...existingHeader];
  if (!header.includes("row_id")) header.push("row_id");
  if (!header.includes("matched_row_id")) header.push("matched_row_id");

  // 1. Assign stable UUIDs (preserve existing)
  let newIds = 0;
  for (const row of rows) {
    if (!row.row_id || row.row_id.trim() === "") {
      row.row_id = uuidV4();
      newIds++;
    }
    // Always clear matched_row_id – recomputed from scratch
    row.matched_row_id = "";
  }
  console.log(`Assigned ${newIds} new row_id UUIDs (${rows.length - newIds} preserved).`);

  const paired = new Set();

  // Pass 1
  console.log("\nPass 1: matching by shared blockchain_tx_id...");
  const p1 = pass1(rows, paired);
  console.log(`Pass 1 (shared blockchain_tx_id): ${p1} pairs matched.`);

  // Collect confirmed source pairs for Pass 3 tie-breaking
  const confirmedSourcePairs = new Set();
  for (const i of paired) {
    const matchedId = rows[i].matched_row_id;
    const partner = rows.find((r) => r.row_id === matchedId);
    if (partner) {
      const key = [rows[i].source, partner.source].sort().join(":");
      confirmedSourcePairs.add(key);
    }
  }

  // Pass 2
  console.log("\nPass 2: matching by shared to_addresses...");
  const p2 = pass2(rows, paired);
  console.log(`Pass 2 (shared to_addresses): ${p2} pairs matched.`);

  // Update confirmed source pairs after Pass 2
  for (const i of paired) {
    const matchedId = rows[i].matched_row_id;
    const partner = rows.find((r) => r.row_id === matchedId);
    if (partner) {
      const key = [rows[i].source, partner.source].sort().join(":");
      confirmedSourcePairs.add(key);
    }
  }

  // Pass 3
  console.log("\nPass 3: heuristic timestamp+amount matching...");
  const p3 = pass3(rows, paired, confirmedSourcePairs);
  console.log(`Pass 3 (heuristic timestamp+amount): ${p3} pairs matched.`);

  const totalPairs = p1 + p2 + p3;
  const totalPairedRows = paired.size;

  // Count unmatched eligible sends/receives
  let unmatchedSends = 0;
  let unmatchedRecvs = 0;
  for (let i = 0; i < rows.length; i++) {
    if (paired.has(i)) continue;
    if (!isEligible(rows[i])) continue;
    if (rows[i].type === "send") unmatchedSends++;
    if (rows[i].type === "receive") unmatchedRecvs++;
  }

  console.log(
    `\nSummary: ${totalPairs} pairs (${totalPairedRows} rows). ` +
    `Unmatched eligible: ${unmatchedSends} sends, ${unmatchedRecvs} receives.`
  );

  const propagated = propagateValueBetweenMatchedPairs(rows);
  if (propagated > 0) {
    console.log(`Propagated total_value for ${propagated} paired row(s) missing price data.`);
  }

  // Log matched pairs for verification
  console.log("\nMatched pairs:");
  const logged = new Set();
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].matched_row_id || logged.has(i)) continue;
    const partnerId = rows[i].matched_row_id;
    const pi = rows.findIndex((r) => r.row_id === partnerId);
    if (pi < 0) continue;
    logged.add(i);
    logged.add(pi);

    const a = rows[i];
    const b = rows[pi];
    const sendRow = a.type === "send" ? a : b;
    const recvRow = a.type === "send" ? b : a;
    console.log(
      `  ${sendRow.source} ${sendRow.type} ${sendRow.asset} ${sendRow.quantity} (${sendRow.timestamp.slice(0, 19)})` +
      ` ↔ ${recvRow.source} ${recvRow.type} ${recvRow.asset} ${recvRow.quantity} (${recvRow.timestamp.slice(0, 19)})`
    );
  }

  writeMasterSheet(masterFile, rows, header);
  console.log(`\nWrote ${rows.length} rows to ${masterFile}`);
}

main();
