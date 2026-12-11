import type { Page } from "@playwright/test";
import { expect, isMobile, signInEmployee, test, uniqueEmail } from "./fixtures";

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

const openSheet = async (page: Page) => {
  await page.getByRole("main").getByRole("button", { name: "Suggest a snack" }).click();
  const dialog = page.getByRole("dialog", { name: "Suggest a snack" });
  await expect(dialog).toBeVisible();
  return dialog;
};

test("the sheet closes from the handle, not from scrolling", async ({ page }) => {
  test.skip(!isMobile(page), "the handle is drawn below 1100px; this drags it with a phone-sized viewport");
  const dialog = await openSheet(page);
  await dialog.hover();
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  await expect(dialog).toBeVisible();
  const box = (await dialog.getByRole("button", { name: "Close", exact: true }).first().boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 250, { steps: 10 });
  await page.mouse.up();
  await expect(dialog).toBeHidden();
});

test("the sheet's handle is a Close button and focus stays inside", async ({ page }) => {
  const dialog = await openSheet(page);
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
  }
  if (isMobile(page)) {
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  } else {
    await page.keyboard.press("Escape");
  }
  await expect(dialog).toBeHidden();
});

test("a full-screen viewer opened from a scrolled sheet covers the viewport", async ({ page }) => {
  const dialog = await openSheet(page);
  await dialog.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  expect(await dialog.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await dialog.getByRole("button", { name: "Open viewer" }).click();
  const viewer = page.getByRole("img", { name: "Full-screen viewer" });
  await expect(viewer).toBeVisible();
  const box = (await viewer.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box).toMatchObject({ x: 0, y: 0, width: vp.width, height: vp.height });
  expect(await dialog.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
});

test("numbers roll to the new value and read correctly", async ({ page }) => {
  const add = page.getByRole("main").getByRole("button", { name: "Add 1,250" });
  await add.click();
  await add.click();
  await expect(page.getByRole("main").getByText("2,500 steps today")).toBeAttached();
});

test("celebration respects reduced motion", async ({ page }) => {
  const win = page.getByRole("main").getByRole("button", { name: "All done for today" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await win.click();
  await page.waitForTimeout(300);
  await expect(page.locator(".m3-confetti")).toHaveCount(0);

  // The guard allows one celebration per day; the reduced-motion click above used it up.
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("celebrated:")).forEach((k) => localStorage.removeItem(k)));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await win.click();
  await expect(page.locator(".m3-confetti").first()).toBeAttached();
  await page.waitForTimeout(2000);
  await expect(page.locator(".m3-confetti")).toHaveCount(0);
});
