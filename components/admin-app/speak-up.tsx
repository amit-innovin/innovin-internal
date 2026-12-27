"use client";
// Admin › Speak up: one inbox with two views. Messages are the anonymous grievances (urgent first)
// with the reported Feed posts beside them; the Feedback board is the public suggestions board.
// From 1100 px it is the board's list + detail; on phones the list opens one item at a time.
// Status, notes and Keep are held sends (5 s Undo, nothing reaches anyone until it runs out), and
// none of them record usage: the timing of an answer could point back at the sender.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Flag, Lock, ShieldCheck } from "lucide-react";
import { useHeldSend } from "@/lib/actions";
import { useAllGrievances, useFeedback, useRemovePost, useReported, type Grievance, type ReportedPost } from "@/lib/queries";
import { FeedbackView } from "./feedback";
import { ConfirmDialog, SearchBox, inboxHref, isTyping, useInboxKeys, useRefreshOverview, useWide, ViewSwitch, type InboxView } from "./inbox";
import { Loading, PageHead, dayLabel, istDay, todayIST, useSnack } from "./ui";

type Status = Grievance["status"];
const STATUS: [Status, string, string, string][] = [["open", "New", "#D3E5F5", "#0C1D29"], ["in_progress", "In progress", "#FFDDB0", "#4A2800"], ["resolved", "Resolved", "#CDEBD6", "#0B3D1F"]];
const statusOf = (k: Status) => STATUS.find(([s]) => s === k)!;
// What the sender's own page calls each status.
const THEIR_PILL: Record<Status, string> = { open: "Sent", in_progress: "In progress", resolved: "Resolved" };
const SUGGESTED = ["We’re looking into it this week.", "Fixed. Thank you for telling us.", "We need a bit more detail. Send another message with what you can share."];
const NOTE_MAX = 1000;
type Filter = "open" | "resolved" | "all";

export const day = (iso: string) => (istDay(iso) === todayIST() ? "Today" : dayLabel(istDay(iso)));
// Messages carry the day only, so waiting is counted in whole days.
const ageDays = (iso: string) => Math.max(0, Math.round((Date.parse(todayIST()) - Date.parse(istDay(iso))) / 86_400_000));
const waiting = (g: Grievance) => (g.status === "resolved" ? "" : ageDays(g.createdAt) === 0 ? "new today" : `waiting ${ageDays(g.createdAt)} d`);
const late = (g: Grievance) => g.status !== "resolved" && (g.urgent || ageDays(g.createdAt) >= 7);

export function SpeakUpPage() {
  const params = useSearchParams();
  const router = useRouter();
  const wide = useWide();
  const view: InboxView = params.get("view") === "feedback" ? "feedback" : "messages";
  const go = (href: string, push = false) => (push ? router.push(href, { scroll: false }) : router.replace(href, { scroll: false }));
  const list = useAllGrievances();
  const board = useFeedback();
  const msgOpen = list.data?.filter((g) => g.status !== "resolved").length;
  const fbOpen = board.data?.items.filter((i) => i.status === "open").length;
  // On a phone an open item fills the screen, with its own back arrow.
  const focused = !wide && !!params.get("id");
  const views = (
    <ViewSwitch value={view} onPick={(v) => go(inboxHref({ view: v }))}
      options={[["messages", `Messages${msgOpen === undefined ? "" : ` · ${msgOpen} open`}`], ["feedback", `Feedback board${fbOpen === undefined ? "" : ` · ${fbOpen} open`}`]]} />
  );
  return (
    <div className="asu">
      {!focused && (
        <>
          <PageHead title="Speak up" eyebrow="Admin · Anonymous Inbox" sub="Urgent messages and reported Feed posts come first."
            action={<span style={{ display: "inline-flex", gap: 10, alignItems: "center" }}>{views}<Link href="/admin/review?q=speak&from=speak" className="m3-btn m3-btn-tonal" style={{ height: 40 }}>Review one by one ›</Link></span>} />
          <div className="asu-views-phone">{views}</div>
        </>
      )}
      {view === "feedback" ? <FeedbackView wide={wide} go={go} /> : <MessagesView wide={wide} go={go} />}
    </div>
  );
}

