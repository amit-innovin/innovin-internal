import { request as pwRequest } from "@playwright/test";
import { expect, signInEmployee, test, uniqueEmail } from "./fixtures";

const view = (route: string) => ({ name: "page_view", route, props: {} });

test("usage ingest: signed out is dropped", async ({ baseURL }) => {
  const ctx = await pwRequest.newContext({ baseURL });
  const res = await ctx.post("/api/usage", { data: { events: [view("/feed")] } });
  expect(res.status()).toBe(204);
  await ctx.dispose();
});

test("usage ingest: rejects bad batches", async ({ page }) => {
  await signInEmployee(page, uniqueEmail("usage"));
  expect((await page.request.post("/api/usage", { data: {} })).status()).toBe(400);
  expect((await page.request.post("/api/usage", { data: { events: "x" } })).status()).toBe(400);
  const many = Array.from({ length: 51 }, () => view("/feed"));
  expect((await page.request.post("/api/usage", { data: { events: many } })).status()).toBe(400);
});

test("usage ingest: accepts a mixed batch", async ({ page }) => {
  await signInEmployee(page, uniqueEmail("usage"));
  const res = await page.request.post("/api/usage", { data: { events: [view("/feed"), view("/grievances")] } });
  expect(res.status()).toBe(204);
});

type Posted = { name: string; route: string }[];
async function collect(page: import("@playwright/test").Page) {
  const batches: Posted[] = [];
  // A route handler (rather than a request listener) is what exposes a beacon's body.
  await page.route("**/api/usage", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      try { batches.push(JSON.parse(req.postData() ?? "{}").events ?? []); } catch { /* ignore */ }
    }
    await route.continue();
  });
  return batches;
}

test("a page view is sent on page hide", async ({ page }) => {
  const batches = await collect(page);
  await signInEmployee(page, uniqueEmail("usage"));
  await page.goto("/feed");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => batches.flat().some((e) => e.name === "page_view" && e.route === "/feed")).toBe(true);
});

test("Speak up sends nothing", async ({ page }) => {
  const batches = await collect(page);
  await signInEmployee(page, uniqueEmail("usage"));
  await page.goto("/grievances");
  await page.locator("textarea, input[type=text]").first().fill("something private");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.waitForTimeout(1000);
  await page.goto("/feed");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => batches.flat().some((e) => e.name === "page_view" && e.route === "/feed")).toBe(true);
  expect(batches.flat().filter((e) => e.route.startsWith("/grievances"))).toEqual([]);
});

test("a soft visit to Speak up leaves no vitals or page views", async ({ page }) => {
  const batches = await collect(page);
  await signInEmployee(page, uniqueEmail("usage"));
  await page.goto("/feed");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => batches.flat().some((e) => e.name === "page_view" && e.route === "/feed")).toBe(true);
  // Soft navigation by a real link, not page.goto.
  if ((await page.locator('a[href="/grievances"]').count()) === 0) await page.goto("/browse");
  await page.waitForTimeout(500);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide"))); // flush what was queued before the visit
  await page.waitForTimeout(500);
  const before = batches.flat().length;
  await page.locator('a[href="/grievances"]').first().click();
  await expect(page).toHaveURL(/\/grievances/);
  await page.locator("textarea").first().fill("something private");
  await page.goBack();
  await expect(page).toHaveURL(/\/(feed|browse)/);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1500);
  // Only what was posted after the visit began: earlier vitals are legitimately queued.
  const after = batches.flat().slice(before);
  expect(after.filter((e) => e.name === "web_vital")).toEqual([]);
  expect(after.filter((e) => e.name === "page_view")).toEqual([]);
  expect(batches.flat().filter((e) => e.route.startsWith("/grievances"))).toEqual([]);
});

test("posting on Feedback sends no usage event, so an anonymous post can't be timed to its author", async ({ page }) => {
  const batches = await collect(page);
  await signInEmployee(page, uniqueEmail("usage"), "/feedback");
  await page.getByRole("button", { name: "Say what you'd change…" }).click();
  await page.getByRole("radio", { name: "Office", exact: true }).click();
  await page.getByLabel("Your feedback").fill(`Private idea ${Date.now()}`);
  await page.getByRole("radio", { name: "Anonymous" }).click();
  await page.getByRole("button", { name: "Post", exact: true }).click();
  // The held send goes out after 5 s; give it time, then flush the telemetry queue.
  await expect(page.getByText("Sending…")).toHaveCount(0, { timeout: 10_000 });
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => batches.flat().some((e) => e.name === "page_view" && e.route === "/feedback")).toBe(true);
  expect(batches.flat().filter((e) => e.name !== "page_view" && e.name !== "web_vital")).toEqual([]);
});
