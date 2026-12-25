import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { emit, expect, player, savedPlace, setTime, test, waitForPlayer } from "./fixtures";

// Playlists as courses: finished videos are ticked, and you can pick up where you were.

const PLAYING = 1;
const PAUSED = 2;
const ENDED = 0;
const COURSE = "PLsampleCourse01"; // sampleVid01, 03, 13, 29, 35, 40, 18, 02

const panel = (page: Page) => page.getByRole("complementary", { name: /Playlist/ });
const saved = (page: Page) => page.evaluate(() => localStorage.getItem("plainplay:courses"));

async function save(page: Page, key: string, value: unknown) {
  // Only once per tab, so a reload shows what the app itself saved.
  await page.addInitScript(
    ([k, v]) => {
      if (sessionStorage.getItem(`seeded:${k}`)) return;
      sessionStorage.setItem(`seeded:${k}`, "1");
      localStorage.setItem(k, v);
    },
    [key, typeof value === "string" ? value : JSON.stringify(value)] as const,
  );
}

test("a finished video is ticked, and stays ticked", async ({ page }) => {
  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await waitForPlayer(page);
  await expect(panel(page)).not.toContainText("watched");
  await emit(page, PLAYING);
  await emit(page, ENDED);
  await expect(panel(page)).toContainText("1 watched");

  await page.goto(`/watch?v=sampleVid03&list=${COURSE}`);
  await expect(panel(page)).toContainText("1 watched");
  await expect(panel(page).getByRole("link", { name: /TypeScript generics.*, watched/ })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: /CSS grid.*, watched/ })).toHaveCount(0);
});

test("leaving during the closing credits counts as finished", async ({ page }) => {
  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await waitForPlayer(page);
  await emit(page, PLAYING);
  await setTime(page, 1335); // of 1342
  await emit(page, PAUSED);
  await expect(panel(page)).toContainText("1 watched");
});

test("opening a course again offers the video you were on", async ({ page }) => {
  await page.goto(`/watch?v=sampleVid13&list=${COURSE}`);
  await waitForPlayer(page);
  await emit(page, PLAYING);
  await setTime(page, 200);
  await emit(page, PAUSED);
  await expect(panel(page).getByRole("link", { name: /Pick up at/ })).toHaveCount(0);

  await page.goto(`/watch?list=${COURSE}`);
  await panel(page).getByRole("link", { name: /Pick up at 3\./ }).click();
  await expect(page).toHaveURL(new RegExp(`v=sampleVid13&list=${COURSE}`));
  await waitForPlayer(page);
  expect((await player(page)).opts.playerVars.start).toBe(200);
  await expect(page.getByText("Resumed at 3:20")).toBeVisible();
});

test("a finished video hands over to the next one", async ({ page }) => {
  await save(page, "plainplay:courses", { watched: ["sampleVid13"], last: { [COURSE]: "sampleVid13" } });
  await page.goto(`/watch?list=${COURSE}`);
  await expect(panel(page).getByRole("link", { name: /Pick up at 4\./ })).toBeVisible();
});

test("a quick look at a video doesn't move your place in the course", async ({ page }) => {
  await save(page, "plainplay:courses", { watched: [], last: { [COURSE]: "sampleVid13" } });
  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await waitForPlayer(page);
  await emit(page, PLAYING);
  await setTime(page, 10);
  await emit(page, PAUSED);
  await expect(panel(page).getByRole("link", { name: /Pick up at 3\./ })).toBeVisible();
});

test("autoplay turned off during the countdown stops it", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await page.clock.runFor(1000);
  await waitForPlayer(page);
  await emit(page, ENDED);
  await expect(page.getByText(/Up next in/)).toBeVisible();
  // As another tab, or the settings panel, would do it.
  await page.evaluate(() => {
    const value = JSON.stringify({ autoplayNext: false });
    localStorage.setItem("plainplay:prefs", value);
    window.dispatchEvent(new StorageEvent("storage", { key: "plainplay:prefs", newValue: value }));
  });
  await expect(page.getByText(/Up next in/)).toHaveCount(0);
  await page.clock.runFor(8000);
  await expect(page).toHaveURL(/v=sampleVid01/);
});

test("“Try again” brings the player back after a blocked script", async ({ page }) => {
  let blocked = true;
  await page.route("https://www.youtube.com/iframe_api", (route) => (blocked ? route.abort() : route.fallback()));
  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await expect(page.getByText(/The YouTube player didn't load/)).toBeVisible();
  blocked = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await waitForPlayer(page);
  await expect(page.locator("iframe[data-fake-player]")).toHaveCount(1);
});

test("damaged saved data doesn't break anything", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await save(page, "plainplay:courses", '{"watched":{"a":1},"last":[null]}');
  await save(page, "plainplay:positions", '{"sampleVid01":null,"x":["a"]}');
  await save(page, "plainplay:prefs", "{broken");
  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await waitForPlayer(page);
  await emit(page, PLAYING);
  await setTime(page, 100);
  await emit(page, PAUSED);
  await expect.poll(() => savedPlace(page, "sampleVid01")).toBe(100);
  expect(errors).toEqual([]);
});

test("the privacy page can forget everything, after asking", async ({ page }) => {
  await save(page, "plainplay:courses", { watched: ["sampleVid01"], last: { [COURSE]: "sampleVid03" } });
  await save(page, "plainplay:positions", { sampleVid01: [300, 1] });
  await save(page, "plainplay:prefs", { theme: "dark" });
  await page.goto("/privacy");

  await page.getByRole("button", { name: "Forget my places and finished videos" }).click();
  await page.getByRole("button", { name: "Keep them" }).click();
  expect(await saved(page)).toContain("sampleVid01");

  await page.getByRole("button", { name: "Forget my places and finished videos" }).click();
  await page.getByRole("button", { name: "Forget them" }).click();
  await expect(page.getByText("Done. Nothing is saved now.")).toBeVisible();
  expect(await savedPlace(page, "sampleVid01")).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem("plainplay:prefs"))).toContain("dark");

  await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
  await expect(panel(page)).toContainText("1 of 8");
  await expect(panel(page)).not.toContainText("watched");
  await expect(panel(page).getByRole("link", { name: /Pick up at/ })).toHaveCount(0);
});

for (const theme of ["light", "dark", "night"]) {
  test(`no axe violations with progress showing in ${theme}`, async ({ page }) => {
    await save(page, "plainplay:prefs", { theme });
    await save(page, "plainplay:courses", { watched: ["sampleVid01", "sampleVid03"], last: { [COURSE]: "sampleVid13" } });
    await page.goto(`/watch?v=sampleVid01&list=${COURSE}`);
    await waitForPlayer(page);
    await expect(panel(page)).toContainText("2 watched");
    expect((await new AxeBuilder({ page }).exclude("iframe").analyze()).violations).toEqual([]);
    await emit(page, ENDED);
    expect((await new AxeBuilder({ page }).exclude("iframe").analyze()).violations).toEqual([]);
    await page.goto("/privacy");
    await page.getByRole("button", { name: "Forget my places and finished videos" }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("a phone can share a video to the installed app", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  const { action, method, params } = manifest.share_target;
  expect(method).toBe("GET");
  // What Android sends for "Share" in the YouTube app.
  const text = "Watch this https://youtu.be/sampleVid01?si=abc";
  await page.goto(`${action}?${new URLSearchParams({ [params.text]: text })}`);
  await expect(page).toHaveURL(/\/watch\?v=sampleVid01$/);
});
