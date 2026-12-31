"use client";
// Publish › Events (board: AdminPublish): the Google Calendar card, compose with a live preview, and
// the Upcoming / Past list with Going / Not going / No answer names, Nudge, Duplicate, Edit, Cancel
// and Delete.
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { Sheet } from "@/components/m3/sheet";
import { showUndoToast } from "@/components/m3/undo-toast";
import { useHeldSend } from "@/lib/actions";
import { fetchJSON } from "@/lib/fetcher";
import { duplicateDraft, EMPTY_DRAFT, eventStatus, nudgeLabel, type EventDraft } from "@/lib/publish";
import {
  adminEventsKey, useAdminEvents, useAdminOverview, useCalendar, useCancelEvent, useDeleteEvent, useDisconnectCalendar, useResendInvite, type AdminEvent,
} from "@/lib/queries";
import { ConfirmDialog } from "./inbox";
import { Empty, istDate, ListState, People, Seg, useRowKeys, type PubParams } from "./publish-ui";
import { PublishPreview } from "./publish-preview";
import { Switch, dayLabel, fmtTime, hhmmIST, todayIST } from "./ui";

const CATS: [string, string, string, string][] = [
  ["social", "Celebration", "#FFD9E2", "#3F0017"], ["culture", "Culture", "#FFF1C2", "#3D2E00"], ["learning", "Learning", "#D3E5F5", "#0C1D29"],
  ["sports", "Sports", "#CDEBD6", "#0B3D1F"], ["arts", "Arts", "#EBDCFF", "#20142F"], ["company", "Company", "#E5E8EE", "#41474D"],
];
const cat = (c: string) => CATS.find(([k]) => k === c) ?? CATS[5];
// "HH:MM" strings: an end that isn't after the start (same day).
const endBefore = (start: string, end: string) => !!start && !!end && end <= start;
const MONTH = (date: string) => dayLabel(date, { month: "short" });

type Post = EventDraft & { nonce: string; invite: boolean };
type Save = { e: AdminEvent; f: EventDraft };
type Nudge = { id: string; n: number };
const asBody = (f: EventDraft) => ({ title: f.title.trim(), category: f.cat, startsAt: `${f.date}T${f.time}`, ...(f.end ? { endsAt: `${f.date}T${f.end}` } : {}), body: f.body.trim(), location: f.place.trim() });

