"use client";
// The way in when location can't show you're at the office: ask an admin to mark you in today.
// Same request as "Request a fix" on Days, held 5 s with Undo because it reaches someone else.
import { useQueryClient } from "@tanstack/react-query";
import { useHeldSend } from "@/lib/actions";
import type { DaysView } from "@/lib/days";
import { queryKeys, useDays, type FixReason } from "@/lib/queries";

type Ask = { date: string; to: "office"; reason: FixReason };

export function AskAdmin({ className }: { className: string }) {
  const qc = useQueryClient();
  const days = useDays().data;
  const ask = useHeldSend<Ask, DaysView>({
    feature: "today", key: (v) => `fix:${v.date}`, queryKey: queryKeys.days("current"),
    request: (v) => ({ url: "/api/days/fix", method: "POST", json: v }),
    apply: (d, v) => d && { ...d, days: d.days.map((x) => (x.date === v.date ? { ...x, fix: { id: "local", to: v.to, reason: v.reason, status: "pending" as const, note: "", at: new Date().toISOString() } } : x)) },
    message: () => "Sending to admin…",
    onSent: () => void qc.invalidateQueries({ queryKey: queryKeys.days() }),
  });
  if (!days) return null;
  const fix = days.days.find((d) => d.date === days.today)?.fix;
  if (fix?.status === "pending") return <span role="status">Asked an admin to mark you in. Waiting for them.</span>;
  return (
    <button type="button" className={className} onClick={() => ask({ date: days.today, to: "office", reason: "location" })}>
      {fix?.status === "declined" ? "Ask an admin again" : "Ask an admin to mark me in"}
    </button>
  );
}
