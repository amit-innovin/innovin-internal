"use client";
import { useEffect, useState } from "react";

// Whether the window is at least `px` wide (false on the server and the first render).
export function useMinWidth(px: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const q = window.matchMedia(`(min-width: ${px}px)`);
    const set = () => setOn(q.matches);
    set();
    q.addEventListener("change", set);
    return () => q.removeEventListener("change", set);
  }, [px]);
  return on;
}