export function PublishEvents({ open, setOpen, when, setWhen }: PubParams & { when: "upcoming" | "past"; setWhen: (w: "upcoming" | "past") => void }) {
  const qc = useQueryClient();
  const upcoming = useAdminEvents("upcoming");
  const past = useAdminEvents("past");
  const list = when === "past" ? past : upcoming;
  const calendar = useCalendar();
  const total = useAdminOverview().data?.total;
  const cancel = useCancelEvent();
  const del = useDeleteEvent();
  const resend = useResendInvite();
  const today = todayIST();
  const connected = !!calendar.data?.connected;
  const [invite, setInvite] = useState(true);
  const [f, setF] = useState<EventDraft>(EMPTY_DRAFT);
  const [dupFrom, setDupFrom] = useState("");
  const [editing, setEditing] = useState<AdminEvent | null>(null);
  const [cancelAsk, setCancelAsk] = useState<AdminEvent | null>(null);
  const [delAsk, setDelAsk] = useState<string | null>(null);
  const rows = useRowKeys();
  const dateRef = useRef<HTMLInputElement>(null);

  const dateBad = !!f.date && f.date < today;
  const endBad = endBefore(f.time, f.end);
  const cant = !f.title.trim() || !f.date || dateBad || !f.time || endBad || !f.place.trim();
  const sendInvites = connected && invite;
  const refresh = () => { for (const queryKey of [["events"], ["feed"], ["admin", "calendar"], ["admin", "overview"]]) void qc.invalidateQueries({ queryKey }); };

  const post = useHeldSend<Post>({
    feature: "admin_publish",
    key: (v) => `post:${v.nonce}`,
    request: (v) => ({ url: "/api/events", method: "POST", json: { ...asBody(v), invite: v.invite } }),
    message: (v) => `Posting “${v.title.trim()}”${v.invite && total ? ` · invites to ${total} people` : ""}…`,
    // Say whether the Google invite went out, read back from the new event once the list is fresh.
    onSent: async (v) => {
      refresh();
      if (!v.invite) { toast("Posted"); return; }
      const rows = await qc.fetchQuery({ queryKey: adminEventsKey("upcoming"), queryFn: () => fetchJSON<AdminEvent[]>("/api/events"), staleTime: 0 });
      const mine = rows.filter((e) => e.title === v.title.trim() && istDate(e.startsAt) === v.date && hhmmIST(e.startsAt) === v.time).at(-1);
      toast(mine?.invite === "sent" ? "Posted. Invites sent" : "Posted. Google invite didn't go out");
    },
    onUndo: ({ nonce: _n, invite: inv, ...draft }) => { setF(draft); setInvite(inv); },
  });
  const save = useHeldSend<Save>({
    feature: "admin_publish",
    key: (v) => `edit:${v.e.id}`,
    request: ({ e, f: d }) => ({ url: "/api/events", method: "PATCH", json: { action: "update", id: e.id, expectedUpdatedAt: e.updatedAt ?? e.createdAt, ...asBody(d) } }),
    message: ({ e }) => `Saving · the ${e.going} going ${e.going === 1 ? "is" : "are"} told…`,
    onSent: async ({ e }) => {
      refresh();
      if (e.invite !== "sent" && e.invite !== "stale") { toast("Saved. People going were told."); return; }
      const rows = await qc.fetchQuery({ queryKey: adminEventsKey("upcoming"), queryFn: () => fetchJSON<AdminEvent[]>("/api/events"), staleTime: 0 });
      toast(rows.find((x) => x.id === e.id)?.invite === "stale" ? "Saved. The Google invite didn't update; use Send again." : "Saved. People going were told.");
    },
    onFailed: refresh,
  });
  const nudge = useHeldSend<Nudge, AdminEvent[]>({
    feature: "admin_publish",
    key: (v) => `nudge:event:${v.id}`,
    request: (v) => ({ url: "/api/admin/publish-nudge", method: "POST", json: { kind: "event", id: v.id } }),
    message: (v) => {
      const e = upcoming.data?.find((x) => x.id === v.id);
      return `Asking ${v.n} ${v.n === 1 ? "person" : "people"}: going to ${e?.title ?? "it"}?`;
    },
    queryKey: adminEventsKey("upcoming"),
    apply: (data, v) => data?.map((e) => (e.id === v.id ? { ...e, lastNudged: new Date().toISOString() } : e)),
  });

  const submit = () => {
    if (cant) return;
    const v: Post = { ...f, nonce: crypto.randomUUID(), invite: sendInvites };
    setF(EMPTY_DRAFT); setDupFrom("");
    post(v);
  };
  const duplicate = (e: AdminEvent) => {
    const before = { f, dupFrom };
    setF(duplicateDraft({ title: e.title, time: hhmmIST(e.startsAt), end: e.endsAt ? hhmmIST(e.endsAt) : "", place: e.location, cat: e.category, body: e.body }));
    setDupFrom(e.title);
    dateRef.current?.focus();
    showUndoToast({ text: "Copied into New event · pick a date", onUndo: () => { setF(before.f); setDupFrom(before.dupFrom); } });
  };

  const events = list.data ? [...list.data].sort((a, b) => (when === "past" ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt))) : undefined;
  const [, catLabel, catBg, catFg] = cat(f.cat);
  return (
    <div className="pb-ev">
      <CalendarCard />
      <div className="pb-cols">
        <section className="pb-card pb-compose" aria-labelledby="pb-ev-h">
          <div className="pb-head-row"><h2 id="pb-ev-h" className="pb-h2">New event</h2>{dupFrom && <span className="m3-small">Copied from {dupFrom}</span>}</div>
          <div className="m3a-fcol"><label htmlFor="pb-ev-t" className="m3a-lbl">Title</label><input id="pb-ev-t" className="m3a-field" maxLength={120} placeholder="Diwali potluck" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
          <div className="pb-row3">
            <div className="m3a-fcol"><label htmlFor="pb-ev-d" className="m3a-lbl">Date</label><input id="pb-ev-d" ref={dateRef} type="date" className="m3a-field" min={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
            <div className="m3a-fcol"><label htmlFor="pb-ev-tm" className="m3a-lbl">Starts (IST)</label><input id="pb-ev-tm" type="time" className="m3a-field" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
            <div className="m3a-fcol"><label htmlFor="pb-ev-en" className="m3a-lbl">Ends (optional)</label><input id="pb-ev-en" type="time" className="m3a-field" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
          </div>
          {dateBad && <p role="alert" className="m3a-alert">Pick today or a later date.</p>}
          {endBad && <p role="alert" className="m3a-alert">End it after it starts, on the same day.</p>}
          <div className="m3a-fcol"><label htmlFor="pb-ev-p" className="m3a-lbl">Place</label><input id="pb-ev-p" className="m3a-field" maxLength={80} placeholder="Big room" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></div>
          <CategoryPicker value={f.cat} onPick={(c) => setF({ ...f, cat: c })} labelId="pb-ev-cat" />
          <div className="m3a-fcol">
            <div className="pb-lbl-row"><label htmlFor="pb-ev-b" className="m3a-lbl">Details (optional)</label><span className="m3-small">{f.body.length}/500</span></div>
            <textarea id="pb-ev-b" className="m3a-field pb-area" rows={3} maxLength={500} placeholder="What to bring, who it's for" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          </div>
          {connected && (
            <div className="pb-imp" data-on={invite || undefined}>
              <b id="pb-ev-g">Invite everyone in Google Calendar</b>
              <Switch labelledBy="pb-ev-g" on={invite} onToggle={() => setInvite(!invite)} />
            </div>
          )}
          {calendar.data?.configured && !connected && <span className="m3-small">No Google invites: connect Google Calendar above to send them.</span>}
          <div className="pb-submit">
            <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={submit}>Post event</button>
            <span className="m3-small">{sendInvites && total ? `Invites go to all ${total}.` : "Shows on the Feed and Events."}</span>
          </div>
        </section>

        <PublishPreview draft={{ kind: "event", title: f.title, date: f.date, time: f.time, place: f.place, category: [catLabel, catBg, catFg], body: f.body, invite: sendInvites }} />

        <section className="pb-list" aria-label="Events" ref={rows}>
          <div className="pb-head-row">
            <h2 className="pb-h2">Events</h2>
            <Seg label="Which events" value={when} onPick={setWhen}
              options={[["upcoming", `Upcoming${upcoming.data ? ` · ${upcoming.data.length}` : ""}`], ["past", `Past${past.data ? ` · ${past.data.length}` : ""}`]]} />
            <span className="m3-small pb-wide-only">j / k to move · Enter opens</span>
          </div>
          <ListState what="events" loading={!list.data} error={list.error} onRetry={() => list.refetch()} />
          {events?.length === 0 && <Empty icon="🗓️" text={when === "past" ? "No past events yet." : "No events coming up."} sub="Post one on the left; Duplicate a past one to save typing." />}
          {events?.map((e) => {
            const isOpen = open === e.id;
            const date = istDate(e.startsAt);
            const isPast = when === "past";
            const cancelled = !!e.cancelledAt;
            const [, label, bg, fg] = cat(e.category);
            const ppl = e.people ?? { going: [], notGoing: [], noAnswer: [] };
            const names = (xs: { name: string }[]) => xs.map((p) => p.name);
            const warn = isPast ? ""
              : !cancelled && e.invite === "failed" ? "Google invite didn't go out"
              : e.invite === "stale" ? (cancelled ? "Cancel didn't reach Google" : "Google invite isn't up to date")
              : !cancelled && e.invite === "orphaned" ? "Google invite can't be changed from here" : "";
            const canResend = !isPast && (e.invite === "stale" || (!cancelled && e.invite === "failed" && connected));
            const nudgedToday = !!e.lastNudged && istDate(e.lastNudged) === today;
            const canNudge = !isPast && !cancelled && ppl.noAnswer.length > 0;
            return (
              <article key={e.id} className="pb-card pb-item" data-open={isOpen || undefined} data-cancelled={cancelled || undefined}>
                <button type="button" className="pb-row" data-row aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : e.id); setDelAsk(null); }}>
                  <span className="pb-date" aria-hidden="true"><span>{MONTH(date)}</span><b>{Number(date.slice(8))}</b></span>
                  <span className="pb-row-text">
                    <span className="pb-title-line"><b className="pb-ev-title">{e.title}</b><span className="pb-tag" style={{ background: bg, color: fg }}>{label}</span></span>
                    <span className="m3-small">{dayLabel(date)} · {fmtTime(hhmmIST(e.startsAt))}{e.endsAt ? `–${fmtTime(hhmmIST(e.endsAt))}` : ""}{e.location ? ` · ${e.location}` : ""}</span>
                    <span className="pb-status">
                      <b>{eventStatus({ cancelled, past: isPast, going: e.going, notGoing: ppl.notGoing.length, noAnswer: ppl.noAnswer.length })}</b>
                      {!cancelled && !isPast && e.invite === "sent" && <span className="pb-tag pb-tag-cal">In Google Calendar</span>}
                    </span>
                    {warn && <span className="pb-warn" data-soft={e.invite === "orphaned" || undefined}>{warn}</span>}
                  </span>
                  <span className="pb-chev" aria-hidden="true">›</span>
                </button>
                {isOpen && (
                  <div className="pb-open">
                    {e.body && <p className="pb-body">{e.body}</p>}
                    <div className="pb-ppl-three">
                      <People label={isPast ? "Went" : "Going"} names={names(ppl.going)} tone="go" />
                      <People label="Not going" names={names(ppl.notGoing)} tone="no" />
                      <div className="pb-ppl-col-wrap">
                        <People label="No answer" names={names(ppl.noAnswer)} tone="none" />
                        {canNudge && (
                          <button type="button" className={`m3-btn ${nudgedToday ? "m3-btn-tonal" : "m3-btn-filled"} pb-nudge`} disabled={nudgedToday}
                            onClick={() => nudge({ id: e.id, n: ppl.noAnswer.length })}>
                            {nudgeLabel(ppl.noAnswer.length, e.lastNudged ?? null, today, istDate)}
                          </button>
                        )}
                      </div>
                    </div>
                    {delAsk === e.id ? (
                      <div role="group" aria-label="Confirm delete" className="pb-confirm">
                        <span>Delete it? It disappears without a notification. Cancel tells people.</span>
                        <button type="button" className="m3-btn m3-btn-text" onClick={() => setDelAsk(null)}>Keep</button>
                        <button type="button" className="m3-btn m3a-btn-danger" disabled={del.isPending}
                          onClick={() => del.mutate({ action: "delete", id: e.id }, { onSuccess: () => { setDelAsk(null); setOpen(null); toast(`${e.title} deleted`); }, onError: (err) => toast.error(err.message) })}>Delete</button>
                      </div>
                    ) : (
                      <div className="pb-acts">
                        {canResend && <button type="button" className="m3-btn m3-btn-tonal" aria-label={`Send invite for ${e.title} again`} disabled={resend.isPending}
                          onClick={() => resend.mutate({ id: e.id }, { onSuccess: () => toast(cancelled ? "Cancellation sent to Google" : "Google Calendar updated"), onError: (err) => toast.error(err.message) })}>Send again</button>}
                        {!isPast && e.canManage && <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Edit ${e.title}`} onClick={() => setEditing(e)}>Edit</button>}
                        <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Duplicate ${e.title}`} onClick={() => duplicate(e)}>Duplicate</button>
                        {!isPast && e.canManage && <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Cancel ${e.title}`} onClick={() => setCancelAsk(e)}>Cancel event…</button>}
                        {!isPast && e.invite !== "orphaned" && <button type="button" className="m3-btn m3-btn-text pb-danger-text" aria-label={`Delete ${e.title}`} onClick={() => setDelAsk(e.id)}>Delete</button>}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      </div>
      {editing && <EditEvent event={editing} onClose={() => setEditing(null)} onSave={(d) => { save({ e: editing, f: d }); setEditing(null); }} />}
      {cancelAsk && (
        <ConfirmDialog title={`Cancel ${cancelAsk.title}?`} confirm="Cancel event" cancel="Keep event" onCancel={() => setCancelAsk(null)}
          body={`Everyone gets a notice, including the ${cancelAsk.going} going${cancelAsk.invite === "sent" ? ", and the Google invite is cancelled" : ""}. It stays listed as Cancelled. This can’t be undone.`}
          onConfirm={() => {
            const e = cancelAsk;
            setCancelAsk(null);
            cancel.mutate({ id: e.id, expectedUpdatedAt: e.updatedAt ?? e.createdAt }, {
              onSuccess: (r) => toast((r as { invite?: string | null } | null)?.invite === "stale" ? `${e.title} cancelled. Google invite didn't cancel; use Send again.` : `${e.title} cancelled`),
              onError: (err) => toast.error(err.message),
            });
          }} />
      )}
    </div>
  );
}

