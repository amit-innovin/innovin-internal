"use client";
// Feedback (design: FeedbackPhone / FeedbackDesktop): a public board of what people would fix or
// try. Post with your name or anonymously; everyone can add Me too; admins mark items Planned or
// Done and can reply. For things only admins should read there is Speak up (/grievances).
// The tab and sort live in the URL (?show=planned&sort=new).
import { useRef, useState, type KeyboardEvent } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Avatar, QueryState } from "@/components/m3";
import { WorkspaceLink as Link, useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useHeldSend } from "@/lib/actions";
import { todayIST } from "@/lib/time";
import { FEEDBACK_CATEGORIES, FEEDBACK_MAX, FEEDBACK_STATUSES, sortItems, statusCounts, type FeedbackItem, type FeedbackSort } from "@/lib/feedback";
import { relativeDay, relativeTime } from "@/lib/format";
import { useAccount, useFeedback, useFeedbackMeToo, type FeedbackBoard } from "@/lib/queries";
import type { FeedbackCategory, FeedbackStatus } from "@/lib/types";

const STATUS: Record<FeedbackStatus, { label: string; bg: string; fg: string }> = {
  open: { label: "Open", bg: "#EBEEF4", fg: "#41474D" },
  planned: { label: "Planned", bg: "#CAE6FF", fg: "#001E30" },
  done: { label: "Done", bg: "#CDEBD6", fg: "#0B3D1F" },
};
// Placeholder ideas per category (the design's sample drafts), never posted on their own.
const HINT: Record<FeedbackCategory, string> = {
  Office: "A quiet corner for calls would help.",
  Snacks: "Could we vote on next week's snack menu?",
  App: "Let me see my attendance history for the month in one place.",
  Other: "A monthly team lunch would be nice.",
};
const AVATARS = ["#CDEBD6", "#FFD9E2", "#CAE6FF", "#EBDCFF", "#FFDDB0"];
const avatarBg = (name: string | null) => (name ? AVATARS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATARS.length] : "#E1E3E6");
const SENDING = "sending-";
// "Asha Nair" → "Asha N.", as the board shows names.
const shortName = (name: string) => { const [first, ...rest] = name.trim().split(/\s+/); return rest.length ? `${first} ${rest[rest.length - 1][0].toUpperCase()}.` : first; };

type Draft = { category: FeedbackCategory; text: string; anonymous: boolean };

