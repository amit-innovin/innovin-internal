import type { Metadata } from "next";
import { ClaimsPage } from "@/components/claims/claims-page";

export const metadata: Metadata = { title: "Reimbursements · Inhouse" };

export default function Page() {
  return <ClaimsPage />;
}
