import { NextRequest, NextResponse } from "next/server";
import { requestActor } from "@/lib/admin";
import { accountView } from "@/lib/account-view";
import { enforce } from "@/lib/guard";
import { badRequest, clientIp, readJSON } from "@/lib/http";
import { checkPhoto } from "@/lib/image-check";
import { deletePhoto, savePhoto } from "@/lib/photo-files";
import { avatarOf, isTone } from "@/lib/picture-choices";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

// POST: your picture, seen by everyone signed in next to your name. One of:
// { kind: "initials", tone: 0–5 } · { kind: "avatar", emoji } · { kind: "photo", dataUrl } (WebP or
// JPEG, square, ≤ 1024 px, < 300 KB, no EXIF/XMP). A replaced photo is deleted straight away.
export async function POST(req: NextRequest) {
  const actor = await requestActor(req);
  if (!actor) return NextResponse.json({ error: "Sign in with your Innovin Google account" }, { status: 401 });
  const limited = enforce([["pictureUser", actor.email.toLowerCase()], ["writeIp", clientIp(req)]]);
  if (limited) return limited;
  const body = await readJSON(req, 500_000);
  if (!body) return badRequest("That photo is too big. Try again.");

  let value: string;
  let newPhoto: string | null = null;
  if (body.kind === "initials") {
    if (!isTone(body.tone)) return badRequest("Pick one of the colours");
    value = `i:${body.tone}`;
  } else if (body.kind === "avatar") {
    if (typeof body.emoji !== "string" || !avatarOf(body.emoji)) return badRequest("Pick one of the avatars");
    value = `a:${body.emoji}`;
  } else if (body.kind === "photo") {
    const photo = checkPhoto(body.dataUrl);
    if ("error" in photo) return badRequest(photo.error);
    try {
      newPhoto = (await savePhoto(actor.email, photo.mime, photo.bytes)).id;
    } catch {
      return NextResponse.json({ error: "Couldn't save the photo. Try again." }, { status: 502 });
    }
    value = `p:${newPhoto}`;
  } else {
    return badRequest("Pick a photo, an avatar or your initials");
  }

  let result: Awaited<ReturnType<typeof store.setPicture>>;
  try {
    result = await store.setPicture(actor.email, value);
  } catch (err) {
    // Never leave an uploaded photo behind that no one points at.
    if (newPhoto) await deletePhoto(newPhoto).catch(() => undefined);
    throw err;
  }
  const { ok, previous } = result;
  if (!ok) {
    if (newPhoto) await deletePhoto(newPhoto);
    return NextResponse.json({ error: "Sign in again to change your picture" }, { status: 404 });
  }
  // The change is saved; a failed clean-up of the old photo mustn't report it as failed.
  if (previous?.startsWith("p:") && previous !== value) await deletePhoto(previous.slice(2)).catch(() => undefined);
  return NextResponse.json(await accountView(actor.email, actor.role));
}
