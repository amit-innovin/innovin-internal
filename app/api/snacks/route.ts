import { NextRequest, NextResponse } from "next/server";
import { isAdmin, requestActor } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { enforce } from "@/lib/guard";
import { badRequest, type Body, clientIp, readJSON, str } from "@/lib/http";
import { id, store } from "@/lib/store";
import { inOfficeToday, snackSchedule, snackTimes } from "@/lib/snack-times";
import { pickCounts, pickOpen, popularToday, settleOrder, type Settled, SNACK_ORDER_KEY, SNACK_SECTIONS } from "@/lib/snacks-rules";
import type { SnackItem, SnackPatch, SnackPick, SnackSection } from "@/lib/types";
import { MAX_CANDIDATES } from "@/lib/snack-images";
import { keyedRef } from "@/lib/submitter";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });

// Votes are kept against a keyed hash of the voter, never the email: one vote each, and nobody,
// admins included, can see who wants what. Suggestions store no author at all.
const voterRef = (email: string) => keyedRef("snackvote", email);
// Today's pick uses a keyed ref (server secret), so picks can't be matched to people by hashing emails.
const pickRef = (email: string) => keyedRef("snackpick", email);

const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
// When today's order went in: an admin pressed "Mark ordered" (kept as a setting, so it works
// with nothing picked), or marked a shelf item bought on today's date (office time). Null if not yet.
async function orderedAtToday(items: { orderedAt: string | null }[], today: string) {
  const placed = await store.getSetting<{ date: string; at: string }>(SNACK_ORDER_KEY);
  const times = [placed?.date === today ? placed.at : null, ...items.map((i) => i.orderedAt)].filter((t): t is string => !!t && istDay(t) === today);
  return times.sort().at(-1) ?? null;
}

// The admin's menu fields, from a POST (new shelf item) or an "edit". Only the fields sent are
// returned; a string is an error message.
function menuFields(body: Body): SnackPatch | string {
  const out: SnackPatch = {};
  if ("name" in body) {
    const name = str(body.name).trim().replace(/\s+/g, " ");
    if (!name || name.length > 60) return "Name the snack in under 60 characters";
    out.name = name;
  }
  if ("note" in body) out.note = str(body.note).trim().slice(0, 60);
  if ("price" in body) {
    if (body.price === null || body.price === "") out.price = null;
    else if (Number.isInteger(body.price) && (body.price as number) >= 1 && (body.price as number) <= 2000) out.price = body.price as number;
    else return "Price is whole rupees, 1 to 2000";
  }
  if ("section" in body) {
    if (body.section === null || body.section === "") out.section = null;
    else if ((SNACK_SECTIONS as readonly string[]).includes(str(body.section))) out.section = body.section as SnackSection;
    else return "Unknown section";
  }
  if ("veg" in body) {
    if (typeof body.veg !== "boolean") return "Veg is yes or no";
    out.veg = body.veg;
  }
  if ("emoji" in body) {
    const emoji = str(body.emoji).trim();
    if (emoji.length > 16 || /[\p{L}\p{N}]/u.test(emoji)) return "Pick one emoji";
    out.emoji = emoji || null;
  }
  // The chosen fetched photo: { q: search words, i: result index }, or null for the default.
  if ("photo" in body) {
    const p = body.photo as { q?: unknown; i?: unknown } | null;
    if (p === null) out.photo = null;
    else {
      const q = str(p?.q).trim().replace(/\s+/g, " ");
      if (!q || q.length > 60 || !Number.isInteger(p?.i) || (p!.i as number) < 0 || (p!.i as number) >= MAX_CANDIDATES) return "Pick one of the fetched photos";
      out.photo = { q, i: p!.i as number };
    }
  }
  if ("min" in body) {
    if (body.min === null || body.min === "") out.minQty = null;
    else if (Number.isInteger(body.min) && (body.min as number) >= 2 && (body.min as number) <= 50) out.minQty = body.min as number;
    else return "A group deal needs 2 to 50 people";
  }
  return out;
}

const offToday = (i: SnackItem, today: string) => i.offOn === today;

function shortMoves(picks: SnackPick[], settled: Settled) {
  const tally = new Map<string, { from: string; to: string | null; n: number }>();
  for (const p of picks) {
    if (!(p.itemId in settled.short)) continue;
    const to = settled.final[p.voterRef] ?? null, key = `${p.itemId}>${to}`;
    const row = tally.get(key) ?? { from: p.itemId, to, n: 0 };
    row.n += 1;
    tally.set(key, row);
  }
  return [...tally.values()].sort((a, b) => b.n - a.n);
}

