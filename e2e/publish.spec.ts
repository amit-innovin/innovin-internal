import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Admin › Publish (board: AdminPublish): compose with a live preview, held 5 s with Undo; who has read
// an important announcement, Nudge, Edit; events with Going / Not going / No answer names, Nudge,
// Duplicate and Cancel.
async function member(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  // A name of its own per run, so the desktop and phone runs never match each other's people.
  const email = uniqueEmail(`${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`);
  await signInEmployee(page, email, "/days");
  const name = email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());
  return { page, email, name, close: () => context.close() };
}
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const published = (page: Page) => page.getByRole("region", { name: "Published" });
const row = (page: Page, title: string) => published(page).getByRole("article").filter({ hasText: title });
type Ann = { id: string; title: string };
// Important announcements pop up for everyone: never leave one behind for later tests.
const remove = async (page: Page, title: string) => {
  const mine = ((await (await page.request.get("/api/announcements")).json()) as Ann[]).find((a) => a.title === title);
  if (mine) await page.request.post("/api/announcements", { data: { action: "delete", id: mine.id } });
};

test.describe("Admin › Publish", () => {
  test("a Feed-only announcement: Undo puts the draft back; pinned, it never pops up", async ({ page, browser }) => {
    test.setTimeout(90_000);
    await signInEmployee(page, ADMIN_EMAIL, "/admin/publish");
    const title = uniqueText("Snacks moved to pantry two");
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Message").fill("From Monday.");
    const preview = page.getByRole("region", { name: "What members see" });
    await expect(preview).toContainText("Pop-up once per person");
    await page.getByRole("switch", { name: "Important" }).click();
    await expect(preview).toContainText("A Feed post only.");
    await page.getByRole("radio", { name: "For a week" }).click();
    await expect(preview).toContainText(/pinned to the top until/);

    await page.getByRole("button", { name: "Publish announcement" }).click();
    await expect(page.getByLabel("Title")).toHaveValue("");
    await toast(page, `Publishing “${title}”`).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByLabel("Title")).toHaveValue(title);

    await page.getByRole("button", { name: "Publish announcement" }).click();
    const r = row(page, title);
    await expect(r).toContainText("Feed post · no pop-up", { timeout: 15_000 });
    await expect(r).toContainText("📌 Pinned until");
    const m = await member(browser, "pbquiet");
    try {
      const next = (await (await m.page.request.get("/api/announcements/important")).json()).announcement as Ann | null;
      expect(next?.title).not.toBe(title);
      const feed = (await (await m.page.request.get("/api/feed")).json()).posts as { title?: string; pinned?: boolean; important?: boolean }[];
      expect(feed.find((p) => p.title === title)).toMatchObject({ pinned: true, important: false });
    } finally {
      await m.close();
      await remove(page, title);
    }
  });

  test("an important announcement: who has read it, Nudge reaches the bell, Edit pops it up again", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const reader = await member(browser, "pbread");
    const late = await member(browser, "pblate");
    await signInEmployee(page, ADMIN_EMAIL, "/admin/publish");
    const title = uniqueText("Wi-Fi password changes");
    try {
      await page.getByLabel("Title").fill(title);
      await page.getByLabel("Message").fill("New one on the pantry board.");
      await page.getByRole("button", { name: "Publish announcement" }).click();
      await expect(row(page, title)).toContainText("Important · pops up", { timeout: 15_000 });
      const ann = ((await (await page.request.get("/api/announcements")).json()) as Ann[]).find((a) => a.title === title)!;
      expect((await reader.page.request.post("/api/announcements/ack", { data: { id: ann.id } })).ok()).toBe(true);

      await page.reload();
      const r = row(page, title);
      await r.getByRole("button", { name: new RegExp(title) }).click();
      await expect(page).toHaveURL(new RegExp(`open=${ann.id}`));
      await expect(r.locator(".pb-ppl-col").filter({ hasText: "Seen ·" })).toContainText(reader.name);
      await expect(r.locator(".pb-ppl-col").filter({ hasText: "Not yet ·" })).toContainText(late.name);

      const nudge = r.getByRole("button", { name: /^Nudge the \d+$/ });
      const sent = page.waitForResponse((res) => res.url().includes("/api/admin/publish-nudge"), { timeout: 15_000 });
      await nudge.click();
      await expect(r.getByRole("button", { name: "Nudged today" })).toBeDisabled();
      expect((await sent).ok()).toBe(true);
      await late.page.goto("/notifications");
      await expect(late.page.locator(".nt-row").filter({ hasText: "1 announcement to read" }).first()).toBeVisible();

      await r.getByRole("button", { name: "Edit" }).click();
      await expect(r).toContainText("Seen-by starts over.");
      await r.getByLabel("Message").fill("New one on the pantry board, and on the fridge.");
      const saved = page.waitForResponse((res) => res.url().endsWith("/api/announcements") && res.request().method() === "POST", { timeout: 15_000 });
      await r.getByRole("button", { name: "Save and pop up again" }).click();
      expect((await saved).ok()).toBe(true);
      await expect(r).toContainText("· edited");
      // The reader who already saw it gets it again.
      await expect.poll(async () => ((await (await reader.page.request.get("/api/announcements/important")).json()).announcement as (Ann & { edited: boolean }) | null)?.edited).toBe(true);
    } finally {
      await reader.close();
      await late.close();
      await remove(page, title);
    }
  });

  test("events: names per answer, Nudge the No answer people, Duplicate, and Cancel asks first", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const quiet = await member(browser, "pbnoans");
    await signInEmployee(page, ADMIN_EMAIL, "/admin/publish?tab=events");
    const title = uniqueText("Badminton evening");
    const day = new Date(Date.now() + 3 * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
    try {
      await page.getByLabel("Title").fill(title);
      await page.getByLabel("Date").fill(day);
      await page.getByLabel("Starts (IST)").fill("18:30");
      await page.getByLabel("Place").fill("Smash Arena");
      await page.getByRole("radio", { name: "Sports" }).click();
      await expect(page.getByRole("region", { name: "What members see" })).toContainText("SPORTS EVENT");
      await page.getByRole("button", { name: "Post event" }).click();
      const list = page.getByRole("region", { name: "Events" });
      const r = list.getByRole("article").filter({ hasText: title });
      await expect(r).toContainText(/\d+ going · \d+ not going · \d+ no answer/, { timeout: 15_000 });

      await r.getByRole("button", { name: new RegExp(title) }).click();
      await expect(r.locator(".pb-ppl-col").filter({ hasText: "No answer ·" })).toContainText(quiet.name);
      const sent = page.waitForResponse((res) => res.url().includes("/api/admin/publish-nudge"), { timeout: 15_000 });
      await r.getByRole("button", { name: /^Nudge the \d+$/ }).click();
      expect((await sent).ok()).toBe(true);
      await quiet.page.goto("/notifications");
      await expect(quiet.page.locator(".nt-row").filter({ hasText: `Going to ${title}?` })).toBeVisible();

      await r.getByRole("button", { name: `Duplicate ${title}` }).click();
      await expect(page.getByLabel("Title")).toHaveValue(title);
      await expect(page.getByLabel("Date")).toHaveValue("");
      await expect(page.getByText(`Copied from ${title}`)).toBeVisible();
      await toast(page, "Copied into New event · pick a date").getByRole("button", { name: "Undo" }).click();
      await expect(page.getByLabel("Title")).toHaveValue("");
      // The toast hands focus back as it closes, which scrolls the page; let it settle.
      await expect(toast(page, "Copied into New event · pick a date")).toHaveCount(0);

      await r.getByRole("button", { name: `Cancel ${title}` }).click();
      const dialog = page.getByRole("dialog", { name: `Cancel ${title}?` });
      await expect(dialog).toContainText("This can’t be undone.");
      await dialog.getByRole("button", { name: "Keep event" }).click();
      await expect(r).not.toContainText("Cancelled");
      await r.getByRole("button", { name: `Cancel ${title}` }).click();
      await dialog.getByRole("button", { name: "Cancel event" }).click();
      await expect(r).toContainText("Cancelled");

      await list.getByRole("tab", { name: /^Past/ }).click();
      await expect(page).toHaveURL(/when=past/);
    } finally {
      await quiet.close();
    }
  });

  test("three columns on desktop, one on phones; the tabs are there on both", async ({ page, isMobile }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin/publish");
    const tabs = page.getByRole("tablist", { name: "What to publish" }).locator("visible=true");
    await expect(tabs).toHaveCount(1);
    const compose = await page.getByRole("heading", { name: "New announcement" }).boundingBox();
    const preview = await page.getByRole("region", { name: "What members see" }).boundingBox();
    const list = await published(page).boundingBox();
    if (isMobile) {
      expect(preview!.y).toBeGreaterThan(compose!.y);
      expect(list!.y).toBeGreaterThan(preview!.y);
    } else {
      expect(preview!.x).toBeGreaterThan(compose!.x);
      expect(list!.x).toBeGreaterThan(preview!.x);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await tabs.getByRole("tab", { name: "Events" }).click();
    await expect(page).toHaveURL(/tab=events/);
    await expect(page.getByRole("heading", { name: "New event" })).toBeVisible();
  });
});
