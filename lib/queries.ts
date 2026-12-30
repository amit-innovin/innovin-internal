"use client";
import { sentLabel } from "@/lib/hi";
import type { HiKind } from "@/lib/types";
import type { Pic } from "@/lib/picture-choices";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminWifiCheck, AdminWifiReport, MyWifiCheck, MyWifiReport } from "./wifi-view";
import type { AreaToday, Patterns } from "./wifi-checks";
import { fetchJSON, readError, send } from "@/lib/fetcher";
import type { EventView } from "@/lib/event-view";
import { LIVE_MS, live } from "@/lib/live";
import { useHeldSend } from "@/lib/actions";
import type { PeopleDirectory, WhoIsAround } from "@/lib/around-data";
import type { DaysView } from "@/lib/days";
import type { Notification } from "@/lib/notifications";
import type { WorkspaceData } from "@/lib/workspace";

export const queryKeys = {
  notifications: ["notifications"] as const,
  days: (month?: string) => (month ? (["days", month] as const) : (["days"] as const)),
  around: ["around"] as const,
  workspace: ["workspace"] as const,
};

export type NotificationFeed = { items: Notification[]; unread: number; lastSeen: string | null };

export const isUnread = (item: Notification, lastSeen: string | null) => !lastSeen || item.at > lastSeen;

export function useNotifications() {
  return useQuery({ queryKey: queryKeys.notifications, queryFn: () => fetchJSON<NotificationFeed>("/api/notifications") });
}

// Marks everything read straight away and puts it back if the server says no.
export function useMarkNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await send("/api/notifications", { method: "POST" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onMutate: async () => {
      await client.cancelQueries({ queryKey: queryKeys.notifications });
      const before = client.getQueryData<NotificationFeed>(queryKeys.notifications);
      if (before) client.setQueryData<NotificationFeed>(queryKeys.notifications, { ...before, unread: 0, lastSeen: new Date().toISOString() });
      return { before };
    },
    onError: (_error, _vars, context) => {
      if (context?.before) client.setQueryData(queryKeys.notifications, context.before);
    },
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.notifications }),
  });
}

// ---- who's around today (remote and on leave; the office list comes with useDays) ----
export function useAround(enabled = true) {
  return useQuery({ queryKey: queryKeys.around, queryFn: () => fetchJSON<WhoIsAround>("/api/around"), enabled, staleTime: 60_000 });
}

export function useDirectory() {
  return useQuery({ queryKey: ["directory"], queryFn: () => fetchJSON<PeopleDirectory>("/api/directory"), staleTime: 60_000 });
}

// ---- office days ----
export function useDays(month?: string, enabled = true) {
  return useQuery({ queryKey: queryKeys.days(month ?? "current"), queryFn: () => fetchJSON<DaysView>(month ? `/api/days?month=${month}` : "/api/days"), enabled });
}

// The server refuses an office mark it can't verify; `code` says why so the screen can ask
// for a location or explain that the person is outside the office.
export class MarkDayError extends Error {
  constructor(message: string, public code?: string, public distanceM?: number) { super(message); }
}
export type MarkDayInput = { mode: "office" | "remote" | "out" | "none"; date?: string; lat?: number; lng?: number; accuracyM?: number };

// Tea or a snack pick taken off today's order because you're no longer in the office.
export type Dropped = { tea: boolean; snack: boolean };

export function useMarkDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: MarkDayInput) => {
      const res = await send("/api/days", { method: "POST", json: input });
      if (!res.ok) {
        const body = await res.clone().json().catch(() => null);
        throw new MarkDayError(await readError(res), body?.code, body?.distanceM);
      }
      return (await res.json()) as DaysView & { dropped?: Dropped };
    },
    // Every screen that shows days (Home, Days, any month, notifications, and Admin views) refetches.
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: queryKeys.days() }), client.invalidateQueries({ queryKey: ["notifications"] }), client.invalidateQueries({ queryKey: ["admin"] }), client.invalidateQueries({ queryKey: ["tea"] }), client.invalidateQueries({ queryKey: ["snacks"] })]),
  });
}

