import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { saveClaimFile } from "@/lib/claim-files";
import { CLAIM_CATEGORIES, MAX_FILES_BYTES, likelyDuplicate, parseAmount, parseSpentAt, parseUpload, rupees } from "@/lib/claims";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON, str } from "@/lib/http";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";
const signIn = () => NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });

async function mine(email: string) {
  const claims = await store.listClaims(email);
  const files = claims.length ? await store.listClaimFiles(claims.map((c) => c.id)) : [];
  return {
    categories: CLAIM_CATEGORIES,
    claims: claims.map((c) => ({ ...c, files: files.filter((f) => f.claimId === c.id).map(({ id, kind, name, mime, size }) => ({ id, kind, name, mime, size })) })),
  };
}

export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  return NextResponse.json(await mine(actor.email));
}

// { action: "create", category, purpose, amount, spentAt ("YYYY-MM-DDTHH:MM" IST), bill: { name, dataUrl }, proof?, confirmDuplicate? }
// { action: "withdraw", id }
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return signIn();
  const limited = enforce([["writeIp", clientIp(req)]]);
  if (limited) return limited;
  // Bills come inline as data URLs: two files of up to 2 MB, 3 MB together.
  const body = await readJSON(req, 4_300_000);
  if (!body) return badRequest("That's too large. Keep the bill and proof under 3 MB together.");

  if (body.action === "withdraw") {
    const claim = await store.getClaim(str(body.id));
    if (!claim || claim.email.toLowerCase() !== actor.email.toLowerCase()) return NextResponse.json({ error: "Claim not found" }, { status: 404 });
    const done = await store.updateClaim(claim.id, ["submitted"], { status: "withdrawn" }, new Date().toISOString());
    if (!done) return NextResponse.json({ error: "It's already been decided, so it can't be withdrawn" }, { status: 409 });
    return NextResponse.json(await mine(actor.email));
  }
  if (body.action !== "create") return badRequest("Unknown action");

  const category = str(body.category), purpose = str(body.purpose).trim();
  if (!(CLAIM_CATEGORIES as readonly string[]).includes(category)) return badRequest("Pick what it was for");
  if (!purpose || purpose.length > 200) return badRequest("Say what it was for (200 characters at most)");
  const amountPaise = parseAmount(body.amount);
  if (amountPaise === null) return badRequest("Enter an amount between ₹0.01 and ₹1,00,000");
  const spent = parseSpentAt(body.spentAt, Date.now());
  if ("error" in spent) return badRequest(spent.error);
  const bill = parseUpload(body.bill);
  if (!bill) return badRequest("Attach the bill");
  if ("error" in bill) return badRequest(`Bill: ${bill.error}`);
  const proof = parseUpload(body.proof);
  if (proof && "error" in proof) return badRequest(`Payment proof: ${proof.error}`);
  if (bill.bytes.length + (proof && !("error" in proof) ? proof.bytes.length : 0) > MAX_FILES_BYTES) return badRequest("Keep the bill and proof under 3 MB together");

  if (body.confirmDuplicate !== true) {
    const dup = likelyDuplicate(await store.listClaims(actor.email), actor.email, amountPaise, spent.iso);
    if (dup) return NextResponse.json({ error: `You already claimed ${rupees(amountPaise)} for that day (${dup.purpose}). Send it again if this is a different expense.`, duplicate: true }, { status: 409 });
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  try {
    // Files first: a claim never exists without its bill.
    await saveClaimFile({ claimId: id, kind: "bill", ...bill });
    if (proof && !("error" in proof)) await saveClaimFile({ claimId: id, kind: "proof", ...proof });
  } catch {
    return NextResponse.json({ error: "Couldn't save the bill. Try again." }, { status: 502 });
  }
  await store.addClaim({ id, email: actor.email, category, purpose, amountPaise, spentAt: spent.iso, status: "submitted", decidedBy: null, decidedAt: null, reason: "", paidBy: null, paidAt: null, paidRef: "", createdAt: now, updatedAt: now });
  return NextResponse.json(await mine(actor.email), { status: 201 });
}
