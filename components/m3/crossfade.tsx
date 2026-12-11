import { ViewTransition, type ReactNode } from "react";

// Fades between URL-driven tabs or filters: change `k` with the URL and the old content fades out
// as the new fades in. Screens adopt it where a tab swaps the body in place.
export function Crossfade({ k, children }: { k: string; children: ReactNode }) {
  return <ViewTransition key={k} enter="m3-fade-in" exit="m3-fade-out" default="none">{children}</ViewTransition>;
}
