"use client";
import { toast } from "sonner";
import { Button } from "@/components/m3";
import { showUndoToast } from "@/components/m3/undo-toast";
import { TeaError, useAnswerTea, type Tea } from "@/lib/queries";

// "11:00", "3:30", "4 PM": the prototype's way of saying office times.
export function clock(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const h12 = h % 12 || 12;
  return m === 0 && h >= 12 ? `${h12} PM` : `${h12}:${String(m).padStart(2, "0")}`;
}

// What the tea card says for the current round and your answer. Shared by Snacks and Home.
export function teaCopy(tea: Tea) {
  const r = tea.round;
  if (!r) return null;
  const at = clock(r.at), close = clock(r.closesAt);
  const title = tea.mine ? (r.open ? "You're on the tea list" : "Tea's on its way") : `Tea round at ${at}`;
  const line = !r.open ? (tea.mine ? `Coming at ${at}.` : `The ${at} round is closed.`)
    : tea.mine === true ? `You're on the list. You can change your answer until ${close}.`
    : tea.mine === false ? "Skipping this round."
    : `Answer by ${close}.`;
  const another = r.id === "am" ? `There's another round at ${clock(tea.times.pm)}.` : null;
  return { round: r, at, title, line, another, canAnswer: r.open && tea.mine === null, canChange: r.open && tea.mine !== null, lappy: tea.mine === true };
}

export function TeaActions({ tea, compact }: { tea: Tea; compact?: boolean }) {
  const answer = useAnswerTea();
  const copy = teaCopy(tea);
  if (!copy) return null;
  // A round that closed (or moved on) while the page was open isn't an error: the refetch shows it.
  const send = (going: boolean | null) => answer.mutate({ round: copy.round.id, going }, { onError: (e) => { if (!(e instanceof TeaError && (e.code === "closed" || e.code === "wrong-round"))) toast.error(e.message); } });
  const h = compact ? 36 : 44;
  if (copy.canAnswer) return (
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <Button style={{ height: h, padding: "0 18px", background: compact ? undefined : "#65587B" }} disabled={answer.isPending} onClick={() => send(true)}>Yes, I&apos;ll have tea</Button>
      <Button variant="text" style={{ height: h, color: compact ? undefined : "#65587B" }} disabled={answer.isPending} onClick={() => send(false)}>Skip</Button>
    </span>
  );
  if (copy.canChange) return <Button variant="text" style={{ alignSelf: "flex-start", height: 32, padding: 0, color: compact ? undefined : "#65587B" }} disabled={answer.isPending} onClick={() => send(null)}>Change answer</Button>;
  return null;
}

// The Snacks menu's tea strip (SnacksPhone / SnacksDesktop): one line, Yes / Skip, or Change.
// Locked (not in the office today) shows the round dimmed, with nothing to press.
export function TeaStrip({ tea, locked }: { tea: Tea; locked: boolean }) {
  const answer = useAnswerTea();
  const r = tea.round;
  if (!r) return null;
  const at = clock(r.at), close = clock(r.closesAt);
  const send = (going: boolean | null, undo: boolean | null | undefined) => answer.mutate({ round: r.id, going }, {
    onSuccess: () => { if (undo !== undefined) showUndoToast({ text: going ? "You're on the tea list" : "Skipping tea", onUndo: () => send(undo, undefined) }); },
    onError: (e) => { if (!(e instanceof TeaError && (e.code === "closed" || e.code === "wrong-round"))) toast.error(e.message); },
  });
  const title = !r.open ? (tea.mine ? "Tea's on its way" : `The ${at} round is closed`)
    : tea.mine === true ? `On the ${at} tea list` : tea.mine === false ? `Skipping ${at} tea` : `Tea at ${at}?`;
  const line = !r.open ? (tea.mine ? `Coming at ${at}` : r.id === "am" ? `Next round at ${clock(tea.times.pm)}` : "Rounds open again tomorrow")
    : `${tea.mine === null ? "Answer" : "Change"} by ${close}${r.id === "pm" ? ` · ${clock(tea.times.am)} round served` : ""}`;
  return (
    <section aria-label="Tea" className="sn-tea" data-locked={locked || undefined}>
      <span className="sn-tea-cup" aria-hidden="true">☕{tea.mine === true && r.open && <><i /><i /></>}</span>
      <span className="sn-tea-text"><b>{title}</b><span>{line}</span></span>
      {!locked && r.open && tea.mine === null && (
        <span className="sn-tea-acts">
          <button type="button" className="sn-tea-yes" disabled={answer.isPending} onClick={() => send(true, null)}>Yes</button>
          <button type="button" className="sn-tea-skip" disabled={answer.isPending} onClick={() => send(false, null)}>Skip</button>
        </span>
      )}
      {!locked && r.open && tea.mine !== null && <button type="button" className="sn-tea-change" disabled={answer.isPending} onClick={() => send(null, undefined)}>Change</button>}
    </section>
  );
}
