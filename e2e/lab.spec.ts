import type { Page } from "@playwright/test";
import { expect, signInEmployee, test, uniqueEmail } from "./fixtures";

// /api/lab keeps its records in server memory, so each test clears it first. The suite runs on
// one worker (playwright.config), so the desktop and mobile projects never overlap here.
type Rec = { method: string; json: Record<string, unknown>; at: string };
const records = async (page: Page) => ((await (await page.request.get("/api/lab")).json()) as Rec[]).map((r) => r.json);

test.beforeEach(async ({ page }) => {
  expect((await page.request.delete("/api/lab")).status()).toBe(200);
  await signInEmployee(page, uniqueEmail("lab"), "/lab");
  await expect(page.getByRole("heading", { name: "Instant, with Undo" })).toBeVisible();
});

const tile = (page: Page, name: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: name }).getByRole("button");
const toast = (page: Page) => page.locator("[data-sonner-toast]");

test("an instant pick saves at once and Undo writes the reversal", async ({ page }) => {
  await tile(page, "Samosa").click();
  await expect(tile(page, "Samosa")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => records(page)).toEqual([{ pick: "samosa" }]);
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await expect(tile(page, "Samosa")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => records(page)).toEqual([{ pick: "samosa" }, { pick: null }]);
});

test("a failed instant action rolls back without Undo", async ({ page }) => {
  await page.getByRole("checkbox", { name: "Fail next" }).check();
  await tile(page, "Samosa").click();
  await expect(toast(page).filter({ hasText: "The lab was told to fail this one" })).toBeVisible();
  await expect(tile(page, "Samosa")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});

test("a held wave is not sent until the toast goes", async ({ page }) => {
  await page.getByRole("button", { name: "Wave", exact: true }).click();
  await expect(toast(page).filter({ hasText: "Waving at Priya…" })).toBeVisible();
  // The drain bar is absolutely placed; the toast itself must be what it sits in, at its foot.
  const bar = await page.locator(".m3-undo-drain").evaluate((el: HTMLElement) => {
    const t = el.closest("[data-sonner-toast]") as HTMLElement, b = el.getBoundingClientRect(), r = t.getBoundingClientRect();
    return { holder: el.offsetParent === t, position: getComputedStyle(t).position, atFoot: Math.abs(b.bottom - r.bottom) <= 1.5, inside: b.left >= r.left - 1 && b.right <= r.right + 1 };
  });
  expect(bar).toEqual({ holder: true, position: "absolute", atFoot: true, inside: true });
  await page.waitForTimeout(1000);
  expect(await records(page)).toEqual([]);
  await page.waitForTimeout(5000);
  await expect.poll(() => records(page)).toEqual([{ wave: "priya" }]);
});

test("Undo on a held wave sends nothing", async ({ page }) => {
  await page.getByRole("button", { name: "Wave", exact: true }).click();
  await toast(page).getByRole("button", { name: "Undo" }).click();
  await page.waitForTimeout(6000);
  expect(await records(page)).toEqual([]);
  await expect(page.getByRole("button", { name: "Wave", exact: true })).toBeVisible();
});

test("a held send still goes out when the page is hidden", async ({ page }) => {
  await page.getByRole("button", { name: "Wave", exact: true }).click();
  await expect(toast(page).filter({ hasText: "Waving at Priya…" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => records(page), { timeout: 1000 }).toEqual([{ wave: "priya" }]);
  await page.waitForTimeout(6000);
  expect(await records(page)).toEqual([{ wave: "priya" }]);
});
