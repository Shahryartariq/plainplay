import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test, waitForPlayer } from "./fixtures";

// Runs the production server against a local stand-in for the YouTube API
// (e2e/mock). It covers what sample data skips: caching, paging, error mapping.

const MOCK = `http://localhost:${Number(process.env.E2E_PORT ?? 3100) + 2}`;

async function calls(request: APIRequestContext, match: string): Promise<string[]> {
  return (await request.get(`${MOCK}/__calls?match=${encodeURIComponent(match)}`)).json();
}

const heading = (page: Page, name: string) => page.getByRole("heading", { name });

/** A name nothing else has used, because the server caches results. */
let n = 0;
const unique = (text: string) => `${text}-${Date.now()}-${n++}`;

test.describe("search errors say what is wrong", () => {
  for (const [query, title, canRetry] of [
    ["quota", "Searching is paused for today", false],
    ["busy", "YouTube didn't answer", true],
    ["badkey", "Search isn't set up yet", false],
    ["outage", "YouTube didn't answer", true],
    ["html", "YouTube didn't answer", true],
  ] as const) {
    test(query, async ({ page }) => {
      await page.goto(`/search?q=${query}`);
      await expect(heading(page, title)).toBeVisible();
      await expect(page.getByRole("link", { name: "Try again" })).toHaveCount(canRetry ? 1 : 0);
    });
  }
});

test("a repeated search is answered from the cache", async ({ page, request }) => {
  const q = unique("cached");
  for (const text of [q, q.toUpperCase(), `  ${q} `]) {
    await page.goto(`/search?q=${encodeURIComponent(text)}`);
    await expect(page.locator(".result")).toHaveCount(20);
  }
  expect(await calls(request, `q=${q}`)).toHaveLength(1);
});

test("results replace the loading page without pushing anything around", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await page.addInitScript(() => {
    const w = window as unknown as { __shift: number };
    w.__shift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.__shift += (entry as unknown as { value: number }).value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/search?q=layout-shift");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBeLessThan(0.02);
});

test("load more pages through to the end", async ({ page }) => {
  await page.goto(`/search?q=${unique("paging")}`);
  for (const count of [40, 60]) {
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(page.locator(".result")).toHaveCount(count);
  }
  await expect(page.getByText("That's everything for this search.")).toBeVisible();
});

test("a first page with nothing playable still offers the next one", async ({ page }) => {
  await page.goto(`/search?q=${unique("premieres")}`);
  await expect(page.getByText("No videos found")).toHaveCount(0);
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.locator(".result")).toHaveCount(20);
});

test.describe("/api/search", () => {
  test("rejects a missing query or a malformed page token", async ({ request }) => {
    for (const query of ["", "q=x", "pageToken=PAGE2", "q=x&pageToken=a%20b", "q=%20&pageToken=PAGE2"]) {
      const res = await request.get(`/api/search?${query}`);
      expect(res.status(), query).toBe(400);
      expect(res.headers()["cache-control"]).toBe("no-store");
    }
  });

  test("answers with results, and doesn't cache failures", async ({ request }) => {
    const ok = await request.get(`/api/search?q=${unique("api")}&pageToken=PAGE2`);
    expect(ok.status()).toBe(200);
    expect(ok.headers()["cache-control"]).toContain("s-maxage=3600");
    expect((await ok.json()).items).toHaveLength(20);
    const quota = await request.get("/api/search?q=quota&pageToken=PAGE2");
    expect(quota.status()).toBe(503);
    expect(await quota.json()).toEqual({ error: "quota" });
    expect(quota.headers()["cache-control"]).toBe("no-store");
  });
});

test.describe("videos", () => {
  test("one visit asks YouTube once", async ({ page, request }) => {
    const id = `v${String(Date.now()).slice(-10)}`;
    await page.goto(`/watch?v=${id}`);
    await waitForPlayer(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Mock video ${id}`);
    expect(await calls(request, `id=${id}`)).toHaveLength(1);
  });

  test("still play when the quota is used up", async ({ page }) => {
    await page.goto("/watch?v=quotaVideo1");
    await waitForPlayer(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Title from oEmbed");
  });

  test("that were deleted say so", async ({ page }) => {
    await page.goto("/watch?v=goneVideo01");
    await expect(heading(page, "Nothing to watch here")).toBeVisible();
  });
});

test.describe("playlists", () => {
  test("a private playlist is reported as private, not as an outage", async ({ page }) => {
    await page.goto("/watch?list=PLPrivate0003");
    await expect(heading(page, "Nothing here")).toBeVisible();
  });

  test("an unknown playlist says so", async ({ page }) => {
    await page.goto("/watch?list=PLMissing0003");
    await expect(heading(page, "Nothing here")).toBeVisible();
  });

  test("a video still plays when its playlist can't be loaded", async ({ page }) => {
    await page.goto("/watch?v=p0000000001&list=PLMissing0003");
    await waitForPlayer(page);
    await expect(page.getByText("This playlist couldn't be loaded, so only this video is shown.")).toBeVisible();
  });

  test("a long course loads every video and stops at 500", async ({ page }) => {
    await page.goto("/watch?v=p0000000060&list=PLcourse0120");
    const panel = page.getByRole("complementary", { name: /Playlist/ });
    await expect(panel.locator(".playlist__item")).toHaveCount(120);
    await expect(panel).toContainText("61 of 120");
    await expect(panel.locator("[aria-current='true']")).toBeInViewport();

    await page.goto("/watch?v=p0000000001&list=PLcourse0620");
    await expect(panel.locator(".playlist__item")).toHaveCount(500);
    await expect(panel).toContainText("first 500 shown");
  });
});
