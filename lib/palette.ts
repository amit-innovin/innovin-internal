// Admin ⌘K palette (board: AdminCommandK): pure rules for finding and ordering results.
// No Node or React imports.

export type PaletteKind = "people" | "actions" | "claims" | "devices" | "events" | "ann" | "pages" | "settings";
export type PaletteScope = "all" | PaletteKind;

export type PaletteItem = {
  id: string; kind: PaletteKind; title: string; sub: string;
  // Extra words that find it ("iphone", "cutoff") without showing.
  keywords?: string;
  icon?: string;
  // People show initials on a tint.
  initials?: string; tint?: string;
  // Actions: "Sends" (held 5 s, tells someone) or "Undo" (at once, with Undo).
  tag?: "Sends" | "Undo";
};

export const PALETTE_KINDS: [PaletteKind, string][] = [
  ["people", "People"], ["actions", "Actions"], ["claims", "Claims"], ["devices", "Devices"],
  ["events", "Events"], ["ann", "Announcements"], ["pages", "Pages"], ["settings", "Settings"],
];
export const kindName = (k: PaletteKind) => PALETTE_KINDS.find(([x]) => x === k)![1];

const PER_GROUP = 4;
const RECENT_MAX = 5;

const words = (q: string) => q.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** Every word of the search must appear in the title, sub line or keywords. */
export function matches(item: PaletteItem, q: string) {
  const hay = `${item.title} ${item.sub} ${item.keywords ?? ""}`.toLowerCase();
  return words(q).every((w) => hay.includes(w));
}

export type PaletteGroup = { label: string; items: PaletteItem[] };

/**
 * The groups to show. Empty search: Recent and Suggested actions (or the whole scope when one
 * is picked). Typing: up to four per kind, titles starting with the first word first.
 */
export function paletteGroups(items: PaletteItem[], q: string, scope: PaletteScope, recent: string[], suggested: string[]): PaletteGroup[] {
  const inScope = (i: PaletteItem) => scope === "all" || i.kind === scope;
  const byId = new Map(items.map((i) => [i.id, i]));
  let groups: PaletteGroup[];
  if (!words(q).length) {
    if (scope !== "all") groups = [{ label: kindName(scope), items: items.filter(inScope) }];
    else groups = [
      { label: "Recent", items: recent.map((id) => byId.get(id)).filter((i): i is PaletteItem => !!i) },
      { label: "Suggested actions", items: suggested.map((id) => byId.get(id)).filter((i): i is PaletteItem => !!i && i.kind === "actions") },
    ];
  } else {
    const first = words(q)[0];
    const hits = items.filter((i) => inScope(i) && matches(i, q));
    const starts = (i: PaletteItem) => (i.title.toLowerCase().startsWith(first) ? 1 : 0);
    groups = PALETTE_KINDS.map(([k, label]) => ({
      label,
      items: hits.filter((i) => i.kind === k).sort((a, b) => starts(b) - starts(a)).slice(0, PER_GROUP),
    }));
  }
  return groups.filter((g) => g.items.length);
}

/** The results in the order ↑ ↓ walk them. */
export const flatten = (groups: PaletteGroup[]) => groups.flatMap((g) => g.items);

/** The title split around the first search word, for highlighting: [before, match, after]. */
export function splitMatch(title: string, q: string): [string, string, string] {
  const w = words(q)[0];
  const at = w ? title.toLowerCase().indexOf(w) : -1;
  return at < 0 ? [title, "", ""] : [title.slice(0, at), title.slice(at, at + w.length), title.slice(at + w.length)];
}

/** The recent list after opening `id`: newest first, no repeats, at most five. */
export const pushRecent = (recent: string[], id: string) => [id, ...recent.filter((x) => x !== id)].slice(0, RECENT_MAX);

/** The next highlighted row for ↑ / ↓, wrapping around. */
export const moveIndex = (at: number, by: 1 | -1, count: number) => (count ? (at + by + count) % count : 0);

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export const shortcutLabel = (platform: string) => (/mac|iphone|ipad/i.test(platform) ? "⌘K" : "Ctrl K");
