import type { ClaimRow, ClaimStatus } from "./types";
import { matchesType } from "./image-check";

// Reimbursement rules. Amounts are whole paise; the date and time spent are entered in IST.
// Any admin approves or rejects (never their own claim) and marks it paid; money moves outside
// the app.

export const CLAIM_CATEGORIES = ["Travel", "Food", "Office supplies", "Client", "Internet & phone", "Other"] as const;
export const MAX_CLAIM_PAISE = 1_00_000_00; // ₹1,00,000
export const MAX_AGE_DAYS = 90;
export const MAX_FILE_BYTES = 2_000_000;
export const MAX_FILES_BYTES = 3_000_000;
export const CLAIM_MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;

// "1,250.50" or "450" → paise; null when it isn't a positive amount with at most two decimals.
export function parseAmount(raw: unknown): number | null {
  const s = String(raw ?? "").replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ""] = s.split(".");
  const paise = Number(r) * 100 + Number(p.padEnd(2, "0"));
  return paise > 0 && paise <= MAX_CLAIM_PAISE ? paise : null;
}

export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// "2026-12-03T14:30" (IST) → ISO, when it isn't in the future and isn't older than MAX_AGE_DAYS.
export function parseSpentAt(raw: unknown, now: number): { iso: string } | { error: string } {
  const s = String(raw ?? "");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return { error: "Give the date and time you spent it" };
  const ms = Date.parse(`${s}:00+05:30`);
  if (Number.isNaN(ms) || new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 16) !== s) return { error: "That date doesn't exist" };
  if (ms > now + 5 * 60_000) return { error: "That's in the future" };
  if (ms < now - MAX_AGE_DAYS * 86_400_000) return { error: `Claims must be within ${MAX_AGE_DAYS} days of spending` };
  return { iso: new Date(ms).toISOString() };
}

// A data URL from the browser → bytes, when it's an allowed type whose content matches it.
export function parseUpload(raw: unknown): { mime: string; bytes: Buffer; name: string } | { error: string } | null {
  if (raw === undefined || raw === null) return null;
  const f = raw as { name?: unknown; dataUrl?: unknown };
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(typeof f.dataUrl === "string" ? f.dataUrl : "");
  if (!m) return { error: "Attach the file as a photo or PDF" };
  const mime = m[1];
  if (!(CLAIM_MIMES as readonly string[]).includes(mime)) return { error: "Only photos (JPEG, PNG, WebP) or PDFs" };
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) return { error: "Each file must be under 2 MB" };
  if (!matchesType(bytes, mime)) return { error: "That file isn't what its type says" };
  const name = (typeof f.name === "string" ? f.name : "file").replace(/[^\w. -]/g, "").slice(0, 80) || "file";
  return { mime, bytes, name };
}

export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 10);

// Another live claim by the same person for the same amount on the same day: probably a repeat.
export function likelyDuplicate(claims: ClaimRow[], email: string, amountPaise: number, spentAt: string): ClaimRow | null {
  const day = istDay(spentAt);
  return claims.find((c) => c.email.toLowerCase() === email.toLowerCase() && c.amountPaise === amountPaise && istDay(c.spentAt) === day && c.status !== "withdrawn" && c.status !== "rejected") ?? null;
}

export const STATUS_LABEL: Record<ClaimStatus, string> = { submitted: "Waiting for approval", approved: "Approved · to be paid", rejected: "Rejected", paid: "Paid", withdrawn: "Withdrawn" };
// The member's own words for a status (boards ClaimsPhone/ClaimsDesktop).
export const MEMBER_LABEL: Record<ClaimStatus, string> = { submitted: "Waiting", approved: "Approved", rejected: "Not approved", paid: "Paid", withdrawn: "Withdrawn" };

const DAY_MS = 86_400_000;
const istMs = (iso: string) => Date.parse(iso) + 5.5 * 3_600_000;
// "8 Dec": a claim's spent day (the day only; new claims carry no real time).
export const dayLabel = (iso: string) => new Date(istMs(iso)).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });

// Sent → Approved → Paid, or Sent → Not approved. `at` is when each step happened, if it has.
export type ClaimStep = { label: string; at: string | null; state: "done" | "todo" | "no" };
export function claimSteps(c: Pick<ClaimRow, "status" | "createdAt" | "decidedAt" | "paidAt" | "updatedAt">): ClaimStep[] {
  const sent: ClaimStep = { label: "Sent", at: c.createdAt, state: "done" };
  if (c.status === "rejected") return [sent, { label: "Not approved", at: c.decidedAt, state: "no" }];
  if (c.status === "withdrawn") return [sent, { label: "Withdrawn", at: c.updatedAt, state: "no" }];
  const approved = c.status === "approved" || c.status === "paid";
  return [sent, { label: "Approved", at: approved ? c.decidedAt : null, state: approved ? "done" : "todo" }, { label: "Paid", at: c.status === "paid" ? c.paidAt : null, state: c.status === "paid" ? "done" : "todo" }];
}