// Plans one future day in or out. The server answers with that month's view.
export function usePlanDay() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { date: string; planned: boolean }) => {
      const res = await send("/api/days/plan", { method: "PATCH", json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as DaysView;
    },
    onSuccess: (view) => {
      client.setQueryData(queryKeys.days(view.month), view);
      return client.invalidateQueries({ queryKey: queryKeys.days() });
    },
  });
}

// Days › Request a fix: ask an admin to change a past day, or withdraw the ask. Both return the month.
export type FixReason = import("@/lib/types").FixReason;
function useFixWrite<T>(method: "POST" | "DELETE") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const res = await send("/api/days/fix", { method, json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as DaysView;
    },
    onSuccess: (view) => {
      client.setQueryData(queryKeys.days(view.month), view);
      return client.invalidateQueries({ queryKey: queryKeys.days() });
    },
  });
}
export const useRequestFix = () => useFixWrite<{ date: string; to: "office" | "remote"; reason: FixReason }>("POST");
export const useWithdrawFix = () => useFixWrite<{ id: string }>("DELETE");

// Say hi (Home's Wave, People's profile): held, because it reaches someone else. Nothing goes until
// the Undo toast runs out; meanwhile the person shows what you sent and today's count drops.
export type HiSend = { email: string; name: string; kind: HiKind; time?: string; text: string };
export function useSayHi() {
  return useHeldSend<HiSend, DaysView>({
    feature: "today",
    key: (v) => `hi:${v.kind}:${v.email}`,
    request: (v) => ({ url: "/api/hi", method: "POST", json: { to: v.email, kind: v.kind, ...(v.time ? { time: v.time } : {}) } }),
    message: (v) => v.text,
    queryKey: queryKeys.days("current"),
    apply: (d, v) => (d ? { ...d, sent: { ...d.sent, [v.email]: sentLabel({ kind: v.kind, atTime: v.time ?? null }) }, hiLeft: Math.max(0, d.hiLeft - 1) } : d),
  });
}

// Home › In the office and People's rows: one-tap Wave.
export function useWave() {
  const send = useSayHi();
  return (v: { email: string; name: string }) => send({ ...v, kind: "wave", text: `Waving at ${v.name}…` });
}

export type ClosedDay = { date: string; reason: string; createdBy: string; createdAt: string };
export function useClosedDays() {
  return useQuery({ queryKey: ["closed-days"], queryFn: () => fetchJSON<ClosedDay[]>("/api/admin/closed-days") });
}
function useClosedDayWrite(method: "POST" | "DELETE") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { date: string; reason?: string }) => {
      const res = await send("/api/admin/closed-days", { method, json: input });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: async () => {
      // A first load still in flight would otherwise answer with the list from before this change.
      await client.cancelQueries({ queryKey: ["closed-days"] });
      return Promise.all([client.invalidateQueries({ queryKey: ["closed-days"] }), client.invalidateQueries({ queryKey: queryKeys.days() })]);
    },
  });
}
export type HolidayYear = { year: number; fromZoho: boolean; days: { date: string; name: string }[] };
export const useHolidays = () => useQuery({ queryKey: ["admin", "holidays"], queryFn: () => fetchJSON<HolidayYear[]>("/api/admin/holidays") });
export const useAddClosedDay = () => useClosedDayWrite("POST");
export const useRemoveClosedDay = () => useClosedDayWrite("DELETE");

export function useSetOfficeDays() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (officeDays: number[]) => {
      const res = await send("/api/days", { method: "PATCH", json: { officeDays } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: queryKeys.days() }), client.invalidateQueries({ queryKey: ["account"] })]),
  });
}

// Events, announcements and the steps board. Shared with the legacy screens' API until the
// Feed and Steps screens get their own.
export function useWorkspace() {
  return useQuery({ queryKey: queryKeys.workspace, queryFn: () => fetchJSON<WorkspaceData>("/api/workspace") });
}

