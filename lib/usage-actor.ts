import crypto from "crypto";

const EPHEMERAL_KEY = crypto.randomBytes(32).toString("hex");

// Read per call so tests can swap the secret. Falls back to a key derived from SESSION_SECRET,
// then to a per-process random key (local dev only).
function key(): string {
  if (process.env.USAGE_SECRET) return process.env.USAGE_SECRET;
  if (process.env.SESSION_SECRET) {
    return crypto.createHmac("sha256", process.env.SESSION_SECRET).update("usage-key-v1").digest("hex");
  }
  return EPHEMERAL_KEY;
}

// Pseudonymous actor: 32 hex chars of an HMAC of the email. Never the email or id.
export function usageActor(email: string): string {
  return crypto
    .createHmac("sha256", key())
    .update(`usage-v1:${email.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}