function CategoryPicker({ value, onPick, labelId }: { value: string; onPick: (v: string) => void; labelId: string }) {
  return (
    <div className="m3a-fcol">
      <span id={labelId} className="m3a-lbl">Category</span>
      <div role="radiogroup" aria-labelledby={labelId} className="pb-chips">
        {CATS.map(([k, l, bg, fg]) => (
          <button key={k} type="button" role="radio" aria-checked={value === k} className="m3a-chip" onClick={() => onPick(k)}
            style={value === k ? { background: bg, color: fg, borderColor: bg } : undefined}>{value === k ? `✓ ${l}` : l}</button>
        ))}
      </div>
    </div>
  );
}

// Edit event (board: a side panel; full screen on phones). People going, and the Google invite, get the update.
function EditEvent({ event, onClose, onSave }: { event: AdminEvent; onClose: () => void; onSave: (d: EventDraft) => void }) {
  const today = todayIST();
  const [f, setF] = useState<EventDraft>({ title: event.title, date: istDate(event.startsAt), time: hhmmIST(event.startsAt), end: event.endsAt ? hhmmIST(event.endsAt) : "", place: event.location, cat: event.category, body: event.body });
  const bad = !!f.date && f.date < today;
  const endBad = endBefore(f.time, f.end);
  const cant = !f.title.trim() || !f.date || bad || !f.time || endBad || !f.place.trim();
  const google = event.invite === "sent" || event.invite === "stale";
  return (
    <Sheet open side onClose={onClose} label="Edit event">
      <h2 className="pb-h2">Edit event</h2>
      <div className="m3a-fcol"><label htmlFor="pb-ed-t" className="m3a-lbl">Title</label><input id="pb-ed-t" className="m3a-field" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div className="pb-row3">
        <div className="m3a-fcol"><label htmlFor="pb-ed-d" className="m3a-lbl">Date</label><input id="pb-ed-d" type="date" className="m3a-field" min={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="m3a-fcol"><label htmlFor="pb-ed-tm" className="m3a-lbl">Starts (IST)</label><input id="pb-ed-tm" type="time" className="m3a-field" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
        <div className="m3a-fcol"><label htmlFor="pb-ed-en" className="m3a-lbl">Ends (optional)</label><input id="pb-ed-en" type="time" className="m3a-field" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
      </div>
      {bad && <p role="alert" className="m3a-alert">Pick today or a later date.</p>}
      {endBad && <p role="alert" className="m3a-alert">End it after it starts, on the same day.</p>}
      <div className="m3a-fcol"><label htmlFor="pb-ed-p" className="m3a-lbl">Place</label><input id="pb-ed-p" className="m3a-field" maxLength={80} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></div>
      <CategoryPicker value={f.cat} onPick={(c) => setF({ ...f, cat: c })} labelId="pb-ed-cat" />
      <div className="m3a-fcol"><label htmlFor="pb-ed-b" className="m3a-lbl">Details (optional)</label><textarea id="pb-ed-b" className="m3a-field pb-area" rows={4} maxLength={500} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
      <span className="m3-small">The {event.going} going {event.going === 1 ? "is" : "are"} told{google ? " and the Google invite updates." : "."}</span>
      <div className="pb-acts pb-acts-end">
        <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Cancel</button>
        <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={() => onSave(f)}>Save</button>
      </div>
    </Sheet>
  );
}

const CONNECT_RESULT: Record<string, string> = {
  "no-scope": "Calendar access wasn't allowed. Try again and tick the calendar box.",
  failed: "Couldn't connect Google Calendar. Try again.",
  unavailable: "Google Calendar isn't set up on this server yet.",
  left: "People marked as left can't connect Google Calendar.",
};

// Where invites come from: this admin's own Google Calendar, connected once.
function CalendarCard() {
  const status = useCalendar();
  const disconnect = useDisconnectCalendar();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");
  const shown = useRef(false);
  const s = status.data;
  const connectHref = usePathname() === "/" ? "/api/admin/calendar/connect?workspace=1" : "/api/admin/calendar/connect";
  useEffect(() => {
    const result = params.get("calendar");
    if (!result || shown.current) return;
    if (result === "wrong-account" && !s) return;
    shown.current = true;
    if (result === "connected") toast("Google Calendar connected");
    else setProblem(result === "wrong-account" ? `Connect with your own work account (${s?.me ?? ""})` : CONNECT_RESULT[result] ?? CONNECT_RESULT.failed);
    replace("/admin/publish?tab=events", { scroll: false });
  }, [params, replace, s]);
  if (!s?.configured && !status.isError && !problem) return null;
  const n = s?.upcoming ?? 0;
  const what = n === 0 ? "Invites stop going out from your calendar."
    : s?.successor ? `${n === 1 ? "1 upcoming invite moves" : `${n} upcoming invites move`} to ${s.successorName}.`
    : `${n === 1 ? "1 upcoming invite stays" : `${n} upcoming invites stay`} in people's calendars, but can't be changed or cancelled from here.`;
  return (
    <section aria-label="Google Calendar" className="pb-card pb-cal">
      <span className="pb-cal-ic" aria-hidden="true">🗓️</span>
      <span className="pb-cal-text">
        <b>Google Calendar</b>
        {s?.connected && <span className="m3-small">Invites go out from {s.connected.email}</span>}
        {status.isError && <span role="alert" className="pb-warn">{status.error.message}</span>}
        {problem && <span role="alert" className="pb-warn">{problem}</span>}
      </span>
      {status.isError && <button type="button" className="m3-btn m3-btn-outlined" onClick={() => status.refetch()}>Try again</button>}
      {s?.configured && !s.connected && <a className="m3-btn m3-btn-filled" href={connectHref}>Connect Google Calendar</a>}
      {s?.connected && !confirm && <button type="button" className="m3-btn m3-btn-outlined" onClick={() => setConfirm(true)}>Disconnect</button>}
      {s?.connected && confirm && (
        <div role="group" aria-label="Confirm disconnect" className="pb-confirm pb-cal-confirm">
          <span>{what}</span>
          <button type="button" className="m3-btn m3-btn-text" onClick={() => setConfirm(false)}>Keep</button>
          <button type="button" className="m3-btn m3a-btn-danger" disabled={disconnect.isPending} onClick={() => disconnect.mutate({}, {
            onSuccess: (r) => { setConfirm(false); setProblem(""); toast((r as { revoked?: boolean } | null)?.revoked === false ? "Disconnected here. Also remove access at myaccount.google.com/permissions" : "Disconnected"); },
            onError: (e) => toast.error(e.message),
          })}>Disconnect</button>
        </div>
      )}
    </section>
  );
}