async function view(email: string) {
  const today = todayIST();
  const [items, votes, admin, picks, schedule] = await Promise.all([store.listSnacks(), store.listSnackVotes(), isAdmin(), store.listSnackPicks(today), snackSchedule()]);
  const { times, extendedBy } = schedule;
  const me = voterRef(email);
  const shelfItems = items.filter((i) => i.status === "shelf");
  const shelfIds = shelfItems.map((i) => i.id);
  const orderedAt = await orderedAtToday(shelfItems, today);
  const ordered = !!orderedAt;
  const counts = pickCounts(picks, shelfIds);
  // An item switched off for today is out of today's order: its picks (and backups) settle as if it were gone.
  const settled = settleOrder(shelfItems.filter((i) => !offToday(i, today)), picks);
  const mine = picks.find((p) => p.voterRef === pickRef(email)) ?? null;
  const row = (i: SnackItem) => ({
    id: i.id, name: i.name, note: i.note, orderedAt: i.orderedAt,
    price: i.price ?? null, section: i.section ?? null, veg: i.veg ?? true, emoji: i.emoji ?? null, min: i.minQty ?? null, photo: i.photo ?? null,
    offToday: offToday(i, today),
    // A group deal shows how many have joined (a count, never who): it's what you decide on.
    ...(i.minQty ? { joined: counts[i.id] ?? 0 } : {}),
    votes: votes.filter((v) => v.itemId === i.id).length, mine: votes.some((v) => v.itemId === i.id && v.voterRef === me),
  });
  const byVotes = (a: { votes: number; name: string }, b: { votes: number; name: string }) => b.votes - a.votes || a.name.localeCompare(b.name);
  // Members see the shelf by name (no counts: they change nothing for them); suggestions keep their
  // +N because the +1 is how people push one onto the shelf. Admins get the quantities to order.
  const shelfRows = shelfItems.map(row).sort((a, b) => a.name.localeCompare(b.name));
  // After the order: what you're actually getting (your pick, your backup if a deal fell short, or nothing).
  const result = ordered && mine
    ? { item: settled.final[mine.voterRef] ?? null, picked: mine.itemId, ...(mine.itemId in settled.short ? { joined: settled.short[mine.itemId] } : {}) }
    : null;
  return {
    shelf: admin ? shelfRows : shelfRows.map(({ votes: _v, ...rest }) => rest),
    suggestions: items.filter((i) => i.status === "suggested").map(row).sort(byVotes),
    // Today's single pick: counts per item and which one is yours. Voter refs stay on the server.
    today: {
      open: pickOpen(new Date(), times, ordered),
      orderAt: times.orderAt,
      extendedBy,
      ordered,
      ...(admin ? { orderedAt, canUndo: (await store.getSetting<{ date: string }>(SNACK_ORDER_KEY))?.date === today } : {}),
      // Admins: picks per item, and the settled quantity (deals that fell short moved to backups).
      ...(admin ? { picks: shelfIds.map((itemId) => ({ itemId, count: counts[itemId] ?? 0, final: settled.counts[itemId] ?? 0 })) } : {}),
      // Admins: where a short deal's joiners go (counts per backup; null = nothing to fall back on).
      ...(admin ? { moves: shortMoves(picks, settled) } : {}),
      popular: popularToday(Object.fromEntries(shelfItems.filter((i) => !offToday(i, today)).map((i) => [i.id, counts[i.id] ?? 0]))),
      mine: mine?.itemId ?? null,
      backup: mine?.backupId ?? null,
      result,
    },
    canManage: admin,
  };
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
  // Admins stock the shelf with its menu fields; a member's suggestion is just a name.
  const fields = toShelf ? menuFields({ ...body, name }) : {};
  if (typeof fields === "string") return badRequest(fields);
  const existing = (await store.listSnacks()).find((s) => s.status !== "dismissed" && s.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (toShelf) {
      if (existing.status !== "shelf") {
        await store.setSnackStatus(existing.id, "shelf", null);
        await auditShelf(session.email, `added ${existing.name} to the snack shelf`, "Not on the shelf", shelfLine(fields as SnackPatch));
      }
      const { name: _n, ...rest } = fields;
      if (Object.keys(rest).length) await store.updateSnack(existing.id, rest);
    }
    else if (!(await store.listSnackVotes()).some((v) => v.itemId === existing.id && v.voterRef === voterRef(session.email))) await store.toggleSnackVote(existing.id, voterRef(session.email));
  } else {
    const item = await store.addSnack({ ...fields, id: id(), name, note: str(body?.note).trim().slice(0, 60), status: toShelf ? "shelf" : "suggested", orderedAt: null, createdAt: new Date().toISOString() });
    if (toShelf) await auditShelf(session.email, `added ${name} to the snack shelf`, "Not on the shelf", shelfLine(fields as SnackPatch));
    if (!toShelf) await store.toggleSnackVote(item.id, voterRef(session.email));
  }
  return NextResponse.json(await view(session.email), { status: 201 });
}

