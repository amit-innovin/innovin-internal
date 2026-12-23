import type { Browser, Locator, Page } from "@playwright/test";
import { ADMIN_EMAIL, expect, test, uniqueEmail, uniqueText, signInEmployee } from "./fixtures";

// Devices (boards DevicesPhone/DevicesDesktop/AdminDevices): a shared company device with one
// accountable owner, 4 condition photos per hand-over (one per slot), a history with photos and a
// viewer, personal devices, and the admin pane (edit in place, owner, status, check-in, reminders).
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const SLOT_NAMES = ["Front", "Back", "Screen / sides", "Extra"];

async function person(browser: Browser, email: string, path = "/devices") {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInEmployee(page, email, path);
  return { page, close: () => context.close() };
}
const firstName = (email: string) => email.split("@")[0].split(".")[0].replace(/^./, (c) => c.toUpperCase());

// Fills the four slots one by one, as a person would (a slot opens the camera or file picker).
async function fourPhotos(page: Page, dialog: Locator, finish: string) {
  for (const [i, slot] of SLOT_NAMES.entries()) {
    await expect(dialog.getByRole("button", { name: `${4 - i} more photo${4 - i === 1 ? "" : "s"}` })).toBeDisabled();
    const chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: `${slot} photo`, exact: true }).click();
    await (await chooser).setFiles({ name: `${i}.png`, mimeType: "image/png", buffer: TINY_PNG });
    await expect(dialog.getByRole("button", { name: new RegExp(`^${slot.replace("/", "\\/")} photo, (tap|click) to replace$`) })).toBeVisible();
  }
  await expect(dialog.getByRole("button", { name: finish })).toBeVisible();
}