// ---- leave (read-only here; apply in Zoho People) ----
export type LeaveBalances = { signedIn: boolean; applyUrl?: string; ledger?: { type: "cl" | "sl" | "el" | "fl"; entitled: number; used: number; pending: number; remaining: number }[]; source?: "zoho-snapshot" | "app-only"; asOf?: string | null; zoho?: import("./zoho-people").ZohoLeaveResult };
export type MyLeaveRequest = { id: string; type: "leave" | "wfh"; leaveType: string | null; halfDay: boolean; days: number; startDate: string; endDate: string; status: "pending" | "approved" | "rejected" | "cancelled"; reason?: string; decisionNote?: string };

export function useLeaveBalances() {
  return useQuery({ queryKey: ["leave"], queryFn: () => fetchJSON<LeaveBalances>("/api/leave") });
}
export function useMyLeaveRequests() {
  return useQuery({ queryKey: ["away", "mine"], queryFn: () => fetchJSON<MyLeaveRequest[]>("/api/away?scope=mine") });
}

// ---- generic write: POST/PATCH/DELETE a JSON body, then refresh (or replace) the query ----
export function useSend<TInput = unknown, TOut = unknown>(key: readonly unknown[], url: string, method: "POST" | "PATCH" | "DELETE", opts: { replace?: boolean; also?: (readonly unknown[])[] } = {}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: TInput) => {
      const res = await send(url, { method, json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json().catch(() => null)) as TOut;
    },
    onSuccess: (data) => {
      if (opts.replace && data) client.setQueryData(key, data);
      else client.invalidateQueries({ queryKey: key });
      for (const k of opts.also ?? []) client.invalidateQueries({ queryKey: k });
    },
  });
}

export type { Feed, FeedPost } from "@/lib/feed";
export const useFeed = (options: { refetchOnMount?: boolean | "always" } = {}) => useQuery({ queryKey: ["feed"], queryFn: () => fetchJSON<import("@/lib/feed").Feed>("/api/feed"), ...options });

type FeedData = import("@/lib/feed").Feed;
function useFeedWrite<T>(url: string, method: "POST" | "PATCH" | "DELETE", also: (readonly unknown[])[] = []) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const res = await send(url, { method, json: input });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => Promise.all([["feed"], ...also].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
export const usePostNotice = () => useFeedWrite<Record<string, unknown>>("/api/notices", "POST");
// The Feedback board (/feedback). Posting is a held send (Undo), see components/feedback.
export type FeedbackBoard = { items: import("@/lib/feedback").FeedbackItem[]; admin: boolean };
export const useFeedback = () => useQuery({ queryKey: ["feedback"], queryFn: () => fetchJSON<FeedbackBoard>("/api/feedback") });
// Me too: shows at once, rolls back if the server refuses.
export function useFeedbackMeToo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await send("/api/feedback", { method: "PATCH", json: { id } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: ["feedback"] });
      const before = client.getQueryData<FeedbackBoard>(["feedback"]);
      client.setQueryData<FeedbackBoard>(["feedback"], (d) => d && { ...d, items: d.items.map((i) => (i.id === id ? { ...i, voted: !i.voted, votes: i.votes + (i.voted ? -1 : 1) } : i)) });
      return { before };
    },
    onError: (_e, _id, ctx) => { if (ctx?.before) client.setQueryData(["feedback"], ctx.before); },
    onSettled: () => client.invalidateQueries({ queryKey: ["feedback"] }),
  });
}
// Admins: Open / Planned / Done, the public reply, and removing an item.
export function useDecideFeedback() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; status?: import("@/lib/types").FeedbackStatus; reply?: string | null }) => {
      const res = await send("/api/feedback", { method: "PATCH", json: input });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["feedback"] }),
  });
}
export function useRemoveFeedback() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await send("/api/feedback", { method: "DELETE", json: { id } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["feedback"] }),
  });
}
export const useReact = () => useFeedWrite<{ id: string; emoji: string }>("/api/notices", "PATCH");
export const useRsvp = () => useFeedWrite<{ eventId: string; going: boolean }>("/api/events", "PATCH", [["event"], ["events"]]);

