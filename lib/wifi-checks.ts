// Saved Wi-Fi checks, summed up (canvas: WifiDesktop/WifiPhone "Office Wi-Fi today", AdminWifi "Patterns").
// Pure: callers pass rows from the store. Members only ever get per-area numbers, never names.
import type { WifiCheckRow, WifiRow } from "./types";
import { WIFI_AREAS, WIFI_MAX_DELAY_MS, WIFI_SLOW_DOWN_MBPS } from "./wifi-rules";

const IST_MS = 5.5 * 3_600_000;
// Hour (0–23) and day (YYYY-MM-DD) in office time.
export const istHourOf = (iso: string) => new Date(Date.parse(iso) + IST_MS).getUTCHours();
export const istDayOf = (iso: string) => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10);
// The instant an office day starts, as an ISO string.
export const istDayStart = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - IST_MS).toISOString();

export const isSlowCheck = (c: Pick<WifiCheckRow, "downMbps" | "delayMs">) =>
  c.downMbps < WIFI_SLOW_DOWN_MBPS || (c.delayMs ?? 0) > WIFI_MAX_DELAY_MS;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b), m = s.length >> 1;
  const v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(v * 10) / 10;
}

export type AreaToday = { area: string; median: number | null; checks: number; slow: number };

/** Office Wi-Fi today: per area, the median download of today's checks. No names. */
export function officeToday(checks: WifiCheckRow[]): AreaToday[] {
  return WIFI_AREAS.map((area) => {
    const here = checks.filter((c) => c.area === area);
    return { area, median: median(here.map((c) => c.downMbps)), checks: here.length, slow: here.filter(isSlowCheck).length };
  });
}

// 9 am to 7 pm, one column per hour.
export const PATTERN_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;
export type PatternCell = { median: number | null; checks: number; slowChecks: number; slowReports: number; slowDays: number; days: number };
export type Patterns = { areas: string[]; hours: number[]; cells: PatternCell[][] };

/** Patterns: a 4 areas × 10 hours grid over the checks and reports given (callers pass the last 7 days).
 * Each cell has the median download, how many checks and slow reports fell in it, and on how many of
 * the days with checks that hour's median was slow. */
export function patterns(checks: WifiCheckRow[], reports: WifiRow[]): Patterns {
  const cells = WIFI_AREAS.map((area) => PATTERN_HOURS.map((hour): PatternCell => {
    const here = checks.filter((c) => c.area === area && istHourOf(c.createdAt) === hour);
    const byDay = new Map<string, number[]>();
    for (const c of here) byDay.set(istDayOf(c.createdAt), [...(byDay.get(istDayOf(c.createdAt)) ?? []), c.downMbps]);
    const slowDays = [...byDay.values()].filter((v) => (median(v) ?? Infinity) < WIFI_SLOW_DOWN_MBPS).length;
    const slowReports = reports.filter((r) => r.quality === "poor" && r.area === area && istHourOf(r.createdAt) === hour).length;
    return { median: median(here.map((c) => c.downMbps)), checks: here.length, slowChecks: here.filter(isSlowCheck).length, slowReports, slowDays, days: byDay.size };
  }));
  return { areas: [...WIFI_AREAS], hours: [...PATTERN_HOURS], cells };
}
