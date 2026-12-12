import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LabPage } from "@/components/lab/lab-page";

// The interaction lab: every primitive from the Main interaction board, working against
// /api/lab. Test-only: it exists only where INHOUSE_LAB=1 (e2e), never in production.
export default async function Page() {
  // Read the flag per request, not at build time.
  await connection();
  if (process.env.INHOUSE_LAB !== "1") notFound();
  return <LabPage />;
}
