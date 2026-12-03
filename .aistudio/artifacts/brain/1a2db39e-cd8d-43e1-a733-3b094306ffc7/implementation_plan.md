# Hybrid Free-Tier Backend Architecture (Firebase Auth + Cloudflare D1 + Local-First Sync)

This plan designs a production-ready, zero-cost backend architecture combining Firebase Authentication for real user identity, Cloudflare D1 for low-write relational persistence and catalog storage, and browser local storage for instant offline-first responsiveness. The entire existing UI remains untouched except for adding a Google Sign-In/Sign-Up button directly beside the existing Login and Sign-Up submit button on the login card.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> The four architecture choices you confirmed govern this design. Please review the summary and setup prerequisites below before approving execution.

- **Confirmed Decision 1 — Dual Cloudflare D1 Connectivity**: Build an Express API proxy for immediate live operation via Cloudflare's D1 REST API (with an automatic local development fallback before secrets are entered), alongside a ready-to-deploy Cloudflare Worker bundle using native D1 bindings and the exact same API contract.
- **Confirmed Decision 2 — Admin Catalog & Settings in Cloudflare D1**: Store shows, movies, feeds, categories, notifications, and platform settings in Cloudflare D1 using versioned payloads and aggressive edge/server/browser caching so daily reads stay minimal.
- **Confirmed Decision 3 — Firebase Email/Password + Google with Account Linking**: Wire the existing Email/Password login, sign-up, and password reset form to real Firebase Authentication, place a Google button directly next to the Login/Sign-Up submit button in the existing card style, use the canonical Firebase UID across all D1 tables, and securely link Email/Password and Google when using the same email.
- **Confirmed Decision 4 — Non-Destructive Per-Episode Guest Merge**: On sign-in, merge guest local watch progress per episode (never overwriting existing cloud records), union likes and watchlist items without duplicates, and retain guest data with automatic retry until the cloud write is verified complete.

> [!NOTE]
> **One-Time External Setup After Approval**:
> 1. **Firebase Provisioning**: During implementation, we will open the Firebase setup prompt to provision Firebase Authentication (Google Sign-In is enabled automatically; you will simply toggle on **Email/Password** in Firebase Console under *Authentication → Sign-in method* so email logins are live).
> 2. **Cloudflare D1 Secrets**: Add `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_API_TOKEN` in your environment secrets to connect live to your Cloudflare D1 free tier (5M reads/day, 100k writes/day, 5 GB storage). Until those secrets are provided, the server automatically runs on a local persistent fallback with the identical API contract.

---

## 1. Overview & Core Concept

- **What It Does**: Transforms the streaming platform from browser-only storage into a real multi-device streaming backend with real user accounts, per-episode watch progress sync, persistent likes and watchlist, real watch-time-driven Top 10 rankings, and shared Admin Panel catalog management—all engineered to operate comfortably inside Firebase and Cloudflare's free tiers.
- **Target Audience / Persona**: Viewers browsing anonymously as guests or signing in across mobile and desktop devices to keep their watch history, likes, watchlist, and profile synced, plus the platform admin publishing catalog updates live to every viewer.
- **Key Value**: Achieves near-zero latency (local-first UI updates), minimal daily database writes (5-second local saves batched into 60-second delta-only cloud flushes), and authentic watch-time Top 10 rankings with **zero additional database writes**.

---

## 2. User Experience & Visual Design

### Strict Zero-UI-Change Guarantee
Every screen, feed strip, hero recommendation, modal, player, profile view, and Admin Panel tab keeps its exact existing layout, spacing, typography, colors, and animations.

### Single Surgical UI Addition (Login Card)
- **Desktop & Mobile Login Cards**: Place a crisp Google sign-in/sign-up button directly alongside the existing red `Login` / `Sign Up` submit button inside the same action row, matching the existing button height, corner radius, shadow, and hover/active states.
- **Forgot Password Mode**: The Google button hides cleanly in password-reset mode so the existing reset layout remains unchanged.
- **Inline Account-Linking Prompt**: When linking Google and Email/Password on the same email address, reuse the login card's existing inline message box and password input—no new modal or redesigned layout.

