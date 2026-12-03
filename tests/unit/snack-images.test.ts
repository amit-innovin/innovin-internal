import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  clearSnackImageCache,
  fallbackSnackQuery,
  fetchSnackImageBytes,
  isAllowedSnackImageUrl,
  MAX_CANDIDATES,
  searchSnackImages,
} from "@/lib/snack-images";

afterEach(() => {
  clearSnackImageCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("snack image URL and query validation", () => {
  it("allows only HTTPS URLs from Wikimedia Commons and Open Food Facts", () => {
    expect(isAllowedSnackImageUrl("https://upload.wikimedia.org/wikipedia/commons/a/a1/Samosa.jpg")).toBe(true);
    expect(isAllowedSnackImageUrl("https://images.openfoodfacts.org/images/products/123/front.jpg")).toBe(true);
    expect(isAllowedSnackImageUrl("http://upload.wikimedia.org/a.jpg")).toBe(false);
    expect(isAllowedSnackImageUrl("https://evil.example/samosa.jpg")).toBe(false);
    expect(isAllowedSnackImageUrl("https://user:pass@upload.wikimedia.org/a.jpg")).toBe(false);
    expect(isAllowedSnackImageUrl("not-a-url")).toBe(false);
  });

  it("extracts simplified fallback queries when descriptors exist", () => {
    expect(fallbackSnackQuery("Samosa (2 pcs)")).toBe("Samosa");
    expect(fallbackSnackQuery("Banana chips - Salted")).toBe("Banana chips");
    expect(fallbackSnackQuery("Samosa")).toBeNull();
  });
});

describe("searchSnackImages and fetchSnackImageBytes", () => {
  it("merges candidates across sources, filters unsafe URLs/SVGs, and caches hits", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("https://en.wikipedia.org/")) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                "1": { index: 0, title: "Samosa", thumbnail: { source: "https://upload.wikimedia.org/samosa-wiki.jpg" } },
                "2": { index: 1, title: "Blocked", thumbnail: { source: "https://untrusted.example/x.jpg" } },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.startsWith("https://world.openfoodfacts.org/")) {
        return new Response(
          JSON.stringify({
            products: [
              { product_name: "Punjabi Samosa", image_front_small_url: "https://images.openfoodfacts.org/punjabi-samosa.jpg" },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          query: {
            pages: {
              "10": {
                index: 0,
                title: "File:Bad.svg",
                imageinfo: [{ mime: "image/svg+xml", thumburl: "https://upload.wikimedia.org/bad.svg" }],
              },
              "11": {
                index: 1,
                title: "File:Crispy samosa.jpg",
                imageinfo: [{ mime: "image/jpeg", thumburl: "https://upload.wikimedia.org/crispy.jpg" }],
              },
              "12": {
                index: 2,
                title: "File:Duplicate.jpg",
                imageinfo: [{ mime: "image/jpeg", thumburl: "https://upload.wikimedia.org/samosa-wiki.jpg" }],
              },
            },
          },
        }),
        { status: 200 },
      );
    });

    const first = await searchSnackImages("Samosa", fetchMock as typeof fetch);
    expect(first).toEqual([
      { title: "Samosa", source: "Wikipedia", url: "https://upload.wikimedia.org/samosa-wiki.jpg" },
      { title: "Punjabi Samosa", source: "Open Food Facts", url: "https://images.openfoodfacts.org/punjabi-samosa.jpg" },
      { title: "Crispy samosa", source: "Wikimedia", url: "https://upload.wikimedia.org/crispy.jpg" },
    ]);
    expect(first.length).toBeLessThanOrEqual(MAX_CANDIDATES);

    // Second lookup comes from the in-memory cache without re-querying upstreams.
    const callsBefore = fetchMock.mock.calls.length;
    const second = await searchSnackImages("  samosa ", fetchMock as typeof fetch);
    expect(second).toEqual(first);
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
  });

  it("retries without parenthetical suffixes when the exact query has no matches", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("2%20pcs")) return new Response(JSON.stringify({}), { status: 200 });
      if (url.startsWith("https://en.wikipedia.org/")) {
        return new Response(
          JSON.stringify({
            query: { pages: { "1": { index: 0, title: "Samosa", thumbnail: { source: "https://upload.wikimedia.org/samosa.png" } } } },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const results = await searchSnackImages("Samosa (2 pcs)", fetchMock as typeof fetch);
    expect(results).toHaveLength(1);
    expect(results[0].url).toBe("https://upload.wikimedia.org/samosa.png");
  });

  it("blocks untrusted redirects and oversized or non-image payloads when fetching bytes", async () => {
    const evilRedirect = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: "https://evil.example/leak.jpg" } }),
    );
    expect(await fetchSnackImageBytes("https://upload.wikimedia.org/a.jpg", evilRedirect as typeof fetch)).toBeNull();

    const htmlFetch = vi.fn(async () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect(await fetchSnackImageBytes("https://upload.wikimedia.org/b.jpg", htmlFetch as typeof fetch)).toBeNull();

    const okBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const validFetch = vi.fn(async () => new Response(okBytes, { status: 200, headers: { "content-type": "image/jpeg" } }));
    const res = await fetchSnackImageBytes("https://images.openfoodfacts.org/ok.jpg", validFetch as typeof fetch);
    expect(res).toEqual({ contentType: "image/jpeg", bytes: okBytes });
  });
});

describe("snack images API routes", () => {
  it("requires authentication and validates inputs cleanly", async () => {
    vi.doMock("@/lib/admin", () => ({
      requestActor: async (req: NextRequest) => (req.headers.get("x-test-auth") ? { email: "a@innovinlabs.com", name: "A", role: "member" } : null),
    }));
    const imagesRoute = await import("@/app/api/snacks/images/route");
    const imageRoute = await import("@/app/api/snacks/image/route");

    const anon = await imagesRoute.GET(new NextRequest("https://internal.example/api/snacks/images?q=Samosa"));
    expect(anon.status).toBe(401);

    const badQ = await imagesRoute.GET(
      new NextRequest("https://internal.example/api/snacks/images?q=", { headers: { "x-test-auth": "1" } }),
    );
    expect(badQ.status).toBe(400);

    const badIdx = await imageRoute.GET(
      new NextRequest("https://internal.example/api/snacks/image?q=Samosa&i=99", { headers: { "x-test-auth": "1" } }),
    );
    expect(badIdx.status).toBe(400);

    vi.stubEnv("SNACK_IMAGE_PROVIDER", "off");
    const emptyList = await imagesRoute.GET(
      new NextRequest("https://internal.example/api/snacks/images?q=Samosa", { headers: { "x-test-auth": "1" } }),
    );
    expect(emptyList.status).toBe(200);
    expect(await emptyList.json()).toEqual({ query: "Samosa", images: [] });

    const notFound = await imageRoute.GET(
      new NextRequest("https://internal.example/api/snacks/image?q=Samosa", { headers: { "x-test-auth": "1" } }),
    );
    expect(notFound.status).toBe(404);
  });
});
