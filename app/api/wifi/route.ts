import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store, id as newId } from "@/lib/store";
import { inOfficeToday } from "@/lib/snack-times";
import { setSubmitterCookie, submitterIdentity } from "@/lib/submitter";
import { todayIST } from "@/lib/time";
import { WIFI_AUTO_NOTE, WIFI_FOLLOW_UP_MAX, WIFI_MAX_MBPS, validateWifiReportInput } from "@/lib/wifi-rules";
import { adminWifiView, myWifiView } from "@/lib/wifi-view";

const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const notInOffice = () => NextResponse.json({ error: "Check in to report office Wi-Fi problems.", code: "not-in-office" }, { status: 403 });

const speed = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= WIFI_MAX_MBPS ? Math.round(v * 10) / 10 : undefined;
const delay = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 60_000 ? Math.round(v) : undefined);

// Admins: every report, with who sent it. Members: ?mine=1, only their own reports and how far
// they've got. Nobody else's report is ever readable by a member.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  if (req.nextUrl.searchParams.get("mine") === "1") return NextResponse.json(myWifiView(await store.listWifiByEmail(actor.email, 30)));
  if (actor.role !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await adminWifiView(await store.listWifi(200)));
}

// A report about the office Wi-Fi, only from someone checked in at the office today. Saved with
// their name so admins can follow up (owner decision, Dec 2026).
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const identity = submitterIdentity(req);
  const limited = enforce([["wifiDevice", identity.ref], ["wifiIp", clientIp(req)]]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  const { quality, downMbps, upMbps, delayMs } = body;
  if (quality !== "good" && quality !== "poor") return badRequest("quality must be good or poor");
  if ((downMbps != null && speed(downMbps) === undefined) || (upMbps != null && speed(upMbps) === undefined)) {
    return badRequest(`Speeds must be numbers between 0 and ${WIFI_MAX_MBPS}`);
  }
  if (delayMs != null && delay(delayMs) === undefined) return badRequest("Delay must be a number of milliseconds");
  if (body.note != null && typeof body.note !== "string") return badRequest("Note must be text");
  if (body.issue != null && typeof body.issue !== "string") return badRequest("Pick what's happening");
  const measured = downMbps != null;
  // Sent from the form: where you are and what's happening. An automatic slow report may come
  // first and get its area a moment later.
  const checked = validateWifiReportInput({
    area: body.area == null ? null : str(body.area),
    issue: body.issue == null ? null : str(body.issue),
    note: typeof body.note === "string" ? body.note : "",
    requireArea: !measured,
    requireIssue: !measured,
  });
  if (!checked.ok) return badRequest(checked.errors.area ?? checked.errors.issue ?? checked.errors.note ?? "Invalid report");
  if (!(await inOfficeToday(actor.email, todayIST()))) return notInOffice();

  const created = await store.addWifi({
    id: newId(),
    quality,
    note: checked.note,
    downMbps: speed(downMbps) ?? null,
    upMbps: speed(upMbps) ?? null,
    delayMs: delay(delayMs) ?? null,
    createdAt: new Date().toISOString(),
    area: checked.area,
    issue: checked.issue ?? (measured ? "Slow speed" : null),
    email: actor.email,
    status: "new",
  });
  const res = NextResponse.json(myWifiView([created])[0]);
  setSubmitterCookie(res, identity.deviceId);
  return res;
}

// The sender adds where they're sitting (or a note) to their own report while it's still New.
// Or answers a follow-up or a fix: { id, reply: "still" | "better", note? }. "still" reopens a Fixed report.
export async function PATCH(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const identity = submitterIdentity(req);
  const limited = enforce([["wifiDevice", identity.ref], ["wifiIp", clientIp(req)]]);
  if (limited) return limited;

  const body = await readJSON(req);
  if (!body) return badRequest();
  const id = str(body.id).trim();
  if (!id) return badRequest("Which report?");
  if (body.note != null && typeof body.note !== "string") return badRequest("Note must be text");
  if (body.reply !== undefined) {
    if (body.reply !== "still" && body.reply !== "better") return badRequest("Answer still slow or better");
    const note = typeof body.note === "string" ? body.note.trim() : "";
    if (note.length > WIFI_FOLLOW_UP_MAX) return badRequest(`Keep it within ${WIFI_FOLLOW_UP_MAX} characters`);
    const answered = await store.replyWifi(id, actor.email, body.reply, note || null, new Date().toISOString());
    if (!answered) return NextResponse.json({ error: "You can't answer this report." }, { status: 403 });
    return NextResponse.json(myWifiView([answered])[0]);
  }
  const checked = validateWifiReportInput({ area: body.area == null ? null : str(body.area), note: typeof body.note === "string" ? body.note : "", requireArea: true });
  if (!checked.ok) return badRequest(checked.errors.area ?? checked.errors.note ?? "Invalid report update");
  if (!(await inOfficeToday(actor.email, todayIST()))) return notInOffice();
  const updated = await store.updateWifi(id, actor.email, { area: checked.area, note: checked.note || WIFI_AUTO_NOTE });
  if (!updated) return NextResponse.json({ error: "This report can no longer be changed." }, { status: 403 });
  return NextResponse.json(myWifiView([updated])[0]);
}
