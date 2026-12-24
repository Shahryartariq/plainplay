# Audit, 24 December 2026

Every page and flow was opened in a browser on desktop and phone sizes, in the light, dark and night themes, and the code was read alongside. File and line numbers point at the code **before** the fixes (commit on `main` when this branch started), so you can look up what was wrong.

- **Severity:** critical (unusable or unsafe), high (a main flow breaks), medium (a flow breaks in some cases, or misleads), low (small or rare).
- **Status:** fixed, deferred (with the reason), or won't fix (with the reason).
- Every fixed bug that shows up in behaviour has a test that failed before the fix. The browser ones are in `e2e/regressions.spec.ts` and `e2e/youtube-api.spec.ts`, the rest in `test/`.

Nothing critical was found. The build, lint, types and all existing tests passed at the start.

## Broken flows

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| F1 | high | `src/components/player/player.tsx:53` | Leaving through a link didn't save your place. The save every 5 seconds was all you had, so a short visit was lost completely. | Save while the player still exists, before it is removed. | fixed |
| F2 | high | `src/components/player/player.tsx:57` | An ad before the video reports time 0, which wiped the saved place. | Ignore times before the expected start until playback gets there. | fixed |
| F3 | high | `src/components/player/player.tsx:179` | Leaving during the "Up next" countdown and coming back sent you to the next video. Next.js keeps the page alive in the background, so the countdown lived on. | Reset the player's state when the page is left. | fixed |
| F4 | medium | `src/components/player/player.tsx:93` | If a blocker stopped the player's frame (not its script), the spinner ran forever. | After 20 seconds, explain it and offer "Try again". | fixed |
| F5 | medium | `src/components/player/player.tsx:162` | A timestamp clicked before the player was ready threw an error and did nothing. | Remember the jump and do it when the player is ready. | fixed |
| F6 | medium | `src/components/player/player.tsx:72` | Pasting a link to another time in the same video changed the address but not the player. | A changed start time moves the player. | fixed |
| F7 | medium | `src/components/player/player.tsx:273` | A playlist stopped at a video that can't be played here, with no way on. | "Next in playlist" on the error screen. | fixed |
| F8 | medium | `src/components/search-form.tsx:39`, `src/lib/format.ts:87` | Links were cut at 120 characters before being read, so long ones lost their playlist or start time. | Read the link from the full text. Only searches are cut. | fixed |
| F9 | medium | `src/lib/format.ts:87` | A long search cut in the middle of an emoji threw "URI malformed" and nothing happened. | Never cut through a character. | fixed |
| F10 | medium | `src/components/search-form.tsx:39` | Text typed before the page had finished starting up was ignored when you pressed Enter. | Read the text from the box itself. | fixed |
| F11 | low | `src/components/search-form.tsx:61` | A pasted link stayed in the box after the video opened. | Clear the box after opening a link. | fixed |
| F12 | low | `src/app/(main)/search/page.tsx:43` | A channel link in the address was searched for, spending quota on nonsense results. | Show the same explanation as the search box. | fixed |
| F13 | medium | `next.config.ts:19` | Over plain http on a home network (the Docker setup), the browser was told to load everything over https, so no styles or scripts loaded. | Drop `upgrade-insecure-requests`. Every address the app loads is already https or its own. | fixed |

## Incomplete or misleading

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| I1 | high | `src/lib/youtube.ts:88` | Google now reports an invalid key in a different format, so a wrong key showed "YouTube didn't answer". | Understand both formats. | fixed |
| I2 | medium | `src/lib/youtube.ts:85` | A short burst over Google's per-minute limit showed "Searching is paused for today". | Tell per-minute from per-day, and ask to try again. | fixed |
| I3 | medium | `src/lib/youtube.ts:88` | A private playlist was shown as a setup problem or an outage. | "Doesn't exist, or it's private". | fixed |
| I4 | medium | `src/app/(main)/search/page.tsx:99` | "No videos found" when the first page held only unplayable results and there were more pages. | Say so and offer "Load more". | fixed |
| I5 | low | `src/components/error-state.tsx:11`, `src/components/load-more.tsx:19` | "Try again in a minute" when the wait could be 10 minutes. | Show the real wait. | fixed |
| I6 | low | `src/components/nav-progress.tsx:45` | The loading bar never showed for link clicks, because Next.js handled the click first. | Listen earlier. | fixed |
| I7 | low | `src/app/(main)/error.tsx:17`, `src/app/global-error.tsx:10` | "Try again" on the error page redrew it without loading the data again. | Use Next.js 16's `retry`. | fixed |

