import type { Metadata } from "next";
import { ClaimsAdmin } from "@/components/admin-app/claims";

export const metadata: Metadata = { title: "Claims · Admin · Inhouse" };

export default function Page() {
  return <ClaimsAdmin />;
}
