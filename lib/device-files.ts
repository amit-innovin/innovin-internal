import { store } from "./store";
import type { DeviceFileRow } from "./types";

// Device condition photos. With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set, files go to the
// private Supabase Storage bucket "devices" (DEVICE_BUCKET to rename it); without them, bytes are
// kept in the database. Served only through /api/devices/file for signed-in members.

const BUCKET = () => process.env.DEVICE_BUCKET || "devices";
const supabase = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
};
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, apikey: key });

export async function saveDeviceFile(input: { deviceId: string; logId: string; name: string; mime: string; bytes: Buffer }): Promise<DeviceFileRow> {
  const id = crypto.randomUUID();
  const sb = supabase();
  const row: DeviceFileRow = {
    id,
    deviceId: input.deviceId,
    logId: input.logId,
    name: input.name,
    mime: input.mime,
    size: input.bytes.length,
    storage: sb ? "supabase" : "db",
    key: sb ? `${input.deviceId}/${input.logId}/${id}` : "",
    createdAt: new Date().toISOString(),
  };
  if (sb) {
    const res = await fetch(`${sb.url}/storage/v1/object/${BUCKET()}/${row.key}`, {
      method: "POST",
      headers: { ...headers(sb.key), "Content-Type": input.mime, "x-upsert": "false" },
      body: new Uint8Array(input.bytes),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Couldn't store the photo (${res.status})`);
  }
  await store.addDeviceFile(row, sb ? null : input.bytes.toString("base64"));
  return row;
}

export async function loadDeviceFile(id: string): Promise<{ row: DeviceFileRow; bytes: Buffer } | null> {
  const found = await store.getDeviceFile(id);
  if (!found) return null;
  const { row, data } = found;
  if (row.storage === "db") return data ? { row, bytes: Buffer.from(data, "base64") } : null;
  const sb = supabase();
  if (!sb) throw new Error("Supabase Storage isn't configured");
  const res = await fetch(`${sb.url}/storage/v1/object/authenticated/${BUCKET()}/${row.key}`, {
    headers: headers(sb.key),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Couldn't load the photo (${res.status})`);
  return { row, bytes: Buffer.from(await res.arrayBuffer()) };
}
