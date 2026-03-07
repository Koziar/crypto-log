import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp } from "lucide-react";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  getExchangeLogoPath,
  getSourceBadgeClass,
  getTypeBadgeClass,
} from "@/lib/ledger-colors";
import { useLedgerStore } from "@/store/ledger-store";
import { isDustRow, useSettingsStore } from "@/store/settings-store";
import type { LedgerRow } from "@/types/ledger";

function filterRows(
  rows: LedgerRow[],
  filters: {
    source: string[];
    type: string[];
    asset: string[];
    year: string[];
  },
  showOnlyMatched: boolean,
  hideDust: boolean,
): LedgerRow[] {
  return rows.filter((r) => {
    if (hideDust && isDustRow(r.total_value_dkk)) return false;
    if (showOnlyMatched && !r.matched_row_id) return false;
    if (filters.source.length > 0 && !filters.source.includes(r.source))
      return false;
    if (filters.type.length > 0 && !filters.type.includes(r.type)) return false;
    if (filters.asset.length > 0 && !filters.asset.includes(r.asset))
      return false;
    if (
      filters.year.length > 0 &&
      !filters.year.includes(r.timestamp.slice(0, 4))
    )
      return false;
    return true;
  });
}

function formatTimestamp(ts: string): { date: string; time: string } {
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) {
      return { date: ts || "—", time: "" };
    }
    const date = d.toLocaleDateString("da-DK", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const h = d.getHours();
    const m = d.getMinutes();
    const s = d.getSeconds();
    const time = [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
    return { date, time };
  } catch {
    return { date: ts, time: "" };
  }
}

function formatNum(s: string, maxFractionDigits = 6) {
  if (s == null || String(s).trim() === "") return "—";
  const n = parseFloat(s);
  if (Number.isNaN(n)) return s;
  const opts = {
    minimumFractionDigits: Math.min(2, maxFractionDigits),
    maximumFractionDigits: maxFractionDigits,
  };
  return n.toLocaleString("da-DK", opts);
}

function formatAddressCell(raw: string | undefined): ReactNode {
  const val = (raw ?? "").trim();
  if (!val) return "—";
  const addresses = val
    .split("|")
    .map((a) => a.trim())
    .filter(Boolean);
  if (addresses.length === 0) return "—";
  const first = addresses[0];
  const display =
    first.length <= 13 ? first : `${first.slice(0, 5)}...${first.slice(-5)}`;
  const title = addresses.length > 1 ? `${addresses.length} addresses` : first;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="cursor-default block truncate" title={title}>
          {addresses.length > 1
            ? `${display} (+${addresses.length - 1})`
            : display}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[400px] break-all">
        {addresses.length > 1
          ? addresses.map((a, i) => <div key={i}>{a}</div>)
          : first}
      </TooltipContent>
    </Tooltip>
  );
}

