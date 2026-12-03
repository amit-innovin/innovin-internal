import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdmin, requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store, id as newId } from "@/lib/store";
import { inOfficeToday } from "@/lib/snack-times";
import { setSubmitterCookie, submitterIdentity } from "@/lib/submitter";
import { todayIST } from "@/lib/time";
import { WIFI_AREAS, WIFI_MAX_MBPS, validateWifiReportInput } from "@/lib/wifi-rules";

const EDIT_WINDOW_MS = 15 * 60_000;
const EPHEMERAL_KEY = crypto.randomBytes(32).toString("hex");
const editSecret = () => process.env.SESSION_SECRET || EPHEMERAL_KEY;

const emailDigest = (email: string) => crypto.createHash("sha256").update(email.toLowerCase()).digest("hex");

function signEditToken(id: string, email: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ id, e: emailDigest(email), i: now }), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", editSecret()).update(`wifi-edit-v1:${payload}`).digest("hex");
  return `${payload}.${sig}`;
}

function verifyEditToken(token: string, id: string, email: string, now = Date.now()): boolean {
  const dot = token.lastIndexOf(".");
  if (dot < 0) return false;
  const payload = token.slice(0, dot);
  const expected = crypto.createHmac("sha256", editSecret()).update(`wifi-edit-v1:${payload}`).digest("hex");
  const a = Buffer.from(token.slice(dot + 1));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { id?: unknown; e?: unknown; i?: unknown };
    if (parsed.id !== id || parsed.e !== emailDigest(email) || typeof parsed.i !== "number") return false;
    return parsed.i <= now + 60_000 && now - parsed.i <= EDIT_WINDOW_MS;
  } catch {
    return false;
  }
}

const speed = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= WIFI_MAX_MBPS ? Math.round(v * 10) / 10 : undefined;

export async function GET() {
  if (!(await isAdmin())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await store.listWifi(100));
}

// A report about the office Wi-Fi: only from someone checked in at the office today. The row
// itself still records no identity, only the result and where in the office.
export async function POST(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const identity = submitterIdentity(req);
  const limited = enforce([
    ["wifiDevice", identity.ref],
    ["wifiIp", clientIp(req)],
  ]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  const { quality, downMbps, upMbps } = body;
  if (quality !== "good" && quality !== "poor") return badRequest("quality must be good or poor");
  if ((downMbps != null && speed(downMbps) === undefined) || (upMbps != null && speed(upMbps) === undefined)) {
    return badRequest(`Speeds must be numbers between 0 and ${WIFI_MAX_MBPS}`);
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== "string") {
    return badRequest("Note must be text");
  }
  const rawArea = body.area === undefined || body.area === null || body.area === "" ? null : str(body.area);
  if (rawArea !== null && !(WIFI_AREAS as readonly string[]).includes(rawArea)) {
    return badRequest("Pick where you're sitting");
  }
  const hasMeasuredSpeed = downMbps != null || upMbps != null;
  const checked = validateWifiReportInput({
    area: rawArea,
    note: typeof body.note === "string" ? body.note : "",
    hasMeasuredSpeed,
    requireArea: !hasMeasuredSpeed,
  });
  if (!checked.ok) {
    return badRequest(checked.errors.area ?? checked.errors.note ?? checked.errors.downMbps ?? "Invalid report");
  }
  if (!(await inOfficeToday(session.email, todayIST()))) {
    return NextResponse.json({ error: "Check in to report office Wi-Fi problems.", code: "not-in-office" }, { status: 403 });
  }

  const created = await store.addWifi({
    id: newId(),
    quality,
    note: checked.note,
    downMbps: speed(downMbps) ?? null,
    upMbps: speed(upMbps) ?? null,
    createdAt: new Date().toISOString(),
    area: checked.area,
  });
  const res = NextResponse.json({ ...created, editToken: signEditToken(created.id, session.email) });
  setSubmitterCookie(res, identity.deviceId);
  return res;
}

// Allows the same device/user to enrich an auto-submitted report with seating area and note within 15 minutes.
export async function PATCH(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const identity = submitterIdentity(req);
  const limited = enforce([
    ["wifiDevice", identity.ref],
    ["wifiIp", clientIp(req)],
  ]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  const id = str(body.id).trim();
  const editToken = str(body.editToken).trim();
  if (!id || !editToken || !verifyEditToken(editToken, id, session.email)) {
    return NextResponse.json({ error: "This report can no longer be updated." }, { status: 403 });
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== "string") {
    return badRequest("Note must be text");
  }
  const rawArea = body.area === undefined || body.area === null || body.area === "" ? null : str(body.area);
  const checked = validateWifiReportInput({
    area: rawArea,
    note: typeof body.note === "string" ? body.note : "",
    hasMeasuredSpeed: true,
    requireArea: true,
  });
  if (!checked.ok) {
    return badRequest(checked.errors.area ?? checked.errors.note ?? "Invalid report update");
  }
  if (!(await inOfficeToday(session.email, todayIST()))) {
    return NextResponse.json({ error: "Check in to report office Wi-Fi problems.", code: "not-in-office" }, { status: 403 });
  }
  const updated = await store.updateWifi(id, {
    area: checked.area,
    note: checked.note || "Auto-reported: download below 30 Mbps",
  });
  if (!updated) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  return NextResponse.json(updated);
}