// Seeing a card moves the watermark forward. The cache is patched in place (no refetch per card),
// so the stack the person is reading doesn't reshuffle under them.
export function useMarkFeedSeen() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (at: string) => {
      const res = await send("/api/feed/seen", { method: "POST", json: { at } });
      if (!res.ok) throw new Error(await readError(res));
      return ((await res.json()) as { seenAt: string }).seenAt;
    },
    // Posts at or before the new watermark stop being new, so the badge and the next visit agree.
    onSuccess: (seenAt) => client.setQueryData<FeedData>(["feed"], (feed) => {
      if (!feed || seenAt <= feed.seenAt) return feed;
      const at = new Map(feed.posts.map((p) => [p.id, p.at]));
      return { ...feed, seenAt, newIds: feed.newIds.filter((id) => (at.get(id) ?? "") > seenAt) };
    }),
  });
}

export type ImportantAnnouncement = { id: string; title: string; body: string; authorName: string | null };
export const useImportantAnnouncement = () =>
  useQuery({ queryKey: ["announcements", "important"], queryFn: () => fetchJSON<{ announcement: ImportantAnnouncement | null }>("/api/announcements/important") });
export function useAckAnnouncement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await send("/api/announcements/ack", { method: "POST", json: { id } });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: ["announcements", "important"] }), client.invalidateQueries({ queryKey: ["feed"] })]),
  });
}

// The tea round that matters now (null once the day's rounds are done) and your answer for it:
// true = yes, false = skipping, null = not answered. counts/names come only to admins.
export type Tea = {
  date: string;
  round: { id: "am" | "pm"; at: string; closesAt: string; open: boolean; next: "am" | "pm" | null } | null;
  mine: boolean | null;
  times: { am: string; pm: string };
  counts?: { am: number; pm: number };
  names?: { am: string[]; pm: string[] };
};
// Refreshed every minute, so a round's cut-off shows on screen without a tap.
export const useTea = () => useQuery({ queryKey: ["tea"], queryFn: () => fetchJSON<Tea>("/api/tea"), refetchInterval: 60_000 });
export class TeaError extends Error {
  constructor(message: string, public code?: string) { super(message); }
}
export function useAnswerTea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { round: "am" | "pm"; going: boolean | null }) => {
      const res = await send("/api/tea", { method: "POST", json: input });
      if (!res.ok) {
        const body = await res.clone().json().catch(() => null);
        throw new TeaError(await readError(res), body?.code);
      }
      return (await res.json()) as Tea;
    },
    onSuccess: (tea) => {
      client.setQueryData(["tea"], tea);
      return client.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: () => client.invalidateQueries({ queryKey: ["tea"] }),
  });
}

