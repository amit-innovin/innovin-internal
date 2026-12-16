"use client";
// Joining a group deal (SnacksPhone: bottom sheet; SnacksDesktop: centred dialog). It only
// happens if enough people join, so you choose a backup from today's plain items first.
import { useState } from "react";
import { Sheet } from "@/components/m3/sheet";
import type { SnackRow } from "@/lib/queries";
import { dealState, pmClock, Slots, Thumb } from "./menu";

export function DealSheet({ deal, backups, initialBackup, orderAt, joinedAlready, onJoin, onClose }: {
  deal: SnackRow | null;
  backups: SnackRow[];
  initialBackup: string | null;
  orderAt: string;
  // You're already in this deal (changing your backup): don't count you twice.
  joinedAlready: boolean;
  onJoin: (backup: string) => void;
  onClose: () => void;
}) {
  // Keep the last deal while the sheet animates closed.
  const [last, setLast] = useState(deal);
  if (deal && deal !== last) setLast(deal);
  const shown = deal ?? last;
  return (
    <Sheet open={!!deal} onClose={onClose} label={shown ? `${shown.name}, group deal` : "Group deal"}>
      {shown && <DealBody key={shown.id} deal={shown} backups={backups} initialBackup={initialBackup} orderAt={orderAt} joinedAlready={joinedAlready} onJoin={onJoin} onClose={onClose} />}
    </Sheet>
  );
}

function DealBody({ deal, backups, initialBackup, orderAt, joinedAlready, onJoin, onClose }: {
  deal: SnackRow; backups: SnackRow[]; initialBackup: string | null; orderAt: string; joinedAlready: boolean; onJoin: (backup: string) => void; onClose: () => void;
}) {
  const [backup, setBackup] = useState<string | null>(backups.some((b) => b.id === initialBackup) ? initialBackup : null);
  const st = dealState(deal, joinedAlready ? 0 : 1);
  const chosen = backups.find((b) => b.id === backup) ?? null;
  const sub = st.on ? `You make it ${st.n} of ${st.min}. It's on, unless people switch.` : `${st.n} of ${st.min} with you. Needs ${st.min - st.n} more by ${pmClock(orderAt)}.`;
  const join = () => { if (chosen) onJoin(chosen.id); };
  return (
    <div className="sn-dealsheet" onKeyDown={(e) => { if (e.key === "Enter" && chosen && !(e.target instanceof HTMLButtonElement)) join(); }}>
      <div className="sn-dealsheet-head">
        <Thumb item={deal} size={56} radius={16} />
        <span><b>{deal.name} · group deal</b><span className="sn-xs">{sub}</span></span>
      </div>
      <Slots n={st.n} min={st.min} you />
      <b className="sn-dealsheet-q" id="sn-backup-h">If it falls short, give me</b>
      {backups.length === 0
        ? <p className="sn-xs" style={{ margin: 0 }}>There&apos;s nothing else on today&apos;s menu to fall back on, so you can&apos;t join this one today.</p>
        : (
          <div className="sn-backups" role="radiogroup" aria-labelledby="sn-backup-h">
            {backups.map((b) => (
              <button key={b.id} type="button" role="radio" aria-checked={backup === b.id} className="sn-backup" onClick={() => setBackup(b.id)}>
                <Thumb item={b} size={48} radius={0} />
                <span>{b.name}</span>
              </button>
            ))}
          </div>
        )}
      <div className="sn-dealsheet-acts">
        <span className="sn-xs sn-desk-only"><kbd>Enter</kbd> joins · <kbd>Esc</kbd> closes</span>
        <button type="button" className="sn-btn sn-btn-text" onClick={onClose}>Not this one</button>
        <button type="button" className="sn-btn sn-btn-filled" disabled={!chosen} onClick={join}>{chosen ? `Join, backup ${chosen.name}` : "Choose a backup first"}</button>
      </div>
    </div>
  );
}
