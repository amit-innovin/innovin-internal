"use client";
// Admin › Today: prioritized Admin dashboard mirroring Member Today's clarity:
// 1) Needs you (urgent/actionable items first)
// 2) Attendance KPI strip (In office · Remote · On leave · Not checked in)
// 3) Live Team Roster (with check-in times, status, mode, source, leave details -> links to People)
// 4) Tea & Snacks + Quick operations
import { snackNeed } from "@/lib/snack-need";
import { timeOfDayIST } from "@/lib/pace";
import { useAdminActor } from "./shell";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useHeldSend } from "@/lib/actions";
import { LIVE_MS, live } from "@/lib/live";
import {
  BellRing, Building2, CalendarOff, CalendarX, CheckCircle2, ChevronRight, Clock, Coffee,
  CalendarClock, Cookie, Flag, Laptop, Megaphone, Palmtree, Receipt, ShieldCheck, Smartphone, Wifi, type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/m3";
import {
  useAdminClaims, useAdminDevices, useAdminOverview, useNudgeCheckin, useSnacks, useSnackWrite, useTea, type AdminData, type PersonRow,
} from "@/lib/queries";
import { Chips, Loading, PageHead, dayLabel, fmtTime, hm, todayIST, useSnack } from "./ui";

type Need = { id: string; title: string; sub?: string; href: string; urgent: boolean; icon: LucideIcon; tone: [string, string]; fix?: { requestId: string; first: string } };
type FixVars = { requestId: string; first: string; action: "approve" | "decline"; note?: string };
const KIND: Record<AdminData["needsYou"][number]["kind"], [LucideIcon, [string, string]]> = {
  speak: [ShieldCheck, ["#D3E5F5", "#0C1D29"]],
  leave: [Palmtree, ["#EBDCFF", "#20142F"]],
  reported: [Flag, ["#FFDAD6", "#410002"]],
  announcement: [Megaphone, ["#FFDDB0", "#4A2800"]],
  wifi: [Wifi, ["#E5E8EE", "#41474D"]],
  invite: [CalendarX, ["#FFDAD6", "#410002"]],
  fix: [CalendarClock, ["#FFDDB0", "#4A2800"]],
};

type RosterFilter = "all" | "office" | "remote" | "leave" | "out";

function statusCopy(p: PersonRow) {
  if (p.today === "office" || p.today === "remote") {
    const mode = p.today === "office" ? "In office" : "Remote";
    return { badge: mode, detail: p.today === "office" ? "Office · marked" : "Remote" };
  }
  if (p.today === "leave") {
    const what = p.leaveType ? p.leaveType.toUpperCase() : "Leave";
    const st = p.leaveStatus === "pending" ? "Pending" : "Approved";
    return { badge: "On leave", detail: `${what} · ${st}` };
  }
  const sched = p.schedule === "Not set" ? "Schedule not set" : p.schedule;
  return { badge: "Not checked in", detail: p.checkinNudged ? `${sched} · Nudged today` : sched };
}

function RosterList({ people }: { people: PersonRow[] }) {
  if (people.length === 0) {
    return (
      <div style={{ padding: "14px 18px", color: "var(--m3-on-surface-variant)" }}>
        <span className="m3-small">No one in this view right now.</span>
      </div>
    );
  }
  return (
    <div className="m3a-roster">
      {people.map((p) => {
        const info = statusCopy(p);
        const pillStyle = p.today === "office"
          ? { background: "#CDEBD6", color: "#0B3D1F" }
          : p.today === "remote"
            ? { background: "#D3E5F5", color: "#0C1D29" }
            : p.today === "leave"
              ? { background: "#EBDCFF", color: "#20142F" }
              : { background: "#EBEEF4", color: "#41474D" };
        const monthProgress = p.exempt
          ? `${p.monthOfficeDays}d · Exempt`
          : p.monthTarget !== null
            ? `${p.monthOfficeDays} of ${p.monthTarget} days`
            : `${p.monthOfficeDays}d`;
        return (
          <Link key={p.email} href={`/admin/people?person=${encodeURIComponent(p.email)}`} className="m3a-roster-row">
            <Avatar name={p.name} size={40} />
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <span style={{ fontWeight: 600 }}>{p.name}</span>
                {p.role === "admin" && <span className="m3a-tag" style={{ height: 20, padding: "0 7px", fontSize: 11, background: "#EEF4FA", color: "#006493" }}>Admin</span>}
              </div>
              <span className="m3-small" style={{ overflowWrap: "anywhere" }}>{info.detail}</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2, flexShrink: 0 }}>
              <span className="m3a-tag" style={pillStyle}>{info.badge}</span>
              <span className="m3-small" style={{ fontSize: 11 }}>{monthProgress}</span>
            </div>
            <ChevronRight size={18} color="var(--m3-on-surface-variant)" aria-hidden="true" style={{ flex: "none" }} />
          </Link>
        );
      })}
    </div>
  );
}

