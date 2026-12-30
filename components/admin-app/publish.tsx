"use client";
// Admin › Publish: announcements (each shows once to everyone as a dialog; optional pin to the
// top of the Feed) and events. Seen counts are counts, never names.
import { usePathname, useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useEffect, useRef, useState } from "react";
import { Calendar, Check, Megaphone, Pin } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useAdminOverview, useAnnouncements, useCalendar, useCancelEvent, useDeleteAnnouncement, useDeleteEvent, useDisconnectCalendar, useEditEvent, useEvents, usePostEvent, usePublishAnnouncement, useResendInvite,
  type AdminAnnouncement, type AdminEvent,
} from "@/lib/queries";
import { Sheet } from "@/components/m3/sheet";
import { Loading, PageHead, Switch, Tabs, dayLabel, fmtTime, istDay, todayIST, useSnack } from "./ui";

type Tab = "announcements" | "events";
const CATS: [string, string, string, string][] = [
  ["social", "Celebration", "#FFD9E2", "#3F0017"], ["culture", "Culture", "#FFF1C2", "#3D2E00"], ["learning", "Learning", "#D3E5F5", "#0C1D29"],
  ["sports", "Sports", "#CDEBD6", "#0B3D1F"], ["arts", "Arts", "#EBDCFF", "#20142F"], ["company", "Company", "#E5E8EE", "#41474D"],
];
const cat = (c: string) => CATS.find(([k]) => k === c) ?? CATS[5];

export function PublishPage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const tab: Tab = params.get("tab") === "events" ? "events" : "announcements";
  return (
    <>
      <PageHead title="Publish" eyebrow="Admin · Team Updates" sub="Post pinned announcements and events with Google Calendar invites." />
      <Tabs label="What to publish" value={tab} onPick={(t) => replace(t === "events" ? "/admin/publish?tab=events" : "/admin/publish", { scroll: false })}
        options={[["announcements", "Announcements"], ["events", "Events"]]} />
      {tab === "announcements" ? <Announcements /> : <Events />}
    </>
  );
}

function Confirm({ text, onKeep, onDelete, busy, label = "Confirm delete", keep = "Keep", go = "Delete" }: { text: string; onKeep: () => void; onDelete: () => void; busy: boolean; label?: string; keep?: string; go?: string }) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", background: "#FFDAD6", color: "#410002", borderRadius: 16, padding: "10px 12px" }}>
      <span style={{ flex: 1, minWidth: 160, fontSize: 14 }}>{text}</span>
      <button type="button" className="m3-btn m3-btn-text" style={{ color: "#410002" }} onClick={onKeep}>{keep}</button>
      <button type="button" className="m3-btn m3a-btn-danger" disabled={busy} onClick={onDelete}>{go}</button>
    </div>
  );
}

