import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { USER_COOKIE, pushSession } from "@/lib/auth";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { pushConfigured, vapidPublicKey } from "@/lib/push";
import { validPushEndpoint } from "@/lib/push-endpoint";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";
const B64_KEY = /^[A-Za-z0-9+/_-]{16,256}={0,2}$/;

// The browser needs the public VAPID key to subscribe; it's public by design.
export async function GET() {
  return NextResponse.json({ enabled: pushConfigured(), publicKey: vapidPublicKey() });
}

// Register (or refresh) this browser's push subscription for the signed-in employee.
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  if (!pushConfigured()) return NextResponse.json({ error: "Push isn't configured" }, { status: 503 });

  const body = await readJSON(req);
  const endpoint = str(body?.endpoint).trim();
  const p256dh = str((body?.keys as Record<string, unknown>)?.p256dh).trim();
  const auth = str((body?.keys as Record<string, unknown>)?.auth).trim();
  // Only accept real push endpoints and base64-encoded keys, so bogus rows can't slow broadcasts.
  if (!validPushEndpoint(endpoint) || !B64_KEY.test(p256dh) || !B64_KEY.test(auth)) return badRequest("Invalid subscription");

  const sessionBinding = pushSession(req.cookies.get(USER_COOKIE)?.value);
  if (!sessionBinding) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  await store.savePushSubscription({
    ...sessionBinding,
    endpoint,
    p256dh,
    auth,
    email: actor.email,
    createdAt: new Date().toISOString(),
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const endpoint = str(body?.endpoint).trim();
  if (!endpoint) return badRequest("Invalid subscription");
  const mine = await store.listPushSubscriptions(actor.email);
  if (mine.some((s) => s.endpoint === endpoint)) await store.deletePushSubscription(endpoint);
  return NextResponse.json({ ok: true });
}
