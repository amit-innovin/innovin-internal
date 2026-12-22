import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { loadPhoto } from "@/lib/photo-files";

export const dynamic = "force-dynamic";

const ID = /^[0-9a-f-]{36}$/;

// A profile photo, for anyone signed in (everyone at Innovin sees it next to the person's name).
// The id is random and changes with every upload, so the browser may keep it for good; it is
// still private (never in a shared cache) and can only ever be shown as an image.
export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const notFound = () => NextResponse.json({ error: "Photo not found" }, { status: 404 });
  if (!ID.test(id)) return notFound();
  try {
    const photo = await loadPhoto(id);
    if (!photo) return notFound();
    return new NextResponse(new Uint8Array(photo.bytes), {
      headers: {
        "Content-Type": photo.row.mime,
        "Content-Disposition": "inline",
        "Cache-Control": "private, max-age=31536000, immutable",
        // The app-wide CSP (next.config.ts) also applies: no scripts or plugins from anywhere else.
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Couldn't load the photo. Try again." }, { status: 502 });
  }
}
