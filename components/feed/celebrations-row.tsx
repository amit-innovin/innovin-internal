"use client";
import type { Feed } from "@/lib/feed";
import { celebrationWhen } from "@/lib/feed-rules";

// Celebrations this week (design: FeedPhone / FeedDesktop). Birthdays and work anniversaries
// come from Zoho People: day and month only, never a year or an age. Only today's cards have a
// button (a private wish to that person); upcoming ones are information.
type Celebration = Feed["celebrations"][number];

const TODAY = { bg: "#FFDDB0", fg: "#4A2800" };
const LATER = [{ bg: "#CAE6FF", fg: "#001E30" }, { bg: "#EBDCFF", fg: "#20142F" }, { bg: "#CDEBD6", fg: "#0B3D1F" }];
const CONFETTI = ["#006493", "#E7A33E", "#2E7D4F", "#65587B", "#E2605A"];

const yearsLine = (c: Celebration) => `${c.years} year${c.years === 1 ? "" : "s"} at Innovin`;

function Confetti() {
  return (
    <div aria-hidden="true" className="fd-confetti">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} style={{ left: `${4 + ((i * 37) % 92)}%`, background: CONFETTI[i % 5], animationDuration: `${1.2 + (i % 4) * 0.2}s`, animationDelay: `${(i % 6) * 0.08}s` }} />
      ))}
    </div>
  );
}

export function CelebrationsRow({ people, today, onWish }: { people: Celebration[]; today: string; onWish: (c: Celebration) => void }) {
  if (people.length === 0) return null;
  const sorted = [...people].sort((a, b) => a.date.localeCompare(b.date) || Number(b.type === "birthday") - Number(a.type === "birthday"));
  let later = 0;
  return (
    <section aria-labelledby="fd-cele" className="fd-sec">
      <div className="fd-h2"><h2 id="fd-cele">Celebrations</h2><span className="fd-xs">This week</span></div>
      <div className="fd-cele">
        {sorted.map((c) => {
          const birthday = c.type === "birthday";
          const tone = c.today ? (birthday ? TODAY : LATER[0]) : LATER[later++ % LATER.length];
          const title = c.today
            ? birthday ? `Happy birthday, ${c.name}` : `${c.name}: ${yearsLine(c)}`
            : birthday ? `${c.name}'s birthday` : `${c.name}: ${yearsLine(c)}`;
          const label = birthday ? "Send a wish" : "Congratulate";
          return (
            <article key={c.id} aria-label={title} className="fd-cele-card" data-today={c.today ? "" : undefined} style={{ background: tone.bg, color: tone.fg }}>
              {c.today && birthday && <Confetti />}
              <span style={{ fontSize: 12, fontWeight: 700 }}>{celebrationWhen(c.date, today)}</span>
              <strong className="fd-cele-title">{title}</strong>
              {c.today && c.team && <span style={{ fontSize: 13 }}>{c.team}</span>}
              {c.today && (c.wished
                ? <span className="fd-btn fd-cele-btn" style={{ background: "rgba(255,255,255,.55)", color: tone.fg, cursor: "default" }}>{birthday ? "Wish sent" : "Sent"}</span>
                : <button type="button" className="fd-btn fd-cele-btn" aria-label={`${label}: ${c.name}`} style={{ background: "#fff", color: tone.fg }} onClick={() => onWish(c)}>{label}</button>)}
            </article>
          );
        })}
      </div>
    </section>
  );
}
