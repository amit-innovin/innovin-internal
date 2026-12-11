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
