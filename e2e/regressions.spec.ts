import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { emit, expect, player, savedPlace, setPrefs, setTime, test, waitForPlayer } from "./fixtures";

// One test for each bug in AUDIT.md that shows up in the browser.

const PLAYING = 1;
const PAUSED = 2;
const ENDED = 0;
const BUFFERING = 3;

async function submit(page: Page, text: string) {
  const box = page.getByRole("searchbox");
  await box.fill(text);
  await box.press("Enter");
}

test.describe("search box", () => {
  test("a long link keeps its playlist and start time", async ({ page }) => {
    await page.goto("/");
    await submit(page, `https://www.youtube.com/watch?pp=${"a".repeat(80)}&v=sampleVid01&list=PLsampleCourse01&index=3&t=90s`);
    await expect(page).toHaveURL(/\/watch\?v=sampleVid01&list=PLsampleCourse01&t=90$/);
  });

  test("a long link in the address of the search page works too", async ({ page }) => {
    const link = `https://www.youtube.com/watch?pp=${"a".repeat(80)}&v=sampleVid01&list=PLsampleCourse01&t=90s`;
    await page.goto(`/search?q=${encodeURIComponent(link)}`);
    await expect(page).toHaveURL(/\/watch\?v=sampleVid01&list=PLsampleCourse01&t=90$/);
  });

  test("a very long search that ends in an emoji still searches", async ({ page }) => {
    await page.goto("/");
    await submit(page, `${"a".repeat(119)}😀`);
    await expect(page).toHaveURL(/\/search\?q=a+$/);
  });

  test("searches for what is in the box, even if it was typed before the page was ready", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // Text that React hasn't heard about yet, as when someone types while scripts load.
    await page.getByRole("searchbox").evaluate((input: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "typescript");
      input.form!.requestSubmit();
    });
    await expect(page).toHaveURL(/\/search\?q=typescript$/);
  });

  test("a link inside other words opens the video", async ({ page }) => {
    await page.goto("/");
    await submit(page, "Watch this on YouTube https://youtu.be/sampleVid02?si=abc");
    await expect(page).toHaveURL(/\/watch\?v=sampleVid02$/);
  });

  test("is empty again after opening a link", async ({ page }) => {
    await page.goto("/watch?v=sampleVid01");
    await submit(page, "https://youtu.be/sampleVid02");
    await expect(page).toHaveURL(/v=sampleVid02/);
    await expect(page.getByRole("searchbox")).toHaveValue("");
  });

  test("a channel link in the address is explained, not searched for", async ({ page }) => {
    await page.goto(`/search?q=${encodeURIComponent("https://www.youtube.com/@someone")}`);
    await expect(page.getByRole("heading", { name: "Plainplay can't open that link" })).toBeVisible();
    await expect(page.getByText("Channel links aren't supported.")).toBeVisible();
  });
});