## Interface and accessibility

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| U1 | medium | `src/app/globals.css:837`, `:1647` | Search pages scrolled sideways on phones up to 375 px wide, and at any width with a long word. | Let filters scroll inside their row and break long words. | fixed |
| U2 | medium | `src/app/globals.css:1188` | The end screen was cut off on 320 px phones. | A more compact layout for small phones. | fixed |
| U3 | medium | `src/app/globals.css:1053` | The "Load more" error had a contrast of 3.61:1 in the dark theme (4.5:1 is the minimum). | A readable red for each theme. | fixed |
| U4 | medium | `src/components/load-more.tsx:75` | Keyboard focus was lost when "Load more" was pressed, because the button was disabled. | `aria-disabled` keeps the focus. | fixed |
| U5 | medium | `src/components/player/player.tsx:255` | Screen readers announced the countdown every second. | Announce it once. | fixed |
| U6 | low | `src/components/player/player.tsx:171` | Jumping to a timestamp scrolled smoothly even with reduced motion turned on. | Respect the setting. | fixed |
| U7 | low | `src/lib/text.ts:41` | Links in descriptions that end in a bracket, like some Wikipedia pages, lost it and broke. | Keep brackets that belong to the link. | fixed |
| U8 | low | `src/components/player/player.tsx:301` | The "Resumed at" note leaves after 6 seconds, which is short for some people. | Longer, or until dismissed. | deferred: the same can be done from the player's own bar, and a note that stays covers the page |

## Security, data and errors

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| S1 | medium | `src/app/(main)/watch/page.tsx:43` | Loading playlists had no limit, and a long one takes over 20 calls to YouTube. One visitor could use up the daily quota. | A limit per visitor, four times the search limit. | fixed |
| S2 | medium | `src/components/player/positions.ts:21` | One damaged entry in the saved places stopped every later save, silently. | Check saved data when reading it. | fixed |
| S3 | low | `src/app/api/search/route.ts:14`, `:19` | Error answers could be stored by a cache in between. | `no-store` on every error. | fixed |
| S4 | low | `package-lock.json` | 8 known vulnerabilities (1 critical, 7 moderate), all in development tools and none in what runs on the site. | Update within the allowed versions. 0 left. | fixed |
| S5 | low | `.github/` | Nothing kept dependencies up to date. | Weekly Dependabot updates, grouped. | fixed |
| S6 | low | Git history, 2021 | An old API key is in the history (not in the current code). | Delete the key in Google Cloud. | deferred: only the owner can check and delete it |
| S7 | low | `src/lib/rate-limit.ts` | Limits are counted per server, so on Vercel the real limit can be higher. | A shared store, or Vercel's firewall. | deferred: needs a new service, see the proposals |

