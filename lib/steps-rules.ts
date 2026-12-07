// The 10K steps screen's chart (prototype: docs/design/m3/, Steps). Pure.
import { addDays } from "./office-days";

export const STEP_BACKFILL_DAYS = 6;

// Resolves an optional YYYY-MM-DD step date within the last 7 days ending `today` (inclusive).
export function resolveStepDate(date: unknown, today: string): string | null {
  if (date === undefined || date === null || date === "") return today;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  const earliest = addDays(today, -STEP_BACKFILL_DAYS);
  return date >= earliest && date <= today ? date : null;
}

// The last 7 days ending today, oldest first; a day with nothing logged is 0.
export function sevenDays(rows: { date: string; steps: number }[], today: string): { date: string; steps: number }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    return { date, steps: rows.filter((r) => r.date === date).reduce((n, r) => n + r.steps, 0) };
  });
}
