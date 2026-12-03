// Zero-storage dynamic snack image lookup and proxying. Queries free public food/media
// endpoints on the fly, verifies allowlisted HTTPS hosts, and caches briefly in memory.

export type SnackImageSource = "Wikipedia" | "Wikimedia" | "Open Food Facts";
export type SnackImageCandidate = {
  title: string;
  source: SnackImageSource;
  url: string;
};

export const MAX_CANDIDATES = 6;
export const MAX_IMAGE_BYTES = 500_000;
const UPSTREAM_TIMEOUT_MS = 3500;
const SEARCH_CACHE_TTL_MS = 30 * 60_000;
const EMPTY_CACHE_TTL_MS = 2 * 60_000;
const IMAGE_CACHE_TTL_MS = 30 * 60_000;
const MAX_SEARCH_CACHE = 200;
const MAX_IMAGE_CACHE = 80;
const USER_AGENT = "InhouseInternal/1.0 (+https://innovinlabs.com)";

export const ALLOWED_IMAGE_HOSTS = new Set([
  "upload.wikimedia.org",
  "images.openfoodfacts.org",
]);

export const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

type CachedSearch = { candidates: SnackImageCandidate[]; expiresAt: number };
type CachedImage = { contentType: string; bytes: Uint8Array; expiresAt: number };

const searchCache = new Map<string, CachedSearch>();
const imageCache = new Map<string, CachedImage>();

export function clearSnackImageCache() {
  searchCache.clear();
  imageCache.clear();
}

export function normalizeSnackQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, 60);
}

export function fallbackSnackQuery(query: string): string | null {
  const simplified = query
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+-\s+.*/, "")
    .trim()
    .replace(/\s+/g, " ");
  return simplified && simplified.toLowerCase() !== query.toLowerCase() ? simplified : null;
}

