# 04 — HTTP API reference

**Summary.** The server is one Express app ([server/src/app.js](../server/src/app.js)) that serves a JSON API under `/api`, uploaded files under `/uploads`, and the built web app (`client/dist`) for every other path. Almost every endpoint is declared in [server/src/routes/index.js](../server/src/routes/index.js) (about 2,400 lines). Four smaller routers (console, gate scanner, Skill Wallet, alumni) and the self-hosted "AI Doubts" router are mounted from there or from `app.js`. Every request passes the same chain: security headers → body parsing and sanitising → global rate limit → CSRF/origin guard → public routes → `protect` (JWT) → several "gates" → role checks → validators → controller.

This chapter lists **all 571 endpoints** (counted from the route files on disk), explains how a request is authenticated, what an error looks like, and how to add a new endpoint safely.

## Contents

1. [Where the API lives](#1-where-the-api-lives)
2. [The request pipeline](#2-the-request-pipeline)
3. [Authentication: tokens, cookies, CSRF, clients](#3-authentication-tokens-cookies-csrf-clients)
4. [Roles and role groups used in the tables](#4-roles-and-role-groups-used-in-the-tables)
5. [Response and error shape, pagination](#5-response-and-error-shape-pagination)
6. [File uploads](#6-file-uploads)
7. [Rate limits](#7-rate-limits)
8. [Sequence diagrams](#8-sequence-diagrams)
9. [How to add a new endpoint safely](#9-how-to-add-a-new-endpoint-safely)
10. [Common problems](#10-common-problems)
11. [Complete endpoint table](#11-complete-endpoint-table)

---

## 1. Where the API lives

| Piece | File | Mounted at | Notes |
|---|---|---|---|
| Express app factory `createApp()` | [server/src/app.js](../server/src/app.js) | — | Helmet, CORS, JSON/body parsing, sanitisers, `/uploads`, `/api`, SPA fallback, error handler. |
| HTTP server + Socket.io start-up | [server/src/server.js](../server/src/server.js) | — | Connects MongoDB, calls `createApp()`, `http.createServer(app)`, `initSocket(server)`, starts background jobs, listens on `PORT`. |
| Health check | `app.js` (inline) | `GET /api/health` | Returns `{ status: 'ok', time }`. No auth, no database call. Registered **before** the API rate limiter and CSRF guard. |
| Main router | [routes/index.js](../server/src/routes/index.js) | `/api` | About 350 endpoints, plus the mounts below. |
| IT support console | [routes/superAdminRoutes.js](../server/src/routes/superAdminRoutes.js) | `/api/console` | Whole router is `authorize('super_admin')`. |
| Gate Scanner (Windows desktop app) | [routes/gateScannerRoutes.js](../server/src/routes/gateScannerRoutes.js) | `/api/gate-scanner` | Whole router is `authorize('security')`. |
| Skill Wallet | [routes/skillWalletRoutes.js](../server/src/routes/skillWalletRoutes.js) | `/api/skill-wallet` | Default export (signed in) and `skillWalletPublicRouter` (public gallery and signed file links, mounted **before** `protect`). |
| Alumni + mentorship | [routes/alumniRoutes.js](../server/src/routes/alumniRoutes.js) | `/api/alumni`, `/api/mentorship`, `/api/mentorship-requests`, `/api/auth/alumni-claim` | `mentorshipRouter` and `mentorshipRequestsRouter` are mounted twice: at `/api/mentorship…` and again under `/api/alumni/mentorship…` (aliases). |
| Self-hosted Study Doubts AI | [server/ai/router.js](../server/ai/router.js) | `/api` (after `routes`) | `createStudyDoubtsRouter()`; answers 503 unless `LOCAL_AI_ENABLED` is on. Has its own `protect` because it sits outside the main router. |

**Base path and versioning.** All API paths start with `/api`. There is **no version segment** (no `/v1`). Clients and server are released together, so breaking changes must stay backward compatible for older mobile app builds still in users' hands (see [§9](#9-how-to-add-a-new-endpoint-safely)).

**Non-API paths served by the same app**

| Path | What |
|---|---|
| `GET /uploads/private/:name` | Signed, short-lived, viewer-bound link to a private document (`downloadPrivateDocument` in [services/privateDocuments.js](../server/src/services/privateDocuments.js)). Anything else under `/uploads/private` is 404. |
| `GET /uploads/*` | Public images from the local upload folder (`UPLOAD_ROOT`), then files stored in MongoDB (`StoredFile`) when there is no Cloudinary. |
| `/.well-known/*` | From `client/dist/.well-known` (security contact). |
| any other path without a dot | `client/dist/index.html` (single-page app). Paths that look like files and are not built assets return 404; `*.map` is always 404. |
| `/socket.io` | Socket.io (see [05-sockets.md](05-sockets.md)). |

```mermaid
flowchart LR
  A["server.js"] --> B["app.js createApp()"]
  A --> S["config/socket.js initSocket()"]
  B --> H["GET /api/health"]
  B --> R["routes/index.js (/api)"]
  B --> AI["ai/router.js (/api)"]
  B --> U["/uploads static + DB files"]
  B --> W["client/dist SPA"]
  R --> SA["superAdminRoutes.js (/console)"]
  R --> GS["gateScannerRoutes.js (/gate-scanner)"]
  R --> SW["skillWalletRoutes.js (/skill-wallet)"]
  R --> AL["alumniRoutes.js (/alumni, /mentorship, /mentorship-requests, /auth/alumni-claim)"]
  R --> C["controllers/*.js"]
  SA --> C
  GS --> C
  SW --> C
  AL --> C
```

---

## 2. The request pipeline

Order matters. A middleware registered with `router.use()` in `routes/index.js` applies to every route declared **after** it in the file.

```mermaid
flowchart TD
  A["Request /api/..."] --> B["httpsOnly, helmet, Permissions-Policy"]
  B --> C["cors(CLIENT_URL list, credentials)"]
  C --> D["express.json 200kb / urlencoded 50kb"]
  D --> E["cookieParser, mongoSanitize, inputHygieneGuard"]
  E --> F["Cache-Control no-store, correlationId, requestMetrics, captureRateLimited"]
  F --> G["apiLimiter (1000 per 15 min per IP)"]
  G --> H["csrfAndOriginGuard (writes only)"]
  H --> I["routes/index.js: public routes"]
  I --> J["publicPlatformGate (maintenance mode)"]
  J --> K["auth, legal, tracker webhook, public Skill Wallet"]
  K --> L["protect (JWT + live session)"]
  L --> M["signPrivateDocumentLinks, checkPrivateDocumentRefs"]
  M --> N["gateDesktopScope, platformGate, firstSignInTermsGate, passwordChangeGate, termsGate"]
  N --> O["staffGrantGuard, confinedRoleGuard, adminPolicyGuard"]
  O --> P["/console and /gate-scanner routers, /client-errors"]
  P --> Q["realtimeChanges"]
  Q --> R["route: limiter, authorize(roles), validators, validate, controller"]
  R --> S["errorHandler (JSON)"]
```

What each step does (all verified in the files named):

| Step | File | What it does |
|---|---|---|
| `httpsOnly` | [middleware/https.js](../server/src/middleware/https.js) | Refuses plain HTTP when HTTPS is enforced (`FORCE_HTTPS`, production default). |
| `helmet` + CSP | [app.js](../server/src/app.js) | CSP allows images from Cloudinary and the map provider (`MAP_STYLE_URL`, `MAP_CSP_ORIGINS`), Turnstile when configured, `ws:`/`wss:` for sockets. |
| `cors` | [app.js](../server/src/app.js) | `origin: env.clientUrls` (from `CLIENT_URL`, comma separated), `credentials: true`. CORS only binds browsers. |
| Body parsers | [app.js](../server/src/app.js) | JSON max **200 kB**; URL-encoded max **50 kB**. For `/api/transport/tracker/*` the raw body is kept in `req.rawBody` for the HMAC check. |
| `mongoSanitize` | `express-mongo-sanitize` | Removes keys starting with `$` or containing `.` (NoSQL injection). |
| `inputHygieneGuard` | [middleware/security.js](../server/src/middleware/security.js) | Duplicate query keys → last value (except a whitelist such as `roles`, `status`, `tags`); strips null bytes / control characters; **caps `?limit=` at 50**. |
| `correlationId` | [services/soc/monitors.js](../server/src/services/soc/monitors.js) | Sets `req.id` and the `X-Request-Id` response header (accepts a well-formed incoming one). Quote it when debugging. |
| `apiLimiter` | [middleware/rateLimit.js](../server/src/middleware/rateLimit.js) | 1000 requests / 15 min per IP; skips the tracker webhook. |
| `csrfAndOriginGuard` | [middleware/security.js](../server/src/middleware/security.js) | See [§3.4](#34-csrf-and-origin-checks). |
| `publicPlatformGate` | [middleware/platform.js](../server/src/middleware/platform.js) | Outside `normal` mode, public routes answer **503** `{ code: 'MAINTENANCE' }` except login, login-key, refresh, logout and `/platform/status`. |
| `protect` | [middleware/auth.js](../server/src/middleware/auth.js) | Requires `Authorization: Bearer <accessToken>`; sets `req.user`, `req.sessionId`, `req.sessionClient`. |
| `signPrivateDocumentLinks`, `checkPrivateDocumentRefs` | [services/privateDocuments.js](../server/src/services/privateDocuments.js) | Rewrites private document URLs in JSON responses into signed links for this viewer, and checks document references in request bodies. |
| `gateDesktopScope` | [middleware/gateScanner.js](../server/src/middleware/gateScanner.js) | A Gate Scanner session may reach only `/gate-scanner/*`, `/auth/me`, `/legal/status`, `/legal/accept` (403 `GATE_SCANNER_SCOPE`). |
| `platformGate` | [middleware/platform.js](../server/src/middleware/platform.js) | Signed-in users other than IT support get 503 in maintenance / lockdown / recovery. |
| `firstSignInTermsGate`, `passwordChangeGate`, `termsGate` | [middleware/platform.js](../server/src/middleware/platform.js) | 403 `TERMS_ACCEPTANCE_REQUIRED` or `PASSWORD_CHANGE_REQUIRED` until the user has accepted terms / changed a temporary password. A small allow-list (`/auth/me`, `/auth/sessions…`, `/legal…`, …) stays open. |
| `staffGrantGuard`, `adminPolicyGuard` | [middleware/adminPolicy.js](../server/src/middleware/adminPolicy.js) | Per-module policies for "policy-managed" admins (deny by default) and extra policies granted to staff; sets `req.policyGrant` so `authorize('admin', …)` accepts a granted staff user. See [policies.js](../server/src/policies.js). |
| `confinedRoleGuard` | [middleware/coeGuard.js](../server/src/middleware/coeGuard.js) | Deny-by-default allow-list for confined roles (`coe`, `office`, `transport`, `super_admin`). |
| `realtimeChanges` | [middleware/realtime.js](../server/src/middleware/realtime.js) | After a successful write to `/announcements`, `/events`, `/clubs`, `/discussions`, broadcasts `<entity>:changed` over Socket.io. |
| `authorize(...roles)` | [middleware/auth.js](../server/src/middleware/auth.js) | 403 unless `req.user.role` is in the list (or `req.policyGrant` and the list contains `admin`). |
| `validate`, `idParam` | [middleware/validate.js](../server/src/middleware/validate.js) | Runs `express-validator` chains; 422 with `errors[]`. `idParam('id')` checks MongoDB ObjectIds. |
| `errorHandler`, `notFound` | [middleware/error.js](../server/src/middleware/error.js) | Turns every error into JSON (see [§5](#5-response-and-error-shape-pagination)). |

> **Important:** role checks in the route file are only the first layer. Most controllers re-check scope (department, class, ownership, Class In-Charge) inside the controller. "Signed in" in the tables below means "no route-level role check" — the controller may still refuse with 403.

---

## 3. Authentication: tokens, cookies, CSRF, clients

### 3.1 Tokens

Defined in [utils/tokens.js](../server/src/utils/tokens.js); verified in [middleware/auth.js](../server/src/middleware/auth.js).

| Token | Lifetime (env var, default) | Payload | Signed with | Where the client keeps it |
|---|---|---|---|---|
| Access token (JWT, HS256) | `JWT_ACCESS_EXPIRES`, default `15m` | `sub` (user id), `role`, `sid` (Session id) | `JWT_ACCESS_SECRET` | Memory (web Redux store), secure storage on mobile. Sent as `Authorization: Bearer …` and as the Socket.io `auth.token`. |
| Refresh token (JWT, HS256) | `JWT_REFRESH_EXPIRES`, default `7d` (cookie max-age 7 days) | `sub`, `v` (user `tokenVersion`), `sid`, `jti` | `JWT_REFRESH_SECRET` | **Web:** httpOnly cookie. **Native apps:** JSON body, stored in the device's secure store. |

Every access token is tied to a `Session` document ([models/Session.js](../server/src/models/Session.js)). `authenticateAccessToken()` checks, on **every request and every socket handshake**:

1. Signature and algorithm (HS256 only).
2. The session exists, is not revoked, not expired, and belongs to `sub`.
3. 7-day idle timeout (session `lastUsedAt`).
4. The user exists and `isActive`.
5. IT support (`super_admin`) only from `CONSOLE_ALLOWED_NETWORKS` ([utils/consoleNetwork.js](../server/src/utils/consoleNetwork.js)); otherwise the session is revoked.
6. A `gate_desktop` session must still belong to a `security` user.
7. Web sessions of some roles have a short idle timeout (2 minutes without reported activity, see [utils/sessionIdle.js](../server/src/utils/sessionIdle.js)); the web app keeps it alive with `POST /api/auth/activity`.

Refresh (`POST /api/auth/refresh`) rotates the `jti` on the same Session. A password change or admin role/status change bumps `tokenVersion`, which invalidates all refresh tokens. At most **5 live sessions** per user; the oldest is evicted on a new sign-in (`issueSession` in [authController.js](../server/src/controllers/authController.js)).

### 3.2 How each client authenticates

The server decides the client type from the `x-client-platform` header **and** the absence of `Sec-Fetch-Site` (browsers always send it; page script cannot remove it). The type is stored on the Session at sign-in and never re-read.

| Client | Header sent | Refresh token travels in | CSRF check | Session `client` |
|---|---|---|---|---|
| Web app (`client/`) | none | `__Secure-cc_refresh` cookie (production) / `cc_refresh` (dev); `httpOnly`, `SameSite=Strict`, `Path=/api/auth` | Yes (double-submit) | `web` |
| Android Kotlin app (`mobile-kotlin/`, see `core/Http.kt`) | `x-client-platform: mobile` | JSON body `refreshToken` | Skipped | `mobile` |
| Expo app (`mobile/`, see `src/services/session.js`) | `x-client-platform: mobile` | JSON body | Skipped | `mobile` |
| iOS app (`mobile-ios/`, `Packages/VEXONKit/Sources/VEXONKit/Networking/APIClient.swift`) | `x-client-platform: mobile` | JSON body | Skipped | `mobile` |
| Gate Scanner (`gate-scanner/electron/apiClient.cjs`) | `x-client-platform: gate-desktop` | JSON body | Origin/CSRF skipped only for `mobile`; the Gate Scanner sends requests from Node (no cookies, no `Sec-Fetch-Site`), so the CSRF check does not apply to it | `gate_desktop` (only `security` users) |

### 3.3 Sign-in details

- `GET /api/auth/login-key` returns an RSA public key. The web app encrypts the password (RSA-OAEP/SHA-256, with timestamp and nonce) and `decryptLoginPassword` ([services/loginCrypto.js](../server/src/services/loginCrypto.js)) decrypts it before validation. Plain `password` bodies are still accepted (mobile apps, Gate Scanner). Key from `LOGIN_RSA_PRIVATE_KEY`; without it a new key is generated per process.
- In CAPTCHA mode (Cloudflare Turnstile configured, browser client) a failing network must solve a CAPTCHA: the server answers **428** `{ code: 'CAPTCHA_REQUIRED', siteKey }`. Native apps keep IP/account lock-outs (**423**).
- Self sign-up (`/auth/register`) is disabled unless enabled in config (403). `/auth/forgot-password` and `/auth/reset-password` always answer **410** with "contact your Class In-Charge or Admin". Password resets are done by staff through `POST /api/users/:id/reset-password` or by IT support.
- The successful sign-in body is `{ accessToken, user, idleTimeoutSec }`, plus `refreshToken` for native clients.

### 3.4 CSRF and origin checks

`csrfAndOriginGuard` ([middleware/security.js](../server/src/middleware/security.js)) runs for `POST`, `PUT`, `PATCH`, `DELETE` only:

1. Native mobile clients (see above) pass.
2. If `Origin` or `Referer` is present it must be in `CLIENT_URL` / `APP_URL` (any `localhost` port is allowed outside production). Otherwise **403 `ORIGIN_BLOCKED`**.
3. A "browser" request (has the CSRF cookie, the refresh cookie, or `Sec-Fetch-Site`) must send header `X-CSRF-Token` equal to the CSRF cookie (`__Host-cc_csrf` in production, `cc_csrf` in development). Otherwise **403 `CSRF_REJECTED`**.
4. Exempt paths: `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/alumni-claim/*` (they issue the token pair).

The web client handles this in [client/src/services/api.js](../client/src/services/api.js): it echoes the cookie in `x-csrf-token`, and on a 401 or CSRF rejection calls `/api/auth/refresh` once (shared promise) and replays the request.

### 3.5 Re-authentication for sensitive actions

`requireRecentReauth` ([middleware/platform.js](../server/src/middleware/platform.js)) demands a password confirmation within the last **5 minutes** (`REAUTH_WINDOW_MS`), else 403 `REAUTH_REQUIRED`. IT support confirms with `POST /api/console/reauth`. It guards the console's sensitive writes, AI Doubts IT actions, and admin policy edits by IT support.

---

## 4. Roles and role groups used in the tables

Roles (from `ROLES` in [server/src/constants.js](../server/src/constants.js)): `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `alumni`, `coe`, `office`, `transport`, `super_admin` (shown in the UI as "IT support").

The tables show the constant names used in the route files. Their values on disk:

| Constant | Defined in | Value |
|---|---|---|
| `STUDENT_ROLES` | routes/index.js | `student`, `club_admin` |
| `STAFF` | routes/index.js | `admin`, `faculty`, `hod` |
| `STAFF_VIEW` | routes/index.js | `STAFF` + `principal` |
| `GATE_FACULTY` / `GATE_HOD` / `GATE_PRINCIPAL` / `GATE_SECURITY` | routes/index.js | `faculty`/`hod`/`principal`/`security`, each + `admin` |
| `GATE_VIEW` | routes/index.js | `STAFF_VIEW` + `security` |
| `BIND_ROLES` | routes/index.js | `faculty`, `hod`, `principal`, `admin` |
| `SUMMARY_VIEW` | routes/index.js | = `ATTENDANCE_SUMMARY_ROLES` |
| `HISTORY_VIEWERS` | routes/index.js | `TRANSPORT_HISTORY_ROLES` ∪ `TRIP_SHARER_ROLES` |
| `COLLEGE_WIDE_ROLES` | constants.js | `admin`, `principal`, `chairman`, `dean`, `ao` |
| `ACADEMIC_OVERSIGHT_ROLES` | constants.js | `COLLEGE_WIDE_ROLES` + `coe`, `office`, `super_admin` |
| `ATTENDANCE_VIEW_ROLES` | constants.js | `faculty`, `hod` + `ACADEMIC_OVERSIGHT_ROLES` |
| `ATTENDANCE_SUMMARY_ROLES` | constants.js | `hod` + `ACADEMIC_OVERSIGHT_ROLES` |
| `STAFF_REPORT_ROLES` | constants.js | `hod`, `principal`, `office`, `admin`, `dean`, `chairman`, `ao`, `super_admin` |
| `PEOPLE_DIRECTORY_ROLES` | constants.js | `student`, `club_admin`, `faculty`, `hod` + `COLLEGE_WIDE_ROLES` |
| `DIRECTORY_EXPORT_ROLES` | controllers/userController.js | `admin`, `principal` |
| `TIMETABLE_VIEW_ROLES` (= `EXAM_VIEW_ROLES`) | constants.js | all roles except `warden`, `security`, `alumni`, `office`, `transport`, `super_admin` |
| `TIMETABLE_WRITE_ROLES` | constants.js | `admin`, `hod` |
| `EXAM_MANAGE_ROLES` | constants.js | `hod`, `coe` |
| `HOLIDAY_MANAGE_ROLES` | constants.js | `principal` |
| `STUDY_MATERIAL_VIEW_ROLES` | constants.js | all roles except `warden`, `security`, `alumni`, `ao`, `coe`, `office`, `transport`, `super_admin` |
| `STUDY_MATERIAL_WRITE_ROLES` | constants.js | `faculty`, `hod`, `admin` |
| `STUDY_MATERIAL_STATUS_ROLES` | constants.js | `hod`, `principal`, `dean`, `chairman` |
| `TRANSPORT_VIEW_ROLES` | constants.js | `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `transport` |
| `TRANSPORT_MANAGE_ROLES` | constants.js | `admin`, `transport` |
| `TRANSPORT_HISTORY_ROLES` | constants.js | `TRANSPORT_MANAGE_ROLES` + `principal`, `dean`, `ao`, `chairman` |
| `TRIP_SHARER_ROLES` | constants.js | `faculty`, `hod`, `dean`, `ao`, `transport` |
| `EMERGENCY_AUTHORITIES` | constants.js | `principal`, `ao`, `dean`, `chairman` |
| `SOS_RESPONDER_ROLES` | constants.js | `security`, `admin`, `hod`, `principal`, `chairman` |
| `HOSTEL_VIEW_ROLES` | constants.js | `admin`, `principal`, `dean`, `ao`, `chairman`, `warden`, `super_admin` |
| `ACHIEVEMENT_POST_ROLES` / `ACHIEVEMENT_MODERATE_ROLES` / `ACHIEVEMENT_STATS_ROLES` | constants.js | `principal`, `hod` / `admin` / `principal`, `hod`, `admin` |
| `ACHIEVEMENT_VIEW_ROLES` | constants.js | all roles except `warden`, `security`, `coe`, `office`, `transport`, `super_admin` |
| `COMPLAINT_AUTHORITY_ROLES` | controllers/complaintController.js | `faculty`, `hod`, `principal`, `dean`, `ao`, `warden` |
| `SKILL_WALLET_COLLEGE_ROLES` | constants.js | `student`, `club_admin`, `faculty`, `hod`, `principal`, `dean`, `ao`, `chairman`, `admin` |
| `SKILL_WALLET_STUDENT_ROLES` | constants.js | `student`, `club_admin` |
| `STAFF_GRANT_ROLES` | policies.js | Not listed here; see [policies.js](../server/src/policies.js). |

---

## 5. Response and error shape, pagination

**Success.** There is no global envelope. Controllers return the resource itself (`res.json(doc)`), an array, or an object such as `{ items, total, page, limit, pages }`. Creates usually answer **201**. Do not assume a `success` flag; only the AI Doubts router uses `{ success: false, … }` for its own errors.

**Errors.** Every error passes through `errorHandler` ([middleware/error.js](../server/src/middleware/error.js)) and looks like:

```json
{ "message": "Human readable text", "errors": [{ "field": "email", "message": "Enter a valid email" }], "code": "OPTIONAL_CODE" }
```

- `errors` is present for validation failures (422). Extra fields (such as `code`, `captchaRequired`, `siteKey`, `locked`) come from the `data` argument of `new ApiError(status, message, errors, data)` ([utils/http.js](../server/src/utils/http.js)).
- In production, any error that is not an `ApiError` (or a mapped case) becomes **500 "Internal server error"** so internals never leak. 5xx and 403 errors are recorded by the SOC (`captureError`).
- The `X-Request-Id` header is set on error responses.

| Status | When |
|---|---|
| 400 | Malformed JSON, `CastError` (bad id), bad multipart |
| 401 | Missing/expired/invalid token or session (`protect`) |
| 403 | Role / scope refusal; `CSRF_REJECTED`, `ORIGIN_BLOCKED`, `PASSWORD_CHANGE_REQUIRED`, `TERMS_ACCEPTANCE_REQUIRED`, `REAUTH_REQUIRED`, `GATE_SCANNER_SCOPE` |
| 404 | Not found (`notFound` hides the route in production) |
| 409 | Duplicate key (`code 11000`) or a state race ("already recorded") |
| 410 | Forgot/reset password (disabled feature) |
| 413 | Upload or body too large |
| 415 | Upload type not allowed |
| 422 | Validation (`validate`, Mongoose `ValidationError`, business rules) |
| 423 / 428 | Sign-in lock-out / CAPTCHA required |
| 429 | Rate limit (`{ message }` from express-rate-limit, with `RateLimit-*` headers, draft-7) |
| 503 | Maintenance (`{ message, code: 'MAINTENANCE', maintenance: true }`, `Retry-After: 300`); AI Doubts disabled/stopped (`AI_DISABLED` / `AI_STOPPED`) |

**Pagination.** Helpers in [utils/http.js](../server/src/utils/http.js): `paginate(req, defaultLimit = 12, maxLimit = 50)` reads `?page` and `?limit`; `pageMeta(total, page, limit)` returns `{ total, page, limit, pages }`. About 34 controller files use them, usually as `res.json({ items, ...pageMeta(...) })`. `inputHygieneGuard` caps `?limit` at 50 for **every** route, whatever the route validator says. Some routes validate `limit` up to 100 (for example transport history, gate scanner history) but the global cap still applies.

---

## 6. File uploads

All uploads use `multer` with **memory storage**; the real file type is detected from magic bytes (`file-type`), never from the client's MIME type or extension.

| Endpoint | Middleware | Field | Limits | Allowed types | Stored where |
|---|---|---|---|---|---|
| `POST /api/uploads?kind=image` | `uploadLimiter`, `upload.single('file')` | `file` | `MAX_UPLOAD_MB` (default 5 MB), 1 file, 5 fields; per-user daily quota ([utils/uploadQuota.js](../server/src/utils/uploadQuota.js)) | JPG, PNG, WEBP, GIF | Cloudinary if configured; else MongoDB `StoredFile` in production, local `UPLOAD_ROOT` in development. Returns `{ url, name, mimeType, size }` (201). |
| `POST /api/uploads?kind=document` | same | `file` | same | images + PDF, DOC (`application/x-cfb`), DOCX, plain UTF-8 text | **Private** storage only (`storePrivateDocument`), opened via signed `/uploads/private/:name` links. Never Cloudinary. |
| `PUT /api/users/me/avatar` | `uploadLimiter`, `upload.single('file')` | `file` | same | images | via `persistFile` |
| `POST /api/alumni/import/preview` | `uploadLimiter`, `upload.single('file')` | `file` | same | Spreadsheet/CSV parsing is in `alumniImportController.previewImport` — not confirmed which formats from the route alone | — |
| `POST/PUT /api/skill-wallet/certifications…` | `skillWalletUploadLimiter`, `certs.certificateUpload` | `file` | `env.skillWallet.certMaxUploadMb`, 1 file, 12 fields | images (checked by the Skill Wallet image pipeline) | Skill Wallet asset store |
| `POST /api/skill-wallet/assets/project-image` | `skillWalletUploadLimiter`, `certs.projectImageUpload` | `file` | `env.skillWallet.projectImageMaxUploadMb`, 1 file | images | Skill Wallet asset store |

Most features (gate pass attachments, complaints, chat attachments, study materials) do **not** accept files directly: the client first calls `POST /api/uploads`, then sends the returned `url` in the feature's JSON body. The routes check such URLs with `safeUrl` / `insideUploads` (must start with `/uploads/` without `..` or `\`, or be `https://`).

Multer errors map to 413 (`File too large (max N MB)`) or 400 in `errorHandler`.

---

## 7. Rate limits

All limiters are in [middleware/rateLimit.js](../server/src/middleware/rateLimit.js) (`express-rate-limit`). Values in brackets can be changed by the env var shown.

| Limiter | Window | Limit | Key | Used on |
|---|---|---|---|---|
| `apiLimiter` | 15 min | 1000 | IP | every `/api` request (except tracker webhook) |
| `loginLimiter` | 15 min | 20 (or `LOGIN_CAPTCHA_RATE_LIMIT`, default 300, in CAPTCHA mode for browsers); successful requests not counted | IP | `POST /auth/login` |
| `authLimiter` | 15 min | 20, successes not counted | IP | register, change-password, alumni claim |
| `refreshLimiter` | 15 min | 100 [`REFRESH_RATE_LIMIT`], successes not counted | IP | refresh, login-key |
| `passwordResetLimiter` / `passwordResetSubmitLimiter` | 15 min | 5 / 10 | IP | forgot / reset password |
| `writeLimiter` | 1 min | 40 | IP | most create/update routes |
| `uploadLimiter` | 10 min | 30 | IP | uploads, avatar, alumni import |
| `verifyLimiter` | 10 min | 120 | IP | gate pass verify / out / in |
| `otpLimiter` | 10 min | 30 | user | parent OTP request/verify |
| `returnLocationLimiter` | 10 min | 20 | user | gate pass return-location check |
| `gateScanLimiter` | 1 min | 600 [`GATE_SCAN_RATE_LIMIT`] | user | `POST /gate-scanner/scans` |
| `locationLimiter` | 1 min | 60 [`LOCATION_RATE_LIMIT`] | user | trip GPS posts |
| `routingLimiter` | 1 min | 10 [`ROUTING_RATE_LIMIT`] | user | route geometry preview |
| `trackerLimiter` | 1 min | 1200 [`TRACKER_RATE_LIMIT`] | IP | tracker webhook |
| `clientErrorLimiter` | 10 min | 30 | user | `/client-errors` |
| `reauthLimiter` | 15 min | 10 | user | `/console/reauth` |
| `superAdminWriteLimiter` | 15 min | 60 | user | console writes |
| `socRunLimiter` | 15 min | 60 [`SOC_RUN_RATE_LIMIT`] | user | SOC diagnostics / health runs |
| `smsTestLimiter` | 15 min | 5 [`SMS_TEST_RATE_LIMIT`] | user | SMS test |
| `aiMinuteLimiter` / `aiHourLimiter` | 1 min / 1 h | `env.ai.rateLimitPerMinute` / `env.ai.rateLimitPerHour` | user | Groq study assistant, SOC AI explain |
| `skillWallet*Limiter` | 1–60 min | 10–300 [`SKILL_WALLET_*_LIMIT`] | user (public: IP) | Skill Wallet |
| AI Doubts own limiter | 1 min | `localAi.ratePerMinute` | user | `/ai/study-doubts/chat` |

Limits are kept in process memory (default store), so they reset on restart and are **per server instance**.

---

## 8. Sequence diagrams

### 8.1 Web sign-in and token refresh

```mermaid
sequenceDiagram
  participant B as "Browser (client/)"
  participant A as "Express /api"
  participant L as "loginCrypto.js"
  participant C as "authController.js"
  participant DB as MongoDB
  B->>A: GET /api/auth/login-key
  A-->>B: "{ keyId, publicKey }"
  B->>A: "POST /api/auth/login { email, encrypted password }"
  A->>A: "apiLimiter, csrfAndOriginGuard (login is exempt), loginLimiter"
  A->>L: decryptLoginPassword
  A->>C: "validate, then login()"
  C->>DB: "find User, check lock-outs, bcrypt compare"
  C->>DB: "create Session (client = web), LoginHistory"
  C-->>B: "200 { accessToken, user, idleTimeoutSec } + Set-Cookie refresh (httpOnly) + CSRF cookie"
  Note over B: "Access token kept in memory (Redux)"
  B->>A: "GET /api/dashboard (Authorization: Bearer)"
  A-->>B: 200
  Note over B,A: "15 minutes later the access token expires"
  B->>A: "GET /api/... (expired token)"
  A-->>B: "401 Your session has expired"
  B->>A: "POST /api/auth/refresh (cookie + X-CSRF-Token)"
  A->>DB: "verify refresh JWT, Session jti and tokenVersion, rotate jti"
  A-->>B: "200 { accessToken, ... } + new cookies"
  B->>A: "replay the original request"
```

### 8.2 Faculty marks attendance

```mermaid
sequenceDiagram
  participant F as "Faculty app (web / Android / iOS)"
  participant A as "routes/index.js"
  participant C as "attendanceController.markAttendance"
  participant DB as MongoDB
  participant IO as "config/socket.js"
  F->>A: "GET /api/attendance/roster?slotId=..."
  A-->>F: "students with current status (od for approved OD/events)"
  F->>A: "POST /api/attendance/mark { slotId or subjectId+period, date, records[] }"
  A->>A: "protect, gates, writeLimiter, authorize(admin, faculty, hod), validators"
  A->>C: markAttendance
  C->>C: "resolveClass, assertCanWrite (own class / department)"
  C->>DB: "assertNotHoliday, check published exams"
  C->>DB: "transaction: AttendanceRecord.bulkWrite + AttendanceSession upsert"
  C->>DB: "Activity log, faculty auto-present if first class of day"
  C->>IO: "emitToUsers(students, attendance:updated)"
  C->>IO: "announceClassAttendance (watchers + ACADEMIC_OVERSIGHT_ROLES)"
  C-->>F: "200 summary"
  IO-->>F: "attendance:updated (other screens refetch over REST)"
```

### 8.3 Gate pass: request, approval and exit

```mermaid
sequenceDiagram
  participant S as Student
  participant Fa as "Class faculty"
  participant H as HOD
  participant P as Principal
  participant G as "Security (web GateVerify or Gate Scanner)"
  participant A as "gatePassController.js"
  participant IO as Socket.io
  S->>A: "POST /api/gate-pass (status pending_faculty)"
  A->>IO: "gatepass:updated to student + GATE_STAFF roles"
  Fa->>A: "POST /api/gate-pass/:id/parent-otp (SMS OTP to parent)"
  Fa->>A: "POST /api/gate-pass/:id/parent-otp/verify (status parent_verified)"
  Fa->>A: "PATCH /api/gate-pass/:id/faculty-review { action: forward } (pending_hod)"
  H->>A: "PATCH /api/gate-pass/:id/hod-review { action: forward } (pending_principal)"
  P->>A: "PATCH /api/gate-pass/:id/principal-review { action: approve }"
  A->>A: "approveWithSecurityCode: status approved + 4-character code"
  A->>IO: "gatepass:updated"
  S->>A: "GET /api/gate-pass/:id/qr"
  G->>A: "POST /api/gate-pass/verify { code } or POST /api/gate-scanner/scans"
  A-->>G: "{ valid, pass, problems, nextAction: out }"
  G->>A: "PATCH /api/gate-pass/:id/out { code }"
  A->>A: "conditional update: approved to active (or completed)"
  A->>IO: "gatepass:updated"
  G->>A: "PATCH /api/gate-pass/:id/in (on return)"
```

Any reviewer can send `{ action: 'reject' }` instead (status `rejected`). Emergency passes skip faculty/HOD/OTP and go to the chosen authority (`/emergency-review`). Bind groups (bulk passes) use `/gate-pass/bind-groups/*`; their codes are issued later by [services/gatePassCodeQueue.js](../server/src/services/gatePassCodeQueue.js).

---

## 9. How to add a new endpoint safely

Follow the existing pattern. Example: a read endpoint `GET /api/widgets/:id` for faculty and HOD.

1. **Model** — add or reuse a Mongoose model in `server/src/models/`. Add indexes for the queries you will run.
2. **Controller** — in `server/src/controllers/widgetController.js` export `getWidget = asyncHandler(async (req, res) => { … })` (from [utils/http.js](../server/src/utils/http.js)). Throw `new ApiError(status, message)` for user-facing errors. Re-check scope (department, class, ownership) here; never trust ids or department names from the body. Copy only allowed fields with `pick()`. Use `paginate`/`pageMeta` for lists.
3. **Route** — in `routes/index.js`, place the route **after** `router.use(protect)` and the gates (any line after line ~374) unless it must be public. Put limiter → `authorize(...)` → validators → `validate` → controller:
   ```js
   router.get('/widgets/:id', idParam('id'), authorize('faculty', 'hod'), widgets.getWidget);
   router.post('/widgets', writeLimiter, authorize('hod'), body('name').trim().isLength({ min: 2, max: 80 }), validate, widgets.createWidget);
   ```
   Put literal paths (`/widgets/options`) **before** parameter paths (`/widgets/:id`), otherwise Express matches `:id = "options"`.
4. **Role constants** — if several routes or clients share the role list, add it to [constants.js](../server/src/constants.js).
5. **Confined roles and admin policies** — if `coe`, `office`, `transport` or `super_admin` must use the endpoint, add a rule in [middleware/coeGuard.js](../server/src/middleware/coeGuard.js). If admins with module policies must use it, add a rule in [middleware/adminPolicy.js](../server/src/middleware/adminPolicy.js) (deny by default — a new admin route is **closed** to policy-managed admins until you add it).
6. **Real-time** — if other users' screens should refresh, emit a small event with ids only (see [05-sockets.md](05-sockets.md)); clients then refetch over REST.
7. **Tests** — add `server/tests/widgets.test.js` using `startServer()` from [tests/helpers.js](../server/tests/helpers.js) (real Express + Socket.io on a random port, against a throw-away `*_test` MongoDB). Test: the happy path, each refused role (403), validation (422), and a cross-department attempt. Run `npm test` in `server/`.
8. **Clients** — add the call to `client/src/services/api.js` (RTK Query), and to the mobile apps if needed. Older app builds will keep calling old endpoints: do not rename or remove a path without a transition period.
9. **Docs** — add the row to this chapter's table.

---

## 10. Common problems

| Symptom | Likely cause | Where to look |
|---|---|---|
| 403 `CSRF_REJECTED` from the web app | CSRF cookie missing/stale; request sent without `X-CSRF-Token`; testing with curl while sending cookies | `csrfAndOriginGuard`; the web client self-heals by calling `/auth/refresh` |
| 403 `ORIGIN_BLOCKED` | Front-end origin not in `CLIENT_URL` / `APP_URL` | `config/env.js`, deployment env |
| 401 straight after sign-in on mobile | Missing `x-client-platform: mobile`, so the refresh token went to a cookie | client HTTP layer |
| Every request 403 `TERMS_ACCEPTANCE_REQUIRED` / `PASSWORD_CHANGE_REQUIRED` | User has not accepted terms / still has a temporary password | `middleware/platform.js` |
| 503 `MAINTENANCE` | Platform mode is not `normal` (set from the IT console) | `GET /api/platform/status`, `services/platformState.js` |
| New admin route returns 403 for some admins only | Admin is policy-managed and no rule exists in `adminPolicy.js` | `middleware/adminPolicy.js` |
| New route returns 403 for `coe`/`office`/`transport` | `confinedRoleGuard` deny-by-default | `middleware/coeGuard.js` |
| `?limit=100` returns only 50 rows | Global cap in `inputHygieneGuard` | `middleware/security.js` |
| Route never reached; another handler answers | A `/:id` route declared earlier captures the literal path | order in `routes/index.js` |
| 429 during load tests | In-memory limiters per IP | `middleware/rateLimit.js` |
| 500 "Internal server error" in production only | A non-`ApiError` exception; real text is masked | server logs (`[error]`), SOC console, `X-Request-Id` |

---

## 11. Complete endpoint table

How to read the columns:

- **Path** — full path including `/api`.
- **Who can call** — "Public" means declared before `protect` (no token needed). "Signed in" means `protect` plus the gates in [§2](#2-the-request-pipeline). Role lists come from `authorize(...)` in the route (see [§4](#4-roles-and-role-groups-used-in-the-tables)). Controllers often narrow access further.
- **Extra middleware** — rate limiters and other per-route middleware (the global `apiLimiter` is not repeated). Validators are not listed; read the route file.
- **Purpose** — derived from the controller function name and the route; check the controller for exact behaviour.

Mentorship routes appear twice (once per mount). The table was generated by reading every `router.<method>(…)` call in the five route files and `server/ai/router.js`.

### Platform, legal and health

Defined in: [index.js](../server/src/routes/index.js). 7 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/platform/status` | Public | — | Inline in routes/index.js → `publicStatus()` (services/platformState.js) | Platform mode for every client |
| GET | `/api/legal/policies` | Public (token optional) | — | [`listPolicies`](../server/src/controllers/legalController.js) | Current version of every public policy (Terms only when signed in) |
| GET | `/api/legal/policies/:policyId` | Public (token optional) | — | [`getPolicy`](../server/src/controllers/legalController.js) | Read one policy (role-specific Terms edition when signed in) |
| GET | `/api/legal/policies/:policyId/versions/:version` | Public (token optional) | — | [`getPolicyVersion`](../server/src/controllers/legalController.js) | Get policy version |
| POST | `/api/client-errors` | Signed in | clientErrorLimiter | [`reportClientError`](../server/src/controllers/socController.js) | Client apps report crashes / errors to the SOC |
| GET | `/api/legal/status` | Signed in | — | [`getStatus`](../server/src/controllers/legalController.js) | Which policies the user still has to accept |
| POST | `/api/legal/accept` | Signed in | writeLimiter | [`accept`](../server/src/controllers/legalController.js) | Accept the current Terms / policies |

### Authentication and sessions

Defined in: [index.js](../server/src/routes/index.js). 16 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/auth/register` | Public | authLimiter | [`register`](../server/src/controllers/authController.js) | Self sign-up; answers 403 unless self sign-up is enabled in config |
| GET | `/api/auth/login-key` | Public | refreshLimiter | Inline in routes/index.js → `loginPublicKey()` (services/loginCrypto.js) | RSA public key the web app encrypts the password with |
| POST | `/api/auth/login` | Public | loginLimiter, decryptLoginPassword | [`login`](../server/src/controllers/authController.js) | Sign in with email + password (CAPTCHA may be required); returns access token and user |
| POST | `/api/auth/refresh` | Public | refreshLimiter | [`refresh`](../server/src/controllers/authController.js) | Rotate the refresh token and get a new access token (cookie on web, body on native) |
| POST | `/api/auth/logout` | Public | — | [`logout`](../server/src/controllers/authController.js) | Revoke the current session and clear cookies |
| POST | `/api/auth/forgot-password` | Public | passwordResetLimiter | [`forgotPassword`](../server/src/controllers/authController.js) | Always answers 410 with "contact your Class In-Charge or Admin" |
| POST | `/api/auth/reset-password` | Public | passwordResetSubmitLimiter | [`resetPassword`](../server/src/controllers/authController.js) | Always answers 410 (self-service reset is disabled) |
| GET | `/api/auth/me` | Signed in | — | [`me`](../server/src/controllers/authController.js) | Current user profile (plus legal status) |
| POST | `/api/auth/activity` | Signed in | — | [`recordActivity`](../server/src/controllers/authController.js) | Activity ping that keeps an idle-limited web session alive |
| GET | `/api/auth/sessions` | Signed in | — | [`listSessions`](../server/src/controllers/authController.js) | List sessions |
| POST | `/api/auth/sessions/revoke-others` | Signed in | — | [`revokeOtherSessions`](../server/src/controllers/authController.js) | Revoke other sessions |
| DELETE | `/api/auth/sessions/:id` | Signed in | — | [`revokeSession`](../server/src/controllers/authController.js) | Revoke session |
| POST | `/api/auth/push-token` | Signed in | — | [`registerPushToken`](../server/src/controllers/authController.js) | Register push token |
| DELETE | `/api/auth/push-token` | Signed in | — | [`removePushToken`](../server/src/controllers/authController.js) | Remove push token |
| POST | `/api/auth/change-password` | Signed in | authLimiter | [`changePassword`](../server/src/controllers/authController.js) | Change password |
| GET | `/api/auth/login-history` | Signed in | — | [`getLoginHistory`](../server/src/controllers/authController.js) | Get login history |

### Alumni invite claim (public)

Defined in: [alumniRoutes.js](../server/src/routes/alumniRoutes.js). 2 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/auth/alumni-claim/:token` | Public (invite token) | authLimiter | [`getPublicClaim`](../server/src/controllers/alumni/alumniImportController.js) | Get public claim |
| POST | `/api/auth/alumni-claim/:token` | Public (invite token) | authLimiter | [`submitPublicClaim`](../server/src/controllers/alumni/alumniImportController.js) | Submit public claim |

### Dashboard, search and uploads

Defined in: [index.js](../server/src/routes/index.js). 3 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/dashboard` | Signed in | — | [`getDashboard`](../server/src/controllers/dashboardController.js) | Home dashboard data for the signed-in role |
| GET | `/api/search` | Signed in | — | [`globalSearch`](../server/src/controllers/searchController.js) | Search across people, clubs, events, announcements, discussions, achievements |
| POST | `/api/uploads` | Signed in | uploadLimiter | [`uploadFile`](../server/src/controllers/uploadController.js) | Upload one file (`?kind=image` or `?kind=document`, field `file`); returns `{ url, name, mimeType, size }` |

### Users, people directory and class students

Defined in: [index.js](../server/src/routes/index.js). 12 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/users` | Signed in | — | [`listUsers`](../server/src/controllers/userController.js) | List users |
| GET | `/api/users/people-filters` | Signed in; `PEOPLE_DIRECTORY_ROLES` | — | [`peopleFilters`](../server/src/controllers/userController.js) | People filters |
| GET | `/api/users/export-pdf` | Signed in; `DIRECTORY_EXPORT_ROLES` | — | [`exportProfilesPdf`](../server/src/controllers/userController.js) | Export profiles pdf |
| PUT | `/api/users/me` | Signed in | writeLimiter | [`updateMe`](../server/src/controllers/userController.js) | Update me |
| PUT | `/api/users/me/avatar` | Signed in | uploadLimiter | [`uploadAvatar`](../server/src/controllers/userController.js) | Upload avatar |
| GET | `/api/users/:id` | Signed in | — | [`getUser`](../server/src/controllers/userController.js) | Get user |
| GET | `/api/account/modules` | Signed in | — | Inline in routes/index.js (policies.js, constants/adminModules.js) | Admin modules this account can open |
| GET | `/api/class-students` | Signed in; `faculty` | — | [`listClassStudents`](../server/src/controllers/accountController.js) | List class students |
| POST | `/api/class-students` | Signed in; `faculty` | writeLimiter | [`createClassStudent`](../server/src/controllers/accountController.js) | Create class student |
| GET | `/api/class-students/:id` | Signed in; `faculty` | — | [`getClassStudent`](../server/src/controllers/accountController.js) | Get class student |
| PATCH | `/api/class-students/:id` | Signed in; `faculty` | writeLimiter | [`updateClassStudent`](../server/src/controllers/accountController.js) | Update class student |
| POST | `/api/users/:id/reset-password` | Signed in | passwordResetRoles, writeLimiter | [`resetUserPassword`](../server/src/controllers/accountController.js) | Reset user password |

### Admin (users, policies, role assignments, security logs)

Defined in: [index.js](../server/src/routes/index.js). 18 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/admin/analytics` | Signed in; `admin, faculty, hod, principal` | — | [`analytics`](../server/src/controllers/adminController.js) | Analytics |
| GET | `/api/admin/users` | Signed in; `admin, super_admin` | — | [`listUsers`](../server/src/controllers/adminController.js) | List users |
| POST | `/api/admin/users` | Signed in; `admin, super_admin` | writeLimiter | Inline wrapper (re-auth for IT support when policyMode=custom) → [`createUser`](../server/src/controllers/adminController.js) | Create an account |
| PATCH | `/api/admin/users/:id` | Signed in; `admin, super_admin` | flagAdminRoleAttempt | [`updateUser`](../server/src/controllers/adminController.js) | Update user |
| DELETE | `/api/admin/users/:id` | Signed in; `admin, super_admin` | — | [`deleteUser`](../server/src/controllers/adminController.js) | Delete user |
| GET | `/api/admin/activity` | Signed in; `admin, super_admin` | — | [`listActivity`](../server/src/controllers/adminController.js) | List activity |
| GET | `/api/admin/my-policies` | Signed in; `admin, super_admin, STAFF_GRANT_ROLES` | — | Inline in routes/index.js (policies.js helpers) | Caller's own additional policies / delegation |
| GET | `/api/admin/users/:id/policies` | Signed in; `admin, super_admin` | — | Inline → `policyView()` (services/adminPolicies.js) | Read a user's policies |
| GET | `/api/admin/policy-targets` | Signed in; `admin` | — | Inline → `listPolicyTargets()` (services/adminPolicies.js) | Accounts a policy-managed admin may edit |
| PUT | `/api/admin/users/:id/policies` | Signed in; `admin, super_admin` | reauthIfSuperAdmin, writeLimiter | Inline → `applyPolicies()` (services/adminPolicies.js) + audit log | Replace or merge a user's policies |
| GET | `/api/admin/role-assignments/overview` | Signed in; `admin, super_admin` | — | [`getRoleAssignmentsOverview`](../server/src/controllers/adminRoleAssignmentController.js) | Get role assignments overview |
| POST | `/api/admin/role-assignments/assign-class-in-charge` | Signed in; `admin, super_admin` | — | [`assignClassInCharge`](../server/src/controllers/adminRoleAssignmentController.js) | Assign class in charge |
| POST | `/api/admin/role-assignments/swap-class-in-charge` | Signed in; `admin, super_admin` | — | [`swapClassInCharge`](../server/src/controllers/adminRoleAssignmentController.js) | Swap class in charge |
| POST | `/api/admin/role-assignments/unassign-class-in-charge` | Signed in; `admin, super_admin` | — | [`unassignClassInCharge`](../server/src/controllers/adminRoleAssignmentController.js) | Unassign class in charge |
| POST | `/api/admin/role-assignments/set-hod` | Signed in; `admin, super_admin` | — | [`setDepartmentHod`](../server/src/controllers/adminRoleAssignmentController.js) | Set department hod |
| POST | `/api/admin/role-assignments/demote-hod` | Signed in; `admin, super_admin` | — | [`demoteDepartmentHod`](../server/src/controllers/adminRoleAssignmentController.js) | Demote department hod |
| GET | `/api/admin/security/summary` | Signed in; `admin` | — | [`securitySummary`](../server/src/controllers/securityController.js) | Security summary |
| GET | `/api/admin/security/logs` | Signed in; `admin` | — | [`listSecurityLogs`](../server/src/controllers/securityController.js) | List security logs |

### Clubs

Defined in: [index.js](../server/src/routes/index.js). 13 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/clubs` | Signed in | — | [`listClubs`](../server/src/controllers/clubController.js) | List clubs |
| POST | `/api/clubs` | Signed in | writeLimiter | [`createClub`](../server/src/controllers/clubController.js) | Create club |
| GET | `/api/clubs/:id` | Signed in | — | [`getClub`](../server/src/controllers/clubController.js) | Get club |
| PUT | `/api/clubs/:id` | Signed in | — | [`updateClub`](../server/src/controllers/clubController.js) | Update club |
| DELETE | `/api/clubs/:id` | Signed in; `admin` | — | [`deleteClub`](../server/src/controllers/clubController.js) | Delete club |
| PATCH | `/api/clubs/:id/review` | Signed in; `admin` | — | [`reviewClub`](../server/src/controllers/clubController.js) | Review club |
| POST | `/api/clubs/:id/join` | Signed in; `STUDENT_ROLES` | — | [`requestJoin`](../server/src/controllers/clubController.js) | Request join |
| DELETE | `/api/clubs/:id/join` | Signed in | — | [`cancelRequest`](../server/src/controllers/clubController.js) | Cancel request |
| POST | `/api/clubs/:id/leave` | Signed in | — | [`leaveClub`](../server/src/controllers/clubController.js) | Leave club |
| GET | `/api/clubs/:id/requests` | Signed in | — | [`listRequests`](../server/src/controllers/clubController.js) | List requests |
| POST | `/api/clubs/:id/requests/:userId/:action` | Signed in | — | [`handleRequest`](../server/src/controllers/clubController.js) | Handle request |
| DELETE | `/api/clubs/:id/members/:userId` | Signed in | — | [`removeMember`](../server/src/controllers/clubController.js) | Remove member |
| PATCH | `/api/clubs/:id/members/:userId/role` | Signed in | — | [`setMemberRole`](../server/src/controllers/clubController.js) | Set member role |

### Events

Defined in: [index.js](../server/src/routes/index.js). 11 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/events` | Signed in | — | [`listEvents`](../server/src/controllers/eventController.js) | List events |
| GET | `/api/events/faculty-coordinators` | Signed in; `admin, principal, hod` | — | [`getFacultyCoordinatorsList`](../server/src/controllers/eventController.js) | Get faculty coordinators list |
| POST | `/api/events` | Signed in; `admin, principal, hod` | writeLimiter | [`createEvent`](../server/src/controllers/eventController.js) | Create event |
| GET | `/api/events/:id` | Signed in | — | [`getEvent`](../server/src/controllers/eventController.js) | Get event |
| PUT | `/api/events/:id` | Signed in; `admin, principal, hod` | — | [`updateEvent`](../server/src/controllers/eventController.js) | Update event |
| DELETE | `/api/events/:id` | Signed in; `admin, principal, hod` | — | [`deleteEvent`](../server/src/controllers/eventController.js) | Delete event |
| POST | `/api/events/:id/register` | Signed in; `STUDENT_ROLES` | — | [`registerForEvent`](../server/src/controllers/eventController.js) | Register for event |
| DELETE | `/api/events/:id/register` | Signed in | — | [`cancelRegistration`](../server/src/controllers/eventController.js) | Cancel registration |
| GET | `/api/events/:id/participants` | Signed in | — | [`getParticipants`](../server/src/controllers/eventController.js) | Get participants |
| GET | `/api/events/:id/participants-pdf` | Signed in | — | [`getEventParticipantsPdf`](../server/src/controllers/eventController.js) | Get event participants pdf |
| PATCH | `/api/events/:id/attendance/:userId` | Signed in | — | [`markAttendance`](../server/src/controllers/eventController.js) | Mark attendance |

### Announcements

Defined in: [index.js](../server/src/routes/index.js). 5 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/announcements` | Signed in | — | [`listAnnouncements`](../server/src/controllers/announcementController.js) | List announcements |
| POST | `/api/announcements` | Signed in | writeLimiter | [`createAnnouncement`](../server/src/controllers/announcementController.js) | Create announcement |
| PUT | `/api/announcements/:id` | Signed in | — | [`updateAnnouncement`](../server/src/controllers/announcementController.js) | Update announcement |
| DELETE | `/api/announcements/:id` | Signed in | — | [`deleteAnnouncement`](../server/src/controllers/announcementController.js) | Delete announcement |
| PATCH | `/api/announcements/:id/pin` | Signed in; `admin, principal, faculty, hod` | — | [`togglePin`](../server/src/controllers/announcementController.js) | Toggle pin |

### Achievements

Defined in: [index.js](../server/src/routes/index.js). 15 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/achievements` | Signed in; `ACHIEVEMENT_VIEW_ROLES` | — | [`listAchievements`](../server/src/controllers/achievementController.js) | List achievements |
| GET | `/api/achievements/dashboard` | Signed in; `ACHIEVEMENT_VIEW_ROLES` | — | [`dashboardAchievements`](../server/src/controllers/achievementController.js) | Dashboard achievements |
| GET | `/api/achievements/students` | Signed in; `ACHIEVEMENT_POST_ROLES` | — | [`searchStudents`](../server/src/controllers/achievementController.js) | Search students |
| GET | `/api/achievements/stats` | Signed in; `ACHIEVEMENT_STATS_ROLES` | — | [`achievementStats`](../server/src/controllers/achievementController.js) | Achievement stats |
| GET | `/api/achievements/export` | Signed in; `ACHIEVEMENT_STATS_ROLES` | — | [`exportAchievements`](../server/src/controllers/achievementController.js) | Export achievements |
| GET | `/api/achievements/student/:id` | Signed in; `ACHIEVEMENT_VIEW_ROLES` | — | [`studentAchievements`](../server/src/controllers/achievementController.js) | Student achievements |
| POST | `/api/achievements` | Signed in; `ACHIEVEMENT_POST_ROLES` | writeLimiter | [`createAchievement`](../server/src/controllers/achievementController.js) | Create achievement |
| GET | `/api/achievements/:id` | Signed in; `ACHIEVEMENT_VIEW_ROLES` | — | [`getAchievement`](../server/src/controllers/achievementController.js) | Get achievement |
| PUT | `/api/achievements/:id` | Signed in; `ACHIEVEMENT_POST_ROLES` | writeLimiter | [`updateAchievement`](../server/src/controllers/achievementController.js) | Update achievement |
| DELETE | `/api/achievements/:id` | Signed in; `ACHIEVEMENT_POST_ROLES, ACHIEVEMENT_MODERATE_ROLES` | writeLimiter | [`deleteAchievement`](../server/src/controllers/achievementController.js) | Delete achievement |
| POST | `/api/achievements/:id/restore` | Signed in; `ACHIEVEMENT_MODERATE_ROLES` | — | [`restoreAchievement`](../server/src/controllers/achievementController.js) | Restore achievement |
| PATCH | `/api/achievements/:id/feature` | Signed in; `ACHIEVEMENT_POST_ROLES` | — | [`toggleFeatured`](../server/src/controllers/achievementController.js) | Toggle featured |
| POST | `/api/achievements/:id/congratulate` | Signed in; `ACHIEVEMENT_VIEW_ROLES` | writeLimiter | [`congratulate`](../server/src/controllers/achievementController.js) | Congratulate |
| POST | `/api/achievements/:id/hide-request` | Signed in; `STUDENT_ROLES` | writeLimiter | [`requestHide`](../server/src/controllers/achievementController.js) | Request hide |
| PATCH | `/api/achievements/:id/hide-request/:reqId` | Signed in; `ACHIEVEMENT_POST_ROLES` | — | [`resolveHideRequest`](../server/src/controllers/achievementController.js) | Resolve hide request |

### Discussions

Defined in: [index.js](../server/src/routes/index.js). 10 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/discussions` | Signed in | — | [`listDiscussions`](../server/src/controllers/discussionController.js) | List discussions |
| POST | `/api/discussions` | Signed in | writeLimiter | [`createDiscussion`](../server/src/controllers/discussionController.js) | Create discussion |
| GET | `/api/discussions/:id` | Signed in | — | [`getDiscussion`](../server/src/controllers/discussionController.js) | Get discussion |
| PUT | `/api/discussions/:id` | Signed in | — | [`updateDiscussion`](../server/src/controllers/discussionController.js) | Update discussion |
| DELETE | `/api/discussions/:id` | Signed in | — | [`deleteDiscussion`](../server/src/controllers/discussionController.js) | Delete discussion |
| POST | `/api/discussions/:id/replies` | Signed in | writeLimiter | [`addReply`](../server/src/controllers/discussionController.js) | Add reply |
| DELETE | `/api/discussions/:id/replies/:replyId` | Signed in | — | [`deleteReply`](../server/src/controllers/discussionController.js) | Delete reply |
| POST | `/api/discussions/:id/upvote` | Signed in | — | [`toggleUpvote`](../server/src/controllers/discussionController.js) | Toggle upvote |
| POST | `/api/discussions/:id/replies/:replyId/upvote` | Signed in | — | [`toggleReplyUpvote`](../server/src/controllers/discussionController.js) | Toggle reply upvote |
| PATCH | `/api/discussions/:id/moderate/:action` | Signed in; `admin, faculty, hod` | — | [`moderateDiscussion`](../server/src/controllers/discussionController.js) | Moderate discussion |

### Content reports (moderation)

Defined in: [index.js](../server/src/routes/index.js). 3 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/reports` | Signed in | writeLimiter | [`createReport`](../server/src/controllers/reportController.js) | Create report |
| GET | `/api/reports` | Signed in; `admin, faculty, hod, principal` | — | [`listReports`](../server/src/controllers/reportController.js) | List reports |
| PATCH | `/api/reports/:id` | Signed in; `admin, faculty, hod` | — | [`resolveReport`](../server/src/controllers/reportController.js) | Resolve report |

### Notifications and push devices

Defined in: [index.js](../server/src/routes/index.js). 8 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/notifications/preferences` | Signed in | — | [`getPreferences`](../server/src/controllers/notificationController.js) | Get preferences |
| PUT | `/api/notifications/preferences` | Signed in | writeLimiter | [`updatePreferences`](../server/src/controllers/notificationController.js) | Update preferences |
| POST | `/api/devices` | Signed in | writeLimiter | [`registerDevice`](../server/src/controllers/notificationController.js) | Register device |
| DELETE | `/api/devices` | Signed in | — | [`unregisterDevice`](../server/src/controllers/notificationController.js) | Unregister device |
| GET | `/api/notifications` | Signed in | — | [`listNotifications`](../server/src/controllers/notificationController.js) | List notifications |
| PATCH | `/api/notifications/read-all` | Signed in | — | [`markAllRead`](../server/src/controllers/notificationController.js) | Mark all read |
| PATCH | `/api/notifications/:id/read` | Signed in | — | [`markRead`](../server/src/controllers/notificationController.js) | Mark read |
| DELETE | `/api/notifications/:id` | Signed in | — | [`deleteNotification`](../server/src/controllers/notificationController.js) | Delete notification |

### Chat

Defined in: [index.js](../server/src/routes/index.js). 25 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/chat/conversations` | Signed in | — | [`listConversations`](../server/src/controllers/chatController.js) | List conversations |
| GET | `/api/chat/unread` | Signed in | — | [`getUnreadTotal`](../server/src/controllers/chatController.js) | Get unread total |
| GET | `/api/chat/search` | Signed in | — | [`searchMessages`](../server/src/controllers/chatController.js) | Search messages |
| GET | `/api/chat/users/online` | Signed in | — | [`getOnlineUsers`](../server/src/controllers/chatController.js) | Get online users |
| GET | `/api/chat/requests` | Signed in | — | [`listGroupRequests`](../server/src/controllers/chatController.js) | List group requests |
| PATCH | `/api/chat/requests/:id` | Signed in; `admin, principal` | — | [`reviewGroupRequest`](../server/src/controllers/chatController.js) | Review group request |
| POST | `/api/chat/conversations` | Signed in | writeLimiter | [`createConversation`](../server/src/controllers/chatController.js) | Create conversation |
| GET | `/api/chat/group-class` | Signed in; `hod, admin` | — | [`groupClassStudents`](../server/src/controllers/chatController.js) | Group class students |
| GET | `/api/chat/conversations/:id` | Signed in | — | [`getConversation`](../server/src/controllers/chatController.js) | Get conversation |
| POST | `/api/chat/e2e/devices` | Signed in | writeLimiter | [`registerChatDevice`](../server/src/controllers/chatController.js) | Register chat device |
| GET | `/api/chat/e2e/devices` | Signed in | — | [`listChatDevices`](../server/src/controllers/chatController.js) | List chat devices |
| DELETE | `/api/chat/e2e/devices/:deviceId` | Signed in | — | [`revokeChatDevice`](../server/src/controllers/chatController.js) | Revoke chat device |
| GET | `/api/chat/conversations/:id/e2e-keys` | Signed in | — | [`getConversationKeys`](../server/src/controllers/chatController.js) | Get conversation keys |
| PATCH | `/api/chat/conversations/:id` | Signed in | — | [`updateGroup`](../server/src/controllers/chatController.js) | Update group |
| DELETE | `/api/chat/conversations/:id` | Signed in | — | [`deleteGroup`](../server/src/controllers/chatController.js) | Delete group |
| GET | `/api/chat/conversations/:id/messages` | Signed in | — | [`getMessages`](../server/src/controllers/chatController.js) | Get messages |
| POST | `/api/chat/conversations/:id/messages` | Signed in | writeLimiter | [`sendMessage`](../server/src/controllers/chatController.js) | Send a message (plain `body` or end-to-end encrypted `e2e`); emits `chat:message` |
| DELETE | `/api/chat/conversations/:id/messages/:msgId` | Signed in | — | [`deleteMessage`](../server/src/controllers/chatController.js) | Always 403: message deletion is disabled |
| PATCH | `/api/chat/conversations/:id/messages/:msgId` | Signed in | writeLimiter | [`editMessage`](../server/src/controllers/chatController.js) | Edit message |
| PATCH | `/api/chat/conversations/:id/messages/:msgId/pin` | Signed in | — | [`togglePinMessage`](../server/src/controllers/chatController.js) | Toggle pin message |
| PATCH | `/api/chat/conversations/:id/read` | Signed in | — | [`markRead`](../server/src/controllers/chatController.js) | Mark read |
| POST | `/api/chat/conversations/:id/members` | Signed in | — | [`addMembers`](../server/src/controllers/chatController.js) | Add members |
| DELETE | `/api/chat/conversations/:id/members/:userId` | Signed in | — | [`removeMember`](../server/src/controllers/chatController.js) | Remove member |
| PATCH | `/api/chat/conversations/:id/admins/:userId` | Signed in | — | [`toggleGroupAdmin`](../server/src/controllers/chatController.js) | Toggle group admin |
| PATCH | `/api/chat/conversations/:id/admins` | Signed in | — | [`toggleGroupAdmin`](../server/src/controllers/chatController.js) | Toggle group admin |

### Attendance (students, reports, corrections, OD/leave, faculty)

Defined in: [index.js](../server/src/routes/index.js). 38 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/attendance/my-periods` | Signed in; `faculty, hod, admin` | — | [`getMyPeriods`](../server/src/controllers/attendanceController.js) | Get my periods |
| GET | `/api/attendance/flow` | Signed in | — | [`getAttendanceFlow`](../server/src/controllers/attendanceController.js) | Get attendance flow |
| PUT | `/api/attendance/flow` | Signed in; `principal` | writeLimiter | [`setAttendanceFlow`](../server/src/controllers/attendanceController.js) | Set attendance flow |
| GET | `/api/attendance/roster` | Signed in; `STAFF` | — | [`getRoster`](../server/src/controllers/attendanceController.js) | Get roster |
| POST | `/api/attendance/mark` | Signed in; `STAFF` | writeLimiter | [`markAttendance`](../server/src/controllers/attendanceController.js) | Mark attendance |
| GET | `/api/attendance/my` | Signed in | — | [`getMyAttendance`](../server/src/controllers/attendanceController.js) | Get my attendance |
| GET | `/api/attendance/records` | Signed in | — | [`getAttendanceRecords`](../server/src/controllers/attendanceController.js) | Get attendance records |
| GET | `/api/attendance/trends` | Signed in | — | [`getAttendanceTrends`](../server/src/controllers/attendanceController.js) | Get attendance trends |
| GET | `/api/attendance/sessions` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`listSessions`](../server/src/controllers/attendanceController.js) | List sessions |
| GET | `/api/attendance/low` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getLowAttendance`](../server/src/controllers/attendanceController.js) | Get low attendance |
| POST | `/api/attendance/notify/:id` | Signed in; `admin, hod, faculty` | — | [`notifyStudentLowAttendance`](../server/src/controllers/attendanceController.js) | Notify student low attendance |
| GET | `/api/attendance/student/:id` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getStudentAttendance`](../server/src/controllers/attendanceController.js) | Get student attendance |
| GET | `/api/attendance/subject/:subjectId` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getSubjectAttendance`](../server/src/controllers/attendanceController.js) | Get subject attendance |
| GET | `/api/attendance/section` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getSectionAttendance`](../server/src/controllers/attendanceController.js) | Get section attendance |
| GET | `/api/attendance/my-classes/options` | Signed in; `faculty` | — | [`getMyClassOptions`](../server/src/controllers/attendanceController.js) | Get my class options |
| GET | `/api/attendance/our-class` | Signed in; `faculty` | — | [`getOurClassAttendance`](../server/src/controllers/attendanceController.js) | Get our class attendance |
| GET | `/api/attendance/our-class/today` | Signed in; `faculty` | — | [`getClassToday`](../server/src/controllers/attendanceController.js) | Get class today |
| GET | `/api/attendance/my-classes` | Signed in; `faculty` | — | [`getMyClassAttendance`](../server/src/controllers/attendanceController.js) | Get my class attendance |
| GET | `/api/attendance/reports/options` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getReportOptions`](../server/src/controllers/attendanceController.js) | Get report options |
| GET | `/api/attendance/reports/periods` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getReportPeriods`](../server/src/controllers/attendanceController.js) | Get report periods |
| GET | `/api/attendance/reports/:type` | Signed in; `ATTENDANCE_VIEW_ROLES` | — | [`getAttendanceReport`](../server/src/controllers/attendanceController.js) | Get attendance report |
| GET | `/api/attendance/staff-report` | Signed in; `STAFF_REPORT_ROLES` | — | [`staffReport`](../server/src/controllers/attendanceMonitorController.js) | Staff report |
| GET | `/api/attendance/low-monitor` | Signed in; `ATTENDANCE_SUMMARY_ROLES` | — | [`lowAttendanceMonitor`](../server/src/controllers/attendanceMonitorController.js) | Low attendance monitor |
| GET | `/api/attendance/summary` | Signed in; `SUMMARY_VIEW` | — | [`attendanceSummary`](../server/src/controllers/staffAttendanceController.js) | Attendance summary |
| GET | `/api/attendance/summary/breakdown` | Signed in; `SUMMARY_VIEW` | — | [`departmentBreakdown`](../server/src/controllers/staffAttendanceController.js) | Department breakdown |
| GET | `/api/attendance/summary/students` | Signed in; `SUMMARY_VIEW` | — | [`summaryStudents`](../server/src/controllers/staffAttendanceController.js) | Summary students |
| GET | `/api/attendance/summary/faculty` | Signed in; `SUMMARY_VIEW` | — | [`summaryFaculty`](../server/src/controllers/staffAttendanceController.js) | Summary faculty |
| GET | `/api/attendance/faculty/roster` | Signed in; `SUMMARY_VIEW` | — | [`facultyRoster`](../server/src/controllers/staffAttendanceController.js) | Faculty roster |
| POST | `/api/attendance/faculty/mark` | Signed in; `admin, hod` | writeLimiter | [`markFaculty`](../server/src/controllers/staffAttendanceController.js) | Mark faculty |
| POST | `/api/attendance/corrections` | Signed in; `STUDENT_ROLES` | writeLimiter | [`requestCorrection`](../server/src/controllers/attendanceController.js) | Request correction |
| GET | `/api/attendance/corrections` | Signed in; `STUDENT_ROLES, ATTENDANCE_VIEW_ROLES` | — | [`listCorrections`](../server/src/controllers/attendanceController.js) | List corrections |
| PATCH | `/api/attendance/corrections/:id` | Signed in; `STAFF` | — | [`reviewCorrection`](../server/src/controllers/attendanceController.js) | Review correction |
| POST | `/api/attendance/od-leave` | Signed in; `STUDENT_ROLES` | writeLimiter | [`createRequest`](../server/src/controllers/odLeaveController.js) | Create request |
| GET | `/api/attendance/od-leave/my` | Signed in; `STUDENT_ROLES` | — | [`listMyRequests`](../server/src/controllers/odLeaveController.js) | List my requests |
| GET | `/api/attendance/od-leave/reviews` | Signed in; `faculty, hod, principal, admin` | — | [`listPendingReviews`](../server/src/controllers/odLeaveController.js) | List pending reviews |
| GET | `/api/attendance/od-leave/pending` | Signed in; `faculty, hod, principal, admin` | — | [`listPendingReviews`](../server/src/controllers/odLeaveController.js) | List pending reviews |
| PATCH | `/api/attendance/od-leave/:id/review` | Signed in; `faculty, hod, principal, admin` | writeLimiter | [`reviewStage`](../server/src/controllers/odLeaveController.js) | Review stage |
| PATCH | `/api/attendance/od-leave/:id/cancel` | Signed in; `STUDENT_ROLES` | writeLimiter | [`cancelRequest`](../server/src/controllers/odLeaveController.js) | Cancel request |

### Staff early exits and period cover

Defined in: [index.js](../server/src/routes/index.js). 9 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/staff/early-exits` | Signed in; `faculty, hod, principal, admin` | writeLimiter | [`requestEarlyExit`](../server/src/controllers/staffController.js) | Request early exit |
| GET | `/api/staff/early-exits` | Signed in; `faculty, STAFF_REPORT_ROLES` | — | [`listEarlyExits`](../server/src/controllers/staffController.js) | List early exits |
| PATCH | `/api/staff/early-exits/:id/decision` | Signed in; `hod, principal, admin` | writeLimiter | [`decideEarlyExit`](../server/src/controllers/staffController.js) | Decide early exit |
| PATCH | `/api/staff/early-exits/:id/departure` | Signed in; `faculty, hod, principal, admin` | writeLimiter | [`recordDeparture`](../server/src/controllers/staffController.js) | Record departure |
| PATCH | `/api/staff/early-exits/:id/cancel` | Signed in; `faculty, hod, principal, admin` | writeLimiter | [`cancelEarlyExit`](../server/src/controllers/staffController.js) | Cancel early exit |
| GET | `/api/staff/cover` | Signed in; `hod, principal, admin` | — | [`listCover`](../server/src/controllers/staffController.js) | List cover |
| GET | `/api/staff/cover/available` | Signed in; `hod, principal, admin` | — | [`availableSubstitutes`](../server/src/controllers/staffController.js) | Available substitutes |
| POST | `/api/staff/cover` | Signed in; `hod, principal, admin` | writeLimiter | [`assignCover`](../server/src/controllers/staffController.js) | Assign cover |
| DELETE | `/api/staff/cover/:id` | Signed in; `hod, principal, admin` | writeLimiter | [`cancelCover`](../server/src/controllers/staffController.js) | Cancel cover |

### Timetable and subjects

Defined in: [index.js](../server/src/routes/index.js). 19 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/timetable` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`getMyTimetable`](../server/src/controllers/timetableController.js) | Get my timetable |
| GET | `/api/timetable/export` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`exportTimetable`](../server/src/controllers/timetableController.js) | Export timetable |
| GET | `/api/timetable/master` | Signed in; `hod` | — | [`getMasterTimetable`](../server/src/controllers/timetableController.js) | Get master timetable |
| GET | `/api/timetable/master/pdf` | Signed in; `hod` | — | [`exportMasterTimetablePdf`](../server/src/controllers/timetableController.js) | Export master timetable pdf |
| GET | `/api/timetable/faculty-availability` | Signed in; `hod` | — | [`getFacultyAvailability`](../server/src/controllers/timetableController.js) | Get faculty availability |
| GET | `/api/timetable/faculty-availability/pdf` | Signed in; `hod` | — | [`exportFacultyAvailabilityPdf`](../server/src/controllers/timetableController.js) | Export faculty availability pdf |
| GET | `/api/timetable/current` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`getCurrentClass`](../server/src/controllers/timetableController.js) | Get current class |
| GET | `/api/timetable/my-schedule` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`getMySchedule`](../server/src/controllers/timetableController.js) | Get my schedule |
| GET | `/api/timetable/faculty-options` | Signed in; `TIMETABLE_WRITE_ROLES` | — | [`listFacultyOptions`](../server/src/controllers/timetableController.js) | List faculty options |
| GET | `/api/timetable/faculty-busy` | Signed in; `TIMETABLE_WRITE_ROLES` | — | [`listFacultyBusy`](../server/src/controllers/timetableController.js) | List faculty busy |
| GET | `/api/timetable/section/:section` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`getSectionTimetable`](../server/src/controllers/timetableController.js) | Get section timetable |
| GET | `/api/timetable/faculty/:id` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`getFacultyTimetable`](../server/src/controllers/timetableController.js) | Get faculty timetable |
| GET | `/api/subjects` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`listSubjects`](../server/src/controllers/timetableController.js) | List subjects |
| POST | `/api/subjects` | Signed in; `TIMETABLE_WRITE_ROLES` | writeLimiter | [`createSubject`](../server/src/controllers/timetableController.js) | Create subject |
| PUT | `/api/subjects/:id` | Signed in; `TIMETABLE_WRITE_ROLES` | — | [`updateSubject`](../server/src/controllers/timetableController.js) | Update subject |
| DELETE | `/api/subjects/:id` | Signed in; `TIMETABLE_WRITE_ROLES` | — | [`deleteSubject`](../server/src/controllers/timetableController.js) | Delete subject |
| POST | `/api/timetable` | Signed in; `TIMETABLE_WRITE_ROLES` | writeLimiter | [`createSlot`](../server/src/controllers/timetableController.js) | Create slot |
| PUT | `/api/timetable/:id` | Signed in; `TIMETABLE_WRITE_ROLES` | — | [`updateSlot`](../server/src/controllers/timetableController.js) | Update slot |
| DELETE | `/api/timetable/:id` | Signed in; `TIMETABLE_WRITE_ROLES` | — | [`deleteSlot`](../server/src/controllers/timetableController.js) | Delete slot |

### Exams

Defined in: [index.js](../server/src/routes/index.js). 6 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/exams/options` | Signed in; `EXAM_VIEW_ROLES` | — | [`examOptions`](../server/src/controllers/examController.js) | Exam options |
| GET | `/api/exams` | Signed in; `EXAM_VIEW_ROLES` | — | [`listExams`](../server/src/controllers/examController.js) | List exams |
| POST | `/api/exams` | Signed in; `EXAM_MANAGE_ROLES` | writeLimiter | [`createExams`](../server/src/controllers/examController.js) | Create exams |
| PUT | `/api/exams/:id` | Signed in; `EXAM_MANAGE_ROLES` | writeLimiter | [`updateExam`](../server/src/controllers/examController.js) | Update exam |
| PATCH | `/api/exams/:id/publish` | Signed in; `EXAM_MANAGE_ROLES` | writeLimiter | [`publishExam`](../server/src/controllers/examController.js) | Publish exam |
| PATCH | `/api/exams/:id/cancel` | Signed in; `EXAM_MANAGE_ROLES` | writeLimiter | [`cancelExam`](../server/src/controllers/examController.js) | Cancel exam |

### Holidays

Defined in: [index.js](../server/src/routes/index.js). 5 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/holidays` | Signed in; `TIMETABLE_VIEW_ROLES` | — | [`listHolidays`](../server/src/controllers/holidayController.js) | List holidays |
| GET | `/api/holidays/options` | Signed in; `HOLIDAY_MANAGE_ROLES` | — | [`holidayOptions`](../server/src/controllers/holidayController.js) | Holiday options |
| POST | `/api/holidays` | Signed in; `HOLIDAY_MANAGE_ROLES` | writeLimiter | [`createHoliday`](../server/src/controllers/holidayController.js) | Create holiday |
| PUT | `/api/holidays/:id` | Signed in; `HOLIDAY_MANAGE_ROLES` | writeLimiter | [`updateHoliday`](../server/src/controllers/holidayController.js) | Update holiday |
| DELETE | `/api/holidays/:id` | Signed in; `HOLIDAY_MANAGE_ROLES` | — | [`cancelHoliday`](../server/src/controllers/holidayController.js) | Cancel holiday |

### Transport (buses, routes, trips, history)

Defined in: [index.js](../server/src/routes/index.js). 29 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/transport/tracker/locations` | Public, HMAC-signed body (vehicle tracker webhook) | trackerLimiter | [`trackerWebhook`](../server/src/controllers/transportController.js) | GPS tracker pushes bus positions (HMAC of raw body checked) |
| GET | `/api/transport/config` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getConfig`](../server/src/controllers/transportController.js) | Get config |
| GET | `/api/transport/buses` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`listBuses`](../server/src/controllers/transportController.js) | List buses |
| GET | `/api/transport/buses/:id` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getBus`](../server/src/controllers/transportController.js) | Get bus |
| GET | `/api/transport/buses/:id/eta` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getEta`](../server/src/controllers/transportController.js) | Get eta |
| GET | `/api/transport/routes` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`listRoutes`](../server/src/controllers/transportController.js) | List routes |
| GET | `/api/transport/routes/:id` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getRoute`](../server/src/controllers/transportController.js) | Get route |
| GET | `/api/transport/search` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`search`](../server/src/controllers/transportController.js) | Search |
| GET | `/api/transport/me` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getMine`](../server/src/controllers/transportController.js) | Get mine |
| POST | `/api/transport/trips` | Signed in; `TRIP_SHARER_ROLES` | writeLimiter | [`startTripCtrl`](../server/src/controllers/transportController.js) | Start trip |
| GET | `/api/transport/trips/:id/journey` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getJourney`](../server/src/controllers/transportHistoryController.js) | Get journey |
| PATCH | `/api/transport/trips/:id/direction` | Signed in; `TRIP_SHARER_ROLES ∪ TRANSPORT_MANAGE_ROLES` | writeLimiter | [`setDirection`](../server/src/controllers/transportHistoryController.js) | Set direction |
| POST | `/api/transport/trips/:id/stop-events` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`recordStopEvent`](../server/src/controllers/transportHistoryController.js) | Record stop event |
| GET | `/api/transport/history/trips` | Signed in; `HISTORY_VIEWERS` | — | [`listHistory`](../server/src/controllers/transportHistoryController.js) | List history |
| GET | `/api/transport/history/trips/:id` | Signed in; `HISTORY_VIEWERS` | — | [`getHistoryTrip`](../server/src/controllers/transportHistoryController.js) | Get history trip |
| GET | `/api/transport/history/report` | Signed in; `TRANSPORT_HISTORY_ROLES` | — | [`historyReport`](../server/src/controllers/transportHistoryController.js) | History report |
| POST | `/api/transport/trips/:id/stop` | Signed in; `TRIP_SHARER_ROLES` | writeLimiter | [`stopTripCtrl`](../server/src/controllers/transportController.js) | Stop trip |
| GET | `/api/transport/trips/:id` | Signed in; `TRANSPORT_VIEW_ROLES` | — | [`getTrip`](../server/src/controllers/transportController.js) | Get trip |
| POST | `/api/transport/trips/:id/locations` | Signed in; `TRIP_SHARER_ROLES` | locationLimiter | [`postTripLocations`](../server/src/controllers/transportController.js) | Phone of an assigned staff member posts bus GPS fixes; emits `bus:location` |
| POST | `/api/transport/routes/preview-geometry` | Signed in; `TRANSPORT_MANAGE_ROLES` | routingLimiter | [`previewRouteGeometry`](../server/src/controllers/transportController.js) | Preview route geometry |
| POST | `/api/transport/routes` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`createRoute`](../server/src/controllers/transportController.js) | Create route |
| PUT | `/api/transport/routes/:id` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`updateRoute`](../server/src/controllers/transportController.js) | Update route |
| POST | `/api/transport/buses` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`createBus`](../server/src/controllers/transportController.js) | Create bus |
| PUT | `/api/transport/buses/:id` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`updateBus`](../server/src/controllers/transportController.js) | Update bus |
| GET | `/api/transport/tracker-status` | Signed in; `TRANSPORT_MANAGE_ROLES` | — | [`trackerStatus`](../server/src/controllers/transportController.js) | Tracker status |
| GET | `/api/transport/assignments` | Signed in; `TRANSPORT_MANAGE_ROLES` | — | [`listAssignments`](../server/src/controllers/transportController.js) | List assignments |
| GET | `/api/transport/people` | Signed in; `TRANSPORT_MANAGE_ROLES` | — | [`pickPeople`](../server/src/controllers/transportController.js) | Pick people |
| PUT | `/api/transport/assignments` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`upsertAssignment`](../server/src/controllers/transportController.js) | Upsert assignment |
| DELETE | `/api/transport/assignments/:id` | Signed in; `TRANSPORT_MANAGE_ROLES` | writeLimiter | [`deleteAssignment`](../server/src/controllers/transportController.js) | Delete assignment |

### Study materials

Defined in: [index.js](../server/src/routes/index.js). 8 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/study-materials` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | — | [`listMaterials`](../server/src/controllers/studyMaterialController.js) | List materials |
| GET | `/api/study-materials/filters` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | — | [`getMaterialFilters`](../server/src/controllers/studyMaterialController.js) | Get material filters |
| GET | `/api/study-materials/my-assignments` | Signed in; `faculty` | — | [`getMyAssignments`](../server/src/controllers/studyMaterialController.js) | Get my assignments |
| GET | `/api/study-materials/status` | Signed in; `STUDY_MATERIAL_STATUS_ROLES` | — | [`getUploadStatus`](../server/src/controllers/studyMaterialController.js) | Get upload status |
| GET | `/api/study-materials/:id` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | — | [`getMaterial`](../server/src/controllers/studyMaterialController.js) | Get material |
| POST | `/api/study-materials` | Signed in; `STUDY_MATERIAL_WRITE_ROLES` | writeLimiter | [`createMaterial`](../server/src/controllers/studyMaterialController.js) | Create material |
| PUT | `/api/study-materials/:id` | Signed in; `STUDY_MATERIAL_WRITE_ROLES` | — | [`updateMaterial`](../server/src/controllers/studyMaterialController.js) | Update material |
| DELETE | `/api/study-materials/:id` | Signed in; `STUDY_MATERIAL_WRITE_ROLES` | — | [`deleteMaterial`](../server/src/controllers/studyMaterialController.js) | Delete material |

### AI study assistant (Groq) and AI Doubts (self-hosted)

Defined in: [index.js](../server/src/routes/index.js), [ai/router.js](../server/ai/router.js). 11 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/ai/study-assistant/chat` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | aiMinuteLimiter, aiHourLimiter | [`chat`](../server/src/controllers/aiController.js) | Chat |
| GET | `/api/ai/study-assistant/conversations` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | — | [`listConversations`](../server/src/controllers/aiController.js) | List conversations |
| GET | `/api/ai/study-assistant/conversations/:id` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | — | [`getConversation`](../server/src/controllers/aiController.js) | Get conversation |
| DELETE | `/api/ai/study-assistant/conversations/:id` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` | — | [`deleteConversation`](../server/src/controllers/aiController.js) | Delete conversation |
| POST | `/api/ai/study-doubts/chat` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | own per-minute limiter | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | Ask the self-hosted model a study question (optionally streamed) |
| GET | `/api/ai/study-doubts/me` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | Credit balance and limits |
| GET | `/api/ai/study-doubts/materials` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | Study materials the student may attach |
| GET | `/api/ai/study-doubts/conversations` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | List own AI Doubts conversations |
| GET | `/api/ai/study-doubts/conversations/:id` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | Read one conversation |
| PATCH | `/api/ai/study-doubts/conversations/:id` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | Rename a conversation |
| DELETE | `/api/ai/study-doubts/conversations/:id` | Signed in; `STUDY_MATERIAL_VIEW_ROLES` (503 unless LOCAL_AI_ENABLED) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | Delete a conversation |

### Gate pass

Defined in: [index.js](../server/src/routes/index.js). 37 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/gate-pass` | Signed in; `STUDENT_ROLES` | writeLimiter | [`createGatePass`](../server/src/controllers/gatePassController.js) | Create gate pass |
| POST | `/api/gate-pass/outing` | Signed in; `STUDENT_ROLES` | writeLimiter | [`createDayScholarOuting`](../server/src/controllers/gatePassController.js) | Create day scholar outing |
| POST | `/api/gate-pass/emergency` | Signed in; `STUDENT_ROLES` | writeLimiter | [`createEmergencyGatePass`](../server/src/controllers/gatePassController.js) | Create emergency gate pass |
| GET | `/api/gate-pass` | Signed in | — | [`listGatePasses`](../server/src/controllers/gatePassController.js) | List gate passes |
| GET | `/api/gate-pass/dashboard` | Signed in; `GATE_VIEW, EMERGENCY_AUTHORITIES.filter((r` | — | [`gateDashboard`](../server/src/controllers/gatePassController.js) | Gate dashboard |
| GET | `/api/gate-pass/dashboard/security` | Signed in; `GATE_SECURITY` | — | [`securityDashboard`](../server/src/controllers/gatePassController.js) | Security dashboard |
| GET | `/api/gate-pass/dashboard/security/students` | Signed in; `GATE_SECURITY` | — | [`securityStudentList`](../server/src/controllers/gatePassController.js) | Security student list |
| POST | `/api/gate-pass/verify` | Signed in; `GATE_SECURITY` | verifyLimiter | [`verifyGatePass`](../server/src/controllers/gatePassController.js) | Verify gate pass |
| POST | `/api/gate-pass/return/verify` | Signed in; `GATE_SECURITY` | verifyLimiter | [`verifyReturnCredential`](../server/src/controllers/gatePassController.js) | Verify return credential |
| GET | `/api/gate-pass/bind-groups` | Signed in; `BIND_ROLES` | — | [`listBindGroups`](../server/src/controllers/gatePassBindController.js) | List bind groups |
| POST | `/api/gate-pass/bind-groups` | Signed in; `GATE_FACULTY` | writeLimiter | [`createBindGroup`](../server/src/controllers/gatePassBindController.js) | Create bind group |
| GET | `/api/gate-pass/bind-groups/:id` | Signed in; `BIND_ROLES` | — | [`getBindGroup`](../server/src/controllers/gatePassBindController.js) | Get bind group |
| DELETE | `/api/gate-pass/bind-groups/:id` | Signed in; `GATE_FACULTY` | writeLimiter | [`deleteBindGroup`](../server/src/controllers/gatePassBindController.js) | Delete bind group |
| POST | `/api/gate-pass/bind-groups/:id/submit` | Signed in; `GATE_FACULTY` | writeLimiter | [`submitBindGroup`](../server/src/controllers/gatePassBindController.js) | Submit bind group |
| PATCH | `/api/gate-pass/bind-groups/:id/hod-review` | Signed in; `GATE_HOD` | writeLimiter | [`hodReviewBindGroup`](../server/src/controllers/gatePassBindController.js) | Hod review bind group |
| PATCH | `/api/gate-pass/bind-groups/:id/principal-review` | Signed in; `GATE_PRINCIPAL` | writeLimiter | [`principalReviewBindGroup`](../server/src/controllers/gatePassBindController.js) | Principal review bind group |
| PATCH | `/api/gate-pass/bind-groups/:id/members/:passId/reject` | Signed in; `hod, principal, admin` | writeLimiter | [`rejectBindMember`](../server/src/controllers/gatePassBindController.js) | Reject bind member |
| POST | `/api/gate-pass/:id/bind` | Signed in; `GATE_FACULTY` | writeLimiter | [`bindGatePass`](../server/src/controllers/gatePassBindController.js) | Bind gate pass |
| DELETE | `/api/gate-pass/:id/bind` | Signed in; `GATE_FACULTY` | writeLimiter | [`unbindGatePass`](../server/src/controllers/gatePassBindController.js) | Unbind gate pass |
| GET | `/api/gate-pass/:id` | Signed in | — | [`getGatePass`](../server/src/controllers/gatePassController.js) | Get gate pass |
| GET | `/api/gate-pass/:id/qr` | Signed in | — | [`getGatePassQr`](../server/src/controllers/gatePassController.js) | Get gate pass qr |
| GET | `/api/gate-pass/:id/parent-otp` | Signed in; `GATE_FACULTY` | — | [`getParentOtp`](../server/src/controllers/gatePassController.js) | Get parent otp |
| POST | `/api/gate-pass/:id/parent-otp` | Signed in; `GATE_FACULTY` | otpLimiter | [`requestParentOtp`](../server/src/controllers/gatePassController.js) | Request parent otp |
| POST | `/api/gate-pass/:id/parent-otp/verify` | Signed in; `GATE_FACULTY` | otpLimiter | [`verifyParentOtp`](../server/src/controllers/gatePassController.js) | Verify parent otp |
| PATCH | `/api/gate-pass/:id/faculty-review` | Signed in; `GATE_FACULTY` | — | [`facultyReview`](../server/src/controllers/gatePassController.js) | Faculty review |
| PATCH | `/api/gate-pass/:id/hod-review` | Signed in; `GATE_HOD` | — | [`hodReview`](../server/src/controllers/gatePassController.js) | Hod review |
| PATCH | `/api/gate-pass/:id/principal-review` | Signed in; `GATE_PRINCIPAL` | — | [`principalReview`](../server/src/controllers/gatePassController.js) | Principal review |
| POST | `/api/gate-pass/mass-approve` | Signed in; `principal` | writeLimiter | [`massApproveGatePass`](../server/src/controllers/gatePassController.js) | Mass approve gate pass |
| PATCH | `/api/gate-pass/:id/cancel` | Signed in | — | [`cancelGatePass`](../server/src/controllers/gatePassController.js) | Cancel gate pass |
| PATCH | `/api/gate-pass/:id/emergency-review` | Signed in; `EMERGENCY_AUTHORITIES` | — | [`emergencyReview`](../server/src/controllers/gatePassController.js) | Emergency review |
| PATCH | `/api/gate-pass/:id/out` | Signed in; `GATE_SECURITY` | verifyLimiter | [`recordOut`](../server/src/controllers/gatePassController.js) | Record out |
| PATCH | `/api/gate-pass/:id/in` | Signed in; `GATE_SECURITY` | verifyLimiter | [`recordIn`](../server/src/controllers/gatePassController.js) | Record in |
| POST | `/api/gate-pass/:id/return-location/verify` | Signed in; `STUDENT_ROLES` | returnLocationLimiter | [`verifyReturnLocation`](../server/src/controllers/gatePassController.js) | Verify return location |
| GET | `/api/gate-pass/:id/return-credential` | Signed in; `STUDENT_ROLES` | — | [`getReturnCredential`](../server/src/controllers/gatePassController.js) | Get return credential |
| PATCH | `/api/gate-pass/:id/return-override` | Signed in; `admin` | writeLimiter | [`adminReturnOverride`](../server/src/controllers/gatePassController.js) | Admin return override |
| PATCH | `/api/gate-pass/:id/revoke` | Signed in; `admin, principal` | — | [`revokeGatePass`](../server/src/controllers/gatePassController.js) | Revoke gate pass |
| GET | `/api/dev/otp` | Signed in; `admin` | devOnly | [`listDevOtps`](../server/src/controllers/gatePassController.js) | List dev otps |

### Gate Scanner desktop app

Defined in: [gateScannerRoutes.js](../server/src/routes/gateScannerRoutes.js). 7 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/gate-scanner/session` | `security` (Gate Scanner) | — | [`session`](../server/src/controllers/gateScannerController.js) | Gate Scanner session info for the signed-in security user |
| GET | `/api/gate-scanner/dashboard` | `security` (Gate Scanner) | — | [`dashboard`](../server/src/controllers/gateScannerController.js) | Dashboard |
| GET | `/api/gate-scanner/outside` | `security` (Gate Scanner) | — | [`outside`](../server/src/controllers/gateScannerController.js) | Outside |
| POST | `/api/gate-scanner/scans` | `security` (Gate Scanner) | gateScanLimiter | [`submitScan`](../server/src/controllers/gateScannerController.js) | Gate Scanner submits one scanned QR / code (in or out) |
| GET | `/api/gate-scanner/scans/:scanId` | `security` (Gate Scanner) | — | [`getScan`](../server/src/controllers/gateScannerController.js) | Get scan |
| GET | `/api/gate-scanner/history` | `security` (Gate Scanner) | — | [`history`](../server/src/controllers/gateScannerController.js) | History |
| GET | `/api/gate-scanner/attempts` | `security` (Gate Scanner) | — | [`attempts`](../server/src/controllers/gateScannerController.js) | Attempts |

### Lost and found

Defined in: [index.js](../server/src/routes/index.js). 7 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/lost-found` | Signed in | writeLimiter | [`reportItem`](../server/src/controllers/lostFoundController.js) | Report item |
| GET | `/api/lost-found` | Signed in | — | [`listItems`](../server/src/controllers/lostFoundController.js) | List items |
| GET | `/api/lost-found/:id` | Signed in | — | [`getItem`](../server/src/controllers/lostFoundController.js) | Get item |
| GET | `/api/lost-found/:id/matches` | Signed in | — | [`findMatches`](../server/src/controllers/lostFoundController.js) | Find matches |
| PUT | `/api/lost-found/:id` | Signed in | — | [`updateItem`](../server/src/controllers/lostFoundController.js) | Update item |
| DELETE | `/api/lost-found/:id` | Signed in | — | [`deleteItem`](../server/src/controllers/lostFoundController.js) | Delete item |
| PATCH | `/api/lost-found/:id/status` | Signed in | — | [`updateStatus`](../server/src/controllers/lostFoundController.js) | Update status |

### Complaints (grievances)

Defined in: [index.js](../server/src/routes/index.js). 8 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/complaints` | Signed in; `student` | writeLimiter | [`createComplaint`](../server/src/controllers/complaintController.js) | Create complaint |
| GET | `/api/complaints` | Signed in | — | [`listComplaints`](../server/src/controllers/complaintController.js) | List complaints |
| GET | `/api/complaints/dashboard` | Signed in; `admin, chairman` | — | [`complaintDashboard`](../server/src/controllers/complaintController.js) | Complaint dashboard |
| GET | `/api/complaints/:id` | Signed in | — | [`getComplaint`](../server/src/controllers/complaintController.js) | Get complaint |
| PATCH | `/api/complaints/:id/authority-update` | Signed in; `COMPLAINT_AUTHORITY_ROLES, admin` | — | [`authorityUpdate`](../server/src/controllers/complaintController.js) | Authority update |
| PATCH | `/api/complaints/:id/not-resolved` | Signed in | — | [`markNotResolved`](../server/src/controllers/complaintController.js) | Mark not resolved |
| PATCH | `/api/complaints/:id/resolved` | Signed in | — | [`markResolved`](../server/src/controllers/complaintController.js) | Mark resolved |
| PATCH | `/api/complaints/:id/cancel` | Signed in | — | [`cancelComplaint`](../server/src/controllers/complaintController.js) | Cancel complaint |

### Analytics

Defined in: [index.js](../server/src/routes/index.js). 6 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/analytics/student` | Signed in | — | [`studentAnalytics`](../server/src/controllers/analyticsController.js) | Student analytics |
| GET | `/api/analytics/faculty` | Signed in; `STAFF_VIEW` | — | [`facultyAnalytics`](../server/src/controllers/analyticsController.js) | Faculty analytics |
| GET | `/api/analytics/department` | Signed in; `STAFF_VIEW` | — | [`departmentAnalytics`](../server/src/controllers/analyticsController.js) | Department analytics |
| GET | `/api/analytics/college` | Signed in; `admin, principal` | — | [`collegeAnalytics`](../server/src/controllers/analyticsController.js) | College analytics |
| GET | `/api/analytics/gate` | Signed in; `STAFF_VIEW` | — | [`gateAnalytics`](../server/src/controllers/analyticsController.js) | Gate analytics |
| GET | `/api/analytics/club/:id` | Signed in | — | [`clubAnalytics`](../server/src/controllers/analyticsController.js) | Club analytics |

### Promotions (semester roll-over)

Defined in: [index.js](../server/src/routes/index.js). 5 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/promotions/preview` | Signed in; `principal` | — | [`previewPromotion`](../server/src/controllers/promotionController.js) | Preview promotion |
| GET | `/api/promotions` | Signed in; `principal` | — | [`listPromotions`](../server/src/controllers/promotionController.js) | List promotions |
| GET | `/api/promotions/:id` | Signed in; `principal` | — | [`getPromotion`](../server/src/controllers/promotionController.js) | Get promotion |
| POST | `/api/promotions` | Signed in; `principal` | writeLimiter, promotionPassword | [`applyPromotion`](../server/src/controllers/promotionController.js) | Apply promotion |
| POST | `/api/promotions/:id/undo` | Signed in; `principal` | writeLimiter, promotionPassword | [`undoPromotion`](../server/src/controllers/promotionController.js) | Undo promotion |

### SOS alerts

Defined in: [index.js](../server/src/routes/index.js). 4 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/sos` | Signed in | writeLimiter | [`createAlert`](../server/src/controllers/sosController.js) | Raise an SOS; emits `sos:new` to responders and bystanders |
| GET | `/api/sos` | Signed in; `SOS_RESPONDER_ROLES` | — | [`listAlerts`](../server/src/controllers/sosController.js) | List alerts |
| PATCH | `/api/sos/:id/ack` | Signed in; `SOS_RESPONDER_ROLES` | writeLimiter | [`acknowledgeAlert`](../server/src/controllers/sosController.js) | Acknowledge alert |
| PATCH | `/api/sos/:id/resolve` | Signed in; `SOS_RESPONDER_ROLES` | writeLimiter | [`resolveAlert`](../server/src/controllers/sosController.js) | Resolve alert |

### Hostel

Defined in: [index.js](../server/src/routes/index.js). 2 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/hostel/summary` | Signed in; `HOSTEL_VIEW_ROLES` | — | [`summary`](../server/src/controllers/hostelController.js) | Summary |
| GET | `/api/hostel/students` | Signed in; `HOSTEL_VIEW_ROLES` | — | [`listStudents`](../server/src/controllers/hostelController.js) | List students |

### Skill Wallet

Defined in: [skillWalletRoutes.js](../server/src/routes/skillWalletRoutes.js). 72 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/skill-wallet/config` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`readConfig`](../server/src/controllers/skillWallet/managementController.js) | Read config |
| PUT | `/api/skill-wallet/config` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`updateConfig`](../server/src/controllers/skillWallet/managementController.js) | Update config |
| GET | `/api/skill-wallet/projects` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`listMyProjects`](../server/src/controllers/skillWallet/projectController.js) | List my projects |
| POST | `/api/skill-wallet/projects` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`createProject`](../server/src/controllers/skillWallet/projectController.js) | Create project |
| POST | `/api/skill-wallet/assets/project-image` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletUploadLimiter | [`uploadProjectImage`](../server/src/controllers/skillWallet/projectController.js) | Upload project image |
| GET | `/api/skill-wallet/projects/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`getProject`](../server/src/controllers/skillWallet/projectController.js) | Get project |
| PUT | `/api/skill-wallet/projects/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`updateProject`](../server/src/controllers/skillWallet/projectController.js) | Update project |
| DELETE | `/api/skill-wallet/projects/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`deleteProject`](../server/src/controllers/skillWallet/projectController.js) | Delete project |
| GET | `/api/skill-wallet/projects/:id/history` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`projectHistory`](../server/src/controllers/skillWallet/projectController.js) | Project history |
| POST | `/api/skill-wallet/projects/:id/submit` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`submitForReview`](../server/src/controllers/skillWallet/projectController.js) | Submit for review |
| POST | `/api/skill-wallet/projects/:id/withdraw` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`withdrawSubmission`](../server/src/controllers/skillWallet/projectController.js) | Withdraw submission |
| POST | `/api/skill-wallet/projects/:id/milestones` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`addMilestone`](../server/src/controllers/skillWallet/projectController.js) | Add milestone |
| GET | `/api/skill-wallet/projects/:id/team` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`getTeam`](../server/src/controllers/skillWallet/teamController.js) | Get team |
| POST | `/api/skill-wallet/projects/:id/invitations` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletInviteLimiter | [`inviteByRollNo`](../server/src/controllers/skillWallet/teamController.js) | Invite by roll no |
| POST | `/api/skill-wallet/projects/:id/team/leave` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`leaveTeam`](../server/src/controllers/skillWallet/teamController.js) | Leave team |
| POST | `/api/skill-wallet/projects/:id/team/transfer` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`transferOwnership`](../server/src/controllers/skillWallet/teamController.js) | Transfer ownership |
| DELETE | `/api/skill-wallet/projects/:id/team/:userId` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`removeMember`](../server/src/controllers/skillWallet/teamController.js) | Remove member |
| GET | `/api/skill-wallet/invitations` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`listInvitations`](../server/src/controllers/skillWallet/teamController.js) | List invitations |
| POST | `/api/skill-wallet/invitations/:id/accept` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`acceptInvitation`](../server/src/controllers/skillWallet/teamController.js) | Accept invitation |
| POST | `/api/skill-wallet/invitations/:id/decline` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`declineInvitation`](../server/src/controllers/skillWallet/teamController.js) | Decline invitation |
| DELETE | `/api/skill-wallet/invitations/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`cancelInvitation`](../server/src/controllers/skillWallet/teamController.js) | Cancel invitation |
| GET | `/api/skill-wallet/projects/:id/publication` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`getPublication`](../server/src/controllers/skillWallet/publicationController.js) | Get publication |
| PUT | `/api/skill-wallet/projects/:id/publication` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`setPublication`](../server/src/controllers/skillWallet/publicationController.js) | Set publication |
| POST | `/api/skill-wallet/projects/:id/publication/consent` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`setConsent`](../server/src/controllers/skillWallet/publicationController.js) | Set consent |
| GET | `/api/skill-wallet/gallery` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`gallery`](../server/src/controllers/skillWallet/galleryController.js) | Gallery |
| GET | `/api/skill-wallet/gallery/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`galleryProjectDetail`](../server/src/controllers/skillWallet/galleryController.js) | Gallery project detail |
| GET | `/api/skill-wallet/leaderboard` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`getLeaderboard`](../server/src/controllers/skillWallet/galleryController.js) | Get leaderboard |
| POST | `/api/skill-wallet/projects/:id/like` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`toggleLike`](../server/src/controllers/skillWallet/galleryController.js) | Toggle like |
| GET | `/api/skill-wallet/projects/:id/comments` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listComments`](../server/src/controllers/skillWallet/galleryController.js) | List comments |
| POST | `/api/skill-wallet/projects/:id/comments` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletCommentLimiter | [`addComment`](../server/src/controllers/skillWallet/galleryController.js) | Add comment |
| DELETE | `/api/skill-wallet/comments/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`deleteComment`](../server/src/controllers/skillWallet/galleryController.js) | Delete comment |
| POST | `/api/skill-wallet/projects/:id/report` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletCommentLimiter | [`reportContent`](../server/src/controllers/skillWallet/galleryController.js) | Report content |
| POST | `/api/skill-wallet/projects/:id/contact` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletContactLimiter | [`requestContact`](../server/src/controllers/skillWallet/galleryController.js) | Request contact |
| GET | `/api/skill-wallet/contact-requests` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listContactRequests`](../server/src/controllers/skillWallet/galleryController.js) | List contact requests |
| POST | `/api/skill-wallet/contact-requests/:id/respond` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`respondContact`](../server/src/controllers/skillWallet/galleryController.js) | Respond contact |
| GET | `/api/skill-wallet/portfolio/me` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`portfolio`](../server/src/controllers/skillWallet/galleryController.js) | Portfolio |
| GET | `/api/skill-wallet/portfolio/:userId` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`portfolio`](../server/src/controllers/skillWallet/galleryController.js) | Portfolio |
| GET | `/api/skill-wallet/certifications` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`listMyCertifications`](../server/src/controllers/skillWallet/certificationController.js) | List my certifications |
| POST | `/api/skill-wallet/certifications` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletUploadLimiter | [`createCertification`](../server/src/controllers/skillWallet/certificationController.js) | Create certification |
| GET | `/api/skill-wallet/certifications/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`getMyCertification`](../server/src/controllers/skillWallet/certificationController.js) | Get my certification |
| PUT | `/api/skill-wallet/certifications/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletUploadLimiter | [`updateCertification`](../server/src/controllers/skillWallet/certificationController.js) | Update certification |
| DELETE | `/api/skill-wallet/certifications/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`deleteCertification`](../server/src/controllers/skillWallet/certificationController.js) | Delete certification |
| GET | `/api/skill-wallet/profile-links` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | — | [`listLinks`](../server/src/controllers/skillWallet/linkController.js) | List links |
| POST | `/api/skill-wallet/profile-links` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`createLink`](../server/src/controllers/skillWallet/linkController.js) | Create link |
| PUT | `/api/skill-wallet/profile-links/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`updateLink`](../server/src/controllers/skillWallet/linkController.js) | Update link |
| DELETE | `/api/skill-wallet/profile-links/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe`; `SKILL_WALLET_STUDENT_ROLES` | skillWalletWriteLimiter | [`deleteLink`](../server/src/controllers/skillWallet/linkController.js) | Delete link |
| GET | `/api/skill-wallet/review/me` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`myReviewerRoles`](../server/src/controllers/skillWallet/reviewController.js) | My reviewer roles |
| GET | `/api/skill-wallet/review/queue` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`reviewQueue`](../server/src/controllers/skillWallet/reviewController.js) | Review queue |
| GET | `/api/skill-wallet/review/projects/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`reviewDetail`](../server/src/controllers/skillWallet/reviewController.js) | Review detail |
| POST | `/api/skill-wallet/review/projects/:id/reviews` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`submitReview`](../server/src/controllers/skillWallet/reviewController.js) | Submit review |
| GET | `/api/skill-wallet/review/certifications` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`verifierQueue`](../server/src/controllers/skillWallet/certificationController.js) | Verifier queue |
| GET | `/api/skill-wallet/review/certifications/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`verifierDetail`](../server/src/controllers/skillWallet/certificationController.js) | Verifier detail |
| POST | `/api/skill-wallet/review/certifications/:id/decision` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`decideCertification`](../server/src/controllers/skillWallet/certificationController.js) | Decide certification |
| GET | `/api/skill-wallet/management/overview` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`overview`](../server/src/controllers/skillWallet/managementController.js) | Overview |
| GET | `/api/skill-wallet/management/projects` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listManagedProjects`](../server/src/controllers/skillWallet/managementController.js) | List managed projects |
| GET | `/api/skill-wallet/management/staff` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`searchStaff`](../server/src/controllers/skillWallet/managementController.js) | Search staff |
| PUT | `/api/skill-wallet/management/projects/:id/reviewers` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`assignReviewers`](../server/src/controllers/skillWallet/managementController.js) | Assign reviewers |
| POST | `/api/skill-wallet/management/projects/:id/hide` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`hideProject`](../server/src/controllers/skillWallet/managementController.js) | Hide project |
| POST | `/api/skill-wallet/management/projects/:id/unhide` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`unhideProject`](../server/src/controllers/skillWallet/managementController.js) | Unhide project |
| GET | `/api/skill-wallet/management/recommendations` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listRecommendations`](../server/src/controllers/skillWallet/managementController.js) | List recommendations |
| PATCH | `/api/skill-wallet/management/recommendations/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`updateRecommendation`](../server/src/controllers/skillWallet/managementController.js) | Update recommendation |
| GET | `/api/skill-wallet/management/milestones` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listMilestones`](../server/src/controllers/skillWallet/managementController.js) | List milestones |
| PATCH | `/api/skill-wallet/management/milestones/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`decideMilestone`](../server/src/controllers/skillWallet/managementController.js) | Decide milestone |
| GET | `/api/skill-wallet/management/reports` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listReports`](../server/src/controllers/skillWallet/managementController.js) | List reports |
| PATCH | `/api/skill-wallet/management/reports/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`resolveReport`](../server/src/controllers/skillWallet/managementController.js) | Resolve report |
| GET | `/api/skill-wallet/management/designations` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | — | [`listDesignations`](../server/src/controllers/skillWallet/managementController.js) | List designations |
| POST | `/api/skill-wallet/management/designations` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`grantDesignation`](../server/src/controllers/skillWallet/managementController.js) | Grant designation |
| DELETE | `/api/skill-wallet/management/designations/:id` | Signed in; `SKILL_WALLET_COLLEGE_ROLES` + `coe` | skillWalletWriteLimiter | [`revokeDesignation`](../server/src/controllers/skillWallet/managementController.js) | Revoke designation |
| GET | `/api/skill-wallet/public/gallery` | Public | skillWalletPublicLimiter | [`publicGallery`](../server/src/controllers/skillWallet/galleryController.js) | Public gallery |
| GET | `/api/skill-wallet/public/gallery/:id` | Public | skillWalletPublicLimiter | [`publicProjectDetail`](../server/src/controllers/skillWallet/galleryController.js) | Public project detail |
| GET | `/api/skill-wallet/public/leaderboard` | Public | skillWalletPublicLimiter | [`publicLeaderboard`](../server/src/controllers/skillWallet/galleryController.js) | Public leaderboard |
| GET | `/api/skill-wallet/files/:token` | Public | skillWalletPublicLimiter | [`downloadFile`](../server/src/controllers/skillWallet/fileController.js) | Download file |

### Alumni

Defined in: [alumniRoutes.js](../server/src/routes/alumniRoutes.js). 57 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| GET | `/api/alumni/dashboard` | Signed in; `alumni` | — | [`getAlumniDashboard`](../server/src/controllers/alumni/alumniDashboardController.js) | Get alumni dashboard |
| GET | `/api/alumni/me` | Signed in | — | [`getMyProfile`](../server/src/controllers/alumni/alumniProfileController.js) | Get my profile |
| PUT | `/api/alumni/me` | Signed in | writeLimiter | [`updateMyProfile`](../server/src/controllers/alumni/alumniProfileController.js) | Update my profile |
| GET | `/api/alumni/filters` | Signed in | — | [`getAlumniFilters`](../server/src/controllers/alumni/alumniProfileController.js) | Get alumni filters |
| GET | `/api/alumni/jobs` | Signed in | — | [`listJobs`](../server/src/controllers/alumni/alumniJobsController.js) | List jobs |
| POST | `/api/alumni/jobs` | Signed in; `alumni, faculty, hod, admin` | writeLimiter | [`createJob`](../server/src/controllers/alumni/alumniJobsController.js) | Create job |
| GET | `/api/alumni/jobs/:id` | Signed in | — | [`getJobById`](../server/src/controllers/alumni/alumniJobsController.js) | Get job by id |
| PATCH | `/api/alumni/jobs/:id` | Signed in | — | [`updateJob`](../server/src/controllers/alumni/alumniJobsController.js) | Update job |
| PATCH | `/api/alumni/jobs/:id/close` | Signed in | — | [`closeJob`](../server/src/controllers/alumni/alumniJobsController.js) | Close job |
| PATCH | `/api/alumni/jobs/:id/reopen` | Signed in | — | [`reopenJob`](../server/src/controllers/alumni/alumniJobsController.js) | Reopen job |
| DELETE | `/api/alumni/jobs/:id` | Signed in | — | [`removeJob`](../server/src/controllers/alumni/alumniJobsController.js) | Remove job |
| POST | `/api/alumni/jobs/:id/apply` | Signed in; `student` | writeLimiter | [`applyToJob`](../server/src/controllers/alumni/alumniJobsController.js) | Apply to job |
| GET | `/api/alumni/jobs/:id/applications` | Signed in | — | [`listJobApplications`](../server/src/controllers/alumni/alumniJobsController.js) | List job applications |
| GET | `/api/alumni/job-applications/mine` | Signed in; `student` | — | [`listMyJobApplications`](../server/src/controllers/alumni/alumniJobsController.js) | List my job applications |
| PATCH | `/api/alumni/job-applications/:id` | Signed in | — | [`updateApplication`](../server/src/controllers/alumni/alumniJobsController.js) | Update application |
| PATCH | `/api/alumni/job-applications/:id/withdraw` | Signed in; `student` | — | [`withdrawApplication`](../server/src/controllers/alumni/alumniJobsController.js) | Withdraw application |
| GET | `/api/alumni/events` | Signed in | — | [`listEvents`](../server/src/controllers/alumni/alumniEventsController.js) | List events |
| POST | `/api/alumni/events` | Signed in; `alumni, faculty, hod, admin` | writeLimiter | [`createEvent`](../server/src/controllers/alumni/alumniEventsController.js) | Create event |
| GET | `/api/alumni/events/:id` | Signed in | — | [`getEventById`](../server/src/controllers/alumni/alumniEventsController.js) | Get event by id |
| PATCH | `/api/alumni/events/:id` | Signed in | — | [`updateEvent`](../server/src/controllers/alumni/alumniEventsController.js) | Update event |
| POST | `/api/alumni/events/:id/approve` | Signed in; `admin, hod` | — | [`approveEvent`](../server/src/controllers/alumni/alumniEventsController.js) | Approve event |
| POST | `/api/alumni/events/:id/reject` | Signed in; `admin, hod` | — | [`rejectEvent`](../server/src/controllers/alumni/alumniEventsController.js) | Reject event |
| POST | `/api/alumni/events/:id/cancel` | Signed in | — | [`cancelEvent`](../server/src/controllers/alumni/alumniEventsController.js) | Cancel event |
| POST | `/api/alumni/events/:id/rsvp` | Signed in | writeLimiter | [`rsvpEvent`](../server/src/controllers/alumni/alumniEventsController.js) | Rsvp event |
| DELETE | `/api/alumni/events/:id/rsvp` | Signed in | — | [`cancelRsvp`](../server/src/controllers/alumni/alumniEventsController.js) | Cancel rsvp |
| GET | `/api/alumni/events/:id/attendees` | Signed in | — | [`listAttendees`](../server/src/controllers/alumni/alumniEventsController.js) | List attendees |
| POST | `/api/alumni/events/:id/checkin` | Signed in | — | [`checkInAttendee`](../server/src/controllers/alumni/alumniEventsController.js) | Check in attendee |
| GET | `/api/alumni/chapters` | Signed in | — | [`listChapters`](../server/src/controllers/alumni/alumniChaptersController.js) | List chapters |
| POST | `/api/alumni/chapters` | Signed in; `admin, hod` | — | [`createChapter`](../server/src/controllers/alumni/alumniChaptersController.js) | Create chapter |
| GET | `/api/alumni/chapters/:slug` | Signed in | — | [`getChapterBySlug`](../server/src/controllers/alumni/alumniChaptersController.js) | Get chapter by slug |
| PATCH | `/api/alumni/chapters/:slug` | Signed in | — | [`updateChapter`](../server/src/controllers/alumni/alumniChaptersController.js) | Update chapter |
| DELETE | `/api/alumni/chapters/:slug` | Signed in; `admin` | — | [`archiveChapter`](../server/src/controllers/alumni/alumniChaptersController.js) | Archive chapter |
| POST | `/api/alumni/chapters/:slug/join` | Signed in; `alumni, faculty, hod, admin` | — | [`joinChapter`](../server/src/controllers/alumni/alumniChaptersController.js) | Join chapter |
| DELETE | `/api/alumni/chapters/:slug/join` | Signed in | — | [`leaveChapter`](../server/src/controllers/alumni/alumniChaptersController.js) | Leave chapter |
| PATCH | `/api/alumni/chapters/:slug/members/:userId` | Signed in | — | [`approveMember`](../server/src/controllers/alumni/alumniChaptersController.js) | Approve member |
| GET | `/api/alumni/chapters/:slug/members` | Signed in | — | [`listMembers`](../server/src/controllers/alumni/alumniChaptersController.js) | List members |
| GET | `/api/alumni/chapters/:slug/posts` | Signed in | — | [`listPosts`](../server/src/controllers/alumni/alumniChaptersController.js) | List posts |
| POST | `/api/alumni/chapters/:slug/posts` | Signed in | writeLimiter | [`createPost`](../server/src/controllers/alumni/alumniChaptersController.js) | Create post |
| DELETE | `/api/alumni/chapters/posts/:id` | Signed in | — | [`deletePost`](../server/src/controllers/alumni/alumniChaptersController.js) | Delete post |
| PATCH | `/api/alumni/chapters/posts/:id/pin` | Signed in | — | [`pinPost`](../server/src/controllers/alumni/alumniChaptersController.js) | Pin post |
| POST | `/api/alumni/chapters/posts/:id/like` | Signed in | — | [`toggleLikePost`](../server/src/controllers/alumni/alumniChaptersController.js) | Toggle like post |
| GET | `/api/alumni/chapters/posts/:id/comments` | Signed in | — | [`listComments`](../server/src/controllers/alumni/alumniChaptersController.js) | List comments |
| POST | `/api/alumni/chapters/posts/:id/comments` | Signed in | writeLimiter | [`addComment`](../server/src/controllers/alumni/alumniChaptersController.js) | Add comment |
| DELETE | `/api/alumni/chapters/comments/:id` | Signed in | — | [`deleteComment`](../server/src/controllers/alumni/alumniChaptersController.js) | Delete comment |
| POST | `/api/alumni/import/preview` | Signed in; `admin, hod` | uploadLimiter | [`previewImport`](../server/src/controllers/alumni/alumniImportController.js) | Preview import |
| POST | `/api/alumni/import/:batchId/commit` | Signed in; `admin, hod` | — | [`commitImport`](../server/src/controllers/alumni/alumniImportController.js) | Commit import |
| GET | `/api/alumni/import` | Signed in; `admin, hod` | — | [`listImports`](../server/src/controllers/alumni/alumniImportController.js) | List imports |
| GET | `/api/alumni/import/:id` | Signed in; `admin, hod` | — | [`getImportBatch`](../server/src/controllers/alumni/alumniImportController.js) | Get import batch |
| GET | `/api/alumni/invites` | Signed in; `admin, hod` | — | [`listInvites`](../server/src/controllers/alumni/alumniImportController.js) | List invites |
| POST | `/api/alumni/invites/:id/resend` | Signed in; `admin, hod` | — | [`resendInvite`](../server/src/controllers/alumni/alumniImportController.js) | Resend invite |
| PATCH | `/api/alumni/invites/:id/revoke` | Signed in; `admin, hod` | — | [`revokeInvite`](../server/src/controllers/alumni/alumniImportController.js) | Revoke invite |
| GET | `/api/alumni/analytics` | Signed in; `admin, hod, principal, dean, chairman` | — | [`getAlumniAnalytics`](../server/src/controllers/alumni/alumniAnalyticsController.js) | Get alumni analytics |
| GET | `/api/alumni/analytics/export` | Signed in; `admin, hod` | — | [`exportDirectoryCSV`](../server/src/controllers/alumni/alumniAnalyticsController.js) | Export directory csv |
| PATCH | `/api/alumni/:id/verify` | Signed in; `admin, hod` | — | [`verifyAlumniProfile`](../server/src/controllers/alumni/alumniProfileController.js) | Verify alumni profile |
| POST | `/api/alumni/:id/reject` | Signed in; `admin, hod` | — | [`rejectAlumniProfile`](../server/src/controllers/alumni/alumniProfileController.js) | Reject alumni profile |
| GET | `/api/alumni` | Signed in | — | [`listAlumniDirectory`](../server/src/controllers/alumni/alumniProfileController.js) | List alumni directory |
| GET | `/api/alumni/:userId` | Signed in | — | [`getAlumniProfile`](../server/src/controllers/alumni/alumniProfileController.js) | Get alumni profile |

### Mentorship

Defined in: [alumniRoutes.js](../server/src/routes/alumniRoutes.js). 38 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/mentorship-requests` | Signed in; `student` | writeLimiter | [`createRequest`](../server/src/controllers/alumni/mentorshipController.js) | Create request |
| POST | `/api/alumni/mentorship-requests` | Signed in; `student` | writeLimiter | [`createRequest`](../server/src/controllers/alumni/mentorshipController.js) | Create request |
| GET | `/api/mentorship-requests` | Signed in | — | [`listRequests`](../server/src/controllers/alumni/mentorshipController.js) | List requests |
| GET | `/api/alumni/mentorship-requests` | Signed in | — | [`listRequests`](../server/src/controllers/alumni/mentorshipController.js) | List requests |
| GET | `/api/mentorship-requests/:id` | Signed in | — | [`getRequestById`](../server/src/controllers/alumni/mentorshipController.js) | Get request by id |
| GET | `/api/alumni/mentorship-requests/:id` | Signed in | — | [`getRequestById`](../server/src/controllers/alumni/mentorshipController.js) | Get request by id |
| PATCH | `/api/mentorship-requests/:id` | Signed in; `alumni, admin` | — | [`respondToRequest`](../server/src/controllers/alumni/mentorshipController.js) | Respond to request |
| PATCH | `/api/alumni/mentorship-requests/:id` | Signed in; `alumni, admin` | — | [`respondToRequest`](../server/src/controllers/alumni/mentorshipController.js) | Respond to request |
| PATCH | `/api/mentorship-requests/:id/respond` | Signed in; `alumni, admin` | — | [`respondToRequest`](../server/src/controllers/alumni/mentorshipController.js) | Respond to request |
| PATCH | `/api/alumni/mentorship-requests/:id/respond` | Signed in; `alumni, admin` | — | [`respondToRequest`](../server/src/controllers/alumni/mentorshipController.js) | Respond to request |
| PATCH | `/api/mentorship-requests/:id/cancel` | Signed in | — | [`cancelRequest`](../server/src/controllers/alumni/mentorshipController.js) | Cancel request |
| PATCH | `/api/alumni/mentorship-requests/:id/cancel` | Signed in | — | [`cancelRequest`](../server/src/controllers/alumni/mentorshipController.js) | Cancel request |
| PATCH | `/api/mentorship-requests/:id/complete` | Signed in; `alumni, admin` | — | [`completeRequest`](../server/src/controllers/alumni/mentorshipController.js) | Complete request |
| PATCH | `/api/alumni/mentorship-requests/:id/complete` | Signed in; `alumni, admin` | — | [`completeRequest`](../server/src/controllers/alumni/mentorshipController.js) | Complete request |
| PATCH | `/api/mentorship-requests/:id/rate` | Signed in; `student` | — | [`rateRequest`](../server/src/controllers/alumni/mentorshipController.js) | Rate request |
| PATCH | `/api/alumni/mentorship-requests/:id/rate` | Signed in; `student` | — | [`rateRequest`](../server/src/controllers/alumni/mentorshipController.js) | Rate request |
| PATCH | `/api/mentorship-requests/:id/goals` | Signed in | — | [`updateGoals`](../server/src/controllers/alumni/mentorshipController.js) | Update goals |
| PATCH | `/api/alumni/mentorship-requests/:id/goals` | Signed in | — | [`updateGoals`](../server/src/controllers/alumni/mentorshipController.js) | Update goals |
| GET | `/api/mentorship/slots` | Signed in | — | [`listSlots`](../server/src/controllers/alumni/mentorshipController.js) | List slots |
| GET | `/api/alumni/mentorship/slots` | Signed in | — | [`listSlots`](../server/src/controllers/alumni/mentorshipController.js) | List slots |
| POST | `/api/mentorship/slots` | Signed in; `alumni, admin` | writeLimiter | [`createSlots`](../server/src/controllers/alumni/mentorshipController.js) | Create slots |
| POST | `/api/alumni/mentorship/slots` | Signed in; `alumni, admin` | writeLimiter | [`createSlots`](../server/src/controllers/alumni/mentorshipController.js) | Create slots |
| DELETE | `/api/mentorship/slots/:id` | Signed in; `alumni, admin` | — | [`deleteSlot`](../server/src/controllers/alumni/mentorshipController.js) | Delete slot |
| DELETE | `/api/alumni/mentorship/slots/:id` | Signed in; `alumni, admin` | — | [`deleteSlot`](../server/src/controllers/alumni/mentorshipController.js) | Delete slot |
| POST | `/api/mentorship/sessions` | Signed in; `student` | writeLimiter | [`bookSession`](../server/src/controllers/alumni/mentorshipController.js) | Book session |
| POST | `/api/alumni/mentorship/sessions` | Signed in; `student` | writeLimiter | [`bookSession`](../server/src/controllers/alumni/mentorshipController.js) | Book session |
| GET | `/api/mentorship/sessions` | Signed in | — | [`listSessions`](../server/src/controllers/alumni/mentorshipController.js) | List sessions |
| GET | `/api/alumni/mentorship/sessions` | Signed in | — | [`listSessions`](../server/src/controllers/alumni/mentorshipController.js) | List sessions |
| PATCH | `/api/mentorship/sessions/:id/reschedule` | Signed in | — | [`rescheduleSession`](../server/src/controllers/alumni/mentorshipController.js) | Reschedule session |
| PATCH | `/api/alumni/mentorship/sessions/:id/reschedule` | Signed in | — | [`rescheduleSession`](../server/src/controllers/alumni/mentorshipController.js) | Reschedule session |
| PATCH | `/api/mentorship/sessions/:id/cancel` | Signed in | — | [`cancelSession`](../server/src/controllers/alumni/mentorshipController.js) | Cancel session |
| PATCH | `/api/alumni/mentorship/sessions/:id/cancel` | Signed in | — | [`cancelSession`](../server/src/controllers/alumni/mentorshipController.js) | Cancel session |
| PATCH | `/api/mentorship/sessions/:id/complete` | Signed in; `alumni, admin` | — | [`completeSession`](../server/src/controllers/alumni/mentorshipController.js) | Complete session |
| PATCH | `/api/alumni/mentorship/sessions/:id/complete` | Signed in; `alumni, admin` | — | [`completeSession`](../server/src/controllers/alumni/mentorshipController.js) | Complete session |
| PATCH | `/api/mentorship/sessions/:id/notes` | Signed in | — | [`updateSessionNotes`](../server/src/controllers/alumni/mentorshipController.js) | Update session notes |
| PATCH | `/api/alumni/mentorship/sessions/:id/notes` | Signed in | — | [`updateSessionNotes`](../server/src/controllers/alumni/mentorshipController.js) | Update session notes |
| POST | `/api/mentorship/requests/:id/message` | Signed in | — | [`messageMentor`](../server/src/controllers/alumni/mentorshipController.js) | Message mentor |
| POST | `/api/alumni/mentorship/requests/:id/message` | Signed in | — | [`messageMentor`](../server/src/controllers/alumni/mentorshipController.js) | Message mentor |

