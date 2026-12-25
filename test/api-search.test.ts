import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));

beforeEach(() => {
  vi.stubEnv("PLAINPLAY_SAMPLE_DATA", "1");
  vi.stubEnv("SEARCH_RATE_LIMIT", "3");
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const request = (query: string, visitor = "1.1.1.1") =>
  new Request(`http://localhost/api/search?${query}`, { headers: { "x-forwarded-for": visitor } });

describe("GET /api/search", () => {
  it("returns the asked-for page", async () => {
    const { GET } = await import("@/app/api/search/route");
    const res = await GET(request("q=everything&pageToken=p2"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(2);
    expect(body.nextPageToken).toBeNull();
  });

  it("applies the filters, and ignores unknown ones", async () => {
    const { GET } = await import("@/app/api/search/route");
    const long = await (await GET(request("q=everything&pageToken=p0&length=long"))).json();
    expect(long.items.every((v: { durationSec: number }) => v.durationSec > 1200)).toBe(true);
    const unknown = await (await GET(request("q=everything&pageToken=p0&length=huge&sort=best"))).json();
    expect(unknown.items).toHaveLength(20);
  });

  it("limits each visitor separately, and lets them back in later", async () => {
    vi.useFakeTimers({ now: 0 });
    const { GET } = await import("@/app/api/search/route");
    for (let i = 0; i < 3; i++) expect((await GET(request("q=a&pageToken=p1"))).status).toBe(200);

    const blocked = await GET(request("q=a&pageToken=p1"));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("600");
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(await blocked.json()).toEqual({ error: "rateLimited" });

    expect((await GET(request("q=a&pageToken=p1", "2.2.2.2"))).status).toBe(200);
    vi.setSystemTime(10 * 60 * 1000 + 1);
    expect((await GET(request("q=a&pageToken=p1"))).status).toBe(200);
  });

  it("doesn't count malformed requests against the visitor", async () => {
    const { GET } = await import("@/app/api/search/route");
    for (let i = 0; i < 10; i++) expect((await GET(request("q=&pageToken=p1"))).status).toBe(400);
    expect((await GET(request("q=a&pageToken=p1"))).status).toBe(200);
  });

  it.each([
    ["quota-test", 503, "quota"],
    ["broken-test", 502, "upstream"],
  ])("reports %s as %i", async (q, status, error) => {
    const { GET } = await import("@/app/api/search/route");
    const res = await GET(request(`q=${q}&pageToken=p1`));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error });
  });
});

describe("site address", () => {
  it.each([
    [{ SITE_URL: "https://a.example/", VERCEL_PROJECT_PRODUCTION_URL: "b.example" }, "https://a.example"],
    [{ SITE_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "b.example" }, "https://b.example"],
    [{ SITE_URL: "", VERCEL_PROJECT_PRODUCTION_URL: "" }, "http://localhost:3000"],
  ])("comes from %o", async (env, url) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    expect((await import("@/lib/site")).SITE.url).toBe(url);
  });
});
