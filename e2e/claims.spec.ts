import type { Browser, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Reimbursements: a member claims with the bill attached; any admin approves or rejects (never
// their own) and marks it paid; the member's bell says so. Bills are private.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP438CAFWEXHbQSAKmzX8FBxi1QAAAAAElFTkSuQmCC", "base64");
const pngUrl = `data:image/png;base64,${PNG.toString("base64")}`;
const nowIST = () => new Date(Date.now() + 5.5 * 3_600_000 - 60_000).toISOString().slice(0, 16);
// Whole paise as text ("834.07"): random so runs don't trip the duplicate check.
const amount = () => (100 + Math.floor(Math.random() * 90_000) / 100).toFixed(2);

async function person(browser: Browser, email: string, path = "/claims") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, path);
  return { page, close: () => context.close() };
}
const claim = (page: Page, data: Record<string, unknown>) =>
  page.request.post("/api/claims", { data: { action: "create", category: "Travel", purpose: "Cab", amount: amount(), spentAt: nowIST(), bill: { name: "bill.png", dataUrl: pngUrl }, ...data } });

test.describe("Reimbursements", () => {
  test("claim with a bill, an admin approves and pays it, and the bell says so; the bill stays private", async ({ page, browser }) => {
    const me = uniqueEmail("claimer");
    await signInEmployee(page, me, "/claims");
    const purpose = uniqueText("Cab to client");
    const rs = amount();
    await page.getByRole("button", { name: "New claim" }).click();
    const sheet = page.getByRole("dialog", { name: "New claim" });
    await sheet.getByRole("button", { name: "Travel" }).click();
    await sheet.getByRole("textbox", { name: "Purpose" }).fill(purpose);
    await sheet.getByRole("textbox", { name: "Amount (₹)" }).fill(rs);
    await sheet.getByLabel("Bill (photo or PDF)").setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: PNG });
    await sheet.getByRole("button", { name: "Send for approval" }).click();
    await expect(sheet).toHaveCount(0);
    const mine = page.getByRole("list", { name: "Your claims" }).getByRole("listitem").filter({ hasText: purpose });
    await expect(mine).toContainText("Waiting for approval");
    const billHref = await mine.getByRole("link", { name: "Bill" }).getAttribute("href");
    const own = await page.request.get(billHref!);
    expect(own.status()).toBe(200);
    expect(own.headers()["content-type"]).toBe("image/jpeg"); // shrunk on the device

    // Someone else can't open it.
    const other = await person(browser, uniqueEmail("nosy"));
    expect((await other.page.request.get(billHref!)).status()).toBe(404);
    await other.close();

    // An admin sees it in Needs you, approves, then marks it paid.
    const admin = await person(browser, ADMIN_EMAIL, "/admin");
    await expect(admin.page.getByRole("region", { name: "Needs you" })).toContainText(/claims? to review/);
    await admin.page.goto("/admin/claims");
    const row = admin.page.getByRole("button", { name: new RegExp(`claim by ${me.split("@")[0].split(".")[0]}`, "i") }).first();
    await row.click();
    const review = admin.page.getByRole("dialog");
    await expect(review).toContainText(purpose);
    await expect(review.getByRole("img", { name: /^Bill for/ })).toBeVisible();
    await review.getByRole("button", { name: "Approve" }).click();
    await expect(review).toHaveCount(0);
    await admin.page.getByRole("button", { name: /^To pay/ }).click();
    await admin.page.getByRole("button", { name: new RegExp(`claim by ${me.split("@")[0].split(".")[0]}`, "i") }).first().click();
    await admin.page.getByRole("dialog").getByRole("textbox", { name: /Payment reference/ }).fill("UTR42");
    await admin.page.getByRole("dialog").getByRole("button", { name: "Mark paid" }).click();
    await admin.close();

    await page.reload();
    await expect(mine).toContainText("Paid");
    await expect(mine).toContainText("Ref UTR42");
    await page.goto("/notifications");
    await expect(page.locator(".nt-row").filter({ hasText: /claim was paid/ })).toBeVisible();
  });

  test("checks amounts, dates, files and duplicates; admins never decide their own claim; CSV export", async ({ page, browser }) => {
    await signInEmployee(page, uniqueEmail("claimrules"), "/claims");
    const future = new Date(Date.now() + 5.5 * 3_600_000 + 86_400_000).toISOString().slice(0, 16);
    expect((await claim(page, { amount: "0" })).status()).toBe(400);
    expect((await claim(page, { amount: "12.345" })).status()).toBe(400);
    expect((await claim(page, { spentAt: future })).status()).toBe(400);
    expect((await claim(page, { bill: undefined })).status()).toBe(400);
    expect((await claim(page, { bill: { name: "x.gif", dataUrl: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" } })).status()).toBe(400);
    expect((await claim(page, { bill: { name: "fake.pdf", dataUrl: pngUrl.replace("image/png", "application/pdf") } })).status()).toBe(400);

    const same = { amount: "321.50", spentAt: nowIST(), purpose: "=HYPERLINK(\"x\")" };
    expect((await claim(page, same)).status()).toBe(201);
    const dup = await claim(page, same);
    expect(dup.status()).toBe(409);
    expect((await dup.json()).duplicate).toBe(true);
    expect((await claim(page, { ...same, confirmDuplicate: true })).status()).toBe(201);
    const mine = (await (await page.request.get("/api/claims")).json()).claims as { id: string }[];
    expect((await page.request.post("/api/admin/claims", { data: { action: "approve", id: mine[0].id } })).status()).toBe(401);

    const admin = await person(browser, ADMIN_EMAIL, "/admin/claims");
    expect((await admin.page.request.post("/api/admin/claims", { data: { action: "reject", id: mine[0].id } })).status()).toBe(400);
    expect((await admin.page.request.post("/api/admin/claims", { data: { action: "paid", id: mine[0].id } })).status()).toBe(409);
    expect((await admin.page.request.post("/api/admin/claims", { data: { action: "approve", id: mine[0].id } })).ok()).toBe(true);
    expect((await admin.page.request.post("/api/admin/claims", { data: { action: "approve", id: mine[0].id } })).status()).toBe(409);
    expect((await admin.page.request.post("/api/admin/claims", { data: { action: "reject", id: mine[1].id, reason: "Duplicate" } })).ok()).toBe(true);

    expect((await claim(admin.page, {})).status()).toBe(201);
    const adminsOwn = ((await (await admin.page.request.get("/api/claims")).json()).claims as { id: string }[])[0];
    expect((await admin.page.request.post("/api/admin/claims", { data: { action: "approve", id: adminsOwn.id } })).status()).toBe(403);

    const csv = await admin.page.request.get(`/api/admin/claims?format=csv&month=${nowIST().slice(0, 7)}`);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const text = await csv.text();
    expect(text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(text).toContain(`"321.50"`);
    await admin.close();
  });
});
