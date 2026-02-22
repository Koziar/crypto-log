/**
 * Convert a UTC (or timezone-agnostic) date string to Copenhagen time (Europe/Copenhagen).
 * Returns ISO 8601 style: YYYY-MM-DDTHH:mm:ss+01:00 or +02:00 (CET/CEST).
 */

const TZ = "Europe/Copenhagen";

/**
 * @param {string} utcOrDateString - e.g. "2025-09-28 16:51:09 UTC" or "2025-05-02 22:08:14.333" (assumed UTC)
 * @param {{ withMs?: boolean }} [opts] - withMs: include fractional seconds (e.g. .333)
 * @returns {string} - e.g. "2025-09-28T18:51:09+02:00" or "2025-05-02T22:08:14.333+02:00"
 */
export function toCopenhagenISO(utcOrDateString, opts = {}) {
  if (!utcOrDateString || String(utcOrDateString).trim().length < 10) return "";

  let s = String(utcOrDateString).trim();
  // Normalize to parseable form: ensure Z for UTC
  if (s.includes(" UTC")) s = s.replace(" UTC", "Z");
  if (s.length >= 10 && s[10] === " " && !/Z$/i.test(s)) s = s.slice(0, 10) + "T" + s.slice(11) + "Z";

  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";

  const withMs = opts.withMs ?? false;
  const options = {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  };
  if (withMs) options.fractionalSecondDigits = 3;

  const cph = new Intl.DateTimeFormat("en-CA", options).format(d);
  // "2025-09-28, 18:51:09" or "2025-05-02, 22:08:14.333"
  // Some runtimes output "24:xx:xx" for midnight next day; ISO 8601 only allows 00-23, so normalize to next day 00:xx:xx
  let [datePart, timePart] = cph.split(", ");
  if (timePart && timePart.startsWith("24")) {
    const [y, m, day] = datePart.split("-").map(Number);
    const nextDay = new Date(y, m - 1, day + 1);
    datePart = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, "0")}-${String(nextDay.getDate()).padStart(2, "0")}`;
    timePart = "00" + timePart.slice(2);
  }
  const base = `${datePart}T${timePart}`;

  const tzParts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    timeZoneName: "shortOffset",
  }).formatToParts(d);
  const tz = tzParts.find((p) => p.type === "timeZoneName");
  let offset = "+01:00";
  if (tz && tz.value) {
    const m = tz.value.match(/GMT([+-])(\d+)/);
    if (m) offset = m[1] + m[2].padStart(2, "0") + ":00";
  }

  return base + offset;
}
