"use client";
// Answering an event only affects you, so it saves at once with Undo (lib/actions.ts, instant).
// The cache moves your answer, the going count and (on an event's page) your name between lists.
import type { QueryKey } from "@tanstack/react-query";
import { useInstantAction } from "@/lib/actions";
import type { EventAnswer, EventPerson, EventView } from "@/lib/queries";

export type AnswerVars = { id: string; title: string; to: EventAnswer; from: EventAnswer; me: string; clash?: string };

const going = (a: EventAnswer) => (a === "yes" ? 1 : 0);

export function applyAnswer(e: EventView, v: AnswerVars): EventView {
  if (e.id !== v.id) return e;
  const next: EventView = { ...e, answer: v.to, mine: v.to === "yes", going: Math.max(0, e.going + going(v.to) - going(v.from)) };
  const meRow: EventPerson = { name: v.me, pic: e.mePic, me: true };
  if (v.to === "yes" && !e.faces.some((f) => f.me)) next.faces = [meRow, ...e.faces].slice(0, 3);
  if (v.to !== "yes" && v.from === "yes") next.faces = e.faces.filter((f) => !f.me);
  if (e.people) {
    const drop = (l: EventPerson[]) => l.filter((p) => !p.me);
    const people = { going: drop(e.people.going), notGoing: drop(e.people.notGoing), noAnswer: drop(e.people.noAnswer) };
    (v.to === "yes" ? people.going : v.to === "no" ? people.notGoing : people.noAnswer).unshift(meRow);
    next.people = people;
  }
  return next;
}

const message = (v: AnswerVars) =>
  v.to === "yes" ? (v.clash ? `Going. Heads up, it overlaps ${v.clash}` : `You're going to ${v.title}`)
    : v.to === "no" ? `Not going to ${v.title}` : "Answer taken back";

export function useAnswer(queryKey: QueryKey) {
  return useInstantAction<AnswerVars, EventView[]>({
    feature: "events",
    queryKey,
    request: (v) => ({ url: "/api/events", method: "PATCH", json: { eventId: v.id, going: v.to === "yes" ? true : v.to === "no" ? false : null } }),
    apply: (d, v) => d?.map((e) => applyAnswer(e, v)),
    reverse: (v) => ({ ...v, to: v.from, from: v.to, clash: undefined }),
    message,
    also: [["events"], ["event"], ["feed"]],
  });
}
