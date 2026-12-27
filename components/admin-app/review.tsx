"use client";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, Flag, MessageSquareWarning } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/m3";
import { celebrate } from "@/components/m3/celebrate";
import { Lappy } from "@/components/m3/lappy";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useHeldSend } from "@/lib/actions";
import type { FeedbackItem } from "@/lib/feedback";
import { possibleRepeats, rupees } from "@/lib/claims";
import {
  queryKeys, useAdminClaimAction, useAdminClaims, useAdminReview, useAllGrievances, useFeedback, useRemoveFeedback, useRemovePost, useReported,
  type AdminClaim, type FeedbackBoard, type Grievance, type ReportedPost, type ReviewData, type ReviewFix, type ReviewLeave, type ReviewZohoLeave,
} from "@/lib/queries";
import { ConfirmDialog, isTyping, useWide } from "./inbox";
import {
  ClaimBody, FB_STATUS, FeedbackBody, first, FIX_REASON, FixBody, leaveDays, leaveShort, LeaveBody, modeWord, PostBody, span, SPEAK_STATUS, SpeakBody, ZohoBody,
} from "./review-items";
import { dayLabel, Loading, useMe } from "./ui";

type Q = "leave" | "fix" | "claims" | "speak" | "fb";
const QUEUES: [Q, string][] = [["leave", "Leave requests"], ["fix", "Attendance fixes"], ["claims", "Claims"], ["speak", "Speak up"], ["fb", "Feedback"]];
const Q_TITLE: Record<Q, string> = { leave: "Leave requests", fix: "Attendance fix requests", claims: "Claims", speak: "Speak up", fb: "Feedback board" };
const Q_SUB: Record<Q, string> = { leave: "Oldest first · x or tick to select several", fix: "From members’ Request a fix", claims: "To review first, then to pay · tick to approve several", speak: "Urgent first, then reported posts", fb: "Open posts with no reply yet" };
const FROM: Record<string, [string, string]> = { today: ["Today", "/admin/today"], people: ["People › Leaves", "/admin/people?tab=leaves"], speak: ["Speak up", "/admin/speak-up"], claims: ["Claims", "/admin/claims"] };

type Item =
  | { id: string; q: "leave"; kind: "leave"; r: ReviewLeave; since: string }
  | { id: string; q: "leave"; kind: "zoho"; r: ReviewZohoLeave; since: string }
  | { id: string; q: "fix"; kind: "fix"; r: ReviewFix; since: string }
  | { id: string; q: "claims"; kind: "claim"; c: AdminClaim; since: string }
  | { id: string; q: "speak"; kind: "speak"; g: Grievance; since: string }
  | { id: string; q: "speak"; kind: "post"; p: ReportedPost; since: string }
  | { id: string; q: "fb"; kind: "fb"; f: FeedbackItem; since: string };

// "waiting 5 h" / "waiting 3 d", red from 2 days.
function waiting(since: string, now: number, word = "waiting") {
  const h = Math.max(0, (now - Date.parse(since)) / 3600_000);
  const d = Math.floor(h / 24);
  return { text: h < 1 ? `${word} under 1 h` : h < 24 ? `${word} ${Math.floor(h)} h` : `${word} ${d} d`, late: d >= 2 };
}

type Ask = { title: string; body: string; confirm: string; run: () => void };

