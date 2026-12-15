import type { Metadata } from "next";
import { Suspense } from "react";
import { SnacksPage } from "@/components/snacks/snacks-page";

export const metadata: Metadata = { title: "Tea & snacks · Inhouse" };

export default function Page() {
  // The filters live in the URL (?f=veg,under30), which needs a Suspense boundary.
  return <Suspense><SnacksPage /></Suspense>;
}
