// Shared look for the Events list and an Event's page (canvas colours per category).
import type { EventCategory } from "@/lib/types";
export { initials } from "@/lib/event-rules";

export const CATEGORY: Record<EventCategory, { label: string; color: string; bg: string; fg: string }> = {
  social: { label: "Celebration", color: "#E2605A", bg: "#FFD9E2", fg: "#3F0017" },
  learning: { label: "Learning", color: "#006493", bg: "#D3E5F5", fg: "#0C1D29" },
  sports: { label: "Sports", color: "#2E7D4F", bg: "#CDEBD6", fg: "#0B3D1F" },
  culture: { label: "Culture", color: "#E7A33E", bg: "#FFF1C2", fg: "#3D2E00" },
  arts: { label: "Arts", color: "#8E4EC6", bg: "#EBDCFF", fg: "#20142F" },
  company: { label: "Company", color: "#65587B", bg: "#E5E8EE", fg: "#41474D" },
};
export const catOf = (c: string) => CATEGORY[c as EventCategory] ?? CATEGORY.company;

const ist = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(new Date(iso));
const utcDay = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(new Date(`${day}T00:00:00Z`));

// "1 pm", "1:30 pm".
export const timeLabel = (iso: string) => ist(iso, { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s?([ap])\.?m\.?/i, " $1m").toLowerCase();

// "Today · 15 Dec", "Tomorrow · 16 Dec", "Friday · 18 Dec"; long: "Friday 18 December".
export function dayTitle(day: string, today: string, long = false) {
  if (long) return utcDay(day, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const rel = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : diff === -1 ? "Yesterday" : utcDay(day, { weekday: "long" });
  return `${rel} · ${utcDay(day, { day: "numeric", month: "short" })}`;
}

const FACES = ["#CDEBD6", "#EBDCFF", "#CAE6FF", "#FFDDB0", "#FFD9E2", "#D3E5F5"];
export const faceBg = (name: string) => FACES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % FACES.length];

// "1 – 2:30 pm", "11:30 am – 1 pm".
export function timeRange(from: string, to: string) {
  const a = timeLabel(from), b = timeLabel(to);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}
