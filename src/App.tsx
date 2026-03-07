import { useEffect, useMemo, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LedgerFilters } from "@/components/LedgerFilters";
import { LedgerTable } from "@/components/LedgerTable";
import { SettingsDialog } from "@/components/SettingsDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useFilterPersistence } from "@/hooks/useFilterPersistence";
import { useLedgerStore } from "@/store/ledger-store";
import { isDustRow, useSettingsStore } from "@/store/settings-store";
import type { LedgerRow } from "@/types/ledger";
import { Moon, Sun } from "lucide-react";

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

function App() {
  const loadCsv = useLedgerStore((s) => s.loadCsv);
  const loading = useLedgerStore((s) => s.loading);
  const error = useLedgerStore((s) => s.error);
  const rows = useLedgerStore((s) => s.rows);
  const filters = useLedgerStore((s) => s.filters);
  const showOnlyMatched = useLedgerStore((s) => s.showOnlyMatched);
  const hideDustTransactions = useSettingsStore((s) => s.hideDustTransactions);
  const filteredRows = useMemo(
    () => filterRows(rows, filters, showOnlyMatched, hideDustTransactions),
    [rows, filters, showOnlyMatched, hideDustTransactions],
  );

  const [isDark, setIsDark] = useState(
    () =>
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"),
  );

  useFilterPersistence();

  useEffect(() => {
    loadCsv("/master-sheet.csv");
  }, [loadCsv]);

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
    }
  }, [isDark]);

  const toggleTheme = () => setIsDark((prev) => !prev);

  return (
    <TooltipProvider>
      <div className="min-h-svh bg-muted/30 dark:bg-background p-4 md:p-6">
        <div className="mx-auto max-w-[1400px] space-y-6">
          <header className="relative flex flex-col gap-1">
            <div className="absolute right-0 top-0 flex items-center gap-2">
              <SettingsDialog />
              <button
                type="button"
                onClick={toggleTheme}
                className="flex size-9 items-center justify-center rounded-md border border-input bg-background text-foreground shadow-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={
                  isDark ? "Switch to light mode" : "Switch to dark mode"
                }
              >
                {isDark ? (
                  <Sun className="size-4" />
                ) : (
                  <Moon className="size-4" />
                )}
              </button>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground dark:text-white">
              Crypto Ledger
            </h1>
            <p className="text-sm text-muted-foreground dark:text-neutral-300">
              Normalized transaction history for SKAT (Danish tax) reporting
            </p>
          </header>

          <Card className="gap-2">
            <CardHeader className="pb-1">
              <CardTitle>Transactions</CardTitle>
              <CardDescription>
                Filter by source, type, asset or year. Data is loaded from
                master-sheet.csv.
              </CardDescription>
              <div className="pt-2">
                <LedgerFilters />
              </div>
            </CardHeader>
            <CardContent>
              {loading && (
                <p className="text-muted-foreground py-8 text-center text-sm">
                  Loading…
                </p>
              )}
              {error && (
                <p className="text-destructive py-8 text-center text-sm">
                  {error}
                </p>
              )}
              {!loading && !error && (
                <>
                  <p className="text-muted-foreground mb-3 text-xs">
                    Showing {filteredRows.length} transaction
                    {filteredRows.length === 1 ? "" : "s"}
                  </p>
                  <LedgerTable />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </TooltipProvider>
  );
}

export default App;
