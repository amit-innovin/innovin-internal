"use client";
// Admin › Speak up › Feedback board: the public suggestions board, to mark items Open, Planned or
// Done and reply. Admins see what members see: the name a person posted with, or "Anonymous" (an
// anonymous item stores no author, so there is nobody to show), and the Me too count, never who.
// Every item shows its day only, never a time: an hour could point back at an anonymous author.
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Lightbulb } from "lucide-react";
import { Avatar } from "@/components/m3";
import { useHeldSend } from "@/lib/actions";
import { FEEDBACK_STATUSES, REPLY_MAX, sortItems, statusCounts, type FeedbackItem } from "@/lib/feedback";
import { useFeedback, useRemoveFeedback, type FeedbackBoard } from "@/lib/queries";
import type { FeedbackStatus } from "@/lib/types";
import { ConfirmDialog, SearchBox, inboxHref, isTyping, useInboxKeys } from "./inbox";
import { Loading, dayLabel, istDay, todayIST, useSnack } from "./ui";

const STATUS: Record<FeedbackStatus, [string, string, string]> = { open: ["Open", "#EBEEF4", "#41474D"], planned: ["Planned", "#CAE6FF", "#001E30"], done: ["Done", "#CDEBD6", "#0B3D1F"] };
const day = (iso: string) => (istDay(iso) === todayIST() ? "Today" : dayLabel(istDay(iso)));
type Sort = "top" | "new";

