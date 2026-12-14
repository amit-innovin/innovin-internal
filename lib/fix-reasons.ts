// The reasons a member can give when asking to fix a past day. Client-safe (no store imports),
// so the Request a fix sheet can list them; lib/fixes.ts re-exports it for the server.
import type { FixReason } from "./types";

export const FIX_REASONS: Record<FixReason, string> = { forgot: "Forgot to mark", "wrong-place": "Marked the wrong place", "phone-off": "Phone was off", other: "Other" };
