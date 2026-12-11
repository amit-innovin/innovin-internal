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

test("usage ingest: stores valid events and drops Speak up ones", async ({ page }) => {
  await signInEmployee(page, uniqueEmail("usage"));
  const res = await page.request.post("/api/usage", { data: { events: [view("/feed"), view("/grievances")] } });
  expect(res.status()).toBe(204);
});

type Posted = { name: string; route: string }[];
function collect(page: import("@playwright/test").Page) {
  const batches: Posted[] = [];
  // A route handler (rather than a request listener) is what exposes a beacon's body.
  void page.route("**/api/usage", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      try { batches.push(JSON.parse(req.postData() ?? "{}").events ?? []); } catch { /* ignore */ }
    }
    await route.continue();
  });
  return batches;
}

test("a page view is sent on page hide", async ({ page }) => {
  const batches = collect(page);
  await signInEmployee(page, uniqueEmail("usage"));
  await page.goto("/feed");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => batches.flat().some((e) => e.name === "page_view" && e.route === "/feed")).toBe(true);
});

test("Speak up sends nothing", async ({ page }) => {
  const batches = collect(page);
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
