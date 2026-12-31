import { describe, expect, it } from "vitest";
import { HELP, helpIdFromHash, helpShown, parseTopic, topicLabel } from "@/lib/help";
import { installWay } from "@/lib/install";
import { HI_PER_DAY } from "@/lib/hi";
import { OFFICE_DAY_TARGET } from "@/lib/office-days";
import { RETENTION_DAYS } from "@/lib/usage";

describe("help answers", () => {
  it("has unique ids, a known topic, and a link label wherever there is a link", () => {
    expect(new Set(HELP.map((f) => f.id)).size).toBe(HELP.length);
    for (const f of HELP) {
      expect(["days", "office", "people", "privacy"]).toContain(f.topic);
      expect(!!f.href).toBe(!!f.go);
    }
  });
  it("states the real Say hi cap and promises nothing unbuilt", () => {
    expect(HELP.find((f) => f.id === "say-hi")?.a).toContain(`Up to ${HI_PER_DAY} a day`);
    // Editing announcements is built now (Publish › Edit), so Help says what it does.
    expect(HELP.find((f) => f.id === "announcements")?.a).toContain("If an admin edits an Important one, it pops up again.");
    expect(HELP.find((f) => f.id === "measure")?.a).toContain(`${RETENTION_DAYS} days`);
    expect(HELP.find((f) => f.id === "office-days")?.a).toMatch(new RegExp(`^${OFFICE_DAY_TARGET} a month`));
  });
  it("filters by topic and by search text, case ignored", () => {
    expect(helpShown(HELP, "all", "")).toHaveLength(HELP.length);
    expect(helpShown(HELP, "privacy", "").map((f) => f.id)).toEqual(["location", "measure", "notifications"]);
    expect(helpShown(HELP, "all", "  ZOHO ").map((f) => f.id)).toEqual(["leave"]);
    expect(helpShown(HELP, "people", "zoho")).toEqual([]);
  });
  it("reads topics and answer links safely", () => {
    expect(parseTopic("office")).toBe("office");
    expect(parseTopic("nope")).toBe("all");
    expect(parseTopic(null)).toBe("all");
    expect(topicLabel("days")).toBe("Attendance");
    expect(helpIdFromHash("#help-wifi")).toBe("wifi");
    expect(helpIdFromHash("#help-nope")).toBeNull();
    expect(helpIdFromHash("#wifi")).toBeNull();
  });
});

describe("installWay", () => {
  const base = { standalone: false, installed: false, canPrompt: false, touch: false };
  const UA = {
    chromeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    safariMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    chromeMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    firefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    android: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  };
  it("prefers installed, then the browser's prompt", () => {
    expect(installWay({ ...base, standalone: true, canPrompt: true, ua: UA.chromeWin })).toBe("installed");
    expect(installWay({ ...base, installed: true, ua: UA.chromeWin })).toBe("installed");
    expect(installWay({ ...base, canPrompt: true, ua: UA.android })).toBe("prompt");
  });
  it("picks written steps for each browser without a prompt", () => {
    expect(installWay({ ...base, ua: UA.iphone })).toBe("ios");
    expect(installWay({ ...base, ua: UA.safariMac, touch: true })).toBe("ios"); // iPad
    expect(installWay({ ...base, ua: UA.safariMac })).toBe("mac-safari");
    expect(installWay({ ...base, ua: UA.chromeMac })).toBe("desktop");
    expect(installWay({ ...base, ua: UA.firefox })).toBe("desktop-firefox");
    expect(installWay({ ...base, ua: UA.chromeWin })).toBe("desktop");
    expect(installWay({ ...base, ua: UA.android })).toBe("phone");
  });
});
