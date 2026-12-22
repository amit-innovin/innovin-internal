import { deflateSync } from "node:zlib";

// Hand-built image bytes for picture tests. The JPEG/WebP ones carry only headers (the server reads
// sizes and metadata from those); the PNG is a real image a browser can decode.
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const seg = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
const chunk = (id: string, body: number[]) => [...ascii(id), ...le32(body.length), ...body, ...(body.length & 1 ? [0] : [])];

export function jpeg(w: number, h: number, exif = false) {
  const app1 = exif ? seg(0xe1, ascii("Exif\0\0GPS")) : [];
  const sof = seg(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]);
  return Buffer.from([0xff, 0xd8, ...app1, ...sof, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}
export function webp(w: number, h: number) {
  const body = [...ascii("WEBP"), ...chunk("VP8X", [0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]), ...chunk("VP8L", [0x2f, ...le32(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14))])];
  return Buffer.from([...ascii("RIFF"), ...le32(body.length), ...body]);
}
export const dataUrl = (mime: string, b: Buffer) => `data:${mime};base64,${b.toString("base64")}`;

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function pngChunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, sum]);
}
// A w × h PNG: a blue sky over an orange ground, so a crop is visibly a photo.
export function png(w: number, h: number) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1) + 1 + x * 3;
    const [r, g, b] = y < h / 2 ? [80, 160, 230] : [240, 150, 60];
    rows[o] = r; rows[o + 1] = g; rows[o + 2] = b;
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(rows)), pngChunk("IEND", Buffer.alloc(0))]);
}
