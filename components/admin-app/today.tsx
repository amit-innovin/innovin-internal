"use client";
// Admin › Today (board: AdminToday). Needs you: one card per thing to decide, handled right on the
// card (held 5 s with Undo), or snoozed with Later until 9 am tomorrow. Team today: who's where,
// live, with Nudge for anyone not in. Tea & snacks at a glance. Phones (no board): one column.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { Avatar } from "@/components/m3";
import { showUndoToast } from "@/components/m3/undo-toast";
import { useHeldSend } from "@/lib/actions";
import { firstName, parseShow, rosterCounts, rosterList, shortDeals, sortNeeds, waitedLong, waitLabel, type NeedKind, type RosterShow } from "@/lib/admin-today";
import type { NeedAct, NeedsYou } from "@/lib/admin-queue";
import { readError, send } from "@/lib/fetcher";
import type { HeldRequest } from "@/lib/held";
import { timeOfDayIST } from "@/lib/pace";
import { useAdminDevices, useAdminOverview, useSnacks, useTea, type AdminData, type AdminDevices, type PersonRow, type Snacks } from "@/lib/queries";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "./inbox";
import { useAdminActor } from "./shell";
import { Loading, PageHead, dayLabel, fmtTime, hm, timeAMPM, todayIST } from "./ui";

const ICON: Record<NeedKind, [string, string]> = {
  speak: ["💬", "#24222F"], leave: ["🌴", "#EBDCFF"], fix: ["🗓️", "#FFDDB0"], claims: ["🧾", "#CDEBD6"], reported: ["🚩", "#FFDAD6"],
  snack: ["🥟", "#FFF1C2"], device: ["📱", "#CAE6FF"], announcement: ["📣", "#CAE6FF"], feedback: ["👍", "#CDEBD6"], wifi: ["📶", "#CAE6FF"], invite: ["📅", "#FFDAD6"],
};

// A card's action. Everything except Later and Remove post is held 5 s with Undo.
type Op =
  | { op: "speak"; card: string; id: string; status: "in_progress" | "resolved" }
  | { op: "leave"; card: string; id: string; approve: boolean; note: string; first: string }
  | { op: "fix"; card: string; id: string; approve: boolean; note: string; first: string }
  | { op: "keep"; card: string; id: string }
  | { op: "extend"; card: string }
  | { op: "ordered"; card: string }
  | { op: "remind"; card: string; id: string; first: string }
  | { op: "planned"; card: string; id: string }
  | { op: "wifi"; card: string; ids: string[]; fixed: boolean; names: string }
  | { op: "nudge"; card: string; email?: string; first?: string; n?: number };

function request(o: Op): HeldRequest {
  switch (o.op) {
    case "speak": return { url: "/api/grievances", method: "PATCH", json: { id: o.id, status: o.status } };
    case "leave": return { url: "/api/away", method: "PATCH", json: o.approve ? { id: o.id, status: "approved" } : { id: o.id, status: "rejected", note: o.note } };
    case "fix": return { url: "/api/admin/fixes", method: "POST", json: { id: o.id, action: o.approve ? "approve" : "decline", note: o.note } };
    case "keep": return { url: "/api/admin/reported", method: "DELETE", json: { id: o.id } };
    case "extend": return { url: "/api/admin/snack-times", method: "POST", json: { minutes: 30 } };
    case "ordered": return { url: "/api/snacks", method: "PATCH", json: { action: "order-placed" } };
    case "remind": return { url: "/api/admin/devices", method: "POST", json: { action: "remind", id: o.id, what: "return" } };
    case "planned": return { url: "/api/feedback", method: "PATCH", json: { id: o.id, status: "planned" } };
    case "wifi": return { url: "/api/admin/wifi", method: "PATCH", json: { ids: o.ids, status: o.fixed ? "fixed" : "ack" } };
    case "nudge": return { url: "/api/admin/nudge-checkin", method: "POST", json: o.email ? { email: o.email } : {} };
  }
}
function message(o: Op): string {
  switch (o.op) {
    case "speak": return o.status === "in_progress" ? "Status set to In progress. The sender sees it when this closes." : "Status set to Resolved. The sender sees it when this closes.";
    case "leave": return o.approve ? `Approving ${o.first}’s leave…` : o.note ? `Rejecting ${o.first}’s leave with your reason…` : `Rejecting ${o.first}’s leave…`;
    case "fix": return o.approve ? `Approving ${o.first}’s fix…` : `Declining ${o.first}’s fix with your note…`;
    case "keep": return "Keeping the post · its reports are cleared";
    case "extend": return "Extending the order by 30 min…";
    case "ordered": return "Marking ordered · group deals settle…";
    case "remind": return `Reminding ${o.first} to return it…`;
    case "planned": return "Marking Planned · the author and everyone who backed it see it";
    case "wifi": return o.fixed ? `Marking fixed… ${o.names} see${o.names.includes(" and ") ? "" : "s"} Fixed` : `Acknowledging… ${o.names} see${o.names.includes(" and ") ? "" : "s"} Acknowledged`;
    case "nudge": return o.email ? `Nudging ${o.first} to mark attendance…` : `Nudging ${o.n} ${o.n === 1 ? "person" : "people"}…`;
  }
}
// Caches each action changes, refreshed once it has gone through.
const ALSO: Partial<Record<Op["op"], string[][]>> = {
  speak: [["admin", "grievances"]], leave: [["admin", "review"], ["admin", "team"]], fix: [["admin", "review"], ["admin", "team"]],
  keep: [["admin", "reported"]], extend: [["snacks"]], ordered: [["snacks"]], remind: [["admin", "devices"]], planned: [["feedback"]], wifi: [["admin", "wifi"]], nudge: [["notifications"]],
};

