import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { saveDeviceFile } from "@/lib/device-files";
import {
  ALLOWED_DEVICE_PHOTO_MIMES,
  canTake,
  deviceView,
  filesByLog,
  holderOf,
  logByDevice,
  MAX_DEVICE_PHOTO_BYTES,
  REQUIRED_DEVICE_PHOTOS,
} from "@/lib/devices";
import { deviceNames } from "@/lib/device-names";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";
import type { DeviceLogRow } from "@/lib/types";

export const dynamic = "force-dynamic";
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const conflict = (error: string) => NextResponse.json({ error }, { status: 409 });
const notFound = () => NextResponse.json({ error: "That device isn't listed any more. Refresh." }, { status: 404 });

async function log(deviceId: string, email: string, action: DeviceLogRow["action"], note = "", at = new Date().toISOString()) {
  const entry: DeviceLogRow = { id: crypto.randomUUID(), deviceId, email, action, note: note.slice(0, 200), at };
  await store.addDeviceLog(entry);
  return entry;
}

async function view(email: string) {
  const [devices, entries, nameOf] = await Promise.all([store.listDevices(), store.listDeviceLog(null, 2000), deviceNames()]);
  const companyIds = devices.filter((d) => d.kind === "company" && d.status !== "retired").map((d) => d.id);
  const files = companyIds.length ? await store.listDeviceFiles(companyIds) : [];
  const byDevice = logByDevice(entries);
  const photos = filesByLog(files);
  const now = Date.now();
  const me = email.toLowerCase();
  const company = devices
    .filter((d) => d.kind === "company" && d.status !== "retired")
    .map((d) => deviceView(d, byDevice.get(d.id) ?? [], email, nameOf, now, photos));
  const personal = devices
    .filter((d) => d.kind === "personal" && d.ownerEmail?.toLowerCase() === me)
    .map((d) => ({ id: d.id, name: d.name, model: d.model, createdAt: d.createdAt }));
  return { company, personal };
}

type ParsedBody = {
  action: string;
  id: string;
  note: string;
  name: string;
  model: string;
  agree: boolean;
  reportProblem: boolean;
  photos: File[];
};

async function parseRequest(req: NextRequest): Promise<ParsedBody | null> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return null;
    const photos = form.getAll("photos").filter((v): v is File => v instanceof File && v.size > 0);
    return {
      action: str(form.get("action")),
      id: str(form.get("id")),
      note: str(form.get("note")).trim(),
      name: str(form.get("name")).trim(),
      model: str(form.get("model")).trim(),
      agree: form.get("agree") === "true",
      reportProblem: form.get("reportProblem") === "true",
      photos,
    };
  }
  const body = await readJSON(req);
  if (!body) return null;
  return {
    action: str(body.action),
    id: str(body.id),
    note: str(body.note).trim(),
    name: str(body.name).trim(),
    model: str(body.model).trim(),
    agree: body.agree === true,
    reportProblem: body.reportProblem === true,
    photos: [],
  };
}

function validatePhotos(photos: File[]): string | null {
  if (photos.length < REQUIRED_DEVICE_PHOTOS) return `Upload at least ${REQUIRED_DEVICE_PHOTOS} photos of the device`;
  for (const f of photos) {
    if (!ALLOWED_DEVICE_PHOTO_MIMES.has(f.type)) return "Upload JPG, PNG, WebP, or HEIC photos";
    if (f.size > MAX_DEVICE_PHOTO_BYTES) return "Each photo must be 5 MB or smaller";
  }
  return null;
}

async function savePhotos(deviceId: string, logId: string, photos: File[]) {
  await Promise.all(
    photos.map(async (f, i) => {
      const bytes = Buffer.from(await f.arrayBuffer());
      await saveDeviceFile({ deviceId, logId, name: f.name || `photo-${i + 1}.jpg`, mime: f.type, bytes });
    }),
  );
}

// Devices for everyone: company devices (who's accountable, who has it now, history + photos)
// and your own registered personal devices.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  return NextResponse.json(await view(actor.email));
}

// Company actions (take | return | accept | report) require at least 4 condition photos.
// Personal actions: add-personal | remove-personal.
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const parsed = await parseRequest(req);
  if (!parsed) return badRequest();
  const { action, note, reportProblem, photos } = parsed;
  const me = actor.email.toLowerCase();

  if (action === "add-personal") {
    if (!parsed.name || parsed.name.length > 60 || parsed.model.length > 60) return badRequest("Name the device (60 characters at most)");
    if (!parsed.agree) return badRequest("Accept the personal device policy to register it");
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await store.addDevice({ id, kind: "personal", name: parsed.name, model: parsed.model, serial: "", team: "", ownerEmail: actor.email, ownerAccepted: true, status: "ok", note: "", createdBy: actor.email, createdAt: now, updatedAt: now });
    await log(id, actor.email, "added", "Personal device registered; policy accepted", now);
    return NextResponse.json(await view(actor.email), { status: 201 });
  }

  const device = await store.getDevice(parsed.id);
  if (!device) return notFound();

  if (action === "remove-personal") {
    if (device.kind !== "personal" || device.ownerEmail?.toLowerCase() !== me) return NextResponse.json({ error: "That isn't your device" }, { status: 403 });
    await store.removeDevice(device.id);
    return NextResponse.json(await view(actor.email));
  }
  if (device.kind !== "company") return badRequest("That's a personal device");
  const holder = holderOf(await store.listDeviceLog([device.id], 50));
  const owner = device.ownerEmail?.toLowerCase() === me;

  const photoErr = validatePhotos(photos);
  if (photoErr) return badRequest(photoErr);
  if ((action === "report" || reportProblem) && (!note || note.length > 200)) {
    return badRequest("Say what's wrong (200 characters at most)");
  }
  if (note.length > 200) return badRequest("Note is too long (200 characters at most)");

  const now = new Date().toISOString();
  let primaryLog: DeviceLogRow;

  if (action === "take") {
    if (!canTake(device)) return conflict(device.status === "lost" ? "This device is marked lost" : "This device is retired");
    if (holder?.email.toLowerCase() === me) return conflict("You already have it");
    const takeNote = [holder ? `From ${holder.email}` : "", note].filter(Boolean).join(" · ");
    primaryLog = await log(device.id, actor.email, "taken", takeNote, now);
  } else if (action === "return") {
    if (!holder) return conflict("Nobody has it signed out");
    if (holder.email.toLowerCase() !== me && !(owner && device.ownerAccepted)) return NextResponse.json({ error: "Only the person who has it, or its owner, can return it" }, { status: 403 });
    primaryLog = await log(device.id, actor.email, "returned", note, now);
  } else if (action === "report") {
    await store.updateDevice(device.id, { status: "damaged" }, now);
    primaryLog = await log(device.id, actor.email, "reported", note, now);
  } else if (action === "accept") {
    if (!owner) return NextResponse.json({ error: "You aren't this device's owner" }, { status: 403 });
    if (device.ownerAccepted) return conflict("You've already accepted it");
    await store.updateDevice(device.id, { ownerAccepted: true }, now);
    primaryLog = await log(device.id, actor.email, "owner-accepted", note, now);
  } else return badRequest("Unknown action");

  await savePhotos(device.id, primaryLog.id, photos);

  if (action !== "report" && reportProblem) {
    await store.updateDevice(device.id, { status: "damaged" }, now);
    await log(device.id, actor.email, "reported", note, new Date(Date.parse(now) + 1).toISOString());
  }

  return NextResponse.json(await view(actor.email));
}
