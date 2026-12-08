# Cloudflare D1 Worker & Hosting Guide

Deploy the built React SPA (`./dist`) and the Cloudflare Worker API (`cloudflare-worker/worker.ts`) together with native Cloudflare D1 (`env.DB`) bindings.

## Option 1: Full-Stack Cloudflare Deploy (Recommended — `./dist` + `/api/*` via root `wrangler.toml`)

1. Install dependencies and build the frontend bundle:
   ```bash
   npm install
   npm run build
   ```
   This outputs `./dist` (including pre-rendered OpenGraph metadata pages under `dist/watch/` and `dist/share/`).

2. Create the D1 database and apply the schema:
   ```bash
   npx wrangler d1 create diziurdu-db
   # Paste the returned database_id into both /wrangler.toml and /cloudflare-worker/wrangler.toml
   npx wrangler d1 execute diziurdu-db --remote --file=./cloudflare-worker/schema.sql
   ```

3. Set optional secrets on the Worker:
   ```bash
   # Required for real email delivery on /api/auth/otp/send (optional if unused):
   npx wrangler secret put RESEND_API_KEY
   ```

4. Deploy the frontend assets and Worker API together from the project root:
   ```bash
   npx wrangler deploy
   ```
   The root `wrangler.toml` serves `./dist` with `not_found_handling = "single-page-application"` and routes all `/api/*` requests first to `cloudflare-worker/worker.ts`.

---

## Option 2: Standalone API Worker + Node/Express Server

If hosting the Express server (`server.ts`) separately:
- **Development:** `npm run dev` (runs `tsx server.ts` on port 3000 with Vite middleware)
- **Production:** `npm run build && npm start` (runs `node server.ts`; requires Node.js 22.6+ native TypeScript support, or `npx tsx server.ts` on Node 20)

To proxy `/api/*` from Express to a standalone API Worker deployed from `cloudflare-worker/`:
```bash
npx wrangler deploy --config cloudflare-worker/wrangler.toml
```
Then set `CLOUDFLARE_WORKER_URL="https://diziurdu-api-worker.<your-subdomain>.workers.dev"` in your server environment. Alternatively, omit `CLOUDFLARE_WORKER_URL` and set `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_API_TOKEN` for Express's built-in D1 REST client.

---

## Supported Worker & Express `/api/*` Endpoints

- **Public:**
  - `GET /api/health`
  - `GET /api/catalog` (`?version=<n>` returns `304` if unchanged)
  - `GET /api/top10`
  - `GET /api/auth/username-check?username=<handle>`
  - `POST /api/auth/otp/send` (`purpose: "signup" | "pin_reset"`, requires auth for `"pin_reset"`)
  - `POST /api/auth/otp/verify`
  - `POST /api/tv-pair/create` (IP rate-limited)
  - `GET /api/tv-pair/status?code=<code>&secret=<secret>`
  - `POST /api/tv-pair/logout`
- **Authenticated (Firebase ID Token or `tvsess_...` TV session token):**
  - `GET /api/user/state`
  - `POST /api/user/sync`
  - `POST /api/user/merge`
  - `POST /api/user/username`
  - `POST /api/user/pin/set`
  - `POST /api/user/pin/verify`
  - `POST /api/user/pin/disable`
  - `POST /api/user/pin/reset` (requires direct Firebase re-authentication within 5 minutes)
  - `DELETE /api/user/watchlist`
  - `DELETE /api/user/history`
  - `DELETE /api/user/history/:showId`
  - `POST /api/tv-pair/approve` (browser Firebase auth only)
  - `DELETE /api/user/account` (browser Firebase auth only)
  - `PUT /api/admin/catalog/:slice` (admin Firebase auth only)
