import { NextRequest, NextResponse } from "next/server";
import { isAdmin, requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { id, store } from "@/lib/store";
import { checkedInToday, snackTimes, snackTimesWithBase } from "@/lib/snack-times";
import { isSnackSection, pickCounts, pickOpen, popularIds, POPULAR_DAYS, SNACK_COVER_RUPEES, SNACK_ORDER_KEY } from "@/lib/snacks-rules";
import type { SnackPatch } from "@/lib/types";
import { keyedRef } from "@/lib/submitter";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });

// Votes are kept against a keyed hash of the voter, never the email: one vote each, and nobody,
// admins included, can see who wants what. Suggestions store no author at all.
const voterRef = (email: string) => keyedRef("snackvote", email);
// Today's pick uses a keyed ref (server secret), so picks can't be matched to people by hashing emails.
const pickRef = (email: string) => keyedRef("snackpick", email);

const mins = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
// When today's order went in: an admin pressed "Mark ordered" (kept as a setting, so it works
// with nothing picked), or marked a shelf item bought on today's date (office time). Null if not yet.
async function orderedAtToday(items: { orderedAt: string | null }[], today: string) {
  const placed = await store.getSetting<{ date: string; at: string }>(SNACK_ORDER_KEY);
  const times = [placed?.date === today ? placed.at : null, ...items.map((i) => i.orderedAt)].filter((t): t is string => !!t && istDay(t) === today);
  return times.sort().at(-1) ?? null;
}

const daysBack = (today: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) - (i + 1) * 86_400_000).toISOString().slice(0, 10));

async function view(email: string) {
  const today = todayIST();
  const [items, votes, admin, picks, times, week] = await Promise.all([
    store.listSnacks(), store.listSnackVotes(), isAdmin(), store.listSnackPicks(today), snackTimesWithBase(),
    Promise.all(daysBack(today, POPULAR_DAYS).map((d) => store.listSnackPicks(d))).then((all) => all.flat()),
  ]);
  const me = voterRef(email);
  const shelfIds = items.filter((i) => i.status === "shelf").map((i) => i.id);
  const orderedAt = await orderedAtToday(items.filter((i) => i.status === "shelf"), today);
  const ordered = !!orderedAt;
  const counts = pickCounts(picks, shelfIds);
  const popular = new Set(popularIds([...week, ...picks], shelfIds));
  const row = (i: (typeof items)[number]) => ({
    id: i.id, name: i.name, note: i.note, orderedAt: i.orderedAt, votes: votes.filter((v) => v.itemId === i.id).length, mine: votes.some((v) => v.itemId === i.id && v.voterRef === me),
    section: i.section ?? null, priceRupees: i.priceRupees ?? null, veg: i.veg ?? null, offToday: i.offOn === today, popular: popular.has(i.id),
  });
  const byVotes = (a: { votes: number; name: string }, b: { votes: number; name: string }) => b.votes - a.votes || a.name.localeCompare(b.name);
  // Members see the shelf by name (no counts: they change nothing for them); suggestions keep their
  // +N because the +1 is how people push one onto the shelf. Admins get the quantities to order.
  // An item an admin took off today's menu is hidden from members for the day; admins still see it.
  const shelfRows = items.filter((i) => i.status === "shelf").map(row).sort((a, b) => a.name.localeCompare(b.name));
  return {
    shelf: admin ? shelfRows : shelfRows.filter((r) => !r.offToday).map(({ votes: _v, ...rest }) => rest),
    coverRupees: SNACK_COVER_RUPEES,
    suggestions: items.filter((i) => i.status === "suggested").map(row).sort(byVotes),
    // Today's single pick: counts per item and which one is yours. Voter refs stay on the server.
    today: {
      open: pickOpen(new Date(), times, ordered),
      orderAt: times.orderAt,
      // Minutes an admin added to today's cutoff (0 when it's the usual time).
      extendedMin: Math.max(0, mins(times.orderAt) - mins(times.baseOrderAt)),
      ordered,
      ...(admin ? { orderedAt, canUndo: (await store.getSetting<{ date: string }>(SNACK_ORDER_KEY))?.date === today } : {}),
      ...(admin ? { picks: shelfIds.map((itemId) => ({ itemId, count: counts[itemId] ?? 0 })) } : {}),
      mine: picks.find((p) => p.voterRef === pickRef(email))?.itemId ?? null,
    },
    canManage: admin,
  };
}

// An admin's edit of an item's menu fields. Only the fields sent change; a message means it's invalid.
function editPatch(b: Record<string, unknown>, today: string): SnackPatch | string {
  const patch: SnackPatch = {};
  if (b.name !== undefined) {
    const name = str(b.name).trim().replace(/\s+/g, " ");
    if (!name || name.length > 60) return "Name the snack in under 60 characters";
    patch.name = name;
  }
  if (b.note !== undefined) { const note = str(b.note).trim(); if (note.length > 60) return "Keep the note under 60 characters"; patch.note = note; }
  if (b.section !== undefined) { if (b.section !== null && !isSnackSection(b.section)) return "Pick a section"; patch.section = b.section as SnackPatch["section"]; }
  if (b.priceRupees !== undefined) {
    if (b.priceRupees !== null && !(Number.isInteger(b.priceRupees) && (b.priceRupees as number) >= 0 && (b.priceRupees as number) <= 1000)) return "Price is whole rupees, up to ₹1,000";
    patch.priceRupees = b.priceRupees as number | null;
  }
  if (b.veg !== undefined) { if (b.veg !== null && typeof b.veg !== "boolean") return "Say veg or non-veg"; patch.veg = b.veg as boolean | null; }
  if (b.offToday !== undefined) { if (typeof b.offToday !== "boolean") return "Say whether it's on today's menu"; patch.offOn = b.offToday ? today : null; }
  return patch;
}

