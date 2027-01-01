import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditPage } from "@/components/admin-app/audit";

export const metadata: Metadata = { title: "Audit log · Admin · Inhouse" };

export default function Page() {
  return <Suspense><AuditPage /></Suspense>;
}
