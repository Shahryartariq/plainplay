import { expect, test } from "./fixtures";

// Runs against a production server with no YOUTUBE_API_KEY (see playwright.config.ts).
// Production builds hide error messages from cached functions, so this is the
// only place that proves the right message reaches the page.

test("search explains that it isn't set up", async ({ page }) => {
  await page.goto("/search?q=typescript");
  await expect(page.getByRole("heading", { name: "Search isn't set up yet" })).toBeVisible();
});

test("load more reports the setup problem", async ({ request }) => {
  const res = await request.get("/api/search?q=typescript&pageToken=CBQQAA");
  expect(res.status()).toBe(503);
  expect(await res.json()).toEqual({ error: "config" });
});

test("a pasted video link still plays", async ({ page }) => {
  await page.goto("/watch?v=dQw4w9WgXcQ");
  await expect(page.locator("iframe[data-fake-player]")).toBeAttached();
  await expect(page.getByRole("heading", { level: 1 })).not.toBeEmpty();
});

test("a playlist link explains the setup problem", async ({ page }) => {
  await page.goto("/watch?list=PLhQjrBD2T381WAHyx1pq-sBfykqMBI7V4");
  await expect(page.getByRole("heading", { name: "Search isn't set up yet" })).toBeVisible();
});

// This server uses the normal limits. Each test is its own visitor.
test("one visitor can't use up everyone's searches", async ({ request }) => {
  const visit = (n: string) => request.get("/search?q=typescript", { headers: { "x-forwarded-for": n } }).then((r) => r.text());
  for (let i = 0; i < 30; i++) expect(await visit("10.0.0.1")).not.toContain("a lot in a short time");
  expect(await visit("10.0.0.1")).toContain("try again in 10 minutes");
  expect(await visit("10.0.0.2")).not.toContain("a lot in a short time");
});

test("loading playlists has its own, higher limit", async ({ request }) => {
  const visit = () => request.get("/watch?list=PLhQjrBD2T381WAHyx1pq", { headers: { "x-forwarded-for": "10.0.0.3" } }).then((r) => r.text());
  for (let i = 0; i < 12; i++) {
    for (const html of await Promise.all(Array.from({ length: 10 }, visit))) expect(html).not.toContain("a lot in a short time");
  }
  expect(await visit()).toContain("a lot in a short time");
});
