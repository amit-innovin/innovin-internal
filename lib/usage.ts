// Telemetry event rules shared by client and server. No Node imports.

export const FEATURES = [
  "today", "feed", "feedback", "days", "snacks", "browse", "steps", "people", "notifications",
  "event", "events", "account", "wifi", "help", "claims", "devices", "signin",
  "admin_today", "admin_review", "admin_people", "admin_claims", "admin_publish",
  "admin_office", "admin_wifi", "admin_devices", "admin_palette", "admin_audit",
] as const;
export type Feature = (typeof FEATURES)[number];

type PropRule = readonly string[] | "number";

export const USAGE_EVENTS = {
  page_view: {},
  web_vital: {
    metric: ["INP", "LCP", "CLS", "FCP", "TTFB"],
    value: "number",
    rating: ["good", "needs-improvement", "poor"],
  },
  undo: { feature: FEATURES },
  held_send: { feature: FEATURES, outcome: ["sent", "undone"] },
  mutation_error: { feature: FEATURES },
} as const satisfies Record<string, Record<string, PropRule>>;

export type UsageEventName = keyof typeof USAGE_EVENTS;
export type UsageEventInput = { name: UsageEventName; route: string; props: Record<string, string | number> };

export const MAX_BATCH = 50;
export const RETENTION_DAYS = 180;
const DAY_MS = 86_400_000;

export function shouldPrune(now: number, lastPrunedAt: number): boolean {
  return now - lastPrunedAt >= DAY_MS;
}

const BLOCKED_PREFIXES = ["/grievances", "/speak-up", "/admin/speak-up", "/api"];

export function isBlockedRoute(path: string): boolean {
  const p = path.toLowerCase().replace(/\/{2,}/g, "/");
  return BLOCKED_PREFIXES.some((prefix) => {
    if (!p.startsWith(prefix)) return false;
    const next = p[prefix.length];
    return next === undefined || next === "/" || next === "?" || next === "#";
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isIdSegment(seg: string): boolean {
  if (UUID.test(seg)) return true;
  return seg.length >= 8 && /[a-z]/.test(seg) && /[0-9]/.test(seg);
}

export function normalizeRoute(path: string): string | null {
  if (isBlockedRoute(path)) return null;
  const bare = path.split(/[?#]/)[0].toLowerCase();
  if (isBlockedRoute(bare)) return null;
  if (bare !== "/" && bare.split("/").slice(1).some((seg) => seg === "")) return null;
  const route = bare.split("/").map((seg) => (isIdSegment(seg) ? "[id]" : seg)).join("/");
  return /^\/[a-z0-9\-/[\]]{0,80}$/.test(route) ? route : null;
}

export function cleanEvent(raw: unknown): UsageEventInput | null {
  if (!raw || typeof raw !== "object") return null;
  const { name, route, props } = raw as Record<string, unknown>;
  if (typeof name !== "string" || !Object.hasOwn(USAGE_EVENTS, name)) return null;
  if (typeof route !== "string") return null;
  const clean = normalizeRoute(route);
  if (clean === null) return null;
  if (!props || typeof props !== "object" || Array.isArray(props)) return null;

  const rules: Record<string, PropRule> = USAGE_EVENTS[name as UsageEventName];
  const given = props as Record<string, unknown>;
  const keys = Object.keys(given);
  if (keys.length !== Object.keys(rules).length) return null;

  const out: Record<string, string | number> = {};
  for (const [key, rule] of Object.entries(rules)) {
    const v = given[key];
    if (rule === "number") {
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 600_000) return null;
      out[key] = Math.round(v);
    } else {
      if (typeof v !== "string" || !rule.includes(v)) return null;
      out[key] = v;
    }
  }
  return { name: name as UsageEventName, route: clean, props: out };
}