test.describe("getting around", () => {
  test("the loading bar shows when a link is clicked", async ({ page }) => {
    await page.goto("/search?q=react");
    await page.evaluate(() => {
      const bar = document.querySelector(".nav-progress")!;
      const seen: (string | null)[] = [];
      (window as unknown as { barPhases: typeof seen }).barPhases = seen;
      new MutationObserver(() => seen.push(bar.getAttribute("data-phase"))).observe(bar, { attributes: true });
    });
    await page.locator(".result__link").first().click();
    await expect(page).toHaveURL(/\/watch/);
    const phases = () => page.evaluate(() => (window as unknown as { barPhases: string[] }).barPhases);
    await expect.poll(phases).toEqual(["loading", "done", "idle"]);
  });

  for (const width of [320, 375, 768, 1440]) {
    test(`nothing scrolls sideways at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const long = "w".repeat(110);
      for (const path of ["/", "/search?q=everything", `/search?q=${long}`, "/watch?v=sampleVid01&list=PLsampleCourse01", "/privacy"]) {
        await page.goto(path);
        await expect(page.locator("h1:visible")).toBeVisible();
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(extra, path.slice(0, 40)).toBe(0);
      }
    });
  }
});

test.describe("load more", () => {
  test("an error is readable in dark themes and keeps keyboard focus", async ({ page }) => {
    await page.route("**/api/search**", (route) => route.fulfill({ status: 502, json: { error: "upstream" } }));
    for (const theme of ["dark", "night", "light"]) {
      await setPrefs(page, { theme });
      await page.goto("/search?q=everything");
      const button = page.getByRole("button", { name: "Load more" });
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Couldn't load more videos. Try again.")).toBeVisible();
      await expect(button).toBeFocused();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => v.id), theme).toEqual([]);
    }
  });

  test("says how long to wait after too many searches", async ({ page }) => {
    await page.route("**/api/search**", (route) =>
      route.fulfill({ status: 429, headers: { "Retry-After": "400" }, json: { error: "rateLimited" } }),
    );
    await page.goto("/search?q=everything");
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(page.getByText("That's a lot of searches. Try again in 7 minutes.")).toBeVisible();
  });

  test("works again after being offline", async ({ page, context }) => {
    await page.goto("/search?q=everything");
    await context.setOffline(true);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(page.getByText("Couldn't load more videos. Check your connection and try again.")).toBeVisible();
    await context.setOffline(false);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(page.locator(".result")).toHaveCount(40);
  });
});

test.describe("player", () => {
  test("your place is saved when you leave through a link", async ({ page }) => {
    await page.goto("/watch?v=sampleVid01");
    await waitForPlayer(page);
    await emit(page, PLAYING);
    await setTime(page, 300);
    await page.getByRole("link", { name: "Plainplay home" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => savedPlace(page, "sampleVid01")).toBe(300);
  });

  test("an ad before the video doesn't wipe your saved place", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("plainplay:positions", JSON.stringify({ sampleVid01: [300, Date.now()] }));
    });
    await page.goto("/watch?v=sampleVid01");
    await waitForPlayer(page);
    await setTime(page, 0); // the player reports 0 until the video itself starts
    await emit(page, BUFFERING);
    await emit(page, PAUSED);
    expect(await savedPlace(page, "sampleVid01")).toBe(300);
  });

  test("a link to another time in the same video moves the player", async ({ page }) => {
    await page.goto("/watch?v=sampleVid01");
    await waitForPlayer(page);
    await emit(page, PLAYING);
    await submit(page, "https://youtu.be/sampleVid01?t=90");
    await expect(page).toHaveURL(/t=90/);
    await expect.poll(async () => (await player(page)).seeks).toEqual([90]);
  });

  test("a timestamp clicked before the player is ready still counts", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route("https://www.youtube.com/iframe_api", async (route) => {
      await gate;
      await route.fallback();
    });
    await page.goto("/watch?v=sampleVid01");
    await page.getByText("Description", { exact: true }).click();
    await page.getByRole("button", { name: "4:30" }).click();
    release();
    await waitForPlayer(page);
    await expect.poll(async () => (await player(page)).seeks).toEqual([270]);
    expect(errors).toEqual([]);
  });

  test("a player that never starts is explained", async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      (window as unknown as { __fakePlayerNeverReady: boolean }).__fakePlayerNeverReady = true;
    });
    await page.goto("/watch?v=sampleVid01");
    await expect(page.locator("iframe[data-fake-player]")).toBeAttached();
    await page.clock.runFor(30_000);
    await expect(page.getByText(/The YouTube player didn't load/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("leaving during the countdown stops it for good", async ({ page }) => {
    await page.clock.install();
    await page.goto("/watch?v=sampleVid01&list=PLsampleCourse01");
    await page.clock.runFor(1000);
    await waitForPlayer(page);
    await emit(page, ENDED);
    await expect(page.getByText(/Up next in/)).toBeVisible();
    await page.getByRole("link", { name: "Plainplay home" }).click();
    await page.clock.runFor(500);
    await expect(page).toHaveURL(/\/$/);
    await page.goBack();
    await page.clock.runFor(1000);
    await waitForPlayer(page);
    // One second at a time, so each tick of a leftover countdown can start the next.
    for (let i = 0; i < 8; i++) {
      await page.clock.runFor(1000);
      await page.evaluate(() => new Promise((done) => requestIdleCallback(done)));
    }
    await expect(page).toHaveURL(/v=sampleVid01/);
  });

  test("the countdown is announced once, not every second", async ({ page }) => {
    await page.goto("/watch?v=sampleVid01&list=PLsampleCourse01");
    await waitForPlayer(page);
    await emit(page, ENDED);
    await expect(page.locator(".player__announce")).toHaveText("Up next: React Server Components in 20 minutes");
    await expect(page.locator(".player__next-clock")).toHaveAttribute("aria-hidden", "true");
  });

  test("the end screen fits on the smallest phones", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/watch?v=sampleVid01&list=PLsampleCourse01");
    await waitForPlayer(page);
    await emit(page, ENDED);
    const frame = (await page.locator(".player__frame").boundingBox())!;
    for (const part of await page.locator(".player__overlay--ended > *").all()) {
      const box = (await part.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(frame.y);
      expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
    }
  });

  test("a playlist can move on from a video that won't play", async ({ page }) => {
    await page.goto("/watch?v=sampleVid01&list=PLsampleCourse01");
    await waitForPlayer(page);
    await page.evaluate(() => (window as unknown as { __fakePlayer: { error(c: number): void } }).__fakePlayer.error(150));
    await page.getByRole("button", { name: "Next in playlist" }).click();
    await expect(page).toHaveURL(/v=sampleVid03&list=PLsampleCourse01/);
  });
});

test.describe("page details", () => {
  test("a shared video link previews that video", async ({ request }) => {
    const html = await (await request.get("/watch?v=sampleVid01")).text();
    expect(html).toContain('<meta property="og:title" content="TypeScript generics, explained with real code"/>');
    expect(html).toMatch(/<meta property="og:image" content="[^"]*\/samples\/thumb-1\.svg"/);
    // It isn't the home page, so it must not claim to be.
    expect(html).not.toContain('rel="canonical"');
  });

  test("the privacy page previews itself", async ({ request }) => {
    const html = await (await request.get("/privacy")).text();
    expect(html).toContain('<meta property="og:title" content="Privacy · Plainplay"/>');
    expect(html).toMatch(/<meta property="og:url" content="[^"]*\/privacy"/);
  });

  test("the home page describes the app to search engines", async ({ page }) => {
    await page.goto("/");
    const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? "{}");
    expect(data).toMatchObject({ "@type": "WebApplication", name: "Plainplay", isAccessibleForFree: true });
  });

  test("pages load over plain http, as with Docker on a home network", async ({ request }) => {
    const csp = (await request.get("/")).headers()["content-security-policy"];
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
});
