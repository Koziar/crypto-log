/**
 * Semantic colors for transaction types and sources.
 * Types: green = in (buy/receive), red = out (sell/send).
 * Sources: distinct hues so each exchange is easy to spot.
 */

/** Maps exchange source name to logo filename (e.g. "Coinbase Pro" → "coinbase_pro.png"). */
export function getExchangeLogoPath(source: string): string {
  const slug = source.toLowerCase().replace(/\s+/g, "_");
  return `/logos/exchanges/${slug}.png`;
}

export const typeColors: Record<string, string> = {
  buy: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  sell: "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  receive:
    "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300 border-sky-200 dark:border-sky-800",
  send: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  convert_in:
    "bg-teal-100 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300 border-teal-200 dark:border-teal-800",
  convert_out:
    "bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300 border-orange-200 dark:border-orange-800",
};

export const sourceColors: Record<string, string> = {
  "Coinbase Pro":
    "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
  Coinbase:
    "bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300 border-blue-200 dark:border-blue-800",
  Bittrex:
    "bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300 border-violet-200 dark:border-violet-800",
  Binance:
    "bg-yellow-100 text-yellow-800 dark:bg-yellow-950/50 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800",
};

const sourceFallback =
  "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";

const typeFallback =
  "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";

export function getSourceBadgeClass(source: string): string {
  const base =
    "rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";
  const colors = sourceColors[source] ?? sourceFallback;
  return `${base} ${colors}`;
}

export function getTypeBadgeClass(type: string): string {
  const base =
    "rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";
  const colors = typeColors[type] ?? typeFallback;
  return `${base} ${colors}`;
}

/** Neutral chip style for options without semantic color (e.g. Asset, Year). */
export function getFallbackBadgeClass(): string {
  const base =
    "rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap";
  return `${base} ${sourceFallback}`;
}
