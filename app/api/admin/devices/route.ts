import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { DEVICE_STATUSES, deviceView, filesByLog, holderOf, logByDevice, remindedToday, type RemindKind } from "@/lib/devices";
import { deviceNames } from "@/lib/device-names";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { store } from "@/lib/store";
import { auditName, recordAudit } from "@/lib/audit";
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
    devices: devices.map((d) => {
      const log = byDevice.get(d.id) ?? [];
      const asked = log.find((l) => l.action === "owner-set");
      const back = log.find((l) => l.action === "taken" || l.action === "returned");
      return {
        ...deviceView(d, log, email, nameOf, now, photos), serial: d.serial, createdAt: d.createdAt,
        // When the current owner was asked to accept, and who put it back on the shelf last.
        askedAt: d.ownerEmail && !d.ownerAccepted ? asked?.at ?? null : null,
        lastReturn: back?.action === "returned" ? { name: nameOf(back.email), at: back.at } : null,
        remindedToday: { return: !!remindedToday(log, "return", now), accept: !!remindedToday(log, "accept", now) },
      };
    }),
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
// { action: "edit", id, name?, model?, serial?, team? } · { action: "remind", id, what: "return" | "accept" }
const STATUS_WORD: Record<DeviceStatus, string> = { ok: "OK", damaged: "Damaged", lost: "Lost", retired: "Retired" };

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
    if (owner.email !== device.ownerEmail) {
      const was = device.ownerEmail ? await auditName(device.ownerEmail) : "No owner";
      const now_ = owner.email ? `${await auditName(owner.email)} (not accepted)` : "No owner";
      await recordAudit(actor.email, { kind: "owner", about: owner.email ?? device.ownerEmail, what: `${device.ownerEmail ? "changed" : "set"} the owner of ${device.name}`, from: was, to: now_, note: owner.email ? "Waiting for them to accept" : "", link: `/admin/devices?device=${device.id}` });
    }
  } else if (action === "status") {
    const status = str(body?.status) as DeviceStatus;
    if (!DEVICE_STATUSES.includes(status)) return badRequest("Pick ok, damaged, lost or retired");
    await store.updateDevice(device.id, { status, ...(note ? { note } : {}) }, now);
    await log(device.id, actor.email, "status", `${status}${note ? `: ${note}` : ""}`);
    if (status !== device.status) {
      await recordAudit(actor.email, { kind: "device", what: `set ${device.name} to ${STATUS_WORD[status]}`, from: STATUS_WORD[device.status], to: STATUS_WORD[status], note, link: `/admin/devices?device=${device.id}` });
    }
  } else if (action === "edit") {
    // Details only; each field is optional, and a name can't be emptied.
    const patch: { name?: string; model?: string; serial?: string; team?: string } = {};
    for (const k of ["name", "model", "serial", "team"] as const) {
      if (body?.[k] === undefined) continue;
      const v = str(body[k]).trim();
      if (v.length > 60) return badRequest("60 characters at most per field");
      patch[k] = v;
    }
    if (patch.name === "") return badRequest("A device needs a name");
    if (!Object.keys(patch).length) return badRequest("Nothing to save");
    await store.updateDevice(device.id, patch, now);
  } else if (action === "remind") {
    // Once a day per device and kind. The person hears it in their bell and as a push.
    const what = str(body?.what) as RemindKind;
    if (what !== "return" && what !== "accept") return badRequest("Remind them to return it or to accept it");
    const entries = await store.listDeviceLog([device.id], 200);
    const to = what === "return" ? holderOf(entries)?.email : device.kind === "company" && !device.ownerAccepted ? device.ownerEmail : null;
    if (!to) return NextResponse.json({ error: what === "return" ? "Nobody has it signed out" : "Nobody is waiting to accept it" }, { status: 409 });
    if (remindedToday(entries, what, Date.now())) return NextResponse.json({ error: "Already reminded today" }, { status: 409 });
    await store.addDeviceLog({ id: crypto.randomUUID(), deviceId: device.id, email: actor.email, action: "reminded", note: what, at: now });
    // The push itself says nothing private (lib/push.ts sends a generic line to one person).
    await sendPush({ title: "Devices", body: "", href: `/devices?device=${device.id}`, tag: `device-${device.id}` }, to).catch(() => {});
  } else if (action === "return") {
    if (!holderOf(await store.listDeviceLog([device.id], 50))) return NextResponse.json({ error: "Nobody has it signed out" }, { status: 409 });
    await log(device.id, actor.email, "returned", note || "Checked in by an admin");
  } else return badRequest("Unknown action");
  return NextResponse.json(await view(actor.email));
}
