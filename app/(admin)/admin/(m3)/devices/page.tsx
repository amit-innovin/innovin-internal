import type { Metadata } from "next";
import { DevicesAdmin } from "@/components/admin-app/devices";

export const metadata: Metadata = { title: "Devices · Admin · Inhouse" };

export default function Page() {
  return <DevicesAdmin />;
}
