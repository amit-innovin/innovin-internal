import type { Browser } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Devices: a shared company device with one accountable owner and a sign-out log; personal
// devices registered by their owner (BYOD).
async function person(browser: Browser, email: string, path = "/devices") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, path);
  return { page, close: () => context.close() };
}
const firstName = (email: string) => email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());

test.describe("Devices", () => {
  test("an owner accepts a shared device, a teammate signs it out and returns it, and a problem reaches admins", async ({ page, browser }) => {
    const ownerEmail = uniqueEmail("devowner"), takerEmail = uniqueEmail("devtaker");
    const owner = await person(browser, ownerEmail);
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const name = uniqueText("iPhone QA");
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "add", name, model: "iPhone 15", team: "QA", ownerEmail } })).status()).toBe(201);

    // The owner is told, and accepts.
    await owner.page.goto("/notifications");
    await expect(owner.page.getByRole("link").filter({ hasText: `You're the owner of ${name}` })).toBeVisible();
    await owner.page.goto("/devices");
    await owner.page.getByRole("region", { name: `Accept ${name}` }).getByRole("button", { name: "Accept" }).click();
    await expect(owner.page.getByRole("region", { name: `Accept ${name}` })).toHaveCount(0);

    // A teammate signs it out; the owner sees who has it.
    await signInEmployee(page, takerEmail, "/devices");
    const card = page.getByRole("listitem", { name });
    await expect(card).toContainText("Available");
    await card.getByRole("button", { name: "I'm taking it" }).click();
    await expect(card).toContainText(/With you since/);
    await owner.page.reload();
    await expect(owner.page.getByRole("listitem", { name })).toContainText(`With ${firstName(takerEmail)} since`);

    // Returned, then a problem reported: admins see it in Needs you and in the history.
    await card.getByRole("button", { name: "Return it" }).click();
    await expect(card).toContainText("Available");
    await card.getByRole("button", { name: "Report a problem" }).click();
    await card.getByRole("textbox", { name: "What's wrong?" }).fill("Cracked corner");
    await card.getByRole("button", { name: "Report", exact: true }).click();
    await expect(card).toContainText("Damaged");
    await admin.page.goto("/admin");
    await expect(admin.page.getByRole("region", { name: "Needs you" })).toContainText(`${name} reported damaged`);
    await admin.page.goto("/admin/devices");
    await admin.page.getByRole("button", { name: `Manage ${name}` }).click();
    const history = admin.page.getByRole("list", { name: "History" });
    await expect(history).toContainText("Reported a problem · Cracked corner");
    await expect(history).toContainText("Took it");
    await expect(history).toContainText("Owner accepted");
    await owner.close();
    await admin.close();
  });

  test("a personal device needs the policy accepted, and only its owner can remove it", async ({ page }) => {
    await signInEmployee(page, uniqueEmail("devbyod"), "/devices");
    const mine = page.getByRole("region", { name: "Your personal devices" });
    const name = uniqueText("My Pixel");
    await mine.getByRole("textbox", { name: "Device" }).fill(name);
    await expect(mine.getByRole("button", { name: "Add device" })).toBeDisabled();
    await mine.getByRole("checkbox").check();
    await mine.getByRole("button", { name: "Add device" }).click();
    await expect(mine).toContainText(name);
    expect((await page.request.post("/api/devices", { data: { action: "add-personal", name: "No policy" } })).status()).toBe(400);
    await mine.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(mine).not.toContainText(name);
  });

  test("members can't use the admin API, and only the holder or owner returns a device", async ({ page, browser }) => {
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const name = uniqueText("Test iPad");
    const added = await (await admin.page.request.post("/api/admin/devices", { data: { action: "add", name } })).json();
    const id = added.devices.find((d: { name: string }) => d.name === name).id;
    const holder = await person(browser, uniqueEmail("devholder"));
    expect((await holder.page.request.post("/api/devices", { data: { action: "take", id } })).ok()).toBe(true);
    await signInEmployee(page, uniqueEmail("devother"), "/devices");
    expect((await page.request.post("/api/admin/devices", { data: { action: "add", name: "Nope" } })).status()).toBe(401);
    expect((await page.request.post("/api/devices", { data: { action: "return", id } })).status()).toBe(403);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "status", id, status: "lost" } })).ok()).toBe(true);
    expect((await page.request.post("/api/devices", { data: { action: "take", id } })).status()).toBe(409);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "return", id } })).ok()).toBe(true);
    await holder.close();
    await admin.close();
  });
});
