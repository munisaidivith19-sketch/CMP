# 03 · Server core (`server/`)

The API server is one Node.js process. It runs Express 5 (HTTP API), Socket.io 4 (live updates) and Mongoose 9 (MongoDB), and it also serves the built website.
This chapter explains how the process starts, what happens to every request, what each folder under `server/src/` is for, the full data model, every environment variable, the role and policy model, how to run it and test it, and how to add a model or service safely.
Each endpoint is described in [04 · API reference](04-api-reference.md), socket events in [05 · Sockets](05-sockets.md), and the self-hosted AI module (`server/ai/`) in [11 · AI assistant](11-ai-assistant.md).
Every file in this area is listed in [file-map/server-core.md](file-map/server-core.md).

**Contents**

1. [At a glance](#1-at-a-glance)
2. [How the server starts](#2-how-the-server-starts)
3. [Request lifecycle (middleware pipeline)](#3-request-lifecycle-middleware-pipeline)
4. [Folder tour of `server/src`](#4-folder-tour-of-serversrc)
5. [Data model](#5-data-model)
6. [Environment variables](#6-environment-variables)
7. [Roles and access control](#7-roles-and-access-control)
8. [Running the server locally](#8-running-the-server-locally)
9. [Tests](#9-tests)
10. [How to add a model or a service safely](#10-how-to-add-a-model-or-a-service-safely)
11. [Common problems](#11-common-problems)

---

## 1. At a glance

| Item | Value |
|---|---|
| Entry point | [server/src/server.js](../server/src/server.js) (`npm start` runs `node src/server.js`) |
| App factory | [server/src/app.js](../server/src/app.js) → `createApp()` |
| Module system | ES modules (`"type": "module"` in [package.json](../server/package.json)) |
| Node version | `24.x` (the `engines` field in `package.json`) |
| Default port | `5000` (`PORT`) |
| Database | MongoDB. Local by default; MongoDB Atlas when `DB_TARGET=atlas` |
| Realtime | Socket.io on the same HTTP server and port |
| API prefix | Everything under `/api`. Health check: `GET /api/health` |
| Static | `/uploads/*` (public images, DB-stored files, signed private documents) and the built website from `client/dist` |
| Config | `server/.env` (git-ignored). Template: [server/.env.example](../server/.env.example) |

```mermaid
flowchart LR
  subgraph Clients
    Web["Website (client/dist)"]
    And["Android app"]
    Gate["Gate Scanner (Electron)"]
  end
  subgraph Proc["Node process: server/src/server.js"]
    HTTP["http.Server"]
    App["Express app (app.js)"]
    IO["Socket.io (config/socket.js)"]
    Jobs["Background jobs (setInterval)"]
  end
  DB[("MongoDB")]
  Ext["External services:<br/>FCM, Cloudinary, SMTP, Resend,<br/>SMS vendor, Turnstile, OSRM, Groq"]
  Web --> HTTP
  And --> HTTP
  Gate --> HTTP
  HTTP --> App
  HTTP --> IO
  App --> DB
  IO --> DB
  Jobs --> DB
  App --> Ext
  Jobs --> Ext
```

---

## 2. How the server starts

**What it is.** `server.js` is the only entry point. It wires everything together in a fixed order inside `async function start()`.

**Where it lives.** [server/src/server.js](../server/src/server.js), [server/src/config/env.js](../server/src/config/env.js), [server/src/config/db.js](../server/src/config/db.js), [server/src/config/socket.js](../server/src/config/socket.js), [server/src/app.js](../server/src/app.js).

### 2.1 Boot order (as written in `server.js`)

1. **Load configuration.** Importing `config/env.js` runs `dotenv.config()` (reads `server/.env`) and builds the `env` object. In production (`NODE_ENV=production`) it **throws** if `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` or `CHAT_ENCRYPTION_KEY` is missing or still starts with `replace_with`. In development it prints a warning and uses an insecure default. If `DB_TARGET=atlas` and `MONGO_URI_ATLAS` is empty it throws.
2. **SOC monitors.** `attachProcessMonitor()` and `attachDbMonitor()` (from `services/soc/monitors.js`) record crashes and MongoDB disconnects for the IT support "SOC" dashboard (SOC = Security Operations Centre, the built-in error and security monitor).
3. **Connect to MongoDB** – `connectDB()` in `config/db.js`:
   - forces DNS to `8.8.8.8` / `1.1.1.1` with IPv4 first (works around Windows/ISP DNS failing Atlas SRV lookups);
   - tries 5 times, 3 s apart, with an 8 s server-selection timeout;
   - after connecting, runs **`syncIndexes()` on every registered model** (this creates declared indexes and **drops indexes that are no longer declared**);
   - on final failure prints a hint and calls `process.exit(1)`.
4. **Publish legal documents** – `syncPolicyVersions()` (`services/legal.js`) copies [legal/registry.js](../server/src/legal/registry.js) into the `PolicyVersion` collection. This is **not caught**: if a published version's text was changed, start-up stops in production.
5. **Sync subjects** – `syncSubjects()` inserts subjects from [data/timetableData.js](../server/src/data/timetableData.js) that are missing (errors are logged, not fatal).
6. **Renumber break periods** – `normaliseBreakPeriods()` (`services/timetablePeriods.js`), idempotent (errors logged, not fatal).
7. **Build the app** – `createApp()` (see [section 3](#3-request-lifecycle-middleware-pipeline)) and `http.createServer(app)`.
8. **Attach Socket.io** – `initSocket(server)`.
9. **Start background jobs** (all use `setInterval(...).unref()` so they never keep the process alive on their own). Jobs registered with `registerJob`/`runJob` report heartbeats to the SOC health page.
10. **Listen** on `env.port` and log `[api] CampusConnect API listening on http://localhost:<port>`.
11. **Graceful shutdown** – on `SIGINT`/`SIGTERM`: flush SOC metrics, `server.close()` then exit 0; a 5 s safety timer exits with code 1.

### 2.2 Background jobs started at boot

| Job | Interval | Started by | What it does |
|---|---|---|---|
| `gate_pass.expiry_sweep` | 5 min | `server.js` → `expireGatePasses` (gate pass controller) | Closes gate passes whose validity window has passed |
| Gate code queue | `GATE_CODE_BATCH_INTERVAL_MS` (10 s) | `startGatePassCodeQueue()` | Issues codes + QR for bulk (bind-group) approvals, a few at a time |
| Keep-alive | 14 min, 05:30–22:00 IST, only on Render | `startKeepAlive()` | Pings the server's own public URL so the free Render instance does not sleep |
| Idle session sweeper | 30 s | `startIdleSessionSweeper()` | Revokes idle web sessions (students, IT support) and drops their sockets |
| Alumni schedulers | 5 min / 30 min / 6 h | `startAlumniSchedulers()` | Mentorship/event reminders, expiries, mentor count reconcile |
| Attendance totals warm-up | once | `warmAttendanceTotals()` | Pre-computes semester totals for dashboards |
| Reminders | 1 min | `startReminders()` | Next-period reminders, exam reminders, daily digest at `DIGEST_TIME` |
| `push.retry_failed` | 3 min | `server.js` → `retryFailedPushes` | Retries FCM pushes that failed |
| Trip sweeper | 1 min | `startTripSweeper()` | Ends idle / over-long bus trips, reports lost tracking |
| SOC metrics flusher | 1 min | `startMetricsFlusher()` | Writes in-memory request counters to `SocMetric` |
| `skill_wallet.orphan_sweep` | 1 h | `server.js` | Removes never-attached Skill Wallet images and partial private writes |
| `uploads.orphan_sweep` | 1 h | `server.js` → `sweepOrphanUploads` | Deletes DB-stored uploads not attached to a record within 24 h |
| `users.purge_deleted` | 10 min (+ once at boot) | `server.js` → `purgeDeletedUsers` | Removes soft-deleted users after the restore window (15 days default) |

> Jobs run **in every server process**. All state (online users, metrics, caches, rate-limit counters) is per process. The code is written for one instance; see [15 · Deployment](15-deployment-operations-testing.md) before running several.

### 2.3 Startup sequence diagram

```mermaid
sequenceDiagram
  autonumber
  participant N as "node src/server.js"
  participant E as "config/env.js"
  participant S as "services/soc/monitors.js"
  participant D as "config/db.js"
  participant M as MongoDB
  participant L as "services/legal.js"
  participant A as "app.js createApp()"
  participant IO as "config/socket.js"
  participant J as "Background jobs"
  N->>E: import (dotenv, build env, check secrets)
  E-->>N: env (throws in prod if secrets missing)
  N->>S: attachProcessMonitor(), attachDbMonitor()
  N->>D: connectDB()
  loop up to 5 attempts, 3 s apart
    D->>M: mongoose.connect(uri)
  end
  D->>M: syncIndexes() for every model
  N->>L: syncPolicyVersions() (fatal on error)
  L->>M: upsert PolicyVersion rows
  N->>M: syncSubjects(), normaliseBreakPeriods()
  N->>A: createApp()
  A-->>N: Express app
  N->>IO: initSocket(httpServer)
  N->>J: register and start intervals
  N->>N: server.listen(PORT)
  Note over N: SIGINT/SIGTERM: flushMetrics, server.close, exit (5 s safety timer)
```

### 2.4 How to change it safely

- New job: copy the pattern `registerJob(name, {...})` + `setInterval(() => runJob(name, fn, { logTag }), ms).unref()`. `runJob` catches errors, so a failing job does not crash the server, and its heartbeat shows on the SOC health page.
- Anything that must succeed before the app serves requests goes **before** `createApp()`. Anything optional must have its own `.catch()` (like `syncSubjects`).
- Do not import `app.js` from a module that `app.js` itself imports (the code already moved `trustProxySetting` to `middleware/https.js` for this reason).

---

## 3. Request lifecycle (middleware pipeline)

**What it is.** The ordered chain of Express middleware every HTTP request passes through. Order matters: changing it can open a security hole.

**Where it lives.** Global part: [app.js](../server/src/app.js). API part: the top of [routes/index.js](../server/src/routes/index.js) (around lines 280–375), which applies the auth and policy gates before the feature routes.

### 3.1 Order in `app.js`

| # | Middleware | File | Purpose |
|---|---|---|---|
| 1 | `app.set('query parser','extended')`, `trust proxy` | app.js, [https.js](../server/src/middleware/https.js) | Keep Express 4 query parsing (so `?q[$ne]=x` is seen and rejected). Trust `TRUST_PROXY` hops (1 in production by default) |
| 2 | `httpsOnly` | https.js | When HTTPS is forced: GET/HEAD redirect 301 to the https `APP_URL`; other methods get 403 `HTTPS_REQUIRED`. `/api/health` is exempt |
| 3 | `helmet` | app.js | Security headers. CSP allows Cloudinary images, map tile origins, Turnstile (when on), `ws:`/`wss:`. HSTS only when HTTPS is forced or in production |
| 4 | Permissions-Policy | app.js | `camera=(self), microphone=(), geolocation=(self)` |
| 5 | `cors` | app.js | Only origins in `CLIENT_URL`, with credentials |
| 6 | `compression` | app.js | gzip |
| 7 | `express.json` (200 kb) + `urlencoded` (50 kb) | app.js | Body parsing. Saves `req.rawBody` for `/api/transport/tracker/*` (HMAC check) |
| 8 | Express 5 shape fix | app.js | `req.body` defaults to `{}`, `req.query` becomes writable |
| 9 | `cookieParser` | app.js | Reads refresh and CSRF cookies |
| 10 | `express-mongo-sanitize` | app.js | Removes keys starting with `$` or containing `.` (NoSQL injection) |
| 11 | `inputHygieneGuard` | [security.js](../server/src/middleware/security.js) | Duplicate query params → last value (except allowed array params); strips control characters and `__proto__`; caps `?limit` at 50 |
| 12 | `morgan('dev')` | app.js | Request log, only outside production and tests |
| 13 | `GET /uploads/private/:name` | [privateDocuments.js](../server/src/services/privateDocuments.js) | Signed, viewer-bound private document download. Anything else under `/uploads/private` → 404 |
| 14 | `express.static('/uploads')` | app.js | Public images on local disk (non-images are `no-store`) |
| 15 | `GET /uploads/:filename` | [storage.js](../server/src/utils/storage.js) | Files stored in MongoDB (`StoredFile`) in production without Cloudinary |
| 16 | `/api` no-store | app.js | `Cache-Control: no-store` on all API responses |
| 17 | `correlationId`, `requestMetrics`, `captureRateLimited` | soc/monitors.js, soc/metrics.js, error.js | `X-Request-Id`, counters, record 429s |
| 18 | `GET /api/health` | app.js | `{status:'ok', time}` – before rate limit and auth |
| 19 | `apiLimiter` | [rateLimit.js](../server/src/middleware/rateLimit.js) | 1000 requests / 15 min per IP (tracker webhook skipped) |
| 20 | `csrfAndOriginGuard` | security.js | For POST/PUT/PATCH/DELETE: Origin/Referer must be an allowed origin; browser requests must send `X-CSRF-Token` equal to the CSRF cookie. Native apps (`X-Client-Platform: mobile`) skip it. Exempt: `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/alumni-claim` |
| 21 | `routes` | routes/index.js | Public routes, then the auth gates below, then feature routes |
| 22 | `createStudyDoubtsRouter()` | `server/ai/router.js` | Self-hosted AI routes (see chapter 11) |
| 23 | `/api` `notFound` | [error.js](../server/src/middleware/error.js) | JSON 404 for unknown API paths |
| 24 | Website | app.js | `/.well-known`, refuses `*.map`, serves `client/dist` (or `CLIENT_DIST_DIR`), SPA fallback to `index.html` for paths without a dot |
| 25 | `notFound`, `errorHandler` | error.js | Final 404 and error-to-JSON mapping |

### 3.2 Order inside `routes/index.js` (after the public routes)

1. `publicPlatformGate` – outside "normal" platform mode only a few public paths stay open (login, login-key, refresh, logout, platform status); others get 503 unless a valid token belongs to an allowed account.
2. Public routes: auth (register, login-key, login with `loginLimiter` + `decryptLoginPassword`, refresh, logout, retired password reset), alumni claim, tracker webhook, public Skill Wallet gallery.
3. `protect` – requires `Authorization: Bearer <access token>`. Verifies HS256 signature, loads `User` and `Session` fresh from MongoDB, checks the session is not revoked/expired, the account is active, IT support is inside `CONSOLE_ALLOWED_NETWORKS`, a Gate Scanner session still belongs to a `security` user, and the web idle rule. Sets `req.user`, `req.sessionId`, `req.sessionClient`.
4. `signPrivateDocumentLinks`, `checkPrivateDocumentRefs` – add signed `?t=` tokens to private document links in responses; refuse request bodies that reference someone else's private document.
5. `gateDesktopScope` – a Gate Scanner session may reach only `/gate-scanner/*`, `/auth/me`, `/legal/status|accept`.
6. `platformGate` – maintenance / lockdown / recovery: only IT support continues.
7. `firstSignInTermsGate` – some new staff accounts must accept the Terms first.
8. `passwordChangeGate` – a temporary password must be changed first (403 `PASSWORD_CHANGE_REQUIRED`).
9. `termsGate` – Gate Scanner sessions must accept the current Terms.
10. `staffGrantGuard` – marks `req.policyGrant = true` when a staff account holds an extra policy for this admin route.
11. `confinedRoleGuard` – allow-lists for `coe`, `office`, `transport`, `super_admin`.
12. `adminPolicyGuard` – policy-managed admins: deny by default unless they hold the module/action.
13. `/console` (IT support) and `/gate-scanner` routers, `/client-errors`, then `realtimeChanges`, then every feature route. Each feature route adds its own `authorize(...roles)`, limiter, `express-validator` chain and `validate`.

### 3.3 Flowchart

```mermaid
flowchart TD
  R["Incoming HTTP request"] --> H{"HTTPS forced and plain HTTP?"}
  H -- "yes, GET/HEAD" --> RD["301 to https APP_URL"]
  H -- "yes, other method" --> F403["403 HTTPS_REQUIRED"]
  H -- no --> SEC["helmet, Permissions-Policy, cors, compression"]
  SEC --> BODY["json / urlencoded parsers, cookieParser"]
  BODY --> SAN["mongoSanitize + inputHygieneGuard"]
  SAN --> UP{"Path starts with /uploads?"}
  UP -- yes --> FILES["private signed download / static / StoredFile"]
  UP -- no --> API{"Path starts with /api?"}
  API -- no --> SPA["client/dist static or index.html"]
  API -- yes --> SOC["no-store, correlationId, metrics"]
  SOC --> HEALTH{"/api/health?"}
  HEALTH -- yes --> OK["200 ok"]
  HEALTH -- no --> RL["apiLimiter (1000 / 15 min)"]
  RL --> CSRF["csrfAndOriginGuard (writes only)"]
  CSRF --> PPG["publicPlatformGate"]
  PPG --> PUB{"Public route?"}
  PUB -- yes --> PH["login / refresh / register / webhook handler"]
  PUB -- no --> PROT["protect: JWT + Session + User"]
  PROT --> GATES["private-doc links, gateDesktopScope, platformGate,<br/>firstSignInTermsGate, passwordChangeGate, termsGate"]
  GATES --> POL["staffGrantGuard, confinedRoleGuard, adminPolicyGuard"]
  POL --> ROUTE["Feature route: limiter, authorize(roles), validators, validate"]
  ROUTE --> CTRL["Controller + services + models"]
  CTRL --> RES["JSON response"]
  CTRL -. "throw ApiError / error" .-> ERR["errorHandler: status + JSON, SOC capture"]
  PROT -. "401" .-> ERR
  POL -. "403" .-> ERR
```

### 3.4 Error handling

- Controllers throw `ApiError(status, message, errors?, data?)` from [utils/http.js](../server/src/utils/http.js) and wrap async handlers with `asyncHandler`.
- `errorHandler` maps: bad JSON → 400; Mongoose `CastError` → 400; `ValidationError` → 422 with `errors[]`; duplicate key `11000` → 409; Multer file size → 413; body too large → 413.
- In production, any error that is not an `ApiError` (or marked `expose`) becomes **500 "Internal server error"** with no details.
- 5xx (except maintenance) and 403 responses are recorded by `captureError` (SOC). Response shape: `{ message, errors?, ...data }` plus `X-Request-Id`.
- The full list of error codes is in [14a · Error catalog](14a-error-catalog.md).

---

## 4. Folder tour of `server/src`

```mermaid
flowchart LR
  server["server.js"] --> app["app.js"]
  server --> config["config/"]
  app --> middleware["middleware/"]
  app --> routes["routes/ (chapter 04)"]
  routes --> controllers["controllers/ (chapter 04)"]
  controllers --> services["services/"]
  controllers --> utils["utils/"]
  controllers --> models["models/"]
  services --> models
  utils --> models
  middleware --> policies["policies.js + constants/"]
  services --> legal["legal/"]
  services --> data["data/"]
  config --> models
```

| Folder / file | What it is | Key files |
|---|---|---|
| [config/](../server/src/config) | Environment, database and Socket.io setup | `env.js`, `db.js`, `socket.js` |
| [constants.js](../server/src/constants.js) + [constants/](../server/src/constants) | Role lists and enums used everywhere; Admin dashboard module list | `ROLES`, `COLLEGE_WIDE_ROLES`, `adminModules.js` |
| [policies.js](../server/src/policies.js) | Admin policy catalogue, staff grants, delegation | `POLICY_CATALOGUE`, `STAFF_GRANTABLE`, `rolesFor` |
| [middleware/](../server/src/middleware) | Express middleware (section 3) | `auth.js`, `security.js`, `rateLimit.js`, `platform.js`, `adminPolicy.js`, `coeGuard.js`, `error.js` |
| [models/](../server/src/models) | 91 files, 94 Mongoose models (section 5) | `User.js`, `Session.js`, `GatePass.js` |
| [services/](../server/src/services) | Business logic shared by several controllers, background jobs and integrations | see table below |
| [utils/](../server/src/utils) | Small helpers (HTTP errors, dates, tokens, storage, logging, scopes) | `http.js`, `tokens.js`, `storage.js`, `notify.js` |
| [legal/](../server/src/legal) | Terms / Privacy texts and the publishing registry | `registry.js`, `content/*.md` |
| [data/](../server/src/data) | Static catalogues | `timetableData.js` (subjects), `aiDatasets.js` |
| [seed/](../server/src/seed) | Demo data scripts (development only, **destructive**) | `seed.js`, `academic.js`, `alumniUsers.js` |
| [assets/](../server/src/assets) | `pdf-logo.png` for generated PDFs | – |

### 4.1 Services

| Area | Files | Notes |
|---|---|---|
| SOC (monitoring) | `services/soc/*` (`capture`, `catalog`, `coverage`, `detections`, `explain`, `health`, `metrics`, `monitors`, `sanitize`, `smsTest`, `diagnostics/*`) | `captureError` is the only writer of `ErrorEvent`. Diagnostics are read-only registered tests. Controlled by `SOC_*` variables |
| Transport (bus tracking) | `services/transport/*` (`access`, `autoTrips`, `config`, `detour`, `eta`, `events`, `geo`, `ingest`, `journey`, `routing`, `stopEvents`, `trips`) | `ingest.js` is the only way a GPS fix reaches the map. `config.js` reads env on every call. `routing.js` calls an OSRM server (`ROUTING_OSRM_URL`) |
| Push (FCM) | `services/fcm.js`, `services/pushService.js`, `utils/notify.js` | `notifyUsers` stores a `Notification`, emits socket event `notification` to `user:<id>`, then pushes to `DeviceToken`s. Push is off unless `FCM_SERVICE_ACCOUNT` or `FCM_SERVICE_ACCOUNT_FILE` is set |
| E-mail | `utils/mailer.js` (SMTP, nodemailer), `services/securityAlerts.js` (Resend API) | Mail is skipped with a warning when `SMTP_HOST` is empty; alerts skipped without `RESEND_API_KEY` / `SECURITY_ALERT_TO` |
| File storage | `utils/storage.js`, `utils/privateStorage.js`, `services/privateDocuments.js`, `services/orphanUploads.js`, `utils/uploadQuota.js` | Images: Cloudinary when all three `CLOUDINARY_*` are set; else MongoDB `StoredFile` in production; else local `uploads/`. **Documents are never public**: they go to private storage and open only via signed, viewer-bound links |
| Skill Wallet | `services/skillWallet/*` | Private assets, signed URLs, sharp image pipeline |
| CAPTCHA | `services/turnstile.js` | Cloudflare Turnstile on web sign-in, on when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` are set |
| Sign-in crypto | `services/loginCrypto.js` | RSA envelope for the web password; key from `LOGIN_RSA_PRIVATE_KEY`, else a new key per process |
| OTP / SMS | `services/otp/*` | Parent OTP for gate passes; SMS only when `OTP_SMS_ENABLED=true` |
| Platform mode | `services/platformState.js` | Emergency state machine (diagram below) |
| Legal | `services/legal.js` | Publishes `legal/registry.js`, records acceptances |
| Academic | `attendance*`, `exams`, `examAutoAttendance`, `holidays`, `timetablePeriods`, `timetableExport`, `facultyPresence`, PDF builders | Shared rules so reports, marking and timetables never disagree |
| Gate pass | `gatePassCodeQueue.js`, `gatePassReturn.js` | Bulk code issuing; return-to-campus geofence |
| Users | `userRestore.js`, `adminPolicies.js` | Soft delete + purge; admin policy writes |
| Chat | `chatService.js`, `chatE2e.js` (+ `utils/cipher.js`, `utils/chatScope.js`) | Message bodies are AES-256-GCM encrypted at rest with `CHAT_ENCRYPTION_KEY` |
| Study Assistant (Groq) | `services/ai/*` | Groq cloud assistant with RAG over study materials (different from `server/ai/`, see chapter 11) |

```mermaid
stateDiagram-v2
  [*] --> normal
  normal --> maintenance
  normal --> lockdown
  maintenance --> normal
  maintenance --> lockdown
  maintenance --> recovery
  lockdown --> normal
  lockdown --> maintenance
  lockdown --> recovery
  recovery --> normal : passing health check in last 15 min
  recovery --> maintenance
  recovery --> lockdown
```

`PLATFORM_MODE_OVERRIDE=normal` forces normal mode whatever is stored. `node scripts/platform-mode.mjs normal` resets it from a shell.

### 4.2 Utils worth knowing first

| File | Why you will use it |
|---|---|
| [utils/http.js](../server/src/utils/http.js) | `ApiError`, `asyncHandler`, `paginate`, `escapeRegex`, `assertHttpUrl` |
| [utils/tokens.js](../server/src/utils/tokens.js) | Access/refresh JWTs, refresh cookie (`cc_refresh` / `__Secure-cc_refresh`), client type from header `X-Client-Platform` (`mobile`, `gate-desktop`) |
| [utils/dates.js](../server/src/utils/dates.js) | A class day is stored as UTC midnight of the campus date (`APP_TIMEZONE`, default Asia/Kolkata) |
| [utils/transaction.js](../server/src/utils/transaction.js) | `withTransaction` – real transaction on Atlas/replica set, plain run on a standalone local `mongod` |
| [utils/securityLog.js](../server/src/utils/securityLog.js), [auditLog.js](../server/src/utils/auditLog.js), [activity.js](../server/src/utils/activity.js) | Three different logs (security events, protected IT support audit, activity feed). They never throw |
| [utils/academicScope.js](../server/src/utils/academicScope.js), [peopleScope.js](../server/src/utils/peopleScope.js), [chatScope.js](../server/src/utils/chatScope.js), [visibility.js](../server/src/utils/visibility.js) | "Who may see whom/what" – reuse these instead of writing new filters |
| [utils/clock.js](../server/src/utils/clock.js) | Use `clock.now()` for time rules so tests can control time |

### 4.3 `server/scripts` and `server/uploads`

| Script | Run with | Writes data? |
|---|---|---|
| `create-console-account.mjs` | `SUPER_ADMIN_EMAIL=… SUPER_ADMIN_PASSWORD=… node scripts/create-console-account.mjs` | Yes – the only way to create IT support (`super_admin`) |
| `platform-mode.mjs` | `node scripts/platform-mode.mjs [normal]` | Yes (with audit record) |
| `fix-break-periods.mjs`, `migrate-academic-year.mjs`, `migrate-private-documents.mjs` | `node scripts/<name> [--apply]` (`npm run migrate:break-periods`, `npm run migrate:academic`) | Only with `--apply`; otherwise dry run |
| `check-fcm.mjs` | `node scripts/check-fcm.mjs [deviceToken]` | No |
| `generateProfilesPdf.js` | `node scripts/generateProfilesPdf.js [out.pdf]` | Writes a PDF outside the repo (personal data) |
| `realtime-smoke.mjs` | against a running server | Creates a test conversation |
| `simulate-bus.mjs` | `--device <id> --route "<name>"`, needs `TRACKER_WEBHOOK_SECRET`; refuses in production | Sends fake GPS fixes |

All scripts read the same `server/.env`, so **check `DB_TARGET` before running anything with `--apply`**.

`server/uploads/` holds public images in development (`UPLOAD_DIR`). Only `.gitkeep` is tracked. `server/private-uploads/` (git-ignored) is the disk private store (`SKILL_WALLET_PRIVATE_DIR`). The local folder `server/SECERT/` is git-ignored and is where the original developer kept a Firebase service-account file; never commit its contents.

---

## 5. Data model

**What it is.** 94 Mongoose models in 91 files under [server/src/models](../server/src/models) (`ProjectInteraction.js` defines four). Each model maps to one MongoDB collection (Mongoose lower-cases and pluralises the name). There are no migrations: schemas are applied by Mongoose, indexes by `syncIndexes()` at start-up, and data fixes by the scripts in `server/scripts`.

**Patterns to know**

- Almost every schema uses `timestamps: true` (`createdAt`, `updatedAt`).
- **TTL indexes** delete old rows automatically: `Activity` and `AIUsageLog` (180 days), `LoginHistory`, `Notification`, `ErrorEvent`, `ReturnLocationCheck` (90 days), `SecurityLog`, `GateScanEvent`, `BusTrip`, `BusStopEvent` (about 1 year), `BusLocation` (`TRANSPORT_LOCATION_RETENTION_DAYS`, default 7), `SocMetric` (35 days), `OutpassOtp` (30 days), and `Session`, `LoginThrottle`, `UploadQuota` (at their `expiresAt`).
- **Singleton documents** with a fixed `_id`: `PlatformState` (`'platform'`), `AttendanceFlow` (`'attendance-flow'`), `SkillWalletConfig` (`key: 'default'`).
- **Append-only** collections: `SecurityLog`, `AuditLog`, `PolicyAcceptance`, `PolicyVersion` (published versions are immutable), `CertificationReview`, `ProjectRevision`, `ProjectPublicationEvent`.
- **Soft delete**: `User` (`deletedAt`, `purgeAt`), `Achievement`, `InnovationProject`, `NptelCertification` (`isDeleted`).
- **Encrypted fields**: `Message.body` (AES-256-GCM, `utils/cipher.js`), `NptelCertification.hallTicketEnc`, `OutpassOtp.otpSealed`.

### 5.1 All models

Key fields show up to nine top-level fields (timestamps and `_id` left out). References are the models named in `ref:`.

| Model | Collection | Purpose | Key fields | References |
|---|---|---|---|---|
| [Achievement](../server/src/models/Achievement.js) | `achievements` | Student achievement posted by Principal/HOD, with congratulations and hide requests | title, description, category, level, position, eventName, organizer, achievedOn, externalLink, … | User, Announcement |
| [Activity](../server/src/models/Activity.js) | `activities` | General activity/audit feed of user actions (TTL 180 days) | user, action, entityType, entityId, summary, ip | User |
| [AIConversation](../server/src/models/AIConversation.js) | `aiconversations` | One Study Assistant (Groq) conversation and its messages | user, title, messages | User |
| [AIUsageLog](../server/src/models/AIUsageLog.js) | `aiusagelogs` | Study Assistant usage analytics, no content (TTL 180 days) | user, model, requestedAt, durationMs, success, streamed, sourceTypes, webSearchUsed, promptTokens, … | User |
| [AlumniEvent](../server/src/models/AlumniEvent.js) | `alumnievents` | Alumni network event (webinar/meetup) with approval status | title, description, type, mode, venue, meetingLink, startsAt, endsAt, registrationDeadline, … | User |
| [AlumniEventRsvp](../server/src/models/AlumniEventRsvp.js) | `alumnieventrsvps` | One user RSVP / check-in for an alumni event | event, user, status, checkedInAt, checkedInBy | AlumniEvent, User |
| [AlumniImportBatch](../server/src/models/AlumniImportBatch.js) | `alumniimportbatches` | CSV import batch of alumni rows | uploadedBy, filename, department, totals, rows, status, committedAt, invitesCreated, emailsSent | User |
| [AlumniInvite](../server/src/models/AlumniInvite.js) | `alumniinvites` | Invite (hashed token) for an imported alumnus to claim an account | email, name, department, gradYear, company, designation, location, phone, tokenHash, … | AlumniImportBatch, User |
| [AlumniJob](../server/src/models/AlumniJob.js) | `alumnijobs` | Job/internship posted by an alumnus | postedBy, title, company, type, workMode, location, description, skills, experienceMin, … | User |
| [AlumniProfile](../server/src/models/AlumniProfile.js) | `alumniprofiles` | Alumni profile (company, mentorship availability, privacy) | user, gradYear, company, designation, location, linkedin, mentorshipAvailable, maxActiveMentees, activeMenteeCount, … | User |
| [Announcement](../server/src/models/Announcement.js) | `announcements` | Announcement with audience targeting, attachments, pinning | title, content, author, audience, priority, image, attachments, deadline, isPinned | User, Club |
| [AttendanceCorrectionRequest](../server/src/models/AttendanceCorrectionRequest.js) | `attendancecorrectionrequests` | Student request to correct one attendance mark | student, subject, date, period, currentStatus, requestedStatus, reason, status, reviewedBy, … | User, Subject |
| [AttendanceFlow](../server/src/models/AttendanceFlow.js) | `attendanceflows` | Single document: period-wise or day-wise flow history | history | User |
| [AttendanceRecord](../server/src/models/AttendanceRecord.js) | `attendancerecords` | One student, one period, one day: present/absent/OD etc. | student, subject, date, period, status, section, department, session, odLeaveRequest, … | User, Subject, AttendanceSession, ODLeaveRequest, Exam |
| [AttendanceSession](../server/src/models/AttendanceSession.js) | `attendancesessions` | Frozen snapshot of one class meeting whose attendance was taken | timetableSlot, date, period, startTime, endTime, subject, subjectName, subjectCode, faculty, … | TimetableSlot, Subject, User, PeriodCover |
| [AuditLog](../server/src/models/AuditLog.js) | `auditlogs` | Protected audit trail of privileged (IT support) operations | action, outcome, actor, actorRole, target, targetRole, reason, details, ip, … | User |
| [Bus](../server/src/models/Bus.js) | `buses` | College bus, GPS source, tracking staff, last valid location | number, registrationNumber, isActive, route, gpsSource, trackerDeviceId, trackingStaff, autoTrips, autoTrip, … | BusRoute, User, BusTrip |
| [BusLocation](../server/src/models/BusLocation.js) | `buslocations` | Accepted GPS fixes history (TTL, default 7 days) | bus, trip, lat, lng, at, accuracy, speed, heading, source, … | Bus, BusTrip |
| [BusRoute](../server/src/models/BusRoute.js) | `busroutes` | Bus route: ordered stops, road geometry, return route | name, code, stops, geometry, geometrySource, geometryProvider, geometryUpdatedAt, geometryStopsKey, returnRoute, … | BusRoute, User |
| [BusStopEvent](../server/src/models/BusStopEvent.js) | `busstopevents` | Recorded stop arrivals/departures per trip (TTL ~365 days) | trip, bus, route, direction, type, order, stop, stopName, isCollege, … | BusTrip, Bus, BusRoute, User |
| [BusTrip](../server/src/models/BusTrip.js) | `bustrips` | One run of a bus (phone or tracker), plan and progress | bus, route, source, sharedBy, startedBy, autoStarted, parkAnchor, startedAt, status, … | Bus, BusRoute, User |
| [CertificationReview](../server/src/models/CertificationReview.js) | `certificationreviews` | Append-only verification history of an NPTEL certificate | certification, student, actor, action, reason | NptelCertification, User |
| [Chapter](../server/src/models/Chapter.js) | `chapters` | Alumni chapter (batch/department/city group) | name, slug, type, gradYear, department, city, description, cover, isPrivate, … | User |
| [ChapterComment](../server/src/models/ChapterComment.js) | `chaptercomments` | Comment on a chapter post | post, author, body, deletedAt | ChapterPost, User |
| [ChapterMember](../server/src/models/ChapterMember.js) | `chaptermembers` | Membership of a user in a chapter | chapter, user, role, status | Chapter, User |
| [ChapterPost](../server/src/models/ChapterPost.js) | `chapterposts` | Post inside an alumni chapter | chapter, author, kind, body, images, pinned, likes, likeCount, commentCount, … | Chapter, User |
| [ChatDevice](../server/src/models/ChatDevice.js) | `chatdevices` | A device public key for end-to-end encrypted chat | user, deviceId, publicKey, platform, lastSeenAt, revokedAt | User |
| [Club](../server/src/models/Club.js) | `clubs` | Student club with admins, members, join requests, advisor | name, slug, tagline, description, category, logo, coverImage, tags, contactEmail, … | User |
| [Complaint](../server/src/models/Complaint.js) | `complaints` | Grievance with escalation chain and status | complaintCode, student, anonymous, category, subCategory, description, attachments, department, section, … | User |
| [ComplaintHistory](../server/src/models/ComplaintHistory.js) | `complainthistories` | Timeline of actions on one complaint | complaint, action, actorUserId, actorRole, previousStatus, newStatus, previousAuthority, newAuthority, comment, … | Complaint, User |
| [Conversation](../server/src/models/Conversation.js) | `conversations` | Chat conversation (private/group/class/club) with participants and unread counts | type, name, description, avatar, participants, admins, createdBy, lastMessage, unreadCounts, … | User, Club, Message |
| [DeviceToken](../server/src/models/DeviceToken.js) | `devicetokens` | FCM push token of an Android device, tied to a session | user, session, token, provider, platform, deviceName, appVersion, lastSeenAt, failures | User, Session |
| [DiagnosticRun](../server/src/models/DiagnosticRun.js) | `diagnosticruns` | One SOC diagnostic test run and its result (TTL 180 days) | testId, testName, testVersion, status, purpose, errorEvent, errorCode, incident, verificationBatch, … | ErrorEvent, Incident, User |
| [Discussion](../server/src/models/Discussion.js) | `discussions` | Public discussion thread with replies and upvotes | title, body, author, category, tags, club, upvotes, replies, views, … | User, Club |
| [ErrorEvent](../server/src/models/ErrorEvent.js) | `errorevents` | SOC error grouped by fingerprint (TTL 90 days after last seen) | fingerprint, code, classified, source, module, service, severity, environment, title, … | User |
| [Event](../server/src/models/Event.js) | `events` | Campus event with registrations and coordinators | title, description, category, club, organizer, startDate, endDate, registrationDeadline, venue, … | Club, User |
| [Exam](../server/src/models/Exam.js) | `exams` | Exam timetable entry for a scope of departments/years/sections | subjectCode, subjectName, date, startTime, endTime, departments, years, sections, status, … | User |
| [FacultyAttendance](../server/src/models/FacultyAttendance.js) | `facultyattendances` | One staff member per campus day attendance | faculty, date, status, department, markedBy, markedAt, note, source, autoFrom | User |
| [FacultyEarlyExit](../server/src/models/FacultyEarlyExit.js) | `facultyearlyexits` | Faculty emergency early exit request and affected periods | faculty, department, date, reason, departureTime, actualDepartureAt, requestedBy, requestedAt, status, … | User, TimetableSlot |
| [GatePass](../server/src/models/GatePass.js) | `gatepasses` | Student gate pass: approvals chain, OTP, codes, exit/return | student, department, section, passType, dayScholarOuting, subject, regarding, description, fromDate, … | User, GatePassBindGroup |
| [GatePassBindGroup](../server/src/models/GatePassBindGroup.js) | `gatepassbindgroups` | Bulk (bind) approval group of gate passes for one class | name, title, reason, createdBy, status, department, year, section, semester, … | User |
| [GateScanEvent](../server/src/models/GateScanEvent.js) | `gatescanevents` | One Windows Gate Scanner scan attempt and outcome (TTL 1 year) | scanId, guard, session, gate, device, source, state, direction, payloadDigest, … | User, Session, GatePass |
| [Holiday](../server/src/models/Holiday.js) | `holidays` | Declared holiday with hierarchical scope | reason, type, startDate, endDate, department, year, section, status, createdBy, … | User |
| [Incident](../server/src/models/Incident.js) | `incidents` | SOC incident grouping errors, security events and diagnostics | number, title, summary, category, severity, status, assessment, assignee, createdBy, … | User, ErrorEvent, SecurityLog, DiagnosticRun |
| [InnovationProject](../server/src/models/InnovationProject.js) | `innovationprojects` | Skill Wallet project (team, visibility, review, publication) | owner, mode, memberCount, title, domain, description, skills, stage, startedAt, … | User, SkillWalletAsset |
| [InnovationRecommendation](../server/src/models/InnovationRecommendation.js) | `innovationrecommendations` | Reviewer recommendation of a project for funding/incubation | project, kind, review, revision, recommendedBy, note, status, handledBy, handledAt, … | InnovationProject, ProjectReview, User |
| [JobApplication](../server/src/models/JobApplication.js) | `jobapplications` | Student application to an alumni job | job, student, poster, note, resumeUrl, referralRequested, status, posterNote, statusChangedAt | AlumniJob, User |
| [LoginHistory](../server/src/models/LoginHistory.js) | `loginhistories` | Sign-in attempts per user (TTL 90 days) | user, ip, userAgent, device, success, reason | User |
| [LoginThrottle](../server/src/models/LoginThrottle.js) | `loginthrottles` | Failed sign-in counters/locks shared by all instances (TTL) | key, kind, subject, count, lockUntil, lastAttempt, expiresAt | — |
| [LostFoundItem](../server/src/models/LostFoundItem.js) | `lostfounditems` | Lost or found item report and resolution | type, reporter, itemName, category, description, photo, location, dateTime, additionalDetails, … | User, LostFoundItem |
| [MentorshipRequest](../server/src/models/MentorshipRequest.js) | `mentorshiprequests` | Student request for alumni mentorship | student, alumni, domain, message, status, response, respondedAt, rating, review, … | User |
| [MentorshipSession](../server/src/models/MentorshipSession.js) | `mentorshipsessions` | Scheduled mentorship session | request, alumni, student, slot, agenda, scheduledAt, durationMin, mode, meetingLink, … | MentorshipRequest, User, MentorshipSlot |
| [MentorshipSlot](../server/src/models/MentorshipSlot.js) | `mentorshipslots` | Alumni open time slot for mentorship | alumni, startsAt, durationMin, mode, meetingLink, note, status, bookedBy, session | User, MentorshipSession |
| [Message](../server/src/models/Message.js) | `messages` | Chat message (encrypted body or E2E envelope), replies, read-by | conversation, sender, body, e2e, replyTo, attachment, readBy, pinnedBy, pinnedAt, … | Conversation, User, Message |
| [Notification](../server/src/models/Notification.js) | `notifications` | In-app notification per user with push delivery status (TTL 90 days) | user, type, title, message, link, read, readAt, category, eventKey, … | User |
| [NptelCertification](../server/src/models/NptelCertification.js) | `nptelcertifications` | NPTEL certificate claimed by a student (hall ticket encrypted) | student, hallTicketEnc, hallTicketHash, hallTicketLast4, courseName, courseKey, startDate, endDate, durationWeeks, … | User, SkillWalletAsset |
| [ODLeaveRequest](../server/src/models/ODLeaveRequest.js) | `odleaverequests` | On-duty / leave request with faculty/HOD/principal reviews | student, department, section, year, semester, requestType, category, fromDate, toDate, … | User |
| [OutpassOtp](../server/src/models/OutpassOtp.js) | `outpassotps` | Parent OTP for a gate pass (hashed + sealed copy) (TTL 30 days) | gatePass, student, faculty, parentMobileMasked, alternateMobile, alternateReason, otpHash, otpSealed, expiresAt, … | GatePass, User |
| [PeriodCover](../server/src/models/PeriodCover.js) | `periodcovers` | Substitute / cover arrangement for one period on one date | date, timetableSlot, period, startTime, endTime, department, year, section, semester, … | TimetableSlot, Subject, User |
| [PlatformState](../server/src/models/PlatformState.js) | `platformstates` | Single document: platform emergency mode | mode, version, message, reason, changedBy, changedAt, enteredRecoveryAt, lastHealthCheck | User |
| [PolicyAcceptance](../server/src/models/PolicyAcceptance.js) | `policyacceptances` | A user acceptance of one legal policy version | user, policyId, version, policyVersion, contentHash, status, method, consentText, privacyVersionShown, … | User, PolicyVersion |
| [PolicyVersion](../server/src/models/PolicyVersion.js) | `policyversions` | One immutable published version of Terms/Privacy | policyId, version, title, status, effectiveAt, publishedAt, requiresAcceptance, changeSummary, content, … | — |
| [PrivateDocument](../server/src/models/PrivateDocument.js) | `privatedocuments` | Metadata of a private document upload (owner, key) | name, key, mimeType, size, originalName, owner | User |
| [PrivateFile](../server/src/models/PrivateFile.js) | `privatefiles` | Bytes of a private file kept in MongoDB | key, mimeType, data | — |
| [ProfileLink](../server/src/models/ProfileLink.js) | `profilelinks` | Student external profile link (GitHub, LinkedIn...) | user, platform, displayName, url, description, visibility | User |
| [ProjectComment](../server/src/models/ProjectInteraction.js) | `projectcomments` | Comment on a Skill Wallet project | project, user, body, status, moderatedBy | InnovationProject, User |
| [ProjectContactRequest](../server/src/models/ProjectInteraction.js) | `projectcontactrequests` | Protected contact request to a project team | project, requester, owner, message, status, respondedAt | InnovationProject, User |
| [ProjectLike](../server/src/models/ProjectInteraction.js) | `projectlikes` | One like per user per Skill Wallet project | project, user | InnovationProject, User |
| [ProjectMilestone](../server/src/models/ProjectMilestone.js) | `projectmilestones` | Patent/startup/funding milestone claimed by a project team | project, kind, title, reference, claimedBy, status, decidedBy, decidedAt, decisionNote | InnovationProject, User |
| [ProjectPublicationEvent](../server/src/models/ProjectPublicationEvent.js) | `projectpublicationevents` | Append-only consent/visibility history of a project | project, actor, action, revision, from, to, note | InnovationProject, User |
| [ProjectReport](../server/src/models/ProjectInteraction.js) | `projectreports` | Content report on a project or comment | project, comment, reporter, reason, details, status, resolvedBy, action | InnovationProject, ProjectComment, User |
| [ProjectReview](../server/src/models/ProjectReview.js) | `projectreviews` | Faculty rubric review of a project revision | project, revision, reviewer, rubricVersion, criteria, totalScore, feedback, internalNotes, decision, … | InnovationProject, User |
| [ProjectRevision](../server/src/models/ProjectRevision.js) | `projectrevisions` | Immutable content revision of a project | project, number, content, editedBy, changed | InnovationProject, User |
| [PromotionBatch](../server/src/models/PromotionBatch.js) | `promotionbatches` | Semester promotion run by the Principal (with undo) | createdBy, scope, status, counts, items, undoneBy, undoneAt, undoResult | User |
| [Report](../server/src/models/Report.js) | `reports` | User report on content (moderation queue) | targetType, targetId, replyId, reporter, reason, details, status, resolution | User |
| [ReturnLocationCheck](../server/src/models/ReturnLocationCheck.js) | `returnlocationchecks` | Return-to-campus location check result (TTL 90 days) | gatePass, student, latitude, longitude, accuracy, distanceMeters, locationTimestamp, result, rejectionReason, … | GatePass, User |
| [SecurityLog](../server/src/models/SecurityLog.js) | `securitylogs` | Security events shown in Security & Logs (TTL 1 year) | event, success, actor, actorRole, targetUser, targetRole, identifier, client, device, … | User |
| [Session](../server/src/models/Session.js) | `sessions` | One signed-in device session (refresh jti, client, idle, revoke) (TTL) | user, jti, client, device, userAgent, ip, lastUsedAt, idleTimeoutMs, expiresAt, … | User |
| [SkillWalletAsset](../server/src/models/SkillWalletAsset.js) | `skillwalletassets` | Privately stored Skill Wallet file metadata | owner, kind, project, certification, storageKey, mimeType, size, width, height, … | User, InnovationProject, NptelCertification |
| [SkillWalletConfig](../server/src/models/SkillWalletConfig.js) | `skillwalletconfigs` | Single editable Skill Wallet configuration | key, domains, institutions, rubric, updatedBy | User |
| [SkillWalletDesignation](../server/src/models/SkillWalletDesignation.js) | `skillwalletdesignations` | Skill Wallet capability granted to a staff member | user, capability, scope, department, grantedBy, revokedAt, revokedBy | User |
| [SocMetric](../server/src/models/SocMetric.js) | `socmetrics` | Hourly SOC counters (TTL 35 days) | hour, key, count | — |
| [SOSAlert](../server/src/models/SOSAlert.js) | `sosalerts` | Emergency SOS raised by a user | user, department, section, type, note, location, status, acknowledgedBy, acknowledgedAt, … | User |
| [StoredFile](../server/src/models/StoredFile.js) | `storedfiles` | Uploaded public file kept in MongoDB (prod without Cloudinary) | filename, mimeType, data, size, uploadedBy, attachedAt | User |
| [StudyMaterial](../server/src/models/StudyMaterial.js) | `studymaterials` | Uploaded study material scoped to a class/subject | title, description, category, department, section, semester, year, subject, subjectName, … | Subject, User |
| [StudyMaterialChunk](../server/src/models/StudyMaterialChunk.js) | `studymaterialchunks` | Text chunk of a study material for AI retrieval | material, subject, department, section, semester, title, subjectName, fileName, page, … | StudyMaterial, Subject |
| [Subject](../server/src/models/Subject.js) | `subjects` | Subject (course) per department/semester | name, code, department, semester, year, credits, type, faculty, sections, … | User |
| [TeamInvitation](../server/src/models/TeamInvitation.js) | `teaminvitations` | Invitation to join a project team | project, inviter, invitee, status, message, expiresAt, respondedAt, cancelledBy | InnovationProject, User |
| [TeamMembership](../server/src/models/TeamMembership.js) | `teammemberships` | Accepted membership of a project team | project, user, role, status, invitation, joinedAt, endedAt, endedBy | InnovationProject, User, TeamInvitation |
| [TimetableSlot](../server/src/models/TimetableSlot.js) | `timetableslots` | Weekly timetable slot (class, day, period, subject, faculty) | subject, faculty, section, department, room, dayOfWeek, period, startTime, endTime, … | Subject, User |
| [TrackerPing](../server/src/models/TrackerPing.js) | `trackerpings` | Last contact from each GPS tracker device | lastSeenAt, lastResult, lastAcceptedAt, bus, received, accepted, lastRejects | Bus |
| [TransportAssignment](../server/src/models/TransportAssignment.js) | `transportassignments` | User route/bus/boarding stop assignment | user, route, bus, stop, assignedBy | User, BusRoute, Bus |
| [UploadQuota](../server/src/models/UploadQuota.js) | `uploadquotas` | Per-user per-day upload counter (TTL) | user, day, count, bytes, expiresAt | User |
| [User](../server/src/models/User.js) | `users` | Every account: role, academic placement, policies, security and push fields | name, title, gender, email, password, role, department, year, section, … | Club, User, Session |

The `User` model has many more fields than shown: academic placement (`department`, `year`, `section`, `semester`, `teachingYears`, `teachingSections`, `inChargeYear`, `inChargeSemester`, `rollNo`, `employeeId`, `stayType`, `parentPhone`), admin access (`policyManaged`, `policies`, `delegation`), sign-in state (`mustChangePassword`, `termsAcceptancePending`, `failedLogins`, `lockUntil`, `tokenVersion`), soft delete (`deletedAt`, `purgeAt`) and `notificationPrefs`. Read [User.js](../server/src/models/User.js) before changing accounts.

### 5.2 Relationship diagrams

`User` is referenced by almost every model (author, owner, reviewer…). The diagrams below show only the main links in each domain.

**Users, sessions and academics**

```mermaid
erDiagram
  User ||--o{ Session : "signs in on"
  User ||--o{ DeviceToken : "registers"
  Session ||--o{ DeviceToken : "owns"
  User ||--o{ LoginHistory : "has"
  User ||--o{ Notification : "receives"
  User ||--o{ PolicyAcceptance : "accepts"
  PolicyVersion ||--o{ PolicyAcceptance : "is accepted in"
  User }o--o{ Club : "member of"
  Subject }o--o{ User : "taught by faculty"
  TimetableSlot }o--|| Subject : "teaches"
  TimetableSlot }o--o| User : "faculty"
  StudyMaterial }o--|| Subject : "for"
  StudyMaterialChunk }o--|| StudyMaterial : "slice of"
  Exam }o--|| User : "created by"
  Holiday }o--|| User : "declared by"
  PromotionBatch }o--|| User : "run by"
```

**Attendance and timetable**

```mermaid
erDiagram
  TimetableSlot ||--o{ AttendanceSession : "snapshotted as"
  AttendanceSession ||--o{ AttendanceRecord : "contains"
  AttendanceSession }o--o| PeriodCover : "covered by"
  PeriodCover }o--|| TimetableSlot : "for"
  AttendanceRecord }o--|| User : "student"
  AttendanceRecord }o--|| Subject : "subject"
  AttendanceRecord }o--o| ODLeaveRequest : "excused by"
  AttendanceRecord }o--o| Exam : "auto-marked for"
  AttendanceCorrectionRequest }o--|| User : "student"
  AttendanceCorrectionRequest }o--|| Subject : "subject"
  ODLeaveRequest }o--|| User : "student"
  FacultyAttendance }o--|| User : "faculty"
  FacultyEarlyExit }o--|| User : "faculty"
  FacultyEarlyExit }o--o{ TimetableSlot : "affects"
```

**Gate pass and transport**

```mermaid
erDiagram
  User ||--o{ GatePass : "student requests"
  GatePassBindGroup ||--o{ GatePass : "groups"
  GatePass ||--o{ OutpassOtp : "parent OTP"
  GatePass ||--o{ ReturnLocationCheck : "return checks"
  GatePass ||--o{ GateScanEvent : "scanned in"
  User ||--o{ GateScanEvent : "guard"
  Session ||--o{ GateScanEvent : "scanner session"
  BusRoute ||--o{ Bus : "assigned to"
  BusRoute |o--o| BusRoute : "return route"
  Bus ||--o{ BusTrip : "runs"
  BusRoute ||--o{ BusTrip : "follows"
  BusTrip ||--o{ BusLocation : "positions"
  BusTrip ||--o{ BusStopEvent : "stop events"
  Bus ||--o| TrackerPing : "tracker contact"
  User ||--o{ TransportAssignment : "rides"
  TransportAssignment }o--|| BusRoute : "route"
  TransportAssignment }o--o| Bus : "bus"
```

**Chat, social and community**

```mermaid
erDiagram
  Conversation ||--o{ Message : "contains"
  Conversation }o--o{ User : "participants"
  Conversation }o--o| Club : "linked club"
  Message }o--|| User : "sender"
  Message }o--o| Message : "reply to"
  User ||--o{ ChatDevice : "E2E keys"
  Club ||--o{ Event : "hosts"
  Club ||--o{ Discussion : "has"
  Announcement }o--|| User : "author"
  Achievement }o--o| Announcement : "announced in"
  Achievement }o--o{ User : "students"
  Discussion }o--|| User : "author"
  Event }o--o{ User : "registrations"
  Complaint ||--o{ ComplaintHistory : "timeline"
  Complaint }o--|| User : "student"
  LostFoundItem }o--|| User : "reporter"
  SOSAlert }o--|| User : "raised by"
  Report }o--|| User : "reporter"
```

**Alumni network**

```mermaid
erDiagram
  User ||--o| AlumniProfile : "profile"
  AlumniImportBatch ||--o{ AlumniInvite : "creates"
  AlumniInvite }o--o| User : "claimed as"
  User ||--o{ AlumniJob : "posts"
  AlumniJob ||--o{ JobApplication : "receives"
  User ||--o{ AlumniEvent : "creates"
  AlumniEvent ||--o{ AlumniEventRsvp : "rsvps"
  MentorshipRequest ||--o{ MentorshipSession : "leads to"
  MentorshipSlot |o--o| MentorshipSession : "booked as"
  User ||--o{ MentorshipSlot : "alumni offers"
  Chapter ||--o{ ChapterMember : "members"
  Chapter ||--o{ ChapterPost : "posts"
  ChapterPost ||--o{ ChapterComment : "comments"
```

**Skill Wallet**

```mermaid
erDiagram
  User ||--o{ InnovationProject : "owns"
  InnovationProject ||--o{ TeamMembership : "team"
  InnovationProject ||--o{ TeamInvitation : "invites"
  TeamInvitation |o--o| TeamMembership : "accepted as"
  InnovationProject ||--o{ ProjectRevision : "revisions"
  InnovationProject ||--o{ ProjectReview : "reviews"
  ProjectReview ||--o{ InnovationRecommendation : "recommends"
  InnovationProject ||--o{ ProjectMilestone : "milestones"
  InnovationProject ||--o{ ProjectPublicationEvent : "consent history"
  InnovationProject ||--o{ ProjectLike : "likes"
  InnovationProject ||--o{ ProjectComment : "comments"
  InnovationProject ||--o{ ProjectReport : "reports"
  InnovationProject ||--o{ ProjectContactRequest : "contact requests"
  InnovationProject }o--o| SkillWalletAsset : "image"
  User ||--o{ NptelCertification : "claims"
  NptelCertification ||--o{ CertificationReview : "history"
  NptelCertification }o--o| SkillWalletAsset : "image"
  User ||--o{ ProfileLink : "links"
  User ||--o{ SkillWalletDesignation : "capabilities"
```

**Admin, security and monitoring (SOC)**

```mermaid
erDiagram
  User ||--o{ SecurityLog : "actor or target"
  User ||--o{ AuditLog : "actor or target"
  User ||--o{ Activity : "does"
  ErrorEvent ||--o{ DiagnosticRun : "tested by"
  Incident }o--o{ ErrorEvent : "groups"
  Incident }o--o{ SecurityLog : "groups"
  Incident }o--o{ DiagnosticRun : "uses"
  PlatformState }o--o| User : "changed by"
  User ||--o{ UploadQuota : "daily quota"
  User ||--o{ StoredFile : "uploads"
  User ||--o{ PrivateDocument : "owns"
  User ||--o{ AIConversation : "chats"
  User ||--o{ AIUsageLog : "usage"
```

Models with no references and not shown above: `LoginThrottle`, `SocMetric`, `PrivateFile`, `AttendanceFlow` (only `setBy`), `SkillWalletConfig`.

---

## 6. Environment variables

**Where they are read.** Most through [config/env.js](../server/src/config/env.js) into the `env` object. Some modules read `process.env` directly (transport, routing, rate limits, FCM, Turnstile, SOC, private documents, sign-in key). Bus-tracking values are read on every call, so a restart is not even needed for some of them. The template with comments is [server/.env.example](../server/.env.example). **Never commit `server/.env`** (it is git-ignored by the pattern `server/.env*`).

"Required" means the server refuses to start in production without it. Everything else has a default or simply switches a feature off.

### 6.1 Core, database and security

| Name | Required? | Default | Purpose |
|---|---|---|---|
| `NODE_ENV` | Set `production` in prod | – | Turns on production behaviour (secret checks, HTTPS, cookies prefixes, error masking) |
| `PORT` | No | `5000` | HTTP port |
| `APP_TIMEZONE` | No | `Asia/Kolkata` | Campus time zone for class days and reminders |
| `DB_TARGET` | No | `local` | `local` uses `MONGO_URI`, `atlas` uses `MONGO_URI_ATLAS` |
| `MONGO_URI` | No | `mongodb://127.0.0.1:27017/campusconnect` | Local MongoDB connection string |
| `MONGO_URI_ATLAS` | Yes if `DB_TARGET=atlas` | – | Atlas connection string |
| `CLIENT_URL` | No | `http://localhost:5173` | Allowed browser origins (comma-separated): CORS, socket CORS, CSRF origin check |
| `APP_URL` | No | first `CLIENT_URL` | Public web URL (HTTPS redirect target, links) |
| `CLIENT_DIST_DIR` | No | `../../client/dist` | Folder of the built website to serve |
| `JWT_ACCESS_SECRET` | **Yes** | dev default | Signs access tokens (HS256) |
| `JWT_REFRESH_SECRET` | **Yes** | dev default | Signs refresh tokens |
| `JWT_ACCESS_EXPIRES` | No | `15m` | Access token lifetime |
| `JWT_REFRESH_EXPIRES` | No | `7d` | Refresh token lifetime |
| `CHAT_ENCRYPTION_KEY` | **Yes** | dev default | Encrypts chat bodies at rest. **Changing it makes old messages unreadable** unless the old key is in `CHAT_ENCRYPTION_KEYS_OLD` |
| `CHAT_ENCRYPTION_KEYS_OLD` | No | empty | Comma-separated older chat keys, used only for reading |
| `LOGIN_RSA_PRIVATE_KEY` | No | new key per process | PEM key for the encrypted web sign-in password. Set it when running more than one instance |
| `FORCE_HTTPS` | No | on in production | HTTPS redirect/refusal, HSTS, CSP upgrade |
| `TRUST_PROXY` | No | `1` in production, off in dev | Number of proxy hops to trust (1 = Render, 2 = Cloudflare + Render) |
| `CONSOLE_ALLOWED_NETWORKS` | No | `127.0.0.1,::1` | IPs/CIDRs from which the IT support account works |
| `WEB_IDLE_TIMEOUT_MINUTES` | No | `2` (1–1440) | Idle limit for student and IT support web sessions |
| `ALLOW_SELF_SIGNUP` | No | `false` | Enables public student sign-up |
| `USER_DELETE_GRACE_HOURS` / `USER_DELETE_GRACE_DAYS` | No | 15 days | Restore window for deleted accounts (hours wins) |
| `PASSWORD_RESET_MINUTES` | No | `15` | Reset link lifetime (email reset is retired) |
| `PLATFORM_MODE_OVERRIDE` | No | – | `normal` forces normal mode (break-glass) |
| `COLLEGE_NAME` | No | `VEXON` | Heading on generated PDFs |
| `ALLOW_SEED_IN_PROD` | No | – | `yes-i-am-sure` overrides the seed guard. Do not use |

### 6.2 Uploads and storage

| Name | Required? | Default | Purpose |
|---|---|---|---|
| `UPLOAD_DIR` | No | `uploads` | Local public upload folder (relative to the working directory) |
| `MAX_UPLOAD_MB` | No | `5` | Max upload size |
| `UPLOAD_DAILY_MAX_FILES` / `UPLOAD_DAILY_MAX_MB` | No | `60` / `150` | Per-user daily upload quota |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | No | – | All three set → public images go to Cloudinary |
| `PRIVATE_DOCUMENT_URL_SECRET` | No | derived from access secret | HMAC key for private document links |
| `PRIVATE_DOCUMENT_URL_MINUTES` | No | `30` (1–240) | Lifetime of a private document link |
| `SKILL_WALLET_PRIVATE_STORAGE` | No | `db` in prod, `disk` in dev | Where private files live |
| `SKILL_WALLET_PRIVATE_DIR` | No | `private-uploads` | Disk folder for private files |
| `SKILL_WALLET_ASSET_URL_SECRET`, `SKILL_WALLET_ASSET_URL_MINUTES` | No | derived / `10` | Signed Skill Wallet asset URLs |
| `SKILL_WALLET_CERT_MAX_MB`, `SKILL_WALLET_IMAGE_MAX_MB`, `SKILL_WALLET_MAX_IMAGE_PIXELS`, `SKILL_WALLET_MAX_IMAGE_DIMENSION`, `SKILL_WALLET_MIN_IMAGE_DIMENSION`, `SKILL_WALLET_WEBP_QUALITY` | No | 5, 5, 40M, 8000, 64, 85 | Image limits and encoding |
| `SKILL_WALLET_INVITE_EXPIRY_DAYS`, `SKILL_WALLET_MAX_TEAM_SIZE`, `SKILL_WALLET_ORPHAN_ASSET_HOURS` | No | 14, 8, 24 | Team and clean-up rules |
| `SKILL_WALLET_WRITE_LIMIT`, `_UPLOAD_LIMIT`, `_INVITE_LIMIT`, `_COMMENT_LIMIT`, `_CONTACT_LIMIT`, `_PUBLIC_LIMIT` (all prefixed `SKILL_WALLET_`) | No | 60, 20, 20, 20, 10, 300 | Rate limits |

### 6.3 E-mail, push, alerts, CAPTCHA, SMS/OTP

| Name | Required? | Default | Purpose |
|---|---|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No | –, 587, false, –, –, built-in | Outgoing mail (nodemailer). Empty host = mail off |
| `RESEND_API_KEY`, `SECURITY_ALERT_FROM`, `SECURITY_ALERT_TO` | No | – | Security alert e-mails through Resend |
| `FCM_SERVICE_ACCOUNT` / `FCM_SERVICE_ACCOUNT_FILE` | No | – | Firebase service account (raw/base64 JSON, or file path). Without it push is off |
| `EXPO_ACCESS_TOKEN` | No | – | Optional Expo push token (older Expo app) |
| `DIGEST_TIME` | No | `17:30` | Time of the daily attendance digest |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `TURNSTILE_HOSTNAMES` | No | – | Cloudflare Turnstile CAPTCHA on web sign-in |
| `LOGIN_CAPTCHA_RATE_LIMIT` | No | `300` | Browser sign-in failure ceiling per 15 min when CAPTCHA is on |
| `OTP_SMS_ENABLED` | No | `false` | Send parent OTPs by SMS (off: admins read OTPs in Security & Logs) |
| `OTP_PROVIDER` | No | `college_sms` | OTP sender |
| `OTP_EXPIRY_MINUTES`, `OTP_LENGTH`, `OTP_MAX_ATTEMPTS`, `OTP_RESEND_COOLDOWN_SECONDS` | No | 10, 4, 5, 60 | OTP rules |
| `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_OTP_TEMPLATE_ID`, `SMS_EXIT_TEMPLATE_ID`, `SMS_API_URL` | No | –, –, –, –, vendor HTTPS URL | SMS vendor settings |
| `SMS_ALLOW_INSECURE_HTTP` | No | `false` | Allow a plain-HTTP SMS endpoint (warns) |
| `SMS_TEST_RATE_LIMIT` | No | `5` | IT support SMS tests per 15 min |

### 6.4 Gate pass and location

| Name | Default | Purpose |
|---|---|---|
| `COLLEGE_LATITUDE`, `COLLEGE_LONGITUDE` | campus coordinates in code | Centre of the return-to-campus geofence |
| `LOCATION_GEOFENCE_RADIUS_METERS` | `500` | Geofence radius |
| `LOCATION_MAX_ACCURACY_METERS`, `LOCATION_MAX_AGE_SECONDS` | `50`, `30` | Accepted reading quality |
| `RETURN_CREDENTIAL_MINUTES`, `RETURN_OVERRIDE_MINUTES` | `15`, `60` | Lifetime of return codes |
| `GATE_CODE_BATCH_SIZE`, `GATE_CODE_BATCH_INTERVAL_MS`, `GATE_CODE_RETRY_MAX_MS` | `5`, `10000`, `300000` | Bulk approval code queue |
| `GATE_SCAN_RATE_LIMIT` | `600` | Gate Scanner scans per minute per guard |

### 6.5 Bus tracking (all optional)

| Name | Default | Purpose |
|---|---|---|
| `MAP_STYLE_URL`, `MAP_ATTRIBUTION`, `MAP_CSP_ORIGINS` | OpenFreeMap | Map tiles and the origins added to the CSP |
| `TRANSPORT_STUDENT_VISIBILITY` | `all` | `assigned` = students see only their bus |
| `TRANSPORT_LIVE_SECONDS`, `TRANSPORT_STALE_SECONDS` | 60, 300 | Live / stale thresholds |
| `TRANSPORT_LOCATION_RETENTION_DAYS`, `TRANSPORT_JOURNEY_RETENTION_DAYS` | 7, 365 | TTL of GPS history and journey history (read when the model loads) |
| `GPS_MAX_AGE_SECONDS`, `GPS_MAX_FUTURE_SECONDS`, `GPS_MAX_ACCURACY_M`, `GPS_MAX_SPEED_MPS`, `GPS_MIN_INTERVAL_MS`, `GPS_HISTORY_INTERVAL_MS` | 120, 30, 100, 33, 2000, 10000 | GPS fix validation and history sampling |
| `TRIP_IDLE_MINUTES`, `TRIP_MAX_HOURS`, `TRACKING_LOST_MINUTES`, `BUS_APPROACHING_MINUTES` | 15, 5, 5, 5 | Trip sweeper and alerts |
| `STOP_ARRIVAL_RADIUS_M`, `STOP_ARRIVAL_MAX_ACCURACY_M`, `STOP_ARRIVAL_CONFIRM_FIXES`, `STOP_DWELL_SPEED_MPS`, `STOP_DEPARTURE_MARGIN_M` | 50, 50, 2, 2, 30 | Stop arrival detection |
| `ROUTE_OFF_ROUTE_M`, `TRIP_MIN_TRAVEL_M`, `TRIP_AUTO_COMPLETE` | 500, 1000, true | Off-route and auto-complete |
| `ETA_DEFAULT_SPEED_KMH`, `ETA_DWELL_SECONDS`, `ETA_HISTORY_MIN_TRIPS`, `TRANSPORT_REPORT_MIN_TRIPS`, `TRANSPORT_ON_TIME_MINUTES` | 20, 30, 3, 3, 5 | ETA and reports |
| `ROUTE_DETOUR_MIN_M`, `ROUTE_DETOUR_REFRESH_M`, `ROUTE_DETOUR_MAX_AGE_SECONDS`, `ROUTE_DETOUR_WAIT_MS` | 75, 150, 300, 2500 | Detour paths |
| `ROUTING_OSRM_URL`, `ROUTING_OSRM_PROFILE`, `ROUTING_TIMEOUT_MS`, `ROUTING_MAX_SNAP_M`, `ROUTING_MIN_INTERVAL_MS` | public OSRM demo, `driving`, 10000, 250, 1100 | Road routing server |
| `ROUTE_GEOMETRY_MAX_STOP_OFFSET_M` | – | Stop-to-geometry tolerance (read in the transport controller) |
| `TRACKER_WEBHOOK_SECRET` | – | HMAC secret for the GPS tracker webhook (webhook disabled when empty) |
| `TRACKER_AUTO_TRIPS`, `TRIP_AUTO_START_M`, `TRIP_AUTO_PARK_M`, `TRIP_AUTO_PARK_MINUTES`, `TRIP_AUTO_PAUSE_MINUTES`, `TRIP_AUTO_COLLEGE_M` | true, 500, 150, 10, 30, 1500 | Automatic trips for tracker buses |
| `LOCATION_RATE_LIMIT`, `ROUTING_RATE_LIMIT`, `TRACKER_RATE_LIMIT` | 60, 10, 1200 | Per-minute rate limits |

### 6.6 Study Assistant (Groq), alumni, SOC, other limits

| Name | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | – | Groq key; assistant unavailable without it |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | Model name |
| `AI_WEB_SEARCH_ENABLED` | true | Allow Groq browser search |
| `AI_MAX_MESSAGE_LENGTH`, `AI_MAX_OUTPUT_TOKENS`, `AI_REQUEST_TIMEOUT_MS`, `AI_MAX_RETRIES` | 4000, 1500, 30000, 2 | Request limits |
| `AI_RATE_LIMIT_PER_MINUTE`, `AI_RATE_LIMIT_PER_HOUR` | 10, 60 | Per-user limits |
| `AI_MAX_CONVERSATION_MESSAGES`, `AI_HISTORY_MESSAGES`, `AI_MAX_CONCURRENT`, `AI_MAX_QUEUE`, `AI_RAG_CHUNKS` | 30, 10, 20, 100, 6 | Context and concurrency |
| `AI_INDEX_IN_TESTS` | – | Lets tests run the PDF indexer |
| `LOCAL_AI_*` (about 35 names) | – | Self-hosted AI module in `server/ai/` – documented in [11 · AI assistant](11-ai-assistant.md) |
| `ALUMNI_JOBS_REQUIRE_APPROVAL`, `ALUMNI_EVENTS_REQUIRE_APPROVAL`, `ALUMNI_AUTO_VERIFY_IMPORTED`, `ALUMNI_CHAPTER_AUTOJOIN` | false, true, true, true | Alumni moderation switches |
| `ALUMNI_INVITE_EXPIRES_DAYS`, `MENTORSHIP_REQUEST_EXPIRY_DAYS`, `MENTORSHIP_MAX_PENDING_PER_STUDENT`, `ALUMNI_IMPORT_MAX_ROWS`, `ALUMNI_JOBS_PER_ALUMNI_PER_DAY` | 14, 14, 3, 2000, 5 | Alumni limits |
| `SOC_CAPTURE_ENABLED` | true | Turn SOC error capture off with `false` |
| `SOC_ENVIRONMENT` | `NODE_ENV` | Environment label on SOC records |
| `SOC_VERIFY_WINDOW_MS`, `SOC_DIAG_MAX_CONCURRENT`, `SOC_RUN_RATE_LIMIT` | 900000, 3, 60 | Diagnostics |
| `BACKUP_STATUS_FILE` | – | Path of a backup status file shown in platform health |
| `REFRESH_RATE_LIMIT` | 100 | Failed refreshes per 15 min per IP |

### 6.7 Script and test-only variables

| Name | Used by | Purpose |
|---|---|---|
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_NAME`, `SUPER_ADMIN_PASSWORD` | `scripts/create-console-account.mjs` | Credentials of the IT support account to create (set only in the shell, never in files) |
| `TEST_MONGO_URI` | `tests/helpers.js` | Test DB (default `mongodb://127.0.0.1:27017/cmp_test`) |
| `TEST_AI_FAKE_SECRET_KEY` | one AI test | Fake value used to check secret redaction |

---

## 7. Roles and access control

### 7.1 Roles

Defined in [constants.js](../server/src/constants.js) `ROLES`: `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `alumni`, `coe`, `office`, `transport`, `super_admin`.

| Concept | Where | Meaning |
|---|---|---|
| `super_admin` ("IT support") | `SUPER_ADMIN_ROLE` | Platform administrator. Created **only** by `scripts/create-console-account.mjs`, works only from `CONSOLE_ALLOWED_NETWORKS`, confined to `/console/*` plus read-only views. Sensitive actions need password re-entry within 5 minutes (`requireRecentReauth`) |
| `admin` | – | College administrator. Either **legacy** (unrestricted) or **policy-managed** (`policyManaged: true`, only the modules ticked by IT support) |
| College-wide roles | `COLLEGE_WIDE_ROLES` = admin, principal, chairman, dean, ao | See every department. All except admin are read-only for academics |
| Confined roles | `middleware/coeGuard.js` | `coe`, `office`, `transport`, `super_admin` can reach only an allow-list of paths |
| Department scope | `HOD_ROLES` | HOD sees only their department |
| Faculty scope | `utils/academicScope.js` | Faculty see only classes they teach (from the timetable) and their class in-charge class |

Many other role groups (`ATTENDANCE_VIEW_ROLES`, `TRANSPORT_VIEW_ROLES`, `PEOPLE_DIRECTORY_ROLES`…) live in `constants.js`. Always reuse them instead of writing new lists.

### 7.2 Layers of checks

```mermaid
flowchart TD
  REQ["Authenticated request (req.user loaded fresh from DB)"] --> SG["staffGrantGuard<br/>staff with extra policy: set req.policyGrant"]
  SG --> CG{"Role confined?<br/>coe / office / transport / super_admin"}
  CG -- "yes, path not allowed and no grant" --> D1["403"]
  CG -- "no, or allowed" --> AP{"Policy-managed admin?"}
  AP -- "yes, module/action not held" --> D2["403 POLICY_DENIED + SecurityLog"]
  AP -- "no, or held" --> AU{"Route authorize(...roles)"}
  AU -- "role not listed (and no admin grant)" --> D3["403"]
  AU -- ok --> CT["Controller: data scope checks<br/>(department, class, ownership)"]
  CT --> OK["Response"]
```

1. **Authentication** (`protect`): valid token + live session + active account.
2. **Confinement** (`confinedRoleGuard`): deny-by-default allow-lists for confined roles.
3. **Module policies** (`adminPolicyGuard` + [policies.js](../server/src/policies.js)): a policy-managed admin may use a route only if it holds a `(module, action)` pair mapped to that route. The modules shown as checkboxes come from [constants/adminModules.js](../server/src/constants/adminModules.js). Fine-grained modules (attendance, timetable, staff_attendance, staff_management, events, clubs, user_management, security_logs, activity_logs) have actions such as `view`, `create`, `edit`, `export`; every other module has a single `use` action.
4. **Role check** (`authorize(...roles)` on each route).
5. **Data scope** inside controllers and `utils/*Scope.js` (department, class, ownership).

**Staff grants.** IT support (or an admin holding `user_management.policies`) can give staff roles (`faculty`, `hod`, `principal`, `dean`, `ao`, `chairman`, `office`, `coe`) extra access from `STAFF_GRANTABLE` (attendance view/create, user_management view/create/edit/suspend/export, staff_management view, security/activity logs view). Grants only add access and can never be used to delegate further.

**Delegation.** A policy-managed admin can hand out only policies it holds, at a scope no wider than its own (`exceedsAuthority`). `user.delegation` can further narrow which roles it may create or assign (`rolesFor`, `withinRoleLimit`). IT support may grant anything in the catalogue.

Policies are read from the database on every request, so revoking one takes effect on the next request. Socket.io uses the same token check; policy-managed admins join room `role:admin_policy` instead of `role:admin`.

More detail on security is in [13 · Security](13-security.md).

---

## 8. Running the server locally

### 8.1 npm scripts ([package.json](../server/package.json))

| Script | Command | Notes |
|---|---|---|
| `npm run dev` | `nodemon src/server.js` | Restarts on file changes |
| `npm start` | `node src/server.js` | Production start |
| `npm run seed` | `node src/seed/seed.js` | **WIPES** the users, clubs, events, announcements, discussions, notifications, reports, activities, subjects, timetable, attendance, correction requests, gate passes, lost-and-found, conversations, messages, sessions and login history collections, then inserts demo data |
| `npm run seed:academic` | `node src/seed/academic.js` | Demo academic data |
| `npm run seed:alumni` | `node src/seed/alumniUsers.js` | Demo alumni logins (upsert only) |
| `npm run migrate:academic` | `node scripts/migrate-academic-year.mjs` | Dry run; add `-- --apply` to write |
| `npm run migrate:break-periods` | `node scripts/fix-break-periods.mjs` | Dry run; add `-- --apply` to write |
| `npm test` | `node --test --test-concurrency=1 "tests/*.test.js"` | All tests, one file at a time |
| `npm run ai:status` / `ai:stop` / `ai:resume` | `node ai/aictl.mjs …` | Self-hosted AI control (chapter 11) |

### 8.2 Steps

1. Install **Node.js 24** (`engines: "24.x"`) and, for local data, MongoDB Community Server.
2. `cd server && npm install`.
3. Copy `.env.example` to `.env`. For local work the defaults are enough. Keep `DB_TARGET=local` unless you deliberately want Atlas.
4. Optional demo data: `npm run seed` – **only against a local throw-away database**. `utils/seedGuard.js` refuses when `NODE_ENV=production`, `DB_TARGET=atlas`, or the URI looks like Atlas (`mongodb+srv://` or `*.mongodb.net`). Never set `ALLOW_SEED_IN_PROD`.
5. `npm run dev`. Wait for both log lines `[db] MongoDB connected` and `[api] CampusConnect API listening on http://localhost:5000`.
6. Check `http://localhost:5000/api/health`.
7. Run the website dev server (chapter 06) – it talks to `http://localhost:5000`.

> The original developer runs the local server against **Atlas** (`DB_TARGET=atlas`). If you do the same, you are working on real data: do not seed, and run migration scripts in dry-run mode first.

### 8.3 Creating the IT support account

```bash
cd server
SUPER_ADMIN_EMAIL='it@example.edu' SUPER_ADMIN_PASSWORD='<strong password>' node scripts/create-console-account.mjs
```

Sign in from an address inside `CONSOLE_ALLOWED_NETWORKS` (localhost by default).

---

## 9. Tests

**What they are.** 133 integration test files in [server/tests](../server/tests) plus three helpers (`helpers.js`, `announcement-fixtures.js`, `skill-wallet-fixtures.js`). They use Node's built-in runner (`node:test`) and `node:assert/strict` – no Jest or Mocha.

**How they work.** [tests/helpers.js](../server/tests/helpers.js):

- sets `NODE_ENV=test`, test JWT secrets, and **switches off** SMTP, SMS, Resend and OSRM so tests never reach real services;
- points `MONGO_URI` at `TEST_MONGO_URI` or `mongodb://127.0.0.1:27017/cmp_test`, and **refuses to run unless the database name ends with `_test`**;
- `startServer()` connects, **drops the test database**, runs `syncIndexes()`, then starts the real Express app + Socket.io on a random port;
- returns a context with `createUser()`, `request(method, path, {token, body, cookie})`, login and socket helpers, and `stop()` (drops the DB again).

So tests need a **local MongoDB running** (a standalone `mongod` is fine; `withTransaction` falls back to no transaction).

**Run**

```bash
cd server
npm test                                  # all files, one at a time
node --test tests/gate-scanner.test.js    # one file
```

`--test-concurrency=1` matters: all files share the same `cmp_test` database.

**Organisation.** Roughly one file per feature (`attendance-*`, `gatepass-*`, `transport-*`, `chat-*`, `skill-wallet-*`, `alumni-*`, `local-ai-*`…) and several security regression files (`security-audit*`, `csrf-*`, `force-https`, `input-hardening`, `fuzz-regressions`, `error-disclosure`). The full list is in the [file map](file-map/server-core.md#servertests).

---

## 10. How to add a model or a service safely

### New model

1. Create `server/src/models/MyThing.js`: `const schema = new Schema({...}, { timestamps: true }); export default mongoose.model('MyThing', schema);`.
2. Use `ref: 'User'` (etc.) for links, `enum` for fixed values, `maxlength` on strings, and `required` where it matters.
3. Declare indexes with `schema.index(...)`. They are created at start-up by `syncIndexes()`. **Warning:** `syncIndexes()` also **drops** indexes that exist in MongoDB but are no longer declared. Renaming or removing an index in code removes it from production on the next deploy. Unique indexes fail to build if existing data has duplicates – clean the data first with a dry-run script.
4. Add a TTL index (`expireAfterSeconds`) only if the data really may disappear.
5. If it stores personal data, consider the privacy policy (chapter 13) and the SOC redaction rules.
6. If the seed should reset it, add it to `seed/seed.js` (and remember seeds wipe data).
7. Add a test using `tests/helpers.js`.

### New service

1. Put shared business logic in `server/src/services/<area>.js` (or a sub-folder). Keep HTTP details (req/res) in controllers.
2. Read configuration through `env` in `config/env.js`. If you add a variable, add it to `env.js` with a safe default, to `.env.example` with a comment, and to [section 6](#6-environment-variables).
3. Throw `ApiError` for user-facing errors; never put secrets or internals in messages.
4. For external calls: put a timeout on them, never log keys or message bodies, and make the feature switch off cleanly when its variable is missing (the pattern used by `fcm.js`, `mailer.js` and `turnstile.js`).
5. For a background job: `registerJob` + `runJob` + `.unref()` in `server.js`.
6. For live updates: use `emitTo`, `emitToUsers` or `emitToRoles` from `config/socket.js`, and send only IDs where possible (clients refetch through REST). Document new events in [05 · Sockets](05-sockets.md).
7. For notifications: call `notifyUsers` / `notifyRoles` from `utils/notify.js` (stores, emits, pushes).
8. For writes across several collections: use `withTransaction`.
9. For new admin routes: add the route rule to `middleware/adminPolicy.js` (otherwise policy-managed admins get `POLICY_DENIED` for it), and, if confined roles need it, to `middleware/coeGuard.js`.

---

## 11. Common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| `Missing required environment variable: JWT_ACCESS_SECRET` at start | `NODE_ENV=production` without secrets | Set the three required secrets |
| `DB_TARGET=atlas but MONGO_URI_ATLAS is not set` | Switched to Atlas without the URI | Add the URI or set `DB_TARGET=local` |
| `[db] Could not connect … attempt 5/5` then exit | MongoDB not running, or IP not on Atlas Network Access list | Start `mongod`, or allow your IP in Atlas |
| Start-up stops in `syncPolicyVersions` | A published legal content file was edited | Never edit a deployed version; add a new version file + registry entry |
| Port 5000 already in use (Windows) | An old `node` process still listens | Stop it; then check the `listening` log line, not only `/api/health` |
| Every browser write returns 403 `CSRF_REJECTED` | Missing/mismatched `X-CSRF-Token`, or origin not in `CLIENT_URL` | Fix `CLIENT_URL`/`APP_URL`; client must echo the CSRF cookie |
| 403 `ORIGIN_BLOCKED` in production | Front-end origin not listed | Add it to `CLIENT_URL` |
| All visitors locked out together after deploy behind Cloudflare | Wrong `TRUST_PROXY` hop count (everyone shares the proxy IP) | Set `TRUST_PROXY=2` for Cloudflare + Render |
| Old chat messages show as unreadable | `CHAT_ENCRYPTION_KEY` changed | Put the old key in `CHAT_ENCRYPTION_KEYS_OLD` |
| Web sign-in answers `LOGIN_KEY_STALE` ("Sign-in key changed") after a restart | No `LOGIN_RSA_PRIVATE_KEY`, so a new key is generated per process | Set the key (only affects the sign-in form; the client fetches the new key and retries) |
| Push never arrives | FCM not configured | Look for `[fcm] push disabled` at start; run `node scripts/check-fcm.mjs` |
| Tests refuse to run | DB name does not end with `_test` | Use the default or a `*_test` `TEST_MONGO_URI` |
| An index disappeared in production | It was removed/renamed in a schema; `syncIndexes()` dropped it | Re-declare the index |

Next: **[04 · API reference →](04-api-reference.md)**
