// Installing inhouse as an app (Help's install card, boards HelpPhone / HelpDesktop).
// Chrome and Edge fire `beforeinstallprompt` once, often before Help is ever opened, so the app
// shell starts listening at load and keeps the event here. The browser's own install banner is
// left alone (no preventDefault): this only adds a button that can open the same prompt later.

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: PromptEvent | null = null;
let justInstalled = false;
let listening = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function listenForInstall() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (e) => { deferred = e as PromptEvent; emit(); });
  window.addEventListener("appinstalled", () => { deferred = null; justInstalled = true; emit(); });
}

export const subscribeInstall = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const installState = () => (justInstalled ? "installed" : deferred ? "prompt" : "none");

/** Opens the browser's install prompt. The event works once, so it's dropped either way. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === "accepted") justInstalled = true;
  emit();
  return outcome === "accepted";
}

export type InstallWay = "installed" | "prompt" | "ios" | "mac-safari" | "desktop-firefox" | "desktop" | "phone";

/** Which install help fits this browser. Pure, so it can be tested with any user agent. */
export function installWay(input: { standalone: boolean; installed: boolean; canPrompt: boolean; ua: string; touch: boolean }): InstallWay {
  const { ua } = input;
  if (input.standalone || input.installed) return "installed";
  if (input.canPrompt) return "prompt";
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && input.touch)) return "ios";
  if (/Android|Mobile/.test(ua)) return "phone";
  if (/Firefox\//.test(ua)) return "desktop-firefox";
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua)) return "mac-safari";
  return "desktop";
}

export const isPhoneUA = (ua: string) => /Android|iPhone|iPad|iPod|Mobile/.test(ua);
