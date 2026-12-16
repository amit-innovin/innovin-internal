"use client";
// "Didn't find it?": anonymous snack ideas with ▲ votes, at the end of the menu. Same API as
// the old suggestions: POST { name } adds (or +1s), PATCH { id, action: "vote" } toggles.
import { useState } from "react";
import { toast } from "sonner";
import { useSnackWrite, type SnackRow } from "@/lib/queries";

export function Ideas({ list }: { list: SnackRow[] }) {
  const vote = useSnackWrite<{ id: string; action: "vote" }>("PATCH");
  const add = useSnackWrite<{ name: string }>("POST");
  const [draft, setDraft] = useState("");
  const name = draft.trim();
  const submit = () => {
    if (!name || add.isPending) return;
    add.mutate({ name }, { onSuccess: () => { setDraft(""); toast.success("Added. Nobody can see it was you."); }, onError: (e) => toast.error(e.message) });
  };
  return (
    <section id="sn-sec-ideas" className="sn-card sn-ideas" aria-labelledby="sn-ideas-h">
      <div className="sn-ideas-top"><h2 id="sn-ideas-h">Didn&apos;t find it? Ideas ({list.length})</h2><span className="sn-xs">Anonymous</span></div>
      {list.length === 0 && <p className="sn-xs" style={{ margin: "4px 0 0" }}>No ideas yet. Suggest one below.</p>}
      {list.map((s) => (
        <div key={s.id} className="sn-idea">
          <span className="sn-idea-name">{s.name}</span>
          <button type="button" className="sn-vote" aria-pressed={s.mine} aria-label={`${s.mine ? "Remove your vote for" : "Vote for"} ${s.name}, ${s.votes} ${s.votes === 1 ? "vote" : "votes"}`}
            disabled={vote.isPending} onClick={() => vote.mutate({ id: s.id, action: "vote" }, { onError: (e) => toast.error(e.message) })}>▲ {s.votes}</button>
        </div>
      ))}
      <form className="sn-idea-add" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="vh" htmlFor="sn-suggest">Suggest a snack</label>
        <input id="sn-suggest" value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} placeholder="Suggest a snack" />
        <button type="submit" className="sn-btn" data-filled={!!name || undefined} disabled={!name || add.isPending}>Add</button>
      </form>
    </section>
  );
}
