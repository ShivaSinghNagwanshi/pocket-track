# PocketTrack Codebase & Security Audit

**Branch:** `chore/audit-and-security`  
**Scope:** Backend ([server.js](server.js), [api/index.js](api/index.js), [models/](models/)), Legacy Flask App ([app.py](app.py), [templates/index.html](templates/index.html)), Frontend ([public/index.html](public/index.html), [public/style.css](public/style.css), [public/app.js](public/app.js)), and PWA/Config ([.env.example](.env.example), [public/manifest.json](public/manifest.json), [public/sw.js](public/sw.js)).

---

## 1. Critical Security Flaws ([server.js](server.js))

| Severity | Finding | Location | Risk & Impact | Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **CRITICAL** | **Unauthenticated Auto-Login Exposing Real User Account** | [server.js](server.js#L203-L236) (`POST /api/auth/auto-login`) & [public/app.js](public/app.js#L270-L277) | Any unauthenticated caller can `POST /api/auth/auto-login` and receive a valid 30-day JWT for `princeshrivastva12@gmail.com` (or the first user in the DB), exposing real PII and full read/write/delete access to that account's financial records. If no user exists, it creates one with hardcoded password `password123` and claims all orphaned transactions (`userId: null`). | Remove `/api/auth/auto-login` completely. Require explicit authentication (`requireAuth`) on all user data endpoints. |
| **CRITICAL** | **Unauthenticated Data Access via `getActiveOrDefaultUserId`** | [server.js](server.js#L112-L119), [L378](server.js#L378), [L432](server.js#L432), [L482](server.js#L482), [L533](server.js#L533) | Transaction routes (`GET`, `POST`, `POST /transfer`, `DELETE`) use `optionalAuth` and fall back to `getActiveOrDefaultUserId(req)`, which returns `princeshrivastva12@gmail.com`'s `_id` (or the first user in DB) when `req.user` is missing. Unauthenticated requests can read, create, transfer, and delete a real user's transactions. | Replace `optionalAuth` with `requireAuth` on all `/api/transactions*` routes and remove `getActiveOrDefaultUserId`. Scope all queries strictly to `req.user.id`. |
| **HIGH** | **Hardcoded `JWT_SECRET` Fallback** | [server.js](server.js#L15) | `process.env.JWT_SECRET \|\| 'pockettrack_super_secure_jwt_secret_student_2026'` allows anyone reading the source code to forge valid JWTs for any `userId` whenever `JWT_SECRET` is unset. | Fail fast at startup if `process.env.JWT_SECRET` is missing or weak; never ship a default secret. |
| **HIGH** | **Missing Rate Limiting** | [server.js](server.js#L18-L20), [L239-L322](server.js#L239-L322) | Auth endpoints (`/api/auth/login`, `/api/auth/signup`) and API routes have no rate limiting, enabling credential stuffing, brute-force password guessing, and account enumeration (login returns distinct errors for `"No account found"` vs `"Incorrect password"`). | Add `express-rate-limit` (strict limits on `/api/auth/*`, general limits on `/api/*`) and return generic auth failure messages. |
| **MEDIUM** | **Open CORS Policy** | [server.js](server.js#L18) | `app.use(cors())` allows arbitrary origins to make cross-origin requests against the API. | Restrict `cors({ origin: process.env.ALLOWED_ORIGINS?.split(',') \|\| ... })` to trusted frontend origins. |
| **MEDIUM** | **Verbose Error Leakage & Missing Security Headers** | [server.js](server.js#L234), [L280](server.js#L280), [L320](server.js#L320), [L427](server.js#L427) | Raw `err.message` is returned in HTTP 500 responses, and `helmet` is not configured. | Add `helmet()` middleware and return generic error messages in production. |

---

## 2. Database Architecture Findings

### Current State
- **Primary Backend ([server.js](server.js)):** Uses `mongoose` (`^8.3.1`) connected to MongoDB Atlas (`MONGODB_URI`), with two schemas: [models/User.js](models/User.js) and [models/Transaction.js](models/Transaction.js). Falls back to an in-memory `localDemoStore` array ([server.js](server.js#L122-L149)) when disconnected, which is non-persistent and shared across all requests in serverless environments.
- **Duplicate Legacy Flask Stack:** [app.py](app.py) (470 lines), [requirements.txt](requirements.txt), and [templates/index.html](templates/index.html) (839 lines, duplicating [public/index.html](public/index.html)) implement a separate Python/Flask + PyMongo/SQLite backend that is unused by [vercel.json](vercel.json) (which routes `/api/(.*)` to [api/index.js](api/index.js)).

### Neon Postgres Migration Plan
1. **Provision & Connect:** Replace `mongoose` with `@neondatabase/serverless` (or `pg` with pooled `DATABASE_URL` in `.env`). Remove `MONGODB_URI` and MongoDB Atlas references across config, PWA manifest, and UI copy.
2. **Relational Schema Design:**
   - `users`: `id UUID PRIMARY KEY`, `name TEXT NOT NULL`, `email TEXT UNIQUE NOT NULL`, `password_hash TEXT NOT NULL`, `default_currency TEXT DEFAULT '₹'`, `email_verified BOOLEAN DEFAULT FALSE`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
   - `otp_codes`: `id UUID PRIMARY KEY`, `user_id UUID REFERENCES users(id) ON DELETE CASCADE` (or keyed by `email`), `code_hash TEXT NOT NULL`, `purpose TEXT NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `attempts INT DEFAULT 0`, `created_at TIMESTAMPTZ`.
   - `transactions`: `id UUID PRIMARY KEY`, `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `title TEXT NOT NULL`, `amount NUMERIC(12,2) NOT NULL CHECK (amount > 0)`, `type TEXT NOT NULL CHECK (type IN ('expense','income','transfer'))`, `account TEXT`, `from_account TEXT`, `to_account TEXT`, `category TEXT NOT NULL`, `date TIMESTAMPTZ NOT NULL`, `notes TEXT DEFAULT ''`, `created_at TIMESTAMPTZ`.
   - Indexes on `transactions(user_id, date DESC)` and `otp_codes(email, expires_at)`.
3. **Cleanup Legacy Artifacts:** Deprecate or remove [app.py](app.py), [requirements.txt](requirements.txt), and [templates/index.html](templates/index.html) once the Node + Neon Postgres backend is verified, eliminating dual-stack drift.

---

## 3. Authentication & Verification Findings

- **No Email Verification:** [server.js](server.js#L239-L282) (`POST /api/auth/signup`) immediately issues a 30-day JWT without verifying that the user owns the email address.
- **No OTP / Passwordless or 2FA Flow:** There is no one-time passcode (OTP) generation, hashing, expiration, attempt throttling, or transactional email delivery (e.g., via Resend using `RESEND_API_KEY` and `RESEND_FROM_EMAIL`).
- **Missing Account Isolation & Session Hygiene:** Because `pt_jwt_token` is stored in `localStorage` ([public/app.js](public/app.js#L97)) and auto-login overwrites/seeds sessions, multi-user isolation is broken on shared devices.
- **Recommended Auth Flow:**
  1. Require email verification via 6-digit time-limited OTP (hashed in `otp_codes`, 10-minute TTL, max 5 attempts) sent through Resend.
  2. Support OTP-based login/verification and/or password + verified email, with strict rate limiting on OTP request and verification endpoints.
  3. Require `requireAuth` on all `/api/transactions*` and `/api/auth/me` / `/api/auth/profile` routes.

---

## 4. UI/UX & Mobile-First Findings (`antislop-ui`)

| Category | Finding | Location | Details |
| :--- | :--- | :--- | :--- |
| **AI-Slop Palette** | **Purple-Indigo Gradients** | [public/index.html](public/index.html#L91), [L96](public/index.html#L96), [public/style.css](public/style.css#L81), [L218](public/style.css#L218) | Heavy reliance on `from-brand-600 via-indigo-500 to-purple-600` gradients in logo, brand wordmark, active nav tabs, and card accents. |
| **Glassmorphism Overload** | **Excessive `backdrop-blur` & Translucent Surfaces** | [public/index.html](public/index.html#L86), [L199](public/index.html#L199), [public/style.css](public/style.css#L129-L150) | `.glass-panel` applies `backdrop-filter: blur(16px/20px)` and specular inset highlights across all dashboard cards, hurting mobile GPU/scroll performance and visual hierarchy. |
| **Glow Spam** | **Colored Box-Shadow Glows** | [public/index.html](public/index.html#L68-L73), [public/style.css](public/style.css#L155-L257) | `glow-indigo`, `glow-sky`, `glow-emerald`, `glow-rose`, and `.card-glow-*` classes add colored neon glows and `translateY(-3px)` hover lifts on every card. |
| **Decorative Animation** | **Pulsing Status Dots** | [public/index.html](public/index.html#L108), [public/style.css](public/style.css#L287-L294) | `.live-indicator` runs an infinite `pulse-subtle` scale/opacity animation on `#cloudStatusDot`. |
| **Navigation & Layout** | **Desktop-First Overflowing Top Nav** | [public/index.html](public/index.html#L134-L163) | Six navigation tabs are crammed into a horizontally scrolling top bar (`overflow-x-auto`) on mobile, while `.mobile-nav-btn` / `#mobileNav` referenced in [public/style.css](public/style.css#L91-L103), [L455](public/style.css#L455) are missing from the HTML. |
| **Hardcoded PII in UI** | **Hardcoded User Name & Email** | [public/index.html](public/index.html#L121), [L171](public/index.html#L171), [L647-L648](public/index.html#L647-L648), [public/app.js](public/app.js#L435-L436) | `"Prince"`, `"Prince Shrivastva"`, and `"princeshrivastva12@gmail.com"` are hardcoded directly in HTML and JS fallbacks, alongside `"MongoDB Atlas"` status text. |
| **Touch Accessibility** | **Missing 44px Minimum Tap Targets** | [public/index.html](public/index.html#L107-L160) | Header icon buttons (`w-8 h-8` = 32px), nav tabs (`py-1.5`), and filter pills (`py-1`) fall below the 44×44px minimum touch target for mobile usability. |
| **Motion Accessibility** | **Missing `prefers-reduced-motion`** | [public/style.css](public/style.css#L63-L75), [L292-L294](public/style.css#L292-L294), [L368-L420](public/style.css#L368-L420) | No `@media (prefers-reduced-motion: reduce)` rule disables `viewFadeIn`, `pulse-subtle`, `shimmer`, `modalContentPop`, or `toastSlideIn`. |