export function LedgerTable() {
  const rows = useLedgerStore((s) => s.rows);
  const filters = useLedgerStore((s) => s.filters);
  const timestampSort = useLedgerStore((s) => s.timestampSort);
  const setTimestampSort = useLedgerStore((s) => s.setTimestampSort);
  const highlightedRowId = useLedgerStore((s) => s.highlightedRowId);
  const setHighlightedRowId = useLedgerStore((s) => s.setHighlightedRowId);
  const showOnlyMatched = useLedgerStore((s) => s.showOnlyMatched);
  const showIdColumns = useSettingsStore((s) => s.showIdColumns);
  const hideDustTransactions = useSettingsStore((s) => s.hideDustTransactions);

  const rowById = useMemo(() => {
    const map = new Map<string, LedgerRow>();
    for (const r of rows) {
      if (r.row_id) map.set(r.row_id, r);
    }
    return map;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const filtered = filterRows(rows, filters, showOnlyMatched, hideDustTransactions);
    const sorted = [...filtered].sort((a, b) => {
      const cmp = a.timestamp.localeCompare(b.timestamp);
      return timestampSort === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [rows, filters, timestampSort, showOnlyMatched, hideDustTransactions]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  const setRowRef = useCallback(
    (id: string | undefined, el: HTMLTableRowElement | null) => {
      if (!id) return;
      if (el) rowRefs.current.set(id, el);
      else rowRefs.current.delete(id);
    },
    [],
  );

  const handleMatchClick = useCallback(
    (partnerId: string) => {
      setHighlightedRowId(partnerId);
      const el = rowRefs.current.get(partnerId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    [setHighlightedRowId],
  );

  useEffect(() => {
    if (!highlightedRowId) return;
    const timer = setTimeout(() => setHighlightedRowId(null), 3000);
    return () => clearTimeout(timer);
  }, [highlightedRowId, setHighlightedRowId]);

  return (
    <div
      ref={scrollContainerRef}
      className="max-h-[min(70vh,600px)] min-h-[200px] w-full overflow-auto rounded-md border"
    >
      <table className="w-full caption-bottom text-sm border-collapse">
        <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card [&_th]:shadow-[0_1px_0_0_hsl(var(--border))]">
          <TableRow>
            <TableHead className="w-[50px] text-left">#</TableHead>
            <TableHead
              className="w-[140px] cursor-pointer select-none text-left hover:bg-muted"
              onClick={() =>
                setTimestampSort(timestampSort === "asc" ? "desc" : "asc")
              }
              title={
                timestampSort === "asc"
                  ? "Oldest first (click for newest)"
                  : "Newest first (click for oldest)"
              }
            >
              <span className="inline-flex items-center gap-1">
                Timestamp
                {timestampSort === "asc" ? (
                  <ArrowUp className="size-3.5 opacity-70" aria-hidden />
                ) : (
                  <ArrowDown className="size-3.5 opacity-70" aria-hidden />
                )}
              </span>
            </TableHead>
            <TableHead className="w-[120px] text-center">Source</TableHead>
            {showIdColumns && (
              <>
                <TableHead className="w-[100px] text-left">
                  Exchange TX ID
                </TableHead>
                <TableHead className="w-[120px] text-left">
                  Blockchain TX ID
                </TableHead>
              </>
            )}
            <TableHead className="w-[80px] text-center">Type</TableHead>
            <TableHead className="w-[100px] text-right">Quantity</TableHead>
            <TableHead className="w-[100px] text-left">Asset</TableHead>
            <TableHead className="w-[90px] text-right">Price/unit</TableHead>
            <TableHead className="w-[100px] text-right">Total</TableHead>
            <TableHead className="w-[100px] text-right">Total (DKK)</TableHead>
            <TableHead className="w-[80px] text-right">Fee</TableHead>
            <TableHead className="w-[90px] text-right">Fee (DKK)</TableHead>
            <TableHead className="w-[120px] text-left">
              To address(es)
            </TableHead>
            <TableHead className="w-[120px] text-left">
              From address(es)
            </TableHead>
            <TableHead className="w-[140px] text-center">Match</TableHead>
            <TableHead className="min-w-[180px] text-left">Notes</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredRows.map((row: LedgerRow, i: number) => {
            const isHighlighted =
              highlightedRowId != null && row.row_id === highlightedRowId;
            const partner = row.matched_row_id
              ? rowById.get(row.matched_row_id)
              : undefined;
            const isMatchedSend = row.matched_row_id && row.type === "send";
            const isMatchedReceive =
              row.matched_row_id && row.type === "receive";

            const rowBgClass = [
              isMatchedSend &&
                "bg-amber-50/80 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/50",
              isMatchedReceive &&
                "bg-sky-50/80 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-sky-900/50",
              isHighlighted &&
                "ring-2 ring-inset ring-indigo-400/70 dark:ring-indigo-500/50",
              (isMatchedSend || isMatchedReceive || isHighlighted) &&
                "transition-colors duration-300",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <TableRow
                key={
                  row.row_id ||
                  `${row.source}-${row.exchange_tx_id ?? row.blockchain_tx_id ?? ""}-${i}`
                }
                ref={(el) => setRowRef(row.row_id, el)}
                className={rowBgClass}
              >
                <TableCell className="text-left text-muted-foreground font-mono text-xs tabular-nums">
                  {i + 1}
                </TableCell>
                <TableCell className="text-left text-muted-foreground font-mono text-xs">
                  {(() => {
                    const { date, time } = formatTimestamp(row.timestamp);
                    return (
                      <span className="flex flex-col leading-tight">
                        <span>{date}</span>
                        <span className="opacity-80">{time}</span>
                      </span>
                    );
                  })()}
                </TableCell>
                <TableCell className="text-center">
                  <span className="inline-flex items-center justify-center gap-2">
                    <span
                      className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-border"
                      aria-hidden
                    >
                      <img
                        src={getExchangeLogoPath(row.source)}
                        alt=""
                        className="size-5 object-contain"
                        onError={(e) => {
                          e.currentTarget.style.visibility = "hidden";
                        }}
                      />
                    </span>
                    <span className={getSourceBadgeClass(row.source)}>
                      {row.source}
                    </span>
                  </span>
                </TableCell>
                {showIdColumns && (
                  <>
                    <TableCell
                      className="font-mono text-xs text-muted-foreground"
                      title={
                        row.exchange_tx_id ??
                        (row.source === "Coinbase"
                          ? row.source_tx_id
                          : undefined) ??
                        ""
                      }
                    >
                      <span className="block max-w-[100px] truncate">
                        {row.exchange_tx_id ??
                          (row.source === "Coinbase"
                            ? row.source_tx_id
                            : undefined) ??
                          "—"}
                      </span>
                    </TableCell>
                    <TableCell
                      className="font-mono text-xs text-muted-foreground"
                      title={
                        row.blockchain_tx_id ??
                        (row.source === "Bittrex"
                          ? row.source_tx_id
                          : undefined) ??
                        ""
                      }
                    >
                      <span className="block max-w-[120px] truncate">
                        {row.blockchain_tx_id ??
                          (row.source === "Bittrex"
                            ? row.source_tx_id
                            : undefined) ??
                          "—"}
                      </span>
                    </TableCell>
                  </>
                )}
                <TableCell className="text-center">
                  <span className={getTypeBadgeClass(row.type)}>
                    {row.type}
                  </span>
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  {formatNum(row.quantity, 8)}
                </TableCell>
                <TableCell className="text-left font-medium">
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-border"
                      aria-hidden
                    >
                      <img
                        src={`/logos/assets/${row.asset.toLowerCase()}.png`}
                        alt=""
                        className="size-5 object-contain"
                        onError={(e) => {
                          e.currentTarget.style.visibility = "hidden";
                        }}
                      />
                    </span>
                    <span>{row.asset}</span>
                  </span>
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default">
                        {`${formatNum(row.price_per_unit, 2)} ${row.price_currency || ""}`.trim()}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {`${formatNum(row.price_per_unit, 10)} ${row.price_currency || ""}`.trim()}
                    </TooltipContent>
                  </Tooltip>
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default">
                        {`${formatNum(row.total_value, 2)} ${row.total_value_currency || ""}`.trim()}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {`${formatNum(row.total_value, 10)} ${row.total_value_currency || ""}`.trim()}
                    </TooltipContent>
                  </Tooltip>
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default">
                        {`${formatNum(row.total_value_dkk ?? "", 2)} DKK`.trim()}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {`${formatNum(row.total_value_dkk ?? "", 10)} DKK`.trim()}
                    </TooltipContent>
                  </Tooltip>
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default">
                        {`${formatNum(row.fee_value, 2)} ${row.fee_currency || ""}`.trim()}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {`${formatNum(row.fee_value, 10)} ${row.fee_currency || ""}`.trim()}
                    </TooltipContent>
                  </Tooltip>
                </TableCell>
                <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default">
                        {row.fee_dkk
                          ? `${formatNum(row.fee_dkk, 2)} DKK`.trim()
                          : "—"}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {row.fee_dkk
                        ? `${formatNum(row.fee_dkk, 10)} DKK`.trim()
                        : "—"}
                    </TooltipContent>
                  </Tooltip>
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground max-w-[120px]">
                  {formatAddressCell(row.to_addresses ?? row.to_address)}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground max-w-[120px]">
                  {formatAddressCell(row.from_addresses)}
                </TableCell>
                <TableCell className="text-center">
                  {partner ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors cursor-pointer"
                          onClick={() => handleMatchClick(row.matched_row_id!)}
                        >
                          <ArrowLeftRight className="size-3" aria-hidden />
                          {partner.source}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="max-w-[320px] text-xs"
                      >
                        <p className="font-medium">
                          Self-transfer (not taxable)
                        </p>
                        <p className="mt-0.5 text-muted-foreground">
                          {row.type === "send" ? "Sent" : "Received"}{" "}
                          {row.asset} {row.type === "send" ? "to" : "from"}{" "}
                          {partner.source} (
                          {formatTimestamp(partner.timestamp).date}{" "}
                          {formatTimestamp(partner.timestamp).time})
                        </p>
                        <p className="mt-0.5 text-muted-foreground">
                          Click to scroll to counterpart
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    <span className="text-muted-foreground/40">—</span>
                  )}
                </TableCell>
                <TableCell className="max-w-[280px] whitespace-normal text-left text-muted-foreground text-xs">
                  {row.notes || "—"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </table>
    </div>
  );
}
