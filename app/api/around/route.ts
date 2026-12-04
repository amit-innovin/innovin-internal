import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { whoIsAround } from "@/lib/around-data";

export const dynamic = "force-dynamic";

// Who's working remotely or on leave today, by name, for any signed-in colleague.
export async function GET(req: NextRequest) {
  const session = await requestActor(req);
  if (!session) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  return NextResponse.json(await whoIsAround(session.email));
}
