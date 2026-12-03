import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { badRequest, str } from "@/lib/http";
import {
  fetchSnackImageBytes,
  MAX_CANDIDATES,
  normalizeSnackQuery,
  searchSnackImages,
} from "@/lib/snack-images";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  const raw = str(req.nextUrl.searchParams.get("q")).trim();
  if (!raw || raw.length > 60) return badRequest("Enter a snack name under 60 characters");

  const rawIndex = req.nextUrl.searchParams.get("i");
  let index = 0;
  if (rawIndex !== null) {
    const parsed = Number(rawIndex);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed >= MAX_CANDIDATES) {
      return badRequest("Choose a valid image index");
    }
    index = parsed;
  }

  const query = normalizeSnackQuery(raw);
  const candidates = await searchSnackImages(query);
  const picks = rawIndex !== null ? candidates.slice(index, index + 1) : candidates;

  for (const candidate of picks) {
    const img = await fetchSnackImageBytes(candidate.url);
    if (img) {
      return new NextResponse(Buffer.from(img.bytes), {
        status: 200,
        headers: {
          "Content-Type": img.contentType,
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }

  return NextResponse.json({ error: "No image found for this snack" }, { status: 404 });
}
