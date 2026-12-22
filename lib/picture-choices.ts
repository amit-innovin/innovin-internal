// "Your picture" (board: AccountDesktop/AccountPhone). Safe for the browser and the server.
// A missing picture (null) is drawn as initials in the app's default colours.

export const AVATARS = [
  { emoji: "🦊", bg: "#FFE0CC" }, { emoji: "🐼", bg: "#E3E7EE" }, { emoji: "🦉", bg: "#EBDCFF" }, { emoji: "🐢", bg: "#CDEBD6" },
  { emoji: "🐙", bg: "#FFD9E2" }, { emoji: "🦁", bg: "#FFE8A3" }, { emoji: "🐳", bg: "#CAE6FF" }, { emoji: "🌻", bg: "#FFF1C2" },
  { emoji: "🚀", bg: "#D3E5F5" }, { emoji: "🎧", bg: "#E6DDF5" }, { emoji: "☕", bg: "#EAD7C3" }, { emoji: "🌿", bg: "#D6EBC6" },
] as const;

export const TONES = [
  { bg: "#CAE6FF", fg: "#001E30" }, { bg: "#EBDCFF", fg: "#20142F" }, { bg: "#CDEBD6", fg: "#0B3D1F" },
  { bg: "#FFDDB0", fg: "#4A2800" }, { bg: "#FFD9E2", fg: "#5C1130" }, { bg: "#24222F", fg: "#FFFFFF" },
] as const;

export type Pic = { kind: "initials"; tone: number } | { kind: "avatar"; emoji: string } | { kind: "photo"; url: string };

export const avatarOf = (emoji: string) => AVATARS.find((a) => a.emoji === emoji) ?? null;
export const isTone = (tone: unknown): tone is number => Number.isInteger(tone) && (tone as number) >= 0 && (tone as number) < TONES.length;
export const photoUrl = (id: string) => `/api/photo?id=${encodeURIComponent(id)}`;

// The stored value ("i:<tone>", "a:<emoji>" or "p:<photo id>") as a Pic. Anything unknown is null.
export function parsePic(v: string | null | undefined): Pic | null {
  if (!v || v.length < 3 || v[1] !== ":") return null;
  const rest = v.slice(2);
  if (v[0] === "i" && /^\d$/.test(rest) && isTone(Number(rest))) return { kind: "initials", tone: Number(rest) };
  if (v[0] === "a" && avatarOf(rest)) return { kind: "avatar", emoji: rest };
  if (v[0] === "p" && /^[0-9a-f-]{36}$/.test(rest)) return { kind: "photo", url: photoUrl(rest) };
  return null;
}