## Performance and data structures

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| P1 | high | `src/lib/youtube.ts:290`, `:312` | A playlist's pages and the details of its videos were fetched strictly one after another. | Fetch details for each page while the next page loads. | fixed |
| P2 | medium | `src/lib/youtube.ts:326` | Every playlist video was sent to the browser with fields the page never shows. | Send only what the panel shows. | fixed |
| P5 | medium | `src/app/(main)/search/loading.tsx` | On phones the loading page was shorter than the screen, so the footer jumped away when results arrived (a layout shift of 0.162, over Google's limit of 0.1). | The loading page fills the screen. | fixed |
| P3 | low | `src/components/result-item.tsx:23` | `priority` on images is deprecated in Next.js 16. | Use `preload`. | fixed |
| P4 | low | `src/components/playlist-panel.tsx:36` | A 500-video playlist draws all 500 rows. | Draw only visible rows. | won't fix: it stays quick, and Find in page and screen readers would lose the hidden rows |

Measured on one machine with a stand-in for YouTube that takes 60 ms to answer. Each number is the middle of three runs, and "after" was measured twice:

| Playlist page | Before | After |
| --- | --- | --- |
| 500 videos, first load | 2,121 ms | about 940 ms |
| 150 videos, first load | 516 ms | about 330 ms |
| 10 videos, first load | 260 ms | about 180 ms |
| 500 videos, already cached | 109 ms | about 115 ms (no real change) |
| Page size with 500 videos | 533 kB | 374 kB |

## Search engines and sharing

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| E1 | medium | `src/app/(main)/watch/page.tsx:35` | A shared video link previewed as the Plainplay home page. | Title, channel and picture of the video. | fixed |
| E2 | low | `src/app/layout.tsx:24` | Watch and search pages told search engines they were the home page. | Remove the wrong canonical address. | fixed |
| E3 | low | `src/app/(main)/privacy/page.tsx` | The privacy page shared as the home page. | Its own title, description and address. | fixed |
| E4 | low | `src/app/page.tsx` | Nothing described the app in a form search engines read. | Structured data (WebApplication). | fixed |
| E5 | medium | `Dockerfile:15`, `src/lib/site.ts:6` | The public address is fixed when the site is built, so setting `SITE_URL` when starting Docker did nothing, and Vercel previews pointed at localhost. | A build argument for Docker, and Vercel's own address when `SITE_URL` isn't set. | fixed |
| E6 | low | `src/app/(main)/watch/page.tsx:31` | Watch and search pages are hidden from search engines, so Lighthouse gives them a low SEO score. | None. | won't fix: every crawler visit would spend YouTube quota |
| E7 | low | `src/app/(main)/watch/page.tsx` | An unknown video answers with status 200 instead of 404, because the page has started streaming by then. | None. | won't fix: visitors see the right page, and it is hidden from search engines |

## Development tools

| Id | Severity | Where | What was wrong | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| D1 | medium | `playwright.config.ts:38` | Browser tests used whatever was already running on their port, even an old build or another program. | Only with `E2E_REUSE=1`. | fixed |
| D2 | low | `scripts/screenshots.mjs:21` | The screenshot script couldn't save files on Windows. | Convert the path properly. | fixed |
| D3 | medium | `e2e/` | The code that talks to YouTube was never tested end to end. | A local stand-in for YouTube's API. | fixed |
| D4 | low | `README.md:52` | It said a search costs 100 of 10,000 units. Google now gives searches their own allowance of 100 a day. | Correct it. | fixed |

## Missing features

**Necessary:** none. Every flow the app promises is there.

**Recommended:**

| Feature | Status |
| --- | --- |
| Tick finished videos in a playlist, and offer to pick a course up where you were | added |
| Forget saved places and finished videos from the privacy page | added |
| Open a video from the "Share" menu of a phone with Plainplay installed | added, needs checking on a real Android phone |
| Share previews for videos | added (E1) |
| Everything below | proposed, not built |

## Proposals

| Proposal | Why | Effort |
| --- | --- | --- |
| Keep search results for a day instead of an hour | Google allows about 100 searches a day for the whole site. The same searches would cost less. Results would be up to a day old. | 1 hour |
| Ask Google for more daily searches | 100 a day is the real ceiling if more people use the site. Google reviews the request. | 1 to 2 hours for the form |
| Shared limits across servers (S7) | Makes the per-visitor limit exact on Vercel. | half a day |
| Keyboard keys for the player (space, arrows) | Quicker for long courses. YouTube's own keys only work after clicking the video. | half a day |
| Open YouTube links in descriptions inside Plainplay | Stops a description from leading back to YouTube. | half a day |
| Copy a link at the current time | Useful for notes. | 2 hours |
| A "continue watching" line on the home page | Handy, but it adds something to a page that is meant to hold one box. | half a day, needs a product decision |
| Cover the "More videos" button YouTube shows while paused with the frame visible | Closes the last gap in the player, but must not cover YouTube's own controls. | half a day |
