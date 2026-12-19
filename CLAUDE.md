# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Site for **AI-Dialogos** (ai-dialogos.com), a podcast and essay series on AI for leaders; it also presents the **AI Essentials for Leaders** book series (De Gruyter Brill). The homepage leads with AI-Dialogos, with the book series as a secondary section. Astro 7 in SSR (`output: 'server'`) deployed to Netlify, with a small admin surface backed by Neon Postgres. Most pages are `prerender: true`; dynamic surface is the guests list, the admin pages, and a few API routes.

## Commands

```bash
npm run dev           # Runs `netlify dev` — use this, not astro dev. Clerk middleware + API routes depend on the Netlify runtime.
npm run dev:astro     # Plain `astro dev` fallback (auth/serverless behavior won't match prod).
npm run build         # astro build (postbuild runs Pagefind on dist/)
npm run preview       # astro preview

npm run db:generate   # drizzle-kit generate — produce a migration from schema changes
npm run db:migrate    # drizzle-kit migrate — apply migrations
npm run db:push       # drizzle-kit push — sync schema without a migration (dev only)
npm run db:studio     # drizzle-kit studio
```

No linter and no test runner are wired up (`npm run lint` is a placeholder). Don't claim either ran.

Path alias: `@/*` → `src/*` (tsconfig strict).

## Required environment

`.env` is gitignored. Local dev and Netlify both need:

- `DATABASE_URL` — Neon Postgres connection string (pooled URL).
- `PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` — Clerk auth.
- `ADMIN_USER_ID` — single Clerk user id allowed to hit admin routes / mutating APIs.
- `NETLIFY_BUILD_HOOK_URL` — Netlify build hook, used by the admin "Rebuild now" button (`POST /api/rebuild`). Also stored as a GitHub Actions secret for the daily scheduled rebuild.
- Optional: `SUBSTACK_RSS_URL`, `PLAUSIBLE_DOMAIN`, `YOUTUBE_API_KEY` (Google Cloud key with YouTube Data API v3 enabled; powers the auto YouTube count on `/admin/stats` — without it YouTube becomes manual entry — and is the primary source for homepage episodes at build time, so it must be available to Netlify builds).

## Architecture

### Rendering model
- `astro.config.mjs` sets `output: 'server'` with the Netlify adapter. Public marketing pages are marked `prerender: true` individually; anything that reads the DB or `Astro.locals.auth()` runs at request time.
- React islands are mounted explicitly: `client:load` for nav/theming, `client:only="react"` for Clerk's `UserButton` (Clerk components must not SSR).
- Tailwind 3 runs through `postcss.config.js` (the `@astrojs/tailwind` integration does not support Astro 7) — base styles live in `src/styles/global.css`. Theming is CSS-variable-driven with four themes (`dark | light | emerald | ocean`) selected via `data-theme` on the root.

### Auth (Clerk)
- `src/middleware.ts` is just `clerkMiddleware()` — **required**, without it `Astro.locals.auth()` is undefined on Netlify.
- Admin gate pattern (used in `src/pages/admin/*.astro` and every mutating API route): compare `locals.auth().userId` against `import.meta.env.ADMIN_USER_ID`. There's no role system — it's literally one user id.
- Read-only API routes (e.g. `GET /api/guests`) are intentionally public. Exception: `GET /api/audience` is admin-only (private numbers).

### Data layer
- Drizzle ORM over Neon Postgres. Schema in `src/db/schema.ts`, client in `src/db/index.ts`, migrations in `drizzle/`.
- `guests`: display order is automatic, computed in `getGuests()` (`src/utils/guests.ts`): upcoming guests (null `episode_title`, shown as "Coming soon") first, newest added first; then by the episode number parsed from the title (`#5: …` / `# 5: …`), newest first; ties by name. The legacy `position` column is still in the table but unused — there is no manual reordering.
- `audience_snapshots`: one subscriber/follower count per platform (`youtube | substack | spotify | apple`) per day, unique on (`platform`, `recorded_on`) so re-entry overwrites. Read/write via `src/utils/audience.ts`; surfaced on `/admin/stats`. YouTube is recorded from the Data API each time the page loads (rounded to 3 sig figs by YouTube); Substack, Spotify for Creators and Apple Podcasts Connect have no public count API, so those are typed in. `GET /api/audience` is admin-only, unlike `GET /api/guests`.
- Read paths go through `src/utils/guests.ts` — `getGuests()` deliberately excludes the binary `headshot` column and returns `hasHeadshot: boolean` instead. **Don't reintroduce inline base64 in list queries** — that's what caused the ~1.4 MB HTML payload the May 2026 cleanup fixed.

