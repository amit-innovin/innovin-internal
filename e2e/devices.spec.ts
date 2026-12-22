import type { Browser, Locator, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Devices: a shared company device with one accountable owner, 4 mandatory condition photos
// per custody/report event, inline problem/note reporting, and per-event history with time logs.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const FOUR_FILES = [1, 2, 3, 4].map((n) => ({ name: `photo-${n}.png`, mimeType: "image/png", buffer: TINY_PNG }));

async function person(browser: Browser, email: string, path = "/devices") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, path);
  return { page, close: () => context.close() };
}
const firstName = (email: string) => email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());

async function attachFourPhotos(dialog: Locator) {
  await dialog.getByLabel("Upload device photos").setInputFiles(FOUR_FILES);
  await expect(dialog).toContainText("4 / 4 required");
}

function multipartWithPhotos(fields: Record<string, string>) {
  const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = { ...fields };
  // Playwright's multipart helper takes a single key per entry; append via form fields + repeated keys isn't
  // supported on plain objects, so use a helper in page.evaluate or fetch when testing >1 file via API.
  return multipart;
}

async function postDeviceMultipart(page: Page, fields: Record<string, string>, count = 4) {
  return page.evaluate(
    async ({ fields, count }) => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="), (c) => c.charCodeAt(0));
      for (let i = 1; i <= count; i++) form.append("photos", new File([bytes], `p-${i}.png`, { type: "image/png" }));
      const res = await fetch("/api/devices", { method: "POST", body: form });
      return { status: res.status, ok: res.ok, body: await res.json() };
    },
    { fields, count },
  );
}

test.describe("Devices", () => {
  test("owner accepts with 4 photos, teammate takes with inline note/problem & returns, and history stores all photos", async ({ page, browser }) => {
    const ownerEmail = uniqueEmail("devowner"), takerEmail = uniqueEmail("devtaker");
    const owner = await person(browser, ownerEmail);
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const name = uniqueText("iPhone QA");
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "add", name, model: "iPhone 15", team: "QA", ownerEmail } })).status()).toBe(201);

    // The owner is told, opens Accept sheet, uploads 4 photos, and accepts.
    await owner.page.goto("/notifications");
    await expect(owner.page.locator(".nt-row").filter({ hasText: `You're the owner of ${name}` })).toBeVisible();
    await owner.page.goto("/devices");
    await owner.page.getByRole("region", { name: `Accept ${name}` }).getByRole("button", { name: "Accept" }).click();
    const acceptDialog = owner.page.getByRole("dialog", { name: `Accept ${name}` });
    await expect(acceptDialog.getByRole("button", { name: "Accept & save" })).toBeDisabled();
    await attachFourPhotos(acceptDialog);
    await acceptDialog.getByRole("textbox", { name: "Condition note (optional)" }).fill("Box and cable intact");
    await acceptDialog.getByRole("button", { name: "Accept & save" }).click();
    await expect(owner.page.getByRole("region", { name: `Accept ${name}` })).toHaveCount(0);

    // A teammate signs it out with 4 photos and a note; owner sees who has it.
    await signInEmployee(page, takerEmail, "/devices");
    const card = page.getByRole("listitem", { name });
    await expect(card).toContainText("Available");
    await card.getByRole("button", { name: "I'm taking it" }).click();
    const takeDialog = page.getByRole("dialog", { name: `Take ${name}` });
    await attachFourPhotos(takeDialog);
    await takeDialog.getByRole("textbox", { name: "Condition note (optional)" }).fill("Battery at 92%");
    await takeDialog.getByRole("button", { name: "Confirm take" }).click();
    await expect(card).toContainText(/With you since/);
    await owner.page.reload();
    await expect(owner.page.getByRole("listitem", { name })).toContainText(`With ${firstName(takerEmail)} since`);

    // Teammate returns it with 4 photos and reports a problem inline.
    await card.getByRole("button", { name: "Return it" }).click();
    const returnDialog = page.getByRole("dialog", { name: `Return ${name}` });
    await attachFourPhotos(returnDialog);
    await returnDialog.getByRole("checkbox").check();
    await returnDialog.getByRole("textbox", { name: "What's wrong?" }).fill("Cracked corner");
    await returnDialog.getByRole("button", { name: "Confirm return" }).click();
    await expect(card).toContainText("Available");
    await expect(card).toContainText("Damaged");

    // Member history sheet shows time logs, notes, and 4 stored photos per event.
    await card.getByRole("button", { name: `History for ${name}` }).click();
    const memberHistory = page.getByRole("dialog", { name: `${name} history` }).getByRole("list", { name: "History" });
    await expect(memberHistory).toContainText("Cracked corner");
    await expect(memberHistory).toContainText("Battery at 92%");
    await expect(memberHistory).toContainText("Box and cable intact");
    await expect(memberHistory.locator("img")).toHaveCount(12);
    const firstImgSrc = await memberHistory.locator("img").first().getAttribute("src");
    expect(firstImgSrc).toMatch(/^\/api\/devices\/file\?id=/);
    expect((await page.request.get(firstImgSrc!)).status()).toBe(200);
    await page.keyboard.press("Escape");

    // Admins see it in Needs you and in the admin history with stored photos.
    await admin.page.goto("/admin");
    await expect(admin.page.getByRole("region", { name: "Needs you" })).toContainText(`${name} reported damaged`);
    await admin.page.goto("/admin/devices");
    await admin.page.getByRole("button", { name: `Manage ${name}` }).click();
    const history = admin.page.getByRole("list", { name: "History" });
    // Each entry reads "when · who", then what happened and its note.
    const problem = history.getByRole("listitem").filter({ hasText: "Reported a problem" });
    await expect(problem).toContainText("· Devtaker");
    await expect(problem).toContainText("Cracked corner");
    await expect(history).toContainText("Took it");
    await expect(history).toContainText("Owner accepted");
    await expect(history.locator("img")).toHaveCount(12);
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

  test("members need 4 photos, can't use the admin API, and only the holder or owner returns a device", async ({ page, browser }) => {
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const name = uniqueText("Test iPad");
    const added = await (await admin.page.request.post("/api/admin/devices", { data: { action: "add", name } })).json();
    const id = added.devices.find((d: { name: string }) => d.name === name).id;
    const holder = await person(browser, uniqueEmail("devholder"));
    expect((await postDeviceMultipart(holder.page, { action: "take", id }, 3)).status).toBe(400);
    expect((await postDeviceMultipart(holder.page, { action: "take", id }, 4)).ok).toBe(true);
    await signInEmployee(page, uniqueEmail("devother"), "/devices");
    expect((await page.request.post("/api/admin/devices", { data: { action: "add", name: "Nope" } })).status()).toBe(401);
    expect((await postDeviceMultipart(page, { action: "return", id }, 4)).status).toBe(403);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "status", id, status: "lost" } })).ok()).toBe(true);
    expect((await postDeviceMultipart(page, { action: "take", id }, 4)).status).toBe(409);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "return", id } })).ok()).toBe(true);
    await holder.close();
    await admin.close();
  });
});