export function TodayPage() {
  // Needs you and Team today stay current while the page is open (paused when hidden).
  const overview = useAdminOverview(live(LIVE_MS.adminQueue));
  const snacks = useSnacks();
  const devices = useAdminDevices();
  const claims = useAdminClaims();
  const tea = useTea();
  const order = useSnackWrite<{ action: "order-placed" | "order-undo" }>("PATCH");
  const nudgeCheckin = useNudgeCheckin();
  const snack = useSnack();
  const [names, setNames] = useState(false);
  const [filter, setFilter] = useState<RosterFilter>("all");
  const [declining, setDeclining] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const qc = useQueryClient();
  // Held 5 s with Undo; the item leaves the list straight away and comes back if the send fails or is undone.
  const decideFix = useHeldSend<FixVars, AdminData>({
    feature: "admin_today",
    key: (v) => `fix-${v.requestId}`,
    request: (v) => ({ url: "/api/admin/fixes", method: "POST", json: { id: v.requestId, action: v.action, ...(v.action === "decline" && { note: v.note }) } }),
    message: (v) => v.action === "approve" ? `Approving ${v.first}'s fix…` : `Declining ${v.first}'s fix with your note…`,
    queryKey: ["admin", "overview"],
    apply: (d, v) => d && { ...d, needsYou: d.needsYou.filter((n) => n.fix?.requestId !== v.requestId) },
    onSent: () => { void qc.invalidateQueries({ queryKey: ["admin"] }); },
  });

  const actor = useAdminActor();
  const today = todayIST();
  // Greets like member Home: the date above, "Good evening, Amit" as the title.
  const head = <PageHead title={`Good ${timeOfDayIST(new Date())}, ${(actor.name || "there").split(/\s+/)[0]}`} eyebrow={dayLabel(today, { weekday: "long", day: "numeric", month: "long" }).toUpperCase()} />;
  const data = overview.data;
  if (!data) return <>{head}<Loading what="today" error={overview.error} onRetry={() => overview.refetch()} /></>;

  const needs: Need[] = data.needsYou.map((n) => ({
    id: n.id,
    title: n.title,
    sub: n.sub || undefined,
    fix: n.fix,
    href: n.href,
    urgent: n.urgent,
    icon: KIND[n.kind][0],
    tone: KIND[n.kind][1],
  }));
  // Claims waiting for a decision (your own are another admin's to decide).
  const toReview = (claims.data ?? []).filter((c) => c.status === "submitted" && c.email.toLowerCase() !== actor.email.toLowerCase()).length;
  if (toReview) needs.push({ id: "claims", title: `${toReview} claim${toReview === 1 ? "" : "s"} to review`, href: "/admin/claims", urgent: false, icon: Receipt, tone: ["#CDEBD6", "#0B3D1F"] });
  // Devices: out for over a day, or reported damaged.
  for (const d of devices.data?.devices ?? []) {
    if (d.kind !== "company" || d.status === "retired") continue;
    if (d.holder?.overdue) needs.push({ id: `dev-out-${d.id}`, title: `${d.name} out over a day · with ${d.holder.name}`, href: "/admin/devices", urgent: false, icon: Smartphone, tone: ["#CAE6FF", "#001E30"] });
    if (d.status === "damaged" || d.status === "lost") needs.push({ id: `dev-st-${d.id}`, title: `${d.name} ${d.status === "lost" ? "marked lost" : "reported damaged"}`, href: "/admin/devices", urgent: d.status === "lost", icon: Smartphone, tone: ["#FFF3CC", "#5C4300"] });
  }
  const orderNeed = snacks.data ? snackNeed(snacks.data.today, snacks.data.shelf.length, hm) : null;
  if (orderNeed) needs.push({ id: "order", title: orderNeed.title, href: "/admin/office?tab=shelf", urgent: orderNeed.urgent, icon: Cookie, tone: ["#CDEBD6", "#0B3D1F"] });

  const t = data.tea;
  const nextPm = t.round === "am" && tea.data ? `Afternoon at ${fmtTime(tea.data.times.pm)} · ${tea.data.counts?.pm ?? 0} so far` : null;
  const active = data.people.filter((p) => !p.left);
  const inOffice = active.filter((p) => p.today === "office");
  const remote = active.filter((p) => p.today === "remote");
  const onLeave = active.filter((p) => p.today === "leave");
  const notMarked = active.filter((p) => p.today === null);
  const counts = data.counts ?? {
    active: active.length,
    office: inOffice.length,
    remote: remote.length,
    leave: onLeave.length,
    notMarked: notMarked.length,
    pendingLeaves: 0,
  };

  const groups: { key: Exclude<RosterFilter, "all">; label: string; dot: string; people: PersonRow[]; empty: string }[] = [
    { key: "office", label: "In office", dot: "#006493", people: inOffice, empty: "No one checked in at the office yet" },
    { key: "remote", label: "Remote", dot: "#2B6CB0", people: remote, empty: "No one working remotely yet" },
    { key: "leave", label: "On leave", dot: "#7D5BA6", people: onLeave, empty: "No one on leave today" },
    { key: "out", label: "Not checked in", dot: "#71787E", people: notMarked, empty: "Everyone is accounted for" },
  ];

  const pins: { key: Exclude<RosterFilter, "all">; label: string; color: string; count: number; sub: string; icon: LucideIcon }[] = [
    { key: "office", label: "In office", color: "var(--m3-primary)", count: counts.office, sub: "At the office", icon: Building2 },
    { key: "remote", label: "Remote", color: "#0C1D29", count: counts.remote, sub: "Working remotely", icon: Laptop },
    { key: "leave", label: "On leave", color: "var(--m3-tertiary)", count: counts.leave, sub: counts.pendingLeaves ? `${counts.pendingLeaves} pending approval` : "Approved & pending", icon: Palmtree },
    { key: "out", label: "Not checked in", color: "var(--m3-on-surface-variant)", count: counts.notMarked, sub: `of ${counts.active} active`, icon: Clock },
  ];

  const snackPicksTotal = snacks.data?.today.picks?.reduce((s, x) => s + x.count, 0) ?? 0;
  const pendingNudge = notMarked.filter((p) => !p.checkinNudged);
  const sendCheckinNudge = () =>
    nudgeCheckin.mutate(
      {},
      {
        onSuccess: (res) =>
          snack(
            res.nudged > 0
              ? `Nudged ${res.nudged} ${res.nudged === 1 ? "person" : "people"} who haven't checked in`
              : "Everyone not checked in was already nudged today",
          ),
        onError: (e) => snack(e.message),
      },
    );
  const nudgeControl = notMarked.length > 0 && (
    <button
      type="button"
      className={`m3-btn ${pendingNudge.length > 0 ? "m3-btn-tonal" : "m3-btn-outlined"}`}
      style={{ height: 32, padding: "0 12px", fontSize: 12, gap: 6 }}
      disabled={pendingNudge.length === 0 || nudgeCheckin.isPending}
      onClick={sendCheckinNudge}
    >
      <BellRing size={14} aria-hidden="true" />
      {nudgeCheckin.isPending ? "Nudging…" : pendingNudge.length > 0 ? `Nudge all (${pendingNudge.length})` : "Nudged all"}
    </button>
  );

  return (
    <>
      {head}

      {/* Priority 1: Action items that need admin attention */}
      <section aria-label="Needs you" className="td-sec">
        <div className="td-sech">
          <h2 style={{ color: "var(--m3-tertiary)" }}>Needs you</h2>
          <Link href="/admin/people?tab=leaves" className="m3-btn m3-btn-text" style={{ height: 34, padding: "0 10px" }}>Leaves &amp; directory</Link>
        </div>
        {needs.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
            {needs.map((n) => n.fix ? (
              <div key={n.id} data-fix className="td-card" style={{ gap: 10, border: "1px solid #E4E9F0" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span aria-hidden="true" className="m3-icon" style={{ background: n.tone[0], color: n.tone[1] }}><n.icon size={20} strokeWidth={1.9} /></span>
                  <span className="td-grow"><b>{n.title}</b>{n.sub && <span className="m3-small">{n.sub}</span>}</span>
                </div>
                {declining === n.fix.requestId ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <label className="m3-small" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      Note to {n.fix.first}
                      <textarea className="m3a-field" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} style={{ height: "auto", minHeight: 64, padding: "10px 14px", lineHeight: "20px" }} />
                    </label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button type="button" className="m3-btn m3-btn-filled" style={{ height: 36, padding: "0 14px", background: "var(--m3-error)" }} disabled={!note.trim()}
                        onClick={() => { decideFix({ requestId: n.fix!.requestId, first: n.fix!.first, action: "decline", note: note.trim() }); setDeclining(null); setNote(""); }}>Decline and send</button>
                      <button type="button" className="m3-btn m3-btn-text" style={{ height: 36, padding: "0 14px" }} onClick={() => { setDeclining(null); setNote(""); }}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="m3-btn m3-btn-filled" style={{ height: 36, padding: "0 14px" }}
                      onClick={() => decideFix({ requestId: n.fix!.requestId, first: n.fix!.first, action: "approve" })}>Approve fix</button>
                    <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 36, padding: "0 14px", color: "var(--m3-error)" }}
                      onClick={() => { setDeclining(n.fix!.requestId); setNote(""); }}>Decline…</button>
                  </div>
                )}
              </div>
            ) : (
              <Link key={n.id} href={n.href} className="td-card" style={{ flexDirection: "row", alignItems: "center", gap: 12, border: n.urgent ? "1.5px solid #F3B3AE" : "1px solid #E4E9F0" }}>
                <span aria-hidden="true" className="m3-icon" style={{ background: n.tone[0], color: n.tone[1] }}><n.icon size={20} strokeWidth={1.9} /></span>
                <span className="td-grow">
                  <b>{n.title}</b>
                  {n.urgent && <span className="m3-small" style={{ color: "var(--m3-error)", fontWeight: 600 }}>Marked urgent</span>}
                </span>
                <ChevronRight size={18} color="var(--m3-on-surface-variant)" aria-hidden="true" />
              </Link>
            ))}
          </div>
        ) : (
          <div className="td-card" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <span className="m3-icon m3-tone-success" aria-hidden="true"><CheckCircle2 size={20} /></span>
            <span className="td-grow"><b>Nothing needs you right now</b><span className="m3-small">All messages, leaves, and invites are up to date.</span></span>
          </div>
        )}
      </section>

      {/* Priority 2: Pinned attendance summary cards (tapping filters the roster below) */}
      <section aria-label="Attendance summary" className="td-sec">
        <div className="td-sech">
          <h2>Attendance snapshot</h2>
          <Link href="/admin/people" className="m3-btn m3-btn-text" style={{ height: 34, padding: "0 10px" }}>Full month grid</Link>
        </div>
        <div className="td-pins">
          {pins.map((pin) => {
            const pressed = filter === pin.key;
            return (
              <button key={pin.key} type="button" className="td-pin td-pin-btn" aria-pressed={pressed} onClick={() => setFilter(pressed ? "all" : pin.key)}>
                <span className="td-pinhd" style={{ color: pin.color }}><pin.icon size={16} strokeWidth={2.2} aria-hidden="true" />{pin.label}</span>
                <span className="td-big">{pin.count}</span>
                <span className="m3-small">{pin.sub}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Priority 3 & 4: Today roster (7fr) + Tea, snacks & operations (5fr) */}
      <div className="td-two">
        <section aria-label="Today in the office" className="td-sec">
          <div className="td-sech" style={{ flexWrap: "wrap" }}>
            <h2>Team today</h2>
            <span className="m3-small">{counts.office + counts.remote} checked in · {counts.leave} on leave</span>
          </div>
          <Chips label="Filter team today" value={filter} onPick={setFilter}
            options={[["all", `All ${counts.active}`], ["office", `In office ${counts.office}`], ["remote", `Remote ${counts.remote}`], ["leave", `On leave ${counts.leave}`], ["out", `Not in ${counts.notMarked}`]]} />
          <div className="m3a-card m3a-flush">
            {filter === "all" ? (
              groups.map((g, gi) => (
                <div key={g.key} className={gi > 0 ? "m3a-topline" : undefined}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "12px 18px", background: "#F8FAFD" }}>
                    <span className="m3-small" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700, color: "var(--m3-on-surface)" }}>
                      <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 5, background: g.dot }} />{g.label}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      {g.key === "out" && nudgeControl}
                      <span className="m3-small" style={{ fontWeight: 600 }}>{g.people.length}</span>
                    </div>
                  </div>
                  <div className="m3a-topline">
                    {g.people.length > 0 ? <RosterList people={g.people} /> : <p className="m3-small" style={{ margin: 0, padding: "12px 18px" }}>{g.empty}</p>}
                  </div>
                </div>
              ))
            ) : (
              <>
                {filter === "out" && notMarked.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "12px 18px", background: "#F8FAFD", borderBottom: "1px solid #EEF1F4" }}>
                    <span className="m3-small" style={{ fontWeight: 700, color: "var(--m3-on-surface)" }}>Not checked in · {notMarked.length}</span>
                    {nudgeControl}
                  </div>
                )}
                <RosterList people={groups.find((g) => g.key === filter)?.people ?? []} />
              </>
            )}
          </div>
        </section>

        <section aria-label="Operations" className="td-sec">
          <div className="td-sech">
            <h2>Tea &amp; office</h2>
            <Link href="/admin/office" className="m3-btn m3-btn-text" style={{ height: 34, padding: "0 10px" }}>Settings</Link>
          </div>
          <div className="td-card" style={{ gap: 14 }}>
            <div className="m3a-subcard" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span className="m3-icon" aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 16, background: "#EBDCFF", color: "#20142F" }}><Coffee size={16} strokeWidth={2} /></span>
                <span style={{ flex: 1, minWidth: 150, fontWeight: 600 }}>{t.round === "am" ? "Morning" : "Afternoon"} tea at {fmtTime(t.at)} · {t.count} going</span>
                {t.count > 0 && <button type="button" className="m3-btn m3-btn-text" style={{ height: 32, padding: "0 10px" }} aria-expanded={names} aria-controls="tea-names" onClick={() => setNames(!names)}>{names ? "Hide names" : "Show names"}</button>}
              </div>
              {names && t.count > 0 && <p id="tea-names" className="m3-body" style={{ margin: 0 }}>{t.names.join(", ")}</p>}
              {nextPm && <span className="m3-small">{nextPm}</span>}
              {tea.isError && <span role="alert" className="m3-small" style={{ color: "var(--m3-error)" }}>Couldn&apos;t load tea details: {tea.error.message}</span>}
            </div>

            {snacks.isError && <p role="alert" className="m3-small" style={{ margin: 0, color: "var(--m3-error)" }}>Couldn&apos;t load snacks: {snacks.error.message}</p>}
            {snacks.data && (
              <div className="m3a-subcard" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="m3-icon m3-tone-success" aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 16 }}><Cookie size={16} strokeWidth={2} /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{snacks.data.today.ordered ? "Snacks marked ordered" : `Snack order at ${hm(snacks.data.today.orderAt)}`}</div>
                    <div className="m3-small">{snackPicksTotal} {snackPicksTotal === 1 ? "pick" : "picks"} today · {snacks.data.suggestions.length} suggestions</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  {!snacks.data.today.ordered ? (
                    <button type="button" className="m3-btn m3-btn-filled" style={{ height: 34, padding: "0 14px", fontSize: 13 }} disabled={order.isPending}
                      onClick={() => order.mutate({ action: "order-placed" }, { onSuccess: () => snack("Marked ordered"), onError: (e) => snack(e.message) })}>Mark ordered</button>
                  ) : snacks.data.today.canUndo ? (
                    <button type="button" className="m3-btn m3-btn-outlined" style={{ height: 34, padding: "0 14px", fontSize: 13 }} disabled={order.isPending}
                      onClick={() => order.mutate({ action: "order-undo" }, { onSuccess: () => snack("Order reopened"), onError: (e) => snack(e.message) })}>Undo order</button>
                  ) : null}
                  <Link href="/admin/office?tab=shelf" className="m3-btn m3-btn-text" style={{ height: 34, padding: "0 10px", fontSize: 13 }}>Manage shelf</Link>
                </div>
              </div>
            )}

            <div className="m3a-topline" style={{ margin: "0 -20px -18px" }}>
              <Link href="/admin/people?tab=leaves" className="m3a-li" style={{ padding: "8px 20px" }}>
                <span className="m3-icon m3-tone-tertiary" style={{ width: 34, height: 34 }}><Palmtree size={17} /></span>
                <span style={{ flex: 1, fontWeight: 600 }}>Leave balances &amp; approvals</span>
                <ChevronRight size={18} color="var(--m3-on-surface-variant)" />
              </Link>
              <Link href="/admin/office?tab=closed" className="m3a-li m3a-topline" style={{ padding: "8px 20px" }}>
                <span className="m3-icon m3-tone-neutral" style={{ width: 34, height: 34 }}><CalendarOff size={17} /></span>
                <span style={{ flex: 1, fontWeight: 600 }}>Closed days &amp; holidays</span>
                <ChevronRight size={18} color="var(--m3-on-surface-variant)" />
              </Link>
              <Link href="/admin/wifi" className="m3a-li m3a-topline" style={{ padding: "8px 20px" }}>
                <span className="m3-icon m3-tone-secondary" style={{ width: 34, height: 34 }}><Wifi size={17} /></span>
                <span style={{ flex: 1, fontWeight: 600 }}>Wi-Fi reports</span>
                <ChevronRight size={18} color="var(--m3-on-surface-variant)" />
              </Link>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
