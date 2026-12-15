// Browse icons: the app's line icons in a circle of the tile's colour.
import type { ReactNode } from "react";
import { Bell, CalendarDays, CircleHelp, ExternalLink, Footprints, Lightbulb, Receipt, Settings, Smartphone, Users, Wifi } from "lucide-react";
import { SpeakUpIcon } from "@/components/m3/icons";

export type IconName = "people" | "notifications" | "claims" | "devices" | "wifi" | "days" | "steps" | "feedback" | "speak" | "account" | "help" | "admin";

const ICONS: Record<IconName, ReactNode> = {
  people: <Users size={20} aria-hidden="true" />,
  notifications: <Bell size={20} aria-hidden="true" />,
  claims: <Receipt size={20} aria-hidden="true" />,
  devices: <Smartphone size={20} aria-hidden="true" />,
  wifi: <Wifi size={20} aria-hidden="true" />,
  days: <CalendarDays size={20} aria-hidden="true" />,
  steps: <Footprints size={20} aria-hidden="true" />,
  feedback: <Lightbulb size={20} aria-hidden="true" />,
  speak: <SpeakUpIcon size={20} />,
  account: <Settings size={20} aria-hidden="true" />,
  help: <CircleHelp size={20} aria-hidden="true" />,
  admin: <ExternalLink size={20} aria-hidden="true" />,
};

export function BrowseIcon({ name, bg, fg }: { name: IconName; bg: string; fg?: string }) {
  return <span className="br-icon" aria-hidden="true" style={{ background: bg, color: fg ?? "#1B1B1F" }}>{ICONS[name]}</span>;
}
