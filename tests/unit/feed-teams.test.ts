import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Feed teams and birthdays from Zoho People, against an isolated JSON store file.
const dir = mkdtempSync(path.join(tmpdir(), "feed-teams-"));
vi.stubEnv("DATA_FILE", path.join(dir, "store.json"));
vi.stubEnv("DATABASE_URL", "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let zoho = new Map<string, { team: string | null; birthday: string | null }>();
vi.mock("@/lib/zoho-people", async (importOriginal) => ({ ...(await importOriginal<object>()), zohoPeople: async () => zoho }));

const A = "a@innovinlabs.com", B = "b@innovinlabs.com", V = "v@innovinlabs.com";
const now = () => new Date().toISOString();
const person = (email: string, name: string) => ({ email, name, picture: "", role: "member" as const, joinedOn: null, stepsOffset: 0, createdAt: now(), lastSeenAt: now() });
const note = (over: object) => ({ id: Math.random().toString(36).slice(2), kind: "quote" as const, title: "", body: "x", attribution: "", color: "purple" as const, anonymous: false, authorEmail: A, authorName: "Asha", createdAt: now(), ...over });

describe("feed teams and birthdays", () => {
  beforeEach(async () => {
    const { store } = await import("@/lib/store");
    for (const [e, n] of [[A, "Asha K"], [B, "Bala"], [V, "Vik"]]) await store.upsertEmployee(person(e, n));
  });

  it("gives each post its author's Zoho team, never an anonymous one, and lists teams with posts", async () => {
    const { store } = await import("@/lib/store");
    const { feedFor } = await import("@/lib/feed");
    zoho = new Map([[A, { team: "Engineering", birthday: null }], [B, { team: "Design", birthday: null }]]);
    await store.addNotice(note({ body: "named" }));
    await store.addNotice(note({ body: "secret", anonymous: true, authorEmail: null, authorName: null }));
    const feed = await feedFor(V);
    const byBody = (b: string) => feed.posts.find((p) => "body" in p && p.body === b) as { team: string | null };
    expect(byBody("named").team).toBe("Engineering");
    expect(byBody("secret").team).toBeNull();
    expect(feed.teams).toEqual(["Engineering"]);
  });

  it("works without Zoho: no teams, and an admin-entered birthday still shows", async () => {
    const { store } = await import("@/lib/store");
    const { feedFor } = await import("@/lib/feed");
    const { todayIST } = await import("@/lib/time");
    zoho = new Map();
    await store.setBirthday(B, todayIST().slice(5));
    const feed = await feedFor(V);
    expect(feed.teams).toEqual([]);
    expect(feed.celebrations.filter((c) => c.type === "birthday" && c.today).map((c) => c.email)).toEqual([B]);
  });

  it("uses Zoho birthdays without the year, and marks a wish you sent today", async () => {
    const { store } = await import("@/lib/store");
    const { feedFor } = await import("@/lib/feed");
    const { todayIST } = await import("@/lib/time");
    await store.setBirthday(B, null);
    zoho = new Map([[B, { team: "Design", birthday: todayIST().slice(5) }]]);
    let feed = await feedFor(V);
    const card = feed.celebrations.find((c) => c.email === B)!;
    expect(card).toMatchObject({ today: true, team: "Design", wished: false });
    for (const k of Object.keys(card)) expect(["id", "type", "email", "name", "date", "today", "team", "wished", "years"]).toContain(k);

    await store.addNotice(note({ kind: "kudos", body: "old wish", authorEmail: V, toEmail: B, toName: "Bala", createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString() }));
    expect((await feedFor(V)).celebrations.find((c) => c.email === B)!.wished).toBe(false);
    await store.addNotice(note({ kind: "kudos", body: "happy birthday", authorEmail: V, toEmail: B, toName: "Bala" }));
    feed = await feedFor(V);
    expect(feed.celebrations.find((c) => c.email === B)!.wished).toBe(true);
    // Nobody sees their own birthday card.
    expect((await feedFor(B)).celebrations.some((c) => c.email === B)).toBe(false);
  });
});