### Key User Flows
1. **Fresh First-Time Visitor (Guest Mode)**:
   - Opens the platform logged out with empty watch history, empty watchlist, and empty likes.
   - Automatically receives the **first profile picture from the first enabled profile picture row**.
   - Browsing, liking, watchlisting, and watching update the UI instantaneously via `localStorage`, generating **0 user-data database writes**.
2. **Playback Progress Cadence**:
   - During episode or movie playback, progress checkpoints to `localStorage` every **5 seconds** (plus immediately on pause, seek, episode switch, or player close).
   - For signed-in users, a background delta queue flushes **only modified records** to Cloudflare D1 every **60 seconds** (and reliably on tab hide/close using keepalive requests).
3. **Sign-In, Sign-Up & Secure Same-Email Account Linking**:
   - **Email/Password**: Authenticates or registers via Firebase Auth and supports real password-reset emails.
   - **Google**: Opens Firebase popup sign-in so it works reliably inside embedded previews and browsers.
   - **Same-Email Account Linking**:
     - If a user with an existing Email/Password account clicks Google using that same email and Firebase requests credential linking, the login card keeps the pending Google credential in memory, asks the user to confirm their existing password once, signs them in, and links Google to that exact same Firebase UID.
     - If a user with an existing Google account tries to register/sign in with Email/Password on that same email, the card guides them to sign in with Google and links their password credential to the same Firebase UID once verified.
     - Both providers permanently resolve to the **single canonical Firebase UID** in Cloudflare D1.
4. **Guest-to-Account Merge on Sign-In**:
   - Captures any local guest watch progress (per episode), likes, watchlist items, and profile edits into a durable pending-merge payload.
   - Fetches the account's cloud state from Cloudflare D1 and runs a **non-destructive merge**:
     - Cloud episode progress is never overwritten by guest progress; only episodes missing from cloud are added.
     - Likes and watchlist items are deduplicated unions of cloud + guest sets.
   - Sends only the net-new guest additions to D1; **guest local data is never cleared until the server confirms a successful write**. If the network fails, guest data stays intact locally and retries automatically on reconnection or the next 60-second cycle.
5. **Sign-Out & Clean Reset**:
   - Flushes any pending signed-in deltas first, signs out of Firebase Auth, and resets local session state cleanly without leaking the previous account's data.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Split Identity (Firebase Auth) & Relational State (Cloudflare D1)**
  - *Chosen Approach*: Firebase handles authentication, token issuance, and Google/Email account linking (50k free monthly active users), while Cloudflare D1 stores all user progress, likes, watchlist, profiles, and catalog data (5M free reads/day, 100k free writes/day, 5 GB storage). Firestore is provisioned only as a minimal locked-down health/auth companion with near-zero writes.
  - *Why*: Avoids Firestore's 20k writes/day bottleneck for streaming progress while getting Firebase's best-in-class free authentication and D1's 5× larger write allowance and SQL upsert efficiency.
  - *Alternatives Considered*: Storing user progress in Firestore (would exhaust 20k writes/day quickly with active viewers); building custom password auth in D1 (higher security risk and lacks native Google Sign-In linking).

- **Decision 2 — 5-Second Local Checkpoint + 60-Second Delta-Only Cloud Flush**
  - *Chosen Approach*: Track dirty flags per `(showId, episodeKey)`, per watchlist toggle, and per like toggle. Only changed entries are transmitted every 60 seconds, executing targeted SQL upserts (`ON CONFLICT DO UPDATE`) or single-row deletes (`INSERT OR IGNORE` / `DELETE`).
  - *Why*: A 60-minute viewing session uses ~60 single-row updates instead of 720+ writes, and toggling a single like touches 1 row instead of rewriting an entire user document. Unchanged data produces **0 writes**.
  - *Alternatives Considered*: Real-time writes on every playback tick or saving a full JSON blob per user (wastes write quota and risks clobbering concurrent sessions on different devices).

