"use client";
// Home › Today's snack (TodayPhone / TodayDesktop): one line with your pick and the countdown.
// Phone: it opens a short sheet (your pick and today's popular items; a group deal asks for a
// backup), with the full menu one tap away. Desktop: it opens Tea & snacks.
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Sheet } from "@/components/m3/sheet";
import { countdown, dealState, Thumb, useNow } from "@/components/snacks/menu";
import { prevPick, useSnackPick } from "@/components/snacks/use-pick";
import { topSnacks } from "@/lib/home";
import type { SnackRow, Snacks } from "@/lib/queries";
import { SNACK_BUDGET } from "@/lib/snacks-rules";

const span = (left: number) => {
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
};

export function SnackLine({ snacks, checkedIn, wide, refetch }: { snacks: Snacks; checkedIn: boolean; wide: boolean; refetch: () => unknown }) {
  const now = useNow();
  const [open, setOpen] = useState(false);
  const { today } = snacks;
  const c = countdown(today, now);
  const byId = (id: string | null) => snacks.shelf.find((x) => x.id === id) ?? null;
  const mine = byId(today.mine);
  const backup = byId(today.backup);
  // When the countdown runs out, ask the server: it decides when picks close.
  const expired = today.open && c.tone === "closed";
  useEffect(() => { if (expired) void refetch(); }, [expired, refetch]);
  if (!snacks.shelf.some((x) => !x.offToday)) return null;

  const title = mine ? `${mine.name}${mine.min && backup ? ` · else ${backup.name}` : ""}` : today.ordered ? "No pick today" : "Pick a snack";
  const body = (
    <>
      <span className="hm-snack-thumb" aria-hidden="true">{mine ? <Thumb item={mine} size={44} radius={14} /> : <span>+</span>}</span>
      <span className="hm-grow"><span className="hm-xs" style={{ fontWeight: 700 }}>Today&apos;s snack</span><b className="hm-ellipsis" style={{ fontSize: 15 }}>{title}</b></span>
      <span className="hm-snack-when">
        {c.tone === "open" || c.tone === "urgent" ? <><b data-urgent={c.tone === "urgent" || undefined}>{span(c.left)}</b><span className="hm-xs">to order</span></> : <span className="hm-xs">{c.short}</span>}
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </>
  );
  if (wide) return <Link href="/snacks" className="hm-tap" aria-label="Today's snack, opens Tea & snacks">{body}</Link>;
  return (
    <>
      <button type="button" className="hm-tap" onClick={() => setOpen(true)} aria-label="Today's snack">{body}</button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Today's snack">
        {open && <SnackSheet snacks={snacks} checkedIn={checkedIn} left={c.tone === "open" || c.tone === "urgent" ? span(c.left) : c.short} onClose={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}

function SnackSheet({ snacks, checkedIn, left, onClose }: { snacks: Snacks; checkedIn: boolean; left: string; onClose: () => void }) {
  const pick = useSnackPick();
  const { today } = snacks;
  const canPick = checkedIn && today.open;
  // A group deal you tapped but haven't chosen a backup for yet (nothing is sent until you do).
  const [deal, setDeal] = useState<SnackRow | null>(null);
  // The order is set when the sheet opens, so a row doesn't jump or vanish as you pick and unpick.
  const [order] = useState(() => topSnacks(snacks).map((x) => x.id));
  const list = order.map((id) => snacks.shelf.find((x) => x.id === id)).filter((x): x is SnackRow => !!x && !x.offToday);
  const backups = snacks.shelf.filter((x) => !x.offToday && !x.min);
  const prev = prevPick(snacks);
  const choose = (x: SnackRow) => {
    if (!canPick) return;
    if (today.mine === x.id) { setDeal(null); return pick({ id: x.id, action: "unpick", name: x.name, prev }); }
    if (x.min) return setDeal(deal?.id === x.id ? null : x);
    setDeal(null);
    pick({ id: x.id, action: "pick", name: x.name, prev });
  };
  return (
    <>
      <div className="hm-sheet-row"><h2 className="hm-sheet-h">Today&apos;s snack</h2><b className="hm-sheet-left">{left}</b></div>
      <span className="hm-xs" style={{ fontSize: 13, marginTop: -8 }}>₹{SNACK_BUDGET} a head. Nobody sees who picked what.</span>
      {!checkedIn && <span className="hm-pending">Mark attendance to pick</span>}
      <div className="hm-snacks" role="radiogroup" aria-label="Pick today's snack">
        {list.map((x) => {
          const isMine = today.mine === x.id;
          const chosen = isMine || deal?.id === x.id;
          const st = x.min ? dealState(x, isMine ? 0 : deal?.id === x.id ? 1 : 0) : null;
          return (
            <button key={x.id} type="button" role="radio" aria-checked={chosen} aria-disabled={!canPick || undefined} className="hm-snack" onClick={() => choose(x)}>
              <span className="hm-snack-top">
                <Thumb item={x} size={40} />
                <span className="hm-grow"><b>{x.name}</b><span className="hm-xs">{[x.price !== null ? `₹${x.price}` : "", x.note, x.min ? `happens at ${x.min} picks` : ""].filter(Boolean).join(" · ")}</span></span>
                <span className="hm-radio" aria-hidden="true" />
              </span>
              {st && (
                <span className="hm-deal">
                  <span className="hm-deal-bar"><span style={{ width: `${st.pct}%` }} data-on={st.on || undefined} /></span>
                  <span className="hm-deal-n" data-on={st.on || undefined}>{st.on ? `On! ${st.n} picked` : `${st.n} of ${st.min} · ${st.min - st.n} more`}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {deal && (
        <div className="hm-backup">
          <b id="hm-backup-h">If {deal.name} doesn&apos;t happen, give me</b>
          {backups.length ? (
            <div className="hm-chips" role="radiogroup" aria-labelledby="hm-backup-h">
              {backups.map((b) => (
                <button key={b.id} type="button" role="radio" aria-checked={false} className="hm-chip hm-chip-strong"
                  onClick={() => { const d = deal; setDeal(null); pick({ id: d.id, action: "pick", backup: b.id, name: d.name, prev }); }}>{b.name}</button>
              ))}
            </div>
          ) : <span className="hm-xs">There&apos;s nothing else on today&apos;s menu to fall back on, so you can&apos;t join this one today.</span>}
        </div>
      )}
      <button type="button" className="hm-btn hm-btn-filled hm-btn-lg" disabled={!!deal} onClick={onClose}>{deal ? "Pick a backup first" : today.mine ? "Done" : "Close"}</button>
      <Link href="/snacks" className="hm-link" onClick={onClose} style={{ alignSelf: "center", display: "inline-flex", alignItems: "center" }}>Full menu<ChevronRight size={16} aria-hidden="true" /></Link>
    </>
  );
}
