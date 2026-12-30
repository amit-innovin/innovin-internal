import type { Metadata } from "next";
import { Suspense } from "react";
import { TodayPage } from "@/components/admin-app/today";

export const metadata: Metadata = { title: "Today · Admin · Inhouse" };

export default function Page() {
  return <Suspense><TodayPage /></Suspense>;
}
