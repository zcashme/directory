# zcash.me - Agent Reference

## What is zcash.me?
A privacy-focused identity and payments platform built on Zcash.
One Next.js app serving multiple sub-apps via subdomain routing (`proxy.ts`).
Hosted on Vercel.

## Shared Layout
`app/layout.tsx` wraps every page with:
- **ProfileHeader** — top nav bar, shows total profile count
- **FloatingSidebarMenu** — sidebar navigation across sub-apps
- **Footer** — social links (X, Discord, GitHub), Terms, Privacy

## User-Facing Pages

### zcash.me — Homepage [live]
The directory. Featured profiles, search by name/city, and a "Join" button
to create a profile (username, Zcash address, links, bio, photo, city).

### zcash.me/:username — Profile Page [live]
A user's public profile. Display name, bio, avatar, verified links, Zcash
address, and a payment composer to send them ZEC. Supports cross-chain
swaps (send ETH/BTC/etc, recipient gets ZEC).

### swap.zcash.me — Swap App [live]
Standalone swap tool (OneClick/Defuse SDK). Swap any supported token into
ZEC to a deposit address. Can be pre-filled via `?depositAddress=`.

### blog.zcash.me — Blog [live]
Markdown-driven blog. Posts at blog.zcash.me/:slug.

### status.zcash.me — Status Page [live]
Service health dashboard. Polls internal `/api/health`.
Shows per-service latency and an overall status banner. Links out to external
OpenStatus monitoring.

### thread.zcash.me — Discussion Board [WIP]
Public message board. Page exists but is a stub (no data fetching yet).

### donate.zcash.me — Donate [stub, not built]
Registered in `proxy.ts` but has no page yet.

## How Subdomain Routing Works
`proxy.ts` rewrites subdomains to internal `/app` paths.
Aliases redirect automatically (`swaps` → `swap`). The retired leaderboard hosts
(`leader`, `leaders`) return 404.
Direct access to internal paths like `/swap-app` without the subdomain returns 404.

## Codebase Structure
```
/app   → Next.js pages and API routes (one folder per sub-app)
/lib   → Shared business logic, server actions, types
/ui    → Shared React components by feature
```

All sub-apps share `/lib` and `/ui`. Public wallet API docs: `docs/wallet-api.md`.

## Rules
Constraints that are not obvious from reading one file. Do not break them.

- **Verification memo format is fixed.** `DO NOT MODIFY:{zvs/{session_id},{user_address}}`
  (`lib/verification/session.ts`). 16-digit session ID for standard verification (minimum
  0.002 ZEC); 48-digit session ID for the zero-fee OTP on ZNS-backed profiles. The OTP is
  HMAC-SHA256 over the session ID followed by the address, keyed with `ZVS_SECRET_SEED`, reduced
  to 6 digits (`lib/verification/otp.ts`). The server is stateless and re-derives it on every call.
- **OTP attempt limit is client-side only.** 5 tries in React state
  (`ui/verification/ProfileVerification.tsx`), reset by generating a new QR. It is a UX
  guardrail, not a security control.
- **Social link verification only flips `is_verified`.** OAuth proves control of one social
  account; it does not authorize profile edits. `ui/links/verifyLink.ts` must bind the proof to
  the exact existing `zcasher_links` row chosen before the redirect, and may only change
  `is_verified`/`verified_at` on it. Never insert a link, re-point or rename one, or touch the
  profile or avatar. `sessionStorage` is untrusted; the database row is authoritative.
- **Avatars live only in Supabase storage** at `avatars/{profileId}_zmp.png` (bucket `zcashme`,
  `lib/profile/avatarStorage.ts`). `profile_image_url` is never an external URL; OAuth avatars
  are downloaded and re-uploaded.
- **Profile links must be HTTPS.** Localhost, IP addresses and link shorteners are rejected
  (`lib/profile/urlValidation.ts`).
- **Addresses can be shared.** Multiple profiles and ZNS names may use the same Zcash address;
  signup never rejects an address because another profile uses it.
- **Top-level routes shadow usernames.** `zcash.me/:username` is `app/[slug]`, so any new
  folder in `/app` makes that username unreachable.

## Tech Stack
- Next.js 16 (App Router) + React 19 + TypeScript 5.9
- Supabase (PostgreSQL) · Vercel hosting
- Zustand + React Query · TailwindCSS 4 + Framer Motion
