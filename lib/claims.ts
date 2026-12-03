import type { ClaimRow, ClaimStatus } from "./types";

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

function matchesType(b: Buffer, mime: string) {
  if (mime === "application/pdf") return b.subarray(0, 5).toString("latin1") === "%PDF-";
  if (mime === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === "image/png") return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/webp") return b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  return false;
}

const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 10);

// Another live claim by the same person for the same amount on the same day: probably a repeat.
export function likelyDuplicate(claims: ClaimRow[], email: string, amountPaise: number, spentAt: string): ClaimRow | null {
  const day = istDay(spentAt);
  return claims.find((c) => c.email.toLowerCase() === email.toLowerCase() && c.amountPaise === amountPaise && istDay(c.spentAt) === day && c.status !== "withdrawn" && c.status !== "rejected") ?? null;
}

export const STATUS_LABEL: Record<ClaimStatus, string> = { submitted: "Waiting for approval", approved: "Approved · to be paid", rejected: "Rejected", paid: "Paid", withdrawn: "Withdrawn" };
