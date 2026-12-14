import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminFeedbackPage } from "@/components/admin-app/feedback";

export const metadata: Metadata = { title: "Feedback · Admin · Inhouse" };

export default function Page() {
  return <Suspense><AdminFeedbackPage /></Suspense>;
}
