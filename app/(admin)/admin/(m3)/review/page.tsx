import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewAdmin } from "@/components/admin-app/review";

export const metadata: Metadata = { title: "Review · Admin · Inhouse" };

export default function Page() {
  // The queue, the item and where you came from live in the URL (?q=&id=&from=).
  return <Suspense><ReviewAdmin /></Suspense>;
}
