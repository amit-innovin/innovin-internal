import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInCard } from "@/components/auth/sign-in-card";
import { currentActor } from "@/lib/admin";
import { sanitizeNext } from "@/lib/auth";
import { greeting } from "@/lib/format";
import { googleConfigured } from "@/lib/google";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in · Inhouse" };

const AUTH_ERRORS: Record<string, string> = {
  failed: "That didn’t work. Use your @innovinlabs.com Google account.",
  busy: "Too many tries. Wait a few minutes and try again.",
  left: "This account no longer has access.",
  unavailable: "Sign-in isn’t working right now. Try again in a minute.",
};

// The one page a signed-out visitor sees (besides anonymous Speak Up). The proxy sends every
// other page here with ?next=, and Google sign-in failures land here with ?auth=.
export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string; auth?: string }> }) {
  const params = await searchParams;
  const requested = sanitizeNext(params.next ?? "/");
  const next = requested.startsWith("/sign-in") ? "/" : requested;
  if (await currentActor()) redirect(next);
  // Only known codes show an error (Object.hasOwn: "?auth=toString" must not reach the prototype).
  const code = params.auth && Object.hasOwn(AUTH_ERRORS, params.auth) ? params.auth : undefined;
  const error = code ? AUTH_ERRORS[code] : undefined;
  // Greeting in IST on the server, so server and client render the same text.
  return <SignInCard googleEnabled={googleConfigured()} next={next} greeting={error ? "Let’s try that again" : greeting()} error={error} errorCode={code} />;
}
