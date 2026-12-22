import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin-app/shell";
import { requireAdmin } from "@/lib/admin";
import { picOf } from "@/lib/pictures";

// The admin app (prototype: docs/design/m3/M3AdminApp.dc.html): its own shell, no member navigation.
export default async function AdminAppLayout({ children }: { children: ReactNode }) {
  const actor = await requireAdmin();
  return <AdminShell name={actor.name || actor.email} email={actor.email} pic={picOf(actor)}>{children}</AdminShell>;
}
