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
- `npm run test:e2e`: browser tests (Playwright)

Other scripts are in `package.json`.

## Rules

- Never commit to `main`. Work on a branch and open a pull request.
- Before opening a pull request, run `npm run lint`, `npm run typecheck` and `npm test`. CI runs on every pull request.
- Write commit messages and pull request titles as one plain sentence that says what changed.
- Never commit secrets or `.env` files. A new environment variable also goes in `.env.example`, with no real value.
- The product promise is what is left out. Do not add a home feed, recommended videos, comments or Shorts.
- When behaviour or setup changes, update `README.md` in the same pull request.
