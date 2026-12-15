"use client";
// Votes and RSVPs on the Feed only affect you, so they save at once and offer Undo
// (lib/actions.ts, instant). Headcounts stay hidden: the cache only flips your own answer.
import { useInstantAction } from "@/lib/actions";
import type { Feed } from "@/lib/feed";

type VoteVars = { id: string; vote: number | null; prev: number | null; label: string; prevLabel: string };
type RsvpVars = { eventId: string; going: boolean };

export function useFeedVote() {
  return useInstantAction<VoteVars, Feed>({
    feature: "feed",
    queryKey: ["feed"],
    request: (v) => ({ url: "/api/notices", method: "PATCH", json: { id: v.id, vote: v.vote } }),
    apply: (d, v) => d && { ...d, posts: d.posts.map((p) => (p.type === "poll" && p.id === v.id ? { ...p, options: p.options.map((o, i) => ({ ...o, mine: i === v.vote })) } : p)) },
    reverse: (v) => ({ id: v.id, vote: v.prev, prev: v.vote, label: v.prevLabel, prevLabel: v.label }),
    message: (v) => (v.vote === null ? "Vote removed" : `Voted ${v.label}`),
  });
}

export function useFeedRsvp() {
  return useInstantAction<RsvpVars, Feed>({
    feature: "feed",
    queryKey: ["feed"],
    request: (v) => ({ url: "/api/events", method: "PATCH", json: { eventId: v.eventId, going: v.going } }),
    apply: (d, v) => d && { ...d, posts: d.posts.map((p) => (p.type === "event" && p.id === v.eventId ? { ...p, mine: v.going } : p)) },
    reverse: (v) => ({ eventId: v.eventId, going: !v.going }),
    message: (v) => (v.going ? "You're going" : "Not going"),
  });
}
