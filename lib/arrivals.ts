// Who just showed up in the office between two polls. Pure, so it can be tested on any weekday.
export function newArrivals(prevIds: string[], nextIds: string[]): string[] {
  const before = new Set(prevIds);
  return nextIds.filter((id) => !before.has(id));
}

// Face order: arrivals first (newest first), then everyone else as the API returned them.
// `arrived` is newest-first; anyone in it who is no longer in `ids` is ignored.
export function arrivalOrder(ids: string[], arrived: string[]): string[] {
  const here = new Set(ids);
  const first = arrived.filter((id) => here.has(id));
  const top = new Set(first);
  return [...first, ...ids.filter((id) => !top.has(id))];
}
