"use client";
import { useEffect, useState } from "react";

// Your last Wi-Fi check, kept on this device only: a speed belongs to the device that measured it.
// Home's Wi-Fi card and the Wi-Fi page show it. (Checks at the office are also saved on the server
// with your name; checks anywhere else stay here only.)
export type LastCheck = { down: number; up: number | null; delayMs: number | null; at: string };

const KEY = "inhouse:wifi-last-check";
const EVENT = "inhouse:wifi-last-check";
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

export function parseLastCheck(raw: string | null): LastCheck | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const down = num(v.down);
    const at = typeof v.at === "string" && !Number.isNaN(Date.parse(v.at)) ? v.at : null;
    if (down === null || !at) return null;
    return { down, up: num(v.up), delayMs: num(v.delayMs), at };
  } catch {
    return null;
  }
}

export function saveLastCheck(check: Omit<LastCheck, "at">, at = new Date().toISOString()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...check, at }));
    window.dispatchEvent(new Event(EVENT));
  } catch { /* private mode or storage full: Home just won't show it */ }
}

export function useLastCheck(): LastCheck | null {
  const [last, setLast] = useState<LastCheck | null>(null);
  useEffect(() => {
    const read = () => { try { setLast(parseLastCheck(localStorage.getItem(KEY))); } catch { setLast(null); } };
    read();
    window.addEventListener(EVENT, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(EVENT, read); window.removeEventListener("storage", read); };
  }, []);
  return last;
}

// Where you last said you were sitting, on this device: preselected after the next check.
const AREA_KEY = "inhouse:wifi-area";
export function readLastArea(allowed: readonly string[]): string | null {
  try { const v = localStorage.getItem(AREA_KEY); return v && allowed.includes(v) ? v : null; } catch { return null; }
}
export function saveLastArea(area: string | null) {
  try { if (area) localStorage.setItem(AREA_KEY, area); else localStorage.removeItem(AREA_KEY); } catch { /* not kept: just not preselected */ }
}
