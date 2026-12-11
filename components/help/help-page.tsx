"use client";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { useState } from "react";
import { ArrowLeft, ChevronDown } from "lucide-react";

type FaqItem = {
  q: string;
  a: string | { platform: string; text: string }[];
};

// Help (canvas: M3Help): today's answers, one open at a time.
const FAQ: FaqItem[] = [
  { q: "How do I check in?", a: "Tap Check in on Today when you start work. Near the office, it checks you into the office automatically; away from the office or without location access, you can Check in remotely and switch to At the office if you come in later." },
  {
    q: "How do I install Inhouse on Mac, iPhone or Android?",
    a: [
      { platform: "Mac", text: "In Safari, choose File › Add to Dock. In Chrome or Edge, click the Install icon on the right side of the address bar (or menu ⋮ › Cast, save, and share › Install page as app)." },
      { platform: "iPhone", text: "Open Inhouse in Safari, tap Share (the square with an arrow), tap Add to Home Screen, then tap Add." },
      { platform: "Android", text: "Open Inhouse in Chrome, tap the ⋮ menu › Add to Home screen › Install (or tap Install app when prompted)." },
    ],
  },
  { q: "What are the 8 office days?", a: "Each month everyone aims for 8 days in the office. Pick your usual days on Days, and tap a date to add or drop a single day. Leave and days the office is closed don’t count against you." },
  { q: "How do I apply for leave?", a: "In Zoho People, where your approver decides. On Days, tap a date and choose Apply for leave to open it. Your balances show on Days." },
  { q: "Is Speak up really anonymous?", a: "Yes. Admins see the topic and your message. They don’t see your name, email or device, and the date shows only the day. Replies show under My reports, on the device you sent it from." },
  { q: "Who sees what I post in the Feed?", a: "Everyone at innovin, with your name. Posts show straight away. If something feels wrong, use Report on the post; for anything anonymous, use Speak up." },
  { q: "How do tea and snacks work?", a: "Once you’ve checked in, answer the tea rounds and pick a snack before the order goes in. Admins set the times. Nobody sees who picked what." },
  { q: "What is Say hi?", a: "It’s off until you turn it on in Account › Notification settings. Then you can wave at people in the office today, or ask them for chai, lunch or a walk. Up to 3 a day, and only between people who have it on." },
  { q: "How do events work?", a: "Admins post events in the Feed. Tap I’m going so they can plan. Events can also arrive as Google Calendar invites." },
  { q: "What does the Wi-Fi check do?", a: "It measures download, upload and delay where you are. If it’s slow while you’re checked in, you can report where you’re sitting. Reports don’t carry your name." },
  { q: "What do notifications show?", a: "Turn them on in Account › Notification settings. Updates about you only say “Open the app to check your updates”, and Speak up never sends one." },
  { q: "What does inhouse measure?", a: "Which screens and buttons get used, counted as totals, so we can improve the app. It uses a code instead of your name, admins only ever see totals, nothing is kept after 180 days, and nothing at all is measured on Speak up." },
];

export function HelpPage() {
  const [open, setOpen] = useState(0);
  return (
    <div className="m3 m3-page m3-stack">
      <header style={{ display: "flex", alignItems: "center", gap: 4, paddingTop: 8 }}>
        <Link href="/account" className="m3-btn m3-btn-text m3-back" aria-label="Back to account" style={{ width: 48, padding: 0, color: "var(--m3-on-surface)" }}><ArrowLeft size={24} aria-hidden="true" /></Link>
        <h1 className="m3-h1">Help</h1>
      </header>
      <section aria-label="Questions" className="m3-card" style={{ padding: 0, overflow: "hidden" }}>
        {FAQ.map(({ q, a }, i) => (
          <div key={q} style={{ borderTop: i ? "1px solid var(--m3-outline-variant, #DFE3E8)" : 0 }}>
            <h2 style={{ margin: 0 }}>
              <button type="button" aria-expanded={open === i} aria-controls={`help-${i}`} onClick={() => setOpen(open === i ? -1 : i)}
                style={{ width: "100%", minHeight: 64, border: 0, background: "transparent", display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", textAlign: "left", fontFamily: "inherit", fontSize: 16, fontWeight: 600, lineHeight: "22px", color: "var(--m3-on-surface)", cursor: "pointer" }}>
                <span style={{ flex: 1 }}>{q}</span>
                <ChevronDown size={20} aria-hidden="true" style={{ flex: "none", color: "var(--m3-on-surface-variant)", transform: open === i ? "rotate(180deg)" : "none", transition: "transform .2s ease" }} />
              </button>
            </h2>
            {open === i && (Array.isArray(a) ? (
              <div id={`help-${i}`} className="m3-body m3-stack" style={{ margin: 0, padding: "0 16px 16px", gap: 8, color: "var(--m3-on-surface-variant)" }}>
                {a.map((step) => (
                  <p key={step.platform} style={{ margin: 0 }}>
                    <strong style={{ color: "var(--m3-on-surface)", fontWeight: 600 }}>{step.platform}:</strong> {step.text}
                  </p>
                ))}
              </div>
            ) : (
              <p id={`help-${i}`} className="m3-body" style={{ margin: 0, padding: "0 16px 16px", color: "var(--m3-on-surface-variant)" }}>{a}</p>
            ))}
          </div>
        ))}
      </section>
      <p className="m3-body" style={{ margin: "0 4px", color: "var(--m3-on-surface-variant)" }}>Something else? Ask an admin, or send it through <Link href="/grievances" style={{ color: "var(--m3-primary)", fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 3 }}>Speak up</Link>.</p>
    </div>
  );
}
