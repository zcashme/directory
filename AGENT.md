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

## How Subdomain Routing Works
`proxy.ts` rewrites subdomains to internal `/app` paths.
Aliases redirect automatically (`swaps` → `swap`). The retired leaderboard and
status hosts (`leader`, `leaders`, `status`) return 404.
Direct access to internal paths like `/swap-app` without the subdomain returns 404.

## Codebase Structure
```
/app   → Next.js pages and API routes (one folder per sub-app)
/lib   → Shared business logic, server actions, types
/ui    → Shared React components by feature
```

All sub-apps share `/lib` and `/ui`. Public API docs: `app/docs/api/page.tsx`.

## Rules
Constraints that are not obvious from reading one file. Do not break them.

- **Verification memo format is fixed.** `DO NOT MODIFY:{zvs/{session_id},{user_address}}`
  (`lib/verification/session.ts`). 16-digit session ID for standard verification (minimum
  0.002 ZEC); 48-digit session ID for the zero-fee OTP on ZNS-backed profiles. The OTP is
  HMAC-SHA256 over the session ID followed by the address, keyed with `ZVS_SECRET_SEED`, reduced
  to 6 digits (`lib/verification/otp.ts`). The code itself is never stored; the server
  re-derives it on every call.
- **OTP limits are enforced on the server.** `POST /api/profile/verification` is public and does
  both steps: it issues a session ID for a username, then accepts that ID with the code and edits.
  Sessions last 1 hour and work once (`lib/verification/sessionStore.ts`). Every attempt is counted
  before the code is checked: 10 per hour per profile, 100 per day per IP
  (`lib/verification/rateLimit.ts`). Both keep their rows in `zm_auth_state`; if the database
  fails, verification is refused. Never take the profile or address from the caller when
  confirming, never call `saveVerifiedProfile` without these checks, and never export it from a
  `"use server"` file.
- **`auth-service` uses the public APIs.** It finds profiles with `/api/directory` and checks codes
  and saves edits with `/api/profile/verification` (`auth-service/src/zcashme-api.ts`). It keeps the
  session ID on its server. Do not give it its own code check or profile writes.
- **Social link verification only flips `is_verified`.** OAuth proves control of one social
  account; it does not authorize profile edits. `ui/links/verifyLink.ts` must bind the proof to
  the exact existing `zcasher_links` row chosen before the redirect, and may only change
  `is_verified`/`verified_at` on it. Never insert a link, re-point or rename one, or touch the
  profile or avatar. `sessionStorage` is untrusted; the database row is authoritative.
- **Avatars live only in Supabase storage** at `avatars/{profileId}_zmp.png` (bucket `zcashme`,
  `lib/profile/avatarStorage.ts`). `profile_image_url` is never an external URL, and the server
  never downloads an image from an address a caller sends.
- **Profile rules are enforced on the server.** Signup and verified edits share
  `lib/profile/profileRules.ts` (lengths, up to 20 links, HTTPS only, no localhost, IP addresses or
  link shorteners) and `getUsernameError` (`lib/zns/availability.ts`). The forms repeat them only
  to help people. Check everything before writing anything.
- **A verified badge belongs to one URL.** Changing a link's URL removes the badge, and a link's
  platform and label come from its URL (`lib/verification/linkEdits.ts`).
- **Addresses can be shared.** Multiple profiles and ZNS names may use the same Zcash address;
  signup never rejects an address because another profile uses it.
- **Top-level routes shadow usernames.** `zcash.me/:username` is `app/[slug]`, so any new
  folder in `/app` makes that username unreachable.

- **`/api/social` matches verified URLs, never labels.** It returns an address people pay, and
  Discord labels are typed by the user, so matching a label would let anyone claim another
  person's handle. If a handle is verified on profiles with different addresses, it returns 409.
- **Social sign-in proof comes from `identity_data` only.** Users can edit `user_metadata`, so
  `ui/links/verifyLink.ts` must never read a handle from it.

## Tech Stack
- Next.js 16 (App Router) + React 19 + TypeScript 5.9
- Supabase (PostgreSQL) · Vercel hosting
- Zustand + React Query · TailwindCSS 4 + Framer Motion
