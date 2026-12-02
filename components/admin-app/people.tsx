"use client";
// Admin › People (canvas: M3AdminApp › People): a month grid of who was in on which day, with no
// counts or verdicts; a name opens that person's panel (month, Fix a day, exempt, admin, left,
// birthday). Filter, month and person live in the URL.
import { useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Avatar } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { isWorkingDay, nonWorkingReason } from "@/lib/leave";
import { useAdminOverview, useAdminPerson, useFixDay, useSetPerson, useTeamMonth, type PersonMonth, type PersonRow, type TeamMonth } from "@/lib/queries";
import { Chips, Loading, PageHead, Switch, dayLabel, todayIST, useMe, useSnack } from "./ui";

type Filter = "all" | "exempt" | "admin" | "left";
type Kind = "in" | "remote" | "leave" | "closed" | "out" | "none" | "wk";
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MAX_DAY = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const KIND_LABEL: Record<Kind, string> = { in: "in office", remote: "remote", leave: "leave", closed: "office closed", out: "not in office", none: "nothing marked", wk: "weekend" };
const usual = (p: PersonRow) => (p.exempt ? "Fully remote" : p.schedule === "Not set" ? "Usual days not set" : `Usually ${p.schedule.replace(/ \+ /g, ", ")}`);
const weekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());

function kindOf(d: PersonMonth["days"][number], today: string): Kind {
  if (d.mode === "office") return "in";
  if (d.mode === "remote") return "remote";
  if (d.mode === "leave") return "leave";
  if (!d.working) return weekend(d.date) ? "wk" : "closed";
  return d.date < today ? "out" : "none";
}

