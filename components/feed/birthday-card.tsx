"use client";
import { Gift } from "lucide-react";

// Today's birthdays, pinned at the top of the Feed all day (board: docs/design/m3/M3TeamsBirthdays,
// frames 1 and 2). The date comes from Zoho People; day and month only, never a year or age.
// A wish is a kudos to that person; once you've sent one today the button becomes flat text.
export type BirthdayPerson = { email: string; name: string; team: string | null; wished: boolean };

const INK = "#3D2E00", GROUND = "#FFE08A", ROW = "#FFFAEB";
const dayLabel = () => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long" }).format(new Date());

function PartyLappy({ size }: { size: number }) {
  return (
    <svg role="img" aria-label="Lappy in a party hat" width={size} height={size} viewBox="0 0 64 64" style={{ flex: "none" }}>
      <path d="M28 2 L40 18 H16 Z" fill="#E8467C" /><circle cx="28" cy="2" r="3" fill="#FFFFFF" /><path d="M20 14 h16" stroke="#FFFFFF" strokeWidth="2" />
      <rect x="6" y="16" width="44" height="30" rx="7" fill="#A5A7C3" /><rect x="10" y="20" width="36" height="22" rx="4" fill="#4B4E6C" />
      <path d="M18 30q4-5 8 0M30 30q4-5 8 0" stroke="#FFFFFF" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M22 35q6 5 12 0" stroke="#FFFFFF" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <path d="M2 46h52l-4 9H6z" fill="#B6B8CF" />
    </svg>
  );
}

function Confetti() {
  return (
    <svg aria-hidden="true" viewBox="0 0 354 120" preserveAspectRatio="xMaxYMin slice" style={{ position: "absolute", inset: "0 0 auto", width: "100%", height: 120, pointerEvents: "none" }}>
      <g fill="#E8467C"><rect x="232" y="14" width="7" height="12" rx="2" transform="rotate(25 235 20)" /><rect x="318" y="62" width="7" height="12" rx="2" transform="rotate(-20 321 68)" /></g>
      <g fill="#006493"><rect x="266" y="44" width="7" height="12" rx="2" transform="rotate(-35 269 50)" /><circle cx="214" cy="52" r="4" /></g>
      <g fill="#FFFFFF"><circle cx="300" cy="20" r="4" /><circle cx="246" cy="86" r="3" /><rect x="330" y="30" width="7" height="12" rx="2" transform="rotate(40 333 36)" /></g>
    </svg>
  );
}

function Wish({ person, onWish, compact }: { person: BirthdayPerson; onWish: (email: string) => void; compact?: boolean }) {
  if (person.wished) return <span style={{ fontSize: compact ? 13 : 15, fontWeight: 600, flex: "none" }}>Wish sent</span>;
  return (
    <button type="button" onClick={() => onWish(person.email)} aria-label={compact ? `Send ${person.name} a wish` : undefined}
      style={compact
        ? { flex: "none", height: 36, padding: "0 14px", borderRadius: 18, border: 0, background: GROUND, color: INK, fontSize: 13, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }
        : { alignSelf: "flex-start", height: 44, padding: "0 22px", borderRadius: 22, border: 0, background: INK, color: GROUND, fontSize: 15, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8 }}>
      {!compact && <Gift size={18} aria-hidden="true" />}Send a wish
    </button>
  );
}

export function BirthdayCard({ people, onWish }: { people: BirthdayPerson[]; onWish: (email: string) => void }) {
  if (people.length === 0) return null;
  const one = people.length === 1 ? people[0] : null;
  return (
    <section aria-label={one ? `${one.name}'s birthday` : `${people.length} birthdays today`}
      style={{ position: "relative", overflow: "hidden", borderRadius: 28, background: GROUND, color: INK, padding: "18px 18px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
      {one && <Confetti />}
      <div style={{ display: "flex", alignItems: one ? "flex-end" : "center", gap: one ? 14 : 12, position: "relative" }}>
        <PartyLappy size={one ? 92 : 64} />
        <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingBottom: one ? 6 : 0, minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>Today · {dayLabel()}</span>
          <h2 style={{ margin: 0, fontSize: one ? 24 : 22, lineHeight: one ? "30px" : "28px", fontWeight: 700, letterSpacing: "-.01em", overflowWrap: "anywhere" }}>
            {one ? `Happy birthday, ${one.name}` : `${people.length === 2 ? "Two" : people.length === 3 ? "Three" : people.length} birthdays today`}
          </h2>
          {one?.team && <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.85 }}>{one.team}</span>}
        </div>
      </div>
      {one ? <Wish person={one} onWish={onWish} /> : people.map((p) => (
        <div key={p.email} style={{ display: "flex", alignItems: "center", gap: 12, background: ROW, borderRadius: 20, padding: "12px 14px" }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 700, fontSize: 16, overflowWrap: "anywhere" }}>{p.name}</span>
            {p.team && <span style={{ display: "block", fontSize: 13, fontWeight: 500 }}>{p.team}</span>}
          </span>
          <Wish person={p} onWish={onWish} compact />
        </div>
      ))}
    </section>
  );
}
