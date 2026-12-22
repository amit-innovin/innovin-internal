import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { sendPush } from "@/lib/push";
import { store } from "@/lib/store";
import { WIFI_FIX_NOTE_MAX, WIFI_FOLLOW_UP_MAX } from "@/lib/wifi-rules";
import { adminWifiView } from "@/lib/wifi-view";

// Admins move Wi-Fi reports on (Acknowledged, Fixed) and follow up with the person who sent one.
// The reporter sees it on their own report and in the bell, which reads it from the report itself.
//   { ids: string[], status: "ack" | "fixed", note?: string }
//   { id: string, followUp: string }
export async function PATCH(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  if (actor.role !== "admin") return NextResponse.json({ error: "Only admins can do that" }, { status: 403 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  if (!body) return badRequest();
  const at = new Date().toISOString();

  if (body.followUp !== undefined) {
    const id = str(body.id).trim();
    const text = str(body.followUp).trim();
    if (!id) return badRequest("Which report?");
    if (!text) return badRequest("Write a message");
    if (text.length > WIFI_FOLLOW_UP_MAX) return badRequest(`Keep it within ${WIFI_FOLLOW_UP_MAX} characters`);
    const row = await store.setWifiFollowUp(id, text, actor.name, at);
    if (!row) return NextResponse.json({ error: "That report has nobody to follow up with" }, { status: 404 });
    if (row.email) await sendPush({ title: "Office Wi-Fi", body: "", href: "/wifi", tag: `wifi-${row.id}` }, row.email).catch(() => {});
    return NextResponse.json((await adminWifiView([row]))[0]);
  }

  const status = body.status;
  if (status !== "ack" && status !== "fixed") return badRequest("status must be ack or fixed");
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 100))] : [];
  if (!ids.length || ids.length > 100) return badRequest("Pick the reports to change");
  if (body.note != null && typeof body.note !== "string") return badRequest("Note must be text");
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (status === "ack" && note) return badRequest("Only Mark fixed takes a note");
  if (note.length > WIFI_FIX_NOTE_MAX) return badRequest(`Keep the note within ${WIFI_FIX_NOTE_MAX} characters`);

  const changed = await store.setWifiStatus(ids, status, actor.name, at, note || null);
  // Each person hears once, however many of their reports changed.
  const people = [...new Set(changed.flatMap((r) => (r.email ? [r.email] : [])))];
  await Promise.all(people.map((email) => sendPush({ title: "Office Wi-Fi", body: "", href: "/wifi", tag: `wifi-${status}` }, email).catch(() => {})));
  return NextResponse.json({ changed: await adminWifiView(changed) });
}
