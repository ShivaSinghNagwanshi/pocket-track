# PocketTrack

A mobile-first student pocket money and multi-account expense tracker for **UPI** and **Cash** balances, backed by **Neon Serverless Postgres**, **Resend** email OTP verification, and an installable **Progressive Web App (PWA)** shell deployed on **Vercel**.

---

## Core Capabilities

- **Dual Wallet Tracking (UPI & Cash)**: Separate live balances for digital UPI payments and physical cash, plus total pocket money received, total spent, and remaining allowance.
- **Internal Account Transfers**: Move funds between UPI and Cash (such as ATM withdrawals) without distorting total income or expense metrics.
- **Resend Email OTP Authentication**:
  - Account signup and passwordless sign-in verified via 6-digit email OTP codes delivered through [Resend](https://resend.com).
  - OTPs are hashed with SHA-256 + per-code random salt, expire after 10 minutes, enforce a 30-second resend cooldown, and lock after 5 failed attempts.
  - Strictly user-scoped API routes protected by JWT (`Authorization: Bearer <token>`).
- **Neon Serverless Postgres Persistence**:
  - Relational schema (`users`, `transactions`, `otp_codes`) with foreign keys and query indexes in [db/schema.sql](db/schema.sql).
  - Automatic idempotent schema initialization on startup via [db/index.js](db/index.js), with a local in-memory demo fallback when `DATABASE_URL` is unset.
- **Mobile-First Responsive UI & PWA**:
  - Fixed bottom navigation bar on mobile (`<640px`) with safe-area padding (`env(safe-area-inset-bottom)`) and `44x44px` minimum tap targets, reflowing to a top navigation bar on tablet and desktop.
  - Light and dark themes, interactive Chart.js category analytics, CSV passbook export, and offline-capable service worker ([public/sw.js](public/sw.js)).

---

## Architecture & Project Layout

```text
pocket-track/
├── api/
│   └── index.js            # Vercel serverless entry point exporting Express app
├── db/
│   ├── index.js            # Neon Serverless Postgres pool, query helper, ensureSchema()
│   └── schema.sql          # PostgreSQL tables (users, transactions, otp_codes) & indexes
├── services/
│   ├── email.js            # Resend email sender (with console fallback in local dev)
│   └── otpStore.js         # 6-digit OTP generation, hashing, cooldown & verification
├── public/
│   ├── index.html          # Mobile-first SPA shell (Home, Record, Transfer, Analytics, Passbook, Settings)
│   ├── style.css           # Design tokens, light/dark themes, responsive layout, motion rules
│   ├── app.js              # Client controller, OTP modal flow, animated counters, charts
│   ├── manifest.json       # PWA manifest
│   └── sw.js               # Service worker caching shell & static assets
├── server.js               # Express API server & static host
├── vercel.json             # Vercel routing (/api/* -> api/index.js, /* -> public/*)
├── .env.example            # Environment variable template
└── package.json            # Node.js dependencies and scripts
```

> **Note:** An earlier Python/Flask prototype ([app.py](app.py) and [requirements.txt](requirements.txt)) remains in the repository for reference; the active production application runs on Node.js/Express via [server.js](server.js) and [api/index.js](api/index.js).

---

## Local Development

### 1. Prerequisites

- **Node.js** v18+ (tested on Node v24) and **npm**
- A **Neon** PostgreSQL database (optional for local testing; the server falls back to in-memory storage if `DATABASE_URL` is omitted)
- A **Resend** API key (optional for local testing; OTP codes print to the server terminal when `RESEND_API_KEY` is omitted)

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Copy [.env.example](.env.example) to `.env` and fill in your values:

```env
PORT=5000
DATABASE_URL=postgresql://<user>:<password>@<host>.neon.tech/<dbname>?sslmode=require
JWT_SECRET=replace_with_a_long_random_secret_string
RESEND_API_KEY=re_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx
RESEND_FROM_EMAIL=PocketTrack <onboarding@resend.dev>
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No (default `5000`) | Local Express server port |
| `DATABASE_URL` | For persistence | Neon Postgres connection string; tables are created automatically on first request |
| `JWT_SECRET` | Yes in production | Secret key used to sign and verify 30-day session JWTs |
| `RESEND_API_KEY` | For live email | Resend API key for sending 6-digit verification codes |
| `RESEND_FROM_EMAIL` | No | Verified sender address in Resend (defaults to `PocketTrack <onboarding@resend.dev>`) |

### 4. Start the Server

```bash
# Production mode
npm start

# Development mode with auto-reload
npm run dev
```

Open `http://localhost:5000` in your browser.

---

## API Overview

All transaction endpoints require a valid `Authorization: Bearer <token>` header.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/status` | Reports active storage engine (`Neon Postgres` or `Local Demo Mode`) |
| `POST` | `/api/auth/request-otp` | Sends a 6-digit OTP (`purpose`: `signup` or `login`); also aliased at `/api/auth/send-otp` |
| `POST` | `/api/auth/verify-otp` | Validates a 6-digit OTP before account creation |
| `POST` | `/api/auth/signup` | Verifies signup OTP, hashes password with bcrypt, creates user, returns JWT |
| `POST` | `/api/auth/login` | Authenticates with `{ email, password }` or `{ email, otp }`, returns JWT |
| `GET` | `/api/auth/me` | Returns the authenticated user profile |
| `PUT` | `/api/auth/profile` | Updates user display name and default currency symbol |
| `GET` | `/api/transactions` | Lists user-scoped transactions (filterable by `account`, `type`, `category`) + live summary |
| `POST` | `/api/transactions` | Creates an `income` or `expense` transaction and returns updated balances |
| `POST` | `/api/transactions/transfer` | Transfers an amount between `UPI` and `Cash` without affecting total pocket money or spend |
| `DELETE` | `/api/transactions/:id` | Deletes a transaction owned by the authenticated user |

---

## Deploying to Vercel

1. Push your repository to GitHub.
2. Import the repository in [Vercel](https://vercel.com). Routing is pre-configured in [vercel.json](vercel.json).
3. Add `DATABASE_URL`, `JWT_SECRET`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL` in **Project Settings > Environment Variables**.
4. Deploy. On the first API request, [db/index.js](db/index.js) initializes the schema from [db/schema.sql](db/schema.sql) automatically.