export function FeedbackView({ wide, go }: { wide: boolean; go: (href: string, push?: boolean) => void }) {
  const board = useFeedback();
  const params = useSearchParams();
  const snack = useSnack();
  const remove = useRemoveFeedback();
  const [q, setQ] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<FeedbackItem | null>(null);

  const show = FEEDBACK_STATUSES.find((s) => s === params.get("show")) ?? "open";
  const sort: Sort = params.get("sort") === "new" ? "new" : "top";
  const idParam = params.get("id");
  const items = useMemo(() => board.data?.items ?? [], [board.data]);
  const counts = statusCounts(items);
  const needle = q.trim().toLowerCase();
  const shown = sortItems(items.filter((i) => i.status === show && (!needle || `${i.text} ${i.who ?? "Anonymous"} ${i.category}`.toLowerCase().includes(needle))), sort);
  const sel = items.find((i) => i.id === idParam) ?? (wide ? shown[0] : undefined) ?? null;
  const pos = sel ? shown.findIndex((i) => i.id === sel.id) : -1;
  const href = (id: string | null, o: { show?: FeedbackStatus; sort?: Sort } = {}) =>
    inboxHref({ view: "feedback", show: o.show ?? show, sort: (o.sort ?? sort) === "new" ? "new" : null, id });
  const saved = (i: FeedbackItem) => i.reply ?? "";
  const dirty = (i: FeedbackItem) => drafts[i.id] !== undefined && drafts[i.id].trim() !== saved(i);
  const dropDraft = (id: string) => setDrafts((d) => { const n = { ...d }; delete n[id]; return n; });
  const patch = (d: FeedbackBoard | undefined, id: string, change: Partial<FeedbackItem>) => d && { ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...change } : i)) };

  const holdStatus = useHeldSend<{ item: FeedbackItem; status: FeedbackStatus }, FeedbackBoard>({
    feature: "feedback", silent: true,
    key: (v) => `f:${v.item.id}:status`,
    request: (v) => ({ url: "/api/feedback", method: "PATCH", json: { id: v.item.id, status: v.status } }),
    message: ({ item, status }) => `Marked ${STATUS[status][0]}. ${item.who ? item.who.split(" ")[0] : "The poster"}${item.votes ? ` and the ${item.votes} who want it` : ""} see it in 5 s`,
    queryKey: ["feedback"],
    apply: (d, v) => patch(d, v.item.id, { status: v.status }),
  });
  const holdReply = useHeldSend<{ id: string; reply: string | null; draft: string }, FeedbackBoard>({
    feature: "feedback", silent: true,
    key: (v) => `f:${v.id}:reply`,
    request: (v) => ({ url: "/api/feedback", method: "PATCH", json: { id: v.id, reply: v.reply } }),
    message: (v) => (v.reply ? "Reply saved · everyone sees it in 5 s" : "Reply removed · in 5 s"),
    queryKey: ["feedback"],
    apply: (d, v) => patch(d, v.id, { reply: v.reply }),
    onUndo: (v) => { setFlash(null); setDrafts((d) => ({ ...d, [v.id]: v.draft })); },
    onFailed: (v) => { setFlash(null); setDrafts((d) => ({ ...d, [v.id]: v.draft })); },
  });

  const setStatus = (i: FeedbackItem, status: FeedbackStatus) => {
    if (i.status === status) return;
    if (idParam !== i.id) go(href(i.id));
    holdStatus({ item: i, status });
  };
  const saveReply = (i: FeedbackItem) => {
    if (!dirty(i)) return;
    const draft = drafts[i.id];
    const text = draft.trim();
    if (idParam !== i.id) go(href(i.id));
    dropDraft(i.id);
    setFlash({ id: i.id, text: text ? "Saved ✓ · everyone sees it" : "Reply removed ✓" });
    holdReply({ id: i.id, reply: text || null, draft });
  };
  const step = (d: number) => {
    if (!shown.length) return;
    const n = pos < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, pos + d));
    go(href(shown[n].id));
  };
  const back = () => go(href(null));

  useInboxKeys((e) => {
    if (isTyping(e.target)) { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "j") { e.preventDefault(); step(1); }
    else if (e.key === "k") { e.preventDefault(); step(-1); }
    else if (e.key === "Escape" && !wide && idParam) back();
  });

  if (!board.data) return <Loading what="Feedback" error={board.error} onRetry={() => board.refetch()} />;

  const dialog = confirm && (
    <ConfirmDialog title={confirm.who ? "Remove this post?" : "Remove this anonymous post?"} confirm="Remove post" onCancel={() => setConfirm(null)}
      body={confirm.who
        ? "It disappears from the Feedback board for everyone, with its Me too’s. This can’t be undone."
        : "It disappears from the Feedback board for everyone, with its Me too’s. Nobody is told, because no author is stored. This can’t be undone."}
      onConfirm={() => {
        const i = confirm;
        setConfirm(null);
        if (idParam === i.id) go(href(null));
        remove.mutate(i.id, { onSuccess: () => snack("Feedback removed"), onError: (err) => snack(err.message) });
      }} />
  );

  const detail = sel && (
    <FeedbackDetail key={sel.id} item={sel} pos={pos} total={shown.length} draft={drafts[sel.id] ?? saved(sel)} dirty={dirty(sel)}
      flash={flash?.id === sel.id ? flash.text : ""} removing={remove.isPending}
      onPrev={() => step(-1)} onNext={() => step(1)} onBack={wide ? undefined : back} onStatus={(s) => setStatus(sel, s)}
      onDraft={(v) => { setFlash(null); setDrafts((d) => ({ ...d, [sel.id]: v.slice(0, REPLY_MAX) })); }}
      onDiscard={() => dropDraft(sel.id)} onSave={() => saveReply(sel)} onRemove={() => setConfirm(sel)} />
  );
  if (!wide && sel) return <>{detail}{dialog}</>;

  return (
    <>
      <div className={`asu-board${wide ? " asu-wide" : ""}`}>
        <section aria-label="Feedback" className="asu-list">
          <div className="asu-list-top">
            <SearchBox label="Search feedback" value={q} onChange={setQ} />
            <div className="asu-chips">
              <div role="group" aria-label="Filter feedback" className="asu-chips">
                {FEEDBACK_STATUSES.map((s) => (
                  <button key={s} type="button" className="m3a-chip" aria-pressed={show === s} onClick={() => go(href(null, { show: s }))}>
                    {show === s && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}{STATUS[s][0]} {counts[s]}
                  </button>
                ))}
              </div>
              <span className="asu-grow" />
              <button type="button" className="m3-btn m3-btn-text asu-sort" aria-label={`Sort: ${sort === "top" ? "Most wanted" : "Newest"}`}
                onClick={() => go(href(idParam, { sort: sort === "top" ? "new" : "top" }))}>{sort === "top" ? "Most wanted ↓" : "Newest ↓"}</button>
            </div>
          </div>
          <ul className="asu-rows">
            {shown.map((i) => {
              const [label, bg, fg] = STATUS[i.status];
              return (
                <li key={i.id}>
                  <button type="button" className="asu-row asu-frow" aria-current={wide && sel?.id === i.id ? "true" : undefined} onClick={() => go(href(i.id), !wide)}>
                    {i.who ? <Avatar name={i.who} size={36} /> : <span className="asu-anon-av" aria-hidden="true">?</span>}
                    <span className="asu-frow-main">
                      <span className="m3-small"><b>{i.who ?? "Anonymous"}</b> · {i.category} · {day(i.at)}</span>
                      <span className="asu-snip">{i.text}</span>
                    </span>
                    <span className="asu-frow-end">
                      <span className="m3a-tag" style={{ background: bg, color: fg }}>{label}</span>
                      {dirty(i) && <span className="m3a-tag" style={{ background: "#FFDDB0", color: "#4A2800" }}>Unsaved</span>}
                      <span className="m3-small">👍 {i.votes}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown.length === 0 && (
            <div className="asu-empty">
              <span aria-hidden="true" className="m3-icon m3-tone-secondary"><Lightbulb size={20} strokeWidth={1.9} /></span>
              <b>{needle ? `No feedback matches “${q.trim()}”` : "Nothing here."}</b>
            </div>
          )}
          {wide && <p className="asu-keys" aria-hidden="true">Public board · everyone sees status and reply · j / k next</p>}
        </section>
        {wide && <section aria-label="Feedback item" className="asu-detail">{detail || <p className="asu-pick">Pick a post on the left.</p>}</section>}
      </div>
      {dialog}
    </>
  );
}

function FeedbackDetail(p: {
  item: FeedbackItem; pos: number; total: number; draft: string; dirty: boolean; flash: string; removing: boolean;
  onPrev: () => void; onNext: () => void; onBack?: () => void; onStatus: (s: FeedbackStatus) => void;
  onDraft: (v: string) => void; onDiscard: () => void; onSave: () => void; onRemove: () => void;
}) {
  const { item } = p;
  const [label, bg, fg] = STATUS[item.status];
  const noteLine = p.dirty ? "● Unsaved · not public until you Save" : p.flash;
  return (
    <article className="asu-card" aria-label={`${item.category} feedback from ${day(item.at)}`}>
      {p.onBack && (
        <div className="asu-back">
          <button type="button" className="m3-icon-btn" aria-label="Back to feedback" onClick={p.onBack}><ChevronLeft size={24} strokeWidth={2} aria-hidden="true" /></button>
          <span className="m3-title">Feedback board</span>
        </div>
      )}
      <div className="asu-head">
        {item.who ? <Avatar name={item.who} size={40} /> : <span className="asu-anon-av asu-anon-lg" aria-hidden="true">?</span>}
        <span className="asu-who">
          <b>{item.who ?? "Anonymous"}</b>
          <span className="m3-small">{item.category} · {day(item.at)}{item.who ? "" : " · no author stored"}</span>
        </span>
        <span className="asu-grow" />
        <span className="m3a-tag" style={{ background: bg, color: fg }}>{label}</span>
        <span className="asu-pager">
          <button type="button" className="m3-icon-btn" aria-label="Previous post" disabled={p.pos <= 0} onClick={p.onPrev}><ChevronLeft size={20} strokeWidth={2} aria-hidden="true" /></button>
          <span className="m3-small">{p.pos >= 0 ? `${p.pos + 1} of ${p.total}` : `– of ${p.total}`}</span>
          <button type="button" className="m3-icon-btn" aria-label="Next post" disabled={p.pos < 0 ? p.total === 0 : p.pos >= p.total - 1} onClick={p.onNext}><ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></button>
        </span>
      </div>
      <p className="asu-text asu-body">{item.text}</p>
      <span className="m3-small">👍 {item.votes} {item.votes === 1 ? "person wants" : "people want"} this</span>

      <div className="asu-field">
        <span id={`fs-${item.id}`} className="m3a-lbl">Status everyone sees</span>
        <div role="radiogroup" aria-labelledby={`fs-${item.id}`} className="m3a-seg asu-seg">
          {FEEDBACK_STATUSES.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={item.status === k} onClick={() => p.onStatus(k)}>
              {item.status === k && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}{STATUS[k][0]}
            </button>
          ))}
        </div>
      </div>

      <div className="asu-field">
        <div className="asu-note-head">
          <label htmlFor={`fr-${item.id}`} className="m3a-lbl">Reply everyone sees</label>
          <span className="asu-grow" />
          {noteLine && <span className={`m3-small ${p.dirty ? "asu-unsaved" : "asu-saved"}`}>{noteLine}</span>}
        </div>
        <textarea id={`fr-${item.id}`} rows={3} className="m3a-field asu-note" maxLength={REPLY_MAX} value={p.draft}
          placeholder="For example: Planned for next month's office refresh" onChange={(e) => p.onDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); p.onSave(); } }} />
        <div className="asu-note-foot">
          <span className="m3-small">Shows under the post with “Admin reply”. Everyone sees it once you Save.</span>
          <span className="asu-grow" />
          <span className="m3-small">{p.draft.length} / {REPLY_MAX}</span>
          {p.dirty && <button type="button" className="m3-btn m3-btn-text" onClick={p.onDiscard}>Discard</button>}
          <button type="button" className="m3-btn m3-btn-filled" disabled={!p.dirty} onClick={p.onSave}>Save</button>
        </div>
      </div>

      <div className="asu-remove">
        {!item.who && <span className="m3-small">Anonymous post · no author is stored, so nobody can be asked to edit it. Remove it if it’s abusive.</span>}
        <span className="asu-grow" />
        <button type="button" className="m3-btn m3a-btn-danger" disabled={p.removing} aria-label={`Remove this ${item.category} feedback`} onClick={p.onRemove}>Remove post…</button>
      </div>
    </article>
  );
}
