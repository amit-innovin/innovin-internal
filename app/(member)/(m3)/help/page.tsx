import type { Metadata } from "next";
import { HelpPage } from "@/components/help/help-page";

export const metadata: Metadata = { title: "Help · Inhouse" };

export default function Help() {
  return <HelpPage />;
}
