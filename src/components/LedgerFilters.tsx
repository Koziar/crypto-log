import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeftRight, ChevronDownIcon, X } from "lucide-react";
import {
  getExchangeLogoPath,
  getFallbackBadgeClass,
  getSourceBadgeClass,
  getTypeBadgeClass,
} from "@/lib/ledger-colors";
import { useLedgerStore, type FilterKey } from "@/store/ledger-store";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";

const FILTER_LABELS: Record<FilterKey, string> = {
  source: "Source",
  type: "Type",
  asset: "Asset",
  year: "Year",
};

function MultiSelectFilter({
  filterKey,
  options,
  allLabel,
  getBadgeClass,
  getOptionIcon,
  searchable,
}: {
  filterKey: FilterKey;
  options: string[];
  allLabel: string;
  getBadgeClass?: (opt: string) => string;
  getOptionIcon?: (opt: string) => ReactNode;
  searchable?: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const selected = useLedgerStore((s) => s.filters[filterKey]);
  const setFilter = useLedgerStore((s) => s.setFilter);
  const toggleFilterOption = useLedgerStore((s) => s.toggleFilterOption);

  const filteredOptions =
    searchable && searchQuery.trim()
      ? options.filter((opt) =>
          opt.toLowerCase().includes(searchQuery.toLowerCase().trim()),
        )
      : options;

  const label =
    selected.length === 0
      ? allLabel
      : selected.length <= 2
        ? selected.join(", ")
        : `${selected.length} selected`;

  return (
    <Popover onOpenChange={(open) => !open && setSearchQuery("")}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-9 min-w-[100px] justify-between gap-2 font-normal"
        >
          <span className="truncate">{label}</span>
          <ChevronDownIcon className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-56 p-0"
        align="start"
        side="top"
        sideOffset={6}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {FILTER_LABELS[filterKey]}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 shrink-0 px-2 text-xs"
            disabled={selected.length === 0}
            onClick={() => setFilter(filterKey, [])}
          >
            Clear
          </Button>
        </div>
        {searchable && (
          <div className="border-b border-border p-2">
            <Input
              type="search"
              placeholder="Search…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8"
              autoComplete="off"
            />
          </div>
        )}
        <ScrollArea className="h-[220px] overflow-hidden">
          <div className="flex flex-col gap-0.5 p-2">
            {filteredOptions.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                No matches
              </p>
            ) : (
              filteredOptions.map((opt) => (
                <label
                  key={opt}
                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-muted/80"
                >
                  <Checkbox
                    checked={selected.includes(opt)}
                    onCheckedChange={() => toggleFilterOption(filterKey, opt)}
                  />
                  {getOptionIcon?.(opt)}
                  <span className={getBadgeClass?.(opt) ?? ""}>{opt}</span>
                </label>
              ))
            )}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}

export function LedgerFilters() {
  const rows = useLedgerStore((s) => s.rows);
  const filters = useLedgerStore((s) => s.filters);
  const showOnlyMatched = useLedgerStore((s) => s.showOnlyMatched);
  const setShowOnlyMatched = useLedgerStore((s) => s.setShowOnlyMatched);
  const setFilters = useLedgerStore((s) => s.setFilters);

  const hasActiveFilters =
    filters.source.length > 0 ||
    filters.type.length > 0 ||
    filters.asset.length > 0 ||
    filters.year.length > 0 ||
    showOnlyMatched;

  const clearAllFilters = () => {
    setFilters({ source: [], type: [], asset: [], year: [] });
    setShowOnlyMatched(false);
  };

  const matchedCount = useMemo(
    () => rows.filter((r) => r.matched_row_id).length,
    [rows],
  );

  const sources = useMemo(() => {
    const seen = new Set<string>();
    rows.forEach((r) => seen.add(r.source));
    return Array.from(seen).sort();
  }, [rows]);

  const types = useMemo(() => {
    const seen = new Set<string>();
    rows.forEach((r) => seen.add(r.type));
    return Array.from(seen).sort();
  }, [rows]);

  const assets = useMemo(() => {
    const seen = new Set<string>();
    rows.forEach((r) => seen.add(r.asset));
    return Array.from(seen).sort();
  }, [rows]);

  const years = useMemo(() => {
    const seen = new Set<string>();
    rows.forEach((r) => seen.add(r.timestamp.slice(0, 4)));
    return Array.from(seen).sort((a, b) => b.localeCompare(a));
  }, [rows]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <MultiSelectFilter
          filterKey="source"
          options={sources}
          allLabel="All sources"
          getBadgeClass={getSourceBadgeClass}
          getOptionIcon={(source) => (
            <span
              className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-border"
              aria-hidden
            >
              <img
                src={getExchangeLogoPath(source)}
                alt=""
                className="size-5 object-contain"
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
              />
            </span>
          )}
        />
        <MultiSelectFilter
          filterKey="type"
          options={types}
          allLabel="All types"
          getBadgeClass={getTypeBadgeClass}
        />
        <MultiSelectFilter
          filterKey="asset"
          options={assets}
          allLabel="All assets"
          getBadgeClass={() => getFallbackBadgeClass()}
          getOptionIcon={(code) => (
            <span
              className="flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-border"
              aria-hidden
            >
              <img
                src={`/logos/assets/${code.toLowerCase()}.png`}
                alt=""
                className="size-5 object-contain"
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden";
                }}
              />
            </span>
          )}
          searchable
        />
        <MultiSelectFilter
          filterKey="year"
          options={years}
          allLabel="All years"
          getBadgeClass={() => getFallbackBadgeClass()}
        />
        {matchedCount > 0 && (
          <Button
            variant={showOnlyMatched ? "default" : "outline"}
            size="sm"
            className={`h-9 gap-1.5 font-normal ${
              showOnlyMatched
                ? "bg-indigo-600 hover:bg-indigo-700 text-white dark:bg-indigo-600 dark:hover:bg-indigo-500"
                : ""
            }`}
            onClick={() => setShowOnlyMatched(!showOnlyMatched)}
          >
            <ArrowLeftRight className="size-3.5" aria-hidden />
            Self-transfers ({matchedCount / 2})
          </Button>
        )}
      </div>
      <div className="flex min-h-6 items-center">
        <Button
          variant="ghost"
          size="sm"
          className={`h-6 w-fit gap-1 px-1.5 text-xs text-muted-foreground hover:text-foreground ${hasActiveFilters ? "" : "invisible"}`}
          onClick={clearAllFilters}
          tabIndex={hasActiveFilters ? 0 : -1}
          aria-hidden={!hasActiveFilters}
        >
          <X className="size-3" aria-hidden />
          Clear all
        </Button>
      </div>
    </div>
  );
}