export type SnackSection = "savoury" | "sweet" | "bakery" | "healthy" | "drinks";
export type SnackRow = {
  id: string; name: string; note: string; orderedAt: string | null; votes: number; mine: boolean;
  price: number | null; section: SnackSection | null; veg: boolean; emoji: string | null;
  // A group deal's minimum, and how many have joined so far (deals only).
  min: number | null; joined?: number;
  offToday: boolean;
};
export type Snacks = {
  shelf: SnackRow[];
  suggestions: SnackRow[];
  canManage: boolean;
  today: {
    open: boolean; orderAt: string; extendedBy: number; ordered: boolean;
    orderedAt?: string | null; canUndo?: boolean;
    // Admins only: picks per item, and the settled quantity once deals are resolved.
    picks?: { itemId: string; count: number; final: number }[];
    moves?: { from: string; to: string | null; n: number }[];
    popular: string[];
    mine: string | null; backup: string | null;
    // Once the order is in: what you're getting (null: nothing). joined: your deal fell short at this many.
    result: { item: string | null; picked: string; joined?: number } | null;
  };
};
export function useSnackWrite<T>(method: "POST" | "PATCH") {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const res = await send("/api/snacks", { method, json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as Snacks;
    },
    onSuccess: (snacks) => client.setQueryData(["snacks"], snacks),
    onError: () => client.invalidateQueries({ queryKey: ["snacks"] }),
  });
}
export type SnackTimes = { amAt: string; amClose: string; pmAt: string; pmClose: string; orderAt: string };
export const useSnackTimes = () => useQuery({ queryKey: ["snack-times"], queryFn: () => fetchJSON<SnackTimes>("/api/admin/snack-times") });
export function useSetSnackTimes() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (times: SnackTimes) => {
      const res = await send("/api/admin/snack-times", { method: "PATCH", json: times });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => Promise.all(["snack-times", "tea", "snacks"].map((k) => client.invalidateQueries({ queryKey: [k] }))),
  });
}
export function useExtendSnackOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { minutes?: number; orderAt?: string }) => {
      const res = await send("/api/admin/snack-times", { method: "POST", json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as SnackTimes;
    },
    onSuccess: () => Promise.all(["snack-times", "snacks", "admin"].map((k) => client.invalidateQueries({ queryKey: [k] }))),
  });
}
// Polled: deal counts and "Order placed" change while the page is open.
export const useSnacks = () => useQuery({ queryKey: ["snacks"], queryFn: () => fetchJSON<Snacks>("/api/snacks"), ...live(60_000) });
export type SnackImageOption = { index: number; title: string; source: "Wikipedia" | "Wikimedia" | "Open Food Facts"; src: string };
export function useSnackImages(query: string | null) {
  const clean = query?.trim() ?? "";
  return useQuery({
    queryKey: ["snack-images", clean.toLowerCase()],
    queryFn: () => fetchJSON<{ query: string; images: SnackImageOption[] }>(`/api/snacks/images?q=${encodeURIComponent(clean)}`),
    enabled: clean.length > 0 && clean.length <= 60,
    staleTime: 10 * 60_000,
  });
}

export type Reading = {
  current: { bookId: string; title: string; author: string; page: number; pages: number; pct: number } | null;
  shelf: { id: string; title: string; author: string; read: number; want: number; mine: "want" | "reading" | "done" | null }[];
  finishedThisYear: number;
};

export type Account = { email: string; name: string; role: "admin" | "member"; team: string | null; pic: Pic | null; defaultTone: number; birthday: string | null; birthdaySource: "zoho" | "admin" | null; hideBirthday: boolean; officeDays: number[]; sayHi: boolean };
export const useAccount = () => useQuery({ queryKey: ["account"], queryFn: () => fetchJSON<Account>("/api/account") });
// Show or hide your birthday on the Feed (it shows unless hidden).
export function useHideBirthday() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (hide: boolean) => {
      const res = await send("/api/account", { method: "PATCH", json: { hideBirthday: hide } });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as Account;
    },
    onSuccess: (account) => { client.setQueryData(["account"], account); return client.invalidateQueries({ queryKey: ["feed"] }); },
  });
}

export type Steps = Awaited<ReturnType<typeof import("@/lib/today").stepsBoard>>;
export const useSteps = () => useQuery({ queryKey: ["steps"], queryFn: () => fetchJSON<Steps>("/api/steps") });

export type { AdminWifiCheck, AdminWifiReport, MyWifiCheck, MyWifiReport } from "./wifi-view";
export type { AreaToday, PatternCell, Patterns } from "./wifi-checks";
// Admins: every Wi-Fi report, with who sent it. Members: only their own, with how far each has got.
export const useWifiReports = () => useQuery({ queryKey: ["wifi", "all"], queryFn: () => fetchJSON<AdminWifiReport[]>("/api/wifi") });
export const useMyWifi = () => useQuery({ queryKey: ["wifi", "mine"], queryFn: () => fetchJSON<MyWifiReport[]>("/api/wifi?mine=1") });
// Your saved office checks and today's per-area numbers (no names).
export const useWifiChecks = () => useQuery({ queryKey: ["wifi", "checks"], queryFn: () => fetchJSON<{ mine: MyWifiCheck[]; office: AreaToday[] }>("/api/wifi/checks") });
// Admin: today's checks, live, and Patterns.
export const useAdminWifiChecks = () => useQuery({
  queryKey: ["wifi", "admin-checks"], refetchInterval: 30_000,
  queryFn: () => fetchJSON<{ today: AdminWifiCheck[]; patterns: Patterns }>("/api/admin/wifi/checks"),
});