- **Decision 3 — Zero-Extra-Write Real Watch-Time Top 10**
  - *Chosen Approach*: Piggyback `watchedSecondsDelta` inside the **same 60-second episode/movie progress upsert**. Each progress row stores a cumulative `watched_seconds` counter updated inside the exact same single SQL statement (`watched_seconds = watched_seconds + excluded.watched_seconds`). Real Top 10 Series, Top 10 Movies, and 24-Hour Trending lists are computed by aggregating `SUM(watched_seconds)` across recently updated progress rows via an indexed read query cached for **15 minutes** on the server/Worker and in the browser.
  - *Why*: Produces **literally 0 extra database writes** for Top 10 tracking and at most ~96 aggregate read queries per day globally across all users (well under D1's 5M free reads/day).
  - *Alternatives Considered*: Writing a separate `watch_events` analytics row per minute (would double daily D1 writes) or incrementing per-click counters on every play (easy to spam and adds extra writes).

- **Decision 4 — Versioned Catalog Caching in Cloudflare D1**
  - *Chosen Approach*: Store Admin Panel catalog datasets (shows, feeds, categories, notifications, platform settings) with a monotonic `version` counter. Browsers render immediately from `localStorage` cache and check `/api/catalog?version=<localVersion>`; the server caches the catalog payload in memory/Worker Cache API and returns `304 Not Modified` unless the admin published a new version.
  - *Why*: Eliminates loading spinners, preserves instant page loads, and reduces catalog D1 reads to almost zero even with thousands of daily page loads.
  - *Alternatives Considered*: Querying normalized show/episode/cast tables on every page load (would burn thousands of row reads per visitor and slow initial render).

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Data Flow Diagram

```
┌────────────────────────────────────────────────────────────────────────────┐
│                        BROWSER CLIENT (Existing UI)                        │
│                                                                            │
│  ┌──────────────────────┐   ┌──────────────────────────────────────────┐   │
│  │  Firebase Auth SDK   │   │       Local-First State & Sync Engine    │   │
│  │  • Email + Password  │   │  • 5s local progress save (localStorage) │   │
│  │  • Google Popup      │   │  • Dirty delta queue (progress/likes/WL) │   │
│  │  • Account Linking   │   │  • 60s + exit delta flush                │   │
│  │  • Canonical UID     │   │  • Non-destructive per-episode merge     │   │
│  │  • ID Token (Bearer) │   │  • Versioned catalog & 15m Top 10 cache  │   │
│  └──────────┬───────────┘   └────────────────────┬─────────────────────┘   │
└─────────────┼────────────────────────────────────┼─────────────────────────┘
              │ ID Token (Authorization: Bearer)   │ Delta JSON / ETag
              ▼                                    ▼
┌────────────────────────────────────────────────────────────────────────────┐
│        API LAYER (Express Proxy Now  ══OR══  Cloudflare Worker Bundle)     │
│                                                                            │
│  • Verifies Firebase ID Token via Google RS256 JWKS (no paid IAM needed)   │
│  • Enforces uid ownership on all /api/user/* routes & admin check on CMS   │
│  • In-memory / Edge Cache for Catalog (by version) & Top 10 (15-min TTL)   │
│  • Parameterized SQL execution against Cloudflare D1 (or local dev store)  │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ Server-Only D1 REST API / Native env.DB
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   CLOUDFLARE D1 (SQLite Free Tier: 5GB)                    │
│                                                                            │
│  ┌─────────────────────┐  ┌──────────────────────────┐  ┌───────────────┐  │
│  │ users               │  │ user_progress            │  │ user_likes    │  │
│  │ PK: uid (Firebase)  │  │ PK: (uid, show_id,       │  │ PK: (uid,     │  │
│  │ email, name, avatar │  │      episode_key)        │  │      show_id) │  │
│  │ handle, lock_hash   │  │ current_time, duration,  │  ├───────────────┤  │
│  │ updated_at          │  │ percent, watched_seconds,│  │ user_watchlist│  │
│  └─────────────────────┘  │ updated_at               │  │ PK: (uid,     │  │
│                           └──────────────────────────┘  │      show_id) │  │
│  ┌───────────────────────────────────────────────────┐  └───────────────┘  │
│  │ catalog_state (versioned Admin shows, feeds,      │                     │
│  │ categories, notifications, platform settings)     │                     │
│  └───────────────────────────────────────────────────┘                     │
└────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State Entities
- **User Profile (`users`)**: Keyed by Firebase `uid`; stores display name, email, handle, avatar URL (defaulting to the first row's first profile picture when unset), optional profile lock hash/enabled flag, and `updated_at`.
- **Per-Episode Watch Progress (`user_progress`)**: Composite primary key `(uid, show_id, episode_key)` where `episode_key` is the episode ID / `s{N}e{M}` or `'movie'`. Stores `season_number`, `episode_number`, `episode_title`, `current_time`, `raw_video_time`, `duration`, `progress_percent`, `completed`, `is_next_episode_prompt`, `watched_seconds` (piggybacked cumulative watch time for Top 10), and `updated_at`. Indexed on `(updated_at, show_id)` for fast cached Top 10 aggregation.
- **User Watchlist (`user_watchlist`)**: Composite primary key `(uid, show_id)` with `added_at` timestamp; prevents duplicate entries at the database level and allows single-row add/delete deltas.
- **User Likes (`user_likes`)**: Composite primary key `(uid, show_id)` with `liked_at` timestamp; prevents duplicates and uses single-row add/delete deltas.
- **Admin Catalog & Settings (`catalog_state`)**: Keyed by dataset slice (`shows`, `feeds`, `categories`, `notifications`, `settings`) with a shared integer `version` and `updated_at`, enabling single-check `304` cache validation across all visitors.

### Interactive Component & Sync Lifecycle Mapping
1. **App Boot**: Hydrates instant UI from cached catalog + local user state; initializes Firebase Auth listener (`onAuthStateChanged`); runs lightweight background version check for catalog and 15-minute cached Top 10 watch-time rankings.
2. **Player Progress Loop**: Player ticks update in-memory playback position smoothly; a 5-second throttle commits progress to `localStorage` and accumulates `watchedSecondsDelta` + marks `(showId, episodeKey)` dirty in the delta queue.
3. **60-Second Delta Flush**: If signed in and the delta queue has changes, sends a single compact `POST /api/user/sync` request containing only dirty episodes, added/removed likes, added/removed watchlist IDs, and changed profile fields. Clears flushed items from the queue only after HTTP 200 confirmation.
4. **Login & Guest Merge**: On Firebase login/signup (Email/Password or Google), requests `GET /api/user/state`, executes the non-destructive per-episode merge (cloud wins on any conflict; missing episodes/likes/watchlist items queued as `INSERT OR IGNORE`), posts the merge batch via `POST /api/user/merge`, and only clears the pending guest store once the server confirms commit.
5. **Admin Panel Save**: Authenticated admin edits call `PUT /api/admin/catalog/:slice` with verified Firebase ID token, persist to D1, increment the catalog version, and purge the server/Worker catalog cache.

### Verified Security Safeguards
- **Server-Side Token Verification & Resource Ownership**: Every protected `/api/user/*` and `/api/admin/*` route cryptographically verifies the Firebase ID token against Google's official JWKS keys on the server and derives the acting `uid` exclusively from the verified token (never trusting client-supplied user IDs).
- **Parameterized Queries & Server-Only Secrets**: All Cloudflare D1 SQL statements use bound parameter placeholders (`?`) to prevent injection, and Cloudflare API tokens/account IDs stay strictly in server-side environment variables (`process.env` / Worker secrets) without ever reaching the browser.
- **Verified Account Linking & Input Validation**: Linking Email/Password and Google accounts requires authenticated proof of ownership of the existing provider before calling Firebase `linkWithCredential`, and all sync payloads enforce strict type, array-size, and watch-time delta bounds to protect against tampered Top 10 scores.
