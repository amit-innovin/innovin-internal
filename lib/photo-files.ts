import { store } from "./store";
import type { PhotoRow } from "./types";

// Profile photos, kept like bills (lib/claim-files.ts): in the private Supabase Storage bucket
// under "photos/" when it's configured, else in the database. Only ever served through
// /api/photo to signed-in staff; nothing is public.

const BUCKET = () => process.env.CLAIM_BUCKET || "bills";
const supabase = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
};
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, apikey: key });

export async function savePhoto(email: string, mime: string, bytes: Buffer): Promise<PhotoRow> {
  const id = crypto.randomUUID();
  const sb = supabase();
  const row: PhotoRow = { id, email, mime, size: bytes.length, storage: sb ? "supabase" : "db", key: sb ? `photos/${id}` : "", createdAt: new Date().toISOString() };
  if (sb) {
    const res = await fetch(`${sb.url}/storage/v1/object/${BUCKET()}/${row.key}`, {
      method: "POST",
      headers: { ...headers(sb.key), "Content-Type": mime, "x-upsert": "false" },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Couldn't store the photo (${res.status})`);
  }
  try {
    await store.addPhoto(row, sb ? null : bytes.toString("base64"));
  } catch (err) {
    // Don't leave bytes in storage that no row points at.
    if (sb) await fetch(`${sb.url}/storage/v1/object/${BUCKET()}/${row.key}`, { method: "DELETE", headers: headers(sb.key), signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
    throw err;
  }
  return row;
}

export async function loadPhoto(id: string): Promise<{ row: PhotoRow; bytes: Buffer } | null> {
  const found = await store.getPhoto(id);
  if (!found) return null;
  const { row, data } = found;
  if (row.storage === "db") return data ? { row, bytes: Buffer.from(data, "base64") } : null;
  const sb = supabase();
  if (!sb) throw new Error("Supabase Storage isn't configured");
  const res = await fetch(`${sb.url}/storage/v1/object/authenticated/${BUCKET()}/${row.key}`, { headers: headers(sb.key), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Couldn't load the photo (${res.status})`);
  return { row, bytes: Buffer.from(await res.arrayBuffer()) };
}

// Deletes a photo's row and its stored bytes. Best effort for the bytes: the row is gone either
// way, so nothing links to or serves the photo any more.
export async function deletePhoto(id: string) {
  const row = await store.deletePhoto(id);
  const sb = supabase();
  if (!row || row.storage !== "supabase" || !sb) return;
  await fetch(`${sb.url}/storage/v1/object/${BUCKET()}/${row.key}`, { method: "DELETE", headers: headers(sb.key), signal: AbortSignal.timeout(15_000) }).catch(() => undefined);
}
