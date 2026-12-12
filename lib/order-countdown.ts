// Time left to order today's snack, as the row and sheet read it: "4h 28m 05s", or "28m 05s"
// under an hour. Null at or after the cutoff (or if the cutoff can't be read).
export function orderCountdown(nowMs: number, cutoffIso: string): string | null {
  const cutoff = Date.parse(cutoffIso);
  if (Number.isNaN(cutoff)) return null;
  const left = Math.floor((cutoff - nowMs) / 1000);
  if (left <= 0) return null;
  const h = Math.floor(left / 3600);
  const m = String(Math.floor((left % 3600) / 60)).padStart(2, "0");
  const s = String(left % 60).padStart(2, "0");
  return `${h > 0 ? `${h}h ` : ""}${m}m ${s}s`;
}