export type { EventAnswer, EventPerson, EventView } from "@/lib/event-view";
export type FeedEvent = EventView;
export const useEvent = (id: string) => useQuery({ queryKey: ["event", id], queryFn: () => fetchJSON<EventView[]>(`/api/events?event=${encodeURIComponent(id)}`) });
// The Events screen: upcoming (in-progress included) or the last 90 days.
export const eventListKey = (when: "upcoming" | "past") => ["events", "list", when] as const;
export const useEventList = (when: "upcoming" | "past") =>
  useQuery({ queryKey: eventListKey(when), queryFn: () => fetchJSON<EventView[]>(when === "past" ? "/api/events?when=past" : "/api/events"), ...live(60_000) });

// ---- admin ----
export type { AdminOverview, PersonMonth, PersonRow, TeamMonth } from "@/lib/admin-view";
export type AdminData = import("@/lib/admin-view").AdminOverview & { needsYou: import("@/lib/admin-queue").NeedsYou[]; snoozed: string[] };
// isLive: polled (Admin Today), so arrivals and new items show without a reload.
export const useAdminOverview = (isLive = false) => useQuery({ queryKey: ["admin", "overview"], queryFn: () => fetchJSON<AdminData>("/api/admin/overview"), ...(isLive ? live(LIVE_MS.adminQueue) : {}) });
export const useTeamMonth = (month: string) => useQuery({ queryKey: ["admin", "team", month], queryFn: () => fetchJSON<import("@/lib/admin-view").TeamMonth>(`/api/admin/team?month=${month}`) });
export const useAdminPerson = (email: string | null, month: string) =>
  useQuery({ queryKey: ["admin", "person", email, month], enabled: !!email, queryFn: () => fetchJSON<import("@/lib/admin-view").PersonMonth>(`/api/admin/person?email=${encodeURIComponent(email ?? "")}&month=${month}`) });
export type LeaveOverviewData = { year: number } & Awaited<ReturnType<typeof import("@/lib/leave-data").leaveOverview>>;
export const useLeaveOverview = () => useQuery({ queryKey: ["admin", "leave-overview"], queryFn: () => fetchJSON<LeaveOverviewData>("/api/leave?scope=overview") });
export type AwayRequest = Omit<import("@/lib/types").AwayRow, "submitterRef">;
export const useAllAway = () => useQuery({ queryKey: ["admin", "away"], queryFn: () => fetchJSON<AwayRequest[]>("/api/away") });
export type Grievance = { id: string; body: string; displayName: string | null; image: string | null; urgent: boolean; status: "open" | "in_progress" | "resolved"; createdAt: string; topic?: string | null; reply?: string | null };
export const useAllGrievances = () => useQuery({ queryKey: ["admin", "grievances"], queryFn: () => fetchJSON<Grievance[]>("/api/grievances") });