// A card the page shows: the server's, or one built here (snack order, devices).
type Card = NeedsYou & { local?: { snack?: "deal" | "order"; device?: { id: string; first: string; reminded: boolean } } };

function pageCards(snacks: Snacks | undefined, devices: AdminDevices | undefined): Card[] {
  const cards: Card[] = [];
  if (snacks && snacks.shelf.some((x) => !x.offToday) && !snacks.today.ordered) {
    const picks = (snacks.today.picks ?? []).reduce((n, p) => n + p.count, 0);
    if (snacks.today.open) {
      for (const d of shortDeals(snacks.shelf)) {
        cards.push({ id: `deal:${d.id}`, kind: "snack", urgent: false, href: "/admin/office?tab=shelf", since: null,
          title: `${d.name} needs ${d.missing} more ${d.missing === 1 ? "pick" : "picks"} by ${hm(snacks.today.orderAt)}`,
          sub: `Group deal · ${d.joined ?? 0} of ${d.min} · ${picks} ${picks === 1 ? "pick" : "picks"} in total`, local: { snack: "deal" } });
      }
    } else if (picks > 0) {
      cards.push({ id: "order", kind: "snack", urgent: true, href: "/admin/office?tab=shelf", since: null,
        title: `Place today’s snack order · ${picks} ${picks === 1 ? "pick" : "picks"}`, sub: `Picks closed at ${hm(snacks.today.orderAt)}`, local: { snack: "order" } });
    }
  }
  for (const d of devices?.devices ?? []) {
    if (d.kind !== "company" || d.status === "retired") continue;
    if (d.holder?.overdue) {
      cards.push({ id: `device:${d.id}`, kind: "device", urgent: false, href: "/admin/devices", since: d.holder.since,
        title: `${d.name} out over a day · with ${d.holder.name}`, sub: `Taken ${dayLabel(d.holder.since.slice(0, 10))} ${timeAMPM(d.holder.since)}`,
        local: { device: { id: d.id, first: firstName(d.holder.name), reminded: d.remindedToday.return } } });
    }
    if (d.status === "damaged" || d.status === "lost") {
      cards.push({ id: `device-st:${d.id}`, kind: "device", urgent: d.status === "lost", href: "/admin/devices", since: null,
        title: `${d.name} ${d.status === "lost" ? "marked lost" : "reported damaged"}`, sub: d.note || "" });
    }
  }
  return cards;
}