export function isAllowedSnackImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function setBounded<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  if (cache.has(key)) cache.delete(key);
  else if (cache.size >= limit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

async function fetchJson(url: string, fetchImpl: typeof fetch): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function searchWikipedia(query: string, fetchImpl: typeof fetch): Promise<SnackImageCandidate[]> {
  const url =
    `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}` +
    `&gsrlimit=4&prop=pageimages&piprop=thumbnail&pithumbsize=240&format=json&origin=*`;
  const data = await fetchJson(url, fetchImpl);
  const pages = (data?.query as { pages?: Record<string, Record<string, unknown>> } | undefined)?.pages;
  if (!pages) return [];
  return Object.values(pages)
    .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
    .flatMap((page): SnackImageCandidate[] => {
      const thumb = (page.thumbnail as { source?: unknown } | undefined)?.source;
      const title = typeof page.title === "string" ? page.title.trim() : query;
      if (typeof thumb !== "string" || !isAllowedSnackImageUrl(thumb)) return [];
      return [{ title: title || query, source: "Wikipedia", url: thumb }];
    });
}

async function searchWikimedia(query: string, fetchImpl: typeof fetch): Promise<SnackImageCandidate[]> {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}` +
    `&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=240&format=json&origin=*`;
  const data = await fetchJson(url, fetchImpl);
  const pages = (data?.query as { pages?: Record<string, Record<string, unknown>> } | undefined)?.pages;
  if (!pages) return [];
  return Object.values(pages)
    .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
    .flatMap((page): SnackImageCandidate[] => {
      const info = Array.isArray(page.imageinfo) ? (page.imageinfo[0] as Record<string, unknown> | undefined) : undefined;
      const mime = typeof info?.mime === "string" ? info.mime.split(";")[0].trim().toLowerCase() : "";
      const thumb = typeof info?.thumburl === "string" ? info.thumburl : typeof info?.url === "string" ? info.url : "";
      if (!ALLOWED_IMAGE_MIMES.has(mime) || !isAllowedSnackImageUrl(thumb)) return [];
      const rawTitle = typeof page.title === "string" ? page.title.replace(/^File:/i, "").replace(/\.[^.]+$/, "") : query;
      return [{ title: rawTitle.trim() || query, source: "Wikimedia", url: thumb }];
    });
}

async function searchOpenFoodFacts(query: string, fetchImpl: typeof fetch): Promise<SnackImageCandidate[]> {
  const url =
    `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}` +
    `&search_simple=1&action=process&json=1&page_size=6`;
  const data = await fetchJson(url, fetchImpl);
  const products = Array.isArray(data?.products) ? (data.products as Record<string, unknown>[]) : [];
  return products.flatMap((p): SnackImageCandidate[] => {
    const thumb = typeof p.image_front_small_url === "string"
      ? p.image_front_small_url
      : typeof p.image_small_url === "string"
        ? p.image_small_url
        : "";
    if (!isAllowedSnackImageUrl(thumb)) return [];
    const title = typeof p.product_name === "string" && p.product_name.trim() ? p.product_name.trim() : query;
    return [{ title, source: "Open Food Facts", url: thumb }];
  });
}

async function querySources(query: string, fetchImpl: typeof fetch): Promise<SnackImageCandidate[]> {
  const [wiki, off, commons] = await Promise.all([
    searchWikipedia(query, fetchImpl),
    searchOpenFoodFacts(query, fetchImpl),
    searchWikimedia(query, fetchImpl),
  ]);
  const merged: SnackImageCandidate[] = [];
  const seenUrls = new Set<string>();
  const ordered = [...wiki.slice(0, 2), ...off.slice(0, 2), ...commons, ...wiki.slice(2), ...off.slice(2)];
  for (const item of ordered) {
    if (seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    merged.push(item);
    if (merged.length >= MAX_CANDIDATES) break;
  }
  return merged;
}

/** Searches public food and media catalogs for candidate snack images, cached in memory only. */
export async function searchSnackImages(
  rawQuery: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SnackImageCandidate[]> {
  if (process.env.SNACK_IMAGE_PROVIDER === "off") return [];
  const query = normalizeSnackQuery(rawQuery);
  if (!query) return [];

  const cacheKey = query.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.candidates;

  let candidates = await querySources(query, fetchImpl);
  if (candidates.length === 0) {
    const simplified = fallbackSnackQuery(query);
    if (simplified) candidates = await querySources(simplified, fetchImpl);
  }

  const ttl = candidates.length > 0 ? SEARCH_CACHE_TTL_MS : EMPTY_CACHE_TTL_MS;
  setBounded(searchCache, cacheKey, { candidates, expiresAt: Date.now() + ttl }, MAX_SEARCH_CACHE);
  return candidates;
}

/** Downloads an allowlisted image thumbnail, validating redirects, MIME type, and byte limit. */
export async function fetchSnackImageBytes(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ contentType: string; bytes: Uint8Array } | null> {
  if (!isAllowedSnackImageUrl(rawUrl)) return null;

  const cached = imageCache.get(rawUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return { contentType: cached.contentType, bytes: cached.bytes };
  }

  let currentUrl = rawUrl;
  let res: Response | null = null;
  for (let hop = 0; hop < 3; hop += 1) {
    try {
      const attempt = await fetchImpl(currentUrl, {
        headers: { "User-Agent": USER_AGENT },
        redirect: "manual",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (attempt.status >= 300 && attempt.status < 400) {
        const location = attempt.headers.get("location");
        if (!location) return null;
        const resolved = new URL(location, currentUrl).toString();
        if (!isAllowedSnackImageUrl(resolved)) return null;
        currentUrl = resolved;
        continue;
      }
      res = attempt;
      break;
    } catch {
      return null;
    }
  }
  if (!res || !res.ok) return null;

  const contentType = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(contentType)) return null;

  const declaredLen = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLen) && declaredLen > MAX_IMAGE_BYTES) return null;

  try {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) return null;
    setBounded(imageCache, rawUrl, { contentType, bytes: buf, expiresAt: Date.now() + IMAGE_CACHE_TTL_MS }, MAX_IMAGE_CACHE);
    return { contentType, bytes: buf };
  } catch {
    return null;
  }
}
