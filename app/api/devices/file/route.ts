import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { loadDeviceFile } from "@/lib/device-files";

export const dynamic = "force-dynamic";

// Device condition photos, served only to signed-in members. Never cached publicly, never sniffed.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  try {
    const file = await loadDeviceFile(id);
    if (!file) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
    return new NextResponse(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.row.mime,
        "Content-Disposition": `inline; filename="${file.row.name.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Couldn't load the photo. Try again." }, { status: 502 });
  }
}
