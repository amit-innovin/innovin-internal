import type { Metadata } from "next";
import { SnacksPage } from "@/components/snacks/snacks-page";

export const metadata: Metadata = { title: "Tea & snacks · Inhouse" };

export default function Page() {
  return <SnacksPage />;
}
