@AGENTS.md

# Plainplay

Search and watch YouTube with no feed, no recommendations, no comments and no Shorts. Live: https://plainplay.vercel.app

## Stack

Next.js 16 (App Router), React 19, TypeScript, YouTube Data API, Vitest, Playwright.

Package manager: npm. Node.js: >=20.9 (see `package.json`).

## Commands

- `npm run dev`: start the dev server
- `npm run build`: production build
- `npm run lint`: lint
- `npm run typecheck`: type-check
- `npm test`: unit tests
- `npm run test:e2e`: browser tests (Playwright). They use ports 3100 to 3103; set `E2E_PORT=3170` if those are taken

Other scripts are in `package.json`.

## Rules

- Never commit to `main`. Work on a branch and open a pull request.
- Before opening a pull request, run `npm run lint`, `npm run typecheck` and `npm test`. CI runs on every pull request.
- Write commit messages and pull request titles as one plain sentence that says what changed.
- Never commit secrets or `.env` files. A new environment variable also goes in `.env.example`, with no real value.
- The product promise is what is left out. Do not add a home feed, recommended videos, comments or Shorts.
- Tests never call YouTube. The browser tests use a fake player (`e2e/fixtures.ts`) and a stand-in for the API (`e2e/mock`).
- Never throw inside a `"use cache"` function: production builds hide the message. Return an outcome, as `src/lib/youtube.ts` does.
- Saved browser data goes through `src/lib/local-store.ts`, which checks it when reading.
- When behaviour or setup changes, update `README.md` in the same pull request.