export function FeedbackPage() {
  const board = useFeedback();
  const account = useAccount();
  const params = useSearchParams();
  const pathname = usePathname();
  const replace = useWorkspaceReplace();
  const tab = FEEDBACK_STATUSES.find((s) => s === params.get("show")) ?? "open";
  const sort: FeedbackSort = params.get("sort") === "new" ? "new" : "top";
  const setParams = (next: { show?: FeedbackStatus; sort?: FeedbackSort }) => {
    const qp = new URLSearchParams(params.toString());
    const show = next.show ?? tab, by = next.sort ?? sort;
    if (show === "open") qp.delete("show"); else qp.set("show", show);
    if (by === "top") qp.delete("sort"); else qp.set("sort", by);
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState<Draft>({ category: "Office", text: "", anonymous: false });
  const [picked, setPicked] = useState(false);
  const name = account.data?.name ? shortName(account.data.name) : "You";
  const myPic = account.data?.pic ?? null;

  const post = useHeldSend<Draft, FeedbackBoard>({
    feature: "feedback",
    // No usage event: the moment someone posts would point at the author of an anonymous item.
    silent: true,
    key: () => "feedback-post",
    request: (d) => ({ url: "/api/feedback", method: "POST", json: { category: d.category, body: d.text.trim(), anonymous: d.anonymous } }),
    message: (d) => (d.anonymous ? "Posting anonymously…" : "Posting to everyone…"),
    queryKey: ["feedback"],
    // Shows at the top with "Sending…" until the Undo window closes.
    apply: (data, d) => data && { ...data, items: [{ id: `${SENDING}${Date.now()}`, category: d.category, status: "open", text: d.text.trim(), reply: null, who: d.anonymous ? null : name, pic: d.anonymous ? null : myPic, // Anonymous: the day only, as the server stores it, so not even the author sees a time.
      at: d.anonymous ? new Date(`${todayIST()}T00:00:00+05:30`).toISOString() : new Date().toISOString(), dayOnly: d.anonymous, votes: 0, voted: false, mine: true }, ...data.items] },
    // Undo puts the draft back in the composer.
    onUndo: (d) => { setDraft(d); setPicked(true); setComposing(true); },
    // A failed send keeps what they wrote, too.
    onFailed: (d) => { setDraft(d); setPicked(true); setComposing(true); },
  });

  const cancel = () => { setComposing(false); setPicked(false); setDraft((d) => ({ ...d, text: "" })); };
  const canPost = picked && !!draft.text.trim() && draft.text.trim().length <= FEEDBACK_MAX;
  const submit = () => {
    if (!canPost) return;
    post(draft);
    setComposing(false);
    setPicked(false);
    setDraft((d) => ({ ...d, text: "" }));
    setParams({ show: "open", sort: "new" });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") cancel();
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
  };

  const head = (
    <>
      <div className="fb-backrow">
        <Link href="/" className="m3-btn m3-btn-text m3-back" aria-label="Back to Today" style={{ width: 44, padding: 0 }}><ArrowLeft size={22} aria-hidden="true" /></Link>
      </div>
      <header className="fb-head">
        <h1 className="fb-h1">Feedback</h1>
        <span className="fb-sub">What should we fix or try? Everyone sees it. Post with your name or anonymously.</span>
      </header>
    </>
  );
  if (!board.data) return <div className="m3 m3-page fb-page">{head}<QueryState error={board.error} onRetry={() => board.refetch()} what="Feedback" /></div>;

  const counts = statusCounts(board.data.items);
  const shown = sortItems(board.data.items.filter((i) => i.status === tab), sort);

  const composer = (
    <section className="fb-card fb-composer" aria-label="New feedback" onKeyDown={onKey}>
      {!composing ? (
        <button type="button" className="fb-open" onClick={() => setComposing(true)}>
          <Avatar name={name} pic={myPic} size={36} className="fb-av" style={{ background: "#CAE6FF", color: "#001E30" }} />
          <span style={{ flex: 1, color: "#71787E" }}>Say what you&apos;d change…</span>
        </button>
      ) : (
        <div className="fb-form">
          <b className="fb-formtitle">New feedback</b>
          <div className="fb-field">
            <span className="fb-label fb-aboutlabel" id="fb-about">About</span>
            <div role="radiogroup" aria-labelledby="fb-about" className="fb-chips">
              {FEEDBACK_CATEGORIES.map((c) => {
                const on = picked && draft.category === c;
                return <button key={c} type="button" role="radio" aria-checked={on} className={`fb-chip${on ? " on" : ""}`} onClick={() => { setPicked(true); setDraft((d) => ({ ...d, category: c })); }}>{c}</button>;
              })}
            </div>
          </div>
          <textarea aria-label="Your feedback" className="fb-text" rows={3} maxLength={FEEDBACK_MAX} autoFocus
            placeholder={picked ? HINT[draft.category] : "Pick what it's about first."} value={draft.text}
            onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))} />
          <div className="fb-asrow">
            <span className="fb-label" id="fb-as">Post as</span>
            <div role="radiogroup" aria-labelledby="fb-as" className="fb-chips">
              {([[false, name, "", "#CAE6FF"], [true, "Anonymous", "?", "#E1E3E6"]] as const).map(([anon, label, ini, bg]) => (
                <button key={label} type="button" role="radio" aria-checked={draft.anonymous === anon} className={`fb-chip fb-as${draft.anonymous === anon ? " sel" : ""}`} onClick={() => setDraft((d) => ({ ...d, anonymous: anon }))}>
                  {anon ? <span className="fb-av" aria-hidden="true" style={{ width: 22, height: 22, fontSize: 10, background: bg }}>{ini}</span>
                    : <Avatar name={name} pic={myPic} size={22} className="fb-av" style={{ fontSize: 10, background: bg }} />}{label}
                </button>
              ))}
            </div>
          </div>
          <span className="fb-xs">
            {draft.anonymous
              ? <>Nobody, admins included, can see who posted it. Only this browser marks it as yours. For something only admins should read, use <Link href="/grievances">Speak up</Link>.</>
              : "Shows your name to everyone."}
          </span>
          <div className="fb-actions">
            <span className="fb-xs fb-keys">Ctrl or ⌘ + Enter posts · Esc cancels</span>
            <button type="button" className="m3-btn m3-btn-text" onClick={cancel}>Cancel</button>
            <button type="button" className="m3-btn m3-btn-filled" disabled={!canPost} onClick={submit}>Post</button>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <div className="m3 m3-page fb-page">
      {head}
      <div className="fb-grid">
        <div className="fb-side">{composer}</div>
        <div className="fb-board">
          <div className="fb-bar">
            <div role="tablist" aria-label="Status" className="fb-tabs">
              {FEEDBACK_STATUSES.map((s) => (
                <button key={s} type="button" role="tab" aria-selected={tab === s} className={`fb-tab${tab === s ? " on" : ""}`} onClick={() => setParams({ show: s })}>{STATUS[s].label} {counts[s]}</button>
              ))}
            </div>
            <span style={{ flex: 1 }} />
            <span className="fb-label fb-sortlabel" aria-hidden="true">Sort</span>
            <button type="button" className="fb-sortlink" onClick={() => setParams({ sort: sort === "top" ? "new" : "top" })}>{sort === "top" ? "Most wanted ↓" : "Newest ↓"}</button>
            <div role="radiogroup" aria-label="Sort" className="fb-seg">
              {([["top", "Most wanted"], ["new", "Newest"]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={sort === k} className={sort === k ? "on" : ""} onClick={() => setParams({ sort: k })}>{l}</button>)}
            </div>
          </div>
          {shown.map((i) => <Item key={i.id} item={i} />)}
          {shown.length === 0 && <div className="fb-card fb-empty">Nothing here yet.</div>}
        </div>
      </div>
    </div>
  );
}

function Item({ item }: { item: FeedbackItem }) {
  const meToo = useFeedbackMeToo();
  const [bump, setBump] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sending = item.id.startsWith(SENDING);
  const st = STATUS[item.status];
  const toggle = () => {
    if (item.mine || sending) return;
    if (!item.voted) { setBump(true); clearTimeout(timer.current); timer.current = setTimeout(() => setBump(false), 400); }
    meToo.mutate(item.id, { onError: (e) => toast.error(e.message) });
  };
  const who2 = item.voted ? (item.votes > 1 ? `You and ${item.votes - 1} ${item.votes === 2 ? "other" : "others"}` : "You") : item.mine ? "Others can add Me too" : "";
  const when = item.dayOnly ? relativeDay(item.at) : relativeTime(item.at);
  const tip = item.mine ? "Others can add Me too" : item.voted ? "Take back your Me too" : "Me too";
  const arrow = <span aria-hidden="true" className={bump ? "fb-bump" : undefined}>▲</span>;
  return (
    <article className={`fb-card fb-item${sending ? " fb-fresh" : ""}`} aria-label={`${item.category}: ${item.text.slice(0, 60)}`}>
      <button type="button" className={`fb-vote${item.voted ? " on" : ""}`} aria-pressed={item.voted} aria-label={`Me too, ${item.votes}`} title={tip} disabled={item.mine || sending} onClick={toggle}>
        {arrow}<span className="fb-n">{item.votes}</span><span className="fb-vl">Me too</span>
      </button>
      <div className="fb-body">
        <div className="fb-meta">
          {item.who ? <Avatar name={item.who} pic={item.pic} size={32} className="fb-av" style={{ fontSize: 12, background: avatarBg(item.who) }} />
            : <span className="fb-av" aria-hidden="true" style={{ width: 32, height: 32, fontSize: 12, background: avatarBg(null) }}>?</span>}
          <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 14 }}>{item.who ? shortName(item.who) : "Anonymous"}</b><span className="fb-xs fb-when">{item.category} · {when}{item.mine ? " · yours" : ""}</span></span>
          {sending && <span className="fb-pill" style={{ background: "#EBEEF4", color: "#41474D" }}>Sending…</span>}
          <span className="fb-pill" style={{ background: st.bg, color: st.fg }}>{st.label}</span>
        </div>
        <p className="fb-said">{item.text}</p>
        {item.reply && (
          <div className="fb-reply"><span aria-hidden="true" className="fb-replybar" /><span><b>Admin</b> · {item.reply}</span></div>
        )}
        <div className="fb-foot">
          <button type="button" className={`fb-metoo${item.voted ? " on" : ""}`} aria-pressed={item.voted} title={tip} disabled={item.mine || sending} onClick={toggle}>{arrow}Me too · {item.votes}</button>
          {who2 && <span className="fb-xs">{who2}</span>}
        </div>
      </div>
    </article>
  );
}
