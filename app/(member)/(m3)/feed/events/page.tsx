import type { Metadata } from "next";
import { Suspense } from "react";
import { EventsPage } from "@/components/events/events-page";

export const metadata: Metadata = { title: "Events · Inhouse" };

export default function Page() {
  // The tab and filter live in the URL (?when=past&show=sports), which needs a Suspense boundary.
  return <Suspense><EventsPage /></Suspense>;
}
