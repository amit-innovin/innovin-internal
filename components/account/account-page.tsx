"use client";
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Avatar, QueryState } from "@/components/m3";
import { showUndoToast } from "@/components/m3/undo-toast";
import { useHeldSend, useInstantAction } from "@/lib/actions";
import { readError, send } from "@/lib/fetcher";
import { clearSpeakUpDraft } from "@/lib/speak-up";
import type { Pic } from "@/lib/picture-choices";
import { useAccount, type Account } from "@/lib/queries";
import { usePush } from "@/lib/use-push";
import { PicturePicker, type PictureChoice } from "./picture-picker";

// Account (boards AccountDesktop/AccountPhone): your picture, notifications, birthday and links.
// Name, team and email come from Zoho People and can't be changed here.

const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const usually = (days: number[]) => {
  const names = [...days].sort((a, b) => a - b).map((d) => DAY[d]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names.at(-1)}` : names[0];
};
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

async function signOut() {
  const res = await send("/api/auth/logout", { method: "POST" });
  if (!res.ok) {
    toast.error(await readError(res));
    return false;
  }
  clearSpeakUpDraft();
  window.location.assign("/");
  return true;
}

function Switch({ on, label, disabled, onClick }: { on: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="ac-switch" disabled={disabled} onClick={onClick}><i aria-hidden="true" /></button>;
}

const picMessage = (c: PictureChoice, before: Pic | null) =>
  c.kind === "photo" ? `Photo updated · ${c.kb} KB` : c.kind === "avatar" ? "Avatar updated" : before?.kind === "photo" ? "Photo removed" : "Using your initials";

function NotificationsCard({ a }: { a: Account }) {
  const push = usePush();
  const on = push.state === "on";
  const blocked = push.state === "denied", unsupported = push.state === "unsupported";
  async function flip(next: boolean, offerUndo: boolean) {
    const ok = next ? await push.enable() : await push.disable();
    if (ok && offerUndo) showUndoToast({ text: next ? "Notifications on for this browser" : "Notifications off on this browser", onUndo: () => void flip(!next, false) });
  }
  const sayHi = useInstantAction<boolean, Account>({
    feature: "account",
    queryKey: ["account"],
    request: (v) => ({ url: "/api/hi/setting", method: "POST", json: { on: v } }),
    apply: (d, v) => d && { ...d, sayHi: v },
    reverse: (v) => !v,
    message: (v) => (v ? "Say hi is on. Try it on People." : "Say hi is off"),
    also: [["days"]],
  });
  return (
    <>
      <h2 className="ac-h">NOTIFICATIONS</h2>
      <section className="ac-card" aria-label="Notifications">
        <div className="ac-row">
          <span className="ac-row-text">
            <b><span className="ac-wide-only">On this browser</span><span className="ac-phone-only">On this phone</span></b>
            <span className="m3-small">{unsupported ? "This browser can’t show them. Try Chrome or Edge, or install inhouse from Help." : "Tea round, events, kudos, invites, leave decisions"}</span>
          </span>
          <Switch on={on} label="Notifications on this browser" disabled={blocked || unsupported || push.busy} onClick={() => void flip(!on, true)} />
        </div>
        {blocked && (
          <p className="ac-blocked" role="status">
            <span className="ac-wide-only">Blocked in this browser&apos;s settings. Click the lock icon next to the address, allow notifications for inhouse, then come back.</span>
            <span className="ac-phone-only">Blocked in this browser&apos;s settings. Allow notifications for inhouse there, then come back.</span>
          </p>
        )}
        <div className="ac-row ac-sep">
          <span className="ac-row-text">
            <b>Say hi</b>
            <span className="m3-small">{a.sayHi ? "People in the office can wave or invite you, and you them. 10 a day." : "Off: nobody can wave at or invite you, and you can’t either."}</span>
          </span>
          <Switch on={a.sayHi} label="Say hi" onClick={() => sayHi(!a.sayHi)} />
        </div>
        <span className="m3-small ac-foot">Speak up updates are never sent as notifications.</span>
      </section>
    </>
  );
}

// Shows on the Feed unless hidden. The date comes from Zoho People (or an admin): day and month only.
function BirthdayCard({ a }: { a: Account }) {
  const on = !!a.birthday && !a.hideBirthday;
  const hide = useInstantAction<boolean, Account>({
    feature: "account",
    queryKey: ["account"],
    request: (v) => ({ url: "/api/account", method: "PATCH", json: { hideBirthday: v } }),
    apply: (d, v) => d && { ...d, hideBirthday: v },
    reverse: (v) => !v,
    message: (v) => (v ? "Birthday hidden from the Feed" : "Birthday shows on the Feed"),
    also: [["feed"], ["people"]],
  });
  const date = a.birthday ? `${Number(a.birthday.slice(3))} ${MONTH_NAMES[Number(a.birthday.slice(0, 2)) - 1]}` : null;
  return (
    <>
      <h2 className="ac-h">BIRTHDAY</h2>
      <section className="ac-card" aria-label="Birthday">
        <div className="ac-row">
          <span className="ac-row-text">
            <b>Show my birthday on the Feed</b>
            <span className="m3-small">{date ? `${date}${a.birthdaySource === "zoho" ? " · from Zoho People" : ""} · never the year` : "Zoho People has no birthday for you. Ask HR to add it."}</span>
          </span>
          <Switch on={on} label="Show my birthday on the Feed" disabled={!a.birthday} onClick={() => hide(on)} />
        </div>
        {a.birthday && <span className="m3-small ac-foot">{on ? "On your birthday, the Feed shows a card and people can send wishes." : "Hidden: no birthday card, and People shows “Hidden”."}</span>}
      </section>
    </>
  );
}

export function AccountPage() {
  const account = useAccount();
  const client = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const a = account.data;

  // Your picture reaches everyone, so it's held for 5 s with Undo before it's sent. Then every list
  // that shows people is refetched, so the new picture appears everywhere without a reload.
  const setPicture = useHeldSend<PictureChoice & { before: Pic | null }, Account>({
    feature: "account",
    key: () => "picture",
    request: ({ before: _before, ...c }) => ({ url: "/api/account/picture", method: "POST", json: c.kind === "photo" ? { kind: "photo", dataUrl: c.dataUrl } : c }),
    message: ({ before, ...c }) => picMessage(c, before),
    queryKey: ["account"],
    apply: (d, c) => d && { ...d, pic: c.kind === "photo" ? { kind: "photo", url: c.dataUrl } : c.kind === "avatar" ? { kind: "avatar", emoji: c.emoji } : { kind: "initials", tone: c.tone } },
    onSent: () => void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "account" }),
  });

  if (!a) return <div className="m3 m3-page m3-stack"><QueryState error={account.error} onRetry={() => account.refetch()} what="your account" /></div>;
  const days = a.officeDays.length ? usually(a.officeDays) : null;
  const out = (
    <button type="button" className="ac-signout" disabled={signingOut} onClick={async () => { setSigningOut(true); if (!(await signOut())) setSigningOut(false); }}>
      {signingOut ? "Signing out…" : "Sign out"}
    </button>
  );
  return (
    <div className="m3 m3-page ac-page">
      <div className="ac-left">
        <span className="ac-eyebrow ac-wide-only">ACCOUNT</span>
        <div className="ac-phone-only ac-back-row">
          <Link href="/browse" className="ac-back" aria-label="Back to Browse"><ArrowLeft size={22} aria-hidden="true" /></Link>
          <span className="ac-back-label">Account</span>
        </div>
        <section className="ac-profile" aria-label="Your profile">
          <button type="button" className="ac-pic" onClick={() => setPicking(true)} aria-label="Change your photo or avatar" title="Change picture">
            <Avatar name={a.name} pic={a.pic} size={120} className="ac-pic-img" />
            <span className="ac-pic-edit" aria-hidden="true">Change</span>
            <span className="ac-pic-badge" aria-hidden="true">📷</span>
          </button>
          <h1 className="ac-name">{a.name}</h1>
          <span className="ac-meta">{a.team ? `${a.team} · ` : ""}{a.email}</span>
          {days && <Link href="/days" className="ac-days">Usually in {days} ›</Link>}
          <span className="m3-small">Name, team and email come from Zoho People.</span>
        </section>
        <span className="ac-wide-only">{out}</span>
      </div>
      <div className="ac-right">
        <NotificationsCard a={a} />
        <BirthdayCard a={a} />
        <h2 className="ac-h">MORE</h2>
        <section className="ac-card" aria-label="More">
          <Link href="/days" className="ac-row ac-link"><span className="ac-row-text"><b>Usual office days</b><span className="m3-small">{days ? `${days} · change on Days` : "Pick them on Days"}</span></span><span aria-hidden="true">›</span></Link>
          <Link href="/help" className="ac-row ac-link ac-sep"><span className="ac-row-text"><b>How inhouse works</b><span className="m3-small">Install, privacy, what we measure</span></span><span aria-hidden="true">›</span></Link>
          {a.role === "admin" && <a href="/admin" className="ac-row ac-link ac-sep"><span className="ac-row-text"><b>Admin app</b><span className="m3-small">Switch to the admin app</span></span><span aria-hidden="true">›</span></a>}
        </section>
        <span className="ac-phone-only">{out}</span>
      </div>
      {picking && (
        <PicturePicker name={a.name} pic={a.pic} defaultTone={a.defaultTone} onClose={() => setPicking(false)}
          onPick={(c) => { setPicking(false); setPicture({ ...c, before: a.pic }); }} />
      )}
    </div>
  );
}
