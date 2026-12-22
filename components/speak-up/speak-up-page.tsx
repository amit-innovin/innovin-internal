"use client";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { HR_COMMITTEE } from "@/lib/hr-contacts";
import { fetchJSON, readError, send } from "@/lib/fetcher";
import { clearSpeakUpDraft, readSpeakUpDraft, SPEAK_UP_MAX, SPEAK_UP_TOPICS, speakUpTip, writeSpeakUpDraft } from "@/lib/speak-up";
import type { GrievanceStatus } from "@/lib/types";

type Mine = { id: string; body: string; status: GrievanceStatus; topic?: string | null; reply?: string | null; createdAt: string; updatedAt?: string };
const ref = (id: string) => `SU-${id.replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase()}`;
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const STATUS: Record<GrievanceStatus, { label: string; step: number }> = { open: { label: "Sent", step: 1 }, in_progress: { label: "In progress", step: 2 }, resolved: { label: "Resolved", step: 3 } };
const STEPS = ["Sent", "In progress", "Resolved"];
const SAVE_MS = 700;

// "phone" on phones, "device" on laptops, as the canvas words it. Only one is ever displayed.
const Where = ({ phone, desk }: { phone: string; desk: string }) => <><span className="su-ph">{phone}</span><span className="su-dk">{desk}</span></>;

// The draft lives only in this browser (lib/speak-up.ts): restored on load, saved a moment after
// typing stops, removed when the text is cleared, on Send and on sign-out.
function useSpeakUpDraft() {
  const [topic, setTopic] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<"none" | "saving" | "kept">("none");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const draft = readSpeakUpDraft();
    if (draft) { setTopic(draft.topic); setText(draft.text); setSaved("kept"); }
    return () => clearTimeout(timer.current);
  }, []);

  const save = (nextTopic: string | null, nextText: string) => {
    clearTimeout(timer.current);
    if (!nextText.trim()) { writeSpeakUpDraft(nextTopic, ""); setSaved("none"); return; }
    setSaved("saving");
    timer.current = setTimeout(() => setSaved(writeSpeakUpDraft(nextTopic, nextText) ? "kept" : "none"), SAVE_MS);
  };
  const changeText = (value: string) => { const v = value.slice(0, SPEAK_UP_MAX); setText(v); save(topic, v); };
  const changeTopic = (value: string | null) => { setTopic(value); if (text.trim()) save(value, text); };
  const clear = () => { clearTimeout(timer.current); clearSpeakUpDraft(); setText(""); setTopic(null); setSaved("none"); };
  return { topic, text, saved, changeText, changeTopic, clear };
}

