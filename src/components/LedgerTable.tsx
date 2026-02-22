import { useMemo } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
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
import { getSourceBadgeClass, getTypeBadgeClass } from "@/lib/ledger-colors";
import { useLedgerStore } from "@/store/ledger-store";
import { useSettingsStore } from "@/store/settings-store";
import type { LedgerRow } from "@/types/ledger";

function filterRows(
  rows: LedgerRow[],
  filters: { source: string[]; type: string[]; asset: string[]; year: string[] }
): LedgerRow[] {
  return rows.filter((r) => {
    if (filters.source.length > 0 && !filters.source.includes(r.source)) return false;
    if (filters.type.length > 0 && !filters.type.includes(r.type)) return false;
    if (filters.asset.length > 0 && !filters.asset.includes(r.asset)) return false;
    if (filters.year.length > 0 && !filters.year.includes(r.timestamp.slice(0, 4))) return false;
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

export function LedgerTable() {
  const rows = useLedgerStore((s) => s.rows);
  const filters = useLedgerStore((s) => s.filters);
  const timestampSort = useLedgerStore((s) => s.timestampSort);
  const setTimestampSort = useLedgerStore((s) => s.setTimestampSort);
  const showIdColumns = useSettingsStore((s) => s.showIdColumns);

  const filteredRows = useMemo(() => {
    const filtered = filterRows(rows, filters);
    const sorted = [...filtered].sort((a, b) => {
      const cmp = a.timestamp.localeCompare(b.timestamp);
      return timestampSort === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [rows, filters, timestampSort]);

  return (
    <div className="max-h-[min(70vh,600px)] min-h-[200px] w-full overflow-auto rounded-md border">
      <table className="w-full caption-bottom text-sm border-collapse">
        <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card [&_th]:shadow-[0_1px_0_0_hsl(var(--border))]">
          <TableRow>
            <TableHead className="w-[50px] text-left">#</TableHead>
            <TableHead
              className="w-[140px] cursor-pointer select-none text-left hover:bg-muted"
              onClick={() => setTimestampSort(timestampSort === "asc" ? "desc" : "asc")}
              title={timestampSort === "asc" ? "Oldest first (click for newest)" : "Newest first (click for oldest)"}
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
            <TableHead className="w-[90px] text-center">Source</TableHead>
            {showIdColumns && (
              <>
                <TableHead className="w-[100px] text-left">Exchange TX ID</TableHead>
                <TableHead className="w-[120px] text-left">Blockchain TX ID</TableHead>
              </>
            )}
            <TableHead className="w-[80px] text-center">Type</TableHead>
            <TableHead className="w-[100px] text-right">Quantity</TableHead>
            <TableHead className="w-[70px] text-left">Asset</TableHead>
            <TableHead className="w-[90px] text-right">Price/unit</TableHead>
            <TableHead className="w-[100px] text-right">Total</TableHead>
            <TableHead className="w-[80px] text-right">Fee</TableHead>
            <TableHead className="w-[120px] text-left">To address</TableHead>
            <TableHead className="min-w-[180px] text-left">Notes</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredRows.map((row: LedgerRow, i: number) => (
            <TableRow key={`${row.source}-${row.source_tx_id ?? row.exchange_tx_id ?? row.blockchain_tx_id ?? ""}-${i}`}>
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
                <span className={getSourceBadgeClass(row.source)}>
                  {row.source}
                </span>
              </TableCell>
              {showIdColumns && (
                <>
                  <TableCell
                    className="font-mono text-xs text-muted-foreground"
                    title={row.exchange_tx_id ?? (row.source === "Coinbase" ? row.source_tx_id : undefined) ?? ""}
                  >
                    <span className="block max-w-[100px] truncate">
                      {row.exchange_tx_id ?? (row.source === "Coinbase" ? row.source_tx_id : undefined) ?? "—"}
                    </span>
                  </TableCell>
                  <TableCell
                    className="font-mono text-xs text-muted-foreground"
                    title={row.blockchain_tx_id ?? (row.source === "Bittrex" ? row.source_tx_id : undefined) ?? ""}
                  >
                    <span className="block max-w-[120px] truncate">
                      {row.blockchain_tx_id ?? (row.source === "Bittrex" ? row.source_tx_id : undefined) ?? "—"}
                    </span>
                  </TableCell>
                </>
              )}
              <TableCell className="text-center">
                <span className={getTypeBadgeClass(row.type)}>{row.type}</span>
              </TableCell>
              <TableCell className="text-right font-mono text-xs tabular-nums">
                {formatNum(row.quantity, 8)}
              </TableCell>
              <TableCell className="text-left font-medium">{row.asset}</TableCell>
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
              <TableCell className="font-mono text-xs text-muted-foreground max-w-[120px]">
                {row.to_address ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-default block truncate" title={row.to_address}>
                        {row.to_address.length <= 13
                          ? row.to_address
                          : `${row.to_address.slice(0, 5)}...${row.to_address.slice(-5)}`}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[400px] break-all">
                      {row.to_address}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell className="max-w-[280px] whitespace-normal text-left text-muted-foreground text-xs">
                {row.notes || "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </table>
    </div>
  );
}
