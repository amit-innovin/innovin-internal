import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/admin";
import { rupees } from "@/lib/claims";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";
import type { ClaimPatch, ClaimStatus } from "@/lib/types";

export const dynamic = "force-dynamic";
const unauthorized = () => NextResponse.json({ error: "Unauthorized" }, { status: 401 });
async function adminActor() {
  const actor = await currentActor();
  return actor?.role === "admin" ? actor : null;
}
const istDay = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 10);
const csvCell = (v: string | number) => {
  const s = String(v);
  // Quote, and defuse spreadsheet formulas in free text.
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

async function everyone() {
  const [claims, employees] = await Promise.all([store.listClaims(null), store.listEmployees()]);
  const files = claims.length ? await store.listClaimFiles(claims.map((c) => c.id)) : [];
  const nameOf = new Map(employees.map((e) => [e.email.toLowerCase(), e.name || e.email]));
  return claims.map((c) => ({
    ...c,
    name: nameOf.get(c.email.toLowerCase()) ?? c.email,
    files: files.filter((f) => f.claimId === c.id).map(({ id, kind, name, mime, size }) => ({ id, kind, name, mime, size })),
  }));
}

// All claims; ?format=csv&month=YYYY-MM exports that month's approved and paid claims for accounts.
export async function GET(req: NextRequest) {
  if (!(await adminActor())) return unauthorized();
  const list = await everyone();
  if (req.nextUrl.searchParams.get("format") !== "csv") return NextResponse.json(list);
  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return badRequest("Pick a month");
  const rows = list.filter((c) => (c.status === "approved" || c.status === "paid") && istDay(c.spentAt).startsWith(month));
  const lines = [["Spent on", "Name", "Email", "Category", "Purpose", "Amount (INR)", "Status", "Approved by", "Paid on", "Payment reference"].map(csvCell).join(",")];
  for (const c of rows) {
    lines.push([istDay(c.spentAt), c.name, c.email, c.category, c.purpose, (c.amountPaise / 100).toFixed(2), c.status, c.decidedBy ?? "", c.paidAt ? istDay(c.paidAt) : "", c.paidRef].map(csvCell).join(","));
  }
  return new NextResponse(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="claims-${month}.csv"`, "Cache-Control": "private, no-store" } });
}

// { action: "approve" | "reject" | "paid", id, reason? (reject), paidRef? (paid) }
export async function POST(req: NextRequest) {
  const actor = await adminActor();
  if (!actor) return unauthorized();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const claim = await store.getClaim(str(body?.id));
  if (!claim) return NextResponse.json({ error: "Claim not found" }, { status: 404 });
  if (claim.email.toLowerCase() === actor.email.toLowerCase()) return NextResponse.json({ error: "Another admin has to decide your own claim" }, { status: 403 });
  const now = new Date().toISOString();
  const by = actor.name || actor.email;
  let from: ClaimStatus[], patch: ClaimPatch, done: string;
  if (body?.action === "approve") {
    from = ["submitted"]; patch = { status: "approved", decidedBy: by, decidedAt: now, reason: "" }; done = `${rupees(claim.amountPaise)} approved`;
  } else if (body?.action === "reject") {
    const reason = str(body.reason).trim();
    if (!reason || reason.length > 200) return badRequest("Say why it's rejected (200 characters at most)");
    from = ["submitted"]; patch = { status: "rejected", decidedBy: by, decidedAt: now, reason }; done = "Claim rejected";
  } else if (body?.action === "paid") {
    const paidRef = str(body.paidRef).trim();
    if (paidRef.length > 80) return badRequest("Keep the payment reference under 80 characters");
    from = ["approved"]; patch = { status: "paid", paidBy: by, paidAt: now, paidRef }; done = `${rupees(claim.amountPaise)} marked paid`;
  } else return badRequest("Unknown action");
  const updated = await store.updateClaim(claim.id, from, patch, now);
  if (!updated) return NextResponse.json({ error: "Someone already changed this claim. Refresh." }, { status: 409 });
  return NextResponse.json({ ok: true, message: done, claims: await everyone() });
}
