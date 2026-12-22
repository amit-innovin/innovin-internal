import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { inOfficeToday } from "@/lib/snack-times";
import { store, id as newId } from "@/lib/store";
import { todayIST } from "@/lib/time";
import { istDayStart, officeToday } from "@/lib/wifi-checks";
import { WIFI_AREAS, WIFI_AUTO_NOTE, WIFI_MAX_MBPS, WIFI_REPEAT_MS, shouldAutoReportWifi } from "@/lib/wifi-rules";
import { myCheckView, myWifiView } from "@/lib/wifi-view";

// Speed checks run at the office, saved with who ran them (owner decision, Dec 2026). Checks
// anywhere else are never sent here: they stay on the device. A slow check files a report.
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const notInOffice = () => NextResponse.json({ error: "Check in at the office to save Wi-Fi checks.", code: "not-in-office" }, { status: 403 });

const speed = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= WIFI_MAX_MBPS ? Math.round(v * 10) / 10 : undefined;
const delay = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 60_000 ? Math.round(v) : undefined);
const areaOf = (v: unknown): string | null | undefined =>
  v == null || v === "" ? null : (WIFI_AREAS as readonly string[]).includes(str(v)) ? str(v) : undefined;

// Your last 8 checks, and today's office numbers per area. Never anyone's name or email.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const today = todayIST();
  const [mine, todays] = await Promise.all([store.listWifiChecksByEmail(actor.email, 8), store.listWifiChecks(istDayStart(today))]);
  return NextResponse.json({ mine: mine.map(myCheckView), office: officeToday(todays) });
}

// { downMbps, upMbps?, delayMs?, area? } → { check, report, repeat }
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const limited = enforce([["wifiCheckUser", actor.email], ["wifiIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  const down = speed(body.downMbps);
  if (down === undefined) return badRequest(`Download must be a number between 0 and ${WIFI_MAX_MBPS}`);
  if (body.upMbps != null && speed(body.upMbps) === undefined) return badRequest(`Upload must be a number between 0 and ${WIFI_MAX_MBPS}`);
  if (body.delayMs != null && delay(body.delayMs) === undefined) return badRequest("Delay must be a number of milliseconds");
  const area = areaOf(body.area);
  if (area === undefined) return badRequest("Pick one of the listed office areas.");
  if (!(await inOfficeToday(actor.email, todayIST()))) return notInOffice();

  const at = new Date().toISOString();
  const up = speed(body.upMbps) ?? null, delayMs = delay(body.delayMs) ?? null;
  let report = null, repeat = false;
  if (shouldAutoReportWifi(down)) {
    // Repeated slow checks add to your last New report instead of filing another one.
    const recent = (await store.listWifiByEmail(actor.email, 5))
      .find((r) => r.status === "new" && Date.parse(at) - Date.parse(r.createdAt) < WIFI_REPEAT_MS);
    if (recent) { report = recent; repeat = true; }
    else {
      report = await store.addWifi({
        id: newId(), quality: "poor", note: WIFI_AUTO_NOTE, downMbps: down, upMbps: up, delayMs, createdAt: at,
        area, issue: "Slow speed", email: actor.email, status: "new",
      });
    }
  }
  const check = await store.addWifiCheck({ id: newId(), email: actor.email, createdAt: at, downMbps: down, upMbps: up, delayMs, area, reportId: report?.id ?? null });
  return NextResponse.json({ check: myCheckView(check), report: report ? myWifiView([report])[0] : null, repeat });
}

// { id, area } — where you were sitting, on your own check from today. The report this check filed
// (not an earlier one it was added to) gets the same area while it's still New.
export async function PATCH(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const limited = enforce([["wifiCheckUser", actor.email], ["wifiIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  const id = str(body.id).trim();
  if (!id) return badRequest("Which check?");
  const area = areaOf(body.area);
  if (area === undefined) return badRequest("Pick one of the listed office areas.");
  const check = await store.setWifiCheckArea(id, actor.email, area, istDayStart(todayIST()));
  if (!check) return NextResponse.json({ error: "This check can no longer be changed." }, { status: 403 });
  let report = null;
  if (check.reportId) {
    const r = (await store.listWifiByEmail(actor.email, 30)).find((x) => x.id === check.reportId);
    if (r && r.status === "new" && Date.parse(r.createdAt) === Date.parse(check.createdAt)) {
      report = await store.updateWifi(r.id, actor.email, { area, note: r.note || WIFI_AUTO_NOTE });
    }
  }
  return NextResponse.json({ check: myCheckView(check), report: report ? myWifiView([report])[0] : null });
}
