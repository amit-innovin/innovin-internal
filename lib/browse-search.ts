// Browse search: every Browse destination with the words people type for it ("bill" finds
// Reimbursements, "logout" finds Account). Pure, so it is unit-tested.

export type BrowseEntry = { href: string; title: string; keywords: string };

export const BROWSE_ENTRIES: BrowseEntry[] = [
  { href: "/people", title: "People", keywords: "people directory team who colleague say hi wave" },
  { href: "/notifications", title: "Notifications", keywords: "notifications alerts invites kudos" },
  { href: "/claims", title: "Reimbursements", keywords: "reimbursements claims bill expense money cab" },
  { href: "/devices", title: "Devices", keywords: "devices laptop phone macbook iphone accept return" },
  { href: "/wifi", title: "Office Wi-Fi", keywords: "wifi wi-fi internet speed slow" },
  { href: "/days", title: "Days & leave", keywords: "days leave attendance office plan calendar zoho" },
  { href: "/steps", title: "10K steps", keywords: "steps 10k walk league" },
  { href: "/feedback", title: "Feedback", keywords: "feedback idea suggest fix try" },
  { href: "/grievances", title: "Speak up", keywords: "speak up anonymous grievance complaint" },
  { href: "/account", title: "Account & settings", keywords: "account settings birthday notifications say hi sign out logout" },
  { href: "/help", title: "How inhouse works", keywords: "help how install privacy telemetry" },
  { href: "/admin", title: "Admin app", keywords: "admin" },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();

// Every word typed must start a word of the title or keywords: "wi" finds Wi-Fi, "sign out" finds Account.
export function matches(entry: BrowseEntry, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const words = norm(`${entry.title} ${entry.keywords}`).split(" ");
  const joined = words.join("");
  return q.split(" ").every((w) => words.some((x) => x.startsWith(w)) || joined.includes(w));
}

// The hrefs that match, in Browse order; the first is what Enter opens.
export function search(query: string, entries: BrowseEntry[] = BROWSE_ENTRIES): string[] {
  return entries.filter((e) => matches(e, query)).map((e) => e.href);
}
