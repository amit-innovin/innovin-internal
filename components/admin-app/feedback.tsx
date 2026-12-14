"use client";
// Admin › Feedback: the public Feedback board, to mark items Open, Planned or Done and reply.
// Admins see what members see: the name a person posted with, or "Anonymous" (an anonymous
// item stores no author, so there is nobody to show), plus the Me too count, never who.
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Lightbulb } from "lucide-react";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { FEEDBACK_STATUSES, sortItems, statusCounts, type FeedbackItem } from "@/lib/feedback";
import { useDecideFeedback, useFeedback, useRemoveFeedback } from "@/lib/queries";
import type { FeedbackStatus } from "@/lib/types";
import { Chips, Loading, PageHead, dayLabel, istDay, todayIST, useSnack } from "./ui";

const STATUS: Record<FeedbackStatus, [string, string, string]> = { open: ["Open", "#EBEEF4", "#41474D"], planned: ["Planned", "#CAE6FF", "#001E30"], done: ["Done", "#CDEBD6", "#0B3D1F"] };
const day = (iso: string) => (istDay(iso) === todayIST() ? "Today" : dayLabel(istDay(iso)));

export function AdminFeedbackPage() {
  const board = useFeedback();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const show = FEEDBACK_STATUSES.find((s) => s === params.get("show")) ?? "open";
  const head = <PageHead title="Feedback" eyebrow="Admin · Public board" sub="Everyone sees these. Mark what you'll do, and reply; the author is told." />;
  if (!board.data) return <>{head}<Loading what="Feedback" error={board.error} onRetry={() => board.refetch()} /></>;
  const counts = statusCounts(board.data.items);
  const shown = sortItems(board.data.items.filter((i) => i.status === show), "top");
  return (
    <>
      {head}
      <div className="m3a-cols">
        <div className="m3a-main" style={{ maxWidth: 820 }}>
          <Chips label="Filter feedback" value={show} onPick={(s: FeedbackStatus) => replace(s === "open" ? "/admin/feedback" : `/admin/feedback?show=${s}`, { scroll: false })}
            options={FEEDBACK_STATUSES.map((s) => [s, `${STATUS[s][0]} ${counts[s]}`] as [FeedbackStatus, string])} />
          {shown.map((i) => <Item key={i.id} item={i} />)}
          {shown.length === 0 && (
            <div className="m3a-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span aria-hidden="true" className="m3-icon m3-tone-secondary"><Lightbulb size={20} strokeWidth={1.9} /></span>
              <p className="m3-body" style={{ margin: 0, color: "var(--m3-on-surface-variant)" }}>Nothing here.</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Item({ item }: { item: FeedbackItem }) {
  const decide = useDecideFeedback();
  const remove = useRemoveFeedback();
  const snack = useSnack();
  const saved = item.reply ?? "";
  const [draft, setDraft] = useState(saved);
  useEffect(() => { setDraft(saved); }, [item.id, saved]);
  const busy = decide.isPending || remove.isPending;
  const [, bg, fg] = STATUS[item.status];
  return (
    <article className="m3a-card" aria-label={`${item.category} feedback from ${day(item.at)}`} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="m3a-tag" style={{ border: "1px solid #71787E", color: "#181C20" }}>{item.category}</span>
        <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>{item.who ?? "Anonymous"}</span>
        <span className="m3-small">{day(item.at)} · {item.votes} Me too</span>
        <span style={{ flex: 1 }} />
        <span className="m3a-tag" style={{ background: bg, color: fg }}>{STATUS[item.status][0]}</span>
      </div>
      <p style={{ margin: 0, fontSize: 16, lineHeight: "24px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.text}</p>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span id={`fs-${item.id}`} className="m3a-lbl">Status</span>
        <div role="radiogroup" aria-labelledby={`fs-${item.id}`} className="m3a-seg">
          {FEEDBACK_STATUSES.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={item.status === k} disabled={busy}
              onClick={() => item.status !== k && decide.mutate({ id: item.id, status: k }, { onSuccess: () => snack(`Marked ${STATUS[k][0]}`), onError: (e) => snack(e.message) })}>
              {item.status === k && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}{STATUS[k][0]}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <div className="m3a-fcol" style={{ flex: "1 1 260px" }}>
          <label htmlFor={`fr-${item.id}`} className="m3a-lbl">Reply everyone sees</label>
          <textarea id={`fr-${item.id}`} rows={2} className="m3a-field" maxLength={1000} style={{ height: "auto", minHeight: 72, padding: "10px 14px", lineHeight: "20px", resize: "vertical" }} value={draft}
            placeholder="For example: Planned for next month's office refresh" onChange={(e) => setDraft(e.target.value)} />
        </div>
        <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 44, flex: "none" }} disabled={draft.trim() === saved || busy}
          onClick={() => decide.mutate({ id: item.id, reply: draft.trim() || null }, { onSuccess: () => snack(draft.trim() ? "Reply saved" : "Reply removed"), onError: (e) => snack(e.message) })}>Save reply</button>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" className="m3-btn m3a-btn-danger" disabled={busy} aria-label={`Remove this ${item.category} feedback`}
          onClick={() => window.confirm("Remove this feedback for everyone?") && remove.mutate(item.id, { onSuccess: () => snack("Feedback removed"), onError: (e) => snack(e.message) })}>Remove</button>
      </div>
    </article>
  );
}
