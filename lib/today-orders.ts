// Today's tea answer and snack pick as orders: who picked (a keyed ref, never an email), when the
// snack order went in, and taking someone's orders back when they stop being in the office.
import { keyedRef } from "./submitter";
import { snackTimes } from "./snack-times";
import { currentRound, pickOpen, SNACK_ORDER_KEY } from "./snacks-rules";
import { store } from "./store";
import { todayIST } from "./time";

// Today's pick uses a keyed ref (server secret), so picks can't be matched to people by hashing emails.
export const pickRef = (email: string) => keyedRef("snackpick", email);

const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
// When today's order went in: an admin pressed "Mark ordered" (kept as a setting, so it works
// with nothing picked), or marked a shelf item bought on today's date (office time). Null if not yet.
export async function orderedAtToday(items: { orderedAt: string | null }[], today: string) {
  const placed = await store.getSetting<{ date: string; at: string }>(SNACK_ORDER_KEY);
  const times = [placed?.date === today ? placed.at : null, ...items.map((i) => i.orderedAt)].filter((t): t is string => !!t && istDay(t) === today);
  return times.sort().at(-1) ?? null;
}

export type DroppedOrders = { tea: boolean; snack: boolean };

// Tea and snacks are for people in the office, so someone who is no longer in comes off whatever
// is still open. A closed round or an order already placed stays as it is.
export async function dropOpenOrders(email: string): Promise<DroppedOrders> {
  const today = todayIST(), now = new Date(), ref = pickRef(email);
  const [times, answers, picks, items] = await Promise.all([snackTimes(), store.listTeaAnswers(today), store.listSnackPicks(today), store.listSnacks()]);
  const round = currentRound(now, times);
  const tea = !!round?.open && answers.some((a) => a.round === round.id && a.email === email && a.going);
  if (tea) await store.setTeaAnswer(today, round!.id, email, null);
  const snack = picks.some((p) => p.voterRef === ref) && pickOpen(now, times, !!(await orderedAtToday(items.filter((i) => i.status === "shelf"), today)));
  if (snack) await store.setSnackPick(today, ref, null);
  return { tea, snack };
}
