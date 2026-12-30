"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Link2, Search } from "lucide-react";
import { toast } from "sonner";
import { WorkspaceLink as Link } from "@/components/m3/workspace-link";
import { isTyping } from "@/components/admin-app/inbox";
import { HELP, HELP_TOPICS, helpIdFromHash, helpShown, parseTopic, topicLabel, type HelpFilter } from "@/lib/help";
import { installState, installWay, isPhoneUA, promptInstall, subscribeInstall, type InstallWay } from "@/lib/install";

// How inhouse works (boards HelpPhone / HelpDesktop): install card, search, topics, and answers
// that open one at a time. The topic lives in the URL; "#help-<id>" opens and highlights an answer.
export function HelpPage() {
  const params = useSearchParams();
  const pathname = usePathname();
  const { replace } = useRouter();
  const topic = parseTopic(params.get("topic"));
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>("attendance");
  const [flash, setFlash] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const shown = helpShown(HELP, topic, text);
  const q = text.trim();

  const pickTopic = (t: HelpFilter) => {
    const qp = new URLSearchParams(params.toString());
    if (t === "all") qp.delete("topic");
    else qp.set("topic", t);
    const qs = qp.toString();
    replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  // A copied link (/help#help-wifi) opens its answer, scrolls to it and highlights it briefly.
  useEffect(() => {
    const go = () => {
      const id = helpIdFromHash(window.location.hash);
      if (!id) return;
      setOpen(id);
      setFlash(id);
      timers.current.push(setTimeout(() => setFlash(null), 1800));
      requestAnimationFrame(() => document.getElementById(`help-${id}`)?.scrollIntoView({ block: "center" }));
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
  }, []);

  // "/" jumps to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copy = async (id: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/help#help-${id}`);
    } catch {
      toast.error("Couldn’t copy the link");
      return;
    }
    setCopied(id);
    timers.current.push(setTimeout(() => setCopied((c) => (c === id ? null : c)), 3000));
    toast("Link copied: it opens this answer");
  };

  return (
    <div className="m3 m3-page hp-page">
      <aside className="hp-rail">
        <header className="hp-head">
          <Link href="/account" className="m3-btn m3-btn-text m3-back hp-back" aria-label="Back to account"><ArrowLeft size={24} aria-hidden="true" /></Link>
          <span>
            <Link href="/account" className="hp-eyebrow">Account ›</Link>
            <h1 className="m3-h1 hp-h1">How inhouse works</h1>
          </span>
        </header>
        <InstallCard />
        <label className="hp-search">
          <Search size={18} aria-hidden="true" />
          <input ref={search} type="search" value={text} placeholder="Search help" aria-label="Search help" aria-keyshortcuts="/"
            onChange={(e) => { setText(e.target.value); setOpen(null); }} />
          <kbd className="hp-kbd" aria-hidden="true">/</kbd>
        </label>
        <nav className="hp-topics" aria-label="Topics">
          {HELP_TOPICS.map((t) => (
            <button key={t.id} type="button" className="hp-topic" aria-pressed={topic === t.id} onClick={() => pickTopic(t.id)}>
              <span className="hp-topic-icon" aria-hidden="true">{t.icon}</span>{t.label}
            </button>
          ))}
        </nav>
      </aside>

      <section className="hp-main" aria-label="Answers">
        <div className="hp-listhead">
          <b>{q ? `Results for “${q}”` : topic === "all" ? "All answers" : topicLabel(topic)}</b>
          <span className="m3-small">Copy link opens straight to an answer</span>
        </div>
        <div className="hp-list">
          {shown.map((f) => {
            const isOpen = open === f.id || (!!q && shown.length <= 2);
            return (
              <div key={f.id} id={`help-${f.id}`} className="hp-qa" data-flash={flash === f.id || copied === f.id || undefined}>
                <h2 className="hp-q">
                  <button type="button" aria-expanded={isOpen} aria-controls={`help-${f.id}-a`} onClick={() => setOpen(open === f.id ? null : f.id)}>
                    <span className="hp-q-text">{f.q}</span>
                    {topic === "all" && <span className="hp-q-topic">{topicLabel(f.topic)}</span>}
                    <ChevronDown size={20} aria-hidden="true" className="hp-chev" />
                  </button>
                </h2>
                {isOpen && (
                  <div id={`help-${f.id}-a`} className="hp-a">
                    <p>{f.a}</p>
                    <span className="hp-actions">
                      {f.href && <Link href={f.href} className="m3-btn m3-btn-tonal hp-small">{f.go} ›</Link>}
                      <button type="button" className="m3-btn m3-btn-outlined hp-small" onClick={() => copy(f.id)}>
                        <Link2 size={16} aria-hidden="true" className="hp-link-icon" />{copied === f.id ? "Link copied" : "Copy link"}
                      </button>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
          {shown.length === 0 && (
            <p className="hp-none"><span aria-hidden="true" className="hp-none-icon">🔍</span>No answer for “{q}” yet. <Link href="/feedback">Ask in Feedback</Link></p>
          )}
        </div>
        <Link href="/feedback" className="hp-stuck">
          <span aria-hidden="true" className="hp-stuck-icon">💬</span>
          <span className="hp-stuck-text"><b>Still stuck?</b><span className="m3-small">Ask in Feedback, with your name or anonymously</span></span>
          <ChevronRight size={20} aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}

const MANUAL: Partial<Record<InstallWay, string>> = {
  "mac-safari": "In Safari, choose File › Add to Dock.",
  "desktop-firefox": "Firefox can’t install apps on a computer. Open inhouse in Chrome or Edge to install it.",
  desktop: "Click the Install icon on the right of the address bar, or open the browser menu ⋮ and choose Install.",
  phone: "Open the browser menu ⋮ and tap Add to Home screen or Install.",
};

// The install card fits the browser: a real Install button where the browser offers one, three
// steps on iPhone, written steps elsewhere, and "Installed" once inhouse runs as an app.
function InstallCard() {
  const state = useSyncExternalStore(subscribeInstall, installState, () => "none");
  const [env, setEnv] = useState<{ standalone: boolean; ua: string; touch: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { standalone?: boolean };
    setEnv({ standalone: window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true, ua: nav.userAgent, touch: nav.maxTouchPoints > 1 });
  }, []);
  if (!env) return null;
  const way = installWay({ ...env, installed: state === "installed", canPrompt: state === "prompt" });
  const phone = isPhoneUA(env.ua) || way === "ios";

  if (way === "installed") {
    return <p className="hp-installed" role="status">✓ Installed. Open inhouse from your {phone ? "home screen" : "dock or Start menu"}.</p>;
  }
  const install = async () => {
    setBusy(true);
    try { await promptInstall(); } finally { setBusy(false); }
  };
  return (
    <section className="hp-install" aria-label="Install inhouse">
      <span className="hp-install-top">
        <span className="hp-install-icon" aria-hidden="true">{phone ? "📲" : "💻"}</span>
        <span>
          <b>{way === "ios" ? "Add inhouse to your Home Screen" : "Install inhouse"}</b>
          <span className="hp-install-line">
            {way === "ios" ? "iPhone needs three taps in Safari. You get notifications after."
              : way === "prompt" ? (phone ? "Opens like an app, with notifications." : "Opens in its own window, with notifications.")
              : MANUAL[way]}
          </span>
        </span>
      </span>
      {way === "prompt" && <button type="button" className="m3-btn hp-install-btn" onClick={install} disabled={busy}>Install inhouse</button>}
      {way === "ios" && (
        <ol className="hp-steps">
          <li>Tap Share <b aria-hidden="true">⬆︎</b> at the bottom of Safari</li>
          <li>Tap <b>Add to Home Screen</b></li>
          <li>Tap <b>Add</b></li>
        </ol>
      )}
    </section>
  );
}
