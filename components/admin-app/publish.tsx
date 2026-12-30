"use client";
// Admin › Publish (board: AdminPublish): announcements and events, each with a composer, a live
// preview of what members see, and the list. Desktop is the board's three columns; phones stack
// them (no board). Tab, open row and Upcoming / Past live in the URL.
import { usePathname, useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { PublishAnnouncements } from "./publish-announcements";
import { PublishEvents } from "./publish-events";
import { Seg } from "./publish-ui";
import { PageHead } from "./ui";

export function PublishPage() {
  const params = useSearchParams();
  const pathname = usePathname();
  const replace = useWorkspaceReplace();
  const tab = params.get("tab") === "events" ? "events" : "announcements";
  const open = params.get("open");
  const when = params.get("when") === "past" ? "past" : "upcoming";
  const go = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) q.set(k, v); else q.delete(k); }
    const qs = q.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  const setOpen = (id: string | null) => go({ open: id });
  // The header's action slot is desktop-only, so phones get the same switch under the title.
  const tabs = <Seg label="What to publish" value={tab} options={[["announcements", "Announcements"], ["events", "Events"]]}
    onPick={(t) => go({ tab: t === "events" ? "events" : null, open: null, when: null, calendar: null })} />;
  return (
    <div className="pb-page">
      <PageHead title="Publish" eyebrow="ADMIN · TEAM UPDATES" sub="Post pinned announcements and events with Google Calendar invites." action={tabs} />
      <div className="pb-tabs-phone">{tabs}</div>
      {tab === "announcements"
        ? <PublishAnnouncements open={open} setOpen={setOpen} />
        : <PublishEvents open={open} setOpen={setOpen} when={when} setWhen={(w) => go({ when: w === "past" ? "past" : null, open: null })} />}
    </div>
  );
}
