// The Wi-Fi check verdict and validation rules (shared between UI and /api/wifi).
// Download speeds below 30 Mbps (or delay > 600 ms) flag slow connectivity and trigger
// an automatic slow-speed report when the user is checked in at the office.
export const WIFI_AREAS = ["Desk area", "Meeting room", "Pantry", "Balcony"] as const;
export const WIFI_ISSUES = ["Slow speed", "Keeps dropping", "No internet", "High delay"] as const;
export const WIFI_SLOW_DOWN_MBPS = 30;
export const WIFI_MAX_DELAY_MS = 600;
export const WIFI_MIN_NOTE = 3;
export const WIFI_MAX_NOTE = 300;
export const WIFI_MAX_MBPS = 10_000;
// A measured speed is never invalid: very fast links (or a check run against localhost) can top the cap
// the API accepts, so measured results are capped before they're sent rather than rejected.
export const capMeasuredMbps = (mbps: number): number => Math.min(Math.max(mbps, 0), WIFI_MAX_MBPS);

export type WifiNumbers = { down: number; up: number; delayMs: number };

export const wifiVerdict = (n: WifiNumbers): "slow" | "good" =>
  n.down < WIFI_SLOW_DOWN_MBPS || n.delayMs > WIFI_MAX_DELAY_MS ? "slow" : "good";

export const shouldAutoReportWifi = (downMbps: number | null | undefined): boolean =>
  typeof downMbps === "number" && Number.isFinite(downMbps) && downMbps >= 0 && downMbps < WIFI_SLOW_DOWN_MBPS;

export type WifiValidationErrors = {
  area?: string;
  issue?: string;
  note?: string;
};

/** Validates an office Wi-Fi report for both the client form and the API. A report sent from the
 * form needs where you are and what's happening; the note is optional. An automatic slow report
 * may arrive before you've said where you're sitting. */
export function validateWifiReportInput(input: {
  area?: string | null;
  issue?: string | null;
  note?: string | null;
  requireArea?: boolean;
  requireIssue?: boolean;
}):
  | { ok: true; area: string | null; issue: string | null; note: string }
  | { ok: false; errors: WifiValidationErrors } {
  const errors: WifiValidationErrors = {};

  let area: string | null = null;
  if (input.area !== undefined && input.area !== null && input.area !== "") {
    if (!(WIFI_AREAS as readonly string[]).includes(input.area)) errors.area = "Pick one of the listed office areas.";
    else area = input.area;
  } else if (input.requireArea ?? true) {
    errors.area = "Pick where in the office you are.";
  }

  let issue: string | null = null;
  if (input.issue !== undefined && input.issue !== null && input.issue !== "") {
    if (!(WIFI_ISSUES as readonly string[]).includes(input.issue)) errors.issue = "Pick one of the listed problems.";
    else issue = input.issue;
  } else if (input.requireIssue ?? false) {
    errors.issue = "Pick what's happening.";
  }

  const rawNote = input.note ?? "";
  const trimmed = rawNote.trim();
  if (rawNote.length > 0 && trimmed.length === 0) errors.note = "Enter a note or leave this blank.";
  else if (trimmed.length > 0 && trimmed.length < WIFI_MIN_NOTE) errors.note = `Add at least ${WIFI_MIN_NOTE} characters or leave it blank.`;
  else if (trimmed.length > WIFI_MAX_NOTE) errors.note = `Keep your note within ${WIFI_MAX_NOTE} characters.`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, area, issue, note: trimmed };
}

// New → Acknowledged → Fixed. Admins handle Wi-Fi themselves; the reporter sees each step.
export const WIFI_STATUS_LABEL = { new: "New", ack: "Acknowledged", fixed: "Fixed" } as const;
export const WIFI_FOLLOW_UP_MAX = 500;
export const WIFI_FIX_NOTE_MAX = 300;
export const WIFI_AUTO_NOTE = `Auto-reported: download below ${WIFI_SLOW_DOWN_MBPS} Mbps`;
/** Whether a report in `from` can move to `to`. Older reports (no status) never move. */
export function canMoveWifi(from: "new" | "ack" | "fixed" | null | undefined, to: "ack" | "fixed"): boolean {
  if (!from) return false;
  return to === "ack" ? from === "new" : from === "new" || from === "ack";
}

// The sender's answer to a follow-up or a fix. "Still slow" on a Fixed report reopens it.
export const WIFI_REPLY_LABEL = { still: "Still slow", better: "Better now" } as const;
/** Whether the sender can answer: a named report that's been acknowledged, fixed or followed up. */
export function canReplyWifi(r: { status?: "new" | "ack" | "fixed" | null; followUp?: string | null }): boolean {
  return !!r.status && (r.status !== "new" || !!r.followUp);
}
/** What a reply does to the status: only "still" on Fixed changes it, back to New. */
export const statusAfterReply = (from: "new" | "ack" | "fixed", reply: "still" | "better") => (reply === "still" && from === "fixed" ? "new" : from);
// A slow check within this long of your last New report adds to it instead of filing another.
export const WIFI_REPEAT_MS = 30 * 60_000;
