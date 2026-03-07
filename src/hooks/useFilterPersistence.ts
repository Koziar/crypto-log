import { useEffect, useRef } from "react";
import { useLedgerStore, type FilterKey } from "@/store/ledger-store";

const FILTER_KEYS: FilterKey[] = ["source", "type", "asset", "year"];

type PersistedFilters = {
  source: string[];
  type: string[];
  asset: string[];
  year: string[];
  showOnlyMatched: boolean;
};

function parseUrlFilters(): Partial<PersistedFilters> | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const hasAny =
    params.has("source") ||
    params.has("type") ||
    params.has("asset") ||
    params.has("year") ||
    params.has("matched");
  if (!hasAny) return null;

  const result: Partial<PersistedFilters> = {};
  for (const key of FILTER_KEYS) {
    const val = params.get(key);
    if (val) {
      const arr = val.split(",").map((s) => s.trim()).filter(Boolean);
      if (arr.length > 0) (result as Record<string, unknown>)[key] = arr;
    }
  }
  if (params.get("matched") === "1") result.showOnlyMatched = true;
  return result;
}

function readLocalStorageFilters(): PersistedFilters | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("filters");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const f = parsed as Record<string, unknown>;
    const result: PersistedFilters = {
      source: Array.isArray(f.source) ? f.source.filter((x): x is string => typeof x === "string") : [],
      type: Array.isArray(f.type) ? f.type.filter((x): x is string => typeof x === "string") : [],
      asset: Array.isArray(f.asset) ? f.asset.filter((x): x is string => typeof x === "string") : [],
      year: Array.isArray(f.year) ? f.year.filter((x): x is string => typeof x === "string") : [],
      showOnlyMatched: f.showOnlyMatched === true,
    };
    return result;
  } catch {
    return null;
  }
}

function toUrlParams(filters: PersistedFilters): string {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const arr = filters[key];
    if (arr && arr.length > 0) {
      params.set(key, arr.join(","));
    }
  }
  if (filters.showOnlyMatched) params.set("matched", "1");
  const s = params.toString();
  return s ? `?${s}` : "";
}

function toLocalStorageJson(filters: PersistedFilters): string {
  return JSON.stringify(filters);
}

export function useFilterPersistence() {
  const filters = useLedgerStore((s) => s.filters);
  const showOnlyMatched = useLedgerStore((s) => s.showOnlyMatched);
  const setFilters = useLedgerStore((s) => s.setFilters);
  const setShowOnlyMatched = useLedgerStore((s) => s.setShowOnlyMatched);

  // Hydrate from URL or localStorage on mount
  useEffect(() => {
    const fromUrl = parseUrlFilters();
    if (fromUrl && Object.keys(fromUrl).length > 0) {
      if (fromUrl.source) setFilters({ source: fromUrl.source });
      if (fromUrl.type) setFilters({ type: fromUrl.type });
      if (fromUrl.asset) setFilters({ asset: fromUrl.asset });
      if (fromUrl.year) setFilters({ year: fromUrl.year });
      if (fromUrl.showOnlyMatched === true) setShowOnlyMatched(true);
      return;
    }
    const fromStorage = readLocalStorageFilters();
    if (fromStorage) {
      setFilters({
        source: fromStorage.source,
        type: fromStorage.type,
        asset: fromStorage.asset,
        year: fromStorage.year,
      });
      setShowOnlyMatched(fromStorage.showOnlyMatched);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- only on mount

  // Persist to URL and localStorage when filters change
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    const persisted: PersistedFilters = {
      ...filters,
      showOnlyMatched,
    };

    if (typeof window === "undefined") return;

    const newQuery = toUrlParams(persisted);
    const newUrl = window.location.pathname + newQuery + window.location.hash;
    const currentUrl =
      window.location.pathname + window.location.search + window.location.hash;
    if (currentUrl !== newUrl) {
      window.history.replaceState(null, "", newUrl);
    }

    try {
      localStorage.setItem("filters", toLocalStorageJson(persisted));
    } catch {
      // ignore
    }
  }, [filters, showOnlyMatched]);
}