// Admin app writes (components/admin-app). Each refreshes what it changed, plus the admin
// overview, whose "Needs you" list depends on most of them.
function useAdminWrite<T, R = unknown>(url: string, method: "POST" | "PATCH" | "DELETE", keys: (readonly unknown[])[]) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const res = await send(url, { method, json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json().catch(() => null)) as R;
    },
    onSuccess: () => Promise.all([...keys, ["admin", "overview"]].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
export type NudgeCheckinResult = { nudged: number; already: number; total: number; pushed: number };
export const useNudgeCheckin = () => useAdminWrite<Record<string, never>, NudgeCheckinResult>("/api/admin/nudge-checkin", "POST", [["admin"], ["notifications"]]);
export const useSetGrievance = () => useAdminWrite<{ id: string; status?: Grievance["status"]; reply?: string | null }>("/api/grievances", "PATCH", [["admin", "grievances"]]);
// One person: exempt from the 8 days, admin or member, birthday, left, joining date, steps offset or office days.
export const useSetPerson = () => useAdminWrite<{ email: string; left?: boolean; officeExempt?: boolean; role?: "admin" | "member"; birthday?: string | null; hideBirthday?: boolean; joinedOn?: string | null; stepsOffset?: number; officeDays?: number[] }>("/api/people", "PATCH", [["admin"], queryKeys.days()]);
// Admin › Review: the leave and fix queues with context, and deciding a fix.
export type { ReviewData, ReviewFix, ReviewLeave, ReviewZohoLeave } from "@/lib/review";
export const useAdminReview = () => useQuery({ queryKey: ["admin", "review"], queryFn: () => fetchJSON<import("@/lib/review").ReviewData>("/api/admin/review") });
export const useReviewCounts = () => useQuery({ queryKey: ["admin", "review-counts"], queryFn: () => fetchJSON<{ fixes: number }>("/api/admin/review?counts=1") });
export const useSetLeaveBalance = () => useAdminWrite<{ email: string; available: Partial<Record<"cl" | "sl" | "el" | "fl", number>>; reconciledRequestIds?: string[] }>("/api/leave", "PATCH", [["admin"], ["leave"], queryKeys.days()]);

export type ReportedPost = { id: string; kind: string; title: string; body: string; image: string | null; authorName: string | null; createdAt: string; reports: number };
export const useReported = () => useQuery({ queryKey: ["admin", "reported"], queryFn: () => fetchJSON<ReportedPost[]>("/api/admin/reported") });
export const useKeepPost = () => useAdminWrite<{ id: string }>("/api/admin/reported", "DELETE", [["admin", "reported"]]);
export const useRemovePost = () => useAdminWrite<{ id: string }>("/api/notices", "DELETE", [["admin", "reported"], ["feed"]]);

export type AdminAnnouncement = { id: string; title: string; body: string; createdAt: string; pinnedUntil?: string | null; seen?: number };
export const useAnnouncements = () => useQuery({ queryKey: ["admin", "announcements"], queryFn: () => fetchJSON<AdminAnnouncement[]>("/api/announcements") });
export const usePublishAnnouncement = () => useAdminWrite<{ title: string; body: string; pinnedUntil?: string }>("/api/announcements", "POST", [["admin", "announcements"], ["feed"]]);
export const useDeleteAnnouncement = () => useAdminWrite<{ action: "delete"; id: string }>("/api/announcements", "POST", [["admin", "announcements"], ["feed"]]);

export type AdminEvent = FeedEvent & { updatedAt?: string; createdAt: string; invite?: "sent" | "failed" | "stale" | "orphaned" | null };
export const useEvents = () => useQuery({ queryKey: ["events"], queryFn: () => fetchJSON<AdminEvent[]>("/api/events") });
export const usePostEvent = () => useAdminWrite<{ title: string; category: string; startsAt: string; endsAt?: string; body: string; location: string; invite?: boolean }>("/api/events", "POST", [["events"], ["feed"]]);
// The signed-in admin's Google Calendar connection, and what disconnecting would do to their invites.
export type CalendarStatus = { configured: boolean; me: string; connected: { email: string; since: string } | null; upcoming?: number; successor?: string | null; successorName?: string | null };
export const useCalendar = () => useQuery({ queryKey: ["admin", "calendar"], queryFn: () => fetchJSON<CalendarStatus>("/api/admin/calendar") });
export const useDisconnectCalendar = () => useAdminWrite<Record<string, never>>("/api/admin/calendar", "POST", [["admin", "calendar"], ["events"]]);
export function useResendInvite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string }) => {
      const res = await send("/api/admin/calendar/invite", { method: "POST", json: input });
      if (!res.ok) throw new Error(await readError(res));
      return await res.json().catch(() => null);
    },
    onSettled: () => Promise.all([["events"], ["admin", "calendar"], ["admin", "overview"]].map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}
// Edit an event's details (admins). Guests who said they're going, and the Google invite, follow.
export const useEditEvent = () => useAdminWrite<{ action: "update"; id: string; expectedUpdatedAt: string; title: string; category: string; startsAt: string; endsAt?: string; body: string; location: string }>("/api/events", "PATCH", [["events"], ["feed"], ["admin", "calendar"]]);
export const useCancelEvent = () => useAdminWrite<{ id: string; expectedUpdatedAt: string }>("/api/events", "DELETE", [["events"], ["feed"], ["admin", "calendar"]]);
export const useDeleteEvent = () => useAdminWrite<{ action: "delete"; id: string }>("/api/events", "POST", [["events"], ["feed"]]);