// Shelf changes for the audit log (ideas and votes aren't logged).
const shelfLine = (f: SnackPatch) => [f.price != null ? `₹${f.price}` : "", f.minQty ? `group deal, ${f.minQty} picks` : ""].filter(Boolean).join(" · ") || "On the shelf";
const auditShelf = (by: string, what: string, from: string, to: string) => recordAudit(by, { kind: "office", what, from, to, link: "/admin/office?tab=shelf&sub=shelf" });

// { id, action: "vote" } toggles your "I'd like this". Admins: "add" (suggestion → shelf),
// "dismiss", "ordered" (bought: starts the count again), "remove" (off the shelf).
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
    if (!(await inOfficeToday(session.email, today))) return NextResponse.json({ error: "Snacks are for people in the office today. Check in at the office first.", code: "not-in-office" }, { status: 403 });
    const items = await store.listSnacks();
    if (!pickOpen(new Date(), await snackTimes(), !!(await orderedAtToday(items.filter((i) => i.status === "shelf"), today)))) return NextResponse.json({ error: "Today's order is in. Picks open again tomorrow.", code: "closed" }, { status: 409 });
    const listed = (i: SnackItem | undefined) => !!i && i.status === "shelf" && !offToday(i, today);
    if (action === "pick" && !listed(item)) return NextResponse.json({ error: "That snack isn't on today's list" }, { status: 409 });
    // Joining a group deal needs a backup: a plain item on today's list, for if the deal falls short.
    let backup: string | null = null;
    if (action === "pick" && item.minQty) {
      const b = items.find((i) => i.id === str(body?.backup));
      if (!listed(b) || b!.minQty) return badRequest("Choose a backup from today's other snacks");
      backup = b!.id;
    }
    await store.setSnackPick(today, pickRef(session.email), action === "pick" ? itemId : null, backup);
    return NextResponse.json(await view(session.email));
  }
  if (action === "vote") {
    await store.toggleSnackVote(itemId, voterRef(session.email));
    return NextResponse.json(await view(session.email));
  }
  if (!["add", "dismiss", "ordered", "remove", "edit", "today"].includes(action)) return badRequest("Unknown action");
  if (!(await isAdmin())) return NextResponse.json({ error: "Only admins can manage the snack shelf" }, { status: 403 });
  if (action === "edit") {
    const { id: _i, action: _a, ...rest } = body ?? {};
    const patch = menuFields(rest);
    if (typeof patch === "string") return badRequest(patch);
    if (patch.name && (await store.listSnacks()).some((s) => s.id !== itemId && s.status !== "dismissed" && s.name.toLowerCase() === patch.name!.toLowerCase())) return NextResponse.json({ error: "Another snack already has that name" }, { status: 409 });
    await store.updateSnack(itemId, patch);
    if (patch.price !== undefined && patch.price !== (item.price ?? null) && item.status === "shelf") {
      await auditShelf(session.email, `changed the price of ${item.name}`, item.price == null ? "No price" : `₹${item.price}`, patch.price == null ? "No price" : `₹${patch.price}`);
    }
  }
  // On today / off for today only: it stays on the shelf for tomorrow.
  if (action === "today") {
    if (typeof body?.on !== "boolean") return badRequest();
    await store.updateSnack(itemId, { offOn: body.on ? null : todayIST() });
  }
  if (action === "add") {
    await store.setSnackStatus(itemId, "shelf", item.orderedAt);
    if (item.status !== "shelf") await auditShelf(session.email, `added ${item.name} to the snack shelf`, "Not on the shelf", shelfLine(item));
  }
  if (action === "dismiss" || action === "remove") {
    await store.setSnackStatus(itemId, "dismissed", item.orderedAt);
    if (action === "remove" && item.status === "shelf") await auditShelf(session.email, `took ${item.name} off the snack shelf`, shelfLine(item), "Off the shelf");
  }
  if (action === "ordered") { await store.setSnackStatus(itemId, item.status, new Date().toISOString()); await store.clearSnackVotes(itemId); }
  return NextResponse.json(await view(session.email));
}
