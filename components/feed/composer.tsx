"use client";
import { useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/m3";
import { Sheet } from "@/components/m3/sheet";
import { useHeldSend } from "@/lib/actions";
import type { Feed } from "@/lib/feed";
import { usePostNotice } from "@/lib/queries";
import type { Occasion } from "@/lib/types";

export type Kind = "kudos" | "poll" | "quote" | "feedback";
// [kind, label, line, initial, tile colour, ink]. Feedback opens its own board (/feedback).
const KINDS: [Kind, string, string, string, string, string][] = [
  ["kudos", "Kudos", "Thank someone in public", "K", "#FFD9E2", "#5C1130"],
  ["poll", "Poll", "Ask the team a quick question", "P", "#FFDDB0", "#4A2800"],
  ["quote", "Quote", "Something worth remembering", "Q", "#EBDCFF", "#20142F"],
  ["feedback", "Feedback", "Opens the Feedback board · named or anonymous", "F", "#CDEBD6", "#0B3D1F"],
];

// The API takes 2 to 6 different options (app/api/notices/route.ts).
const MIN_OPTIONS = 2, MAX_OPTIONS = 6;
const sameOptions = (options: string[]) => new Set(options.map((o) => o.trim().toLowerCase())).size !== options.length;

const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
const field = { width: "100%", minHeight: 48, borderRadius: 12, border: "1px solid var(--m3-outline)", padding: "10px 12px", fontFamily: "inherit", fontSize: "max(1rem, 15px)", background: "var(--m3-surface)", boxSizing: "border-box" as const };

function Field({ label, value, onChange, multiline, max }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; max: number }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>{label}</span>
      {multiline ? <textarea rows={3} maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} style={{ ...field, resize: "vertical" }} />
        : <input maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} style={field} />}
    </label>
  );
}

type Wish = { to: string; name: string; occasion: Occasion; body: string };

// A wish reaches someone else, so it's held: the card flips to "Wish sent" at once, the request
// goes when the Undo toast runs out (or the tab is hidden), and Undo cancels it.
function useSendWish() {
  return useHeldSend<Wish, Feed>({
    feature: "feed",
    key: (w) => `wish:${w.to}:${w.occasion}`,
    request: (w) => ({ url: "/api/notices", method: "POST", json: { kind: "kudos", toEmail: w.to, body: w.body, occasion: w.occasion } }),
    message: (w) => `Wish to ${w.name} sends when this closes`,
    queryKey: ["feed"],
    apply: (d, w) => d && { ...d, celebrations: d.celebrations.map((c) => (c.email === w.to && c.type === w.occasion && c.today ? { ...c, wished: true } : c)) },
  });
}