// Whole days since it was claimed, for claims still waiting on someone; null once settled.
export function daysWaiting(c: Pick<ClaimRow, "status" | "createdAt">, now: number): number | null {
  if (c.status !== "submitted" && c.status !== "approved") return null;
  return Math.max(0, Math.floor((now - Date.parse(c.createdAt)) / DAY_MS));
}

const sum = (list: Pick<ClaimRow, "amountPaise">[]) => list.reduce((a, c) => a + c.amountPaise, 0);
type Money = { paise: number; n: number };
const money = (list: Pick<ClaimRow, "amountPaise">[]): Money => ({ paise: sum(list), n: list.length });

// The member's two cards: everything not yet paid, and what was paid in `month` (IST, by payout day).
export function memberTotals(claims: ClaimRow[], month: string) {
  return {
    waiting: money(claims.filter((c) => c.status === "submitted" || c.status === "approved")),
    paid: money(claims.filter((c) => c.status === "paid" && !!c.paidAt && istDay(c.paidAt).startsWith(month))),
  };
}

// The admin's three cards: to approve (oldest wait in days), to pay, and paid for `month`'s spending.
export function adminTotals(claims: ClaimRow[], month: string, now: number) {
  const review = claims.filter((c) => c.status === "submitted");
  return {
    review: { ...money(review), oldest: review.length ? Math.max(...review.map((c) => daysWaiting(c, now) ?? 0)) : 0 },
    pay: money(claims.filter((c) => c.status === "approved")),
    paid: money(claims.filter((c) => c.status === "paid" && istDay(c.spentAt).startsWith(month))),
  };
}

// Spending in `month` per person (rejected and withdrawn left out), biggest first.
export function byPerson<T extends ClaimRow>(claims: T[], month: string) {
  const people = new Map<string, { email: string; claims: T[] }>();
  for (const c of claims) {
    if (c.status === "rejected" || c.status === "withdrawn" || !istDay(c.spentAt).startsWith(month)) continue;
    const key = c.email.toLowerCase();
    const p = people.get(key) ?? { email: c.email, claims: [] };
    p.claims.push(c);
    people.set(key, p);
  }
  return [...people.values()].map((p) => ({
    email: p.email, claims: p.claims, n: p.claims.length, total: sum(p.claims),
    paid: sum(p.claims.filter((c) => c.status === "paid")), toPay: sum(p.claims.filter((c) => c.status === "approved")),
  })).sort((a, b) => b.total - a.total);
}

// For each live claim, another live claim by the same person for the same amount on the same IST day
// (the rule likelyDuplicate checks before sending). One pass over the list.
export function possibleRepeats<T extends ClaimRow>(claims: T[]): Map<string, T> {
  const live = (c: ClaimRow) => c.status !== "withdrawn" && c.status !== "rejected";
  const groups = new Map<string, T[]>();
  for (const c of claims) {
    if (!live(c)) continue;
    const key = `${c.email.toLowerCase()}|${c.amountPaise}|${istDay(c.spentAt)}`;
    const g = groups.get(key);
    if (g) g.push(c); else groups.set(key, [c]);
  }
  const out = new Map<string, T>();
  for (const g of groups.values()) if (g.length > 1) for (const c of g) out.set(c.id, g.find((o) => o.id !== c.id)!);
  return out;
}

// The spentAt to send for a picked IST day: now (less a minute) for today, else 12:00 IST.
export function spentAtFor(day: string, now: number): string {
  const today = new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);
  if (day === today) return new Date(now + 5.5 * 3_600_000 - 60_000).toISOString().slice(0, 16);
  return `${day}T12:00`;
}

// The earliest and latest IST days the picker offers: the server accepts 12:00 IST on the earliest.
export function spentDayRange(now: number): { min: string; max: string } {
  const ist = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
  let min = ist(now - MAX_AGE_DAYS * DAY_MS);
  if (Date.parse(`${min}T12:00:00+05:30`) < now - MAX_AGE_DAYS * DAY_MS) min = ist(Date.parse(`${min}T12:00:00+05:30`) + DAY_MS);
  return { min, max: ist(now) };
}
