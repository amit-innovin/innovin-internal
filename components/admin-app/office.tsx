"use client";
// Admin › Office (board: AdminOffice): closed days, tea and snack times, and the snack shelf, as
// three tabs (tab in the URL).
import { useSearchParams } from "next/navigation";
import { useWorkspaceReplace } from "@/components/m3/workspace-link";
import { ClosedDays } from "./office-closed";
import { TeaTimes } from "./office-times";
import { SnackShelf } from "./snack-shelf";
import { Seg } from "./publish-ui";
import { PageHead } from "./ui";

type Tab = "closed" | "tea" | "shelf";
const TABS: [Tab, string][] = [["closed", "Closed days"], ["tea", "Tea & snack times"], ["shelf", "Snack shelf"]];

export function OfficePage() {
  const params = useSearchParams();
  const replace = useWorkspaceReplace();
  const tab: Tab = TABS.map(([t]) => t).find((t) => t === params.get("tab")) ?? "closed";
  const tabs = <span className="of-seg"><Seg label="Office settings" value={tab} onPick={(t) => replace(t === "closed" ? "/admin/office" : `/admin/office?tab=${t}`, { scroll: false })} options={TABS} /></span>;
  return (
    <div className="of-page">
      <PageHead title="Office" eyebrow="Admin · Operations" sub="Closed days, tea round timings, and daily snack orders." action={tabs} />
      <div className="of-tabs-phone">{tabs}</div>
      {tab === "closed" && <ClosedDays />}
      {tab === "tea" && <TeaTimes />}
      {tab === "shelf" && <SnackShelf />}
    </div>
  );
}
