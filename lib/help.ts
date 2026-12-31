// Help (boards HelpPhone / HelpDesktop): the answers, their topics, and the search. Pure.
// Each answer must say what the app does today; recheck them whenever a feature changes.
import { HI_PER_DAY } from "./hi";

export type HelpTopic = "days" | "office" | "people" | "privacy";
export type HelpFilter = "all" | HelpTopic;
export type HelpAnswer = { id: string; topic: HelpTopic; q: string; a: string; href?: string; go?: string };

export const HELP_TOPICS: { id: HelpFilter; label: string; icon: string }[] = [
  { id: "all", label: "All", icon: "📚" },
  { id: "days", label: "Attendance", icon: "📍" },
  { id: "office", label: "Office", icon: "☕" },
  { id: "people", label: "People", icon: "👋" },
  { id: "privacy", label: "Privacy", icon: "🔒" },
];

export const topicLabel = (t: HelpFilter) => HELP_TOPICS.find((x) => x.id === t)?.label ?? "All";
export const parseTopic = (v: string | null): HelpFilter => (HELP_TOPICS.some((t) => t.id === v) ? (v as HelpFilter) : "all");

export const HELP: HelpAnswer[] = [
  { id: "attendance", topic: "days", q: "How do I mark attendance?", href: "/", go: "Open Today",
    a: "Tap Mark attendance on Today and choose In the office (it checks your location) or Remote. Near the office, Today can mark you in by itself. Location not working? Ask an admin to mark you in. That’s it: there’s nothing to do when you leave. Marked a day wrong or forgot one? Use Request a fix on Days: pick the day, In the office or Remote, and add a reason. An admin approves it." },
  { id: "office-days", topic: "days", q: "How many office days do I need?", href: "/days", go: "Open Days",
    a: "8 a month, unless an admin has exempted you. If you join partway through a month, that month’s target is smaller. Leave, holidays and closed days don’t lower it, so plan around them. Days shows done, planned and needed as a bar; tap a date to plan it." },
  { id: "leave", topic: "days", q: "How do I apply for leave?", href: "/days", go: "Open Days",
    a: "In Zoho People, where your approver decides. Days has an Apply for leave in Zoho People button that opens it, and shows your approved and pending leave on the calendar. Balances stay in Zoho." },
  { id: "snacks", topic: "office", q: "How do tea and snacks work?", href: "/snacks", go: "Open Tea & snacks",
    a: "They’re for people in the office today, so check in at the office first. Answer the tea rounds (11:00 and 4 pm) and pick one snack before the order goes in at 3:30 pm. Admins can change these times or extend the order. Group deals happen only if enough people join; you pick a backup in case. Nobody sees who picked what." },
  { id: "say-hi", topic: "people", q: "What is Say hi?", href: "/people", go: "Open People",
    a: `Turn it on in Account. Then, when you’re both in the office, you can wave, high-five or thank people, or invite them for chai, lunch or a walk. Up to ${HI_PER_DAY} a day, and only between people who have it on.` },
  { id: "feedback", topic: "people", q: "Feedback or Speak up?", href: "/feedback", go: "Open Feedback",
    a: "Feedback is public: everyone sees it and can add Me too, with your name or anonymously. Speak up is private: only admins read it and they never learn it was you. Speak up replies show only on the device you sent from." },
  { id: "events", topic: "office", q: "How do events work?", href: "/feed/events", go: "Open Events",
    a: "Admins post events in the Feed, and Events shows them all by day. Tap I’m going so they can plan. Everyone can see who’s going, who isn’t, and who hasn’t answered." },
  { id: "announcements", topic: "office", q: "Why did an announcement pop up?", href: "/feed", go: "Open Feed",
    a: "Only announcements an admin marks Important pop up, once, when you open the app. The rest wait in the Feed. If an admin edits an Important one, it pops up again." },
  { id: "wifi", topic: "office", q: "What does the Wi-Fi check do?", href: "/wifi", go: "Open Wi-Fi",
    a: "It measures download, upload and delay where you are. If it’s under 30 Mbps while you’re marked in the office, it reports itself; you can add where you’re sitting, or report a problem without testing. Checks and reports are saved with your name so admins can follow up. Your reports show their status on Office Wi-Fi: New, then Acknowledged when an admin picks it up, then Fixed with a note on what they did." },
  { id: "location", topic: "privacy", q: "When does inhouse check my location?", href: "/", go: "Open Today",
    a: "Only if you allow it, and only while inhouse is open. Until you’re marked in the office, it checks whether you’ve arrived so it can mark you in, even if you started the day Remote. It stops once you’re in, or if you change from the office to Remote. What’s saved is that you were at the office, never your position. You can turn location off in your browser or phone settings." },
  { id: "measure", topic: "privacy", q: "What does inhouse measure?",
    a: "Which pages are opened, how fast they load, and when an action fails or is undone, so we can fix what’s slow or confusing. It’s kept under a code instead of your name and deleted after 180 days. Speak up is never included." },
  { id: "notifications", topic: "privacy", q: "What do notifications show?", href: "/account", go: "Open Account",
    a: "Turn them on in Account. Updates about you only say “Open the app to check your updates”, and Speak up never sends one." },
];

/** The answers for a topic and a search (question and answer text, case ignored). */
export function helpShown(list: HelpAnswer[], topic: HelpFilter, query: string): HelpAnswer[] {
  const q = query.trim().toLowerCase();
  return list.filter((f) => (topic === "all" || f.topic === topic) && (!q || `${f.q} ${f.a}`.toLowerCase().includes(q)));
}

/** The answer id in a "#help-<id>" link, or null. */
export function helpIdFromHash(hash: string, list: HelpAnswer[] = HELP): string | null {
  const m = /^#help-([a-z-]+)$/.exec(hash);
  return m && list.some((f) => f.id === m[1]) ? m[1] : null;
}
