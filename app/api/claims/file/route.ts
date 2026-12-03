import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { loadClaimFile } from "@/lib/claim-files";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

// A bill or payment proof, only for the person who claimed it and for admins. Never cached
// publicly, never sniffed as another type.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const meta = await store.getClaimFile(id);
  const claim = meta ? await store.getClaim(meta.row.claimId) : null;
  if (!meta || !claim || (actor.role !== "admin" && claim.email.toLowerCase() !== actor.email.toLowerCase())) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
  try {
    const file = await loadClaimFile(id);
    if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.row.mime,
        "Content-Disposition": `inline; filename="${file.row.name.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Couldn't load the file. Try again." }, { status: 502 });
  }
}
