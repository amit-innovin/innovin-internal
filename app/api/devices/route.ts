import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { canTake, deviceView, holderOf, logByDevice } from "@/lib/devices";
import { deviceNames } from "@/lib/device-names";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";
import type { DeviceLogRow } from "@/lib/types";

export const dynamic = "force-dynamic";
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const conflict = (error: string) => NextResponse.json({ error }, { status: 409 });
const notFound = () => NextResponse.json({ error: "That device isn't listed any more. Refresh." }, { status: 404 });
const log = (deviceId: string, email: string, action: DeviceLogRow["action"], note = "") =>
  store.addDeviceLog({ id: crypto.randomUUID(), deviceId, email, action, note: note.slice(0, 200), at: new Date().toISOString() });

async function view(email: string) {
  const [devices, entries, nameOf] = await Promise.all([store.listDevices(), store.listDeviceLog(null, 2000), deviceNames()]);
  const byDevice = logByDevice(entries);
  const now = Date.now();
  const me = email.toLowerCase();
  const company = devices.filter((d) => d.kind === "company" && d.status !== "retired").map((d) => deviceView(d, byDevice.get(d.id) ?? [], email, nameOf, now));
  const personal = devices.filter((d) => d.kind === "personal" && d.ownerEmail?.toLowerCase() === me).map((d) => ({ id: d.id, name: d.name, model: d.model, createdAt: d.createdAt }));
  return { company, personal };
}

// Devices for everyone: company devices (who's accountable, who has it now) and your own
// registered personal devices.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  return NextResponse.json(await view(actor.email));
}

// { action: "take" | "return" | "report" | "accept", id, note? }
// { action: "add-personal", name, model?, agree: true } · { action: "remove-personal", id }
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const action = str(body?.action), note = str(body?.note).trim();
  const me = actor.email.toLowerCase();

  if (action === "add-personal") {
    const name = str(body?.name).trim(), model = str(body?.model).trim();
    if (!name || name.length > 60 || model.length > 60) return badRequest("Name the device (60 characters at most)");
    if (body?.agree !== true) return badRequest("Accept the personal device policy to register it");
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await store.addDevice({ id, kind: "personal", name, model, serial: "", team: "", ownerEmail: actor.email, ownerAccepted: true, status: "ok", note: "", createdBy: actor.email, createdAt: now, updatedAt: now });
    await log(id, actor.email, "added", "Personal device registered; policy accepted");
    return NextResponse.json(await view(actor.email), { status: 201 });
  }

  const device = await store.getDevice(str(body?.id));
  if (!device) return notFound();

  if (action === "remove-personal") {
    if (device.kind !== "personal" || device.ownerEmail?.toLowerCase() !== me) return NextResponse.json({ error: "That isn't your device" }, { status: 403 });
    await store.removeDevice(device.id);
    return NextResponse.json(await view(actor.email));
  }
  if (device.kind !== "company") return badRequest("That's a personal device");
  const holder = holderOf(await store.listDeviceLog([device.id], 50));
  const owner = device.ownerEmail?.toLowerCase() === me;

  if (action === "take") {
    if (!canTake(device)) return conflict(device.status === "lost" ? "This device is marked lost" : "This device is retired");
    if (holder?.email.toLowerCase() === me) return conflict("You already have it");
    // Taking it from someone else is a hand-over: from now on it's with you.
    await log(device.id, actor.email, "taken", holder ? `From ${holder.email}` : "");
  } else if (action === "return") {
    if (!holder) return conflict("Nobody has it signed out");
    if (holder.email.toLowerCase() !== me && !(owner && device.ownerAccepted)) return NextResponse.json({ error: "Only the person who has it, or its owner, can return it" }, { status: 403 });
    await log(device.id, actor.email, "returned", note);
  } else if (action === "report") {
    if (!note || note.length > 200) return badRequest("Say what's wrong (200 characters at most)");
    await store.updateDevice(device.id, { status: "damaged" }, new Date().toISOString());
    await log(device.id, actor.email, "reported", note);
  } else if (action === "accept") {
    if (!owner) return NextResponse.json({ error: "You aren't this device's owner" }, { status: 403 });
    if (device.ownerAccepted) return conflict("You've already accepted it");
    await store.updateDevice(device.id, { ownerAccepted: true }, new Date().toISOString());
    await log(device.id, actor.email, "owner-accepted");
  } else return badRequest("Unknown action");
  return NextResponse.json(await view(actor.email));
}
