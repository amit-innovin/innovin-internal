// What admin Today's "Needs you" says about the snack order. Before the cut-off it's a heads-up;
// after it, the order still needs marking (members see "Picks closed" until then). Nothing when
// the order is marked or the shelf is empty: there's nothing to place.
export type SnackToday = { open: boolean; ordered: boolean; orderAt: string; picks?: { count: number }[] };

export function snackNeed(today: SnackToday, shelfItems: number, time: (hhmm: string) => string): { title: string; urgent: boolean } | null {
  if (today.ordered || shelfItems === 0) return null;
  if (today.open) return { title: `Snack order goes in at ${time(today.orderAt)}`, urgent: false };
  const picks = (today.picks ?? []).reduce((n, p) => n + p.count, 0);
  return { title: `Place today's snack order · ${picks} pick${picks === 1 ? "" : "s"}`, urgent: true };
}
