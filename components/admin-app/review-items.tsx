"use client";
import { ArrowUpRight, Flag } from "lucide-react";
import { BillPreview, FileLinks } from "@/components/claims/claim-ui";
import { dayLabel as claimDay, rupees } from "@/lib/claims";
import type { AdminClaim, Grievance, ReportedPost, ReviewFix, ReviewLeave, ReviewZohoLeave } from "@/lib/queries";
import type { FeedbackItem } from "@/lib/feedback";
import { dayLabel, istDay } from "./ui";

// Admin › Review: the body of the one item on screen, per queue (board: AdminReview).
export const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const MODE: Record<string, string> = { office: "Office", remote: "Remote" };
export const modeWord = (m: string | null) => (m ? MODE[m] ?? m : "Not marked");
export const FIX_REASON: Record<string, string> = { forgot: "Forgot to mark", "wrong-place": "Marked the wrong place", "phone-off": "Phone was off", other: "Other" };
const SHORT: Record<string, string> = { cl: "CL", sl: "SL", el: "EL", fl: "FL", ml: "ML" };
export const leaveShort = (r: Pick<ReviewLeave, "leaveType" | "halfDay">) => `${r.leaveType ? SHORT[r.leaveType] ?? "Leave" : "Leave"}${r.halfDay ? " ½" : ""}`;
export const span = (from: string, to: string) => (from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`);
export const leaveDays = (r: Pick<ReviewLeave, "days" | "halfDay">) => (r.halfDay ? "Half day" : `${r.days} day${r.days === 1 ? "" : "s"}`);
const applied = (iso: string) => {
  const day = istDay(iso);
  const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso)).replace(/\s/g, " ").toLowerCase();
  return `applied ${dayLabel(day)}, ${time}`;
};
const monthOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const fmtN = (n: number) => `${Number(n.toFixed(1))}`;

export function LeaveBody({ r, rejecting, reason, setReason }: { r: ReviewLeave; rejecting: boolean; reason: string; setReason: (v: string) => void }) {
  const short = leaveShort(r).replace(" ½", "");
  const ctx: [string, string, string, boolean][] = [
    ["Balance", r.balance ? `${fmtN(r.balance.remaining)} ${short} left` : "Not on file",
      r.balance ? `${fmtN(Math.max(0, r.balance.remaining - r.days))} left after this · ${r.balance.asOf ? `Zoho snapshot ${dayLabel(istDay(r.balance.asOf), { day: "numeric", month: "short" })}` : "app requests"}` : "Copy a Zoho snapshot in People › Leaves", false],
    [r.startDate === r.endDate ? "Also away that day" : "Also away those days", r.alsoAway.length ? r.alsoAway.join(", ") : "Nobody else", r.alsoAway.length ? "Approved or waiting" : "", !r.alsoAway.length],
    [`Their ${monthOf(new Date().toISOString())}`, r.month.usual === "Not set" ? "No usual days set" : `Usually ${r.month.usual}`, r.month.target ? `${r.month.done} of ${r.month.target} office days so far` : `${r.month.done} office days so far`, false],
  ];
  return (
    <>
      <div className="rv-hero"><span className="rv-eyebrow" data-tone="leave">{r.typeLabel.toUpperCase()}{r.halfDay ? " · HALF DAY" : ""}</span><b>{span(r.startDate, r.endDate)}</b><span>{leaveDays(r)} · {applied(r.createdAt)}</span></div>
      {r.reason && <div className="rv-quote">“{r.reason}”</div>}
      <div className="rv-ctx">
        {ctx.map(([k, v, s, good]) => <div key={k}><span className="rv-lbl">{k}</span><b data-good={good || undefined}>{v}</b><span className="m3-small">{s}</span></div>)}
      </div>
      {rejecting && (
        <div className="rv-field">
          <label className="rv-lbl" htmlFor="rv-reason">Reason {first(r.name)} sees (optional)</label>
          <input id="rv-reason" className="rv-input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: Release week, can you move it?" autoFocus />
          <span className="m3-small rv-count">{reason.length} / 200</span>
        </div>
      )}
    </>
  );
}

export function ZohoBody({ r }: { r: ReviewZohoLeave }) {
  return (
    <>
      <div className="rv-hero"><span className="rv-eyebrow" data-tone="leave">{r.type.toUpperCase()}</span><b>{span(r.from, r.to)}</b><span>{r.days} day{r.days === 1 ? "" : "s"} · applied in Zoho People</span></div>
      <div className="rv-zoho"><span aria-hidden="true">⏳</span><span><b>Waiting in Zoho People.</b> It was applied there, so it&apos;s decided there; the result syncs here.</span>
        <a href="https://people.zoho.com/" target="_blank" rel="noopener noreferrer" className="m3-btn">Open Zoho People<ArrowUpRight size={16} aria-hidden="true" /></a></div>
    </>
  );
}

export function FixBody({ r, declining, note, setNote }: { r: ReviewFix; declining: boolean; note: string; setNote: (v: string) => void }) {
  const rec = modeWord(r.from), ask = modeWord(r.to), day = dayLabel(r.date);
  return (
    <>
      <div className="rv-hero"><span className="rv-eyebrow" data-tone="fix">ASKED TO FIX</span><b>{day}</b><span>{rec} → {ask}</span></div>
      <div className="rv-table" role="table" aria-label="Recorded and asked for">
        <div role="row"><span role="columnheader" /><span role="columnheader">Recorded</span><span role="columnheader">Asked for</span></div>
        <div role="row"><span role="rowheader">Mode</span><span role="cell" data-strike={r.from ? "" : undefined}>{rec}</span><b role="cell">{ask}</b></div>
      </div>
      <div className="rv-chips">
        <span className="rv-chip">Reason · {FIX_REASON[r.reason] ?? r.reason}</span>
        {r.zoho && <span className="rv-chip" data-tone={r.zoho.matches ? "good" : "bad"}>Zoho People that day: {r.zoho.status} · {r.zoho.matches ? "matches ✓" : "doesn’t match"}</span>}
      </div>
      <span className="m3-small">Approve changes {day} to {ask}{r.to === "office" ? " and it counts toward the 8 office days." : "."} Decline keeps the day as recorded.</span>
      {declining && (
        <div className="rv-field">
          <label className="rv-lbl" htmlFor="rv-note">Note to {first(r.name)} (required, they see it)</label>
          <textarea id="rv-note" className="rv-input" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Zoho People shows you absent that day. Mark it from Today next time." autoFocus />
          <span className="m3-small rv-count">{note.length} / 200</span>
        </div>
      )}
    </>
  );
}

export function ClaimBody({ c, own, repeat, conflict, onRefresh, rejecting, reason, setReason, paidRef, setPaidRef }: {
  c: AdminClaim; own: boolean; repeat: AdminClaim | undefined; conflict: boolean; onRefresh: () => void;
  rejecting: boolean; reason: string; setReason: (v: string) => void; paidRef: string; setPaidRef: (v: string) => void;
}) {
  const approved = c.status === "approved";
  return (
    <>
      {conflict && <div role="alert" className="rv-conflict"><b>Someone already changed this claim. Refresh.</b><button type="button" className="m3-btn" onClick={onRefresh}>Refresh</button></div>}
      <div className="rv-claim">
        <div className="rv-claim-bill">
          <BillPreview c={c} label={`Bill for ${rupees(c.amountPaise)} from ${c.name}`} height={260} />
          <FileLinks files={c.files} small />
        </div>
        <div className="rv-claim-main">
          <b className="rv-amt">{rupees(c.amountPaise)}</b>
          <span className="rv-purpose">{c.purpose}</span>
          <div className="rv-chips"><span className="rv-chip" data-tone="outline">{c.category}</span><span className="rv-chip" data-tone={approved ? "pay" : "warn"}>{approved ? "Approved · to pay" : "To review"}</span></div>
          <div className="rv-kv"><span className="m3-small">Spent</span><b>{claimDay(c.spentAt)}</b><span className="m3-small">Claimed</span><b>{claimDay(c.createdAt)}</b></div>
          {approved && c.decidedAt && <span className="m3-small">Approved{c.decidedBy ? ` by ${c.decidedBy.split("@")[0]}` : ""} · {claimDay(c.decidedAt)}</span>}
          {repeat && <div className="rv-warn"><span aria-hidden="true">⚠️</span><span><b>Looks like a duplicate.</b> {first(c.name)} also claimed {rupees(repeat.amountPaise)} · {repeat.category} · spent {claimDay(repeat.spentAt)} ({repeat.status === "submitted" ? "waiting" : repeat.status}). Same bill?</span></div>}
          {own && <div className="rv-own">This is your own claim, so another admin decides it.</div>}
          {rejecting && (
            <div className="rv-field">
              <label className="rv-lbl" htmlFor="rv-creason">Why is it rejected? {first(c.name)} sees this</label>
              <input id="rv-creason" className="rv-input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="No bill for the return trip" autoFocus />
              <span className="m3-small rv-count">{reason.length} / 200</span>
            </div>
          )}
          {approved && !own && (
            <div className="rv-field">
              <label className="rv-lbl" htmlFor="rv-ref">Payment reference (optional)</label>
              <input id="rv-ref" className="rv-input" maxLength={80} value={paidRef} onChange={(e) => setPaidRef(e.target.value)} placeholder="UTR or UPI reference" />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export const SPEAK_STATUS: [Grievance["status"], string][] = [["open", "New"], ["in_progress", "In progress"], ["resolved", "Resolved"]];
export function SpeakBody({ g, onStatus, note, setNote, onSave }: { g: Grievance; onStatus: (s: Grievance["status"]) => void; note: string; setNote: (v: string) => void; onSave: () => void }) {
  const sent = g.reply ?? "";
  const dirty = note.trim() !== sent.trim();
  return (
    <>
      <div className="rv-chips">
        {g.urgent && <span className="rv-chip" data-tone="bad">Urgent</span>}
        {g.topic && <span className="rv-chip" data-tone="outline">{g.topic}</span>}
        {g.displayName && <span className="rv-chip">From {g.displayName}</span>}
        <span className="rv-chip">{dayLabel(istDay(g.createdAt))}</span>
      </div>
      <p className="rv-body">{g.body}</p>
      {g.image && <img className="rv-img" src={g.image} alt="Attached to the message" />}
      <div className="rv-seg-row"><span className="rv-lbl" id="rv-st">Status they see</span>
        <div className="rv-seg" role="radiogroup" aria-labelledby="rv-st">
          {SPEAK_STATUS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={g.status === k} onClick={() => onStatus(k)}>{g.status === k ? "✓ " : ""}{l}</button>)}
        </div>
      </div>
      <div className="rv-field">
        <label className="rv-lbl" htmlFor="rv-snote">Note the sender sees</label>
        <textarea id="rv-snote" className="rv-input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: Facilities are looking at it this week" />
        <div className="rv-save-row">
          <span className="m3-small" data-dirty={dirty || undefined}>{dirty ? "Not sent yet · Save to send it" : sent ? `They see: “${sent}”` : "Nothing sent yet. Only the device that sent it sees the note."}</span>
          <button type="button" className="m3-btn m3-btn-filled" disabled={!dirty} onClick={onSave}>Save note</button>
        </div>
      </div>
    </>
  );
}

export function PostBody({ p }: { p: ReportedPost }) {
  return (
    <>
      <div className="rv-reports"><span aria-hidden="true"><Flag size={16} /></span><b>{p.reports} {p.reports === 1 ? "person" : "people"} reported this post</b><span className="m3-small">Reporters stay private</span></div>
      <div className="rv-post"><span className="m3-small">{p.authorName ?? "Someone"} · {dayLabel(istDay(p.createdAt))}</span>{p.title && <b>{p.title}</b>}<p>{p.body}</p></div>
      <span className="m3-small">Keep clears the reports and the post stays. Remove deletes it from the Feed for everyone.</span>
    </>
  );
}

export const FB_STATUS: [FeedbackItem["status"], string][] = [["open", "Open"], ["planned", "Planned"], ["done", "Done"]];
export function FeedbackBody({ f, pick, setPick, reply, setReply }: { f: FeedbackItem; pick: FeedbackItem["status"]; setPick: (s: FeedbackItem["status"]) => void; reply: string; setReply: (v: string) => void }) {
  const who = f.who ? `${first(f.who)}${f.votes ? ` and the ${f.votes} who said me too` : ""}` : "everyone";
  return (
    <>
      <div className="rv-chips">
        <span className="rv-chip" data-tone="outline">{f.category}</span>
        <span className="rv-chip">👍 {f.votes} me too</span>
        {!f.who && <span className="rv-chip" data-tone="dark">Anonymous</span>}
      </div>
      <p className="rv-body">{f.text}</p>
      <div className="rv-seg-row"><span className="rv-lbl" id="rv-fst">Status everyone sees</span>
        <div className="rv-seg" role="radiogroup" aria-labelledby="rv-fst">
          {FB_STATUS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={pick === k} onClick={() => setPick(k)}>{pick === k ? "✓ " : ""}{l}</button>)}
        </div>
      </div>
      <div className="rv-field">
        <label className="rv-lbl" htmlFor="rv-reply">One-line reply (public)</label>
        <input id="rv-reply" className="rv-input" maxLength={140} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Doing this in January: the AC timer moves to 3 pm" />
        <span className="m3-small rv-count">{reply.length} / 140</span>
      </div>
      {reply.trim() && <div className="rv-prev"><span aria-hidden="true" /><span><b>Admin</b> · {reply.trim()}</span></div>}
      <span className="m3-small">{f.who ? `The status and reply show on the board; ${who} get a notification.` : "Anonymous post: no author is stored, so nobody can be told. Remove it if it’s abusive."}</span>
    </>
  );
}