function CategoryPicker({ value, onPick, labelId }: { value: string; onPick: (v: string) => void; labelId: string }) {
  return (
    <div className="m3a-fcol">
      <span id={labelId} className="m3a-lbl">Category</span>
      <div role="radiogroup" aria-labelledby={labelId} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {CATS.map(([k, l, bg, fg]) => {
          const on = value === k;
          return (
            <button key={k} type="button" role="radio" aria-checked={on} className="m3a-chip" onClick={() => onPick(k)}
              style={on ? { background: bg, color: fg, borderColor: bg } : undefined}>
              {on && <Check size={14} strokeWidth={2.4} aria-hidden="true" />}{l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Announcements() {
  const list = useAnnouncements();
  const overview = useAdminOverview();
  const publish = usePublishAnnouncement();
  const del = useDeleteAnnouncement();
  const snack = useSnack();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [until, setUntil] = useState("");
  const [confirm, setConfirm] = useState("");
  const today = todayIST();
  const untilBad = !!until && until < today;
  const cant = !title.trim() || !body.trim() || untilBad || publish.isPending;
  const total = overview.data?.total;
  const submit = () => publish.mutate({ title: title.trim(), body: body.trim(), ...(until ? { pinnedUntil: until } : {}) }, {
    onSuccess: () => { setTitle(""); setBody(""); setUntil(""); snack("Published"); },
    onError: (e) => snack(e.message),
  });
  return (
    <div className="m3a-cols">
      <section aria-labelledby="an-h" className="m3a-half m3a-card">
        <h2 id="an-h" className="m3-title">New announcement</h2>
        <div className="m3a-fcol">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><label htmlFor="an-t" className="m3a-lbl">Title</label><span className="m3-small">{title.length}/120</span></div>
          <input id="an-t" className="m3a-field" maxLength={120} placeholder="Office closed on Friday" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="m3a-fcol">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><label htmlFor="an-b" className="m3a-lbl">Message</label><span className="m3-small">{body.length}/500</span></div>
          <textarea id="an-b" className="m3a-field" maxLength={500} placeholder="What people need to know" value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="m3a-fcol"><label htmlFor="an-u" className="m3a-lbl">Pin to the top of the Feed until (optional)</label><input id="an-u" type="date" className="m3a-field" min={today} value={until} onChange={(e) => setUntil(e.target.value)} /></div>
        {untilBad && <p role="alert" className="m3a-alert">Pick today or a later date.</p>}
        <div><button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={submit}>Publish announcement</button></div>
      </section>
      <section aria-labelledby="al-h" className="m3a-half m3a-card m3a-flush" style={{ gap: 0 }}>
        <h2 id="al-h" className="m3-title" style={{ padding: "16px 20px 8px" }}>Published</h2>
        {!list.data ? <div style={{ padding: "4px 20px 20px" }}><Loading what="announcements" error={list.error} onRetry={() => list.refetch()} /></div> : list.data.length === 0
          ? <div className="m3a-topline" style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 20px", color: "var(--m3-on-surface-variant)" }}><Megaphone size={18} aria-hidden="true" /><p className="m3-body" style={{ margin: 0 }}>Nothing published.</p></div>
          : list.data.map((a: AdminAnnouncement) => (
            <div key={a.id} className="m3a-topline" style={{ padding: "14px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{a.title}</div><div className="m3-small">Posted {istDay(a.createdAt) === today ? "today" : dayLabel(istDay(a.createdAt))}</div></div>
                {confirm !== a.id && <button type="button" className="m3-btn m3-btn-text" aria-label={`Delete ${a.title}`} style={{ flex: "none" }} onClick={() => setConfirm(a.id)}>Delete</button>}
              </div>
              {a.body && <p className="m3-body" style={{ margin: 0, color: "var(--m3-on-surface-variant)", whiteSpace: "pre-wrap" }}>{a.body}</p>}
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {a.pinnedUntil && <span className="m3a-tag" style={{ background: "#FFDDB0", color: "#4A2800", gap: 4 }}><Pin size={12} strokeWidth={2.2} aria-hidden="true" />Pinned until {dayLabel(a.pinnedUntil)}</span>}
                <span style={{ flex: 1 }} />
                {total !== undefined && <span className="m3a-tag" style={{ background: "#EEF4FA", color: "#0C1D29" }}>Seen by {a.seen ?? 0} of {total}</span>}
              </div>
              {confirm === a.id && <Confirm text="Delete it from everyone's app?" busy={del.isPending} onKeep={() => setConfirm("")}
                onDelete={() => del.mutate({ action: "delete", id: a.id }, { onSuccess: () => { setConfirm(""); snack(`“${a.title}” deleted`); }, onError: (e) => snack(e.message) })} />}
            </div>
          ))}
      </section>
    </div>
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
  const snack = useSnack();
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
    if (result === "connected") snack("Google Calendar connected");
    else setProblem(result === "wrong-account" ? `Connect with your own work account (${s?.me ?? ""})` : CONNECT_RESULT[result] ?? CONNECT_RESULT.failed);
    replace("/admin/publish?tab=events", { scroll: false });
  }, [params, replace, snack, s]);
  if (!s?.configured && !status.isError && !problem) return null;
  const n = s?.upcoming ?? 0;
  const what = n === 0 ? "Invites stop going out from your calendar."
    : s?.successor ? `${n === 1 ? "1 upcoming invite moves" : `${n} upcoming invites move`} to ${s.successorName}.`
    : `${n === 1 ? "1 upcoming invite stays" : `${n} upcoming invites stay`} in people's calendars, but can't be changed or cancelled from here.`;
  return (
    <section aria-labelledby="gc-h" className="m3a-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <h2 id="gc-h" className="m3-title">Google Calendar</h2>
      {status.isError && (
        <div role="alert" style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
          <p className="m3a-alert" style={{ margin: 0 }}>{status.error.message}</p>
          <button type="button" className="m3-btn m3-btn-outlined" onClick={() => status.refetch()}>Try again</button>
        </div>
      )}
      {problem && <p role="alert" className="m3a-alert">{problem}</p>}
      {s?.configured && (s.connected ? (
        <>
          <span className="m3-small">Invites go out from {s.connected.email}</span>
          {!confirm ? <div><button type="button" className="m3-btn m3-btn-outlined" onClick={() => setConfirm(true)}>Disconnect</button></div> : (
            <div role="group" aria-label="Confirm disconnect" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", background: "#FFDAD6", color: "#410002", borderRadius: 16, padding: "10px 12px" }}>
              <span style={{ flex: 1, minWidth: 160, fontSize: 14 }}>{what}</span>
              <button type="button" className="m3-btn m3-btn-text" style={{ color: "#410002" }} onClick={() => setConfirm(false)}>Keep</button>
              <button type="button" className="m3-btn m3a-btn-danger" disabled={disconnect.isPending} onClick={() => disconnect.mutate({}, {
                onSuccess: (r) => { setConfirm(false); setProblem(""); snack((r as { revoked?: boolean } | null)?.revoked === false ? "Disconnected here. Also remove access at myaccount.google.com/permissions" : "Disconnected"); },
                onError: (e) => snack(e.message),
              })}>Disconnect</button>
            </div>
          )}
        </>
      ) : <div><a className="m3-btn m3-btn-filled" href={connectHref}>Connect Google Calendar</a></div>)}
    </section>
  );
}

function Events() {
  const list = useEvents();
  const post = usePostEvent();
  const cancel = useCancelEvent();
  const del = useDeleteEvent();
  const resend = useResendInvite();
  const calendar = useCalendar();
  const snack = useSnack();
  const today = todayIST();
  const connected = !!calendar.data?.connected;
  const [invite, setInvite] = useState(true);
  const [f, setF] = useState({ title: "", date: "", time: "", end: "", place: "", cat: "social", body: "" });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState("");
  const editing = editingId ? (list.data ?? []).find((e) => e.id === editingId) ?? null : null;
  const [confirm, setConfirm] = useState("");
  const dateBad = !!f.date && f.date < today;
  const endBad = endBefore(f.time, f.end);
  const cant = !f.title.trim() || !f.date || dateBad || !f.time || endBad || !f.place.trim() || post.isPending;
  const submit = () => post.mutate({ title: f.title.trim(), category: f.cat, startsAt: `${f.date}T${f.time}`, ...(f.end ? { endsAt: `${f.date}T${f.end}` } : {}), body: f.body.trim(), location: f.place.trim(), invite: connected && invite }, {
    onSuccess: (r) => {
      setF({ title: "", date: "", time: "", end: "", place: "", cat: "social", body: "" });
      const sent = (r as { invite?: string | null } | null)?.invite;
      snack(sent === "sent" ? "Posted. Invites sent" : sent ? "Posted. Google invite didn't go out" : "Posted");
      calendar.refetch();
    },
    onError: (e) => snack(e.message),
  });
  const events = [...(list.data ?? [])].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
    <CalendarCard />
    <div className="m3a-cols">
      <section aria-labelledby="ev-h" className="m3a-half m3a-card">
        <h2 id="ev-h" className="m3-title">New event</h2>
        <div className="m3a-fcol"><label htmlFor="ev-t" className="m3a-lbl">Title</label><input id="ev-t" className="m3a-field" maxLength={120} placeholder="Diwali potluck" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div className="m3a-fcol" style={{ flex: "1 1 160px" }}><label htmlFor="ev-d" className="m3a-lbl">Date</label><input id="ev-d" type="date" className="m3a-field" min={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          <div className="m3a-fcol" style={{ flex: "1 1 120px" }}><label htmlFor="ev-tm" className="m3a-lbl">Starts (IST)</label><input id="ev-tm" type="time" className="m3a-field" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
          <div className="m3a-fcol" style={{ flex: "1 1 120px" }}><label htmlFor="ev-en" className="m3a-lbl">Ends (optional)</label><input id="ev-en" type="time" className="m3a-field" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
        </div>
        {dateBad && <p role="alert" className="m3a-alert">Pick today or a later date.</p>}
        {endBad && <p role="alert" className="m3a-alert">End it after it starts, on the same day.</p>}
        <div className="m3a-fcol"><label htmlFor="ev-p" className="m3a-lbl">Place</label><input id="ev-p" className="m3a-field" maxLength={80} placeholder="Big room" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></div>
        <CategoryPicker value={f.cat} onPick={(cat) => setF({ ...f, cat })} labelId="ev-cat-q" />
        <div className="m3a-fcol">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><label htmlFor="ev-b" className="m3a-lbl">Details (optional)</label><span className="m3-small">{f.body.length}/500</span></div>
          <textarea id="ev-b" className="m3a-field" maxLength={500} placeholder="What to bring, who it's for" style={{ height: 96, padding: "12px 14px", lineHeight: "22px", resize: "vertical" }} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </div>
        {connected && (
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <span id="ev-g" style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>Invite everyone in Google Calendar</span>
            <Switch labelledBy="ev-g" on={invite} onToggle={() => setInvite(!invite)} />
          </div>
        )}
        <div><button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={submit}>Post event</button></div>
      </section>
      <section aria-labelledby="el-h" className="m3a-half m3a-card m3a-flush" style={{ gap: 0 }}>
        <h2 id="el-h" className="m3-title" style={{ padding: "16px 20px 8px" }}>Upcoming events</h2>
        {!list.data ? <div style={{ padding: "4px 20px 20px" }}><Loading what="events" error={list.error} onRetry={() => list.refetch()} /></div> : events.length === 0
          ? <div className="m3a-topline" style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 20px", color: "var(--m3-on-surface-variant)" }}><Calendar size={18} aria-hidden="true" /><p className="m3-body" style={{ margin: 0 }}>No events coming up.</p></div>
          : events.map((e: AdminEvent) => {
            const date = istDay(e.startsAt);
            const [, catLabel, bg, fg] = cat(e.category);
            const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(e.startsAt));
            return (
              <div key={e.id} className="m3a-topline" style={{ padding: "14px 20px", display: "flex", flexDirection: "column", gap: 10, opacity: e.cancelledAt ? 0.72 : 1 }}>
                <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                  <span aria-hidden="true" style={{ flex: "none", width: 52, borderRadius: 14, background: "#F1F5FA", border: "1px solid #DCE4EF", textAlign: "center", padding: "6px 0" }}>
                    <span style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#41474D", lineHeight: "16px" }}>{dayLabel(date, { month: "short" })}</span>
                    <span style={{ display: "block", fontSize: 20, fontWeight: 700, lineHeight: "24px" }}>{Number(date.slice(8))}</span>
                  </span>
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span style={{ fontWeight: 600 }}>{e.title}</span><span className="m3a-tag" style={{ background: bg, color: fg }}>{catLabel}</span></div>
                    <span className="m3-small">{dayLabel(date)} · {fmtTime(time)}{e.endsAt ? `–${fmtTime(IST_TIME.format(new Date(e.endsAt)))}` : ""}{e.location ? ` · ${e.location}` : ""}</span>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", paddingTop: 2 }}>
                      <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>{e.cancelledAt ? "Cancelled" : `${e.going} going`}</span>
                      {!e.cancelledAt && e.invite === "sent" && <span className="m3a-tag" style={{ background: "#D3E5F5", color: "#0C1D29" }}>In Google Calendar</span>}
                    </div>
                    {!e.cancelledAt && e.invite === "failed" && <span className="m3-small" style={{ color: "var(--m3-error)", fontWeight: 600 }}>Google invite didn&apos;t go out</span>}
                    {e.invite === "stale" && <span className="m3-small" style={{ color: "var(--m3-error)", fontWeight: 600 }}>{e.cancelledAt ? "Cancel didn't reach Google" : "Google invite isn't up to date"}</span>}
                    {!e.cancelledAt && e.invite === "orphaned" && <span className="m3-small">Google invite can&apos;t be changed from here</span>}
                  </div>
                </div>
                {cancelling === e.id ? (
                  <Confirm label="Confirm cancel" keep="Keep event" go="Cancel event" busy={cancel.isPending} onKeep={() => setCancelling("")}
                    text={e.going ? `Cancel it? ${e.going === 1 ? "The 1 person" : `All ${e.going} people`} going will be told straight away.` : "Cancel it? It stays on Events, marked cancelled."}
                    onDelete={() => cancel.mutate({ id: e.id, expectedUpdatedAt: e.updatedAt ?? e.createdAt }, { onSuccess: (r) => { setCancelling(""); snack((r as { invite?: string | null } | null)?.invite === "stale" ? `${e.title} cancelled. Google invite didn't cancel; use Send again.` : `${e.title} cancelled`); }, onError: (err) => snack(err.message) })} />
                ) : confirm !== e.id ? (
                  <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {(e.invite === "stale" || (!e.cancelledAt && e.invite === "failed" && connected)) && <button type="button" className="m3-btn m3-btn-tonal" aria-label={`Send invite for ${e.title} again`} disabled={resend.isPending}
                      onClick={() => resend.mutate({ id: e.id }, { onSuccess: () => snack(e.cancelledAt ? "Cancellation sent to Google" : "Google Calendar updated"), onError: (err) => snack(err.message) })}>Send again</button>}
                    {!e.cancelledAt && e.canManage && <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Edit ${e.title}`} onClick={() => setEditingId(e.id)}>Edit</button>}
                    {!e.cancelledAt && e.canManage && <button type="button" className="m3-btn m3-btn-outlined" aria-label={`Cancel ${e.title}`} onClick={() => { setConfirm(""); setCancelling(e.id); }}>Cancel event</button>}
                    {e.invite !== "orphaned" && <button type="button" className="m3-btn m3-btn-text" aria-label={`Delete ${e.title}`} onClick={() => setConfirm(e.id)}>Delete</button>}
                  </div>
                ) : <Confirm text="Delete it? It disappears without a notification. Cancel tells people." busy={del.isPending} onKeep={() => setConfirm("")}
                  onDelete={() => del.mutate({ action: "delete", id: e.id }, { onSuccess: () => { setConfirm(""); snack(`${e.title} deleted`); }, onError: (err) => snack(err.message) })} />}
              </div>
            );
          })}
      </section>
    </div>
    {editing && <EditEvent event={editing} onClose={() => setEditingId(null)} />}
    </div>
  );
}

// "HH:MM" strings: an end that isn't after the start (same day).
const endBefore = (start: string, end: string) => !!start && !!end && end <= start;

const IST_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// Edit an event (canvas: Publish › Edit event). People going, and the Google invite, get the update.
function EditEvent({ event, onClose }: { event: AdminEvent; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useEditEvent();
  const snack = useSnack();
  const today = todayIST();
  const [f, setF] = useState({ title: event.title, date: istDay(event.startsAt), time: IST_TIME.format(new Date(event.startsAt)), end: event.endsAt ? IST_TIME.format(new Date(event.endsAt)) : "", place: event.location, cat: event.category as string, body: event.body });
  const bad = !!f.date && f.date < today;
  const endBad = endBefore(f.time, f.end);
  const cant = !f.title.trim() || !f.date || bad || !f.time || endBad || !f.place.trim() || save.isPending;
  const submit = () => save.mutate({ action: "update", id: event.id, expectedUpdatedAt: event.updatedAt ?? event.createdAt, title: f.title.trim(), category: f.cat, startsAt: `${f.date}T${f.time}`, ...(f.end ? { endsAt: `${f.date}T${f.end}` } : {}), body: f.body.trim(), location: f.place.trim() }, {
    onSuccess: (r) => { snack((r as { invite?: string | null } | null)?.invite === "stale" ? "Saved. The Google invite didn't update; use Send again." : "Saved. People going were told."); onClose(); },
    onError: (e) => { snack(e.message); qc.invalidateQueries({ queryKey: ["events"] }); },
  });
  return (
    <Sheet open onClose={onClose} label="Edit event">
      <h2 className="m3-title" style={{ fontSize: 22, lineHeight: "28px" }}>Edit event</h2>
      <div className="m3a-fcol"><label htmlFor="ed-t" className="m3a-lbl">Title</label><input id="ed-t" className="m3a-field" maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <div className="m3a-fcol" style={{ flex: "1 1 160px" }}><label htmlFor="ed-d" className="m3a-lbl">Date</label><input id="ed-d" type="date" className="m3a-field" min={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="m3a-fcol" style={{ flex: "1 1 120px" }}><label htmlFor="ed-tm" className="m3a-lbl">Starts (IST)</label><input id="ed-tm" type="time" className="m3a-field" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
        <div className="m3a-fcol" style={{ flex: "1 1 120px" }}><label htmlFor="ed-en" className="m3a-lbl">Ends (optional)</label><input id="ed-en" type="time" className="m3a-field" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
      </div>
      {endBad && <p role="alert" className="m3a-alert">End it after it starts, on the same day.</p>}
      <div className="m3a-fcol"><label htmlFor="ed-p" className="m3a-lbl">Place</label><input id="ed-p" className="m3a-field" maxLength={80} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></div>
      <CategoryPicker value={f.cat} onPick={(cat) => setF({ ...f, cat })} labelId="ed-cat-q" />
      <div className="m3a-fcol"><label htmlFor="ed-b" className="m3a-lbl">Details (optional)</label><textarea id="ed-b" className="m3a-field" maxLength={500} style={{ height: 96, padding: "12px 14px", lineHeight: "22px", resize: "vertical" }} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></div>
      {bad && <p role="alert" className="m3a-alert">Pick today or a later date.</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Cancel</button>
        <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={submit}>Save</button>
      </div>
    </Sheet>
  );
}
