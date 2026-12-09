import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { DEVICE_STATUSES, deviceView, filesByLog, holderOf, logByDevice } from "@/lib/devices";
import { deviceNames } from "@/lib/device-names";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";
import type { DeviceLogRow, DeviceStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
async function adminActor() {
  const actor = await currentActor();
  return actor?.role === "admin" ? actor : null;
}
const log = (deviceId: string, email: string, action: DeviceLogRow["action"], note = "") =>
  store.addDeviceLog({ id: crypto.randomUUID(), deviceId, email, action, note: note.slice(0, 200), at: new Date().toISOString() });

async function view(email: string) {
  const [devices, entries, nameOf, employees] = await Promise.all([store.listDevices(), store.listDeviceLog(null, 5000), deviceNames(), store.listEmployees()]);
  const ids = devices.map((d) => d.id);
  const files = ids.length ? await store.listDeviceFiles(ids) : [];
  const byDevice = logByDevice(entries);
  const photos = filesByLog(files);
  const now = Date.now();
  return {
    devices: devices.map((d) => ({ ...deviceView(d, byDevice.get(d.id) ?? [], email, nameOf, now, photos), serial: d.serial, createdAt: d.createdAt })),
    people: employees.filter((e) => !e.leftOn).map((e) => ({ email: e.email, name: e.name || e.email })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function GET() {
  const actor = await adminActor();
  if (!actor) return unauthorized();
  return NextResponse.json(await view(actor.email));
}

// { action: "add", name, model?, serial?, team?, ownerEmail? } · { action: "set-owner", id, ownerEmail|null }
// { action: "status", id, status, note? } · { action: "return", id, note? }
export async function POST(req: NextRequest) {
  const actor = await adminActor();
  if (!actor) return unauthorized();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const action = str(body?.action), note = str(body?.note).trim();
  const now = new Date().toISOString();
  const ownerOf = async (raw: unknown) => {
    const email = str(raw).trim().toLowerCase();
    if (!email) return { email: null };
    const person = await store.getEmployee(email);
    return person && !person.leftOn ? { email: person.email } : { error: "Pick someone who works here" };
  };

  if (action === "add") {
    const name = str(body?.name).trim(), model = str(body?.model).trim(), serial = str(body?.serial).trim(), team = str(body?.team).trim();
    if (!name || name.length > 60 || model.length > 60 || serial.length > 60 || team.length > 60) return badRequest("Name the device (60 characters at most per field)");
    const owner = await ownerOf(body?.ownerEmail);
    if ("error" in owner) return badRequest(owner.error!);
    const id = crypto.randomUUID();
    await store.addDevice({ id, kind: "company", name, model, serial, team, ownerEmail: owner.email, ownerAccepted: false, status: "ok", note: "", createdBy: actor.email, createdAt: now, updatedAt: now });
    await log(id, actor.email, "added");
    if (owner.email) await log(id, actor.email, "owner-set", `Owner: ${owner.email}`);
    return NextResponse.json(await view(actor.email), { status: 201 });
  }

  const device = await store.getDevice(str(body?.id));
  if (!device) return NextResponse.json({ error: "Device not found" }, { status: 404 });

  if (action === "set-owner") {
    if (device.kind !== "company") return badRequest("Personal devices belong to the person who registered them");
    const owner = await ownerOf(body?.ownerEmail);
    if ("error" in owner) return badRequest(owner.error!);
    // A new owner has to accept before they're accountable.
    await store.updateDevice(device.id, { ownerEmail: owner.email, ownerAccepted: false }, now);
    await log(device.id, actor.email, "owner-set", owner.email ? `Owner: ${owner.email}` : "Owner removed");
  } else if (action === "status") {
    const status = str(body?.status) as DeviceStatus;
    if (!DEVICE_STATUSES.includes(status)) return badRequest("Pick ok, damaged, lost or retired");
    await store.updateDevice(device.id, { status, ...(note ? { note } : {}) }, now);
    await log(device.id, actor.email, "status", `${status}${note ? `: ${note}` : ""}`);
  } else if (action === "return") {
    if (!holderOf(await store.listDeviceLog([device.id], 50))) return NextResponse.json({ error: "Nobody has it signed out" }, { status: 409 });
    await log(device.id, actor.email, "returned", note || "Checked in by an admin");
  } else return badRequest("Unknown action");
  return NextResponse.json(await view(actor.email));
}