export function TodayPage() {
  const overview = useAdminOverview(true);
  const snacks = useSnacks();
  const tea = useTea();
  const devices = useAdminDevices();
  const actor = useAdminActor();
  const qc = useQueryClient();
  const today = todayIST();
  const head = (line?: string) => (
    <PageHead title={`Good ${timeOfDayIST(new Date())}, ${(actor.name || "there").split(/\s+/)[0]}`}
      eyebrow={dayLabel(today, { weekday: "long", day: "numeric", month: "long" }).toUpperCase()}
      action={line ? <span className="at-headline">{line}</span> : undefined} />
  );

  // Cards acted on: gone (sliding out) or moved to In progress, until the server agrees.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<Set<string>>(new Set());
  const [nudged, setNudged] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<{ card: string; text: string } | null>(null);
  const [confirm, setConfirm] = useState<{ card: string; id: string; author: string } | null>(null);
  const edit = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string, on: boolean) =>
    set((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  // The page stays open and live: a new day starts clean (yesterday's Nudged no longer applies).
  const [day, setDay] = useState(today);
  if (day !== today) {
    setDay(today);
    setGone(new Set());
    setProgress(new Set());
    setNudged(new Set());
  }

  const refresh = (o: Op) => {
    for (const queryKey of [["admin", "overview"], ...(ALSO[o.op] ?? [])]) void qc.invalidateQueries({ queryKey });
  };
  const undoLocal = (o: Op) => {
    if (o.op === "speak" && o.status === "in_progress") edit(setProgress, o.card, false);
    else if (o.op === "nudge") edit(setNudged, o.card, false);
    else edit(setGone, o.card, false);
  };
  const act = useHeldSend<Op>({
    feature: "admin_today",
    key: (o) => `today:${o.card}`,
    request,
    message,
    onSent: refresh,
    onUndo: undoLocal,
    onFailed: undoLocal,
  });
  const run = (o: Op) => {
    setNote(null);
    if (o.op === "speak" && o.status === "in_progress") edit(setProgress, o.card, true);
    else if (o.op === "nudge") edit(setNudged, o.card, true);
    else edit(setGone, o.card, true);
    act(o);
  };

  // Later: instant, with Undo.
  const later = async (card: string) => {
    setNote(null);
    edit(setGone, card, true);
    const res = await send("/api/admin/snooze", { method: "POST", json: { id: card } });
    if (!res.ok) { edit(setGone, card, false); toast.error(await readError(res)); return; }
    void qc.invalidateQueries({ queryKey: ["admin", "overview"] });
    showUndoToast({
      text: "Snoozed until tomorrow 9 am",
      onUndo: async () => {
        const back = await send("/api/admin/snooze", { method: "DELETE", json: { id: card } });
        if (!back.ok) { toast.error(await readError(back)); return; }
        edit(setGone, card, false);
        void qc.invalidateQueries({ queryKey: ["admin", "overview"] });
      },
    });
  };
  // Remove post: confirmed in a dialog, no Undo.
  const removePost = async (c: { card: string; id: string }) => {
    setConfirm(null);
    edit(setGone, c.card, true);
    const res = await send("/api/notices", { method: "DELETE", json: { id: c.id } });
    if (!res.ok) { edit(setGone, c.card, false); toast.error(await readError(res)); return; }
    toast("Post removed from the Feed");
    for (const queryKey of [["admin", "overview"], ["admin", "reported"], ["feed"]]) void qc.invalidateQueries({ queryKey });
  };

  const now = Date.now();
  const data = overview.data;
  // Once the server no longer has a card we hid, forget it, so a later card with the same id
  // (the next snack order, a new Wi-Fi report in that area) shows.
  useEffect(() => {
    if (!data) return;
    const present = new Set([...data.needsYou, ...pageCards(snacks.data, devices.data)].map((c) => c.id));
    setGone((s) => {
      const kept = new Set([...s].filter((id) => present.has(id)));
      return kept.size === s.size ? s : kept;
    });
  }, [data, snacks.data, devices.data]);
  const cards = useMemo(() => {
    if (!data) return [];
    const snoozed = new Set(data.snoozed ?? []);
    const all: Card[] = [...data.needsYou, ...pageCards(data.dayOff ? undefined : snacks.data, devices.data).filter((c) => !snoozed.has(c.id))];
    return sortNeeds(all).filter((c) => !gone.has(c.id));
  }, [data, snacks.data, devices.data, gone]);

  if (!data) return <>{head()}<Loading what="today" error={overview.error} onRetry={() => overview.refetch()} /></>;

  return (
    <div className="at-page">
      {head(cards.length ? "Most act right here. “Later” brings it back tomorrow." : undefined)}
      <div className="at-cols">
        <section className="at-needs" aria-label="Needs you">
          <div className="at-sech">
            <h2 id="at-needs-h">Needs you {cards.length > 0 && <span className="at-n">{cards.length}</span>}</h2>
            <Link href="/admin/review?from=today" className="at-btn at-btn-dark">Review one by one ›</Link>
          </div>
          {cards.map((c) => (
            <NeedCard key={c.id} c={c} now={now} inProgress={progress.has(c.id)} note={note?.card === c.id ? note.text : null}
              onNote={(text) => setNote(text === null ? null : { card: c.id, text })} run={run} later={() => void later(c.id)}
              askRemove={(id, author) => setConfirm({ card: c.id, id, author })} />
          ))}
          {cards.length === 0 && (
            <div className="at-card at-clear" role="status">
              <span aria-hidden="true" className="at-clear-icon">🎉</span>
              <b>Nothing needs you right now</b>
              <span className="m3-small">Snoozed items come back tomorrow morning.</span>
            </div>
          )}
        </section>
        <div className="at-side">
          <TeamToday data={data} nudged={nudged} run={run} />
          <TeaSnacks data={data} snacks={snacks.data} teaTimes={tea.data?.times} />
        </div>
      </div>
      {confirm && (
        <ConfirmDialog title="Remove this post from the Feed?" confirm="Remove post" onCancel={() => setConfirm(null)} onConfirm={() => void removePost(confirm)}
          body={`${confirm.author}’s post disappears for everyone. The people who reported it aren’t told who decided. This can’t be undone.`} />
      )}
    </div>
  );
}

function NeedCard({ c, now, inProgress, note, onNote, run, later, askRemove }: {
  c: Card; now: number; inProgress: boolean; note: string | null; onNote: (text: string | null) => void;
  run: (o: Op) => void; later: () => void; askRemove: (id: string, author: string) => void;
}) {
  const [icon, bg] = ICON[c.kind];
  const wait = c.since ? `waiting ${waitLabel(c.since, now)}` : c.urgent ? "now" : "";
  const red = c.urgent || (!!c.since && waitedLong(c.since, now));
  const a: NeedAct | undefined = c.act;
  const title = a?.type === "speak" && inProgress && a.status === "open" ? "Urgent Speak up message · In progress" : c.title;
  const noteFor = a?.type === "leave" ? { label: `Reason ${a.first} sees (optional)`, ph: "For example: Year-end release week, can you move it?", required: false }
    : a?.type === "fix" ? { label: `Note ${a.first} sees (required)`, ph: "For example: Zoho shows you absent that day", required: true } : null;
  const noteId = `at-note-${c.id}`;

  const acts: React.ReactNode[] = [];
  const btn = (label: string, kind: "fill" | "line" | "danger-line" | "danger" | "text", onClick: () => void, disabled = false) => (
    <button key={label} type="button" className={`at-btn at-btn-${kind}`} onClick={onClick} disabled={disabled}>{label}</button>
  );
  const link = (label: string) => <Link key={label} href={c.href} className="at-btn at-btn-fill">{label} ›</Link>;

  if (a?.type === "speak") {
    acts.push(link("Open in Speak up"));
    acts.push(a.status === "open" && !inProgress
      ? btn("Mark in progress", "line", () => run({ op: "speak", card: c.id, id: a.id, status: "in_progress" }))
      : btn("Mark resolved", "line", () => run({ op: "speak", card: c.id, id: a.id, status: "resolved" })));
  } else if ((a?.type === "leave" || a?.type === "fix") && noteFor) {
    const op = a.type;
    if (note !== null) {
      const ready = !noteFor.required || note.trim().length > 0;
      acts.push(btn(op === "leave" ? "Reject and send" : "Decline and send", "danger", () => run({ op, card: c.id, id: a.id, approve: false, note: note.trim(), first: a.first }), !ready));
      acts.push(btn("Cancel", "text", () => onNote(null)));
    } else {
      acts.push(btn(op === "leave" ? "Approve" : "Approve fix", "fill", () => run({ op, card: c.id, id: a.id, approve: true, note: "", first: a.first })));
      acts.push(btn(op === "leave" ? "Reject…" : "Decline…", "danger-line", () => onNote("")));
    }
  } else if (a?.type === "reported") {
    acts.push(btn("Keep", "line", () => run({ op: "keep", card: c.id, id: a.id })));
    acts.push(btn("Remove post", "danger-line", () => askRemove(a.id, a.author)));
  } else if (a?.type === "feedback") {
    acts.push(btn("Mark planned", "line", () => run({ op: "planned", card: c.id, id: a.id })));
  } else if (a?.type === "wifi") {
    acts.push(btn("Acknowledge", "line", () => run({ op: "wifi", card: c.id, ids: a.ids, fixed: false, names: a.names })));
    acts.push(btn("Mark fixed", "fill", () => run({ op: "wifi", card: c.id, ids: a.ids, fixed: true, names: a.names })));
  } else if (c.local?.snack === "deal") {
    acts.push(btn("Extend order by 30 min", "line", () => run({ op: "extend", card: c.id })));
    acts.push(btn("Mark ordered", "fill", () => run({ op: "ordered", card: c.id })));
  } else if (c.local?.snack === "order") {
    acts.push(btn("Mark ordered", "fill", () => run({ op: "ordered", card: c.id })));
  } else if (c.local?.device) {
    const d = c.local.device;
    acts.push(d.reminded ? btn(`Reminded ${d.first} today`, "line", () => {}, true) : btn(`Remind ${d.first}`, "line", () => run({ op: "remind", card: c.id, id: d.id, first: d.first })));
  } else {
    const label = c.kind === "claims" ? "Review claims" : c.kind === "announcement" ? "Open in Publish" : c.kind === "invite" ? "Open in Publish" : c.kind === "speak" ? "Open Speak up" : c.kind === "device" ? "Open Devices" : "Open";
    acts.push(link(label));
  }

  return (
    <article className="at-need" data-urgent={c.urgent || undefined} aria-label={title}>
      <div className="at-need-top">
        <span className="at-need-icon" aria-hidden="true" style={{ background: bg }}>{icon}</span>
        <span className="at-need-text"><b>{title}</b>{c.sub && <span>{c.sub}</span>}</span>
        {wait && <span className="at-wait" data-red={red || undefined}>{wait}</span>}
      </div>
      {note !== null && noteFor && (
        <div className="at-note">
          <label htmlFor={noteId}>{noteFor.label}</label>
          <input id={noteId} autoFocus value={note} maxLength={200} placeholder={noteFor.ph} onChange={(e) => onNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") onNote(null); }} />
        </div>
      )}
      <div className="at-acts">
        {acts}
        <span className="at-grow" />
        <button type="button" className="at-btn at-btn-text at-later" onClick={later} aria-label={`Later: ${title}`}>Later</button>
      </div>
    </article>
  );
}

const DOT: Record<RosterShow, string> = { all: "", office: "#2E7D4F", remote: "#6BA2C8", leave: "#E7A33E", out: "#C1C7CE" };
const SHOW_LABEL: Record<RosterShow, string> = { all: "All", office: "In office", remote: "Remote", leave: "On leave", out: "Not in" };

function detail(p: PersonRow, nudgedNow: boolean) {
  if (p.today === "office" || p.today === "remote") {
    return p.today === "office" ? "Office" : "Remote"; // No check-in times in the app, admins included (owner decision, 30 Dec 2026).
  }
  if (p.today === "leave") return `${p.leaveType ? p.leaveType.toUpperCase() : "Leave"} · ${p.leaveStatus === "pending" ? "Pending" : "Approved"}`;
  const usual = p.schedule === "Not set" ? "Schedule not set" : p.exempt ? p.schedule : `Usually ${p.schedule}`;
  return `${usual}${p.checkinNudged || nudgedNow ? " · Nudged today" : ""}`;
}

function TeamToday({ data, nudged, run }: { data: AdminData; nudged: Set<string>; run: (o: Op) => void }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const show = parseShow(params.get("show"));
  const people = data.people.filter((p) => !p.left);
  const counts = rosterCounts(people);
  const list = rosterList(people, show);
  const pick = (s: RosterShow) => {
    const qp = new URLSearchParams(params.toString());
    if (s === "all") qp.delete("show"); else qp.set("show", s);
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  // Arrivals since the last refresh slide in.
  const seen = useRef<Set<string> | null>(null);
  const marked = people.filter((p) => p.today === "office" || p.today === "remote").map((p) => p.email);
  const fresh = seen.current ? new Set(marked.filter((e) => !seen.current!.has(e))) : new Set<string>();
  useEffect(() => { seen.current = new Set(marked); });

  const allNudged = nudged.has("nudge:all");
  const waiting = people.filter((p) => p.today === null && !p.checkinNudged && !nudged.has(`nudge:${p.email}`));
  return (
    <section className="at-team" aria-label="Team today">
      <div className="at-sech">
        <h2 id="at-team-h">Team today <span className="at-live"><span aria-hidden="true" />Live</span></h2>
        <Link href="/admin/people" className="at-link">Month grid ›</Link>
      </div>
      <div className="at-card">
        <div className="at-chips" role="group" aria-label="Show">
          {(["all", "office", "remote", "leave", "out"] as RosterShow[]).map((s) => (
            <button key={s} type="button" className="at-chip" aria-pressed={show === s} onClick={() => pick(s)}>{SHOW_LABEL[s]} {counts[s]}</button>
          ))}
        </div>
        <ul className="at-roster">
          {list.map((p) => {
            const state: RosterShow = p.today ?? "out";
            const card = `nudge:${p.email}`;
            const nudgedNow = nudged.has(card) || allNudged;
            const done = p.checkinNudged || nudgedNow;
            return (
              <li key={p.email} className="at-person" data-arrived={fresh.has(p.email) || undefined}>
                <Link href={`/admin/people?person=${encodeURIComponent(p.email)}`} className="at-person-main">
                  <span className="at-av"><Avatar name={p.name} pic={p.pic} size={32} /><span className="at-dot" style={{ background: DOT[state] }} aria-hidden="true" /></span>
                  <span className="at-person-text"><b>{p.name}</b><span>{detail(p, nudgedNow)}</span></span>
                  <span className="at-month">{p.exempt ? "Exempt" : p.monthTarget !== null ? `${p.monthOfficeDays} of ${p.monthTarget}` : `${p.monthOfficeDays} d`}</span>
                </Link>
                {state === "out" && !data.dayOff && (
                  <button type="button" className="at-btn at-btn-nudge" aria-pressed={done} disabled={done}
                    onClick={() => run({ op: "nudge", card, email: p.email, first: firstName(p.name) })} aria-label={done ? `${p.name} nudged` : `Nudge ${p.name}`}>
                    {done ? "Nudged" : "Nudge"}
                  </button>
                )}
              </li>
            );
          })}
          {list.length === 0 && <li className="at-empty m3-small">No one here right now.</li>}
        </ul>
        {data.dayOff && <span className="m3-small">No reminders today: {data.dayOff}.</span>}
        {!data.dayOff && (show === "all" || show === "out") && counts.out > 0 && (
          waiting.length > 0 && !allNudged
            ? <button type="button" className="at-btn at-btn-fill at-nudge-all" onClick={() => run({ op: "nudge", card: "nudge:all", n: waiting.length })}>Nudge all not in ({waiting.length})</button>
            : <span className="at-btn at-btn-muted at-nudge-all">Everyone not in was nudged</span>
        )}
      </div>
    </section>
  );
}

function TeaSnacks({ data, snacks, teaTimes }: { data: AdminData; snacks: Snacks | undefined; teaTimes?: { am: string; pm: string } }) {
  const [names, setNames] = useState(false);
  const t = data.tea;
  const picks = snacks?.today.picks ?? [];
  const total = picks.reduce((n, p) => n + (snacks?.today.ordered ? p.final : p.count), 0);
  const deal = snacks ? shortDeals(snacks.shelf)[0] ?? snacks.shelf.find((x) => x.min && !x.offToday) : undefined;
  return (
    <section className="at-card at-tea" aria-label="Tea and snacks">
      <div className="at-sech-in"><b id="at-tea-h">Tea &amp; snacks</b><Link href="/admin/office" className="at-link">Office settings ›</Link></div>
      <span className="at-tea-line">
        ☕ {fmtTime(t.at)} tea · {t.count} going so far · answers close {fmtTime(t.closesAt)}
        {t.count > 0 && <button type="button" className="at-btn at-btn-text at-names" aria-expanded={names} aria-controls="at-tea-names" onClick={() => setNames(!names)}>{names ? "Hide names" : "Show names"}</button>}
      </span>
      {names && t.count > 0 && <span id="at-tea-names" className="m3-small">{t.names.join(", ")}</span>}
      {t.round === "am" && teaTimes && <span className="m3-small">Afternoon tea at {fmtTime(teaTimes.pm)}</span>}
      {snacks && (
        <span className="at-tea-line">
          🥟 {snacks.today.ordered ? "Snacks ordered" : `Snack order at ${fmtTime(snacks.today.orderAt)}`} · {total} {total === 1 ? "pick" : "picks"}
          {deal ? ` · ${deal.name} ${deal.joined ?? 0} of ${deal.min}` : ""}
        </span>
      )}
    </section>
  );
}