// The device's detail: the right pane on desktop, a sheet on a phone. Opening it is the same tap.
async function openDevice(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  const detail = page.getByRole("article", { name });
  await expect(detail).toBeVisible();
  return detail;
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
async function addDevice(admin: Page, data: Record<string, string>) {
  const res = await admin.request.post("/api/admin/devices", { data: { action: "add", ...data } });
  expect(res.status()).toBe(201);
  return ((await res.json()).devices as { id: string; name: string }[]).find((d) => d.name === data.name)!.id;
}

test.describe("Devices", () => {
  test("owner accepts with 4 slot photos; a teammate takes it, another takes it over, reports and returns it; the viewer shows each angle", async ({ page, browser }) => {
    const ownerEmail = uniqueEmail("devowner"), takerEmail = uniqueEmail("devtaker"), nextEmail = uniqueEmail("devnext");
    const owner = await person(browser, ownerEmail);
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const name = uniqueText("iPhone QA");
    const id = await addDevice(admin.page, { name, model: "iPhone 15", team: "QA", ownerEmail });

    // The owner is told in the bell, and accepts it with the four photos.
    await owner.page.goto("/notifications");
    await expect(owner.page.locator(".nt-row").filter({ hasText: `You're the owner of ${name}` })).toBeVisible();
    await owner.page.goto("/devices");
    await owner.page.getByRole("region", { name: `Accept ${name}` }).getByRole("button", { name: "Accept with photos" }).click();
    const accept = owner.page.getByRole("dialog", { name: `Accepting it · ${name}` });
    // No `capture`: a phone offers the camera or the gallery.
    await expect(accept.getByLabel("Photo of the device")).not.toHaveAttribute("capture");
    await fourPhotos(owner.page, accept, "Accept");
    await accept.getByRole("textbox", { name: "Condition note (optional)" }).fill("Box and cable intact");
    await accept.getByRole("button", { name: "Accept" }).click();
    await expect(owner.page.getByText("Accepted. You're its owner now.")).toBeVisible();
    await expect(owner.page.getByRole("region", { name: `Accept ${name}` })).toHaveCount(0);

    // A teammate takes it; the holding card says so.
    await signInEmployee(page, takerEmail, "/devices");
    let detail = await openDevice(page, name);
    await expect(detail).toContainText("On the shelf");
    await detail.getByRole("button", { name: "I'm taking it" }).click();
    const take = page.getByRole("dialog", { name: `Taking it · ${name}` });
    await fourPhotos(page, take, "I'm taking it");
    await take.getByRole("textbox", { name: "Condition note (optional)" }).fill("Battery at 92%");
    await take.getByRole("button", { name: "I'm taking it" }).click();
    await expect(page.getByRole("region", { name: "What you're holding" })).toContainText(`You're holding ${name}`);

    // Someone else takes it over; History shows the hand-over, worked out from the log.
    const next = await person(browser, nextEmail);
    detail = await openDevice(next.page, name);
    await expect(detail).toContainText(`With ${firstName(takerEmail)}`);
    await detail.getByRole("button", { name: "Take it over" }).click();
    const over = next.page.getByRole("dialog", { name: `Taking it · ${name}` });
    await fourPhotos(next.page, over, "I'm taking it");
    await over.getByRole("button", { name: "I'm taking it" }).click();
    await expect(next.page.getByText(`The handover from ${firstName(takerEmail)} is in History.`)).toBeVisible();

    // They report a problem: the note is required.
    detail = await openDevice(next.page, name);
    await expect(detail.getByRole("list", { name: "History" })).toContainText(`Taken by ${firstName(nextEmail)} · from ${firstName(takerEmail)}`);
    await detail.getByRole("button", { name: "Report a problem" }).click();
    const report = next.page.getByRole("dialog", { name: `Report a problem · ${name}` });
    await fourPhotos(next.page, report, "Send report");
    await expect(report.getByRole("button", { name: "Send report" })).toBeDisabled();
    await report.getByRole("textbox", { name: "What's wrong?" }).fill("Cracked corner");
    await report.getByRole("button", { name: "Send report" }).click();
    await expect(next.page.getByText("Reported to admins with the photos.")).toBeVisible();

    // The first taker can't return it any more; the holder returns it.
    expect((await postDeviceMultipart(page, { action: "return", id })).status).toBe(403);
    detail = await openDevice(next.page, name);
    await detail.getByRole("button", { name: "Return it" }).click();
    const ret = next.page.getByRole("dialog", { name: `Returning it · ${name}` });
    await fourPhotos(next.page, ret, "Return it");
    await ret.getByRole("button", { name: "Return it" }).click();
    await expect(next.page.getByText("Returned. Thanks!")).toBeVisible();

    // History and the viewer: one angle over time, arrow keys, Esc.
    detail = await openDevice(next.page, name);
    await expect(detail).toContainText("Damaged");
    const history = detail.getByRole("list", { name: "History" });
    await expect(history).toContainText("Cracked corner");
    await expect(history).toContainText("Battery at 92%");
    await detail.getByRole("button", { name: "Open Front full size" }).click();
    const viewer = next.page.getByRole("dialog", { name: "Condition photos" });
    await expect(viewer).toContainText("1 of 20");
    await viewer.getByRole("button", { name: "Front over time" }).click();
    await expect(viewer).toContainText("1 of 5");
    await next.page.keyboard.press("ArrowRight");
    await expect(viewer).toContainText("2 of 5");
    const src = await viewer.locator(".dv-viewer-photo img").getAttribute("src");
    expect(src).toMatch(/^\/api\/devices\/file\?id=/);
    expect((await next.page.request.get(src!)).status()).toBe(200);
    await next.page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);

    // Admins: Today lists it, and its history keeps every photo.
    await admin.page.goto("/admin");
    await expect(admin.page.getByRole("region", { name: "Needs you" })).toContainText(`${name} reported damaged`);
    await admin.page.goto(`/admin/devices?device=${id}`);
    const pane = admin.page.getByRole("complementary", { name });
    const adminHistory = pane.getByRole("list", { name: "History" });
    await expect(adminHistory.getByRole("listitem").filter({ hasText: "Reported a problem" })).toContainText("Cracked corner");
    await expect(adminHistory).toContainText("Owner accepted");
    await expect(adminHistory.locator("img")).toHaveCount(20);
    await owner.close(); await next.close(); await admin.close();
  });

  test("search, filters and a link to one device; a personal device needs the policy and asks twice before removing", async ({ page, browser }) => {
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const word = uniqueText("Zeta");
    const a = `${word} Pixel`, b = `${word} MacBook`;
    await addDevice(admin.page, { name: a, team: "QA" });
    const idB = await addDevice(admin.page, { name: b, team: "Design" });
    await signInEmployee(page, uniqueEmail("devsearch"), "/devices");
    await page.getByRole("textbox", { name: "Search devices or people" }).fill(word);
    const list = page.getByRole("list", { name: "Company devices" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await page.getByRole("textbox", { name: "Search devices or people" }).fill(`${word} Mac`);
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "With someone" }).click();
    await expect(page).toHaveURL(/show=out/);
    await expect(list).toContainText("No devices match.");

    // A link from the bell opens that device.
    await page.goto(`/devices?device=${idB}`);
    await expect(page.getByRole("article", { name: b })).toBeVisible();
    if (test.info().project.name === "mobile") await page.keyboard.press("Escape");

    // Personal device: the policy is required, and removing asks again.
    const mine = page.getByRole("region", { name: "Your personal devices" });
    const name = uniqueText("My Pixel");
    await mine.getByRole("button", { name: "+ Add a phone or laptop you use for work" }).click();
    const add = page.getByRole("dialog", { name: "Add a personal device" });
    await add.getByRole("textbox", { name: "Device" }).fill(name);
    await expect(add.getByRole("button", { name: "Add device" })).toBeDisabled();
    await add.getByRole("checkbox").check();
    await add.getByRole("button", { name: "Add device" }).click();
    await expect(mine).toContainText(name);
    await expect(mine).toContainText("policy accepted");
    expect((await page.request.post("/api/devices", { data: { action: "add-personal", name: "No policy" } })).status()).toBe(400);
    await mine.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(mine).toContainText(name);
    await mine.getByRole("button", { name: `Tap again to remove ${name}` }).click();
    await expect(page.getByText(`${name} removed. Remove company data and accounts from it too.`)).toBeVisible();
    await expect(mine).not.toContainText(name);
    await admin.close();
  });

  test("admin: add, edit in place, owner change with Undo, status and repair, check-in and a reminder in the holder's bell", async ({ page, browser }) => {
    test.setTimeout(90_000);
    await signInEmployee(page, ADMIN_EMAIL, "/admin/devices");
    const name = uniqueText("Spare router");
    await page.getByRole("button", { name: "+ Add device" }).click();
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await page.getByRole("button", { name: "Add device" }).click();
    const pane = page.getByRole("complementary", { name });
    await expect(pane).toBeVisible();
    await expect(page).toHaveURL(/device=/);
    const id = new URL(page.url()).searchParams.get("device")!;

    // Details save on their own.
    await pane.getByRole("textbox", { name: "Model" }).fill("JioFi JMR1040");
    await expect(pane.getByText("Saved ✓")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("complementary", { name }).getByRole("textbox", { name: "Model" })).toHaveValue("JioFi JMR1040");

    // Owner change, undone: nothing is sent.
    const who = uniqueEmail("devown");
    const member = await person(browser, who);
    await page.reload();
    const pane2 = page.getByRole("complementary", { name });
    await pane2.getByLabel("OWNER (ACCOUNTABLE)").selectOption(who.toLowerCase());
    await expect(page.getByText(/Owner set · asking/)).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(pane2).toContainText("No one is accountable yet");
    await page.waitForTimeout(5500);
    const after = await (await page.request.get("/api/admin/devices")).json();
    expect(after.devices.find((d: { id: string }) => d.id === id).owner).toBeNull();

    // Damaged, then repaired straight away, then the page is left at once: neither change is lost,
    // and both reach the history in order (held sends go out when the page is hidden).
    await pane2.getByRole("button", { name: "Damaged", exact: true }).click();
    await expect(pane2).toContainText("Damaged · still usable");
    await pane2.getByRole("button", { name: "Mark repaired" }).click();
    await expect(page.getByText(`${name} repaired · back to OK`)).toBeVisible();
    await page.reload();
    await expect.poll(async () => {
      const d = (await (await page.request.get("/api/admin/devices")).json()).devices.find((x: { id: string }) => x.id === id);
      return [d.status, d.log.filter((l: { action: string }) => l.action === "status").map((l: { note: string }) => l.note).reverse()];
    }, { timeout: 15_000 }).toEqual(["ok", ["damaged", "ok: repaired"]]);

    // A member takes it; the admin reminds them once, and their bell says so.
    expect((await postDeviceMultipart(member.page, { action: "take", id })).ok).toBe(true);
    await page.reload();
    const pane3 = page.getByRole("complementary", { name });
    await pane3.getByRole("button", { name: `Remind ${firstName(who)}` }).click();
    await expect(page.getByText(`Reminding ${firstName(who)} to return ${name}…`)).toBeVisible();
    await expect(pane3.getByRole("button", { name: "Reminded today" })).toBeDisabled();
    await expect(async () => {
      await member.page.goto("/notifications");
      await expect(member.page.locator(".nt-row").filter({ hasText: `Please return ${name}` })).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    expect((await page.request.post("/api/admin/devices", { data: { action: "remind", id, what: "return" } })).status()).toBe(409);

    // Check it in.
    await pane3.getByRole("button", { name: `Check it in (with ${firstName(who)})` }).click();
    await expect(page.getByText(`${name} checked in`)).toBeVisible();
    await expect(pane3).toContainText("On the shelf");
    await member.close();
  });

  test("api: exactly 4 photos, only the holder returns, members can't use the admin API, edit and remind limits", async ({ page, browser }) => {
    const admin = await person(browser, ADMIN_EMAIL, "/admin/devices");
    const ownerEmail = uniqueEmail("devapiowner");
    const owner = await person(browser, ownerEmail);
    const name = uniqueText("Test iPad");
    const id = await addDevice(admin.page, { name, ownerEmail });
    const holder = await person(browser, uniqueEmail("devholder"));
    expect((await postDeviceMultipart(holder.page, { action: "take", id }, 3)).status).toBe(400);
    expect((await postDeviceMultipart(holder.page, { action: "take", id }, 5)).status).toBe(400);
    expect((await postDeviceMultipart(holder.page, { action: "take", id }, 4)).ok).toBe(true);
    // Not the holder: not even the owner can return it now.
    expect((await postDeviceMultipart(owner.page, { action: "return", id }, 4)).status).toBe(403);
    await signInEmployee(page, uniqueEmail("devother"), "/devices");
    expect((await page.request.post("/api/admin/devices", { data: { action: "add", name: "Nope" } })).status()).toBe(401);
    expect((await page.request.post("/api/admin/devices", { data: { action: "remind", id, what: "return" } })).status()).toBe(401);
    expect((await postDeviceMultipart(page, { action: "return", id }, 4)).status).toBe(403);

    // Edits: 60 characters at most, a name can't be emptied; a personal device's details can be edited.
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "edit", id, model: "x".repeat(61) } })).status()).toBe(400);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "edit", id, name: "  " } })).status()).toBe(400);
    await page.request.post("/api/devices", { data: { action: "add-personal", name: "BYOD phone", agree: true } });
    const personal = (await (await admin.page.request.get("/api/admin/devices")).json()).devices.find((d: { kind: string; name: string }) => d.kind === "personal" && d.name === "BYOD phone");
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "edit", id: personal.id, model: "Pixel 8" } })).ok()).toBe(true);

    // Reminders: once a day, and only to someone who can act on it.
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "remind", id, what: "accept" } })).ok()).toBe(true);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "remind", id, what: "accept" } })).status()).toBe(409);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "remind", id: personal.id, what: "return" } })).status()).toBe(409);

    // Lost devices can't be taken; an admin can still check one in.
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "status", id, status: "lost" } })).ok()).toBe(true);
    expect((await postDeviceMultipart(page, { action: "take", id }, 4)).status).toBe(409);
    expect((await admin.page.request.post("/api/admin/devices", { data: { action: "return", id } })).ok()).toBe(true);
    await holder.close(); await owner.close(); await admin.close();
  });
});
