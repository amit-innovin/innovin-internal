"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { track } from "@/lib/usage-client";

type Vital = { name: string; value: number; rating?: string };

// Stable reference: useReportWebVitals would otherwise report duplicates.
function reportVital(m: Vital) {
  // CLS is a small unitless score; scale it so the allow-list's non-negative number keeps the detail.
  const value = m.name === "CLS" ? m.value * 1000 : m.value;
  track("web_vital", { metric: m.name, value, rating: m.rating ?? "" });
}

export function Usage() {
  const pathname = usePathname();
  useEffect(() => { track("page_view"); }, [pathname]);
  useReportWebVitals(reportVital);
  return null;
}
