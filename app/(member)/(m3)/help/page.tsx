import type { Metadata } from "next";
import { Suspense } from "react";
import { HelpPage } from "@/components/help/help-page";

export const metadata: Metadata = { title: "How inhouse works · Inhouse" };

export default function Help() {
  return <Suspense><HelpPage /></Suspense>;
}