### Headshots
- Uploaded as base64 `data:` URLs into the `headshot` column (admin form is multipart; encoding happens in the POST/PUT handlers).
- Served as binary via `GET /api/headshots/[id]` with `Cache-Control: public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800` so Netlify's edge caches them. Cache key is the guest id; admin edits propagate within `max-age`.
- Public guests page references `<img src="/api/headshots/{id}" loading="lazy">`.

### External feeds (Substack essays)
- `src/utils/substack.ts` fetches the Substack RSS feed (`https://aidialogos.substack.com/feed`) at **build time** with an in-process memo, powering the `/substack` essays list and the homepage "Latest Essays" cards. If the live fetch fails or returns empty, it falls back to the JSON snapshot in `src/data/substack-cache.json`.
- **The podcast is not hosted on-site**, but the homepage lists episodes. `src/utils/youtube.ts` loads playlist `PL2QoJOg_E8XBA9C_6uvNcUSOhQ2VEq9pn` at build time with the same memo + fallback pattern: YouTube Data API `playlistItems` first (needs `YOUTUBE_API_KEY`), then the playlist RSS feed (`https://www.youtube.com/feeds/videos.xml?playlist_id=…`, which intermittently returns 404/500), then the snapshot in `src/data/youtube-cache.json` (refreshed by hand, so it goes stale). Episodes are sorted newest first; the homepage (`src/pages/index.astro`) features the newest one in a large card under "Latest Episode", lists the next four under "More Episodes", and puts the rest behind a "Show more" toggle. Episode cards link out to YouTube watch URLs; publishing flow is Substack → routes video to YouTube and audio to Spotify/Apple.
- The Podcast nav menu links straight out to the listening services (Apple Podcasts `id1884134654`, Spotify show `033qQQeIiEKw63qWMdFmPI`, the Substack podcast page) — those URLs are hardcoded in the nav (`src/layouts/Layout.astro`) and duplicated on the homepage (`src/pages/index.astro`). Only `/podcast/guests` lives under `/podcast`; the menu's Hosts item points at the bios section on `/about#hosts`.
- Consequence: **new Substack posts and podcast episodes don't appear until the site rebuilds.** A Netlify build hook is triggered by the admin-only "Rebuild now" button on `/admin` (`POST /api/rebuild`), a daily GitHub Actions cron (`.github/workflows/`), or `gh workflow run scheduled-rebuild.yml --ref main` — a manual trigger is the reliable path, since the YouTube episode is usually not in the playlist yet when Substack publishes. Details in `docs/auto-rebuild-setup.md`.

### Page structure
- Top-level routes: `index`, `about`, `book`, `series`, `substack`, `search`, `podcast/guests`, `volumes/*`, `sign-in`, `admin/*`, `api/*`. (The Podcast nav menu otherwise links out to external listening services; there is no on-site `/podcast` index or episode page.)
- Nav lives in `src/layouts/Layout.astro` (server-side definition passed to the `MainNav` React island).

## Operational notes

- **Keep `CHANGELOG.md` current.** Every time you make a commit, add a matching entry under a `## YYYY-MM-DD` section for today's date at the top of `CHANGELOG.md`, creating that section if it doesn't exist (Keep a Changelog section types: Added / Changed / Fixed / Removed / Security / Docs). There is no `[Unreleased]` section — every push deploys, so entries are dated immediately. Include the changelog edit in the same commit as the change it describes.
- **Don't bypass the admin gate** by loosening the `userId === ADMIN_USER_ID` check — it's the only auth on mutating endpoints.
- Netlify's serverless filesystem is read-only. Past attempts to persist guest data to JSON files or Netlify Blobs both failed in production; Postgres is the only durable path. Don't reach for `writeFileSync` in request handlers.
- `scripts/seed-guests.mjs` and `scripts/resize-headshot.sh` are one-off operational tools, not part of the app runtime.
- `scripts/upsert-guest-bio.mjs` publishes a guest's bio + short bio directly to the DB (by name, case-insensitive; creates the guest if missing). It's the write path used by the `guest-bio` agent (`.claude/agents/guest-bio.md`) — invoked when the user provides a guest name + LinkedIn URL to publish a bio. Bios are plain text only (the page escapes HTML).
- The `interview-prep` skill (`.claude/skills/interview-prep/SKILL.md`, `/interview-prep <name> <linkedin>`) researches an upcoming guest and writes interview questions around three themes it asks the user for before researching. Output is a markdown prep file in `docs/interviews/<guest-slug>.md`; it only reads the DB, never writes. It's a skill rather than an agent because subagents can't pause to ask the user for input.
- The deferred major-version upgrades (Astro 6, Clerk 3, Tailwind 4, etc.) are scoped in `docs/major-version-migration.md`. Read that before starting any of them — it documents specific files that touch each dep.
