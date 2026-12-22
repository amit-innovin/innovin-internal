// Speak up helpers that run only on the device: the identifying-detail tips and the draft kept in
// this browser. Nothing here talks to the server — the draft and the tips never leave the device.

export const SPEAK_UP_MAX = 2000;
export const SPEAK_UP_TOPICS = ["Workplace", "People", "Facilities", "Process", "Something else"] as const;
export const DRAFT_KEY = "inhouse.speakup.draft";
const DRAFT_TTL_MS = 7 * 24 * 60 * 60_000;

// Simple patterns only (no nested quantifiers) over at most 2000 characters, so crafted text can't
// make the check slow.
const EXACT_TIME = /\b\d{1,2}(?::\d{2})?\s?(?:am|pm)\b/i;
const GIVEAWAY = /\b(?:my desk|my team lead|i'm the only|i’m the only|i am the only|as the only)\b/i;

export function speakUpTip(text: string): string | null {
  const t = text.slice(0, SPEAK_UP_MAX);
  if (EXACT_TIME.test(t)) return "An exact time can point to you. “One afternoon” is safer.";
  if (GIVEAWAY.test(t)) return "Details only you would know can point to you. Keep what matters, drop the rest.";
  return null;
}

export type SpeakUpDraft = { topic: string | null; text: string; at: number };

export const draftFresh = (at: number, now = Date.now()) => Number.isFinite(at) && at <= now + 60_000 && now - at < DRAFT_TTL_MS;

// A stored value is trusted only if it has exactly the shape we write; anything else is dropped.
export function parseDraft(raw: string | null, now = Date.now()): SpeakUpDraft | null {
  if (!raw || raw.length > SPEAK_UP_MAX * 4) return null;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (!d || typeof d !== "object") return null;
    const { text, topic, at } = d;
    if (typeof text !== "string" || !text.trim() || text.length > SPEAK_UP_MAX) return null;
    if (topic !== null && !(typeof topic === "string" && (SPEAK_UP_TOPICS as readonly string[]).includes(topic))) return null;
    if (typeof at !== "number" || !draftFresh(at, now)) return null;
    return { text, topic, at };
  } catch {
    return null;
  }
}

// Storage can be blocked (private mode, strict settings): every access is guarded, and the page
// simply works without a draft.
const storage = () => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

export function readSpeakUpDraft(): SpeakUpDraft | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(DRAFT_KEY);
    const draft = parseDraft(raw);
    if (raw !== null && !draft) s.removeItem(DRAFT_KEY);
    return draft;
  } catch {
    return null;
  }
}

// Returns whether the draft was kept, so the page only says "kept" when it really is.
export function writeSpeakUpDraft(topic: string | null, text: string): boolean {
  const s = storage();
  if (!s) return false;
  try {
    if (!text.trim()) {
      s.removeItem(DRAFT_KEY);
      return false;
    }
    s.setItem(DRAFT_KEY, JSON.stringify({ topic, text: text.slice(0, SPEAK_UP_MAX), at: Date.now() } satisfies SpeakUpDraft));
    return true;
  } catch {
    return false;
  }
}

// Called on Send and on sign-out, so a draft doesn't outlive the session on a shared device.
export function clearSpeakUpDraft() {
  try {
    storage()?.removeItem(DRAFT_KEY);
  } catch {
    /* storage blocked: nothing kept */
  }
}