// Admin › Review one by one (board: AdminReview): five queues, a list on the left and the one item
// big on the right. On a phone the list fills the screen and an item opens full screen.
export function ReviewAdmin() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const qc = useQueryClient();
  const wide = useWide();
  const me = useMe().toLowerCase();
  const review = useAdminReview();
  const claims = useAdminClaims();
  const grievances = useAllGrievances();
  const reported = useReported();
  const feedback = useFeedback();
  const claimAct = useAdminClaimAction();
  const removePost = useRemovePost();
  const removeFb = useRemoveFeedback();

  const q = (QUEUES.find(([k]) => k === params.get("q"))?.[0] ?? "leave") as Q;
  const fromKey = FROM[params.get("from") ?? ""] ? params.get("from")! : "today";
  const [backLabel, backHref] = FROM[fromKey];
  const openId = params.get("id");
  const [mode, setMode] = useState<null | "reject" | "decline">(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [paidRef, setPaidRef] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask | null>(null);
  const [conflict, setConflict] = useState(false);
  const [snotes, setSnotes] = useState<Record<string, string>>({});
  const [fpick, setFpick] = useState<Record<string, FeedbackItem["status"]>>({});
  const [freply, setFreply] = useState<Record<string, string>>({});
  // "Waiting" times are read once per data load, not on every render.
  const now = useMemo(() => Date.now(), [review.dataUpdatedAt, claims.dataUpdatedAt]);

  const setParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v === null) next.delete(k); else next.set(k, v); }
    replace(`/admin/review?${next}`, { scroll: false });
  };

  // ---- the queues ----
  const allClaims = useMemo(() => claims.data ?? [], [claims.data]);
  const repeats = useMemo(() => possibleRepeats(allClaims), [allClaims]);
  const own = (c: AdminClaim) => c.email.toLowerCase() === me;
  const queues = useMemo(() => {
    const r: ReviewData = review.data ?? { leave: [], fixes: [], zohoPending: [] };
    const leave: Item[] = [
      ...r.leave.map((x) => ({ id: x.id, q: "leave" as const, kind: "leave" as const, r: x, since: x.createdAt })),
      ...r.zohoPending.map((x) => ({ id: x.id, q: "leave" as const, kind: "zoho" as const, r: x, since: `${x.from}T00:00:00+05:30` })),
    ];
    const fix: Item[] = r.fixes.map((x) => ({ id: x.id, q: "fix" as const, kind: "fix" as const, r: x, since: x.createdAt }));
    const cl: Item[] = allClaims.filter((c) => c.status === "submitted" || c.status === "approved")
      .sort((a, b) => (a.status === "approved" ? 1 : 0) - (b.status === "approved" ? 1 : 0) || a.createdAt.localeCompare(b.createdAt))
      .map((c) => ({ id: c.id, q: "claims" as const, kind: "claim" as const, c, since: c.status === "approved" ? c.decidedAt ?? c.createdAt : c.createdAt }));
    const open = (grievances.data ?? []).filter((g) => g.status !== "resolved").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const speak: Item[] = [
      ...open.filter((g) => g.urgent).map((g) => ({ id: g.id, q: "speak" as const, kind: "speak" as const, g, since: g.createdAt })),
      ...(reported.data ?? []).map((p) => ({ id: `post-${p.id}`, q: "speak" as const, kind: "post" as const, p, since: p.createdAt })),
      ...open.filter((g) => !g.urgent).map((g) => ({ id: g.id, q: "speak" as const, kind: "speak" as const, g, since: g.createdAt })),
    ];
    const fb: Item[] = (feedback.data?.items ?? []).filter((f) => f.status === "open" && !f.reply).sort((a, b) => a.at.localeCompare(b.at))
      .map((f) => ({ id: f.id, q: "fb" as const, kind: "fb" as const, f, since: f.at }));
    return { leave, fix, claims: cl, speak, fb } as Record<Q, Item[]>;
  }, [review.data, allClaims, grievances.data, reported.data, feedback.data]);
  const need: Record<Q, number> = {
    leave: queues.leave.filter((i) => i.kind === "leave").length, fix: queues.fix.length,
    claims: queues.claims.filter((i) => i.kind === "claim" && !own(i.c)).length, speak: queues.speak.length, fb: queues.fb.length,
  };
  const total = QUEUES.reduce((a, [k]) => a + need[k], 0);
  const list = queues[q];
  const cur = list.find((i) => i.id === openId) ?? (wide ? list[0] : undefined) ?? null;
  const ci = cur ? list.indexOf(cur) : -1;
  const loading = review.isPending || claims.isPending || grievances.isPending || reported.isPending || feedback.isPending;
  const failed = review.error ?? claims.error ?? grievances.error ?? reported.error ?? feedback.error;

  // A new item, a new queue: drafts and modes start over.
  const curId = cur?.id ?? null;
  useEffect(() => { setMode(null); setReason(""); setNote(""); setPaidRef(""); setConflict(false); }, [curId]);
  useEffect(() => { setSel(new Set()); }, [q]);
  const allClearSeen = !loading && !failed && total === 0;
  useEffect(() => { if (allClearSeen) celebrate(); }, [allClearSeen]);

  const go = (id: string | null) => setParams({ id });
  const pickQ = (k: Q) => setParams({ q: k, id: null });
  const step = (d: number) => { if (!list.length) return; const n = ci < 0 ? 0 : Math.max(0, Math.min(list.length - 1, ci + d)); go(list[n].id); };
  // After a decision the next item takes its place (or the one before, at the end).
  const advance = (id: string) => { const i = list.findIndex((x) => x.id === id); const nx = list[i + 1] ?? list[i - 1]; go(nx && nx.id !== id ? nx.id : null); };

  // ---- writes: held 5 s with Undo where the board says so; claims are decided once ----
  const reviewKey = ["admin", "review"];
  const dropFrom = (d: ReviewData | undefined, id: string) => d && { ...d, leave: d.leave.filter((x) => x.id !== id), fixes: d.fixes.filter((x) => x.id !== id) };
  const refresh = (...keys: (readonly unknown[])[]) => { for (const k of [...keys, ["admin", "overview"]]) void qc.invalidateQueries({ queryKey: k }); };
  const holdLeave = useHeldSend<{ r: ReviewLeave; status: "approved" | "rejected"; note?: string }, ReviewData>({
    feature: "admin_review", key: (v) => `leave:${v.r.id}`, queryKey: reviewKey,
    request: (v) => ({ url: "/api/away", method: "PATCH", json: { id: v.r.id, status: v.status, ...(v.note ? { note: v.note } : {}) } }),
    apply: (d, v) => dropFrom(d, v.r.id),
    message: (v) => `${v.status === "approved" ? "Approving" : "Rejecting"} ${first(v.r.name)}’s leave${v.note ? " with your reason" : ""}… ${first(v.r.name)} is told when this closes`,
    onSent: () => refresh(["admin"], ["leave"], ["away"]),
  });
  const holdFix = useHeldSend<{ r: ReviewFix; action: "approve" | "decline"; note?: string }, ReviewData>({
    feature: "admin_review", key: (v) => `fix:${v.r.id}`, queryKey: reviewKey,
    request: (v) => ({ url: "/api/admin/fixes", method: "POST", json: { id: v.r.id, action: v.action, ...(v.note ? { note: v.note } : {}) } }),
    apply: (d, v) => dropFrom(d, v.r.id),
    message: (v) => (v.action === "approve" ? `${dayLabel(v.r.date)} → ${modeWord(v.r.to)} for ${first(v.r.name)}…` : `Declining ${first(v.r.name)}’s fix with your note…`),
    onSent: () => refresh(["admin"], queryKeys.days()),
  });
  const patchG = (d: Grievance[] | undefined, id: string, change: Partial<Grievance>) => d?.map((g) => (g.id === id ? { ...g, ...change } : g));
  const holdStatus = useHeldSend<{ id: string; status: Grievance["status"]; label: string }, Grievance[]>({
    feature: "admin_review", silent: true, key: (v) => `g:${v.id}:status`, queryKey: ["admin", "grievances"],
    request: (v) => ({ url: "/api/grievances", method: "PATCH", json: { id: v.id, status: v.status } }),
    apply: (d, v) => patchG(d, v.id, { status: v.status }),
    message: (v) => `Status set to ${v.label}. The sender sees it when this closes.`,
    onSent: () => refresh(),
  });
  const holdNote = useHeldSend<{ id: string; reply: string | null }, Grievance[]>({
    feature: "admin_review", silent: true, key: (v) => `g:${v.id}:reply`, queryKey: ["admin", "grievances"],
    request: (v) => ({ url: "/api/grievances", method: "PATCH", json: { id: v.id, reply: v.reply } }),
    apply: (d, v) => patchG(d, v.id, { reply: v.reply }),
    message: (v) => (v.reply ? "Sending your note… the sender sees it when this closes" : "Removing the note… the sender sees it when this closes"),
  });
  const holdKeep = useHeldSend<ReportedPost, ReportedPost[]>({
    feature: "admin_review", key: (p) => `r:${p.id}:keep`, queryKey: ["admin", "reported"],
    request: (p) => ({ url: "/api/admin/reported", method: "DELETE", json: { id: p.id } }),
    apply: (d, p) => d?.filter((x) => x.id !== p.id),
    message: () => "Post kept · reports cleared",
    onSent: () => refresh(),
  });
  const holdFb = useHeldSend<{ f: FeedbackItem; status: FeedbackItem["status"]; reply: string | null }, FeedbackBoard>({
    feature: "admin_review", silent: true, key: (v) => `f:${v.f.id}:update`, queryKey: ["feedback"],
    request: (v) => ({ url: "/api/feedback", method: "PATCH", json: { id: v.f.id, ...(v.status !== v.f.status ? { status: v.status } : {}), ...(v.reply ? { reply: v.reply } : {}) } }),
    apply: (d, v) => d && { ...d, items: d.items.map((i) => (i.id === v.f.id ? { ...i, status: v.status, reply: v.reply ?? i.reply } : i)) },
    message: (v) => `Posting “${FB_STATUS.find(([k]) => k === v.status)?.[1]}”${v.reply ? " with your reply" : ""}… ${v.f.who ? `${first(v.f.who)}${v.f.votes ? ` and the ${v.f.votes} who said me too` : ""}` : "everyone"} see it`,
  });

  const claimDo = (input: Parameters<typeof claimAct.mutate>[0], done: string, ids: string[]) => {
    setAsk(null);
    claimAct.mutate(input, {
      onSuccess: (r) => {
        const skipped = r?.skipped ?? [];
        toast(skipped.length ? r?.message ?? done : done);
        setSel(new Set());
        if (cur && ids.includes(cur.id)) advance(cur.id);
      },
      onError: (e) => {
        if (/already|changed|decided/i.test(e.message)) { setConflict(true); toast.error("Someone already changed this claim. Refresh."); }
        else toast.error(e.message);
      },
    });
  };

  // ---- the one item: its actions ----
  type Act = { label: string; kind: "fill" | "out" | "danger" | "dangerFill" | "ghost"; run: () => void; k?: string; off?: boolean };
  let acts: Act[] = [];
  let actNote = "";
  let keyA: (() => void) | null = null;
  let keyR: (() => void) | null = null;
  const cancelMode = () => { setMode(null); setReason(""); setNote(""); };
  const leaveConfirm = (title: string, body: string, confirm: string, run: () => void) => setAsk({ title, body, confirm, run });
  let body: ReactNode = null;
  let head: { name: string; pic: ReactNode; meta: string; kind: string; tone: string } | null = null;

  if (cur) {
    if (cur.kind === "leave") {
      const r = cur.r, fn = first(r.name);
      head = { name: r.name, pic: <Avatar name={r.name} pic={r.pic} size={52} />, meta: "Applied in the app", kind: `Leave · ${leaveShort(r)}`, tone: "leave" };
      body = <LeaveBody r={r} rejecting={mode === "reject"} reason={reason} setReason={setReason} />;
      const approve = () => { advance(cur.id); holdLeave({ r, status: "approved" }); };
      const sendRej = () => { const why = reason.trim(); advance(cur.id); holdLeave({ r, status: "rejected", note: why || undefined }); };
      if (mode === "reject") {
        keyR = sendRej;
        acts = [{ label: "Reject and send", kind: "dangerFill", run: sendRej, k: "r" }, { label: "Cancel", kind: "ghost", run: cancelMode, k: "Esc" }];
        actNote = reason.trim() ? "Sent after 5 s · Undo until then" : `No reason is fine; ${fn} just sees Rejected`;
      } else {
        keyA = approve; keyR = () => setMode("reject");
        acts = [{ label: "Approve", kind: "fill", run: approve, k: "a" }, { label: "Reject…", kind: "danger", run: keyR, k: "r" }];
        actNote = "Sent after 5 s · Undo until then";
      }
    } else if (cur.kind === "zoho") {
      const r = cur.r;
      head = { name: r.name, pic: <Avatar name={r.name} pic={r.pic} size={52} />, meta: "Applied in Zoho People", kind: "Zoho pending", tone: "warn" };
      body = <ZohoBody r={r} />;
      acts = [{ label: "Skip", kind: "out", run: () => step(1), k: "j" }];
      actNote = "Decided in Zoho People, not here";
    } else if (cur.kind === "fix") {
      const r = cur.r;
      head = { name: r.name, pic: <Avatar name={r.name} pic={r.pic} size={52} />, meta: "Request a fix · from Days", kind: "Attendance fix", tone: "warn" };
      body = <FixBody r={r} declining={mode === "decline"} note={note} setNote={setNote} />;
      const approve = () => { advance(cur.id); holdFix({ r, action: "approve" }); };
      const sendDecline = () => { const n = note.trim(); if (!n) return; advance(cur.id); holdFix({ r, action: "decline", note: n }); };
      if (mode === "decline") {
        acts = [{ label: "Decline and send note", kind: "dangerFill", run: sendDecline, off: !note.trim() }, { label: "Cancel", kind: "ghost", run: cancelMode, k: "Esc" }];
        actNote = note.trim() ? "Sent after 5 s · Undo until then" : "A note is required to decline";
      } else {
        keyA = approve; keyR = () => setMode("decline");
        acts = [{ label: "Approve fix", kind: "fill", run: approve, k: "a" }, { label: "Decline…", kind: "danger", run: keyR, k: "r" }];
        actNote = "Sent after 5 s · Undo until then";
      }
    } else if (cur.kind === "claim") {
      const c = cur.c, fn = first(c.name), mine = own(c), amt = rupees(c.amountPaise);
      head = { name: mine ? `${c.name} (you)` : c.name, pic: <Avatar name={c.name} pic={c.pic} size={52} />, meta: mine ? "Your claim" : "Reimbursement", kind: `Claim · ${c.category}`, tone: "good" };
      body = <ClaimBody c={c} own={mine} repeat={repeats.get(c.id)} conflict={conflict} onRefresh={() => { setConflict(false); void claims.refetch(); }}
        rejecting={mode === "reject"} reason={reason} setReason={setReason} paidRef={paidRef} setPaidRef={setPaidRef} />;
      if (mine) { acts = [{ label: "Skip", kind: "out", run: () => step(1), k: "j" }]; actNote = "Another admin decides this"; }
      else if (c.status === "approved") {
        keyA = () => leaveConfirm(`Mark ${amt} paid to ${fn}?`, `${paidRef.trim() ? `Reference ${paidRef.trim()} is saved with it. ` : "No payment reference. "}A claim is marked paid once: this can’t be undone.`, "Mark paid",
          () => claimDo({ action: "paid", id: c.id, paidRef: paidRef.trim() }, `${amt} marked paid · ${fn} sees Paid`, [c.id]));
        acts = [{ label: "Mark paid…", kind: "fill", run: keyA, k: "a" }]; actNote = "Once the money has gone out";
      } else if (mode === "reject") {
        const ok = !!reason.trim();
        const rj = () => { if (!ok) return; leaveConfirm(`Reject ${amt} from ${fn}?`, `${fn} sees: “${reason.trim()}”. A claim is decided once: this can’t be undone.`, "Reject claim",
          () => claimDo({ action: "reject", id: c.id, reason: reason.trim() }, `Claim rejected · ${fn} sees your reason`, [c.id])); };
        keyR = rj;
        acts = [{ label: "Reject…", kind: "dangerFill", run: rj, off: !ok }, { label: "Cancel", kind: "ghost", run: cancelMode, k: "Esc" }];
        actNote = ok ? "" : "Say why it’s rejected";
      } else {
        keyA = () => leaveConfirm(`Approve ${amt} for ${fn}?`, `It moves to To pay and ${fn} sees Approved. A claim is decided once: this can’t be undone.${repeats.get(c.id) ? " It may duplicate another claim." : ""}`, "Approve",
          () => claimDo({ action: "approve", id: c.id }, `${amt} approved · added to To pay`, [c.id]));
        keyR = () => setMode("reject");
        acts = [{ label: "Approve…", kind: "fill", run: keyA, k: "a" }, { label: "Reject…", kind: "danger", run: keyR, k: "r" }];
        actNote = "Decided once · no undo";
      }
    } else if (cur.kind === "post") {
      const p = cur.p, fn = p.authorName ? first(p.authorName) : "this";
      head = { name: "Reported post", pic: <span className="rv-av" data-tone="bad"><Flag size={22} aria-hidden="true" /></span>, meta: "Reported Feed post", kind: "Reported", tone: "bad" };
      body = <PostBody p={p} />;
      keyA = () => { advance(cur.id); holdKeep(p); };
      keyR = () => leaveConfirm(`Remove ${fn === "this" ? "this" : `${fn}’s`} post from the Feed?`, `It disappears for everyone. The ${p.reports} who reported it aren’t told who decided. This can’t be undone.`, "Remove post",
        () => { setAsk(null); removePost.mutate({ id: p.id }, { onSuccess: () => { toast("Post removed from the Feed"); advance(cur.id); }, onError: (e) => toast.error(e.message) }); });
      acts = [{ label: "Keep", kind: "out", run: keyA, k: "a" }, { label: "Remove post…", kind: "danger", run: keyR, k: "r" }];
    } else if (cur.kind === "speak") {
      const g = cur.g;
      const setSt = (k: Grievance["status"]) => {
        if (k === g.status) return;
        if (k === "resolved") advance(cur.id);
        holdStatus({ id: g.id, status: k, label: SPEAK_STATUS.find(([s]) => s === k)![1] });
      };
      const draft = snotes[g.id] ?? g.reply ?? "";
      const dirty = draft.trim() !== (g.reply ?? "").trim();
      head = { name: `${g.urgent ? "Urgent · " : ""}${g.topic ?? "Message"}`, pic: <span className="rv-av" data-tone={g.urgent ? "bad" : "dark"}><MessageSquareWarning size={22} aria-hidden="true" /></span>,
        meta: `Anonymous · sent ${dayLabel(new Date(Date.parse(g.createdAt) + 5.5 * 3600_000).toISOString().slice(0, 10))} (day only, never a time)`, kind: SPEAK_STATUS.find(([s]) => s === g.status)![1], tone: g.status === "open" ? "info" : "warn" };
      body = <SpeakBody g={g} onStatus={setSt} note={draft} setNote={(v) => setSnotes((s) => ({ ...s, [g.id]: v }))}
        onSave={() => { if (!dirty) return; holdNote({ id: g.id, reply: draft.trim() || null }); setSnotes((s) => { const n = { ...s }; delete n[g.id]; return n; }); }} />;
      keyA = () => setSt(g.status === "open" ? "in_progress" : "resolved");
      acts = [{ label: g.status === "open" ? "Mark in progress" : "Mark resolved", kind: "fill", run: keyA, k: "a" }];
      actNote = dirty ? "Your note isn’t sent yet · Save it first" : g.status === "open" ? "Stays in the queue until Resolved · sent after 5 s" : "Resolved leaves the queue · sent after 5 s";
    } else if (cur.kind === "fb") {
      const f = cur.f;
      const pick = fpick[f.id] ?? f.status, rp = freply[f.id] ?? "";
      const ok = pick !== f.status || !!rp.trim();
      head = { name: f.who ? `${f.who}` : "Anonymous", pic: f.who ? <Avatar name={f.who} pic={f.pic} size={52} /> : <span className="rv-av">?</span>,
        meta: f.who ? "Feedback board · public" : "Anonymous · no author stored", kind: FB_STATUS.find(([k]) => k === f.status)![1], tone: "neutral" };
      body = <FeedbackBody f={f} pick={pick} setPick={(s) => setFpick((m) => ({ ...m, [f.id]: s }))} reply={rp} setReply={(v) => setFreply((m) => ({ ...m, [f.id]: v }))} />;
      const post = () => { if (!ok) return; advance(cur.id); holdFb({ f, status: pick, reply: rp.trim() || null }); };
      keyA = post;
      acts = [{ label: "Post update", kind: "fill", run: post, k: "a", off: !ok }];
      if (!f.who) {
        keyR = () => leaveConfirm("Remove this anonymous post?", "It disappears from the board for everyone. Nobody is told: anonymous posts store no author. This can’t be undone.", "Remove post",
          () => { setAsk(null); removeFb.mutate(f.id, { onSuccess: () => { toast("Post removed from the board"); advance(cur.id); }, onError: (e) => toast.error(e.message) }); });
        acts.push({ label: "Remove post…", kind: "danger", run: keyR, k: "r" });
      }
      actNote = ok ? "Sent after 5 s · Undo until then" : "Pick a status or write a reply";
    }
  }

  // ---- selection and bulk approve (in-app leave; claims to review that aren't yours) ----
  const canPick = (i: Item) => i.kind === "leave" || (i.kind === "claim" && !own(i.c) && i.c.status === "submitted");
  const selectable = list.filter(canPick);
  const picked = selectable.filter((i) => sel.has(i.id));
  const pickedAmt = picked.reduce((a, i) => a + (i.kind === "claim" ? i.c.amountPaise : 0), 0);
  const toggle = (i: Item) => { if (!canPick(i)) return; setSel((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; }); };
  const bulkApprove = () => {
    if (!picked.length) return;
    if (q === "claims") {
      const n = picked.length;
      setAsk({ title: `Approve ${n} claim${n === 1 ? "" : "s"} · ${rupees(pickedAmt)}?`, body: "They move to To pay and each person sees Approved. Claims are decided once: this can’t be undone.", confirm: `Approve ${n}`,
        run: () => claimDo({ action: "approve", ids: picked.map((i) => i.id) }, `${n} claims approved · ${rupees(pickedAmt)} added to To pay`, picked.map((i) => i.id)) });
      return;
    }
    for (const i of picked) if (i.kind === "leave") holdLeave({ r: i.r, status: "approved" });
    setSel(new Set());
    go(null);
  };

  // ---- keys: j/k move · a approve · r reject · x select · Esc back out ----
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
      if (ask || document.querySelector("dialog[open], .m3-sheet-wrap")) return;
      const typing = isTyping(e.target);
      if (typing && e.key !== "Escape") return;
      const k = e.key;
      if (k === "j") step(1);
      else if (k === "k") step(-1);
      else if (k === "a" && keyA) keyA();
      else if (k === "r" && keyR) keyR();
      else if (k === "x" && cur) toggle(cur);
      else if (k === "Escape") { if (mode) cancelMode(); else if (!wide && openId) go(null); else replace(backHref); }
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  });

  // ---- render ----
  const back = (
    <Link href={backHref} className="m3-btn m3-btn-outlined rv-back"><ArrowLeft size={16} aria-hidden="true" />Back to {backLabel}<kbd className="rv-wide-only">Esc</kbd></Link>
  );
  const bar = (
    <div className="rv-bar">
      {back}
      <h1>Review one by one</h1>
      <nav className="rv-qtabs" aria-label="Queues">
        {QUEUES.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={q === k} onClick={() => pickQ(k)}>{label}<span data-n={need[k] > 0 || undefined}>{need[k]}</span></button>
        ))}
      </nav>
      <span className="m3-small rv-keys rv-wide-only"><span><kbd>j</kbd> <kbd>k</kbd> next / prev</span><span><kbd>a</kbd> approve</span><span><kbd>r</kbd> reject</span><span><kbd>x</kbd> select</span></span>
    </div>
  );

  if (loading || failed) return <div className="m3 m3-page rv-page">{bar}<Loading what="the review queues" error={failed} onRetry={() => { void review.refetch(); void claims.refetch(); void grievances.refetch(); void reported.refetch(); void feedback.refetch(); }} /></div>;

  // Nothing left that you can decide (Zoho-pending leave and your own claims don't count).
  if (total === 0) {
    const yours = allClaims.filter((c) => c.status === "submitted" && own(c));
    return (
      <div className="m3 m3-page rv-page">
        {bar}
        <section className="rv-clear">
          <Lappy size={150} animated />
          <h2>All clear</h2>
          <span>{yours.length ? `Nothing left that you can decide. Your ${rupees(yours.reduce((a, c) => a + c.amountPaise, 0))} claim waits for another admin.` : "Nothing waits for you. New requests show up here and on Today."}</span>
          <Link href={backHref} className="m3-btn m3-btn-filled m3-btn-lg">← Back to {backLabel}</Link>
        </section>
      </div>
    );
  }

  const toPay = allClaims.filter((c) => c.status === "approved").reduce((a, c) => a + c.amountPaise, 0);
  const others = QUEUES.filter(([k]) => k !== q && need[k] > 0);
  const rowFor = (i: Item, idx: number) => {
    let title = "", sub = "", tag: [string, string] | null = null, av: ReactNode = null, label = "";
    let w = waiting(i.since, now);
    if (i.kind === "leave") { title = `${i.r.name} · ${leaveShort(i.r)}`; sub = `${span(i.r.startDate, i.r.endDate)} · ${leaveDays(i.r)}`; av = <Avatar name={i.r.name} pic={i.r.pic} size={36} />; label = i.r.name; }
    if (i.kind === "zoho") { title = `${i.r.name} · ${i.r.type}`; sub = `${span(i.r.from, i.r.to)} · ${i.r.days} day${i.r.days === 1 ? "" : "s"}`; tag = ["Zoho", "warn"]; av = <Avatar name={i.r.name} pic={i.r.pic} size={36} />; label = i.r.name; w = { text: "decided in Zoho", late: false }; }
    if (i.kind === "fix") { title = i.r.name; sub = `${dayLabel(i.r.date)} · ${modeWord(i.r.from)} → ${modeWord(i.r.to)} · ${FIX_REASON[i.r.reason] ?? ""}`; av = <Avatar name={i.r.name} pic={i.r.pic} size={36} />; label = i.r.name; }
    if (i.kind === "claim") {
      title = `${rupees(i.c.amountPaise)} · ${first(i.c.name)}`; sub = `${i.c.category} · ${i.c.purpose}`; av = <Avatar name={i.c.name} pic={i.c.pic} size={36} />; label = i.c.name;
      if (own(i.c)) tag = ["Yours", "neutral"];
      if (repeats.get(i.c.id)) tag = ["Duplicate?", "warn"];
      if (i.c.status === "approved") w = waiting(i.since, now, "approved");
    }
    if (i.kind === "post") { title = "Reported post"; sub = `${i.p.authorName ?? "Someone"} · ${i.p.body || i.p.title}`; tag = [`${i.p.reports} 🚩`, "bad"]; av = <span className="rv-av rv-av-sm" data-tone="bad"><Flag size={16} aria-hidden="true" /></span>; label = "Reported post"; w = waiting(i.since, now, "reported"); }
    if (i.kind === "speak") { title = i.g.topic ?? "Message"; sub = i.g.body; tag = i.g.urgent ? ["Urgent", "bad"] : i.g.status === "in_progress" ? ["In progress", "warn"] : null; av = <span className="rv-av rv-av-sm" data-tone={i.g.urgent ? "bad" : "dark"}>{i.g.urgent ? "!" : <MessageSquareWarning size={16} aria-hidden="true" />}</span>; label = title; }
    if (i.kind === "fb") { title = `${i.f.who ?? "Anonymous"} · ${i.f.category}`; sub = i.f.text; tag = i.f.who ? null : ["Anon", "dark"]; av = i.f.who ? <Avatar name={i.f.who} pic={i.f.pic} size={36} /> : <span className="rv-av rv-av-sm">?</span>; label = title; }
    const prev = list[idx - 1];
    const groupHead = i.kind === "claim" && (!prev || prev.kind !== "claim" || prev.c.status !== i.c.status) ? (i.c.status === "approved" ? "To pay" : "To review") : null;
    const on = cur?.id === i.id;
    return (
      <li key={i.id}>
        {groupHead && <div className="rv-group">{groupHead}</div>}
        <div className="rv-row" data-on={on || undefined}>
          {canPick(i) && <button type="button" className="rv-check" aria-pressed={sel.has(i.id)} aria-label={`${sel.has(i.id) ? "Unselect" : "Select"} ${label}`} onClick={() => toggle(i)}>{sel.has(i.id) ? "✓" : ""}</button>}
          <button type="button" className="rv-row-main" aria-current={on || undefined} onClick={() => go(i.id)}>
            {av}
            <span className="rv-row-text">
              <span className="rv-row-title"><b>{title}</b>{tag && <span className="rv-tag" data-tone={tag[1]}>{tag[0]}</span>}</span>
              <span className="m3-small rv-ellipsis">{sub}</span>
              <span className="m3-small rv-wait" data-late={w.late || undefined}>{w.text}</span>
            </span>
          </button>
        </div>
      </li>
    );
  };

  const listPane = (
    <aside className="rv-list m3-card" aria-label={Q_TITLE[q]}>
      <div className="rv-list-head">
        <span><b>{Q_TITLE[q]}</b><span className="m3-small">{Q_SUB[q]}</span></span>
        {q === "claims" && <span className="rv-topay"><span>To pay</span><b>{rupees(toPay)}</b></span>}
        {selectable.length > 1 && <button type="button" className="rv-link" onClick={() => setSel(picked.length === selectable.length ? new Set() : new Set(selectable.map((i) => i.id)))}>{picked.length === selectable.length ? "Select none" : "Select all"}</button>}
      </div>
      {picked.length > 0 && (
        <div className="rv-bulk"><b>{picked.length} selected{q === "claims" ? ` · ${rupees(pickedAmt)}` : ""}</b>
          <button type="button" className="m3-btn" onClick={() => setSel(new Set())}>Clear</button>
          <button type="button" className="m3-btn rv-bulk-go" onClick={bulkApprove}>{q === "claims" ? "Approve all…" : "Approve all"}</button>
        </div>
      )}
      {list.length === 0 ? <p className="m3-small rv-list-empty">Nothing here.</p> : <ul>{list.map(rowFor)}</ul>}
    </aside>
  );

  const KIND_CLASS: Record<Act["kind"], string> = { fill: "m3-btn-filled", out: "m3-btn-outlined", danger: "rv-btn-danger", dangerFill: "rv-btn-danger-fill", ghost: "m3-btn-text" };
  const itemPane = (
    <section className="rv-item m3-card" aria-label="Item">
      {!cur || !head ? (
        <div className="rv-qempty">
          <span aria-hidden="true">✓</span>
          <b>{Q_TITLE[q]}: all clear</b>
          {others.length > 0 && <><span className="m3-small">Next up</span><div>{others.map(([k, label]) => <button key={k} type="button" className="m3-btn m3-btn-tonal m3-btn-lg" onClick={() => pickQ(k)}>{label} · {need[k]} ›</button>)}</div></>}
        </div>
      ) : (
        <>
          <div className="rv-item-body" key={cur.id}>
            {!wide && <button type="button" className="m3-btn m3-btn-text rv-phone-back" onClick={() => go(null)}><ArrowLeft size={16} aria-hidden="true" />{Q_TITLE[q]}</button>}
            <div className="rv-item-head">
              {head.pic}
              <span className="rv-item-name"><b>{head.name}</b><span className="m3-small">{head.meta}</span></span>
              <span className="rv-tag rv-tag-lg" data-tone={head.tone}>{head.kind}</span>
              {cur.kind !== "zoho" && <span className="rv-wait rv-wait-lg" data-late={waiting(cur.since, now).late || undefined}>{waiting(cur.since, now, cur.kind === "claim" && cur.c.status === "approved" ? "approved" : "waiting").text}</span>}
            </div>
            {body}
          </div>
          <div className="rv-actions">
            {acts.map((a) => (
              <button key={a.label} type="button" className={`m3-btn m3-btn-lg ${KIND_CLASS[a.kind]}`} disabled={a.off || claimAct.isPending} onClick={a.run}>
                {a.label}{a.k && <kbd className="rv-wide-only">{a.k}</kbd>}
              </button>
            ))}
            {actNote && <span className="m3-small rv-act-note">{actNote}</span>}
            <span className="rv-spacer" />
            <span className="rv-pager">
              <button type="button" className="m3-btn m3-btn-outlined" disabled={ci <= 0} onClick={() => step(-1)}><kbd className="rv-wide-only">k</kbd> Prev</button>
              <span className="m3-small">{ci + 1} of {list.length}</span>
              <button type="button" className="m3-btn m3-btn-outlined" disabled={ci >= list.length - 1} onClick={() => step(1)}>Next <kbd className="rv-wide-only">j</kbd></button>
            </span>
          </div>
        </>
      )}
    </section>
  );

  return (
    <div className="m3 m3-page rv-page">
      {bar}
      <div className="rv-main" data-open={(!wide && !!cur) || undefined}>
        {(wide || !cur) && listPane}
        {(wide || cur) && itemPane}
      </div>
      {ask && <ConfirmDialog title={ask.title} body={ask.body} confirm={ask.confirm} onCancel={() => setAsk(null)} onConfirm={ask.run} />}
    </div>
  );
}
