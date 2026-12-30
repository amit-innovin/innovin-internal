// Runtime configuration read from environment variables (server-side only).

// Bootstrap admins. These emails are made admin on every sign-in and can't be demoted in-app,
// so the first admin exists (and a lost admin can be restored) without any shared secret.
// OWNER_EMAILS is the pre-two-role name, still read until deployments rename it.
export function adminEmails() {
  return (process.env.ADMIN_EMAILS || process.env.OWNER_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function allowedEmailDomains() {
  return (process.env.ALLOWED_EMAIL_DOMAINS || "innovinlabs.com")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
}

// Individual addresses outside the allowed domains that may still sign in (a contractor or
// partner on a personal account). ALLOWED_EMAILS is a comma list; it never grants admin.
export function allowedEmails() {
  return (process.env.ALLOWED_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedEmail(email: string) {
  const address = email.trim().toLowerCase();
  const domain = address.split("@")[1] ?? "";
  return !!address && (allowedEmailDomains().includes(domain) || allowedEmails().includes(address));
}

// Rate limits (requests per window). The office shares one public IP, so abuse limits are
// keyed per device (cookie) with a looser per-IP ceiling on top.
const MIN = 60_000;
export const LIMITS = {
  grievanceDevice: { max: 10, windowMs: 60 * MIN },
  grievanceIp: { max: 200, windowMs: 60 * MIN },
  usageUser: { max: 30, windowMs: MIN },
  wifiDevice: { max: 20, windowMs: 60 * MIN },
  wifiIp: { max: 300, windowMs: 60 * MIN },
  speedtestDevice: { max: 10, windowMs: 10 * MIN },
  speedtestIp: { max: 150, windowMs: 10 * MIN },
  // AUTH_IP_LIMIT overrides the sign-in ceiling — a whole office shares one public IP, so
  // onboarding days (and e2e, which signs in dozens of times from one address) need headroom.
  authIp: { max: Number(process.env.AUTH_IP_LIMIT ?? 300) || 300, windowMs: 15 * MIN },
  noticeSender: { max: 20, windowMs: 60 * MIN },
  awayDevice: { max: 15, windowMs: 60 * MIN },
  rsvpDevice: { max: 60, windowMs: 60 * MIN },
  writeIp: { max: 120, windowMs: MIN },
  // Reading the Feed sends one write per card; keyed per person so a busy office morning behind
  // one shared IP doesn't use up everyone's write allowance.
  feedSeenUser: { max: 240, windowMs: MIN },
  // The Wi-Fi check's upload probe, per person: on a bad morning half the office runs it at once.
  wifiProbeUser: { max: 30, windowMs: 10 * MIN },
  // Saved Wi-Fi checks and their area, per person.
  wifiCheckUser: { max: 30, windowMs: 60 * MIN },
  // Changing your picture, per person: each photo upload is up to 300 KB.
  pictureUser: { max: 30, windowMs: 60 * MIN },
  snackImageSearch: { max: 60, windowMs: MIN },
} as const;

