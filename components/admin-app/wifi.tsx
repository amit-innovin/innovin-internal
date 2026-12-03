"use client";
// Admin › Wi-Fi reports: slow reports by day and area, anonymous.
import { useState } from "react";
import { Wifi } from "lucide-react";
import { WIFI_SLOW_DOWN_MBPS } from "@/lib/wifi-rules";
import { useWifiReports, type WifiReport } from "@/lib/queries";
import { Chips, Loading, PageHead, dayLabel, istDay, todayIST } from "./ui";

const speed = (v: number | null | undefined) => (v == null ? "–" : v < 10 ? v.toFixed(1) : String(Math.round(v)));

export function WifiPage() {
  const reports = useWifiReports();
  const [show, setShow] = useState<"today" | "week">("today");
  const head = <PageHead title="Wi-Fi reports" eyebrow="Admin · Connectivity" sub="Slow speed reports submitted across the office." />;
  if (!reports.data) return <>{head}<Loading what="Wi-Fi reports" error={reports.error} onRetry={() => reports.refetch()} /></>;
  const today = todayIST();
  const weekStart = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const slow = reports.data.filter((r) => r.quality === "poor");
  const week = slow.filter((r) => istDay(r.createdAt) >= weekStart);
  const todays = week.filter((r) => istDay(r.createdAt) === today);
  const areas = new Map<string, number>();
  for (const r of week) if (r.area) areas.set(r.area, (areas.get(r.area) ?? 0) + 1);
  const top = [...areas.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const rows: WifiReport[] = show === "today" ? todays : week;
  return (
    <>
      {head}
      <section className="td-pins" aria-label="Wi-Fi summary" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        <div className="td-pin" style={{ minHeight: 0 }}>
          <span className="m3-small" style={{ fontWeight: 700, color: "var(--m3-primary)" }}>Today</span>
          <span className="td-big">{todays.length}</span>
          <span className="m3-small">Slow reports today</span>
        </div>
        <div className="td-pin" style={{ minHeight: 0 }}>
          <span className="m3-small" style={{ fontWeight: 700, color: "var(--m3-tertiary)" }}>This week</span>
          <span className="td-big">{week.length}</span>
          <span className="m3-small">Last 7 days</span>
        </div>
        <div className="td-pin td-wide" style={{ minHeight: 0 }}>
          <span className="m3-small" style={{ fontWeight: 700, color: "#0C1D29" }}>Hotspot</span>
          <span className="m3-title">{top ?? "No hotspot yet"}</span>
          <span className="m3-small">Most reported zone this week</span>
        </div>
      </section>
      <Chips label="Filter reports" value={show} onPick={setShow} options={[["today", `Today ${todays.length}`], ["week", `This week ${week.length}`]]} />
      <section aria-label="Reports" className="m3a-card m3a-flush">
        <div className="m3a-wrow m3a-whead" style={{ background: "#FAFBFD" }} aria-hidden="true"><span>Day</span><span>Area</span><span>Down / up</span><span>Note</span></div>
        <ul className="m3a-list">
          {rows.map((r) => {
            const verySlow = r.downMbps != null && r.downMbps < WIFI_SLOW_DOWN_MBPS;
            return (
              <li key={r.id} className="m3a-wrow m3a-topline">
                <span className="m3-small" style={{ color: "var(--m3-on-surface)" }}>{istDay(r.createdAt) === today ? "Today" : dayLabel(istDay(r.createdAt))}</span>
                <span className="m3a-warea" style={{ fontWeight: 600 }}>{r.area ?? "Area not given"}</span>
                <span>
                  <span className="m3a-tag" style={verySlow ? { background: "#FFDDB0", color: "#4A2800" } : { background: "#EBEEF4", color: "#181C20" }}>
                    <span aria-hidden="true">{speed(r.downMbps)} / {speed(r.upMbps)} Mbps</span>
                    <span className="vh">{speed(r.downMbps)} megabits per second down, {speed(r.upMbps)} up</span>
                  </span>
                </span>
                <span className="m3a-wnote m3-body" style={{ color: r.note ? "var(--m3-on-surface)" : "var(--m3-on-surface-variant)" }}>{r.note || "No note"}</span>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && (
          <div className="m3a-topline" style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 20px", color: "var(--m3-on-surface-variant)" }}>
            <Wifi size={18} aria-hidden="true" />
            <p className="m3-body" style={{ margin: 0 }}>No slow reports {show === "today" ? "today" : "this week"}.</p>
          </div>
        )}
      </section>
    </>
  );
}