### IT support console

Defined in: [superAdminRoutes.js](../server/src/routes/superAdminRoutes.js), [ai/router.js](../server/ai/router.js). 55 endpoints.

| Method | Path | Who can call | Extra middleware | Controller | Purpose |
|---|---|---|---|---|---|
| POST | `/api/console/reauth` | IT support (`super_admin`) | reauthLimiter | [`reauth`](../server/src/controllers/superAdminController.js) | Reauth |
| GET | `/api/console/overview` | IT support (`super_admin`) | — | [`overview`](../server/src/controllers/superAdminController.js) | Overview |
| GET | `/api/console/policies/catalogue` | IT support (`super_admin`) | — | [`policyCatalogue`](../server/src/controllers/superAdminController.js) | Policy catalogue |
| GET | `/api/console/admins` | IT support (`super_admin`) | — | [`listAdmins`](../server/src/controllers/superAdminController.js) | List admins |
| POST | `/api/console/admins` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`createAdmin`](../server/src/controllers/superAdminController.js) | Create admin |
| PATCH | `/api/console/admins/:id` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`updateAdmin`](../server/src/controllers/superAdminController.js) | Update admin |
| POST | `/api/console/admins/:id/status` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`setAdminStatus`](../server/src/controllers/superAdminController.js) | Set admin status |
| POST | `/api/console/admins/:id/reset-password` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`resetAdminPassword`](../server/src/controllers/superAdminController.js) | Reset admin password |
| POST | `/api/console/admins/:id/revoke-sessions` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`revokeAdminSessions`](../server/src/controllers/superAdminController.js) | Revoke admin sessions |
| PUT | `/api/console/admins/:id/policies` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`setAdminPolicies`](../server/src/controllers/superAdminController.js) | Set admin policies |
| PUT | `/api/console/admins/:id/modules` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`setAdminModules`](../server/src/controllers/superAdminController.js) | Set admin modules |
| PUT | `/api/console/admins/:id/delegation` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`setAdminDelegation`](../server/src/controllers/superAdminController.js) | Set admin delegation |
| GET | `/api/console/admins/:id/events` | IT support (`super_admin`) | — | [`adminEvents`](../server/src/controllers/superAdminController.js) | Admin events |
| GET | `/api/console/security/events` | IT support (`super_admin`) | — | [`securityEvents`](../server/src/controllers/superAdminController.js) | Security events |
| GET | `/api/console/security/suspicious-logins` | IT support (`super_admin`) | — | [`suspiciousLogins`](../server/src/controllers/superAdminController.js) | Suspicious logins |
| GET | `/api/console/security/audit` | IT support (`super_admin`) | — | [`auditTrail`](../server/src/controllers/superAdminController.js) | Audit trail |
| GET | `/api/console/security/otps` | IT support (`super_admin`) | — | [`listOtps`](../server/src/controllers/securityController.js) | List otps |
| GET | `/api/console/chats` | IT support (`super_admin`) | — | [`listChats`](../server/src/controllers/superAdminController.js) | List chats |
| GET | `/api/console/chats/:id/messages` | IT support (`super_admin`) | — | [`chatMessages`](../server/src/controllers/superAdminController.js) | Chat messages |
| GET | `/api/console/monitoring` | IT support (`super_admin`) | — | [`monitoring`](../server/src/controllers/superAdminController.js) | Monitoring |
| GET | `/api/console/recovery` | IT support (`super_admin`) | — | [`recoveryStatus`](../server/src/controllers/superAdminController.js) | Recovery status |
| GET | `/api/console/emergency/state` | IT support (`super_admin`) | — | [`emergencyState`](../server/src/controllers/superAdminController.js) | Emergency state |
| POST | `/api/console/emergency/transition` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`emergencyTransition`](../server/src/controllers/superAdminController.js) | Emergency transition |
| POST | `/api/console/emergency/health-check` | IT support (`super_admin`) + re-auth (`requireRecentReauth`) | superAdminWriteLimiter | [`emergencyHealthCheck`](../server/src/controllers/superAdminController.js) | Emergency health check |
| GET | `/api/console/soc/overview` | IT support (`super_admin`) | — | [`overview`](../server/src/controllers/socController.js) | Overview |
| GET | `/api/console/soc/alerts` | IT support (`super_admin`) | — | [`alerts`](../server/src/controllers/socController.js) | Alerts |
| GET | `/api/console/soc/errors` | IT support (`super_admin`) | — | [`listErrors`](../server/src/controllers/socController.js) | List errors |
| GET | `/api/console/soc/errors/:id` | IT support (`super_admin`) | — | [`getError`](../server/src/controllers/socController.js) | Get error |
| POST | `/api/console/soc/errors/:id/status` | IT support (`super_admin`) | superAdminWriteLimiter | [`setErrorStatus`](../server/src/controllers/socController.js) | Set error status |
| POST | `/api/console/soc/errors/:id/notes` | IT support (`super_admin`) | superAdminWriteLimiter | [`addErrorNote`](../server/src/controllers/socController.js) | Add error note |
| POST | `/api/console/soc/errors/:id/verify` | IT support (`super_admin`) | socRunLimiter | [`verifyError`](../server/src/controllers/socController.js) | Verify error |
| POST | `/api/console/soc/errors/:id/ai-explain` | IT support (`super_admin`) | aiMinuteLimiter | [`aiExplain`](../server/src/controllers/socController.js) | Ai explain |
| GET | `/api/console/soc/diagnostics` | IT support (`super_admin`) | — | [`listDiagnostics`](../server/src/controllers/socController.js) | List diagnostics |
| POST | `/api/console/soc/diagnostics/run` | IT support (`super_admin`) | socRunLimiter | [`runDiagnostic`](../server/src/controllers/socController.js) | Run diagnostic |
| POST | `/api/console/soc/diagnostics/sms-test` | IT support (`super_admin`) | smsTestLimiter | [`smsTest`](../server/src/controllers/socController.js) | Sms test |
| GET | `/api/console/soc/diagnostics/runs` | IT support (`super_admin`) | — | [`listRuns`](../server/src/controllers/socController.js) | List runs |
| GET | `/api/console/soc/diagnostics/runs/:id` | IT support (`super_admin`) | — | [`getRun`](../server/src/controllers/socController.js) | Get run |
| POST | `/api/console/soc/diagnostics/runs/:id/cancel` | IT support (`super_admin`) | — | [`cancelDiagnostic`](../server/src/controllers/socController.js) | Cancel diagnostic |
| GET | `/api/console/soc/incidents` | IT support (`super_admin`) | — | [`listIncidents`](../server/src/controllers/socController.js) | List incidents |
| GET | `/api/console/soc/incidents/assignees` | IT support (`super_admin`) | — | [`superAdmins`](../server/src/controllers/socController.js) | Super admins |
| POST | `/api/console/soc/incidents` | IT support (`super_admin`) | superAdminWriteLimiter | [`createIncident`](../server/src/controllers/socController.js) | Create incident |
| GET | `/api/console/soc/incidents/:id` | IT support (`super_admin`) | — | [`getIncident`](../server/src/controllers/socController.js) | Get incident |
| PATCH | `/api/console/soc/incidents/:id` | IT support (`super_admin`) | superAdminWriteLimiter | [`updateIncident`](../server/src/controllers/socController.js) | Update incident |
| POST | `/api/console/soc/incidents/:id/notes` | IT support (`super_admin`) | superAdminWriteLimiter | [`addIncidentNote`](../server/src/controllers/socController.js) | Add incident note |
| GET | `/api/console/soc/health` | IT support (`super_admin`) | — | [`health`](../server/src/controllers/socController.js) | Health |
| POST | `/api/console/soc/health/run` | IT support (`super_admin`) | socRunLimiter | [`health`](../server/src/controllers/socController.js) | Health |
| GET | `/api/console/soc/catalog` | IT support (`super_admin`) | — | [`catalog`](../server/src/controllers/socController.js) | Catalog |
| GET | `/api/console/soc/catalog/:code` | IT support (`super_admin`) | — | [`catalogEntry`](../server/src/controllers/socController.js) | Catalog entry |
| GET | `/api/console/soc/coverage` | IT support (`super_admin`) | — | [`coverage`](../server/src/controllers/socController.js) | Coverage |
| GET | `/api/console/ai-doubts/status` | IT support (`super_admin`) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | IT support: model status / kill-switch state |
| POST | `/api/console/ai-doubts/emergency-stop` | IT support (`super_admin`) + re-auth | superAdminWriteLimiter | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | IT support: stop AI Doubts (no resume endpoint) |
| GET | `/api/console/ai-doubts/blocked` | IT support (`super_admin`) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | IT support: students blocked by strikes |
| POST | `/api/console/ai-doubts/unblock` | IT support (`super_admin`) + re-auth | superAdminWriteLimiter | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | IT support: unblock a student |
| GET | `/api/console/ai-doubts/credits` | IT support (`super_admin`) | — | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | IT support: look up a student's credits |
| POST | `/api/console/ai-doubts/credits/grant` | IT support (`super_admin`) + re-auth | superAdminWriteLimiter | [`createStudyDoubtsRouter`](../server/ai/router.js) (inline) | IT support: grant credits |