const shiftMonth = (month: string, by: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const MARK: Record<"office" | "remote" | "leave" | "closed" | "out", [string, string, string]> = {
  office: ["#006493", "0", "In office"], remote: ["#D3E5F5", "1px solid #6BA2C8", "Remote"], leave: ["#EBDCFF", "1px solid #7D5BA6", "On leave"], closed: ["transparent", "1px dashed #71787E", "Office closed"], out: ["transparent", "1px solid #C1C7CE", "Not in"],
};

// Who was in on which day: a row per person, a column per working day, a dot per day.
function OfficeDays({ team, people, selected, onPick, month, onMonth }: { team: TeamMonth | undefined; people: TeamMonth["people"]; selected: string | null; onPick: (email: string) => void; month: string; onMonth: (m: string) => void }) {
  const monthName = MONTHS[Number(month.slice(5)) - 1];
  const thisMonth = todayIST().slice(0, 7);
  return (
    <section aria-labelledby="grid-h" className="m3a-card m3a-flush">
      <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "8px 8px 4px 16px" }}>
        <h2 id="grid-h" className="m3-title" style={{ flex: 1 }}>Office days · {monthName}</h2>
        <button type="button" className="m3-btn m3-btn-text" aria-label="Previous month" style={{ width: 44, padding: 0 }} onClick={() => onMonth(shiftMonth(month, -1))}><ChevronLeft size={20} aria-hidden="true" /></button>
        <button type="button" className="m3-btn m3-btn-text" aria-label="Next month" style={{ width: 44, padding: 0 }} disabled={month >= thisMonth} onClick={() => onMonth(shiftMonth(month, 1))}><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      {!team ? <div style={{ padding: "4px 16px 16px" }}><span className="m3-small">Loading the month…</span></div> : (
        <div style={{ overflowX: "auto", position: "relative" /* keeps the cells' hidden labels inside: the table never widens the page */ }}>
          <table style={{ borderCollapse: "collapse", width: "max-content", minWidth: "100%" }}>
            <thead>
              <tr>
                <th scope="col" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--m3-surface)", padding: "4px 12px 6px 16px" }}><span className="vh">Person</span></th>
                {team.days.map((d) => {
                  const dt = new Date(`${d.date}T00:00:00Z`);
                  return <th key={d.date} scope="col" style={{ width: 30, padding: "4px 0 6px", textAlign: "center", fontSize: 12, lineHeight: "16px", fontWeight: 600, color: d.date === team.today ? "var(--m3-primary)" : "var(--m3-on-surface-variant)" }}>
                    <span aria-hidden="true" style={{ display: "block", fontSize: 11, fontWeight: 500 }}>{"SMTWTFS"[dt.getUTCDay()]}</span><span aria-hidden="true">{dt.getUTCDate()}</span><span className="vh">{dayLabel(d.date)}</span>
                  </th>;
                })}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const on = p.email === selected;
                const bg = on ? "#E8F1FA" : "var(--m3-surface)";
                return (
                  <tr key={p.email} style={{ borderTop: "1px solid #DFE3E8", background: bg }}>
                    <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: bg, padding: 0, textAlign: "left" }}>
                      <button type="button" aria-current={on ? "true" : undefined} onClick={() => onPick(p.email)} style={{ border: 0, background: "transparent", minHeight: 44, padding: "8px 12px 8px 16px", fontFamily: "inherit", fontSize: 14, fontWeight: 600, color: "var(--m3-on-surface)", textAlign: "left", whiteSpace: "nowrap", cursor: "pointer" }}>{p.name}</button>
                    </th>
                    {team.days.map((d) => {
                      const kind = d.closed ? "closed" : d.future ? null : p.marks[d.date] ?? "out";
                      const [fill, border, label] = kind ? MARK[kind] : ["transparent", "0", ""];
                      return <td key={d.date} style={{ textAlign: "center", padding: 0 }}>
                        <span aria-hidden="true" style={{ display: "inline-block", width: 12, height: 12, borderRadius: 6, boxSizing: "border-box", background: fill, border }} />
                        {label && <span className="vh">{dayLabel(d.date)}: {label}</span>}
                      </td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {team && people.length === 0 && <p className="m3-body" style={{ margin: 0, padding: 16, color: "var(--m3-on-surface-variant)" }}>No one matches. Try another name or filter.</p>}
      <div className="m3-small" style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", padding: "10px 16px 14px" }}>
        <span className="m3a-key"><i style={{ background: "#006493" }} />In office</span>
        <span className="m3a-key"><i style={{ background: "#D3E5F5", border: "1px solid #6BA2C8" }} />Remote</span>
        <span className="m3a-key"><i style={{ background: "#EBDCFF", border: "1px solid #7D5BA6" }} />Leave</span>
        <span className="m3a-key"><i style={{ border: "1px dashed #71787E" }} />Closed</span>
        <span className="m3a-key"><i style={{ border: "1px solid #C1C7CE" }} />Not in</span>
      </div>
    </section>
  );
}

export function PeoplePage() {
  const overview = useAdminOverview();
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const [q, setQ] = useState("");
  const filter = (["all", "exempt", "admin", "left"] as const).find((f) => f === params.get("show")) ?? "all";
  const thisMonth = todayIST().slice(0, 7);
  // Same rule as the API: a real month, this one or earlier. Anything else shows this month.
  const asked = params.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
  const team = useTeamMonth(month);
  const selectedEmail = params.get("person");
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key); else next.set(key, value);
    replace(`/admin/people${next.size ? `?${next}` : ""}`, { scroll: false });
  };
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const pass = (p: TeamMonth["people"][number]) => (filter === "left" ? p.left : !p.left && (filter === "all" || (filter === "exempt" && p.exempt) || (filter === "admin" && p.role === "admin")));
    return (team.data?.people ?? []).filter((p) => pass(p) && (!needle || p.name.toLowerCase().includes(needle) || p.email.includes(needle)));
  }, [team.data, q, filter]);

  const data = overview.data;
  if (!data) return <><PageHead title="People" /><Loading what="people" error={overview.error ?? team.error} onRetry={() => { overview.refetch(); team.refetch(); }} /></>;
  const selected = data.people.find((p) => p.email === selectedEmail) ?? null;

  return (
    <>
      <PageHead title="People" />
      <div className="m3a-cols">
        <div className="m3a-main">
          <section aria-label="Find people" className="m3a-card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ position: "relative" }}>
              <label htmlFor="p-q" className="vh">Find people</label>
              <Search size={20} strokeWidth={1.9} color="#41474D" aria-hidden="true" style={{ position: "absolute", left: 14, top: 12 }} />
              <input id="p-q" type="search" className="m3a-field" style={{ paddingLeft: 44, borderRadius: 22 }} placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Chips label="Filter people" value={filter} onPick={(f) => setParam("show", f === "all" ? null : f)}
              options={[["all", "Everyone"], ["exempt", "Exempt"], ["admin", "Admins"], ["left", "Left"]]} />
          </section>
          {team.error ? <section className="m3a-card"><Loading what="office days" error={team.error} onRetry={() => team.refetch()} /></section> : <OfficeDays team={team.data} people={shown} selected={selectedEmail} month={month}
            onPick={(email) => setParam("person", email === selectedEmail ? null : email)} onMonth={(m) => setParam("month", m === thisMonth ? null : m)} />}
        </div>
        {selected && <PersonPanel key={`${selected.email}-${month}`} person={selected} month={month} onClose={() => setParam("person", null)} />}
      </div>
    </>
  );
}

