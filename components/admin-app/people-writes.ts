"use client";
// Admin › People writes (board: AdminPeople). Fixing a day is instant with Undo (Undo writes the
// day back as it was, check-in time included). Deciding a fix request or a leave reaches the person,
// so it is held 5 s with Undo and nothing is sent until the toast runs out.
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useHeldSend, useInstantAction } from "@/lib/actions";
import { queryKeys, type PersonMonth, type TeamMonth } from "@/lib/queries";

export type Mode = "office" | "remote" | "none";
export type DayFixV = { email: string; date: string; mode: Mode; checkInTime?: string; prev: { mode: Mode; checkInTime?: string }; text: string };
export type FixDecisionV = { id: string; email: string; date: string; action: "approve" | "decline"; to: "office" | "remote"; note?: string; text: string };
export type LeaveDecisionV = { id: string; status: "approved" | "rejected"; note?: string; text: string };

const dayRequest = (v: DayFixV) => ({
  url: "/api/admin/days", method: "POST" as const,
  json: { email: v.email, date: v.date, mode: v.mode, ...(v.mode !== "none" && v.checkInTime ? { checkInTime: v.checkInTime } : {}) },
});
const undoDay = (v: DayFixV): DayFixV => ({ ...v, mode: v.prev.mode, checkInTime: v.prev.checkInTime, prev: { mode: v.mode, checkInTime: v.checkInTime } });

type TeamPerson = TeamMonth["people"][number];
function withMark(p: TeamPerson, date: string, mode: Mode): TeamPerson {
  const marks = { ...p.marks };
  if (mode === "none") delete marks[date];
  else marks[date] = mode;
  const all = Object.values(marks);
  return { ...p, marks, office: all.filter((m) => m === "office").length, remote: all.filter((m) => m === "remote").length };
}
const teamApply = (d: TeamMonth | undefined, email: string, date: string, mode: Mode | null, dropFix: boolean) =>
  d && {
    ...d,
    fixesWaiting: dropFix ? Math.max(0, d.fixesWaiting - 1) : d.fixesWaiting,
    people: d.people.map((p) => {
      if (p.email !== email) return p;
      const next = mode ? withMark(p, date, mode) : p;
      if (!dropFix) return next;
      const fixes = { ...next.fixes };
      delete fixes[date];
      return { ...next, fixes };
    }),
  };

function personApply(d: PersonMonth | undefined, date: string, mode: Mode | null, dropFixId: string | null) {
  if (!d) return d;
  const days = mode ? d.days.map((x) => (x.date === date ? { ...x, mode: mode === "none" ? null : mode } : x)) : d.days;
  const office = days.filter((x) => x.mode === "office").length, remote = days.filter((x) => x.mode === "remote").length;
  return { ...d, days, summary: { ...d.summary, office, remote }, fixes: dropFixId ? d.fixes.filter((f) => f.id !== dropFixId) : d.fixes };
}

const refreshAll = (qc: ReturnType<typeof useQueryClient>, ...keys: QueryKey[]) => {
  for (const queryKey of [["admin"], queryKeys.days(), ...keys]) void qc.invalidateQueries({ queryKey });
};

// The grid's fixer (its cache is the month grid).
export function useTeamDayFix(month: string) {
  return useInstantAction<DayFixV, TeamMonth>({
    feature: "admin_people", queryKey: ["admin", "team", month], request: dayRequest, reverse: undoDay, message: (v) => v.text,
    apply: (d, v) => teamApply(d, v.email, v.date, v.mode, false),
    also: [["admin"], queryKeys.days()],
  });
}

// The person panel's fixer (its cache is that person's month).
export function usePersonDayFix(email: string, month: string) {
  return useInstantAction<DayFixV, PersonMonth>({
    feature: "admin_people", queryKey: ["admin", "person", email, month], request: dayRequest, reverse: undoDay, message: (v) => v.text,
    apply: (d, v) => personApply(d, v.date, v.mode, null),
    also: [["admin"], queryKeys.days()],
  });
}

const fixRequest = (v: FixDecisionV) => ({ url: "/api/admin/fixes", method: "POST" as const, json: { id: v.id, action: v.action, ...(v.note ? { note: v.note } : {}) } });

export function useTeamFixDecision(month: string) {
  const qc = useQueryClient();
  return useHeldSend<FixDecisionV, TeamMonth>({
    feature: "admin_people", key: (v) => `fix:${v.id}`, queryKey: ["admin", "team", month], request: fixRequest, message: (v) => v.text,
    apply: (d, v) => teamApply(d, v.email, v.date, v.action === "approve" ? v.to : null, true),
    onSent: () => refreshAll(qc, ["admin", "review"]),
  });
}

export function usePersonFixDecision(email: string, month: string) {
  const qc = useQueryClient();
  return useHeldSend<FixDecisionV, PersonMonth>({
    feature: "admin_people", key: (v) => `fix:${v.id}`, queryKey: ["admin", "person", email, month], request: fixRequest, message: (v) => v.text,
    apply: (d, v) => personApply(d, v.date, v.action === "approve" ? v.to : null, v.id),
    onSent: () => refreshAll(qc, ["admin", "review"]),
  });
}

// A leave decision, from the Leaves tab or the person panel; `apply` hides or updates it in that view.
export function useLeaveDecision<D>(queryKey: QueryKey, apply: (d: D | undefined, v: LeaveDecisionV) => D | undefined) {
  const qc = useQueryClient();
  return useHeldSend<LeaveDecisionV, D>({
    feature: "admin_people", key: (v) => `leave:${v.id}`, queryKey, message: (v) => v.text, apply,
    request: (v) => ({ url: "/api/away", method: "PATCH", json: { id: v.id, status: v.status, ...(v.note ? { note: v.note } : {}) } }),
    onSent: () => refreshAll(qc, ["leave"], ["away"]),
  });
}
