import { NextRequest, NextResponse } from "next/server";
import { auditName, recordAudit } from "@/lib/audit";
import { currentActor } from "@/lib/admin";
import { rupees } from "@/lib/claims";
import { picsByEmail } from "@/lib/pictures";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";
import type { ClaimPatch, ClaimRow, ClaimStatus } from "@/lib/types";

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
  const picOf = picsByEmail(employees);
  return claims.map((c) => ({
    ...c,
    name: nameOf.get(c.email.toLowerCase()) ?? c.email,
    pic: picOf(c.email),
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

const MAX_BULK = 50;
const plural = (n: number) => `${n} claim${n === 1 ? "" : "s"}`;

// { action: "approve" | "reject" | "paid", id, reason? (reject), paidRef? (paid) }
// { action: "approve" | "paid", ids: [...] (1–50), paidRef? }: several at once. Each claim still goes
// through the same checks (never your own, decided once); the ones that can't be done are reported.
export async function POST(req: NextRequest) {
  const actor = await adminActor();
  if (!actor) return unauthorized();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req);
  const action = body?.action;
  const now = new Date().toISOString();
  const by = actor.name || actor.email;
  const own = (email: string) => email.toLowerCase() === actor.email.toLowerCase();

  if (Array.isArray(body?.ids)) {
    if (action !== "approve" && action !== "paid") return badRequest("Only approve or mark paid work on several claims");
    const raw = body.ids as unknown[];
    if (raw.length > MAX_BULK) return badRequest(`Pick at most ${MAX_BULK} claims at a time`);
    if (raw.some((v) => typeof v !== "string" || !v || v.length > 64)) return badRequest("Unknown claim");
    const ids = [...new Set(raw as string[])];
    if (!ids.length) return badRequest("Pick at least one claim");
    const paidRef = str(body.paidRef).trim();
    if (paidRef.length > 80) return badRequest("Keep the payment reference under 80 characters");
    let done = 0, paise = 0;
    const skipped: { id: string; why: string }[] = [];
    for (const id of ids) {
      const claim = await store.getClaim(id);
      if (!claim) { skipped.push({ id, why: "not found" }); continue; }
      if (own(claim.email)) { skipped.push({ id, why: "your own claim" }); continue; }
      const updated = action === "approve"
        ? await store.updateClaim(id, ["submitted"], { status: "approved", decidedBy: by, decidedAt: now, reason: "" }, now)
        : await store.updateClaim(id, ["approved"], { status: "paid", paidBy: by, paidAt: now, paidRef }, now);
      if (!updated) { skipped.push({ id, why: "someone already changed it" }); continue; }
      done++; paise += claim.amountPaise;
      await auditClaim(actor.email, claim, action, paidRef);
    }
    const verb = action === "approve" ? "approved" : "marked paid";
    const message = done
      ? `${rupees(paise)} ${verb} · ${plural(done)}${skipped.length ? ` · ${skipped.length} skipped` : ""}`
      : `Nothing ${verb}: ${skipped.length === 1 ? skipped[0].why : `${plural(skipped.length)} skipped`}`;
    return NextResponse.json({ ok: done > 0, message, done, skipped, claims: await everyone(), ...(done ? {} : { error: message }) }, { status: done ? 200 : 409 });
  }

  const claim = await store.getClaim(str(body?.id));
  if (!claim) return NextResponse.json({ error: "Claim not found" }, { status: 404 });
  if (own(claim.email)) return NextResponse.json({ error: "Another admin has to decide your own claim" }, { status: 403 });
  let from: ClaimStatus[], patch: ClaimPatch, done: string;
  if (action === "approve") {
    from = ["submitted"]; patch = { status: "approved", decidedBy: by, decidedAt: now, reason: "" }; done = `${rupees(claim.amountPaise)} approved`;
  } else if (action === "reject") {
    const reason = str(body?.reason).trim();
    if (!reason || reason.length > 200) return badRequest("Say why it's rejected (200 characters at most)");
    from = ["submitted"]; patch = { status: "rejected", decidedBy: by, decidedAt: now, reason }; done = "Claim rejected";
  } else if (action === "paid") {
    const paidRef = str(body?.paidRef).trim();
    if (paidRef.length > 80) return badRequest("Keep the payment reference under 80 characters");
    from = ["approved"]; patch = { status: "paid", paidBy: by, paidAt: now, paidRef }; done = `${rupees(claim.amountPaise)} marked paid`;
  } else return badRequest("Unknown action");
  const updated = await store.updateClaim(claim.id, from, patch, now);
  if (!updated) return NextResponse.json({ error: "Someone already changed this claim. Refresh." }, { status: 409 });
  await auditClaim(actor.email, claim, action, patch.paidRef ?? "", patch.reason ?? "");
  return NextResponse.json({ ok: true, message: done, claims: await everyone() });
}

// "approved Rahul K.’s claim ₹1,240 · Cab to client"
async function auditClaim(by: string, claim: ClaimRow, action: "approve" | "reject" | "paid", paidRef = "", reason = "") {
  const name = await auditName(claim.email);
  const what = `${rupees(claim.amountPaise)} · ${claim.purpose || claim.category}`;
  await recordAudit(by, action === "approve"
    ? { kind: "claim", about: claim.email, what: `approved ${name}’s claim ${what}`, from: "Submitted", to: "Approved", link: `/admin/claims?claim=${claim.id}` }
    : action === "reject"
      ? { kind: "claim", about: claim.email, what: `rejected ${name}’s claim ${what}`, from: "Submitted", to: "Rejected", note: `Reason: “${reason}”`, link: `/admin/claims?claim=${claim.id}` }
      : { kind: "claim", about: claim.email, what: `marked ${name}’s claim ${what} as paid`, from: "Approved", to: "Paid", note: paidRef ? `Reference: ${paidRef}` : "", link: `/admin/claims?claim=${claim.id}` });
}
