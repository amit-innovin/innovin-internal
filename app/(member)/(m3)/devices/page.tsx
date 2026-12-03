import type { Metadata } from "next";
import { DevicesPage } from "@/components/devices/devices-page";

export const metadata: Metadata = { title: "Devices · Inhouse" };

export default function Page() {
  return <DevicesPage />;
}