// Speak up (canvas: SpeakUpPhone, SpeakUpDesktop): a private, anonymous message to admins. Admins see
// the topic, the message and the day; never a name, email, device or time. Works signed out too.
// Nothing on this page is measured, and the draft and the tips never leave the device.
export function SpeakUpPage({ name }: { name: string | null }) {
  const signedIn = name !== null;
  const client = useQueryClient();
  const mine = useQuery({ queryKey: ["grievances", "mine"], queryFn: () => fetchJSON<Mine[]>("/api/grievances?scope=mine") });
  const draft = useSpeakUpDraft();
  const [sentRef, setSentRef] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const tip = useMemo(() => speakUpTip(draft.text), [draft.text]);
  const count = draft.text.length;
  const ready = draft.text.trim().length > 0 && !busy;

  const submit = async () => {
    if (sending.current || !draft.text.trim()) return;
    sending.current = true; setBusy(true);
    try {
      const res = await send("/api/grievances", { method: "POST", json: { body: draft.text.trim(), topic: draft.topic } });
      if (!res.ok) { toast.error(await readError(res)); return; } // the draft stays
      const row = (await res.json()) as Mine;
      draft.clear();
      setSentRef(ref(row.id)); setFreshId(row.id);
      client.invalidateQueries({ queryKey: ["grievances", "mine"] });
    } catch {
      toast.error("Couldn’t send. Check your connection and try again.");
    } finally {
      sending.current = false; setBusy(false);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
  };

  return (
    <div className="m3 m3-page su">
      <header className="su-head">
        {signedIn && <Link href="/browse" className="su-back" aria-label="Back"><ArrowLeft size={22} aria-hidden="true" /></Link>}
        {!signedIn && <span className="su-word">inhouse</span>}
        <h1 className="su-title">Speak up</h1>
        <span className="su-tag">ANONYMOUS</span>
      </header>

      <div className="su-grid">
        <div className="su-col">
          <section className="su-promise">
            <span aria-hidden="true" className="su-shield">🛡</span>
            <span>Admins see the topic, your message and the day. Never your name, email, device or the time. {signedIn ? "Being signed in doesn’t change that." : "You’re not signed in, and you don’t need to be."}</span>
          </section>

          {sentRef ? (
            <section role="status" className="su-sent">
              <span aria-hidden="true" className="su-env">✉️</span>
              <span aria-hidden="true" className="su-tick">✓</span>
              <b className="su-sent-title">Sent. Thank you for saying it.</b>
              <span className="su-sent-text">Reference <b className="su-ref">{sentRef}</b>. If an admin replies, it shows <Where phone="below, on this phone only." desk="on the right, on this device only." /></span>
              <button type="button" className="su-again" onClick={() => setSentRef(null)}>Write another</button>
            </section>
          ) : (
            <section className="su-write" aria-label="Write to admins">
              <div className="su-field">
                <b className="su-label" id="su-topic">What’s it about?</b>
                <div role="group" aria-label="Topic" className="su-chips">
                  {SPEAK_UP_TOPICS.map((t) => (
                    <button key={t} type="button" className="su-chip" aria-pressed={draft.topic === t} onClick={() => draft.changeTopic(draft.topic === t ? null : t)}>{t}</button>
                  ))}
                </div>
              </div>
              <div className="su-field">
                <div className="su-row">
                  <label htmlFor="su-text" className="su-label">What’s going on?</label>
                  {draft.saved !== "none" && <span className={`su-draft${draft.saved === "kept" ? " is-kept" : ""}`}>{draft.saved === "kept" ? <>✓ Draft kept on <Where phone="this phone" desk="this device" /></> : "Saving…"}</span>}
                </div>
                <textarea id="su-text" aria-label="Your message" className={`su-text${count ? "" : " is-empty"}`} value={draft.text} maxLength={SPEAK_UP_MAX} onChange={(e) => draft.changeText(e.target.value)} onKeyDown={onKey} placeholder="Write it the way you’d say it. Leave out details that point to you." />
                <div className="su-row su-meta">
                  <span>{count ? <>It stays here if you close the <Where phone="app" desk="tab" />.</> : <>Your draft stays on <Where phone="this phone" desk="this device" /> until you send it.</>}</span>
                  <span className={`su-count${count > 1900 ? " is-near" : ""}`}>{count} / {SPEAK_UP_MAX}</span>
                </div>
              </div>
              {tip && <div className="su-tip"><b aria-hidden="true">!</b><span>{tip}</span></div>}
              <div className="su-send-row">
                <span className="su-keys">Ctrl + Enter sends</span>
                <button type="button" className="su-send" disabled={!ready} onClick={() => void submit()}>{busy ? "Sending…" : "Send anonymously"}</button>
              </div>
            </section>
          )}
        </div>

        <div className="su-col">
          {mine.isError && (
            <div role="alert" className="su-card">
              <span>Couldn’t load your reports: {mine.error.message}</span>
              <button type="button" className="su-again" onClick={() => mine.refetch()}>Try again</button>
            </div>
          )}
          {(mine.data?.length ?? 0) > 0 && (
            <section aria-labelledby="su-mine" className="su-field">
              <div className="su-row"><h2 id="su-mine" className="su-h2">My reports</h2><span className="su-muted">Only <Where phone="this phone" desk="this device" /> sees these</span></div>
              {mine.data!.map((g) => {
                const st = STATUS[g.status] ?? STATUS.open;
                return (
                  <article key={g.id} className={`su-report${g.id === freshId ? " is-fresh" : ""}`}>
                    <div className="su-row"><b className="su-rtitle">{g.topic ?? "General"} · {ref(g.id)}</b><span className={`su-pill is-${g.status}`}>{st.label}</span></div>
                    <span className="su-rbody">{g.body.length > 90 ? `${g.body.slice(0, 90)}…` : g.body}</span>
                    <div className="su-steps" role="img" aria-label={`Status: ${st.label}, step ${st.step} of 3`}>
                      {STEPS.map((label, i) => (
                        <span key={label} className="su-step"><span className={`su-bar${i < st.step ? (st.step === 3 ? " is-done" : " is-on") : ""}`} /><span className="su-step-label">{label}</span></span>
                      ))}
                    </div>
                    {g.reply && (
                      <div className="su-reply"><b>Admin reply{g.updatedAt ? ` · ${day(g.updatedAt)}` : ""}</b><span>{g.reply}</span></div>
                    )}
                  </article>
                );
              })}
            </section>
          )}
          {HR_COMMITTEE.length > 0 && (
            <section aria-label="HR committee" className="su-field">
              <h2 className="su-h2">Rather talk to someone?</h2>
              <div className="su-hr">
                {HR_COMMITTEE.map((c) => (
                  <div key={c.name} className="su-hr-row">
                    <span className="su-ini" aria-hidden="true">{c.name.split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</span>
                    <span className="su-hr-who"><b>{c.name}</b><span className="su-muted">{c.role}</span></span>
                    {c.email && <a href={`mailto:${c.email}`} className="su-ic" aria-label={`Email ${c.name}`}><Mail size={18} aria-hidden="true" /></a>}
                    {c.phone && <a href={`tel:${c.phone.replace(/\s+/g, "")}`} className="su-ic" aria-label={`Call ${c.name}`}><Phone size={18} aria-hidden="true" /></a>}
                  </div>
                ))}
              </div>
              <span className="su-muted">HR committee. Talking to them isn’t anonymous; this page is.</span>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
