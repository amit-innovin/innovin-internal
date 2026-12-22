// What a signed-in person sees of an event (owner decision, 10 Dec: Going / Not going / No answer
// lists with names, visible to everyone; this is the exception to admin-only headcounts). Never an
// email: people are names, and "you" is a flag.
import type { Pic } from "./picture-choices";
import { picOf } from "./pictures";
import type { EmployeeRow, EventRow, RsvpRow } from "./types";

export type EventPerson = { name: string; pic: Pic | null; me?: true };
export type EventAnswer = "yes" | "no" | null;
export type EventView = Omit<EventRow, "createdBy"> & {
  endsAt: string | null;
  postedBy: string;
  // Your own short name, as the lists show it (so an answer can move you between them at once).
  me: string;
  mePic: Pic | null;
  answer: EventAnswer;
  mine: boolean;
  going: number;
  // The first few people going, for the faces on a list row.
  faces: EventPerson[];
  canManage: boolean;
  inCalendar: boolean;
  // Only on a single event's page.
  people?: { going: EventPerson[]; notGoing: EventPerson[]; noAnswer: EventPerson[] };
};

// "Priya Raman" → "Priya R."; a name-less account falls back to its email's first part.
export function shortName(name: string | undefined, email: string) {
  // A name that is really an email (accounts created before a name was known) is no name.
  const parts = (name ?? "").includes("@") ? [] : (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) {
    const local = email.split("@")[0].split(/[._-]/).filter(Boolean)[0] ?? email;
    return local[0].toUpperCase() + local.slice(1);
  }
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

export function eventViews(input: {
  events: EventRow[];
  rsvps: RsvpRow[];
  employees: EmployeeRow[];
  viewer: string;
  viewerRef: string;
  admin: boolean;
  now: number;
  inCalendar: Set<string>;
  detail?: boolean;
}): EventView[] {
  const viewer = input.viewer.toLowerCase();
  const byEmail = new Map(input.employees.map((e) => [e.email.toLowerCase(), e]));
  const nameOf = (email: string) => shortName(byEmail.get(email.toLowerCase())?.name, email);
  const picFor = (email: string) => picOf(byEmail.get(email.toLowerCase()), email);
  const person = (email: string): EventPerson => (email.toLowerCase() === viewer ? { name: nameOf(email), pic: picFor(email), me: true } : { name: nameOf(email), pic: picFor(email) });
  const byName = (a: EventPerson, b: EventPerson) => Number(!!b.me) - Number(!!a.me) || a.name.localeCompare(b.name);

  return input.events.map(({ createdBy, ...e }) => {
    // One answer per person; anonymous legacy rows (no email) only count.
    const rows = input.rsvps.filter((r) => r.eventId === e.id);
    const seen = new Set<string>();
    const answers: { email: string | null; going: boolean; ref: string }[] = [];
    for (const r of [...rows].reverse()) {
      const key = r.email?.toLowerCase() ?? `ref:${r.submitterRef}`;
      if (seen.has(key)) continue;
      seen.add(key);
      answers.push({ email: r.email?.toLowerCase() ?? null, going: r.going, ref: r.submitterRef });
    }
    answers.reverse();
    const mineRow = answers.find((a) => a.email === viewer || a.ref === input.viewerRef);
    const answer: EventAnswer = mineRow ? (mineRow.going ? "yes" : "no") : null;
    const goingEmails = answers.filter((a) => a.going && a.email).map((a) => a.email!);
    const going = answers.filter((a) => a.going).length;
    const poster = byEmail.get(createdBy.toLowerCase());
    const view: EventView = {
      ...e,
      endsAt: e.endsAt ?? null,
      postedBy: poster ? shortName(poster.name, poster.email) : "the People team",
      me: nameOf(viewer),
      mePic: picFor(viewer),
      answer,
      mine: answer === "yes",
      going,
      faces: [...goingEmails].sort((a, b) => Number(b === viewer) - Number(a === viewer)).slice(0, 3).map(person),
      canManage: input.admin && !e.cancelledAt && Date.parse(e.startsAt) > input.now,
      inCalendar: input.inCalendar.has(e.id),
    };
    if (input.detail) {
      const answered = new Set(answers.flatMap((a) => (a.email ? [a.email] : [])));
      view.people = {
        going: goingEmails.map(person).sort(byName),
        notGoing: answers.filter((a) => !a.going && a.email).map((a) => person(a.email!)).sort(byName),
        noAnswer: input.employees.filter((x) => !x.leftOn && !answered.has(x.email.toLowerCase())).map((x) => person(x.email)).sort(byName),
      };
    }
    return view;
  });
}
