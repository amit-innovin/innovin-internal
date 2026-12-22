import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

async function person(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, "/");
  return { page, close: () => context.close() };
}

// Opens the composer, fills it in and posts. The post is held for 5 s (Undo), then sent.
async function compose(page: Page, o: { category: string; text: string; anonymous?: boolean }) {
  await page.getByRole("button", { name: "Say what you'd change…" }).click();
  const form = page.getByRole("region", { name: "New feedback" });
  await form.getByRole("radio", { name: o.category, exact: true }).click();
  await form.getByLabel("Your feedback").fill(o.text);
  if (o.anonymous) await form.getByRole("radio", { name: "Anonymous" }).click();
  await form.getByRole("button", { name: "Post", exact: true }).click();
}
const card = (page: Page, text: string) => page.getByRole("article").filter({ hasText: text });
const meToo = (scope: ReturnType<typeof card>) => scope.getByRole("button", { name: /^Me too/ });

test.describe("Feedback board", () => {
  test("the composer offers Office, Snacks, App, Other, and a named post shows to everyone", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("fbnamed"), "/feedback");
    await expect(page.getByRole("heading", { level: 1, name: "Feedback" })).toBeVisible();
    await page.getByRole("button", { name: "Say what you'd change…" }).click();
    const chips = page.getByRole("region", { name: "New feedback" }).getByRole("radiogroup", { name: "About" }).getByRole("radio");
    await expect(chips).toHaveText(["Office", "Snacks", "App", "Other"]);
    await page.getByRole("button", { name: "Cancel" }).click();

    const text = uniqueText("Warmer meeting room");
    await compose(page, { category: "Office", text });
    await expect(page.getByText("Posting to everyone…")).toBeVisible();
    const mine = card(page, text);
    await expect(mine.getByText("Sending…")).toBeVisible();
    await expect(mine.getByText("Sending…")).toHaveCount(0, { timeout: 10_000 });
    await expect(mine.getByText("yours", { exact: false })).toBeVisible();
    // You can't Me-too your own.
    await expect(meToo(mine)).toBeDisabled();
    await expect(mine.getByText("Others can add Me too")).toBeVisible();

    // Someone else sees it, with Me too.
    const other = await person(browser, uniqueEmail("fbother"));
    await other.page.goto("/feedback?sort=new");
    const theirs = card(other.page, text);
    await expect(theirs.getByText("Office", { exact: false })).toBeVisible();
    await expect(theirs.getByText("yours", { exact: false })).toHaveCount(0);
    await meToo(theirs).click();
    await expect(meToo(theirs)).toHaveAttribute("aria-pressed", "true");
    await expect(theirs.getByText("You", { exact: true })).toBeVisible();
    await other.page.reload();
    await expect(meToo(card(other.page, text))).toHaveAttribute("aria-pressed", "true");
    await expect(meToo(card(other.page, text))).toContainText("1");
    await other.close();

    // It isn't a Feed post.
    await page.goto("/feed");
    await expect(page.getByRole("heading", { level: 1, name: "Feed" })).toBeVisible();
    await expect(page.getByText(text)).toHaveCount(0);
  });

  test("Undo puts the draft back and posts nothing", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("fbundo"), "/feedback");
    const text = uniqueText("Never sent");
    await compose(page, { category: "Snacks", text });
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByLabel("Your feedback")).toHaveValue(text);
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.waitForTimeout(6000);
    await page.reload();
    await expect(page.getByText(text)).toHaveCount(0);
  });

  test("an anonymous post has no author, is yours only in this browser, and its author hears when it's done", async ({ page, browser }) => {
    const email = uniqueEmail("fbanon");
    await signInEmployee(page, email, "/feedback");
    const text = uniqueText("Quiet corner for calls");
    await compose(page, { category: "Other", text, anonymous: true });
    await expect(page.getByText("Posting anonymously…")).toBeVisible();
    const mine = card(page, text);
    // Even while it's held, the author's own copy shows the day, never a time.
    await expect(mine).toContainText("Today");
    await expect(mine).not.toContainText(/Just now|min ago|hours? ago/);
    await expect(mine.getByText("Sending…")).toHaveCount(0, { timeout: 10_000 });
    await expect(mine.getByText("Anonymous", { exact: true })).toBeVisible();
    await expect(mine.getByText("yours", { exact: false })).toBeVisible();

    // The board never says who posted it, not even to an admin.
    const board = await (await page.request.get("/api/feedback")).json();
    const row = board.items.find((i: { text: string }) => i.text === text);
    expect(row).toMatchObject({ who: null, mine: true, dayOnly: true });
    expect(JSON.stringify(row)).not.toContain(email);

    // Same person, another browser: not marked as theirs, and they can add Me too.
    const elsewhere = await person(browser, email);
    await elsewhere.page.goto("/feedback?sort=new");
    await expect(card(elsewhere.page, text).getByText("yours", { exact: false })).toHaveCount(0);
    await elsewhere.close();

    // An admin marks it Done with a reply.
    const admin = await person(browser, ADMIN_EMAIL);
    // The old address opens the Feedback board inside Speak up.
    await admin.page.goto("/admin/feedback");
    await expect(admin.page).toHaveURL(/\/admin\/speak-up\?view=feedback$/);
    await admin.page.getByRole("button", { name: new RegExp(text) }).click();
    const item = admin.page.getByRole("article").filter({ hasText: text });
    await expect(item.getByText("Anonymous", { exact: true })).toBeVisible();
    await expect(item.getByText(/no author stored/)).toBeVisible();
    await item.getByLabel("Reply everyone sees").fill("Booth arriving Friday");
    await item.getByRole("button", { name: "Save", exact: true }).click();
    await expect(admin.page.locator("[data-sonner-toast]").filter({ hasText: "Reply saved" })).toBeVisible();
    await item.getByRole("radio", { name: "Done" }).click();
    await expect(admin.page.locator("[data-sonner-toast]").filter({ hasText: "Marked Done" })).toBeVisible();
    // Both are held for the Undo window; wait for them to go out.
    await expect(admin.page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 12_000 });
    await admin.close();

    // The author sees it moved, with the reply, and gets told on this browser.
    await page.goto("/feedback?show=done");
    await expect(card(page, text).getByText("Booth arriving Friday")).toBeVisible();
    const notes = await (await page.request.get("/api/notifications")).json();
    expect(notes.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "feedback", title: "Your feedback is done", body: "Booth arriving Friday" })]));
  });

  test("only admins can change the status or remove an item", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("fbguard"), "/feedback");
    const res = await page.request.post("/api/feedback", { data: { category: "App", body: uniqueText("Guarded"), anonymous: false } });
    expect(res.status()).toBe(201);
    const { id } = await res.json();
    expect((await page.request.patch("/api/feedback", { data: { id, status: "done" } })).status()).toBe(403);
    expect((await page.request.delete("/api/feedback", { data: { id } })).status()).toBe(403);
    // Your own item can't get your Me too.
    expect((await page.request.patch("/api/feedback", { data: { id } })).status()).toBe(400);
    // Bad input is refused.
    expect((await page.request.post("/api/feedback", { data: { category: "Snacks!", body: "x", anonymous: false } })).status()).toBe(400);
    expect((await page.request.post("/api/feedback", { data: { category: "App", body: "", anonymous: false } })).status()).toBe(400);
    // Feedback items can't be reacted to or reported through the Feed.
    expect((await page.request.patch("/api/notices", { data: { id, emoji: "❤️" } })).status()).toBe(404);
    expect((await page.request.post("/api/notices/report", { data: { id } })).status()).toBe(404);
  });
});
