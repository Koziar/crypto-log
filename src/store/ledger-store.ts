import Papa from "papaparse";
import { create } from "zustand";
import type { LedgerRow } from "@/types/ledger";

export type FilterKey = "source" | "type" | "asset" | "year";

export type TimestampSort = "asc" | "desc";

type LedgerState = {
  rows: LedgerRow[];
  loading: boolean;
  error: string | null;
  filters: {
    source: string[];
    type: string[];
    asset: string[];
    year: string[];
  };
  timestampSort: TimestampSort;
  highlightedRowId: string | null;
  showOnlyMatched: boolean;
  setFilter: (key: FilterKey, value: string[]) => void;
  toggleFilterOption: (key: FilterKey, option: string) => void;
  setFilters: (filters: Partial<LedgerState["filters"]>) => void;
  setTimestampSort: (dir: TimestampSort) => void;
  setHighlightedRowId: (id: string | null) => void;
  setShowOnlyMatched: (v: boolean) => void;
  loadCsv: (url: string) => Promise<void>;
  filteredRows: () => LedgerRow[];
  sources: () => string[];
  types: () => string[];
  assets: () => string[];
  years: () => string[];
};

export const useLedgerStore = create<LedgerState>((set, get) => ({
  rows: [],
  loading: false,
  error: null,
  filters: { source: [], type: [], asset: [], year: [] },
  timestampSort: "desc",
  highlightedRowId: null,
  showOnlyMatched: false,

  setFilter(key, value) {
    set((s) => ({ filters: { ...s.filters, [key]: value } }));
  },

  toggleFilterOption(key, option) {
    set((s) => {
      const current = s.filters[key];
      const next = current.includes(option)
        ? current.filter((x) => x !== option)
        : [...current, option];
      return { filters: { ...s.filters, [key]: next } };
    });
  },

  setFilters(partial) {
    set((s) => ({ filters: { ...s.filters, ...partial } }));
  },

  setTimestampSort(dir) {
    set({ timestampSort: dir });
  },

  setHighlightedRowId(id) {
    set({ highlightedRowId: id });
  },

  setShowOnlyMatched(v) {
    set({ showOnlyMatched: v });
  },

  async loadCsv(url: string) {
    set({ loading: true, error: null });
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to load: ${res.status}`);
      const text = await res.text();
      const parsed = Papa.parse<LedgerRow>(text, {
        header: true,
        skipEmptyLines: true,
      });
      if (parsed.errors.length) throw new Error(parsed.errors[0].message);
      set({ rows: parsed.data, loading: false });
    } catch (e) {
      set({
        loading: false,
        error: e instanceof Error ? e.message : "Failed to load CSV",
      });
    }
  },

  filteredRows() {
    const { rows, filters } = get();
    return rows.filter((r) => {
      if (filters.source.length > 0 && !filters.source.includes(r.source)) return false;
      if (filters.type.length > 0 && !filters.type.includes(r.type)) return false;
      if (filters.asset.length > 0 && !filters.asset.includes(r.asset)) return false;
      if (filters.year.length > 0) {
        const y = r.timestamp.slice(0, 4);
        if (!filters.year.includes(y)) return false;
      }
      return true;
    });
  },

  sources() {
    const seen = new Set<string>();
    get().rows.forEach((r) => seen.add(r.source));
    return Array.from(seen).sort();
  },

  types() {
    const seen = new Set<string>();
    get().rows.forEach((r) => seen.add(r.type));
    return Array.from(seen).sort();
  },

  assets() {
    const seen = new Set<string>();
    get().rows.forEach((r) => seen.add(r.asset));
    return Array.from(seen).sort();
  },

  years() {
    const seen = new Set<string>();
    get().rows.forEach((r) => seen.add(r.timestamp.slice(0, 4)));
    return Array.from(seen).sort((a, b) => b.localeCompare(a));
  },
}));
