import type { ReactNode } from "react";
import { Bell, CircleHelp, ExternalLink, Footprints, Lightbulb, Receipt, Settings, Smartphone, Wifi, Users } from "lucide-react";
import { ListRow } from "@/components/m3";
import { PageHead } from "@/components/m3/hero";
import { SpeakUpIcon } from "@/components/m3/icons";

// Browse (design "Today"): everything that doesn't have a tab of its own, in one list, like
// Apple Health's Browse. Admin tools live in the Admin app rather than inside member screens.

type Item = { href: string; title: string; subtitle: string; icon: ReactNode; tone: string };

const Icon = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`m3-icon m3-tone-${tone}`}>{children}</span>;

function Group({ title, items }: { title: string; items: Item[] }) {
  return (
    <section aria-label={title} className="td-sec">
      <div className="td-sech"><h2>{title}</h2></div>
      <div className="m3-card" style={{ padding: "4px 0" }}>
        {items.map((i) => (
          <ListRow key={i.href} href={i.href} chevron leading={<Icon tone={i.tone}>{i.icon}</Icon>} title={i.title} subtitle={i.subtitle} />
        ))}
      </div>
    </section>
  );
}

export function BrowsePage({ isAdmin }: { isAdmin: boolean }) {
  const size = 20;
  const around = (
    <Group title="Around the office" items={[
      { href: "/people", title: "People", subtitle: "Who's in the office, remote or on leave today", icon: <Users size={size} aria-hidden="true" />, tone: "primary" },
      { href: "/steps", title: "10K steps", subtitle: "Your steps, your week and the league", icon: <Footprints size={size} aria-hidden="true" />, tone: "success" },
      { href: "/wifi", title: "Office Wi-Fi", subtitle: "Run a speed check or report slow Wi-Fi", icon: <Wifi size={size} aria-hidden="true" />, tone: "primary" },
      { href: "/claims", title: "Reimbursements", subtitle: "Claim back what you spent for work", icon: <Receipt size={size} aria-hidden="true" />, tone: "success" },
      { href: "/devices", title: "Devices", subtitle: "Company devices and who has them; your own work devices", icon: <Smartphone size={size} aria-hidden="true" />, tone: "primary" },
      { href: "/notifications", title: "Notifications", subtitle: "Waves, kudos and updates meant for you", icon: <Bell size={size} aria-hidden="true" />, tone: "secondary" },
    ]} />
  );
  const say = (
    <Group title="Have your say" items={[
      { href: "/feedback", title: "Feedback", subtitle: "What should we fix or try? Everyone sees it.", icon: <Lightbulb size={size} aria-hidden="true" />, tone: "primary" },
      { href: "/grievances", title: "Speak up", subtitle: "Anonymous. Admins see the day, never you.", icon: <SpeakUpIcon size={size} />, tone: "neutral" },
    ]} />
  );
  const you = (
    <Group title="You" items={[
      { href: "/account", title: "Account & settings", subtitle: "Birthday, notifications, Say hi and sign out", icon: <Settings size={size} aria-hidden="true" />, tone: "neutral" },
      { href: "/help", title: "How inhouse works", subtitle: "Install guide, office days, leave, tea rounds and privacy", icon: <CircleHelp size={size} aria-hidden="true" />, tone: "neutral" },
      ...(isAdmin ? [{ href: "/admin", title: "Admin app", subtitle: "Switch to the admin app", icon: <ExternalLink size={size} aria-hidden="true" />, tone: "primary" }] : []),
    ]} />
  );

  return (
    <div className="m3 m3-page m3-today m3-stack">
      <PageHead
        eyebrow="Everything in inhouse"
        title="Browse"
      />
      <div className="td-foot" style={{ alignItems: "start", gap: 22 }}>
        <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
          {around}
        </div>
        <div className="m3-stack" style={{ gap: 22, minWidth: 0 }}>
          {say}
          {you}
        </div>
      </div>
    </div>
  );
}
