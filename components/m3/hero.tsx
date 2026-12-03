import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { HomeScene, PageArt, type ArtPage } from "@/components/m3/art";
import type { TimeOfDay } from "@/lib/pace";

export type HeroPage = "home" | "feed" | "days" | "snacks" | "account" | "steps";

const TINT: Record<Exclude<HeroPage, "home">, string> = { feed: "#FFE9D6", days: "#ECE6FB", snacks: "#FFF3CC", account: "#DDF1E4", steps: "#DDF1E4" };
const SKY: Record<TimeOfDay, string> = { morning: "#D6ECFA", afternoon: "#CFE8FB", evening: "#2E3A66" };

// The illustrated band at the top of each main page: a tint for the page, a flat scene on the
// right, the title on the left (never over the art). Detail screens don't get one.
// `back` puts a phone-only back arrow in the band's top-left corner (detail screens like Steps).
export function PageHero({ page, time = "morning", title, subtitle, actions, back, children }: {
  page: HeroPage; time?: TimeOfDay; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string; children?: ReactNode;
}) {
  const dark = page === "home" && time === "evening";
  return (
    <header className="m3-hero" data-dark={dark ? "true" : undefined} style={{ background: page === "home" ? SKY[time] : TINT[page] }}>
      {page === "home" ? <HomeScene time={time} /> : <PageArt page={page} />}
      {(back || actions) && (
        <div className="m3-hero-actions" style={back ? { justifyContent: "space-between" } : undefined}>
          {back && <Link href={back} className="m3-hero-btn m3-back" aria-label="Back to home"><ArrowLeft size={22} aria-hidden="true" /></Link>}
          {actions && <span style={{ display: "flex", gap: 4, marginLeft: "auto" }}>{actions}</span>}
        </div>
      )}
      <div className="m3-hero-text">
        <h1 className="m3-h1">{title}</h1>
        {subtitle && <span className="m3-hero-sub">{subtitle}</span>}
        {children}
      </div>
    </header>
  );
}

// Open Stage-10 header matching Today (eyebrow + bold 44px H1 on web + right action directly on the ground).
// With `art`, the same header sits in the page's tinted band with its illustration (the
// Material 3 page art: docs/design/m3/), title on the left, never over the art.
export function PageHead({ eyebrow, title, subtitle, actions, back, art }: {
  eyebrow: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; back?: string; art?: ArtPage;
}) {
  if (art) return (
    <header className="m3-hero" style={{ background: TINT[art] }}>
      <PageArt page={art} />
      {(back || actions) && (
        <div className="m3-hero-actions" style={back ? { justifyContent: "space-between" } : undefined}>
          {back && <Link href={back} className="m3-hero-btn m3-back" aria-label="Back to home"><ArrowLeft size={22} aria-hidden="true" /></Link>}
          {actions && <span style={{ display: "flex", gap: 4, marginLeft: "auto" }}>{actions}</span>}
        </div>
      )}
      <div className="m3-hero-text" style={{ marginTop: "auto" }}>
        <span className="td-eyebrow">{eyebrow}</span>
        <h1 className="m3-h1">{title}</h1>
        {subtitle && <span className="m3-hero-sub">{subtitle}</span>}
      </div>
    </header>
  );
  return (
    <header className="td-title">
      {back && (
        <Link href={back} className="m3-btn m3-btn-text m3-back" aria-label="Back to home"
          style={{ width: 44, padding: 0, marginLeft: -10, marginTop: 10, color: "var(--m3-on-surface)", flexShrink: 0 }}>
          <ArrowLeft size={24} aria-hidden="true" />
        </Link>
      )}
      <div className="td-title-text">
        <span className="td-eyebrow">{eyebrow}</span>
        <h1 className="td-h1">{title}</h1>
        {subtitle && <span className="td-sub">{subtitle}</span>}
      </div>
      {actions && <div className="td-title-end" style={{ flexShrink: 0 }}>{actions}</div>}
    </header>
  );
}