// Devices: company devices (owner, who has it now) and your personal ones (BYOD).
export type DeviceView = import("@/lib/devices").DeviceView;
export type Devices = { company: DeviceView[]; personal: { id: string; name: string; model: string; createdAt: string }[] };
export const useDevices = () => useQuery({ queryKey: ["devices"], queryFn: () => fetchJSON<Devices>("/api/devices") });
export function useDeviceAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: { action: string; id?: string; note?: string; name?: string; model?: string; agree?: boolean } | FormData) => {
      const res = input instanceof FormData
        ? await send("/api/devices", { method: "POST", body: input })
        : await send("/api/devices", { method: "POST", json: input });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as Devices;
    },
    onSuccess: (data) => { client.setQueryData(["devices"], data); void client.invalidateQueries({ queryKey: ["notifications"] }); },
  });
}
export type AdminDevice = DeviceView & {
  serial: string; createdAt: string;
  askedAt: string | null; lastReturn: { name: string; at: string } | null;
  remindedToday: { return: boolean; accept: boolean };
};
// Admin › Devices writes. Owner, status, check-in and reminders are held 5 s with Undo
// (components/admin-app/devices.tsx); field edits save on their own as you type.
export type AdminDeviceInput =
  | { action: "add"; name: string; model?: string; serial?: string; team?: string; ownerEmail?: string }
  | { action: "edit"; id: string; name?: string; model?: string; serial?: string; team?: string }
  | { action: "set-owner"; id: string; ownerEmail: string }
  | { action: "status"; id: string; status: AdminDevice["status"]; note?: string }
  | { action: "return"; id: string; note?: string }
  | { action: "remind"; id: string; what: "return" | "accept" };
export type AdminDevices = { devices: AdminDevice[]; people: { email: string; name: string }[] };
export const useAdminDevices = () => useQuery({ queryKey: ["admin", "devices"], queryFn: () => fetchJSON<AdminDevices>("/api/admin/devices") });
export const useAdminDeviceAction = () => useAdminWrite<AdminDeviceInput>("/api/admin/devices", "POST", [["admin", "devices"], ["devices"]]);

// Reimbursements: your claims, and every claim for admins.
export type ClaimFile = { id: string; kind: "bill" | "proof"; name: string; mime: string; size: number };
export type Claim = import("@/lib/types").ClaimRow & { files: ClaimFile[] };
export type Claims = { categories: string[]; claims: Claim[] };
export const useClaims = () => useQuery({ queryKey: ["claims"], queryFn: () => fetchJSON<Claims>("/api/claims") });
export function useClaimAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: Record<string, unknown>) => {
      const res = await send("/api/claims", { method: "POST", json: input });
      if (!res.ok) {
        const body = (await res.clone().json().catch(() => null)) as { duplicate?: boolean } | null;
        const err = new Error(await readError(res)) as Error & { duplicate?: boolean };
        err.duplicate = !!body?.duplicate;
        throw err;
      }
      return (await res.json()) as Claims;
    },
    onSuccess: (data) => client.setQueryData(["claims"], data),
  });
}
export type AdminClaim = Claim & { name: string; pic: Pic | null };
export const useAdminClaims = () => useQuery({ queryKey: ["admin", "claims"], queryFn: () => fetchJSON<AdminClaim[]>("/api/admin/claims") });
export type AdminClaimInput = { action: "approve" | "reject" | "paid"; id: string; reason?: string; paidRef?: string } | { action: "approve" | "paid"; ids: string[]; paidRef?: string };
export type AdminClaimResult = { message: string; done?: number; skipped?: { id: string; why: string }[] };
export const useAdminClaimAction = () => useAdminWrite<AdminClaimInput, AdminClaimResult>("/api/admin/claims", "POST", [["admin", "claims"], ["claims"]]);
