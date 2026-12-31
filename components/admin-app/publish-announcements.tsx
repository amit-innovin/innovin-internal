"use client";
// Publish › Announcements (board: AdminPublish): compose with a live preview, then the Published list
// with who has read each important one, Nudge, Edit and Delete.
import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useHeldSend } from "@/lib/actions";
import { pinDate, nudgeLabel, type PinChoice } from "@/lib/publish";
import { announcementsKey, useAdminOverview, useAnnouncements, useDeleteAnnouncement, type AdminAnnouncement } from "@/lib/queries";
import { Empty, istDate, ListState, People, useRowKeys, type PubParams } from "./publish-ui";
import { PublishPreview } from "./publish-preview";
import { Switch, dayLabel, todayIST } from "./ui";

type New = { nonce: string; title: string; body: string; important: boolean; pinnedUntil: string };
type Edit = { id: string; title: string; body: string; important: boolean };
type Nudge = { id: string; n: number };
const PINS: [PinChoice, string][] = [["none", "Don’t pin"], ["tomorrow", "Until tomorrow"], ["week", "For a week"], ["pick", "Pick a date"]];

export function PublishAnnouncements({ open, setOpen }: PubParams) {
  const qc = useQueryClient();
  const list = useAnnouncements();
  const total = useAdminOverview().data?.total;
  const del = useDeleteAnnouncement();
  const today = todayIST();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [important, setImportant] = useState(true);
  const [pin, setPin] = useState<PinChoice>("none");
  const [picked, setPicked] = useState("");
  const [edit, setEdit] = useState<{ id: string; title: string; body: string } | null>(null);
  const [delAsk, setDelAsk] = useState<string | null>(null);
  const rows = useRowKeys();

  const pinUntil = pinDate(pin, today, picked);
  const pickBad = pin === "pick" && !!picked && picked < today;
  const cant = !title.trim() || !body.trim() || pickBad || (pin === "pick" && !picked);
  const refresh = () => {
    for (const queryKey of [announcementsKey, ["feed"], ["announcements", "important"], ["admin", "overview"]]) void qc.invalidateQueries({ queryKey });
  };

  const publish = useHeldSend<New>({
    feature: "admin_publish",
    key: (v) => `publish:${v.nonce}`,
    request: ({ nonce: _n, pinnedUntil, ...v }) => ({ url: "/api/announcements", method: "POST", json: { ...v, ...(pinnedUntil ? { pinnedUntil } : {}) } }),
    message: (v) => `Publishing “${v.title}”${total ? ` to ${total} people` : ""}…`,
    onSent: refresh,
    // Undo puts the draft back.
    onUndo: (v) => { setTitle(v.title); setBody(v.body); setImportant(v.important); setPin(v.pinnedUntil ? "pick" : "none"); setPicked(v.pinnedUntil); },
  });
  const save = useHeldSend<Edit, AdminAnnouncement[]>({
    feature: "admin_publish",
    key: (v) => `edit:${v.id}`,
    request: (v) => ({ url: "/api/announcements", method: "POST", json: { action: "edit", id: v.id, title: v.title, body: v.body } }),
    message: (v) => (v.important ? "Updating it · it pops up again for everyone…" : "Updating it · members see “edited”…"),
    queryKey: announcementsKey,
    apply: (data, v) => data?.map((a) => a.id !== v.id ? a : {
      ...a, title: v.title, body: v.body, editedAt: new Date().toISOString(),
      ...(a.important ? { seen: 0, seenBy: [], notYet: [...(a.seenBy ?? []), ...(a.notYet ?? [])].sort() } : {}),
    }),
    onSent: refresh,
  });
  const nudge = useHeldSend<Nudge, AdminAnnouncement[]>({
    feature: "admin_publish",
    key: (v) => `nudge:announcement:${v.id}`,
    request: (v) => ({ url: "/api/admin/publish-nudge", method: "POST", json: { kind: "announcement", id: v.id } }),
    message: (v) => `Nudging ${v.n} ${v.n === 1 ? "person" : "people"} to read it…`,
    queryKey: announcementsKey,
    apply: (data, v) => data?.map((a) => (a.id === v.id ? { ...a, lastNudged: new Date().toISOString() } : a)),
  });

  const submit = () => {
    if (cant) return;
    const v: New = { nonce: crypto.randomUUID(), title: title.trim(), body: body.trim(), important, pinnedUntil: pinUntil };
    setTitle(""); setBody(""); setImportant(true); setPin("none"); setPicked("");
    publish(v);
  };

  return (
    <div className="pb-cols">
      <section className="pb-card pb-compose" aria-labelledby="pb-an-h">
        <h2 id="pb-an-h" className="pb-h2">New announcement</h2>
        <div className="m3a-fcol">
          <div className="pb-lbl-row"><label htmlFor="pb-an-t" className="m3a-lbl">Title</label><span className="m3-small">{title.length}/120</span></div>
          <input id="pb-an-t" className="m3a-field" maxLength={120} placeholder="Office closed on Friday" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="m3a-fcol">
          <div className="pb-lbl-row"><label htmlFor="pb-an-b" className="m3a-lbl">Message</label><span className="m3-small">{body.length}/500</span></div>
          <textarea id="pb-an-b" className="m3a-field pb-area" rows={4} maxLength={500} placeholder="What people need to know" value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="pb-imp" data-on={important || undefined}>
          <span><b id="pb-an-imp">Important</b><span className="m3-small">{important ? "Pops up once for everyone when they next open the app, then stays on the Feed." : "Just appears in the Feed. No pop-up."}</span></span>
          <Switch labelledBy="pb-an-imp" on={important} onToggle={() => setImportant(!important)} />
        </div>
        <div className="m3a-fcol">
          <span id="pb-an-pin" className="m3a-lbl">Pin to the top of the Feed until (optional)</span>
          <div role="radiogroup" aria-labelledby="pb-an-pin" className="pb-chips">
            {PINS.map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={pin === k} className="m3a-chip" onClick={() => setPin(k)}>
                {pin === k && k !== "none" && k !== "pick" ? `✓ ${label}` : label}
              </button>
            ))}
          </div>
          {pin === "pick" && <input type="date" className="m3a-field" aria-label="Pin until" min={today} value={picked} onChange={(e) => setPicked(e.target.value)} />}
          {pickBad && <p role="alert" className="m3a-alert">Pick today or a later date.</p>}
        </div>
        <div className="pb-submit">
          <button type="button" className="m3-btn m3-btn-filled" disabled={cant} onClick={submit}>Publish announcement</button>
          <span className="m3-small">Held 5 s, you can undo.</span>
        </div>
      </section>

      <PublishPreview draft={{ kind: "announcement", title, body, important, pinUntil }} />

      <section className="pb-list" aria-label="Published" ref={rows}>
        <div className="pb-head-row"><h2 className="pb-h2">Published</h2><span className="m3-small pb-wide-only">j / k to move · Enter opens</span></div>
        <ListState what="announcements" loading={!list.data} error={list.error} onRetry={() => list.refetch()} />
        {list.data?.length === 0 && <Empty icon="📣" text="Nothing published." sub="Your first announcement shows here with who has seen it." />}
        {list.data?.map((a) => {
          const isOpen = open === a.id;
          const editing = isOpen && edit?.id === a.id;
          const seenBy = a.seenBy ?? [], notYet = a.notYet ?? [];
          const everyone = seenBy.length + notYet.length;
          const all = a.important && notYet.length === 0;
          const pinned = !!a.pinnedUntil && a.pinnedUntil >= today;
          const nudgedToday = !!a.lastNudged && istDate(a.lastNudged) === today;
          const editBad = !!edit && (!edit.title.trim() || !edit.body.trim());
          return (
            <article key={a.id} className="pb-card pb-item" data-open={isOpen || undefined}>
              <button type="button" className="pb-row" data-row aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : a.id); setEdit(null); setDelAsk(null); }}>
                <span className="pb-ic" aria-hidden="true" data-imp={a.important || undefined}>📣</span>
                <span className="pb-row-text"><b>{a.title}</b><span className="m3-small">Posted {istDate(a.createdAt) === today ? "today" : dayLabel(istDate(a.createdAt))}{a.editedAt ? " · edited" : ""}</span></span>
                <span className="pb-chev" aria-hidden="true">›</span>
              </button>
              {!editing && a.body && <p className="pb-body">{a.body}</p>}
              <div className="pb-tags">
                {a.important ? <span className="pb-tag pb-tag-imp">Important · pops up</span> : <span className="pb-tag">Feed post · no pop-up</span>}
                {pinned && <span className="pb-tag pb-tag-pin">📌 Pinned until {dayLabel(a.pinnedUntil!)}</span>}
                <span className="pb-grow" />
                {a.important && everyone > 0 && (
                  <span className="pb-seen" data-all={all || undefined}>
                    <span className="pb-seen-bar" aria-hidden="true"><span style={{ width: `${Math.round((seenBy.length / everyone) * 100)}%` }} /></span>
                    {all ? "Seen by everyone" : `Seen by ${seenBy.length} of ${everyone}`}
                  </span>
                )}
              </div>
              {isOpen && (
                <div className="pb-open">
                  {editing && edit && (
                    <div className="pb-edit">
                      <input className="m3a-field" aria-label="Title" maxLength={120} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
                      <textarea className="m3a-field pb-area" aria-label="Message" rows={3} maxLength={500} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
                      <div className="pb-edit-note" data-imp={a.important || undefined}>
                        <span aria-hidden="true">{a.important ? "🔔" : "✏️"}</span>
                        <span>{a.important
                          ? `Members see “edited”. It’s Important, so it pops up again for everyone, including the ${seenBy.length} who already saw it. Seen-by starts over.`
                          : "Members see “edited” on the Feed post. It doesn’t pop up."}</span>
                      </div>
                      <div className="pb-acts">
                        <button type="button" className="m3-btn m3-btn-text" onClick={() => setEdit(null)}>Cancel</button>
                        <button type="button" className="m3-btn m3-btn-filled" disabled={editBad}
                          onClick={() => { save({ id: a.id, title: edit.title.trim(), body: edit.body.trim(), important: !!a.important }); setEdit(null); }}>
                          {a.important ? "Save and pop up again" : "Save changes"}
                        </button>
                      </div>
                    </div>
                  )}
                  {a.important && (
                    <div className="pb-ppl-two">
                      <People label="Seen" names={seenBy} tone="go" />
                      <div className="pb-ppl-col-wrap">
                        <People label="Not yet" names={notYet} tone="none" />
                        {notYet.length > 0 && (
                          <button type="button" className={`m3-btn ${nudgedToday ? "m3-btn-tonal" : "m3-btn-filled"} pb-nudge`} disabled={nudgedToday}
                            onClick={() => nudge({ id: a.id, n: notYet.length })}>
                            {nudgeLabel(notYet.length, a.lastNudged ?? null, today, istDate)}
                          </button>
                        )}
                        <span className="m3-small">{all ? "Everyone has opened it." : `${a.lastNudged ? `Last nudged ${dayLabel(istDate(a.lastNudged))}. ` : ""}A nudge is a push saying “1 announcement to read”.`}</span>
                      </div>
                    </div>
                  )}
                  {delAsk === a.id ? (
                    <div role="group" aria-label="Confirm delete" className="pb-confirm">
                      <span>Delete it from everyone's app?</span>
                      <button type="button" className="m3-btn m3-btn-text" onClick={() => setDelAsk(null)}>Keep</button>
                      <button type="button" className="m3-btn m3a-btn-danger" disabled={del.isPending}
                        onClick={() => del.mutate({ action: "delete", id: a.id }, { onSuccess: () => { setDelAsk(null); setOpen(null); toast(`“${a.title}” deleted`); }, onError: (e) => toast.error(e.message) })}>Delete</button>
                    </div>
                  ) : !editing && (
                    <div className="pb-acts">
                      <button type="button" className="m3-btn m3-btn-outlined" onClick={() => setEdit({ id: a.id, title: a.title, body: a.body })}>Edit</button>
                      <button type="button" className="m3-btn m3-btn-text pb-danger-text" aria-label={`Delete ${a.title}`} onClick={() => setDelAsk(a.id)}>Delete</button>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
