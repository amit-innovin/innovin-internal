import type { Metadata } from "next";
import { BrowsePage } from "@/components/browse/browse-page";
import { requireUser } from "@/lib/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Browse · Inhouse" };

export default async function Page() {
  const actor = await requireUser();
  return <BrowsePage isAdmin={actor.role === "admin"} />;
}
