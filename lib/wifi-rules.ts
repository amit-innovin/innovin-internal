// The Wi-Fi check verdict and validation rules (shared between UI and /api/wifi).
// Download speeds below 30 Mbps (or delay > 600 ms) flag slow connectivity and trigger
// an automatic slow-speed report when the user is checked in at the office.
export const WIFI_AREAS = ["Desk area", "Meeting room", "Pantry", "Balcony"] as const;
export const WIFI_ISSUES = ["Slow speed", "Keeps dropping", "No internet", "High delay"] as const;
export const WIFI_SLOW_DOWN_MBPS = 30;
export const WIFI_MAX_DELAY_MS = 600;
export const WIFI_MIN_NOTE = 3;
export const WIFI_MIN_NOTE_MANUAL = 5;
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
  note?: string;
  downMbps?: string;
};

/** Parses optional user-entered download speed (Mbps), accepting empty input as null. */
export function parseSpeedInput(raw: string): { ok: true; value: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, error: "Enter a valid number (e.g., 18.5)." };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > WIFI_MAX_MBPS) {
    return { ok: false, error: `Enter a speed between 0 and ${WIFI_MAX_MBPS.toLocaleString("en-IN")} Mbps.` };
  }
  return { ok: true, value: Math.round(value * 10) / 10 };
}

/** Validates an office Wi-Fi report payload cleanly for both client forms and API routes. */
export function validateWifiReportInput(input: {
  area?: string | null;
  note?: string | null;
  hasMeasuredSpeed?: boolean;
  manualSpeedRaw?: string;
  requireArea?: boolean;
}):
  | { ok: true; area: string | null; note: string; manualDownMbps: number | null }
  | { ok: false; errors: WifiValidationErrors } {
  const errors: WifiValidationErrors = {};
  const requireArea = input.requireArea ?? true;

  let area: string | null = null;
  if (input.area !== undefined && input.area !== null && input.area !== "") {
    if (!(WIFI_AREAS as readonly string[]).includes(input.area)) {
      errors.area = "Pick one of the listed office areas.";
    } else {
      area = input.area;
    }
  } else if (requireArea) {
    errors.area = "Pick where in the office you're sitting.";
  }

  let manualDownMbps: number | null = null;
  if (input.manualSpeedRaw !== undefined) {
    const speedRes = parseSpeedInput(input.manualSpeedRaw);
    if (!speedRes.ok) errors.downMbps = speedRes.error;
    else manualDownMbps = speedRes.value;
  }

  const rawNote = input.note ?? "";
  const trimmed = rawNote.trim();
  const hasMeasured = !!input.hasMeasuredSpeed || manualDownMbps !== null;

  if (rawNote.length > 0 && trimmed.length === 0) {
    errors.note = "Enter a description or leave this blank.";
  } else if (!hasMeasured && trimmed.length < WIFI_MIN_NOTE_MANUAL) {
    errors.note = `Describe the issue in at least ${WIFI_MIN_NOTE_MANUAL} characters.`;
  } else if (hasMeasured && trimmed.length > 0 && trimmed.length < WIFI_MIN_NOTE) {
    errors.note = `Add at least ${WIFI_MIN_NOTE} characters or leave it blank.`;
  } else if (trimmed.length > WIFI_MAX_NOTE) {
    errors.note = `Keep your note within ${WIFI_MAX_NOTE} characters.`;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, area, note: trimmed, manualDownMbps };
}
