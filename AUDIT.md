# PocketTrack Technical Review & Upgrade Notes

**Scope:** [server.js](server.js), [api/index.js](api/index.js), [public/index.html](public/index.html), [public/style.css](public/style.css), [public/app.js](public/app.js), [.env.example](.env.example), [public/manifest.json](public/manifest.json), and [public/sw.js](public/sw.js).

---

## 1. Authentication & Route Security

- **Remove Guest Auto-Login & Default Account Fallback:** Previously, `POST /api/auth/auto-login` and `getActiveOrDefaultUserId` in [server.js](server.js) allowed unauthenticated requests to fall back to a default user record. Removing auto-login and requiring `requireAuth` on `/api/transactions*` ensures every user's ledger is strictly isolated by JWT `req.user.id`.
- **Add Email OTP Verification (Resend):** Adding 6-digit OTP verification via [Resend](https://resend.com) (`POST /api/auth/request-otp`, `POST /api/auth/verify-otp`) ensures email ownership on signup and enables passwordless OTP sign-in, backed by SHA-256 salted hashes, 10-minute expiration, a 30-second cooldown, and a 5-attempt cap.
- **Environment Secrets:** Avoid relying on fallback secrets in production (`JWT_SECRET` should be set explicitly in Vercel / `.env`, and no database credentials should appear in documentation).

---

## 2. Database & Serverless Architecture

- **MongoDB to Neon Serverless Postgres:** Migrating from `mongoose` to `@neondatabase/serverless` eliminates cold-start connection overhead on Vercel and introduces relational integrity (`users`, `transactions`, and `otp_codes` with foreign-key cascades and indexes in [db/schema.sql](db/schema.sql)).
- **Legacy Flask Prototype:** An earlier Python/Flask prototype ([app.py](app.py), [requirements.txt](requirements.txt)) remains in the repository alongside [server.js](server.js); [vercel.json](vercel.json) routes production traffic exclusively to the Node/Express entry point ([api/index.js](api/index.js)).

---

## 3. Mobile-First UI & Accessibility Improvements

- **Navigation Reflow:** Replacing the horizontally scrolling top tab bar on small viewports with a fixed mobile bottom navigation bar (`<640px`) and safe-area insets (`env(safe-area-inset-bottom)`) makes single-handed mobile navigation comfortable while keeping the top bar clean on tablet and desktop.
- **Touch Targets & Contrast:** Ensuring buttons, tabs, and controls meet a `44x44px` minimum tap target, replacing hardcoded placeholder user info with dynamic session state, and adding `prefers-reduced-motion: reduce` support improves both usability and accessibility.
- **UI Polish:** Moving to a focused ledger palette (warm paper / obsidian surfaces with a single teal accent and tabular monospace figures) and replacing heavy blur/shadow layers improves mobile scroll performance and readability.
