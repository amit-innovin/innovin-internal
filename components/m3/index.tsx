// Material 3 primitives from the prototype (docs/design/m3/). Styles live in app/m3.css.
// Tappable things are buttons (filled, tonal, outlined, text) or rows with a chevron; cards and chips only inform.
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { ChevronRight } from "lucide-react";
import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from "react";
import { avatarOf, TONES, type Pic } from "@/lib/picture-choices";
import { cn } from "@/lib/utils";

export type Variant = "filled" | "tonal" | "outlined" | "text";
export type ChipTone = "success" | "warn" | "neutral";
export type IconTone = "primary" | "secondary" | "tertiary" | "success" | "warn" | "neutral";

export function Button({ variant = "filled", className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type={type} className={cn("m3-btn", `m3-btn-${variant}`, className)} {...props} />;
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("m3-card", className)} {...props} />;
}

export function StatusChip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return <span className={cn("m3-chip", `m3-chip-${tone}`)}>{children}</span>;
}

export function IconCircle({ tone, children }: { tone: IconTone; children: ReactNode }) {
  return <span className={cn("m3-icon", `m3-tone-${tone}`)} aria-hidden="true">{children}</span>;
}

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";

// A person's circle: their photo, avatar emoji, or initials in their colour. No picture (null) is
// initials in the default colours, which a className may restyle (e.g. the Feed's white circles).
export function Avatar({ name, pic, size = 40, className, style }: { name: string; pic?: Pic | null; size?: number; className?: string; style?: CSSProperties }) {
  const box: CSSProperties = { width: size, height: size, fontSize: Math.max(10, Math.round(size / 2.8)), ...style };
  if (pic?.kind === "photo") {
    return (
      <span className={cn("m3-avatar", className)} aria-hidden="true" style={{ ...box, overflow: "hidden", background: "#E3E7EE" }}>
        <img src={pic.url} alt="" loading="lazy" decoding="async" width={size} height={size} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      </span>
    );
  }
  if (pic?.kind === "avatar") {
    const a = avatarOf(pic.emoji);
    return <span className={cn("m3-avatar", className)} aria-hidden="true" style={{ ...box, background: a?.bg, fontSize: Math.round(size * 0.55), lineHeight: 1 }}>{pic.emoji}</span>;
  }
  const tone = pic?.kind === "initials" ? TONES[pic.tone] : null;
  return <span className={cn("m3-avatar", className)} aria-hidden="true" style={{ ...box, ...(tone && { background: tone.bg, color: tone.fg }) }}>{initials(name)}</span>;
}

// A list row: a link when it goes somewhere, a button when it does something, plain otherwise.
export function ListRow({ href, onClick, leading, title, subtitle, trailing, chevron }: {
  href?: string; onClick?: () => void; leading?: ReactNode; title: ReactNode; subtitle?: ReactNode; trailing?: ReactNode; chevron?: boolean;
}) {
  const body = (
    <>
      {leading}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        {subtitle && <span className="m3-small">{subtitle}</span>}
      </span>
      {trailing}
      {chevron && <ChevronRight size={20} color="var(--m3-on-surface-variant)" aria-hidden="true" />}
    </>
  );
  if (href) return <Link href={href} className="m3-row">{body}</Link>;
  if (onClick) return <button type="button" className="m3-row" onClick={onClick}>{body}</button>;
  return <div className="m3-row">{body}</div>;
}

// The icon-only Speak up button; the label is its accessible name and tooltip.
export function Fab({ href, label, icon }: { href: string; label: string; icon: ReactNode }) {
  return <Link href={href} className="m3 m3-fab" aria-label={label} title={label}>{icon}</Link>;
}

// Loading and error states that every query-backed screen uses the same way.
export function QueryState({ error, onRetry, what }: { error?: Error | null; onRetry: () => void; what: string }) {
  if (!error) return <div aria-busy="true" aria-label={`Loading ${what}`} className="m3-stack"><div className="m3-card m3-skeleton" style={{ height: 120 }} /><div className="m3-card m3-skeleton" style={{ height: 180 }} /></div>;
  return (
    <Card role="alert" className="m3-stack" style={{ alignItems: "flex-start" }}>
      <span className="m3-title">Couldn't load {what}</span>
      <span className="m3-small">{error.message}</span>
      <Button onClick={onRetry}>Try again</Button>
    </Card>
  );
}
