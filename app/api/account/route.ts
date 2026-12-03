import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { store } from "@/lib/store";
import { zohoPeople } from "@/lib/zoho-people";

export const dynamic = "force-dynamic";
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const validDayMonth = (v: string) => MMDD.test(v) && !Number.isNaN(Date.parse(`2024-${v}T00:00:00Z`)) && new Date(`2024-${v}T00:00:00Z`).toISOString().slice(5, 10) === v;

async function view(email: string, role: "admin" | "member") {
  const [me, zoho] = await Promise.all([store.getEmployee(email), zohoPeople()]);
  // Zoho People's date wins; an admin-entered one is the fallback. Day and month only.
  const fromZoho = zoho.get(email.toLowerCase())?.birthday ?? null;
  const birthday = fromZoho ?? me?.birthday ?? null;
  return {
    email, name: me?.name ?? email, role,
    birthday, birthdaySource: fromZoho ? "zoho" as const : birthday ? "admin" as const : null,
    hideBirthday: me?.hideBirthday ?? false,
    officeDays: me?.officeDays ?? [], sayHi: me?.sayHi ?? false,
  };
}

export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  return NextResponse.json(await view(actor.email, actor.role));
}

// { birthday?: "MM-DD" | null, hideBirthday?: boolean } — day and month only, never a year.
export async function PATCH(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const hasDate = body?.birthday !== undefined, hasHide = body?.hideBirthday !== undefined;
  if (!body || (!hasDate && !hasHide)) return badRequest("Nothing to change");
  if (hasDate && !(body.birthday === null || (typeof body.birthday === "string" && validDayMonth(body.birthday)))) return badRequest("Give your birthday as day and month");
  if (hasHide && typeof body.hideBirthday !== "boolean") return badRequest("Say whether to show your birthday");
  const gone = NextResponse.json({ error: "Sign in again to change your settings" }, { status: 404 });
  if (hasDate && !(await store.setBirthday(actor.email, body.birthday as string | null))) return gone;
  if (hasHide && !(await store.setBirthdayHidden(actor.email, body.hideBirthday as boolean))) return gone;
  return NextResponse.json(await view(actor.email, actor.role));
}
