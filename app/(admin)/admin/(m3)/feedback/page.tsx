import { redirect } from "next/navigation";
import { FEEDBACK_STATUSES } from "@/lib/feedback";

// The Feedback board now lives inside Speak up (Messages / Feedback board). Old links keep working.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { show } = await searchParams;
  const keep = FEEDBACK_STATUSES.find((s) => s === show && s !== "open");
  redirect(`/admin/speak-up?view=feedback${keep ? `&show=${keep}` : ""}`);
}
