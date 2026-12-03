import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { enforce } from "@/lib/guard";
import { badRequest, str } from "@/lib/http";
import { normalizeSnackQuery, searchSnackImages } from "@/lib/snack-images";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const limited = enforce([["snackImageSearch", actor.email]]);
  if (limited) return limited;

  const raw = str(req.nextUrl.searchParams.get("q")).trim();
  if (!raw || raw.length > 60) return badRequest("Enter a snack name under 60 characters");

  const query = normalizeSnackQuery(raw);
  const candidates = await searchSnackImages(query);
  return NextResponse.json({
    query,
    images: candidates.map((c, index) => ({
      index,
      title: c.title,
      source: c.source,
      src: `/api/snacks/image?q=${encodeURIComponent(query)}&i=${index}`,
    })),
  });
}
