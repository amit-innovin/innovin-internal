import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { peopleDirectory } from "@/lib/around-data";

export const dynamic = "force-dynamic";

// Members' People directory: name, team, today's status and usual office days. Emails are
// already known inside the company (they're the sign-in), so they're used as keys.
export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  return NextResponse.json(await peopleDirectory(session.email));
}
