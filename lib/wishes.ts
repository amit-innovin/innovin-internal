// Birthday and anniversary wishes: a kudos sent from today's celebration card. They are private:
// only the person (as one grouped notification per occasion and day) and the sender see them.
// Pure, so the server, the notifications feed and the tests agree.
import type { Pic } from "./picture-choices";
import type { NoticeRow, Occasion } from "./types";

export const OCCASIONS: readonly Occasion[] = ["birthday", "anniversary"];
export const isOccasion = (v: unknown): v is Occasion => typeof v === "string" && (OCCASIONS as readonly string[]).includes(v);

// The IST calendar day of a timestamp.
export const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(0, 10);

type SentKudos = Pick<NoticeRow, "kind" | "toEmail" | "createdAt" | "authorEmail">;

// Whether the viewer has already wished this person today: a wish, or (as before wishes
// existed) any kudos they sent that person today.
export function isWished(sent: SentKudos[], viewer: string, toEmail: string, today: string): boolean {
  const me = viewer.toLowerCase(), them = toEmail.toLowerCase();
  return sent.some((n) => n.kind === "kudos" && n.authorEmail?.toLowerCase() === me && n.toEmail?.toLowerCase() === them && istDay(n.createdAt) === today);
}

// One wish per sender, per person, per occasion, per day. The server refuses a second one.
export function alreadyWished(wishes: Pick<NoticeRow, "occasion" | "toEmail" | "createdAt" | "authorEmail">[], from: string, to: string, occasion: Occasion, today: string): boolean {
  return wishes.some((w) => w.occasion === occasion && w.authorEmail?.toLowerCase() === from.toLowerCase() && w.toEmail?.toLowerCase() === to.toLowerCase() && istDay(w.createdAt) === today);
}

export type WishGroup = {
  id: string;
  occasion: Occasion;
  day: string;
  // The latest wish: a new wish moves the group up and makes it unread again.
  at: string;
  title: string;
  body: string;
  wishes: { from: string; pic: Pic | null; text: string }[];
};

const first = (name: string | null | undefined) => (name || "Someone").trim().split(/\s+/)[0] || "Someone";

function title(occasion: Occasion, names: string[]): string {
  const who = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} others`;
  return occasion === "birthday" ? `${who} wished you a happy birthday` : `${who} congratulated you on your work anniversary`;
}

// The viewer's wishes, one group per occasion and day, newest group first. Senders are counted
// once each (the server already refuses repeats; this keeps older data tidy too).
export function groupWishes(rows: NoticeRow[], viewer: string, since: string, picOf: (email: string | null) => Pic | null = () => null): WishGroup[] {
  const me = viewer.toLowerCase();
  const groups = new Map<string, { occasion: Occasion; day: string; items: NoticeRow[] }>();
  for (const n of rows) {
    if (n.kind !== "kudos" || !n.occasion || n.toEmail?.toLowerCase() !== me || n.createdAt < since) continue;
    const day = istDay(n.createdAt);
    const key = `${n.occasion}-${day}`;
    const g = groups.get(key) ?? { occasion: n.occasion, day, items: [] };
    g.items.push(n);
    groups.set(key, g);
  }
  return [...groups.entries()].map(([key, g]) => {
    const oldestFirst = [...g.items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const seen = new Set<string>();
    const unique = oldestFirst.filter((n) => {
      const who = (n.authorEmail ?? n.authorName ?? n.id).toLowerCase();
      if (seen.has(who)) return false;
      seen.add(who);
      return true;
    });
    const newestFirst = [...unique].reverse();
    return {
      id: `wishes-${key}`,
      occasion: g.occasion,
      day: g.day,
      at: newestFirst[0].createdAt,
      title: title(g.occasion, newestFirst.map((n) => first(n.authorName))),
      body: newestFirst[0].body.slice(0, 80),
      wishes: newestFirst.map((n) => ({ from: n.authorName || "Someone", pic: picOf(n.authorEmail), text: n.body })),
    };
  }).sort((a, b) => b.at.localeCompare(a.at));
}