function PersonPanel({ person, month, onClose }: { person: PersonRow; month: string; onClose: () => void }) {
  const detail = useAdminPerson(person.email, month);
  const setPerson = useSetPerson();
  const snack = useSnack();
  const me = useMe();
  const today = todayIST();
  const [fix, setFix] = useState<{ date: string; where: "in" | "remote" | "out" | "" } | null>(null);
  const days = detail.data?.days ?? [];
  const lead = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
  const monthName = MONTHS[Number(month.slice(5)) - 1];
  const isSelf = person.email === me.toLowerCase();
  const act = (input: Parameters<typeof setPerson.mutate>[0], ok: string) => setPerson.mutate(input, { onSuccess: () => snack(ok), onError: (e) => snack(e.message) });

  // Birthday: day and month, both or neither.
  const [bdD, setBdD] = useState(person.birthday ? String(Number(person.birthday.slice(3))) : "");
  const [bdM, setBdM] = useState(person.birthday ? String(Number(person.birthday.slice(0, 2))) : "");
  const [bdShow, setBdShow] = useState(person.birthday ? person.showBirthday : true);
  const [confirmLeft, setConfirmLeft] = useState(false);
  useEffect(() => {
    setBdD(person.birthday ? String(Number(person.birthday.slice(3))) : "");
    setBdM(person.birthday ? String(Number(person.birthday.slice(0, 2))) : "");
    setBdShow(person.birthday ? person.showBirthday : true);
    setConfirmLeft(false);
  }, [person.email, person.birthday, person.showBirthday]);
  const savedD = person.birthday ? String(Number(person.birthday.slice(3))) : "", savedM = person.birthday ? String(Number(person.birthday.slice(0, 2))) : "";
  const bdBad = !!bdD && !!bdM && Number(bdD) > MAX_DAY[Number(bdM) - 1];
  const bdHalf = !!bdD !== !!bdM;
  const bdChanged = bdD !== savedD || bdM !== savedM || (!!bdD && bdShow !== person.showBirthday);
  const saveBd = () => {
    const birthday = bdD ? `${bdM.padStart(2, "0")}-${bdD.padStart(2, "0")}` : null;
    act({ email: person.email, birthday, showBirthday: bdShow }, birthday ? "Birthday saved" : "Birthday removed");
  };

  return (
    <section aria-labelledby="pp-h" className="m3a-panel">
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <Avatar name={person.name} size={48} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="pp-h" style={{ margin: 0, fontSize: 22, lineHeight: "28px", fontWeight: 600 }}>{person.name}</h2>
          <span className="m3-small" style={{ overflowWrap: "anywhere" }}>{person.email} · {usual(person).replace(/^Usually/, "usually")}</span>
        </div>
        <button type="button" onClick={onClose} aria-label={`Close ${person.name}`} style={{ flex: "none", width: 48, height: 48, borderRadius: 24, border: 0, background: "transparent", color: "#41474D", display: "grid", placeItems: "center", padding: 0, cursor: "pointer" }}><X size={22} strokeWidth={2} aria-hidden="true" /></button>
      </div>

      <section aria-labelledby="cal-h" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <h3 id="cal-h" className="m3-title">{monthName}</h3>
        <div className="m3a-cal" aria-hidden="true">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => <span key={d} className="m3-small" style={{ fontWeight: i < 5 ? 600 : 400 }}>{d}</span>)}</div>
        <div className="m3a-cal">
          {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
          {days.map((d) => {
            const k = kindOf(d, today);
            const n = Number(d.date.slice(8));
            const fixable = d.date < today && (k === "in" || k === "remote" || k === "out");
            const aria = `${n} ${monthName}, ${KIND_LABEL[k]}${d.date === today ? ", today" : ""}`;
            return fixable
              ? <button key={d.date} type="button" className="m3a-cell" data-k={k} aria-label={`${aria}. Fix this day`} onClick={() => setFix({ date: d.date, where: k === "in" ? "out" : "in" })}>{n}</button>
              : <span key={d.date} className="m3a-cell" data-k={k} data-today={d.date === today ? "" : undefined}><span aria-hidden="true">{n}</span><span className="vh">{aria}</span></span>;
          })}
        </div>
        {detail.isPending ? <span className="m3-small">Loading the month…</span> : detail.isError && (
          <div role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span className="m3-small" style={{ color: "var(--m3-error)" }}>{detail.error.message}</span>
            <button type="button" className="m3-btn m3-btn-text" onClick={() => detail.refetch()}>Try again</button>
          </div>
        )}
        <div className="m3-small" style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px" }}>
          <span className="m3a-key"><i style={{ background: "#006493" }} />In office</span>
          <span className="m3a-key"><i style={{ background: "#D3E5F5", border: "1px solid #6BA2C8" }} />Remote</span>
          <span className="m3a-key"><i style={{ background: "#EBDCFF", border: "1px solid #7D5BA6" }} />Leave (Zoho)</span>
          <span className="m3a-key"><i style={{ background: "#E5E8EE", border: "1px dashed #71787E" }} />Closed</span>
          <span className="m3a-key"><i style={{ border: "1px solid #C1C7CE" }} />Not in</span>
        </div>
        <span className="m3-small">Click a past weekday to fix it.</span>
        <button type="button" className="m3-btn m3-btn-outlined" style={{ alignSelf: "flex-start" }} onClick={() => setFix({ date: "", where: "" })}>Fix a day</button>
        {!!detail.data?.changes.length && (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span className="m3a-lbl">Change log</span>
            <ul style={{ margin: 0, padding: "0 0 0 18px" }}>
              {detail.data.changes.map((c) => <li key={c.id} className="m3-small">{dayLabel(c.date)} changed to {c.to === "office" ? "In office" : c.to === "remote" ? "Remote" : "Not in office"} · by {c.by.split("@")[0]} · {dayLabel(c.at.slice(0, 10), { day: "numeric", month: "short" })}</li>)}
            </ul>
          </div>
        )}
      </section>

      <section aria-label="Rules and access" className="m3a-topline" style={{ margin: "0 -20px" }}>
        <div className="m3a-srow"><span id="ex-l" style={{ flex: 1, fontWeight: 600 }}>Exempt from the 8 days</span>
          <Switch labelledBy="ex-l" on={person.exempt} disabled={setPerson.isPending} onToggle={() => act({ email: person.email, officeExempt: !person.exempt }, person.exempt ? "Exemption removed" : "Marked exempt from the 8 days")} />
        </div>
        <div style={{ height: 1, background: "#DFE3E8", margin: "0 20px" }} />
        <div className="m3a-srow">
          <div style={{ flex: 1, minWidth: 0 }}><span id="ad-l" style={{ display: "block", fontWeight: 600 }}>Admin</span>{isSelf && <span className="m3-small">You can&apos;t remove yourself. Ask another admin.</span>}</div>
          <Switch labelledBy="ad-l" on={person.role === "admin"} disabled={isSelf || setPerson.isPending} onToggle={() => act({ email: person.email, role: person.role === "admin" ? "member" : "admin" }, person.role === "admin" ? "Admin removed" : "Made an admin")} />
        </div>
        <div style={{ height: 1, background: "#DFE3E8", margin: "0 20px" }} />
        <div className="m3a-srow" style={{ flexWrap: "wrap", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}><span id="lf-l" style={{ display: "block", fontWeight: 600 }}>Left the company</span>{person.left && <span className="m3-small">No calendar invites</span>}</div>
          <Switch labelledBy="lf-l" on={person.left || confirmLeft} disabled={isSelf || setPerson.isPending} onToggle={() => {
            if (person.left) act({ email: person.email, left: false }, "Marked as back");
            else setConfirmLeft((v) => !v);
          }} />
          {confirmLeft && !person.left && (
            <div role="group" aria-label="Confirm leaving" style={{ flexBasis: "100%", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", background: "#FFDAD6", color: "#410002", borderRadius: 12, padding: "8px 12px" }}>
              <span style={{ flex: 1, minWidth: 160, fontSize: 13 }}>Remove {person.name}&apos;s access and stop calendar invites?</span>
              <button type="button" className="m3-btn m3-btn-text" style={{ color: "#410002" }} onClick={() => setConfirmLeft(false)}>Cancel</button>
              <button type="button" className="m3-btn m3a-btn-danger" disabled={setPerson.isPending} onClick={() => { setConfirmLeft(false); act({ email: person.email, left: true }, "Marked as left"); }}>Mark as left</button>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="bd-h" className="m3a-topline" style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 18 }}>
        <h3 id="bd-h" className="m3-title">Birthday</h3>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div className="m3a-fcol" style={{ flex: "1 1 100px" }}><label htmlFor="bd-d" className="m3a-lbl">Day</label>
            <select id="bd-d" aria-label="Birthday day" className="m3a-field" value={bdD} onChange={(e) => setBdD(e.target.value)}>
              <option value="">Not set</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
            </select>
          </div>
          <div className="m3a-fcol" style={{ flex: "2 1 160px" }}><label htmlFor="bd-m" className="m3a-lbl">Month</label>
            <select id="bd-m" aria-label="Birthday month" className="m3a-field" value={bdM} onChange={(e) => setBdM(e.target.value)}>
              <option value="">Not set</option>
              {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}><span id="bd-s" style={{ flex: 1 }}>Show on their birthday in the Feed</span><Switch labelledBy="bd-s" on={bdShow} onToggle={() => setBdShow(!bdShow)} /></div>
        {bdBad && <p role="alert" className="m3a-alert">{MONTHS[Number(bdM) - 1]} doesn&apos;t have {bdD} days.</p>}
        {bdHalf && bdChanged && <p role="alert" className="m3a-alert">Pick both a day and a month, or clear both.</p>}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="m3-btn m3-btn-filled" disabled={!bdChanged || bdBad || bdHalf || setPerson.isPending} onClick={saveBd}>Save birthday</button>
          {(bdD || bdM) && <button type="button" className="m3-btn m3-btn-text" onClick={() => { setBdD(""); setBdM(""); }}>Clear</button>}
        </div>
      </section>

      {fix && <FixDay person={person} days={days} start={fix} onClose={() => setFix(null)} />}
    </section>
  );
}

const yesterday = (today: string) => new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

// The last working day before today: where Fix a day starts when no day was clicked.
function lastWeekday(today: string) {
  const d = new Date(`${today}T00:00:00Z`);
  let tries = 0;
  do { d.setUTCDate(d.getUTCDate() - 1); tries += 1; } while (!isWorkingDay(d.toISOString().slice(0, 10)) && tries < 30);
  return d.toISOString().slice(0, 10);
}

function FixDay({ person, days, start, onClose }: { person: PersonRow; days: PersonMonth["days"]; start: { date: string; where: "in" | "remote" | "out" | "" }; onClose: () => void }) {
  const today = todayIST();
  const [date, setDate] = useState(start.date || lastWeekday(today));
  const [where, setWhere] = useState(start.where);
  const fixDay = useFixDay();
  const snack = useSnack();
  const validIso = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const target = useAdminPerson(validIso ? person.email : null, validIso ? date.slice(0, 7) : today.slice(0, 7));
  const activeDays = target.data?.days ?? days;
  const known = activeDays.find((d) => d.date === date);
  const kind = known ? kindOf(known, today) : null;
  const offReason = validIso ? nonWorkingReason(date) : null;
  const working = validIso && isWorkingDay(date);
  const waitingMonth = validIso && date < today && working && !known && target.isPending;
  const bad = !date ? "" : date >= today ? "Only past days can be fixed." : !working ? `${offReason ?? "Not a working day"}.` : target.isError && !known ? target.error.message : kind === "closed" ? "The office was closed that day." : kind === "leave" ? "That day is leave from Zoho People. It can only change there." : "";
  const cant = !validIso || !!bad || waitingMonth || (target.isError && !known) || !where || kind === where || fixDay.isPending;
  const save = () => fixDay.mutate({ email: person.email, date, mode: where === "in" ? "office" : "none" }, {
    onSuccess: () => { snack(`${dayLabel(date)} changed to ${where === "in" ? "In office" : "Not in office"}`); onClose(); },
    onError: (e) => snack(e.message),
  });
  return (
    <Sheet open onClose={onClose} label="Fix a day">
      <h2 className="m3-title" style={{ fontSize: 22, lineHeight: "28px" }}>Fix a day</h2>
      <span className="m3-small" style={{ marginTop: -8 }}>{person.name}</span>
      <div className="m3a-fcol"><label htmlFor="fx-d" className="m3a-lbl">Date</label><input id="fx-d" type="date" className="m3a-field" max={yesterday(today)} value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <span id="fx-q" className="m3a-lbl">Where were they?</span>
      <div role="radiogroup" aria-labelledby="fx-q" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" role="radio" className="m3a-radio" aria-checked={where === "in"} onClick={() => setWhere("in")}>In office</button>
        <button type="button" role="radio" className="m3a-radio" aria-checked={where === "remote"} onClick={() => setWhere("remote")}>Remote</button>
        <button type="button" role="radio" className="m3a-radio" aria-checked={where === "out"} onClick={() => setWhere("out")}>Not in office</button>
      </div>
      {bad && <p role="alert" className="m3a-alert">{bad}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
        <button type="button" className="m3-btn m3-btn-text" onClick={onClose}>Cancel</button>
        <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}
