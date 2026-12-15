import type { Metadata } from "next";
import { Suspense } from "react";
import { FeedbackPage } from "@/components/feedback/feedback-page";

export const metadata: Metadata = { title: "Feedback · Inhouse" };

export default function Page() {
  // The tab and sort live in the URL (?show=planned&sort=new), which needs a Suspense boundary.
  return <Suspense><FeedbackPage /></Suspense>;
}