export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return signIn();
  return NextResponse.json(await view(session.email));
}

// { name } suggests a snack (or +1s it if someone already suggested it). Admins can pass
// { name, shelf: true } to put it straight on the shelf.
export async function POST(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const name = str(body?.name).trim().replace(/\s+/g, " ");
  if (!name || name.length > 60) return badRequest("Name the snack in under 60 characters");
  const toShelf = body?.shelf === true;
  if (toShelf && !(await isAdmin())) return NextResponse.json({ error: "Only admins can stock the shelf" }, { status: 403 });
  const existing = (await store.listSnacks()).find((s) => s.status !== "dismissed" && s.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (toShelf && existing.status !== "shelf") await store.setSnackStatus(existing.id, "shelf", null);
    else if (!(await store.listSnackVotes()).some((v) => v.itemId === existing.id && v.voterRef === voterRef(session.email))) await store.toggleSnackVote(existing.id, voterRef(session.email));
  } else {
    const item = await store.addSnack({ id: id(), name, note: str(body?.note).trim().slice(0, 60), status: toShelf ? "shelf" : "suggested", orderedAt: null, createdAt: new Date().toISOString() });
    if (!toShelf) await store.toggleSnackVote(item.id, voterRef(session.email));
  }
  return NextResponse.json(await view(session.email), { status: 201 });
}

// { id, action: "vote" } toggles your "I'd like this". Admins: "add" (suggestion → shelf),
// "dismiss", "ordered" (bought: starts the count again), "remove" (off the shelf), "edit" (menu
// fields: name, note, section, priceRupees, veg, offToday).
export async function PATCH(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const itemId = str(body?.id), action = str(body?.action);
  // Recording a manual purchase and undoing it are atomic and safe to retry.
  if (action === "order-placed" || action === "order-undo") {
    if (!(await isAdmin())) return NextResponse.json({ error: "Only admins can manage the snack shelf" }, { status: 403 });
    await store.setSnackOrder(todayIST(), action === "order-placed" ? new Date().toISOString() : null);
    return NextResponse.json(await view(session.email));
  }
  if (!itemId) return badRequest();
  const item = await store.getSnack(itemId);
  if (!item || item.status === "dismissed") return NextResponse.json({ error: "That snack is no longer listed" }, { status: 404 });
  if (action === "pick" || action === "unpick") {
    const today = todayIST();
    if (!(await checkedInToday(session.email, today))) return NextResponse.json({ error: "Snacks are for people who checked in today. Check in on Home first.", code: "not-checked-in" }, { status: 403 });
    const items = await store.listSnacks();
    if (!pickOpen(new Date(), await snackTimes(), !!(await orderedAtToday(items.filter((i) => i.status === "shelf"), today)))) return NextResponse.json({ error: "Today's order is in. Picks open again tomorrow.", code: "closed" }, { status: 409 });
    if (action === "pick" && (item.status !== "shelf" || item.offOn === today)) return NextResponse.json({ error: "That snack isn't on today's list" }, { status: 409 });
    await store.setSnackPick(today, pickRef(session.email), action === "pick" ? itemId : null);
    return NextResponse.json(await view(session.email));
  }
  if (action === "vote") {
    await store.toggleSnackVote(itemId, voterRef(session.email));
    return NextResponse.json(await view(session.email));
  }
  if (action === "edit") {
    if (!(await isAdmin())) return NextResponse.json({ error: "Only admins can manage the snack shelf" }, { status: 403 });
    const patch = editPatch(body ?? {}, todayIST());
    if (typeof patch === "string") return badRequest(patch);
    if (patch.name && (await store.listSnacks()).some((s) => s.id !== itemId && s.status !== "dismissed" && s.name.toLowerCase() === patch.name!.toLowerCase())) return NextResponse.json({ error: "That's already on the shelf" }, { status: 409 });
    await store.updateSnack(itemId, patch);
    return NextResponse.json(await view(session.email));
  }
  if (!["add", "dismiss", "ordered", "remove"].includes(action)) return badRequest("Unknown action");
  if (!(await isAdmin())) return NextResponse.json({ error: "Only admins can manage the snack shelf" }, { status: 403 });
  if (action === "add") await store.setSnackStatus(itemId, "shelf", item.orderedAt);
  if (action === "dismiss" || action === "remove") await store.setSnackStatus(itemId, "dismissed", item.orderedAt);
  if (action === "ordered") { await store.setSnackStatus(itemId, item.status, new Date().toISOString()); await store.clearSnackVotes(itemId); }
  return NextResponse.json(await view(session.email));
}
