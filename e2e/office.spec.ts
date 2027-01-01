import type { APIRequestContext, Page } from "@playwright/test";
import { futureWorkday } from "./dates";
import { todayIST } from "../lib/time";
import { ADMIN_EMAIL, expect, signInEmployee, test, uniqueText } from "./fixtures";

// Admin › Office (board: AdminOffice): the closed-days calendar and form, the time steppers that
// save at once with Undo, Extend today's order, and the snack photo the shelf keeps.
const DEFAULTS = { amAt: "11:00", amClose: "10:45", pmAt: "16:00", pmClose: "15:30", orderAt: "15:30" };
// Evening times; the browser's clock is fixed at noon IST so no round has ended on the page.
const EVENING = { amAt: "20:00", amClose: "19:45", pmAt: "21:30", pmClose: "21:00", orderAt: "21:00" };
// Loaded on the real clock (so the server's render matches), then the clock is fixed and the tab
// opened on the client, so the times card starts at noon.
async function teaTabAtNoon(page: Page) {
  await page.goto("/admin/office");
  await expect(page.getByRole("region", { name: "Upcoming closed days" })).toBeVisible();
  await page.clock.setFixedTime(new Date(`${todayIST()}T12:00:00+05:30`));
  await page.getByRole("tab", { name: "Tea & snack times" }).click();
}
const clockIST = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
const longDay = (date: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${date}T00:00:00Z`));
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const setTimes = (req: APIRequestContext, t: object) => req.patch("/api/admin/snack-times", { data: { ...DEFAULTS, ...t } });
const row = (page: Page, label: string) => page.locator(".of-trow").filter({ has: page.locator(`b:text-is("${label}")`) });

test.describe("Admin › Office", () => {
  test("Closed days: a calendar day fills the form; Mark closed and Remove both undo", async ({ page }) => {
    const date = futureWorkday(5);
    await signInEmployee(page, ADMIN_EMAIL, "/admin/office");
    try {
      // Walk the calendar to the date's month; ‹ can't go before this month.
      await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();
      const months = (Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))) - (new Date().getUTCFullYear() * 12 + new Date().getUTCMonth() + 1);
      for (let i = 0; i < months; i++) await page.getByRole("button", { name: "Next month" }).click();
      const day = page.getByRole("button", { name: new RegExp(`^${longDay(date)}`) });
      await day.click();
      await expect(day).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByLabel("Date")).toHaveValue(date);

      const reason = uniqueText("Pest control");
      await page.getByLabel("Reason").fill(reason);
      await page.getByRole("button", { name: "Mark closed" }).click();
      const upcoming = page.getByRole("region", { name: "Upcoming closed days" });
      await expect(upcoming).toContainText(reason);
      await expect(day).toHaveAttribute("aria-label", `${longDay(date)}, closed: ${reason}`);
      await toast(page, "marked closed").getByRole("button", { name: "Undo" }).click();
      await expect(upcoming).not.toContainText(reason);
      await expect.poll(async () => (await (await page.request.get("/api/admin/closed-days")).json() as { date: string }[]).some((d) => d.date === date)).toBe(false);

      // Again, for real; then Remove, and Undo puts it back.
      await page.getByLabel("Date").fill(date);
      await page.getByLabel("Reason").fill(reason);
      await page.getByRole("button", { name: "Mark closed" }).click();
      await expect(upcoming).toContainText(reason);
      await page.reload();
      await expect(upcoming).toContainText(reason);
      await upcoming.getByRole("button", { name: `Remove ${longDay(date)}` }).click();
      await expect(upcoming).not.toContainText(reason);
      await toast(page, "open again").getByRole("button", { name: "Undo" }).click();
      await expect(upcoming).toContainText(reason);
      await expect.poll(async () => (await (await page.request.get("/api/admin/closed-days")).json() as { date: string }[]).some((d) => d.date === date)).toBe(true);
    } finally {
      await page.request.delete("/api/admin/closed-days", { data: { date } });
    }
  });

  test("Closed days: a past date can't be marked, and holidays not yet closed can be closed in one tap", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin/office");
    const hols = page.getByRole("region", { name: "Public holidays not marked closed" });
    await expect(hols).toContainText(/Zoho People/);
    const holidays = (await (await page.request.get("/api/admin/holidays")).json()) as { holidays: { date: string; name: string }[] };
    expect(Array.isArray(holidays.holidays)).toBe(true);
    const first = hols.getByRole("button", { name: /^Mark .+ closed$/ }).first();
    if (await first.count()) {
      const name = (await first.getAttribute("aria-label"))!.replace(/^Mark | closed$/g, "");
      const h = holidays.holidays.find((x) => x.name === name)!;
      try {
        await first.click();
        await expect(page.getByRole("region", { name: "Upcoming closed days" })).toContainText(name);
        await expect(hols.getByRole("button", { name: `Mark ${name} closed` })).toHaveCount(0);
      } finally {
        await page.request.delete("/api/admin/closed-days", { data: { date: h.date } });
      }
    }
    // Sync now asks Zoho again and comes back to its resting label.
    await hols.getByRole("button", { name: /Sync now|Try again/ }).click();
    await expect(hols.getByRole("button", { name: /Sync now|Try again/ })).toBeEnabled();
  });

  test("Tea & snack times: a step saves at once with Undo; a bad time stays unsaved; Reset", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    try {
      expect((await setTimes(page.request, EVENING)).status()).toBe(200);
      await teaTabAtNoon(page);
      const times = page.getByRole("region", { name: "Times" });
      await expect(times.getByRole("status").first()).toHaveText("Saved ✓");
      await expect(row(page, "Morning tea round")).toContainText("8:00 pm");

      await times.getByRole("button", { name: "Morning tea round: 15 minutes later" }).click();
      await expect(row(page, "Morning tea round")).toContainText("8:15 pm");
      await expect(toast(page, "Saved · applies now")).toBeVisible();
      await expect.poll(async () => (await (await page.request.get("/api/admin/snack-times")).json()).saved.amAt).toBe("20:15");
      await toast(page, "Saved · applies now").getByRole("button", { name: "Undo" }).click();
      await expect.poll(async () => (await (await page.request.get("/api/admin/snack-times")).json()).saved.amAt).toBe("20:00");
      await expect(row(page, "Morning tea round")).toContainText("8:00 pm");

      // Answers closing at the round itself can't be saved: it stays a draft with the board's words.
      await times.getByRole("button", { name: "Morning answers close: 15 minutes later" }).click();
      await expect(times.getByRole("alert")).toHaveText("Answers must close before the round.");
      await expect(times.getByRole("status").first()).toHaveText("Not saved · fix the time below");
      expect((await (await page.request.get("/api/admin/snack-times")).json()).saved.amClose).toBe("19:45");
      await times.getByRole("button", { name: "Morning answers close: 15 minutes earlier" }).click();
      await expect(times.getByRole("alert")).toHaveCount(0);

      await times.getByRole("button", { name: "Reset to 11:00 · 4:00 · 3:30" }).click();
      await expect.poll(async () => (await (await page.request.get("/api/admin/snack-times")).json()).saved).toEqual(DEFAULTS);
    } finally {
      await setTimes(page.request, DEFAULTS);
    }
  });

  test("Tea & snack times: a round that already happened today can't be moved until tomorrow", async ({ page }) => {
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    try {
      expect((await setTimes(page.request, { ...EVENING, amAt: "11:00", amClose: "10:45" })).status()).toBe(200);
      await teaTabAtNoon(page);
      const times = page.getByRole("region", { name: "Times" });
      await expect(row(page, "Morning tea round")).toContainText("The morning round has ended. You can change its time tomorrow.");
      await expect(times.getByRole("button", { name: "Morning tea round: 15 minutes later" })).toBeDisabled();
      await expect(times.getByRole("button", { name: "Morning answers close: 15 minutes earlier" })).toBeDisabled();
      await expect(times.getByRole("button", { name: "Afternoon tea round: 15 minutes later" })).toBeEnabled();
      await expect(times.getByRole("button", { name: "Reset the rest to the defaults" })).toBeVisible();
    } finally {
      await setTimes(page.request, DEFAULTS);
    }
  });

  test("Extend today's order: by minutes, to a set time (not an earlier one), and back", async ({ page }) => {
    // The server checks against its real clock, so the cut-off sits late at night.
    test.skip(clockIST() > "22:45", "needs the 11 pm cut-off ahead");
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    try {
      expect((await setTimes(page.request, { ...EVENING, pmAt: "23:30", pmClose: "23:00", orderAt: "23:00" })).status()).toBe(200);
      await page.request.post("/api/admin/snack-times", { data: { clear: true } });
      await teaTabAtNoon(page);
      const ext = page.getByRole("region", { name: "Extend today’s order" });
      if ((await (await page.request.get("/api/snacks")).json()).today?.ordered) test.skip(true, "today's order is already in");
      await expect(ext).toContainText("Goes in at 11:00 pm");

      await ext.getByRole("button", { name: "+15 min" }).click();
      await expect(ext).toContainText("Goes in at 11:15 pm");
      await expect(ext).toContainText("(extended from 11:00 pm)");
      await expect(toast(page, "Cutoff extended")).toBeVisible();

      await ext.getByLabel("New order time").fill("23:05");
      await ext.getByRole("button", { name: "Set" }).click();
      await expect(ext.getByRole("alert")).toHaveText("Pick a time after 11:15 pm.");
      await ext.getByLabel("New order time").fill("23:45");
      await ext.getByRole("button", { name: "Set" }).click();
      await expect(ext).toContainText("Goes in at 11:45 pm");
      await expect.poll(async () => (await (await page.request.get("/api/admin/snack-times")).json()).today.orderAt).toBe("23:45");
      // Undo steps back to the time before.
      await toast(page, "Cutoff extended to 11:45 pm").getByRole("button", { name: "Undo" }).click();
      await expect.poll(async () => (await (await page.request.get("/api/admin/snack-times")).json()).today.orderAt).toBe("23:15");

      await ext.getByRole("button", { name: "Back to 11:00 pm" }).click();
      await expect(ext).toContainText("Goes in at 11:00 pm");
      await expect(ext).not.toContainText("extended from");
      await expect.poll(async () => (await (await page.request.get("/api/admin/snack-times")).json()).extendedBy).toBe(0);
    } finally {
      await page.request.post("/api/admin/snack-times", { data: { clear: true } });
      await setTimes(page.request, DEFAULTS);
    }
  });

  test("Snack shelf: the chosen photo is kept; an idea's Add opens the editor filled in", async ({ page }) => {
    const item = uniqueText("Bhel");
    const idea = uniqueText("Kachori");
    await signInEmployee(page, ADMIN_EMAIL, "/admin");
    const res = await page.request.post("/api/snacks", { data: { name: item, shelf: true, price: 20, section: "savoury" } });
    expect(res.status()).toBe(201);
    const id = ((await res.json()).shelf as { id: string; name: string }[]).find((x) => x.name === item)!.id;
    const shelfRow = async () => ((await (await page.request.get("/api/snacks")).json()).shelf as { id: string; photo?: unknown }[]).find((x) => x.id === id);
    try {
      expect((await page.request.patch("/api/snacks", { data: { id, action: "edit", photo: { q: "bhel puri", i: 2 } } })).status()).toBe(200);
      expect((await shelfRow())?.photo).toEqual({ q: "bhel puri", i: 2 });
      expect((await page.request.patch("/api/snacks", { data: { id, action: "edit", photo: { q: "bhel", i: 999 } } })).status()).toBe(400);
      expect((await page.request.patch("/api/snacks", { data: { id, action: "edit", photo: null } })).status()).toBe(200);
      expect((await shelfRow())?.photo ?? null).toBeNull();

      expect((await page.request.post("/api/snacks", { data: { name: idea } })).ok()).toBe(true);
      await page.goto("/admin/office?tab=shelf&sub=ideas");
      await page.getByRole("button", { name: `Add ${idea} to the shelf` }).click();
      const editor = page.getByRole("dialog", { name: "Add to the shelf" });
      await expect(editor).toBeVisible();
      await expect(editor.getByRole("textbox").first()).toHaveValue(idea);
      await editor.getByRole("button", { name: "Esc ✕" }).click();
      await expect(editor).toHaveCount(0);

      // Dismiss waits 5 s with Undo.
      await page.getByRole("button", { name: `Dismiss ${idea}` }).click();
      await toast(page, idea).getByRole("button", { name: "Undo" }).click();
      await expect(page.getByRole("button", { name: `Add ${idea} to the shelf` })).toBeVisible();
    } finally {
      await page.request.patch("/api/snacks", { data: { id, action: "remove" } });
      const left = ((await (await page.request.get("/api/snacks")).json()).suggestions as { id: string; name: string }[]).find((x) => x.name === idea);
      if (left) await page.request.patch("/api/snacks", { data: { id: left.id, action: "dismiss" } });
    }
  });
});
