// Admin › Audit log (board: AdminCommandK): server-side recording. Each admin write route calls
// recordAudit right after its change succeeds. Rows are append-only; nothing edits or deletes them.
// Never record a Speak up sender or a Feedback author (neither is stored anywhere to begin with).
import { shortName } from "./admin-today";
import { id, store } from "./store";
import type { AuditKind } from "./types";

export type AuditInput = { kind: AuditKind; about?: string | null; what: string; from?: string; to?: string; note?: string; link?: string };

const cap = (s: string | undefined, n: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Adds one row. A failed write is logged, never thrown: the admin's change already happened. */
export async function recordAudit(by: string, e: AuditInput): Promise<void> {
  try {
    await store.addAudit({
      id: id(), at: new Date().toISOString(), by: by.toLowerCase(), kind: e.kind, about: e.about ? e.about.toLowerCase() : null,
      what: cap(e.what, 200), from: cap(e.from, 80), to: cap(e.to, 80), note: cap(e.note, 300), link: cap(e.link, 200),
    });
  } catch (err) {
    console.error("[audit] could not record", e.kind, err);
  }
}

/** "Sana N." for an email, as the log words people. */
export async function auditName(email: string): Promise<string> {
  const person = await store.getEmployee(email.toLowerCase()).catch(() => null);
  return shortName(person?.name || email.split("@")[0]);
}
