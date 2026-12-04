import type { Metadata } from "next";
import { Suspense } from "react";
import { PeoplePage } from "@/components/people/people-page";

export const metadata: Metadata = { title: "People · Inhouse" };

export default function Page() {
  return <Suspense><PeoplePage /></Suspense>;
}
