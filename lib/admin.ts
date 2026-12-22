import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { cache } from "react";
import { currentUser, USER_COOKIE, verifyUserSession, sanitizeNext } from "./auth";
import { store } from "./store";
import type { Role } from "./types";

// Two roles: admin and member. Admin powers come only from a verified Google identity whose
// directory role is admin — every admin action is attributable and individually revocable.
// pic is the stored picture value, read with the role so the shell needs no second lookup.
export type Actor = { email: string; name: string; role: Role; pic?: string | null };

async function actorFromSession(user: { email: string; name: string } | null): Promise<Actor | null> {
  if (!user) return null;
  const row = await store.getEmployee(user.email);
  // Employees marked as left lose access immediately, even while their session cookie is valid.
  if (row?.leftOn) return null;
  return { email: user.email, name: user.name, role: row?.role ?? "member", pic: row?.pic ?? null };
}

// The role is read from the directory on every request (never from the cookie), so a
// demotion or offboarding takes effect on the next request. cache() shares the lookup within one request.
export const currentActor = cache(async (): Promise<Actor | null> => actorFromSession(await currentUser()));

// Request-scoped actor lookup safe for Route Handlers invoked directly in unit tests without `next/headers`.
export async function requestActor(req: NextRequest): Promise<Actor | null> {
  return actorFromSession(verifyUserSession(req.cookies.get(USER_COOKIE)?.value));
}

export async function isAdmin() {
  return (await currentActor())?.role === "admin";
}

// Page guards. The proxy already sends cookie-less visitors to sign-in; these also catch
// expired or forged cookies, and keep members off admin pages without showing them anything.
export async function requireUser(): Promise<Actor> {
  const actor = await currentActor();
  if (!actor) {
    const here = sanitizeNext((await headers()).get("x-pathname"));
    redirect(`/sign-in?next=${encodeURIComponent(here)}`);
  }
  return actor;
}

export async function requireAdmin(): Promise<Actor> {
  const actor = await requireUser();
  if (actor.role !== "admin") redirect("/");
  return actor;
}
