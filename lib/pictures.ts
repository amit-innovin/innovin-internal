import { parsePic, type Pic } from "./picture-choices";
import type { EmployeeRow } from "./types";

// The colour someone's initials get until they pick a picture: one of the canvas's five pastels,
// worked out from their email so it is the same on every screen and device. Never sends the email.
export function toneFor(email: string): number {
  let h = 2166136261;
  for (const c of email.trim().toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % 5;
}

const withDefault = (pic: Pic | null, email: string | null | undefined): Pic | null =>
  pic ?? (email ? { kind: "initials", tone: toneFor(email) } : null);

// A person's picture for API responses: their choice, else their initials colour. Never adds an email.
// Pass the email when the row may be missing.
export const picOf = (e: { pic?: string | null; email?: string } | null | undefined, email: string | null | undefined = e?.email): Pic | null =>
  withDefault(parsePic(e?.pic), email);

export function picsByEmail(employees: Pick<EmployeeRow, "email" | "pic">[]) {
  const map = new Map<string, Pic | null>(employees.map((e) => [e.email.toLowerCase(), parsePic(e.pic)]));
  return (email: string | null | undefined): Pic | null => (email ? withDefault(map.get(email.toLowerCase()) ?? null, email) : null);
}
