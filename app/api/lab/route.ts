import { NextResponse } from "next/server";
import { badRequest, readJSON, type Body } from "@/lib/http";

export const dynamic = "force-dynamic";

// Test-only backing for /lab: it records what the interaction primitives send so e2e can see
// exactly when a write happened. Off (404) unless INHOUSE_LAB=1, which production never sets,
// so it needs no session or rate limit. Records live in server memory only.
type LabRecord = { method: string; json: Body; at: string };
const records: LabRecord[] = [];

const enabled = () => process.env.INHOUSE_LAB === "1";
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

async function write(req: Request, method: string) {
  if (!enabled()) return notFound();
  const json = await readJSON(req, 10_000);
  if (!json) return badRequest();
  // The lab page's "Fail next" box: a failed write saves nothing.
  if (json.fail === true) return NextResponse.json({ error: "The lab was told to fail this one." }, { status: 409 });
  records.push({ method, json, at: new Date().toISOString() });
  return NextResponse.json({ ok: true });
}

export async function GET() {
  if (!enabled()) return notFound();
  return NextResponse.json(records);
}

export const POST = (req: Request) => write(req, "POST");
export const PATCH = (req: Request) => write(req, "PATCH");

export async function DELETE() {
  if (!enabled()) return notFound();
  records.length = 0;
  return NextResponse.json({ ok: true });
}
