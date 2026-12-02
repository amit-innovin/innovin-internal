import { NextRequest } from "next/server";
import { enforce } from "@/lib/guard";
import { clientIp } from "@/lib/http";

// The Wi-Fi check's delay probe: an empty, uncached answer.
export const dynamic = "force-dynamic";
export function GET(req: NextRequest) {
  const limited = enforce([["wifiIp", clientIp(req)]]);
  if (limited) return limited;
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