// "New post": kudos, poll or quote; Feedback hands off to its own board. Events and announcements
// come from admins. Opened from a Celebrations card it is a private wish instead.
export function Composer({ people, start, onClose }: {
  people: Feed["people"];
  start?: { kind?: Kind; to?: string; occasion?: Occasion; years?: number };
  onClose: () => void;
}) {
  const occasion = start?.kind === "kudos" && start.to ? start.occasion : undefined;
  const post = usePostNotice();
  const sendWish = useSendWish();
  const [kind, setKind] = useState<Kind | null>(start?.kind ?? null);
  const [to, setTo] = useState(start?.to ?? "");
  const [search, setSearch] = useState("");
  const [text, setText] = useState(occasion === "birthday" ? "Happy birthday! Have a great one." : occasion === "anniversary" ? `Congratulations on ${start?.years ?? 1} year${(start?.years ?? 1) === 1 ? "" : "s"} at Innovin!` : "");
  const [options, setOptions] = useState(["", ""]);
  const [by, setBy] = useState("");
  const valid = (kind === "kudos" ? !!to && !!text.trim()
    : kind === "poll" ? !!text.trim() && options.every((o) => o.trim()) && !sameOptions(options)
    : !!text.trim());
  const toName = people.find((p) => p.email === to)?.name ?? "";
  const shown = people.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 8);
  const title = occasion === "anniversary" ? "Congratulate" : occasion ? "Send a wish" : kind ? KINDS.find(([k]) => k === kind)![1] : "New post";

  const submit = () => {
    if (!kind || !valid) return;
    if (occasion && to === start?.to) {
      sendWish({ to, name: toName || "them", occasion, body: text.trim() });
      onClose();
      return;
    }
    const body = kind === "kudos" ? { kind, toEmail: to, body: text.trim() }
      : kind === "poll" ? { kind, title: text.trim(), options: options.map((o) => o.trim()), closesOn: inDays(3) }
      : { kind, body: text.trim(), attribution: by.trim(), title: "", color: "purple", anonymous: false };
    post.mutate(body, { onSuccess: () => { toast.success("Posted"); onClose(); }, onError: (e) => toast.error(e.message) });
  };

  return (
    <Sheet open onClose={onClose} label={occasion ? title : "New post"}>
      {kind === "feedback" ? (
        <div className="m3-stack" style={{ gap: 10 }}>
          <h2 className="m3-title" style={{ fontSize: 20 }}>Feedback has its own board</h2>
          <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", color: "#2B3036" }}>Post with your name or anonymously. Everyone can add Me too, and admins mark it Planned or Done.</p>
          <div className="fd-handoff-actions">
            <Button variant="text" className="fd-handoff-back" onClick={() => setKind(null)}>Back</Button>
            <Link href="/feedback" className="fd-btn fd-btn-filled" style={{ textDecoration: "none" }} onClick={onClose}>Open Feedback</Link>
          </div>
        </div>
      ) : !kind ? (
        <div className="m3-stack" style={{ gap: 6 }}>
          <h2 className="m3-title" style={{ fontSize: 20, marginBottom: 4 }}>New post</h2>
          <div className="fd-kinds">
            {KINDS.map(([k, label, line, ini, bg, fg]) => (
              <button key={k} type="button" className="fd-lrow fd-kind" onClick={() => setKind(k)}>
                <span aria-hidden="true" className="fd-ini" style={{ background: bg, color: fg }}>{ini}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 600 }}>{label}<span className="fd-xs" style={{ display: "block", fontWeight: 500 }}>{line}</span></span>
              </button>
            ))}
          </div>
          <span className="fd-xs" style={{ marginTop: 6 }}>Events and announcements are posted by admins.</span>
        </div>
      ) : (
        <div className="m3-stack" style={{ gap: 12 }}>
          <h2 className="m3-title" style={{ fontSize: 20 }}>{title}</h2>
          {occasion && <span className="m3-small">Only they will see it, in their notifications.</span>}
          {kind === "kudos" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="m3-small" style={{ fontWeight: 600, color: "var(--m3-on-surface)" }}>To</span>
              {to ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="m3-chip m3-chip-neutral">{toName}</span>
                  {!occasion && <Button variant="text" onClick={() => setTo("")}>Change</Button>}
                </div>
              ) : (
                <>
                  <input aria-label="Search people" placeholder="Search people" value={search} onChange={(e) => setSearch(e.target.value)} style={field} />
                  <div role="group" aria-label="To" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {shown.map((p) => <button key={p.email} type="button" className="m3-btn m3-btn-outlined" style={{ height: 36, padding: "0 12px", fontSize: 14 }} onClick={() => setTo(p.email)}>{p.name}</button>)}
                    {shown.length === 0 && <span className="m3-small">Nobody by that name.</span>}
                  </div>
                </>
              )}
            </div>
          )}
          <Field label={kind === "kudos" ? (occasion ? "Your message" : "What did they do?") : kind === "poll" ? "Your question" : "The quote"} value={text} onChange={setText} multiline={kind !== "poll"} max={kind === "poll" ? 140 : kind === "kudos" ? 500 : 2000} />
          {kind === "poll" && (
            <div role="group" aria-label="Options" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {options.map((o, i) => (
                <div key={i} style={{ display: "flex", alignItems: "flex-end", gap: 4 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Field label={`Option ${i + 1}`} value={o} max={60} onChange={(v) => setOptions((all) => all.map((x, j) => (j === i ? v : x)))} />
                  </div>
                  {options.length > MIN_OPTIONS && (
                    <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => setOptions((all) => all.filter((_, j) => j !== i))}
                      style={{ flex: "none", width: 44, height: 48, border: 0, borderRadius: 12, background: "transparent", color: "var(--m3-on-surface-variant)", display: "grid", placeItems: "center", cursor: "pointer" }}>
                      <X size={20} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
              {options.every((o) => o.trim()) && sameOptions(options) && <span role="alert" className="m3-small" style={{ color: "var(--m3-error)" }}>Two options are the same.</span>}
              {options.length < MAX_OPTIONS && (
                <Button variant="text" style={{ alignSelf: "flex-start", height: 40, padding: "0 8px" }} onClick={() => setOptions((all) => [...all, ""])}>
                  <Plus size={18} aria-hidden="true" />Add option
                </Button>
              )}
            </div>
          )}
          {kind === "quote" && <Field label="Who said it? (optional)" value={by} onChange={setBy} max={120} />}
          {kind === "poll" && <span className="m3-small">Closes in 3 days. Results show to each person after they vote.</span>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            {!start?.kind && <Button variant="text" onClick={() => setKind(null)}>Back</Button>}
            {start?.kind && <Button variant="text" onClick={onClose}>Cancel</Button>}
            <Button disabled={!valid || post.isPending} onClick={submit}>{occasion ? "Send" : "Post"}</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
