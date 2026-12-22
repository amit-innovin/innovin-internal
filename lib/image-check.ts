// Checks on uploaded files done from their bytes, never their name or the type the browser claims.

export function matchesType(b: Buffer, mime: string) {
  if (mime === "application/pdf") return b.subarray(0, 5).toString("latin1") === "%PDF-";
  if (mime === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (mime === "image/png") return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === "image/webp") return b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  return false;
}

export type ImageInfo = { width: number; height: number; metadata: boolean };

// Width, height and whether EXIF/XMP is present, read from a JPEG's markers. Null when malformed.
function jpegInfo(b: Buffer): ImageInfo | null {
  let i = 2, width = 0, height = 0, metadata = false;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { i += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) break; // end of image / start of scan: headers are done
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) return null;
    const seg = b.subarray(i + 4, i + 2 + len);
    // APP0 (JFIF) and APP2 (colour profile) are all a browser canvas writes. Any other APPn block
    // (EXIF, XMP, IPTC with its place names, maker notes) counts as metadata, and so do comments.
    if ((marker >= 0xe1 && marker <= 0xef && marker !== 0xe2) || marker === 0xfe) metadata = true;
    // SOF markers carry the frame size (C0–CF except C4 DHT, C8 JPG, CC DAC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (seg.length < 5) return null;
      height = seg.readUInt16BE(1);
      width = seg.readUInt16BE(3);
    }
    i += 2 + len;
  }
  // Nothing may hide after the image: it must end at its end-of-image marker.
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;
  return width && height ? { width, height, metadata } : null;
}

// Width, height and EXIF/XMP from a WebP's RIFF chunks. Null when malformed.
function webpInfo(b: Buffer): ImageInfo | null {
  // The RIFF length must cover exactly the file, so nothing rides along after it.
  if (b.length < 20 || b.readUInt32LE(4) !== b.length - 8) return null;
  let i = 12, width = 0, height = 0, metadata = false;
  while (i + 8 <= b.length) {
    const id = b.subarray(i, i + 4).toString("latin1");
    const size = b.readUInt32LE(i + 4);
    const d = b.subarray(i + 8, i + 8 + size);
    if (d.length < size) return null;
    if (id === "EXIF" || id === "XMP ") metadata = true;
    if (id === "VP8X" && size >= 10) {
      if (d[0] & 0x0c) metadata = true; // EXIF / XMP flags
      if (d[0] & 0x02) return null; // animated: a profile picture is a still
      width = 1 + d.readUIntLE(4, 3);
      height = 1 + d.readUIntLE(7, 3);
    } else if (id === "VP8 " && size >= 10 && !width) {
      if (d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) return null;
      width = d.readUInt16LE(6) & 0x3fff;
      height = d.readUInt16LE(8) & 0x3fff;
    } else if (id === "VP8L" && size >= 5 && !width) {
      if (d[0] !== 0x2f) return null;
      const bits = d.readUInt32LE(1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    }
    i += 8 + size + (size & 1);
  }
  return width && height ? { width, height, metadata } : null;
}

export function imageInfo(b: Buffer, mime: "image/jpeg" | "image/webp"): ImageInfo | null {
  if (!matchesType(b, mime)) return null;
  return mime === "image/jpeg" ? jpegInfo(b) : webpInfo(b);
}

export const PHOTO_MAX_BYTES = 300_000;
export const PHOTO_MAX_SIDE = 1024;

// A profile photo as the Account page makes it: WebP or JPEG, square, at most 1024px, under
// 300 KB and without EXIF or XMP (so no location). Returns the bytes or the reason it's refused.
export function checkPhoto(dataUrl: unknown): { mime: "image/jpeg" | "image/webp"; bytes: Buffer } | { error: string } {
  if (typeof dataUrl !== "string") return { error: "Choose a photo" };
  const m = /^data:(image\/(?:jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) return { error: "Photos must be JPEG or WebP" };
  const mime = m[1] as "image/jpeg" | "image/webp";
  const bytes = Buffer.from(m[2], "base64");
  if (bytes.length === 0 || bytes.length > PHOTO_MAX_BYTES) return { error: "That photo is too big. Try again." };
  const info = imageInfo(bytes, mime);
  if (!info) return { error: "That file isn't a photo we can use" };
  if (info.width !== info.height || info.width > PHOTO_MAX_SIDE) return { error: "Photos must be square and at most 1024 px" };
  if (info.metadata) return { error: "Remove the photo's location and camera data first" };
  return { mime, bytes };
}
