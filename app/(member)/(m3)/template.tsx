import type { ReactNode } from "react";
import { ViewTransition } from "react";

// A template re-mounts on every navigation, so enter and exit fire here (they never do in a layout).
// The tab Links set nav-forward / nav-back; anything else (back button, refresh) stays still.
export default function MemberTemplate({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{ "nav-forward": "m3-from-right", "nav-back": "m3-from-left", default: "none" }}
      exit={{ "nav-forward": "m3-to-left", "nav-back": "m3-to-right", default: "none" }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
