"use client";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useState } from "react";
import { Lightbulb } from "lucide-react";
import { toast } from "sonner";
import { Button, QueryState, StatusChip } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { useDays, useSnacks, useSnackWrite, useTea, type SnackRow, type Snacks } from "@/lib/queries";
import { clock, TeaCard } from "./tea";
import { SnackImagesSheet, SnackThumb } from "./snack-images";

// Tea & snacks from the Material 3 prototype. Tea and today's snack are for anyone who checked
// in today (office or remote); suggestions are for everyone. Picks and suggestions are anonymous; tea isn't.

function Gate() {
  return (
    <section aria-labelledby="gate-h" className="m3-card m3-stack" style={{ gap: 10 }}>
      <h2 id="gate-h" className="m3-title" style={{ fontSize: 18 }}>Check in first for tea &amp; snacks</h2>
      <p className="m3-body" style={{ margin: 0 }}>Check in on Home (at the office or remotely) to book tea and pick a snack.</p>
      <Link href="/" className="m3-btn m3-btn-filled" style={{ alignSelf: "flex-end", height: 44, padding: "0 24px" }}>Check in</Link>
    </section>
  );
}

function TodaysSnacks({ snacks }: { snacks: Snacks }) {
  const pick = useSnackWrite<{ id: string; action: "pick" | "unpick" }>("PATCH");
  const { today } = snacks;
  const [pickedImages, setPickedImages] = useState<Record<string, { query: string; index: number }>>({});
  const [browseItem, setBrowseItem] = useState<{ id: string; name: string } | null>(null);
  // "Order placed" only once an admin marked it ordered; after the cut-off until then, picks are just closed.
  const status = today.open
    ? { tone: "warn" as const, chip: `Order goes in at ${clock(today.orderAt)}`, line: `You can switch until ${clock(today.orderAt)}. Nobody sees who picked what.` }
    : today.ordered
      ? { tone: "success" as const, chip: "Order placed", line: "Today's order is in. Picks open again tomorrow." }
      : { tone: "neutral" as const, chip: "Picks closed", line: "Picks are closed for today. They open again tomorrow." };
  const choose = (id: string, mine: boolean) => pick.mutate({ id, action: mine ? "unpick" : "pick" }, { onError: (e) => toast.error(e.message) });
  return (
    <section aria-labelledby="today-h" className="td-sec">
      <div className="td-sech">
        <h2 id="today-h">Today&apos;s snacks</h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {snacks.shelf.length > 0 && (
            <button type="button" className="m3-btn m3-btn-text" style={{ height: 34, padding: "0 10px", fontSize: 13 }} onClick={() => setBrowseItem(snacks.shelf[0])}>
              Photos
            </button>
          )}
          {snacks.shelf.length > 0 && <StatusChip tone={status.tone}>{status.chip}</StatusChip>}
        </div>
      </div>
      <div className="td-card">
        <p className="m3-small" style={{ margin: 0 }}>{snacks.shelf.length === 0 ? "Nothing on today's list yet." : status.line}</p>
        {snacks.shelf.map((s) => {
          const mine = today.mine === s.id;
          const preview = pickedImages[s.name.toLowerCase()];
          return (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <SnackThumb name={preview?.query ?? s.name} index={preview?.index ?? 0} size={40} radius={20} />
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{s.name}</span>
              {today.open ? (
                <button type="button" aria-pressed={mine} disabled={pick.isPending} onClick={() => choose(s.id, mine)}
                  style={{ flex: "none", height: 36, padding: "0 14px", borderRadius: 18, fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", border: mine ? 0 : "1px solid var(--m3-outline)", background: mine ? "var(--m3-secondary-container)" : "transparent", color: mine ? "var(--m3-on-secondary-container)" : "var(--m3-primary)" }}>
                  {mine ? "Your pick" : today.mine ? "Switch to this" : "Pick this"}
                </button>
              ) : mine ? <span className="m3-small" style={{ fontWeight: 600 }}>Your pick</span> : null}
            </div>
          );
        })}
      </div>
      {browseItem && (
        <SnackImagesSheet
          itemName={browseItem.name}
          shelfItems={snacks.shelf}
          selected={pickedImages}
          onPick={(index, query, itemName) => {
            setPickedImages((prev) => ({ ...prev, [itemName.toLowerCase()]: { query, index } }));
            toast.success(`Previewing image for ${itemName}`);
          }}
          onClose={() => setBrowseItem(null)}
        />
      )}
    </section>
  );
}

function Suggestions({ list }: { list: SnackRow[] }) {
  const vote = useSnackWrite<{ id: string; action: "vote" }>("PATCH");
  const add = useSnackWrite<{ name: string }>("POST");
  const [name, setName] = useState("");
  return (
    <section aria-labelledby="ideas-h" className="td-sec">
      <div className="td-sech"><h2 id="ideas-h">Suggestions for coming days</h2></div>
      <div className="td-card">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span aria-hidden="true" style={{ flex: "none", width: 40, height: 40, borderRadius: 20, background: "#FFF1C2", color: "#5C4300", display: "grid", placeItems: "center" }}><Lightbulb size={20} /></span>
          <span className="m3-small">Anonymous. Popular ones get added to a future day&apos;s options.</span>
        </div>
        {list.length === 0 && <p className="m3-small" style={{ margin: 0 }}>No suggestions yet.</p>}
        {list.map((s) => (
          <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{s.name}</span>
            <button type="button" aria-pressed={s.mine} aria-label={`Plus one ${s.name}`} disabled={vote.isPending} onClick={() => vote.mutate({ id: s.id, action: "vote" }, { onError: (e) => toast.error(e.message) })}
              style={{ height: 36, minWidth: 52, padding: "0 12px", borderRadius: 18, fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", border: s.mine ? 0 : "1px solid var(--m3-outline)", background: s.mine ? "var(--m3-secondary-container)" : "transparent", color: s.mine ? "var(--m3-on-secondary-container)" : "var(--m3-primary)" }}>+{s.votes}</button>
          </div>
        ))}
        <form style={{ display: "flex", gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; add.mutate({ name }, { onSuccess: () => { setName(""); toast.success("Suggested. Nobody can see it was you."); }, onError: (err) => toast.error(err.message) }); }}>
          <label className="sr-only" htmlFor="suggest">Suggest a snack</label>
          <input id="suggest" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Suggest a snack"
            style={{ flex: 1, minWidth: 0, height: 44, borderRadius: 12, border: "1px solid var(--m3-outline)", padding: "0 12px", fontFamily: "inherit", fontSize: 15, background: "var(--m3-surface)" }} />
          <Button type="submit" variant="outlined" disabled={add.isPending || !name.trim()} style={{ height: 44, flex: "none" }}>Add</Button>
        </form>
      </div>
    </section>
  );
}

export function SnacksPage() {
  const days = useDays();
  const tea = useTea();
  const snacks = useSnacks();
  const checkedIn = !!days.data?.me;
  const ready = days.data && snacks.data;
  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead eyebrow="Daily office perks" title="Tea & snacks" />
      {!ready ? <QueryState error={days.error ?? snacks.error} onRetry={() => { days.refetch(); snacks.refetch(); }} what="tea & snacks" /> : (
        <div className="td-two">
          <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
            {!checkedIn && <Gate />}
            {checkedIn && (tea.data ? <TeaCard tea={tea.data} /> : tea.isError && <p role="alert" className="m3-small" style={{ margin: "0 4px", color: "var(--m3-error)" }}>{tea.error.message}</p>)}
            {checkedIn && <TodaysSnacks snacks={snacks.data} />}
          </div>
          <div style={{ minWidth: 0 }}>
            <Suggestions list={snacks.data.suggestions} />
          </div>
        </div>
      )}
    </div>
  );
}
