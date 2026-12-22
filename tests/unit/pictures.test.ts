import { describe, expect, it } from "vitest";
import { checkPhoto, imageInfo, matchesType } from "@/lib/image-check";
import { AVATARS, parsePic, photoUrl } from "@/lib/picture-choices";
import { picOf, picsByEmail, toneFor } from "@/lib/pictures";

const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
function jpeg(w: number, h: number, extra: number[] = []) {
  const sof = seg(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]);
  return Buffer.from([0xff, 0xd8, ...seg(0xe0, ascii("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")), ...extra, ...sof, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
function chunk(id: string, body: number[]) { return [...ascii(id), ...le32(body.length), ...body, ...(body.length & 1 ? [0] : [])]; }
function webp(w: number, h: number, flags = 0, more: number[] = []) {
  const vp8x = chunk("VP8X", [flags, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);
  const bits = ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14);
  const vp8l = chunk("VP8L", [0x2f, ...le32(bits)]);
  const body = [...ascii("WEBP"), ...vp8x, ...more, ...vp8l];
  return Buffer.from([...ascii("RIFF"), ...le32(body.length), ...body]);
}
const url = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString("base64")}`;

describe("image checks", () => {
  it("reads JPEG and WebP sizes from their headers", () => {
    expect(imageInfo(jpeg(512, 512), "image/jpeg")).toEqual({ width: 512, height: 512, metadata: false });
    expect(imageInfo(webp(512, 300), "image/webp")).toEqual({ width: 512, height: 300, metadata: false });
    const lossless = Buffer.from([...ascii("RIFF"), ...le32(4 + 14), ...ascii("WEBP"), ...chunk("VP8L", [0x2f, ...le32((99) | (99 << 14))])]);
    expect(imageInfo(lossless, "image/webp")).toMatchObject({ width: 100, height: 100 });
  });

  it("spots EXIF and XMP", () => {
    expect(imageInfo(jpeg(512, 512, seg(0xe1, ascii("Exif\0\0abcd"))), "image/jpeg")?.metadata).toBe(true);
    expect(imageInfo(jpeg(512, 512, seg(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0x"))), "image/jpeg")?.metadata).toBe(true);
    expect(imageInfo(jpeg(512, 512, seg(0xed, ascii("Photoshop 3.0\0IPTC"))), "image/jpeg")?.metadata).toBe(true);
    expect(imageInfo(jpeg(512, 512, seg(0xfe, ascii("a comment"))), "image/jpeg")?.metadata).toBe(true);
    expect(imageInfo(jpeg(512, 512, seg(0xe2, ascii("ICC_PROFILE\0"))), "image/jpeg")?.metadata).toBe(false);
    expect(imageInfo(webp(512, 512, 0x08), "image/webp")?.metadata).toBe(true);
    expect(imageInfo(webp(512, 512, 0, chunk("EXIF", [1, 2])), "image/webp")?.metadata).toBe(true);
  });

  it("refuses trailing bytes and animated WebP", () => {
    expect(imageInfo(Buffer.concat([jpeg(512, 512), Buffer.from("hidden")]), "image/jpeg")).toBeNull();
    expect(imageInfo(Buffer.concat([webp(512, 512), Buffer.from("hidden")]), "image/webp")).toBeNull();
    expect(imageInfo(webp(512, 512, 0x02), "image/webp")).toBeNull();
  });

  it("accepts only square, small, clean WebP or JPEG photos", () => {
    expect(checkPhoto(url("image/webp", webp(512, 512)))).toMatchObject({ mime: "image/webp" });
    expect(checkPhoto(url("image/jpeg", jpeg(512, 512)))).toMatchObject({ mime: "image/jpeg" });
    expect(checkPhoto(url("image/png", jpeg(512, 512)))).toEqual({ error: "Photos must be JPEG or WebP" });
    expect(checkPhoto(url("image/jpeg", webp(512, 512)))).toEqual({ error: "That file isn't a photo we can use" });
    expect(checkPhoto(url("image/jpeg", jpeg(512, 400)))).toEqual({ error: "Photos must be square and at most 1024 px" });
    expect(checkPhoto(url("image/jpeg", jpeg(4000, 4000)))).toEqual({ error: "Photos must be square and at most 1024 px" });
    expect(checkPhoto(url("image/jpeg", jpeg(512, 512, seg(0xe1, ascii("Exif\0\0")))))).toEqual({ error: "Remove the photo's location and camera data first" });
    expect(checkPhoto(url("image/jpeg", Buffer.concat([jpeg(512, 512), Buffer.alloc(300_001)])))).toEqual({ error: "That photo is too big. Try again." });
    expect(checkPhoto(42)).toEqual({ error: "Choose a photo" });
    expect(checkPhoto("data:image/jpeg;base64,!!")).toEqual({ error: "Photos must be JPEG or WebP" });
  });

  it("keeps the claims type check", () => {
    expect(matchesType(Buffer.from("%PDF-1.7"), "application/pdf")).toBe(true);
    expect(matchesType(jpeg(1, 1), "image/png")).toBe(false);
  });
});

describe("pictures", () => {
  it("parses only known values", () => {
    expect(parsePic("i:5")).toEqual({ kind: "initials", tone: 5 });
    expect(parsePic("i:6")).toBeNull();
    expect(parsePic(`a:${AVATARS[0].emoji}`)).toEqual({ kind: "avatar", emoji: AVATARS[0].emoji });
    expect(parsePic("a:💩")).toBeNull();
    const id = "0b5a7c1e-1111-4222-8333-444455556666";
    expect(parsePic(`p:${id}`)).toEqual({ kind: "photo", url: photoUrl(id) });
    expect(parsePic("p:../../etc")).toBeNull();
    expect(parsePic(null)).toBeNull();
    expect(parsePic("garbage")).toBeNull();
  });

  it("looks pictures up by email without exposing it", () => {
    expect(picOf({ pic: "i:2" }, "x@innovinlabs.com")).toEqual({ kind: "initials", tone: 2 });
    const of = picsByEmail([{ email: "A@innovinlabs.com", pic: "i:1" }, { email: "b@innovinlabs.com", pic: null }]);
    expect(of("a@innovinlabs.com")).toEqual({ kind: "initials", tone: 1 });
    // No choice yet (or not an employee): their email's colour. No email (anonymous): nothing.
    expect(of("b@innovinlabs.com")).toEqual({ kind: "initials", tone: toneFor("b@innovinlabs.com") });
    expect(of("someone@innovinlabs.com")).toEqual({ kind: "initials", tone: toneFor("someone@innovinlabs.com") });
    expect(of(null)).toBeNull();
    expect(picOf(null, null)).toBeNull();
    expect(JSON.stringify(of("b@innovinlabs.com"))).not.toContain("@");
  });

  it("gives everyone a steady initials colour from their email", () => {
    expect(toneFor("Vinod@Innovinlabs.com ")).toBe(toneFor("vinod@innovinlabs.com"));
    const tones = new Set(Array.from({ length: 200 }, (_, i) => toneFor(`person${i}@innovinlabs.com`)));
    expect([...tones].sort()).toEqual([0, 1, 2, 3, 4]); // all five pastels, never the dark sixth
  });
});
