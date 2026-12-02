import type { Metadata } from "next";
import { AccountPage } from "@/components/account/account-page";

export const metadata: Metadata = { title: "Account · Inhouse" };

export default function Page() {
  return <AccountPage />;
}
