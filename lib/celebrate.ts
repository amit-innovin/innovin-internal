// True the first time per key per day, so a rare win celebrates once and not on every re-render or reload.
export function celebrateOnce(key: string, today: string, storage: Pick<Storage, "getItem" | "setItem">): boolean {
  const k = `celebrated:${key}`;
  if (storage.getItem(k) === today) return false;
  storage.setItem(k, today);
  return true;
}
