import { store } from "./store";
import type { ClaimFileRow } from "./types";

// Where bills and payment proof are kept. With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set,
// files go to the private Supabase Storage bucket "bills" (CLAIM_BUCKET to rename it); without
// them, the bytes are kept in the database. Either way a file is only ever served through
// /api/claims/file after checking who's asking; nothing is public.

const BUCKET = () => process.env.CLAIM_BUCKET || "bills";
const supabase = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
};
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, apikey: key });

export async function saveClaimFile(input: { claimId: string; kind: "bill" | "proof"; name: string; mime: string; bytes: Buffer }): Promise<ClaimFileRow> {
  const id = crypto.randomUUID();
  const sb = supabase();
  const row: ClaimFileRow = { id, claimId: input.claimId, kind: input.kind, name: input.name, mime: input.mime, size: input.bytes.length, storage: sb ? "supabase" : "db", key: sb ? `${input.claimId}/${id}` : "", createdAt: new Date().toISOString() };
  if (sb) {
    const res = await fetch(`${sb.url}/storage/v1/object/${BUCKET()}/${row.key}`, {
      method: "POST",
      headers: { ...headers(sb.key), "Content-Type": input.mime, "x-upsert": "false" },
      body: new Uint8Array(input.bytes),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Couldn't store the file (${res.status})`);
  }
  await store.addClaimFile(row, sb ? null : input.bytes.toString("base64"));
  return row;
}

export async function loadClaimFile(id: string): Promise<{ row: ClaimFileRow; bytes: Buffer } | null> {
  const found = await store.getClaimFile(id);
  if (!found) return null;
  const { row, data } = found;
  if (row.storage === "db") return data ? { row, bytes: Buffer.from(data, "base64") } : null;
  const sb = supabase();
  if (!sb) throw new Error("Supabase Storage isn't configured");
  const res = await fetch(`${sb.url}/storage/v1/object/authenticated/${BUCKET()}/${row.key}`, { headers: headers(sb.key), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Couldn't load the file (${res.status})`);
  return { row, bytes: Buffer.from(await res.arrayBuffer()) };
}
