# Plainplay

**YouTube without the rabbit hole.** Search for a video, watch it, and leave. Plainplay has no home feed, no recommended videos, no comments and no Shorts shelf.

**Live demo:** https://plainplay.vercel.app

![Plainplay search results in the light theme](docs/screenshots/search-light.png)

## Why

YouTube is a great library with a slot machine bolted on. You open it to watch one tutorial and leave an hour later. Plainplay keeps the library and removes the slot machine.

## What it does

- **Search and watch, nothing else.** The home page is a single search box. Results show title, channel, length and age, and nothing is ranked "for you".
- **Hides YouTube's own suggestions.** Videos play in YouTube's privacy-enhanced player with related videos and annotations turned off. When you pause, Plainplay covers the "More videos" panel. When a video ends, it covers the end-screen grid.
- **Paste any link.** Video, `youtu.be`, Shorts, embed, live and playlist links open straight away, including the start time (`?t=1m30s`), even in the middle of other text. On an Android phone with Plainplay installed, you can also share a video to it. YouTube Mixes are skipped because they are recommendations.
- **Playlists for courses.** A playlist link shows only that playlist, with progress ("3 of 24 · 6h 10m total · 2 watched") and an optional autoplay to the next video. You can cancel the autoplay or turn it off. Finished videos get a tick, and opening the course again offers the video you were on.
- **Picks up where you left off.** Your place in each video is saved in your browser. The privacy page has a button to forget it all.
- **Clickable chapters.** Timestamps in a video's description jump the player.
- **Light, dark and night themes.** Night is true black with warm, low-glare text for late sessions. "Auto" follows your device, and there's no flash of the wrong theme on load.
- **Text-only mode.** Turn thumbnails off and choose videos by title instead of by picture.
- **Filters that help you focus:** length (under 4, 4–20, over 20 minutes) and sort (relevance, newest, most viewed).

| Night theme, paused | End of a playlist video | Mobile |
| --- | --- | --- |
| ![Paused video covered in the night theme](docs/screenshots/watch-paused-night.png) | ![End-of-video screen with "Next in playlist"](docs/screenshots/watch-ended-light.png) | ![Mobile search in the night theme](docs/screenshots/mobile-search-night.png) |

| Playlist (dark) | Text-only results | Settings |
| --- | --- | --- |
| ![Watching a playlist in the dark theme](docs/screenshots/watch-playlist-dark.png) | ![Search results without thumbnails](docs/screenshots/search-text-only-dark.png) | ![Settings menu with themes and focus options](docs/screenshots/settings-light.png) |

## Tech stack

- **Next.js 16** (App Router, Cache Components, Partial Prerendering) with **React 19** and **TypeScript** (strict)
- **YouTube Data API v3**, called only from the server so the API key never reaches the browser
- **YouTube IFrame Player API** through `youtube-nocookie.com`
- Hand-written CSS with design tokens for the three themes (no UI framework), self-hosted Figtree font
- **Vitest** for unit tests, **Playwright** + **axe-core** for browser and accessibility tests
- **GitHub Actions** CI, deployable on **Vercel** or with **Docker**

## How it works

```
Browser ──► Next.js server ──► YouTube Data API (search, video details, playlists)
   │             │
   │             └─ cached for an hour ("use cache: remote"), rate-limited per visitor
   │
   └──► YouTube player (youtube-nocookie.com), wrapped in Plainplay's own overlays
```

- **Saving quota.** By default YouTube allows [100 searches a day](https://developers.google.com/youtube/v3/determine_quota_cost) for the whole site, and 10,000 units a day for everything else, where video details cost 1 unit. So search results are cached for about an hour and limited to 30 searches per visitor every 10 minutes, and playlist pages have a limit of their own. If the API is down or out of quota, a video still plays: details fall back to YouTube's oEmbed endpoint, which needs no quota.
- **Clear errors.** Quota exhaustion, a missing or wrong key, private or deleted videos, videos that can't be embedded and a blocked player script each get their own message and next step.
- **Loaders everywhere.** Skeleton results and a skeleton player while pages stream in, a thin progress bar on every navigation, a spinner until the player is ready, and a busy state on "Load more".
- **Security.** Strict Content-Security-Policy (only YouTube's player can be framed), `X-Frame-Options: DENY`, HSTS, no `X-Powered-By`, and safe links (`noopener noreferrer nofollow ugc`) in descriptions.
- **Accessibility.** Keyboard shortcut `/` to search, skip link, visible focus rings, screen-reader labels for durations, `prefers-reduced-motion` support, and axe checks in all three themes.

## Run it locally

Requirements: Node.js 20.9 or newer.

```bash
git clone https://github.com/Shahryartariq/plainplay.git
cd plainplay
npm install
cp .env.example .env.local   # add your YOUTUBE_API_KEY
npm run dev                  # http://localhost:3000
```

Without a key, development uses built-in sample data, so you can try the whole interface straight away.

### Environment variables

| Name | Required | What it does |
| --- | --- | --- |
| `YOUTUBE_API_KEY` | Yes, in production | YouTube Data API v3 key. Restrict it to that API; don't add a website restriction, because only the server uses it. |
| `SITE_URL` | Recommended | Public address, used for the sitemap and social previews. Read when the site is built. On Vercel, the project's own address is used if this is empty. |
| `SEARCH_RATE_LIMIT` | No | Searches per visitor every 10 minutes (default 30). Playlist pages get four times as many. |
| `PLAINPLAY_SAMPLE_DATA` | No | `1` uses sample data instead of YouTube (used by the tests). |

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` / `npm run typecheck` | ESLint and TypeScript |
| `npm test` | 105 unit tests (link parsing, durations, API mapping, saved data, limits and error handling) |
| `npm run test:e2e` | 174 browser tests: 75 on desktop, the same 75 on a phone, and 24 for the API and a missing key, with axe accessibility checks |
| `node scripts/screenshots.mjs` | Re-render the README screenshots (server running on port 3100) |

The browser tests replace YouTube's player with a small fake, so they run offline and can pause, end or break the player on demand. A second set runs the real API code against a local stand-in for YouTube (`e2e/mock`), including used-up quota, a wrong key and outages. No test calls YouTube.

The tests start their own servers on ports 3100 to 3103. If something else uses those, pick another first port with `E2E_PORT=3170`. `E2E_REUSE=1` tests servers that are already running instead.

[AUDIT.md](AUDIT.md) lists what was checked and fixed in December 2026, what was left, and ideas for later.

## Deploy

**Vercel:** import the repo, add `YOUTUBE_API_KEY` and `SITE_URL`, and deploy. No other setup is needed.

**Docker:**

```bash
docker build -t plainplay --build-arg SITE_URL=https://your-address.example .
docker run -p 3000:3000 -e YOUTUBE_API_KEY=your-key plainplay
```

## Limits

- YouTube's player is an iframe, so a few things inside it are out of reach. Creator "end screen" cards in the last seconds of a video, and the video's own title bar, are drawn by YouTube.
- Channel pages aren't supported. Browsing a channel is where the rabbit hole starts.
- Playlists longer than 500 videos show the first 500.

## Privacy

No accounts, analytics or ads. Settings, watch positions and finished videos stay in your browser. Read the [privacy page](https://plainplay.vercel.app/privacy).

## License

[MIT](LICENSE)

---

Built by [Muhammad Shehryar](https://github.com/Shahryartariq). Plainplay is not affiliated with YouTube or Google.