function MessagesView({ wide, go }: { wide: boolean; go: (href: string, push?: boolean) => void }) {
  const list = useAllGrievances();
  const reported = useReported();
  const params = useSearchParams();
  const snack = useSnack();
  const refresh = useRefreshOverview();
  const removePost = useRemovePost();
  const [q, setQ] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<{ id: string; from: Status } | null>(null);
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<ReportedPost | null>(null);
  const [railOpen, setRailOpen] = useState(true);
  // Esc closes the open message on wide screens ("Pick a message on the left").
  const [closed, setClosed] = useState(false);
  // Once reports were shown, an emptied queue says so instead of vanishing.
  const [hadReports, setHadReports] = useState(false);

  const filter: Filter = (["open", "resolved", "all"] as const).find((f) => f === params.get("show")) ?? "open";
  const idParam = params.get("id");
  const all = useMemo(() => [...(list.data ?? [])].sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.createdAt.localeCompare(a.createdAt)), [list.data]);
  const needle = q.trim().toLowerCase();
  const shown = all.filter((g) => (filter === "all" || (filter === "open" ? g.status !== "resolved" : g.status === "resolved"))
    && (!needle || `${g.body} ${g.topic ?? ""} ${g.displayName ?? ""}`.toLowerCase().includes(needle)));
  const open = all.filter((g) => g.status !== "resolved").length;
  // Wide screens always show one message; on a phone nothing is open until it's tapped.
  const sel = closed ? null : all.find((g) => g.id === idParam) ?? (wide ? shown[0] : undefined) ?? null;
  const pos = sel ? shown.findIndex((g) => g.id === sel.id) : -1;
  const posts = reported.data ?? [];
  if (posts.length > 0 && !hadReports) setHadReports(true);
  const href = (id: string | null, show: Filter = filter) => inboxHref({ view: "messages", show, id });
  const openMsg = (id: string, push = false) => { setClosed(false); go(href(id), push); };
  const saved = (g: Grievance) => g.reply ?? "";
  const draftOf = (g: Grievance) => drafts[g.id] ?? saved(g);
  const dirty = (g: Grievance) => drafts[g.id] !== undefined && drafts[g.id].trim() !== saved(g);
  const dropDraft = (id: string) => setDrafts((d) => { const n = { ...d }; delete n[id]; return n; });

  const holdStatus = useHeldSend<{ id: string; status: Status }, Grievance[]>({
    feature: "admin_review", silent: true,
    key: (v) => `g:${v.id}:status`,
    request: (v) => ({ url: "/api/grievances", method: "PATCH", json: { id: v.id, status: v.status } }),
    message: (v) => `Status set to ${statusOf(v.status)[1]} · the sender sees it in 5 s`,
    queryKey: ["admin", "grievances"],
    apply: (d, v) => d?.map((g) => (g.id === v.id ? { ...g, status: v.status } : g)),
    onSent: () => { setPending(null); refresh(); },
    onUndo: () => setPending(null),
    onFailed: () => setPending(null),
  });
  const holdNote = useHeldSend<{ id: string; reply: string | null; draft: string }, Grievance[]>({
    feature: "admin_review", silent: true,
    key: (v) => `g:${v.id}:reply`,
    request: (v) => ({ url: "/api/grievances", method: "PATCH", json: { id: v.id, reply: v.reply } }),
    message: (v) => (v.reply ? "Note saved · the sender sees it in 5 s" : "Note removed · the sender sees the status only, in 5 s"),
    queryKey: ["admin", "grievances"],
    apply: (d, v) => d?.map((g) => (g.id === v.id ? { ...g, reply: v.reply } : g)),
    onSent: refresh,
    // Undo or a failed send puts the text back in the box, unsaved.
    onUndo: (v) => { setFlash(null); setDrafts((d) => ({ ...d, [v.id]: v.draft })); },
    onFailed: (v) => { setFlash(null); setDrafts((d) => ({ ...d, [v.id]: v.draft })); },
  });
  const holdKeep = useHeldSend<ReportedPost, ReportedPost[]>({
    feature: "admin_review", silent: true,
    key: (p) => `r:${p.id}:keep`,
    request: (p) => ({ url: "/api/admin/reported", method: "DELETE", json: { id: p.id } }),
    message: () => "Post kept · its reports are cleared",
    queryKey: ["admin", "reported"],
    apply: (d, p) => d?.filter((x) => x.id !== p.id),
    onSent: refresh,
  });

  const setStatus = (g: Grievance, status: Status) => {
    if (g.status === status) return;
    if (idParam !== g.id) go(href(g.id));
    setPending({ id: g.id, from: pending?.id === g.id ? pending.from : g.status });
    holdStatus({ id: g.id, status });
  };
  const saveNote = (g: Grievance) => {
    if (!dirty(g)) return;
    const draft = drafts[g.id];
    const text = draft.trim();
    if (idParam !== g.id) go(href(g.id));
    dropDraft(g.id);
    setFlash({ id: g.id, text: text ? "Saved ✓" : "Note removed ✓" });
    holdNote({ id: g.id, reply: text || null, draft });
  };
  const step = (d: number) => {
    if (!shown.length) return;
    const n = pos < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, pos + d));
    openMsg(shown[n].id);
  };
  const back = () => go(href(null));

  useInboxKeys((e) => {
    if (isTyping(e.target)) { if (e.key === "Escape") (e.target as HTMLElement).blur(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === "j") { e.preventDefault(); step(1); }
    else if (e.key === "k") { e.preventDefault(); step(-1); }
    else if (sel && (e.key === "1" || e.key === "2" || e.key === "3")) { e.preventDefault(); setStatus(sel, STATUS[Number(e.key) - 1][0]); }
    else if (e.key === "Escape" && sel) { if (wide) { setClosed(true); go(href(null)); } else back(); }
  });

  if (!list.data) return <Loading what="Speak up" error={list.error} onRetry={() => list.refetch()} />;

  const dialog = confirm && (
    <ConfirmDialog title="Remove this post from the Feed?" confirm="Remove post" onCancel={() => setConfirm(null)}
      body={`${confirm.authorName ? `${confirm.authorName.split(" ")[0]}’s post` : "The anonymous post"} disappears for everyone. The ${confirm.reports === 1 ? "person who reported it isn’t" : `${confirm.reports} people who reported it aren’t`} told who decided. This can’t be undone.`}
      onConfirm={() => {
        const p = confirm;
        setConfirm(null);
        removePost.mutate({ id: p.id }, { onSuccess: () => snack("Post removed from the Feed"), onError: (err) => snack(err.message) });
      }} />
  );

  const detail = sel && (
    <MessageDetail key={sel.id} g={sel} wide={wide} pos={pos} total={shown.length} draft={draftOf(sel)} dirty={dirty(sel)}
      flash={flash?.id === sel.id ? flash.text : ""} pending={pending?.id === sel.id ? statusOf(pending.from)[1] : ""}
      onPrev={() => step(-1)} onNext={() => step(1)} onBack={wide ? undefined : back}
      onStatus={(k) => setStatus(sel, k)} onDraft={(v) => { setFlash(null); setDrafts((d) => ({ ...d, [sel.id]: v.slice(0, NOTE_MAX) })); }}
      onDiscard={() => dropDraft(sel.id)} onSave={() => saveNote(sel)} />
  );
  if (!wide && sel) return <>{detail}{dialog}</>;

  const rail = (posts.length > 0 || hadReports || reported.isError) && (
    <section aria-label="Reported posts" className="asu-rail">
      <h2 className="asu-rail-head">
        <button type="button" aria-expanded={wide || railOpen} disabled={wide} onClick={() => setRailOpen((o) => !o)}>
          <span aria-hidden="true" className="asu-flag"><Flag size={16} strokeWidth={2} /></span>
          <span>Reported posts · {reported.isError ? "–" : posts.length}</span>
          {!wide && <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="asu-chev" />}
        </button>
      </h2>
      {(wide || railOpen) && (
        <>
          {reported.isError && (
            <div role="alert" className="asu-rail-err">
              <span>Couldn&apos;t load reported posts: {reported.error.message}</span>
              <button type="button" className="m3-btn m3-btn-outlined" onClick={() => reported.refetch()}>Try again</button>
            </div>
          )}
          {posts.length === 0 && !reported.isError && (
            <div className="asu-rail-done">
              <span aria-hidden="true">✨</span>
              <b>No reports left</b>
              <span className="m3-small">This panel hides once the queue is empty.</span>
            </div>
          )}
          <ul className="m3a-list">
            {posts.map((p) => {
              const whose = p.authorName ? `${p.authorName}'s post` : "the anonymous post";
              return (
                <li key={p.id} className="asu-post">
                  <span className="m3-small">{p.authorName ?? "Anonymous"} · {day(p.createdAt)} · {p.reports} {p.reports === 1 ? "report" : "reports"}</span>
                  <p className="asu-text">{p.title ? `${p.title}: ` : ""}{p.body}</p>
                  {p.image && <img src={p.image} alt="Reported post attachment" className="asu-img" />}
                  <div className="asu-actions">
                    <button type="button" className="m3-btn m3-btn-text" aria-label={`Keep ${whose}`} onClick={() => holdKeep(p)}>Keep</button>
                    <button type="button" className="m3-btn m3a-btn-danger" aria-label={`Remove ${whose}`} disabled={removePost.isPending} onClick={() => setConfirm(p)}>Remove post</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );

  return (
    <>
      <div className={`asu-board${wide ? " asu-wide" : ""}${wide && rail ? " asu-has-rail" : ""}`}>
        {!wide && rail}
        <section aria-label="Messages" className="asu-list">
          <div className="asu-list-top">
            <SearchBox label="Search messages" value={q} onChange={setQ} />
            <div role="group" aria-label="Filter messages" className="asu-chips">
              {([["open", `Open ${open}`], ["resolved", `Resolved ${all.length - open}`], ["all", `All ${all.length}`]] as [Filter, string][]).map(([f, text]) => (
                <button key={f} type="button" className="m3a-chip" aria-pressed={filter === f} onClick={() => go(href(null, f))}>
                  {filter === f && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}{text}
                </button>
              ))}
            </div>
          </div>
          <ul className="asu-rows">
            {shown.map((g) => {
              const [, label, bg, fg] = statusOf(g.status);
              return (
                <li key={g.id}>
                  <button type="button" className={`asu-row${g.urgent ? " asu-urgent" : ""}`} aria-current={wide && sel?.id === g.id ? "true" : undefined}
                    onClick={() => openMsg(g.id, !wide)}>
                    <span className="asu-row-top">
                      {g.urgent && <span className="m3a-tag" style={{ background: "#FFDAD6", color: "#410002" }}>Urgent</span>}
                      <b className="asu-topic">{g.topic ?? "No topic"}</b>
                      {dirty(g) && <span className="m3a-tag" style={{ background: "#FFDDB0", color: "#4A2800" }}>Unsaved note</span>}
                      <span className="asu-grow" />
                      <span className="m3a-tag" style={{ background: bg, color: fg }}>{label}</span>
                    </span>
                    <span className="asu-snip">{g.body}</span>
                    <span className="asu-row-meta">
                      <span>{g.displayName ? `From ${g.displayName} · ` : ""}{day(g.createdAt)}</span>
                      <span className="asu-grow" />
                      <span style={{ color: late(g) ? "var(--m3-error)" : undefined }}>{waiting(g)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown.length === 0 && (
            <div className="asu-empty">
              <span aria-hidden="true" className="m3-icon m3-tone-secondary"><ShieldCheck size={20} strokeWidth={1.9} /></span>
              <span className="asu-empty-text">
                <b>{needle ? `No messages match “${q.trim()}”` : "Nothing here."}</b>
                <span className="m3-small">{needle ? "Search looks at the message, topic and signed name." : filter === "open" ? "Every message has been answered. 🎉" : "Messages show here once they’re resolved."}</span>
              </span>
            </div>
          )}
          {wide && <p className="asu-keys" aria-hidden="true">j / k next · 1 2 3 set status · Esc closes</p>}
        </section>
        {wide && <section aria-label="Message" className="asu-detail">{detail || <p className="asu-pick">Pick a message on the left.</p>}</section>}
        {wide && rail}
      </div>
      {dialog}
    </>
  );
}

function MessageDetail(p: {
  g: Grievance; wide: boolean; pos: number; total: number; draft: string; dirty: boolean; flash: string; pending: string;
  onPrev: () => void; onNext: () => void; onBack?: () => void; onStatus: (k: Status) => void;
  onDraft: (v: string) => void; onDiscard: () => void; onSave: () => void;
}) {
  const { g } = p;
  const [, label, bg, fg] = statusOf(g.status);
  const saved = g.reply ?? "";
  const noteLine = p.dirty ? "● Unsaved changes · not sent until you Save" : p.flash;
  // On a phone the arrows sit in the top bar beside Back, so they never wrap under the tags.
  const pager = (
    <span className="asu-pager">
      <button type="button" className="m3-icon-btn" aria-label="Previous message" disabled={p.pos <= 0} onClick={p.onPrev}><ChevronLeft size={20} strokeWidth={2} aria-hidden="true" /></button>
      <span className="m3-small">{p.pos >= 0 ? `${p.pos + 1} of ${p.total}` : `– of ${p.total}`}</span>
      <button type="button" className="m3-icon-btn" aria-label="Next message" disabled={p.pos < 0 ? p.total === 0 : p.pos >= p.total - 1} onClick={p.onNext}><ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></button>
    </span>
  );
  return (
    <article className={`asu-card${g.urgent ? " asu-urgent" : ""}`} aria-label={`${g.topic ?? "Message"} from ${day(g.createdAt)}`}>
      {p.onBack && (
        <div className="asu-back">
          <button type="button" className="m3-icon-btn" aria-label="Back to messages" onClick={p.onBack}><ChevronLeft size={24} strokeWidth={2} aria-hidden="true" /></button>
          <span className="m3-title">Speak up</span>
          <span className="asu-grow" />
          {pager}
        </div>
      )}
      <div className="asu-head">
        {g.urgent && <span className="m3a-tag" style={{ background: "#FFDAD6", color: "#410002" }}>Urgent</span>}
        {g.topic && <span className="m3a-tag" style={{ border: "1px solid #71787E", color: "#181C20" }}>{g.topic}</span>}
        <span className="m3-small">{day(g.createdAt)}{waiting(g) && <span style={{ color: late(g) ? "var(--m3-error)" : undefined }}> · {waiting(g)}</span>}</span>
        <span className="asu-grow" />
        <span className="m3a-tag" style={{ background: bg, color: fg }}>{label}</span>
        {!p.onBack && pager}
      </div>
      <div className="asu-msg">
        {g.displayName && <span className="m3-small asu-from">From {g.displayName}</span>}
        <p className="asu-text asu-body">{g.body}</p>
      </div>
      {g.image && <img src={g.image} alt="Grievance attachment" className="asu-img" />}
      <span className="m3-small asu-lock"><Lock size={14} strokeWidth={2} aria-hidden="true" />Stored with the day only. No name, email, device or time, unless they chose to sign it.</span>

      <div className="asu-field">
        <span id={`sq-${g.id}`} className="m3a-lbl">Status they see</span>
        <div role="radiogroup" aria-labelledby={`sq-${g.id}`} className="m3a-seg asu-seg">
          {STATUS.map(([k, l], i) => (
            <button key={k} type="button" role="radio" aria-checked={g.status === k} aria-keyshortcuts={String(i + 1)} onClick={() => p.onStatus(k)}>
              {g.status === k && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}{l}
              {p.wide && <span className="asu-key" aria-hidden="true">{i + 1}</span>}
            </button>
          ))}
        </div>
        {p.pending && <span className="m3-small">Sending in a moment · Undo in the toast keeps “{p.pending}”</span>}
      </div>

      <div className="asu-field">
        <div className="asu-note-head">
          <label htmlFor={`sn-${g.id}`} className="m3a-lbl">Note the sender sees</label>
          <span className="asu-grow" />
          {noteLine && <span className={`m3-small ${p.dirty ? "asu-unsaved" : "asu-saved"}`}>{noteLine}</span>}
        </div>
        <textarea id={`sn-${g.id}`} rows={3} className="m3a-field asu-note" maxLength={NOTE_MAX} value={p.draft}
          placeholder="For example: Facilities are looking at it this week" onChange={(e) => p.onDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); p.onSave(); } }} />
        <div className="asu-note-foot">
          <div className="asu-sugg" role="group" aria-label="Suggested notes">
            {SUGGESTED.map((t) => <button key={t} type="button" className="m3a-chip" title={t} onClick={() => p.onDraft(t)}>{t.length > 30 ? `${t.slice(0, 28)}…` : t}</button>)}
          </div>
          <span className="asu-grow" />
          <span className="m3-small">{p.draft.length} / {NOTE_MAX}</span>
          {p.dirty && <button type="button" className="m3-btn m3-btn-text" onClick={p.onDiscard}>Discard</button>}
          <button type="button" className="m3-btn m3-btn-filled" disabled={!p.dirty} onClick={p.onSave}>Save</button>
        </div>
      </div>

      <div className="asu-phone" role="group" aria-label="On their phone">
        <span className="asu-phone-lbl">On their phone, only the one that sent it</span>
        <span className="asu-phone-row"><b>{g.topic ?? "Your message"}</b><span className="asu-phone-pill" style={g.status === "resolved" ? { background: "#9ED9B0" } : undefined}>{THEIR_PILL[g.status]}</span></span>
        <span className="asu-phone-note">{saved ? `They see: “${saved}”` : "No note yet. They see the status only."}</span>
      </div>
    </article>
  );
}
