// Admin › Publish (board: AdminPublish): pure rules shared by the page, its routes and the bell.
// No Node or React imports.
import { addDays } from "./office-days";

const DAY_MS = 86_400_000;

/** An important announcement pops up until its pin ends, or for 14 days when it isn't pinned. */
export function popsUp(a: { important?: boolean; pinnedUntil?: string | null; createdAt: string }, today: string, now: number): boolean {
  if (!a.important) return false;
  return a.pinnedUntil ? a.pinnedUntil >= today : now - Date.parse(a.createdAt) < 14 * DAY_MS;
}

export type PinChoice = "none" | "tomorrow" | "week" | "pick";
/** The pin date a choice means; "" for none or a date not picked yet. */
export function pinDate(choice: PinChoice, today: string, picked: string): string {
  if (choice === "tomorrow") return addDays(today, 1);
  if (choice === "week") return addDays(today, 7);
  return choice === "pick" ? picked : "";
}

/** The event row's status: "14 going · 3 not going · 13 no answer"; past "14 went · 3 not going". */
export function eventStatus(e: { cancelled: boolean; past: boolean; going: number; notGoing: number; noAnswer: number }): string {
  if (e.cancelled) return "Cancelled";
  if (e.past) return `${e.going} went · ${e.notGoing} not going`;
  return `${e.going} going · ${e.notGoing} not going · ${e.noAnswer} no answer`;
}

/** "Nudge the 8", or "Nudge the 8 again" after an earlier day's nudge; "Nudged just now" today. */
export function nudgeLabel(n: number, lastNudged: string | null, today: string, istDay: (iso: string) => string): string {
  if (lastNudged && istDay(lastNudged) === today) return "Nudged today";
  return lastNudged ? `Nudge the ${n} again` : `Nudge the ${n}`;
}

export type EventDraft = { title: string; date: string; time: string; end: string; place: string; cat: string; body: string };
export const EMPTY_DRAFT: EventDraft = { title: "", date: "", time: "", end: "", place: "", cat: "social", body: "" };
/** Duplicate: everything but the date, which the admin picks. */
export const duplicateDraft = (e: Omit<EventDraft, "date">): EventDraft => ({ ...e, date: "" });

// Nudge ids: the same shape as other record ids.
export const validItemId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100 && /^[A-Za-z0-9_.:-]+$/.test(v);
