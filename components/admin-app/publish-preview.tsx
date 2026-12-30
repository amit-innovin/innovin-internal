"use client";
// Publish › What members see (board: AdminPublish, column 2): a sketch of the member app showing the
// draft as it would land. Phone or desktop on wide screens; phone only on a phone.
import { useState } from "react";
import { Seg } from "./publish-ui";
import { dayLabel, fmtTime } from "./ui";

export type Draft =
  | { kind: "announcement"; title: string; body: string; important: boolean; pinUntil: string }
  | { kind: "event"; title: string; date: string; time: string; place: string; category: [label: string, bg: string, fg: string]; body: string; invite: boolean };

export function PublishPreview({ draft }: { draft: Draft }) {
  const [dev, setDev] = useState<"phone" | "desktop">("phone");
  const an = draft.kind === "announcement";
  const title = draft.title.trim() || (an ? "Your title" : "Your event");
  const body = an
    ? draft.body.trim() || "Your message shows here as you type."
    : [draft.date ? dayLabel(draft.date) : "Date", draft.time ? fmtTime(draft.time) : "time", draft.place.trim() || "place"].join(" · ") + (draft.body.trim() ? `\n${draft.body.trim()}` : "");
  const dialog = an && draft.important;
  const card = !an || !!draft.pinUntil || !draft.important;
  const tag = an ? (draft.pinUntil ? "📌 PINNED · ANNOUNCEMENT" : "📣 ANNOUNCEMENT") : `🗓 ${draft.category[0].toUpperCase()} EVENT`;
  const note = an
    ? `${draft.important ? "Pop-up once per person, then it lives on the Feed" : "A Feed post only"}${draft.pinUntil ? `, pinned to the top until ${dayLabel(draft.pinUntil)}.` : "."}`
    : `On the Feed and in Events. People answer Going or Not going; everyone sees the names.${draft.invite ? " Plus a Google Calendar invite." : ""}`;
  const cardStyle = { borderColor: an ? (draft.pinUntil ? "#FFDDB0" : "#E3E7EE") : draft.category[1] };
  const tagStyle = { color: an ? "#8A4A00" : draft.category[2] };
  // Sizes are the board's: a 232×440 phone and a 272×220 desktop window.
  return (
    <section className="pb-card pb-preview" aria-label="What members see">
      <div className="pb-head-row">
        <b>What members see</b>
        <span className="pb-wide-only"><Seg label="Preview on" value={dev} options={[["phone", "📱 Phone"], ["desktop", "🖥 Desktop"]]} onPick={setDev} /></span>
      </div>
      {dev === "phone" ? (
        <div className="pb-pv-phone" aria-hidden="true">
          <div className="pb-pv-screen">
            <b className="pb-pv-name">{dialog ? "Today" : "Feed"}</b>
            {card && (
              <div className="pb-pv-card" style={cardStyle}>
                <span className="pb-pv-tag" style={tagStyle}>{tag}</span>
                <b>{title}</b>
                <span className="pb-pv-body">{body}</span>
                {!an && <span className="pb-pv-rsvp"><span>Going</span><span>Not going</span></span>}
              </div>
            )}
            <span className="pb-pv-ghost" style={{ height: 64 }} /><span className="pb-pv-ghost" style={{ height: 90 }} />
          </div>
          {dialog && (
            <div className="pb-pv-scrim">
              <div className="pb-pv-dialog">
                <span className="pb-pv-emoji">📣</span>
                <span className="pb-pv-tag">ANNOUNCEMENT</span>
                <b>{title}</b>
                <span className="pb-pv-body">{body}</span>
                <span className="pb-pv-got">Got it</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="pb-pv-desk" aria-hidden="true">
          <div className="pb-pv-bar"><b>inhouse</b><span>Today · Feed · Days · Snacks · Browse</span></div>
          <div className="pb-pv-grid">
            <div>
              {card && (
                <div className="pb-pv-card" style={cardStyle}>
                  <span className="pb-pv-tag" style={tagStyle}>{tag}</span>
                  <b>{title}</b>
                  <span className="pb-pv-body">{body}</span>
                </div>
              )}
              <span className="pb-pv-ghost" style={{ height: 50 }} />
            </div>
            <span className="pb-pv-ghost" style={{ height: 110 }} />
          </div>
          {dialog && (
            <div className="pb-pv-scrim">
              <div className="pb-pv-dialog">
                <span className="pb-pv-tag">📣 ANNOUNCEMENT</span>
                <b>{title}</b>
                <span className="pb-pv-body">{body}</span>
                <span className="pb-pv-got">Got it</span>
              </div>
            </div>
          )}
        </div>
      )}
      <span className="m3-small pb-pv-note">{note}</span>
    </section>
  );
}
