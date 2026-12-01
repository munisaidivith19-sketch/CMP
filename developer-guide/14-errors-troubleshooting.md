# 14. Errors and troubleshooting

This chapter explains how an error travels through the system: from the line of server code that throws it, through the JSON response, to the message a user sees in the web app, the Android app, the iOS app, the Expo app or the Windows Gate Scanner. It then gives a catalogue of the most important errors, points to the **full generated catalogue** of every server error message ([14a-error-catalog.md](14a-error-catalog.md)), describes the separate `error_handling/` diagnostics toolkit, and ends with step-by-step troubleshooting playbooks and debugging tools.

If you only have five minutes: read [section 1](#1-how-an-error-travels), the [special codes table](#24-special-error-codes-that-clients-act-on) and the [playbooks](#7-troubleshooting-playbooks).

## Contents

1. [How an error travels](#1-how-an-error-travels)
2. [Server side: classes, middleware, response shape, logging](#2-server-side)
3. [Error catalogue](#3-error-catalogue)
4. [How each client shows errors](#4-how-each-client-shows-errors)
5. [The `error_handling/` toolkit (Python)](#5-the-error_handling-toolkit)
6. [Developer handbook PDFs](#6-developer-handbook-pdfs)
7. [Troubleshooting playbooks](#7-troubleshooting-playbooks)
8. [How to debug](#8-how-to-debug)
9. [Known issues and documentation mismatches](#9-known-issues-and-documentation-mismatches)

---

## 1. How an error travels

**What it is.** Every API error, from any module, ends in one place: the Express error middleware `errorHandler` in [server/src/middleware/error.js](../server/src/middleware/error.js). It decides the HTTP status and the text, hides internal details in production, records serious errors in the SOC (Security Operations Centre, the IT support error store, see [section 8.3](#83-soc-console-and-diagnostics)), and sends one JSON body. Each client then turns that body into a message for the user.

```mermaid
flowchart TD
    A["Controller or service<br/>throw new ApiError(status, message)"] --> B["asyncHandler<br/>(utils/http.js) catches the rejected promise"]
    V["express-validator rule fails"] --> VV["validate()<br/>(middleware/validate.js)"] --> B2["next(new ApiError(422, ...))"]
    LIB["Library error<br/>Mongoose, Multer, body-parser, SDK"] --> B
    B --> EH["errorHandler<br/>(middleware/error.js)"]
    B2 --> EH
    EH --> MAP{"Known error type?"}
    MAP -- "CastError / ValidationError / E11000 / Multer / bad JSON" --> FRIENDLY["Mapped to 400 / 409 / 413 / 422<br/>with a safe message"]
    MAP -- "ApiError or expose=true" --> KEEP["Status and message kept"]
    MAP -- "anything else" --> PROD{"NODE_ENV=production?"}
    PROD -- yes --> MASK["500 Internal server error"]
    PROD -- no --> RAW["Real message (dev only)"]
    FRIENDLY --> SOC{"5xx (not MAINTENANCE) or 403?"}
    KEEP --> SOC
    MASK --> SOC
    RAW --> SOC
    SOC -- yes --> CAP["captureError() to SOC<br/>(services/soc/capture.js)"]
    SOC --> RES["res.status(s).json({ message, errors?, code?... })<br/>+ X-Request-Id header"]
    CAP --> RES
    RES --> WEB["Web: RTK Query baseQueryWithReauth<br/>sanitizeApiError, errMsg, toast"]
    RES --> AND["Android: ApiException, errMsg, Dialogs.alert"]
    RES --> IOS["iOS: APIError.from, userMessage"]
    RES --> EXPO["Expo: errMsg, Alert.alert"]
    RES --> GATE["Gate Scanner: classifyHttp, explain.js"]
```

**Rate limits are the exception.** A 429 from `express-rate-limit` is sent by the limiter itself and never reaches `errorHandler`. It is recorded in the SOC by `captureRateLimited` (same file) when the response finishes.

**Unknown routes.** `notFound` (same file) answers 404 with `Route not found: METHOD /path` in development and only `Not found` in production, so scanners cannot map the API.

### 1.1 The 401 "refresh and replay" sequence

Access tokens are short-lived. Every client handles a 401 the same way: refresh the session once, then repeat the request once.

```mermaid
sequenceDiagram
    participant UI as "Page / screen"
    participant BQ as "Client API layer"
    participant API as "Express API"
    UI->>BQ: request (e.g. GET /api/dashboard)
    BQ->>API: request with Bearer access token
    API-->>BQ: 401 "Your session has expired"
    alt body.reason == "idle"
        BQ->>UI: sign out (no refresh, session revoked for inactivity)
    else other 401
        BQ->>API: POST /api/auth/refresh (cookie or body refresh token)
        alt refresh OK
            API-->>BQ: new access token
            BQ->>API: replay the original request once
            API-->>BQ: 200 data
            BQ-->>UI: data
        else refresh fails
            API-->>BQ: 401 "No active session" / "Session expired, please sign in again"
            BQ->>UI: loggedOut(), show login page
        end
    end
```

The paths that never trigger this dance: web `NO_RETRY` in [client/src/services/api.js](../client/src/services/api.js) (`/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`); Android `NO_RETRY` in [Http.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Http.kt) (also `/auth/forgot-password`, `/auth/reset-password`).

---

## 2. Server side

### 2.1 Error classes and helpers

| Class / helper | File | What it is | Shown to the user in production? |
|---|---|---|---|
| `ApiError(status, message, errors?, data?)` | [utils/http.js](../server/src/utils/http.js) | The normal way to fail a request. `errors` = field list; `data` = extra keys merged into the JSON body (for example `{ code: 'MAINTENANCE' }`). | Yes, always (text is written for users). |
| `asyncHandler(fn)` | [utils/http.js](../server/src/utils/http.js) | Wraps an async route handler so a thrown error or rejected promise reaches `errorHandler`. Every controller uses it. | n/a |
| `assertHttpUrl(value, label)` | [utils/http.js](../server/src/utils/http.js) | Throws 422 unless a user-supplied link is `http(s)://` (blocks `javascript:` links). | Yes |
| `validate` / `idParam(...)` | [middleware/validate.js](../server/src/middleware/validate.js) | Runs express-validator rules; on failure throws `ApiError(422, firstMessage, [{field, message}])`. `idParam` rejects bad MongoDB ids with "Invalid id". | Yes |
| `AIServiceError(category)` | [services/ai/groqService.js](../server/src/services/ai/groqService.js) | Groq (Study Assistant) failures reduced to a category (`config`, `auth`, `rate_limit`, `timeout`, `overloaded`...). Message is one of a few safe sentences; status 429/499/502/503/504. Sets `expose = true`. | Yes (safe text only) |
| `LocalAIError(category)` | [server/ai/localModelClient.js](../server/ai/localModelClient.js) | Same idea for the self-hosted "AI Doubts" model (Ollama). | Yes (safe text only) |
| `TransitionError(status, message)` | [services/platformState.js](../server/src/services/platformState.js) | Refused platform-mode change (normal / maintenance / lockdown / recovery). Caught in [superAdminController.js](../server/src/controllers/superAdminController.js). | Through the controller |
| `RoutingError(code, message, status)` | [services/transport/routing.js](../server/src/services/transport/routing.js) | Bus road-route generation failures. Converted to `ApiError` with `code` in [transportController.js](../server/src/controllers/transportController.js). | Yes, via the conversion |
| `DiagnosticError(status, message)` | [services/soc/diagnostics/runner.js](../server/src/services/soc/diagnostics/runner.js) | Refused SOC diagnostic run. Converted to `ApiError` by `asDiagError` in [socController.js](../server/src/controllers/socController.js). | Yes, via the conversion |

> **Rule for new code:** throw `ApiError` with a sentence a student or teacher understands. Any other error type will be shown as "Internal server error" in production.

### 2.2 What `errorHandler` does with each error type

| Incoming error | Status sent | Message sent |
|---|---|---|
| `err.type === 'entity.parse.failed'` (bad JSON body) | 400 | `Malformed request body` |
| Mongoose `CastError` (bad id in a query) | 400 | `Invalid <path>` |
| Mongoose `ValidationError` (schema rule) | 422 | First field message; `errors` = every field |
| MongoDB duplicate key `code 11000` | 409 | `That <field> is already in use` |
| `multer.MulterError` `LIMIT_FILE_SIZE` | 413 | `File too large (max <MAX_UPLOAD_MB> MB)` |
| other `MulterError` | 400 | Multer's message |
| `err.type === 'entity.too.large'` (JSON over 200 kB, form over 50 kB, see [app.js](../server/src/app.js)) | 413 | `Request body too large` |
| `ApiError`, or any error with `expose === true` | `err.status` | `err.message` |
| anything else, **production** | 500 | `Internal server error` (details only in the server log) |
| anything else, development | `err.status` or 500 | real `err.message` |

Then:

- **SOC capture:** status ≥ 500 (except a `MAINTENANCE` 503) and every 403 are sent to `captureError` with source `express` or `authorization`.
- **Console log:** status ≥ 500 (except `MAINTENANCE`) prints `[error]` plus the full error to the server console.
- **Header:** `X-Request-Id` (the correlation id set by `correlationId` in [services/soc/monitors.js](../server/src/services/soc/monitors.js)) is added, so a user's failing request can be matched to a log line and a SOC record.

### 2.3 The JSON error shape

Every error response from the API has this shape:

```json
{
  "message": "Text for the user",
  "errors": [{ "field": "email", "message": "Enter a valid email" }],
  "code": "SOME_CODE",
  "...": "other extra keys from ApiError's data argument"
}
```

- `message` is always present.
- `errors` is present only for validation failures (422).
- Extra keys come from `ApiError`'s 4th argument (`data`). Examples: `code`, `locked`, `remainingAttempts`, `reason: "idle"`, `captchaRequired`, `siteKey`, `maintenance: true`.
- Exceptions: the self-hosted AI router ([server/ai/router.js](../server/ai/router.js)) adds `success: false`. `/uploads/private/*` 404s are plain text `Not found`.

### 2.4 Special error codes that clients act on

| Status | `code` | Where set | Who reacts and how |
|---|---|---|---|
| 503 | `MAINTENANCE` (also `maintenance: true`) | [middleware/platform.js](../server/src/middleware/platform.js), [authController.js](../server/src/controllers/authController.js) via `maintenanceBody` in [platformState.js](../server/src/services/platformState.js) | Web shows the maintenance page (`setMaintenance`). Gate Scanner shows "Under maintenance". Socket handshake refused with `maintenance`. |
| 403 | `POLICY_DENIED` | [middleware/adminPolicy.js](../server/src/middleware/adminPolicy.js) | Web refetches the admin's module list so the sidebar drops the module. |
| 403 | `CSRF_REJECTED` | [middleware/security.js](../server/src/middleware/security.js) | Web calls `/auth/refresh` (CSRF-exempt, issues a new token pair) and replays once. |
| 403 | `ORIGIN_BLOCKED` | [middleware/security.js](../server/src/middleware/security.js) | None. Fix `CLIENT_URL` / `APP_URL`. |
| 403 | `HTTPS_REQUIRED` | [middleware/https.js](../server/src/middleware/https.js) | None. Use HTTPS or fix proxy headers. |
| 403 | `PASSWORD_CHANGE_REQUIRED` | [middleware/platform.js](../server/src/middleware/platform.js) | Client sends user to change password. Gate Scanner: "Password change required". |
| 403 | `REAUTH_REQUIRED` | [middleware/platform.js](../server/src/middleware/platform.js) | IT support console asks for the password again ([Reauth.jsx](../client/src/components/console/Reauth.jsx)). |
| 403 | `TERMS_ACCEPTANCE_REQUIRED` | [middleware/platform.js](../server/src/middleware/platform.js) (`TERMS_REQUIRED_BODY`) | Clients show the Terms screen. |
| 401 / 403 | `GATE_SCANNER_ROLE_REQUIRED` | [middleware/auth.js](../server/src/middleware/auth.js), [authController.js](../server/src/controllers/authController.js) | Gate Scanner: "Not authorized". |
| 403 | `GATE_SCANNER_SCOPE` | [middleware/gateScanner.js](../server/src/middleware/gateScanner.js) | Gate Scanner: "Not available here". |
| 428 | `CAPTCHA_REQUIRED` (+ `captchaRequired`, `siteKey`) | [authController.js](../server/src/controllers/authController.js) | Web sign-in shows the Cloudflare Turnstile widget. Only for web browsers when Turnstile keys are set. |
| 400 | `LOGIN_KEY_STALE` | [services/loginCrypto.js](../server/src/services/loginCrypto.js) | Sign-in page must fetch the new public key (reload). |
| 401 | (no code) `reason: "idle"` | [middleware/auth.js](../server/src/middleware/auth.js), [utils/sessionIdle.js](../server/src/utils/sessionIdle.js) | Web signs out in every tab and shows "expired due to inactivity". |
| 429 | `UPLOAD_QUOTA` | [utils/uploadQuota.js](../server/src/utils/uploadQuota.js) | Message only. |
| 409 / 410 | `E2E_DEVICES_CHANGED` / `E2E_DEVICE_REVOKED` | [services/chatE2e.js](../server/src/services/chatE2e.js) | Chat client re-reads device keys / re-registers. |
| 409 | `POLICY_VERSION_CHANGED` | [services/legal.js](../server/src/services/legal.js) | Reload the latest Terms. |
| 409 / 403 | `trip_not_active`, `wrong_device`, `already_sharing`, `bus_busy`... | [transportController.js](../server/src/controllers/transportController.js), [services/transport/trips.js](../server/src/services/transport/trips.js), [stopEvents.js](../server/src/services/transport/stopEvents.js) | Driver app stops sharing / explains. |
| 503 | `AI_STOPPED` / `AI_DISABLED` | [server/ai/router.js](../server/ai/router.js) | AI Doubts screen shows the message. |

The full list of codes (including the routing codes `no_route`, `stop_off_road`, `timeout`...) is in the "Code" column of [14a-error-catalog.md](14a-error-catalog.md).

### 2.5 HTTP status conventions in this project

| Status | Used for | Count of throw sites* |
|---|---|---|
| 400 | Input that cannot be parsed or used (bad JSON, no file, bad id format, wrong current password) | 72 |
| 401 | Not signed in / token or session invalid or revoked | 18 |
| 403 | Signed in but not allowed (role, scope, ownership, time window, policy, CSRF, origin) | 250 |
| 404 | Not found **or not visible to this user** (the server often answers 404 instead of 403 so it does not reveal that a record exists) | 262 |
| 409 | Conflict with current state (duplicate, already done, wrong status) | 147 |
| 410 | Gone (expired invitation, retired "forgot password" flow) | 6 |
| 413 | File or body too large (from `errorHandler`) | - |
| 415 | Unsupported upload type | 1 |
| 422 | Validation or business rule failed (most common) | 446 |
| 423 | Locked after failed sign-ins | 5 |
| 428 | CAPTCHA required | 1 |
| 429 | Rate limit or quota | 8 (+ ~28 limiters) |
| 500 | Server fault / misconfiguration | 2 |
| 502 / 504 | Outside service failed / timed out (SMS, AI, routing) | 14 / 1 |
| 503 | Feature off, not configured, overloaded, maintenance | 15 |

\* Counted from `new ApiError(<number>, ...)` in `server/src` and `server/ai` on 2026-11-30. A few sites choose the status at run time.

### 2.6 Logging

| What | Where | Notes |
|---|---|---|
| HTTP request log | `morgan('dev')` in [app.js](../server/src/app.js) | **Development only** (not in production, not in tests). |
| Server faults | `console.error('[error]', err)` in [error.js](../server/src/middleware/error.js) | Only for status ≥ 500. |
| Startup and services | `console.log/warn/error` with a tag | See table below. There is no separate logging library; on Render these lines appear in the service's Logs tab. |
| SOC error store | `ErrorEvent` collection via [services/soc/capture.js](../server/src/services/soc/capture.js) | Redacted, deduplicated by fingerprint, storm-limited (300 writes/min, 100/min for noise). Shown in the IT support console. |
| Request metrics | [services/soc/metrics.js](../server/src/services/soc/metrics.js) | Counters in memory, flushed to the DB once a minute. |
| Audit / security log | [utils/auditLog.js](../server/src/utils/auditLog.js), [utils/securityLog.js](../server/src/utils/securityLog.js) | Sign-ins, admin actions, gate events. Not an error log. |
| Web client errors | `POST /api/client-errors` ([routes/index.js](../server/src/routes/index.js)) | Sent by the web app's error reporter; stored in the SOC. |
| Gate Scanner | `%APPDATA%\J.N.N Gate Scanner\logs\gate-scanner.log` | Written by [diagnosticsLog.cjs](../gate-scanner/electron/diagnosticsLog.cjs); 1 MB cap, rotates to `.1`. |
| Android crashes | Firebase Crashlytics via [CrashReporter.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/CrashReporter.kt) | Only when `google-services.json` was present at build time. |

Common log tags you will see in the server console:

| Tag | Meaning |
|---|---|
| `[db] MongoDB connected (local\|atlas) → host:port/db` | Database is up. You must see this line after every start. |
| `[db] Could not connect to MongoDB (...) attempt i/5` | Connection failed; it retries 5 times, 3 s apart, then exits with code 1. |
| `[api] CampusConnect API listening on http://localhost:<port>` | Server is listening. |
| `[env] <NAME> not set — using an insecure development default` | A secret is missing (allowed only outside production). |
| `[fcm] push enabled (Firebase project ...)` / `[fcm] push disabled: ...` | Push notification status at startup. |
| `[ai] GROQ_API_KEY is not set ...` | Study Assistant disabled. |
| `[push] failed:` / `[push] Expo push request failed:` | A push could not be sent (retried every 3 minutes). |
| `[subjects] sync failed`, `[timetable] period renumbering failed`, `[gate-pass] sweep`, `[uploads] sweep`, `[users] purge`... | A startup task or background job failed; jobs retry on the next tick. |
| `[error]` | An unhandled 5xx in a request. |

### 2.7 Startup errors (before any request)

| Message | Source | Fix |
|---|---|---|
| `Missing required environment variable: JWT_ACCESS_SECRET` (or `JWT_REFRESH_SECRET`, `CHAT_ENCRYPTION_KEY`) | `secret()` in [config/env.js](../server/src/config/env.js) | In production these must be set (and must not start with `replace_with`). Set them in the host's secret store. |
| `DB_TARGET=atlas but MONGO_URI_ATLAS is not set in .env` | [config/env.js](../server/src/config/env.js) | Set `MONGO_URI_ATLAS`, or use `DB_TARGET=local`. |
| `[db] Check your internet connection and that your IP is on the Atlas Network Access list...` | [config/db.js](../server/src/config/db.js) | Atlas: add your IP in Atlas → Network Access. |
| `[db] Is MongoDB Community Server running? Check MONGO_URI...` | [config/db.js](../server/src/config/db.js) | Local: start MongoDB (`net start MongoDB` on Windows). |
| `Error: listen EADDRINUSE :::5000` | `server.listen` in [server.js](../server/src/server.js) | Port taken. See [playbook 7.1](#71-server-will-not-start). |
| `✖ Refusing to run the demo seeder: ...` | [utils/seedGuard.js](../server/src/utils/seedGuard.js) | The seed refused a production/Atlas database. See [playbook 7.16](#716-seed-wiped-or-refused-to-run). |

Note: `start()` in [server.js](../server/src/server.js) has no `.catch`. A startup exception is observed by the SOC process monitor (`uncaughtExceptionMonitor` in [monitors.js](../server/src/services/soc/monitors.js)) and then Node prints it and exits. The `error_handling` catalogue lists this as API-012.

---

## 3. Error catalogue

### 3.1 The errors you will meet most often

These are hand-checked against the source. For everything else, use the full catalogue.

**Sign-in and sessions**

| Status | Code | Message | Where thrown | Meaning | How to fix |
|---|---|---|---|---|---|
| 401 | | Invalid email or password. N attempt(s) remaining before M-minute lock. | [authController.js:387](../server/src/controllers/authController.js#L387) | Wrong password for a real account (unknown emails get the same wording, so attackers cannot probe accounts). | Reset the password through the Class In-Charge or Admin (`POST /api/users/:id/reset-password`). |
| 423 | | Too many failed attempts. Account locked for N minute(s). | [authController.js:378](../server/src/controllers/authController.js#L378) | Per-account lock ([utils/loginSecurity.js](../server/src/utils/loginSecurity.js)). | Wait, or an authorised admin unlocks it (audit-logged). |
| 423 | | Too many failed sign-in attempts from this network. Try again in N minute(s). | [authController.js:214](../server/src/controllers/authController.js#L214) | Per-network lock. On shared campus Wi-Fi many people share one IP. | Wait. Check `TRUST_PROXY` (wrong value = every user has the proxy's IP). On the web, setting Turnstile keys switches to CAPTCHA mode instead. |
| 428 | `CAPTCHA_REQUIRED` | (varies) | [authController.js:202](../server/src/controllers/authController.js#L202) | Web CAPTCHA mode is on. | Solve the CAPTCHA. Tests: clear `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET`. |
| 429 | | A sign-in for this account is already in progress. Please try again in a moment. | [authController.js:230](../server/src/controllers/authController.js#L230) | Two sign-ins for the same account at once. | Retry after a moment. |
| 403 | | This account has been suspended. Contact the administrator. | [authController.js:397](../server/src/controllers/authController.js#L397) | `isActive` false. | Re-activate in the admin console if appropriate. |
| 403 | | Sign in from the web dashboard. | [authController.js:404](../server/src/controllers/authController.js#L404) | A role that may only use the web (the IT support account) tried a mobile app. | Use the web console. |
| 410 | | Forgot your password? Contact your Class In-Charge or Admin to reset your password. | [authController.js:613](../server/src/controllers/authController.js#L613) | Email password reset is retired. | Admin reset only. |
| 401 | | Please sign in to continue | [middleware/auth.js:17](../server/src/middleware/auth.js#L17) | No access token sent. | Sign in. Check the client sends `Authorization: Bearer`. |
| 401 | | Your session has expired | [middleware/auth.js:24](../server/src/middleware/auth.js#L24) | Access token expired or invalid signature. | Client refreshes automatically. If it always fails, `JWT_ACCESS_SECRET` may differ between instances or changed after a deploy. |
| 401 | | Your session has ended. Please sign in again. | [middleware/auth.js:34](../server/src/middleware/auth.js#L34) | Session row revoked (signed out elsewhere, password reset). | Sign in again. |
| 401 | (`reason: idle`) | Your session expired due to inactivity. Please log in again. | [middleware/auth.js:69](../server/src/middleware/auth.js#L69) | Web idle timeout ([utils/sessionIdle.js](../server/src/utils/sessionIdle.js)). | Sign in. Changing the idle rule is a policy decision. |
| 401 | | No active session | [authController.js:456](../server/src/controllers/authController.js#L456) | `/auth/refresh` with no refresh token (cookie missing). | Sign in. On the web check cookies are stored (see [7.4](#74-cookies-not-set-or-signed-out-after-every-reload)). |
| 400 | `LOGIN_KEY_STALE` | (varies) | [loginCrypto.js:46](../server/src/services/loginCrypto.js#L46) | Sign-in page used an old encryption key, usually after a server restart. | Reload the page. |

**Security, platform and permissions**

| Status | Code | Message | Where thrown | Meaning | How to fix |
|---|---|---|---|---|---|
| 403 | | You do not have permission to perform this action | [middleware/auth.js:117](../server/src/middleware/auth.js#L117) | `authorize(...roles)` refused the role. | Use the right account; never weaken `authorize()`. |
| 403 | `POLICY_DENIED` | Your administrator policies do not include this action | [adminPolicy.js:172](../server/src/middleware/adminPolicy.js#L172) | Policy-managed admin lacks this module. | Grant it in the IT support console. |
| 403 | `CSRF_REJECTED` | Invalid or expired CSRF token | [security.js:120](../server/src/middleware/security.js#L120) | Browser write without matching CSRF cookie + `X-CSRF-Token` header. | Usually self-heals (refresh + replay). If constant, the proxy is dropping cookies/headers, or the site is opened on a different origin. |
| 403 | `ORIGIN_BLOCKED` | Cross-origin request blocked by security policy | [security.js:104](../server/src/middleware/security.js#L104) | `Origin`/`Referer` not in `CLIENT_URL`/`APP_URL`. | Set exact origins (scheme + host + port), redeploy. |
| 403 | `HTTPS_REQUIRED` | HTTPS is required | [https.js:84](../server/src/middleware/https.js#L84) | Plain HTTP while `FORCE_HTTPS` is on. | Use HTTPS; behind a proxy set `TRUST_PROXY` and forward `X-Forwarded-Proto`. |
| 403 | `PASSWORD_CHANGE_REQUIRED` | Change your temporary password before continuing | [platform.js:54](../server/src/middleware/platform.js#L54) | Temporary password. | Change it. |
| 403 | `REAUTH_REQUIRED` | Confirm your password to continue | [platform.js:113](../server/src/middleware/platform.js#L113) | Sensitive IT support action. | Confirm the password. |
| 403 | `TERMS_ACCEPTANCE_REQUIRED` | Please read and accept the Terms and Conditions to continue. | [platform.js:83](../server/src/middleware/platform.js#L83) | First sign-in or new Terms version. | Accept the Terms. |
| 503 | `MAINTENANCE` | VEXON is temporarily unavailable for maintenance. Please try again later. (or the custom message) | [platform.js:32](../server/src/middleware/platform.js#L32) | Platform not in `normal` mode. | Return to normal mode in the console, or `node server/scripts/platform-mode.mjs normal`, or set `PLATFORM_MODE_OVERRIDE=normal` and restart. |

**Uploads**

| Status | Code | Message | Where thrown | Meaning | How to fix |
|---|---|---|---|---|---|
| 400 | | No file uploaded | [storage.js:72](../server/src/utils/storage.js#L72) | Multipart request without the file field. | Send the file in field `file`. |
| 415 | | Only JPG, PNG, WEBP, GIF ... files are allowed (text varies by kind) | [storage.js:78](../server/src/utils/storage.js#L78) | The real file type (sniffed with `file-type`, not the extension) is not allowed. | Convert the file. |
| 413 | | File too large (max N MB) | [error.js](../server/src/middleware/error.js) | Over `MAX_UPLOAD_MB` (default 5). | Smaller file or raise `MAX_UPLOAD_MB`. |
| 429 | `UPLOAD_QUOTA` | Daily upload limit reached (N files / M MB per day). Try again tomorrow. | [uploadQuota.js:20](../server/src/utils/uploadQuota.js#L20) | Per-user daily quota (`UPLOAD_DAILY_MAX_FILES` default 60, `UPLOAD_DAILY_MAX_MB` default 150). | Wait or raise the limits. |
| 429 | | Upload limit reached. Try again later. | [rateLimit.js:98](../server/src/middleware/rateLimit.js#L98) | 30 uploads / 10 min per IP. | Wait. |

**Outside services (SMS, AI, routing)**

| Status | Code | Message | Where thrown | Meaning | How to fix |
|---|---|---|---|---|---|
| 503 | | The college SMS service is not configured yet. Ask an administrator. | [collegeSmsProvider.js:34](../server/src/services/otp/providers/collegeSmsProvider.js#L34) | `OTP_SMS_ENABLED=true` but `SMS_*` values missing. | Set `SMS_API_URL`, `SMS_API_KEY`, `SMS_SENDER_ID`, template ids. |
| 503 | | The college SMS service is not configured securely. Ask an administrator. | [collegeSmsProvider.js:52](../server/src/services/otp/providers/collegeSmsProvider.js#L52) | `http://` SMS URL in production. | Use HTTPS, or opt in with `SMS_ALLOW_INSECURE_HTTP` (risk). |
| 502 | | Could not reach the SMS service. / The SMS service rejected the message. | [collegeSmsProvider.js:66](../server/src/services/otp/providers/collegeSmsProvider.js#L66) | Vendor down or refused. | Retry; check vendor; use the SOC "SMS test". |
| 503 | | The AI service is temporarily unavailable. Please try again later. | [groqService.js](../server/src/services/ai/groqService.js) | `GROQ_API_KEY` missing or invalid, or Groq down. | Set/rotate `GROQ_API_KEY`; check log `[ai]` lines. |
| 429 / 503 / 504 | | The AI service is busy right now... / ...handling a lot of requests... / The AI took too long... | [groqService.js](../server/src/services/ai/groqService.js) | Rate limit, local queue full, timeout. | Wait; tune `AI_*` env limits. |
| 503 | `AI_STOPPED` | AI Doubts has been switched off by IT support. Please try again later. | [ai/router.js:90](../server/ai/router.js#L90) | Kill switch file exists. | See [7.15](#715-ai-assistant-offline-or-switched-off). |
| 503 | `AI_DISABLED` | The AI doubts assistant is not enabled. | [ai/router.js:91](../server/ai/router.js#L91) | `LOCAL_AI_ENABLED` is not `true`. | Enable and set up Ollama, or ignore. |

**Real-time (Socket.IO handshake).** These are not HTTP responses; the socket's `connect_error` receives an `Error` with this message ([config/socket.js](../server/src/config/socket.js)):

| Error message | Cause | Fix |
|---|---|---|
| `unauthorized` | Access token missing/invalid/expired, session revoked, or the client is the Gate Scanner (which never joins real-time). | Client refreshes the session and reconnects. |
| `maintenance` | Platform not in normal mode. | Return to normal mode. |
| (HTTP 400/403 on `/socket.io`) | `allowRequest` refused plain HTTP while HTTPS is enforced, or browser origin not in `CLIENT_URL`. | Use HTTPS; fix `CLIENT_URL`; proxy must forward `Upgrade` headers. |

### 3.2 The full catalogue

[14a-error-catalog.md](14a-error-catalog.md) lists **1,037 distinct errors** (from 1,259 throw sites), grouped into 12 modules, plus all 28 rate-limit messages and **290 form-validation messages**. Columns: Status | Code | Message | Where thrown (file link with line) | Meaning | How to fix.

| Module (section in 14a) | Main files |
|---|---|
| Core middleware and shared helpers | `middleware/*`, `utils/http.js`, `utils/dates.js`, `utils/storage.js` |
| Sign-in, sessions, accounts, OTP and legal | `authController`, `accountController`, `loginCrypto`, `services/otp/*`, `legal*` |
| Users, staff, admin roles and promotion | `userController`, `adminController`, `adminRoleAssignmentController`, `adminPolicies`, `staffController`, `promotionController` |
| Attendance, timetable, exams, OD/leave, holidays | `attendanceController` (56 sites), `timetableController`, `examController`, `odLeaveController`, `attendanceReport` |
| Gate pass and Gate Scanner | `gatePassController` (73 sites, the largest), `gatePassBindController`, `gateScannerController` |
| Chat | `chatController`, `services/chatE2e.js` |
| Campus community | clubs, events, announcements, discussions, achievements, complaints, lost & found, reports, SOS, study materials, analytics |
| College bus / transport | `transportController`, `services/transport/*` |
| Alumni network and mentorship | `controllers/alumni/*` |
| Skill Wallet | `controllers/skillWallet/*`, `services/skillWallet/*` |
| AI | `services/ai/*`, `server/ai/*` |
| IT support console, SOC, platform modes | `superAdminController`, `socController`, `platformState`, `soc/diagnostics/runner.js` |

### 3.3 Regenerating the full catalogue

The catalogue is produced by three small Node scripts kept with this guide in [tools/error-catalog/](tools/error-catalog/). They only **read** the server code.

```bash
cd developer-guide/tools/error-catalog
node extract-errors.mjs ../../.. errors.json   # scans server/src and server/ai
node gen-catalog.mjs errors.json catalog.json   # groups, adds Meaning / How to fix
node build-14a.mjs ../../14a-error-catalog.md   # writes the appendix (+ ratelimit.md)
rm errors.json catalog.json
```

The "How to fix" text for codes is written per code in `gen-catalog.mjs` (`CODE_FIX`). For other rows it is a hint based on the status and the message words. Update `ratelimit.md` by hand if you change [rateLimit.js](../server/src/middleware/rateLimit.js).

### 3.4 Gate Scanner scan outcomes (not HTTP errors)

A gate scan answers **200 or 202** (202 = "pending", the client polls) with a `code` in the body, not an HTTP error. Messages are in `SCAN_MESSAGES` in [gateScannerController.js](../server/src/controllers/gateScannerController.js); the desktop app's explanations are in [gate-scanner/src/lib/explain.js](../gate-scanner/src/lib/explain.js).

| Code | Server message | Guard action (from explain.js) |
|---|---|---|
| `EXIT_RECORDED` | Exit recorded. | The student may leave. |
| `RETURN_RECORDED` | Return recorded — student is inside. | Student is back. |
| `ALREADY_RECORDED` | Already recorded at HH:MM — nothing was changed. (same student, gate, direction within 60 s) | Nothing changed. |
| `INVALID_PAYLOAD` | The QR code was incomplete or unreadable. Scan it again. | Brighten the phone screen, rescan. |
| `NOT_A_GATE_PASS` | This is not a J.N.N gate pass QR code. | Ask for the gate pass QR. |
| `CODE_NEEDS_DIRECTION` | Choose Exit code or Return code before entering a code by hand. | Pick direction. |
| `UNKNOWN_CREDENTIAL` | Invalid, expired or already-used gate pass code. | Do not let the student pass. |
| `UNKNOWN_RETURN` | Invalid or already-used return code. | Ask for a fresh Return QR. |
| `NOT_OUTSIDE` | This pass is not waiting for a return. | No exit recorded or already completed. |
| `RETURN_EXPIRED` | This return code has expired — ask the student to verify their location again. | Student re-verifies location. |
| `NOT_RECORDED` | This scan was not recorded. Scan the QR again. | Scan again. |

`explain.js` also has `ALREADY_USED`, `NOT_YET_OPEN`, `EXPIRED`, `REVOKED`, `NOT_APPROVED`, `NOT_VALID`; the server side of those is not confirmed from `SCAN_MESSAGES` (they may come from the gate-pass state checks).

### 3.5 SOC classification codes

When an error is captured, [services/soc/catalog.js](../server/src/services/soc/catalog.js) classifies it with a code shown in the IT support console: `DB_UNAVAILABLE`, `DB_CONNECTION_LOST`, `DB_OPERATION_TIMEOUT`, `DB_SERVER_ERROR`, `AUTHZ_POLICY_DENIED`, `AUTHZ_CSRF_REJECTED`, `AUTHZ_ORIGIN_BLOCKED`, `AUTHZ_REAUTH_REQUIRED`, `AUTHZ_PASSWORD_CHANGE_REQUIRED`, `AUTHZ_FORBIDDEN`, `RATE_LIMITED`, `AI_PROVIDER_ERROR`, `JOB_FAILED`, `SOCKET_CONNECTION_ERROR`, `PROCESS_UNCAUGHT`, and `UNCLASSIFIED` for anything else. Each entry carries a title, explanation and suggested fix that the console displays.

---

## 4. How each client shows errors

| Client | API layer file | Error type | Text shown | Where shown | Crash / error reporting |
|---|---|---|---|---|---|
| Web (React) | [client/src/services/api.js](../client/src/services/api.js) | RTK Query `{ status, data }` | `errMsg(err)` in [utils/format.js](../client/src/utils/format.js) | `react-hot-toast` (`Toaster` in [App.jsx](../client/src/App.jsx)), inline text, maintenance page, [ErrorBoundary.jsx](../client/src/components/ErrorBoundary.jsx) | [errorReporter.js](../client/src/services/errorReporter.js) → `POST /api/client-errors` (SOC) |
| Android (Kotlin) | [core/Http.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Http.kt) (endpoints in [core/Api.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Api.kt)) | `ApiException(status, data, kind)` | `errMsg(e)` in Http.kt | `Dialogs.alert(...)` (default in [core/Query.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Query.kt)) | Firebase Crashlytics ([CrashReporter.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/CrashReporter.kt)) |
| iOS (Swift) | [VEXONKit/Networking/APIClient.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/APIClient.swift) | `APIError` enum ([Errors/APIError.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Errors/APIError.swift)) | `error.userMessage` | `LoadState` view, alerts | Not confirmed from code |
| Expo (React Native) | [mobile/src/services/api.js](../mobile/src/services/api.js) | RTK Query error | `errMsg(err)` (same file) | `Alert.alert(title, errMsg(e))` | Not confirmed from code |
| Gate Scanner (Electron) | [gate-scanner/electron/apiClient.cjs](../gate-scanner/electron/apiClient.cjs) | classified `kind` string | `PROBLEMS` / `SCAN_CODES` in [src/lib/explain.js](../gate-scanner/src/lib/explain.js) | Scanner screen, Diagnostics screen | Local log file ([diagnosticsLog.cjs](../gate-scanner/electron/diagnosticsLog.cjs)) |

### 4.1 Web client

`baseQueryWithReauth` in [api.js](../client/src/services/api.js) wraps every request, in this order:

1. **401** (not on `NO_RETRY` paths): if `data.reason === 'idle'` → mark idle logout, broadcast logout to other tabs, `loggedOut()`. Otherwise refresh once (`refreshSession`, one shared in-flight promise) and replay; if refresh fails → `loggedOut()`.
2. **CSRF rejection** (`isCsrfRejection`, [csrfCookie.js](../client/src/services/csrfCookie.js)) → refresh (issues a new CSRF cookie) and replay once.
3. **403 `POLICY_DENIED`** → invalidate the `AccountModules` and `MyPolicies` caches (at most every 3 s).
4. **503 `MAINTENANCE`** → `setMaintenance(message)` (maintenance page).
5. **Network error or 5xx** → `reportClientError` (deduplicated: same error at most once per minute; at most 10 reports per minute; nothing before sign-in). The `x-request-id` header is attached as `correlationId`.
6. **Always** → `sanitizeApiError` ([safeError.js](../client/src/services/safeError.js)): replaces any message that looks like internals (HTML, stack frames, file paths, `E11000`, `ECONNREFUSED`...) or is longer than 300 characters with a generic sentence.

Generic texts the user may see:

| Situation | Text |
|---|---|
| `FETCH_ERROR` (no answer) | Cannot reach the server |
| `TIMEOUT_ERROR` | The server took too long to respond |
| 5xx with unsafe/missing message | Something went wrong on our side. Please try again. |
| 4xx with unsafe/missing message | The request could not be completed. |
| `errMsg` final fallback | Something went wrong |

**Render crashes**: [ErrorBoundary.jsx](../client/src/components/ErrorBoundary.jsx) shows "This part of VEXON hit a problem" with a "Try again" button, reports the crash (`kind: 'render'`), and resets when the route changes. Uncaught `window` errors and unhandled promise rejections are also reported (`install()` in errorReporter.js).

**Socket**: [client/src/services/socket.js](../client/src/services/socket.js) treats `connect_error` as a disconnect, and on `io server disconnect` (server dropped a revoked session) it re-authenticates.

### 4.2 Android (Kotlin)

- `ApiException.Kind`: `HTTP`, `NETWORK`, `TIMEOUT`. Timeouts: connect 15 s, read 30 s, call 20 s (default request timeout 20 s).
- **GET requests** are retried on network errors up to 2 more times with backoff (1 s, 2 s). **Writes are never retried**, so a slow "Save" is not applied twice.
- 401 → `Auth.refreshSession()`: `Ok` → replay; `Offline` → rethrow; `Expired` → `Auth.sessionExpired()` (sign-out).
- `errMsg`: server `message` if present; else "Cannot reach the JNN server — check your internet connection" (network), "The server is taking too long — please try again" (timeout), else "Something went wrong".
- Empty `API_URL` → `ApiException(0, NETWORK)` (no request sent). An id rejected by `ApiPath` → 400 "This item could not be opened (invalid link)".
- `Connection.set(...)` tracks online/offline state for the UI.
- Coroutines: screens must let `CancellationException` pass (see [testing/REPORT.md](../testing/REPORT.md): nine places were fixed on 29 Nov 2026).

### 4.3 iOS (Swift)

`APIError.from(status, body)` maps: `locked: true` → `.locked` (whatever the status); 400/422 → `.validation`; 401 → `.unauthorized`; 403 → `.forbidden`; 404 → `.notFound`; 409 → `.conflict`; 423 → `.locked`; 429 → `.rateLimited`; 5xx → `.server`; others → `.http`. Plus `.notConfigured`, `.network`, `.timeout`, `.cancelled` (never shown), `.decoding` (unexpected JSON). `userMessage` shows the server's message when present, otherwise a fixed sentence per case; `fieldErrors` maps the `errors` array by field.

### 4.4 Expo (React Native) app

`errMsg` in [mobile/src/services/api.js](../mobile/src/services/api.js): server message, else "Cannot reach the Vexon server — check your internet connection" (`FETCH_ERROR`), "The server is taking too long — please try again" (`TIMEOUT_ERROR`), else fallback. Default request timeout 20 s (90 s for the Study Assistant chat). Same 401 refresh-and-replay as the web.

### 4.5 Gate Scanner (Electron)

All HTTP runs in the Electron **main** process ([apiClient.cjs](../gate-scanner/electron/apiClient.cjs)); the page never sees a token. Errors are classified:

- `classifyHttp`: by `code` first (`GATE_SCANNER_ROLE_REQUIRED` → `role`, `GATE_SCANNER_SCOPE` → `scope`, `TERMS_ACCEPTANCE_REQUIRED` → `terms`, `PASSWORD_CHANGE_REQUIRED` → `password`, `MAINTENANCE` → `maintenance`), then by status (401 `auth`, 403 `forbidden`, 404 `notfound`, 423 `locked`, 429 `rate`, 400/409/410/422 `validation`, 5xx `server`).
- `classifyNetwork`: abort/timeout → `timeout` (**may have arrived**); certificate errors → `tls`; `ECONNREFUSED`/`ENOTFOUND`/`EAI_AGAIN`/`ENETUNREACH`... → `offline` (not arrived); `ECONNRESET` → `offline` but may have arrived.
- Retries: delays 400 ms, 1.2 s, 3 s, for `offline`, `timeout` and 502/503/504. A POST is retried only when the caller says it is idempotent (scans carry a `scanId` the server de-duplicates).
- 10 s default timeout. The renderer shows `PROBLEMS[kind]` from explain.js.

---

## 5. The `error_handling/` toolkit

**What it is.** A separate, Python-driven error-diagnosis system at the project root: [error_handling/](../error_handling/). It holds a machine-readable error catalogue (98 entries), tests that reproduce those errors safely, a diagnostic runner, and a PDF generator. It does **not** change the app; it reads it and tests it.

> **Important: `error_handling/` is git-ignored** (`.gitignore` line 32: `error_handling/`). It exists only on the original developer's machine. A fresh clone does not have it. **But** [.github/workflows/ci.yml](../.github/workflows/ci.yml) runs `python3 error_handling/diagnostics/validate_catalog.py --no-pdf-check` and `node --test error_handling/tests/backend/error_handler.test.mjs error_handling/tests/web/client_error_handling.test.mjs`. On GitHub those steps will fail because the files are missing. Either commit the folder (remove it from `.gitignore`) or remove those CI steps. Ask the project owner which.

**Where it lives (on disk).**

| Path | What |
|---|---|
| `error_handling/README.md` | Full instructions |
| `catalog/error_catalog.json`, `error_catalog.schema.json` | The catalogue. Entry ids by area: `WEB-001..010`, `API-001..014`, `AUTH-001..021`, `SOCK-001..003`, `UPL-001..005`, `DB-001..011`, `AND-001..009`, `IOS-001..007`, `DEP-001..012`, `EXT-001..007`. Each entry has signature, causes (ranked), how to distinguish, diagnostics commands, reproduction, tests and fix. |
| `diagnostics/run_diagnostics.py` | CLI runner |
| `diagnostics/validate_catalog.py` | Checks schema, unique ids, test references, that each `origin.contains` string still exists in the source, and PDF freshness |
| `diagnostics/checks/` | `common.py` (safety guards, server harness), `suites.py` (suite registry), `executor.py`, `builtin.py` |
| `tests/api/`, `tests/database/`, `tests/deployment/` | pytest suites |
| `tests/backend/`, `tests/web/` | `node:test` suites for the error middleware and the web client's error classification |
| `tests/android/`, `tests/ios/` | Pointers only. Native tests live in the apps: `mobile-kotlin/app/src/test/java/com/vexon/campus/ErrorHandlingTest.kt` and `mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/ErrorHandlingTests.swift` |
| `fixtures/test_db.mjs` | Seeds/drops the dedicated test database (guarded) |
| `templates/` | `architecture.md`, `workflow.md`, `decision_trees.md`, `limitations.md` (inputs to the PDF) |
| `generate_pdf.py`, `error_handling.pdf` | Builds the PDF from the catalogue + templates + latest report |
| `reports/` | Timestamped run reports (`latest.json`), passed through a redactor |
| `requirements.txt`, `pytest.ini` | Python setup |

**How to run it.** Needs Python 3.10+, Node 18.18+, and for some suites a local MongoDB on `127.0.0.1:27017`, `mongosh`, `pytest`, `reportlab`, `PyPDF2`.

```bash
python error_handling/diagnostics/run_diagnostics.py --list
python error_handling/diagnostics/validate_catalog.py
python error_handling/diagnostics/run_diagnostics.py --category login
python error_handling/diagnostics/run_diagnostics.py --id AUTH-005
python error_handling/diagnostics/run_diagnostics.py --all --allow-project-test-db --include-slow --heavy
python error_handling/generate_pdf.py
```

Exit codes: `0` all passed, `1` a check failed, `2` usage error / invalid catalogue, `3` nothing could run, `4` something blocked with `--fail-on-blocked`. Results are passed / failed / skipped / blocked (blocked = a tool or service is missing).

**Safety.** Test databases must be on localhost and named `*_errorhandling_test`; the project suites use `cmp_test` and need `--allow-project-test-db`. The backend under test starts from an empty folder so the real `server/.env` is never loaded. `--target <url>` does one read-only `GET /api/health`. The runner never applies a fix.

**How it relates to the app.** Each entry's `origin[]` points at a real source line by a `contains` string. If you rename or reword that line, `validate_catalog.py` fails. So when you change error text in `error.js`, `security.js`, `Http.kt`, `APIError.swift` and similar files, update the catalogue entry too.

---

## 6. Developer handbook PDFs

The folder `docs/04-developer-handbook/` contains eleven PDF guides, including **`06_Debugging_and_Error_Recovery_Guide.pdf`** and **`11_Error_Messages_Troubleshooting_Guide.pdf`**, plus the build scripts `build_handbook.py`, `build_error_catalog.py` and `validate_handbook.py`.

- `build_error_catalog.py` builds Guide 11 from a hand-written part (`src/parts/11_error_guide_main.md`) plus an appendix generated from every `ApiError(status, 'message')` in `server/src`, every `.withMessage('...')` in `server/src/routes`, and every rate-limit message. Run `python docs/04-developer-handbook/build_error_catalog.py` then `python docs/04-developer-handbook/build_handbook.py 11`.
- **The whole `docs/` folder is git-ignored** (`.gitignore` line 46). These files, and the links in `README.md` to `docs/05-technical-reference/...` (for example `GATE_SCANNER.md`, `SOC.md`, `CONSOLE.md`), are not in the repository. Ask the original developer for a copy.

This chapter and [14a](14a-error-catalog.md) cover the same ground from the current code.

---

## 7. Troubleshooting playbooks

Start here when something fails and you do not know where:

```mermaid
flowchart TD
    S["Something fails"] --> H{"GET /api/health answers 200?"}
    H -- "no answer" --> P1["Server down or unreachable<br/>see 7.1, 7.7"]
    H -- yes --> L{"Did this server process write<br/>'[db] MongoDB connected' and<br/>'[api] ... listening'?"}
    L -- no --> P1b["An old process is answering<br/>see 7.1 (Windows port 5000)"]
    L -- yes --> R{"Failing request has<br/>X-Request-Id header?"}
    R -- no --> NET["Never reached Express:<br/>proxy, CORS, DNS, TLS<br/>see 7.2, 7.3"]
    R -- yes --> ST{"Status?"}
    ST -- "401" --> A401["Session problem: 7.4"]
    ST -- "403" --> A403["Role, policy, CSRF, origin:<br/>section 3.1 tables"]
    ST -- "4xx other" --> A4["Read message; look it up in 14a"]
    ST -- "5xx" --> A5["Server log '[error]' + SOC record<br/>with the same request id"]
```

### 7.1 Server will not start

| Symptom | Cause | Fix |
|---|---|---|
| `Missing required environment variable: ...` | `NODE_ENV=production` and a secret (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CHAT_ENCRYPTION_KEY`) is unset or still `replace_with...`. | Set it. Never commit `.env`. Locally, use `NODE_ENV=development`. |
| `[db] Could not connect to MongoDB (local)` ×5, then exit 1 | Local MongoDB not running, or wrong `MONGO_URI`. | Windows: `net start MongoDB` (admin terminal). Check `server/.env`. |
| `[db] Could not connect to MongoDB (atlas)` ×5 | No internet, or your IP is not in Atlas → Network Access. | Add the IP (or the Render outbound IPs). Check `MONGO_URI_ATLAS`. |
| `DB_TARGET=atlas but MONGO_URI_ATLAS is not set` | Atlas selected without its connection string. | Set it, or `DB_TARGET=local`. |
| `EADDRINUSE :::5000` | Something already listens on port 5000. | See below. |
| Index error at startup looks like a connection failure | `syncIndexes()` runs inside the connect loop ([db.js](../server/src/config/db.js)); a unique index over duplicate data fails. | Read the error text after `attempt i/5`. Fix the duplicates, then restart. |
| Crash with a Node syntax / API error | Wrong Node version. `server/package.json` says `"engines": { "node": "24.x" }`; the README says 18.18+ (CI uses 20). | Use Node 24 to match production. |

**Windows: port 5000 already in use (stale node process).** On Windows, stopping a background `npm run dev` (nodemon) often leaves the child `node src/server.js` running. It keeps port 5000. Your new server then crashes with `EADDRINUSE`, **but `/api/health` still answers 200 from the old process**, which may be connected to a different database. So:

```powershell
# Who is listening on 5000?
Get-NetTCPConnection -LocalPort 5000 -State Listen | Select-Object OwningProcess
# Which node processes are the API?
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'nodemon|src/server.js' } | Select-Object ProcessId, CommandLine
# Stop the stale one
Stop-Process -Id <pid>
```

After starting again, confirm **both** log lines from the new process: `[db] MongoDB connected (...)` and `[api] CampusConnect API listening ...`. A 200 from `/api/health` alone proves nothing.

Alternative: run on another port: `PORT=5050` for the server and `VITE_API_PROXY=http://localhost:5050 npm run dev --prefix client`.

```mermaid
flowchart TD
    A["npm run dev"] --> B{"Log shows<br/>'Missing required environment variable'?"}
    B -- yes --> B1["Set secrets or use NODE_ENV=development"]
    B -- no --> C{"'[db] Could not connect'?"}
    C -- "yes, local" --> C1["Start MongoDB service; check MONGO_URI"]
    C -- "yes, atlas" --> C2["Atlas Network Access; MONGO_URI_ATLAS"]
    C -- no --> D{"EADDRINUSE?"}
    D -- yes --> D1["Kill the stale node.exe on :5000<br/>or use PORT=5050"]
    D -- no --> E{"'[api] ... listening' printed?"}
    E -- yes --> OK["Server is up"]
    E -- no --> F["Read the stack trace; check Node version 24"]
```

### 7.2 CORS errors in the browser

| Symptom | Cause | Fix |
|---|---|---|
| Console: "blocked by CORS policy" | The page's origin is not in `CLIENT_URL` (comma-separated list read in [env.js](../server/src/config/env.js); default `http://localhost:5173`). | Add the exact origin (scheme, host, port; no trailing slash) and restart. |
| 403 `ORIGIN_BLOCKED` | Same list is used by `csrfAndOriginGuard`, plus `APP_URL`. In development any `http://localhost:*` / `127.0.0.1:*` is allowed. | Same as above. |
| Works in dev, fails in prod | In dev the Vite proxy makes everything same-origin ([vite.config.js](../client/vite.config.js)); in prod the API serves the built client from the same origin. A separately hosted front end needs its origin listed. | Serve the client from the API (default) or list its origin. |

Native apps (Android, iOS, Expo, Gate Scanner) are not affected by CORS.

### 7.3 CSRF errors (403 `CSRF_REJECTED`)

The web client fixes a stale token by itself (refresh + replay). If every write fails: the proxy strips cookies or the `X-CSRF-Token` header; or the site is opened under a different host than the cookie's; or an old `cc_csrf` cookie remains after production switched to `__Host-cc_csrf` (sign out and in). Tools like curl/Postman that send cookies must also send the header.

### 7.4 Cookies not set, or signed out after every reload

The web uses cookies: refresh token `__Secure-cc_refresh` (prod) / `cc_refresh` (dev), path `/api/auth`, `HttpOnly`, `SameSite=Strict`; CSRF cookie `__Host-cc_csrf` (prod) / `cc_csrf` (dev). See [utils/tokens.js](../server/src/utils/tokens.js) and [middleware/security.js](../server/src/middleware/security.js).

| Symptom | Cause | Fix |
|---|---|---|
| Production: signed out on every reload, `/auth/refresh` says "No active session" | `__Secure-` / `__Host-` cookies are only stored over **HTTPS** (`secure: true` in production). Running `NODE_ENV=production` on plain `http://` drops them. | Serve over HTTPS. For a plain-HTTP campus test, do not use `NODE_ENV=production`. |
| Cookies missing behind a proxy | Proxy terminates TLS but app thinks it is HTTP. | Set `TRUST_PROXY` (1 on Render; 2 with Cloudflare in front of Render) and forward `X-Forwarded-Proto`. |
| Front end on another domain | `SameSite=Strict` cookies are not sent cross-site. | Serve the client from the API's origin. |
| Signed out after a short idle time | Web idle-session rule ([utils/sessionIdle.js](../server/src/utils/sessionIdle.js)); 401 with `reason: "idle"`. | Expected. Changing it is a policy decision. |

### 7.5 Socket (real-time) not connecting

| Symptom | Cause | Fix |
|---|---|---|
| `connect_error: unauthorized` | Expired/invalid access token or revoked session. Gate Scanner sessions are always refused (by design). | Reload / sign in. |
| `connect_error: maintenance` | Platform not in normal mode. | Return to normal. |
| Handshake fails only in production | `FORCE_HTTPS` on and request arrives as HTTP (proxy headers); or origin not in `CLIENT_URL`. | Fix `TRUST_PROXY`, `X-Forwarded-Proto`, `CLIENT_URL`. |
| Self-hosted VPS: falls back to polling or fails | Nginx does not forward the WebSocket upgrade for `/socket.io`. | Add `Upgrade` / `Connection` headers in the proxy location. |
| Dev: no real-time at all | Vite proxy for `/socket.io` needs the API running (`ws: true` in vite.config.js). | Start the API. |
| Need proof | | `node server/scripts/realtime-smoke.mjs [baseUrl] ...` against a running server (uses demo accounts; creates and deletes one conversation). |

### 7.6 Uploads failing

| Symptom | Cause | Fix |
|---|---|---|
| 413 File too large | Over `MAX_UPLOAD_MB` (default 5). | Smaller file or raise the limit. |
| 415 | Real file type not allowed (images: JPG, PNG, WEBP, GIF; documents also PDF, DOC, DOCX, TXT). | Convert. |
| 429 `UPLOAD_QUOTA` / "Upload limit reached" | Daily quota or 10-minute rate limit. | Wait. |
| 500 "Internal server error" on image upload in production | Cloudinary upload rejected (bad `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET`). The real error is in the log (`[error]`) and SOC. | Fix the Cloudinary env vars. Cloudinary is used only when configured ([utils/storage.js](../server/src/utils/storage.js)). |
| Photos vanish after a redeploy | Development-style disk storage on an ephemeral host. | In production without Cloudinary, files are stored in MongoDB (`StoredFile`); with Cloudinary, on Cloudinary. Check `NODE_ENV=production`. |
| Document link gives 404 | Private documents (gate pass, OD/leave, grievance, study materials) use short-lived signed, viewer-bound links under `/uploads/private/`. Expired links answer 404. | Open the document again from the app to get a fresh link. `PRIVATE_DOCUMENT_URL_SECRET` must stay the same across instances. |

### 7.7 Push notifications not arriving (FCM)

```mermaid
flowchart TD
    A["No push on the phone"] --> B{"Server log at startup?"}
    B -- "'[fcm] push disabled'" --> B1["Set FCM_SERVICE_ACCOUNT_FILE or FCM_SERVICE_ACCOUNT"]
    B -- "'[fcm] ... not a valid service-account JSON'<br/>or 'could not be read'" --> B2["Fix the secret / secret-file path"]
    B -- "'[fcm] push enabled (project X)'" --> C{"Project X matches the app's<br/>google-services.json project?"}
    C -- no --> C1["Use the key from the same Firebase project"]
    C -- yes --> D{"App built with google-services.json?<br/>(BuildConfig.FIREBASE_ENABLED)"}
    D -- no --> D1["Add mobile-kotlin/app/google-services.json and rebuild"]
    D -- yes --> E["Run node server/scripts/check-fcm.mjs [device-token]<br/>check notification permission on the phone<br/>check '[push] failed' lines"]
```

Notes:
- `server/scripts/check-fcm.mjs` with no argument proves the key, the clock and outbound HTTPS to Google (it sends to a fake token and expects "invalid token"). With a device token it sends a real test notification. It prints no secrets.
- Failed pushes are retried every 3 minutes (`push.retry_failed` job in [server.js](../server/src/server.js)).
- The Expo app uses Expo push ([services/pushService.js](../server/src/services/pushService.js), log `[push] Expo push request failed: <status>`).
- iOS push: the iOS app registers with APNs, but the backend has no APNs sending support yet (mobile-ios/README.md, "Backend API dependencies and gaps", item 1).

### 7.8 Render: slow first request, cold starts, keep-alive

| Symptom | Cause | Fix |
|---|---|---|
| First request takes ~30 s | Free Render instance sleeps after 15 minutes without traffic. | Expected on the free plan. Use a paid always-on plan for real use. |
| Server asleep at night | By design: [utils/keepAlive.js](../server/src/utils/keepAlive.js) pings `/api/health` every 14 minutes only between 05:30 and 22:00 IST; `.github/workflows/keep-alive.yml` wakes it at about 05:30 IST. | Set `KEEP_ALIVE=false` to disable; `KEEP_ALIVE_URL` to override the URL. It runs only when `RENDER_EXTERNAL_URL` or `KEEP_ALIVE_URL` is set. |
| Deploy fails health check | Render uses `healthCheckPath: /api/health` ([render.yaml](../render.yaml)); the app must connect to MongoDB first. | Check the deploy log for `[db]` errors. |
| Blank page / API only after deploy | `client/dist` was not built. Build command: `npm ci && cd ../client && npm ci --include=dev && npm run build`. | Fix the build error in the log; keep `--include=dev` (Vite is a dev dependency). |
| Every user hits rate limits together | `TRUST_PROXY` wrong, all users share the proxy IP. | `TRUST_PROXY=1` on Render. |

### 7.9 Vite / web build issues

| Symptom | Cause | Fix |
|---|---|---|
| Every API call fails in dev with a proxy error | The API is not running, or runs on another port. | Start it or set `VITE_API_PROXY`. |
| `vite build` fails with unknown options / rolldown errors | The client uses **Vite 8** (`"vite": "^8.3.8"`) with `rolldownOptions`. Older Node or a mismatched lockfile breaks it. | Use the Node version CI/production uses; `npm ci` in `client/`. |
| Chunk size warning | Limit set to 900 kB in [vite.config.js](../client/vite.config.js). | Warning only. |
| CI "secret found in bundle" | [scripts/verify-bundle.mjs](../scripts/verify-bundle.mjs) found a secret in `client/dist`. | Remove it from client code, rotate the secret. Only `VITE_*` public values belong in the client. |
| Map does not load in production | CSP allows map origins only from `MAP_STYLE_URL` and `MAP_CSP_ORIGINS` ([app.js](../server/src/app.js)). | Add the provider's https origin to `MAP_CSP_ORIGINS`. |

### 7.10 Android (Gradle / Kotlin) build and signing

| Symptom | Cause | Fix |
|---|---|---|
| `Release signing is not configured, so no release build is produced ... Missing: ...` | `checkReleaseSigning` in [app/build.gradle.kts](../mobile-kotlin/app/build.gradle.kts). Release builds never fall back to the debug key. | Provide `vexon.release.storeFile`, `.storePassword`, `.keyAlias`, `.keyPassword` in `~/.gradle/gradle.properties` (or env `VEXON_RELEASE_STORE_FILE`, etc.). Never commit them. Never regenerate the upload keystore (Play Store would reject updates). |
| App says "Cannot reach the JNN server" on emulator | Debug default `API_URL` is `http://10.0.2.2:5000` (the host machine from the emulator). | Start the API; for a real phone pass `-Pvexon.apiUrl=http://<LAN-IP>:5000`. |
| Release app cannot reach an `http://` server | Cleartext allowed only when the API URL is empty or `http://` at build time. | Use an `https://` API URL. |
| No push / no Crashlytics | `app/google-services.json` absent at build time → `FIREBASE_ENABLED=false`. | Add the file (or `GOOGLE_SERVICES_JSON` path) and rebuild. |
| Gradle cannot resolve dependencies | Offline with a cold cache. | Build once online. |
| Firebase / Kotlin version clash after upgrades | [testing/REPORT.md](../testing/REPORT.md): "Firebase BoM must stay on 34.x until Kotlin is 2.3+". | Upgrade one library group at a time. |
| Lint / detekt / ktlint findings | Reports in `mobile-kotlin/app/build/reports/`. detekt and ktlint only report; they never fail the build. | `.\gradlew.bat :app:lintDebug`, `:app:detekt`, `:app:ktlintCheck`. |

### 7.11 iOS (Xcode / XcodeGen)

| Symptom | Cause | Fix |
|---|---|---|
| No `VEXON.xcodeproj` | The project is generated from [project.yml](../mobile-ios/project.yml). | `brew install xcodegen`, then `bash Scripts/generate-project.sh` in `mobile-ios/`. |
| Signing / provisioning error | No team set, or bundle id taken. | `cp Config/Local.xcconfig.example Config/Local.xcconfig`; set `VEXON_DEVELOPMENT_TEAM`; change `VEXON_BUNDLE_ID` if needed. |
| Package resolution fails | MapLibre and Socket.IO Swift packages need internet on first open. | Connect and let Xcode resolve. |
| Build fails on old Xcode | Needs Xcode 16+ (Swift 6), iOS 17 target. | Upgrade. |
| "No VEXON server is configured..." | `VEXON_API_BASE_URL` empty. In xcconfig write `//` as `$(SLASH)$(SLASH)` (xcconfig treats `//` as a comment). | Set it, or enter the server on the sign-in screen. |
| Release refuses `http://` server | `VEXON_ALLOW_INSECURE_HTTP=NO` in Release. | Use HTTPS. |
| Status | The README states that `xcodegen generate`, the Xcode build and a simulator run were **not run** (no Mac). | Expect first-build issues. Core package tests run with `swift test` in `Packages/VEXONKit`. |

### 7.12 Expo / EAS builds

| Symptom | Cause | Fix |
|---|---|---|
| App points to the wrong server | `EXPO_PUBLIC_API_URL` comes from the EAS profile in [mobile/eas.json](../mobile/eas.json). The `preview` and `production` profiles contain a placeholder (`https://vexon.your-college.edu`). | Set the real URL before building. |
| Native module missing in Expo Go | Expo Go includes only bundled native modules. | Use a development build (`npx expo run:android` or `eas build --profile development`). |
| Push not configured | `googleServicesFile` is set only when env `GOOGLE_SERVICES_JSON` is set ([app.config.js](../mobile/app.config.js)). | Provide it for the build. |
| Old API calls break after SDK upgrade | Expo changes APIs every SDK ([mobile/AGENTS.md](../mobile/AGENTS.md)). | Check the Expo docs for the installed SDK. |

### 7.13 Gate Scanner (Electron) packaging and scanner problems

| Symptom | Cause | Fix |
|---|---|---|
| `npm run dev` starts plain Node, no window | `ELECTRON_RUN_AS_NODE` is set (VS Code terminals set it). | `unset ELECTRON_RUN_AS_NODE` (bash) first. |
| Packaged app: "The server URL must use https://" | Packaged builds accept HTTPS only ([electron/config.cjs](../gate-scanner/electron/config.cjs)). `GATE_SCANNER_API_URL` works only unpackaged. | Use `%ProgramData%\JNN Gate Scanner\config.json` with `{ "apiBaseUrl": "https://..." }`. Default is `gateScanner.productionApiUrl` in `gate-scanner/package.json`. |
| Sign-in fails after rolling back the backend | Backend without `/api/gate-scanner` routes / `gate_desktop` client type. | Deploy the backend first. |
| SmartScreen warning on install | Installer is unsigned. | Sign with `CSC_LINK` / `CSC_KEY_PASSWORD` for electron-builder. |
| "Server unreachable" | No network or server down. | Scans are **not** queued; use the manual gate register. |
| "Checking..." after a timeout | The request may have reached the server. | Wait for the result; do not let the student pass yet. |
| "Secure connection failed" (`tls`) | Certificate check failed, often a wrong PC clock. | Fix Windows time. |
| Characters missing / scan arrives as typing | *Max key gap* too low (default 60 ms) or Bluetooth latency. | Raise it in Diagnostics. |
| Upper/lower case swapped | Caps Lock on. | Turn it off. |
| Nothing happens on scan | Scanner screen not open, or focus is in a text field. | Open Scanner; click an empty area. |
| COM scanner not listed | Scanner in keyboard mode, or no driver. | Switch to USB-COM mode, or use keyboard mode. |
| Camera | The Gate Scanner does **not** use a camera: [main.cjs](../gate-scanner/electron/main.cjs) refuses every permission request except `serial`. Camera QR scanning exists in the Android app ([FastGateScan.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/FastGateScan.kt)) and the web (`jsqr`). On Android, grant the camera permission in system settings. | |

Gate PC files: `%APPDATA%\J.N.N Gate Scanner\` (settings, encrypted `credentials.dat`, `logs\gate-scanner.log`). The in-app **Diagnostics** screen checks internet/DNS, server, session, secure storage, scanner and clock difference.

### 7.14 Android Fast Gate Scan "Checking with the server..."

From [testing/REPORT.md](../testing/REPORT.md): when the result is unclear (no connection, timeout, server error, 429), the row shows "Checking with the server..." and asks again with the same `scanId` after 0, 1, 2, 4, 8, 15 and 30 s. If still unclear, it turns amber: "Could not confirm — check this student's gate pass before letting them pass." The server treats a repeat of the same student/gate/direction within 60 s as `ALREADY_RECORDED`.

### 7.15 AI assistant offline or switched off

There are two separate AI features:

| Feature | Provider | Error | Fix |
|---|---|---|---|
| Study Assistant | Groq ([services/ai/groqService.js](../server/src/services/ai/groqService.js)) | "The AI service is temporarily unavailable..." and log `[ai] GROQ_API_KEY is not set` | Set `GROQ_API_KEY`. Limits: `AI_RATE_LIMIT_PER_MINUTE` (10), `AI_RATE_LIMIT_PER_HOUR` (60), and other `AI_*` values in [env.js](../server/src/config/env.js). The SOC `config.ai_provider` diagnostic checks it. |
| AI Doubts (self-hosted) | Ollama on `127.0.0.1` ([server/ai/](../server/ai/)) | 503 `AI_DISABLED` | Set `LOCAL_AI_ENABLED=true` and run Ollama (`LOCAL_AI_URLS`). |
| AI Doubts kill switch | Lock file `server/ai/.emergency-stop.json` (or `LOCAL_AI_STOP_FILE`) ([killSwitch.js](../server/ai/killSwitch.js)) | 503 `AI_STOPPED` | The web console can only **stop** AI. To resume, someone with terminal access on the server runs `npm run ai:resume` in `server/`. `npm run ai:status` shows the state; `npm run ai:stop` stops from the terminal. The stop survives restarts and deploys. |

### 7.16 Seed wiped or refused to run

- `npm run seed` **deletes the data** in the configured database and loads demo data ([server/src/seed/seed.js](../server/src/seed/seed.js)).
- It is guarded by [utils/seedGuard.js](../server/src/utils/seedGuard.js): it refuses when `NODE_ENV=production`, when `DB_TARGET=atlas`, or when the URI is Atlas (`mongodb+srv://` or `*.mongodb.net`). The override is `ALLOW_SEED_IN_PROD=yes-i-am-sure`. Never set it unless you truly mean to wipe that database.
- **Always check `DB_TARGET` in `server/.env` before running any script.** All scripts (`migrate:*`, `create-console-account.mjs`, `platform-mode.mjs`...) use the database it selects. Override for one command: `DB_TARGET=local npm run dev`.
- If data was wiped: restore from your backup (`mongorestore` / Atlas backup). The app does not make backups itself.

### 7.17 Time zone and academic year issues

| Symptom | Cause | Fix |
|---|---|---|
| Attendance windows, "today", reminders off by hours | Campus time comes from `APP_TIMEZONE` (default `Asia/Kolkata`) via `campusParts()` in [utils/dates.js](../server/src/utils/dates.js); "now" comes from the server clock ([utils/clock.js](../server/src/utils/clock.js)), never from the client. | Keep `APP_TIMEZONE=Asia/Kolkata` (set in render.yaml). Check the server clock. |
| Class dates shown one day off in the web | Class days are stored as UTC midnight; the web must use `fmtClassDay` ([utils/format.js](../client/src/utils/format.js)), not a local-time format. | Use `fmtClassDay` for class days and `fmtStamp` for real moments. |
| 17 server tests fail on Sundays | Tests create a timetable slot for "today", and `sunday` is not an allowed day ([testing/REPORT.md](../testing/REPORT.md)). | Run on a weekday, or fix the tests to use a fixed weekday date. |
| Students missing year / wrong class after a new academic year | Legacy records without `year`. | `npm run migrate:academic --prefix server` (dry run), then with `--apply` after a backup ([scripts/migrate-academic-year.mjs](../server/scripts/migrate-academic-year.mjs)). It never guesses students; it lists them for an admin. |
| Period numbers include breaks | Legacy data. | Fixed automatically at startup (`normaliseBreakPeriods`); manual: `npm run migrate:break-periods --prefix server [-- --apply]`. |
| Keep-alive / night sleep times | Use IST regardless of server time zone ([keepAlive.js](../server/src/utils/keepAlive.js)). | n/a |

### 7.18 Server tests fail locally

From [testing/REPORT.md](../testing/REPORT.md) (29 Nov 2026: 1,221 of 1,247 pass):
- **Sunday failures (17)**: see 7.17.
- **Sign-in failures (9)**: the local `server/.env` has Turnstile keys, which puts web sign-in into CAPTCHA mode (428). Run with `TURNSTILE_SITE_KEY=` and `TURNSTILE_SECRET=` cleared.
- Tests need a local MongoDB; they use database `cmp_test`, which the harness drops and recreates.

---

## 8. How to debug

### 8.1 Logs

| Where | How |
|---|---|
| Local API | The terminal running `npm run dev` (prefixed `API`). `morgan` prints each request in dev. |
| Render | Dashboard → service → Logs. |
| VPS | `journalctl` / your process manager (see deployment chapter). |
| Browser | DevTools → Network: the failing request's status, response body and `x-request-id` header. |
| Android | `adb logcat`; Crashlytics console for release crashes. |
| Gate Scanner | Diagnostics screen; `%APPDATA%\J.N.N Gate Scanner\logs\gate-scanner.log`. |

### 8.2 Health endpoints

| Endpoint | Auth | Returns |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok", "time": "..." }`. Proves only that **a** process answers; it does not check the database. |
| `GET /api/console/soc/health`, `POST /api/console/soc/health/run` | IT support (console) | Platform health from the SOC ([services/soc/health.js](../server/src/services/soc/health.js)). |
| `POST /api/console/emergency/health-check` | IT support, sensitive | Health check needed before leaving recovery mode. |

### 8.3 SOC console and diagnostics

The IT support console (routes in [superAdminRoutes.js](../server/src/routes/superAdminRoutes.js), mounted at `/api/console`) shows captured errors and runs read-only diagnostics.

| Endpoint | Purpose |
|---|---|
| `GET /soc/overview`, `/soc/alerts` | Summary and alerts |
| `GET /soc/errors`, `/soc/errors/:id` | Captured errors (fingerprinted, with count, route, request ids) |
| `POST /soc/errors/:id/status`, `/notes`, `/verify`, `/ai-explain` | Triage; `verify` re-runs the related diagnostic; `ai-explain` asks the AI for an explanation (needs `GROQ_API_KEY`) |
| `GET /soc/diagnostics`, `POST /soc/diagnostics/run`, `GET /soc/diagnostics/runs[/:id]`, `POST /soc/diagnostics/runs/:id/cancel` | Run and follow diagnostics |
| `POST /soc/diagnostics/sms-test` | Send a test SMS (rate-limited, 5 per 15 min by default) |
| `GET /soc/incidents...` | Incident tracking |
| `GET /soc/catalog`, `/soc/catalog/:code`, `/soc/coverage` | The SOC classification catalogue |

Diagnostics available ([services/soc/diagnostics/library.js](../server/src/services/soc/diagnostics/library.js)): `db.connectivity`, `db.connection_history`, `db.indexes`, `config.secrets`, `config.cors`, `config.proxy`, `config.ai_provider`, `config.sms_provider`, `config.storage`, `jobs.heartbeats`, `socket.server`, `process.resources`, `soc.pipeline`, `platform.mode`, `auth.sessions`, `security.failed_logins`, `security.authz_denials`, `transport.tracking_freshness`, `errors.recurrence`.

Runner limits ([runner.js](../server/src/services/soc/diagnostics/runner.js)): read-only registered tests only, hard timeout (max 30 s), at most `SOC_DIAG_MAX_CONCURRENT` (default 3) runs at once and 2 per user; any exception becomes `INCONCLUSIVE`, never `PASS`.

**Tracing one failure end to end:** copy the `x-request-id` from the browser's Network tab → search it in the server log (`[error]` line) → find the SOC error record with the same correlation id.

### 8.4 Useful scripts

| Command | What it does |
|---|---|
| `node server/scripts/check-fcm.mjs [token]` | Verify Firebase push setup |
| `node server/scripts/platform-mode.mjs [normal]` | Show / force the platform mode (break-glass; audit-logged) |
| `node server/scripts/realtime-smoke.mjs [baseUrl]` | Live REST + Socket.IO chat test against a running server |
| `node server/scripts/create-console-account.mjs` | Create/reset the IT support console account (the README calls it `create-IT support.mjs`; the real file name is `create-console-account.mjs`) |
| `node server/scripts/simulate-bus.mjs` | Simulate a bus for transport testing (Not confirmed from code beyond the name) |
| `npm run ai:status \| ai:stop \| ai:resume` (in `server/`) | AI Doubts kill switch |
| `npm test` (root) | Server tests (needs local MongoDB) |
| `npm test --prefix client`, `npm test` in `gate-scanner/` | Client / gate scanner unit tests |
| `.\gradlew.bat :app:testDebugUnitTest` (in `mobile-kotlin/`) | Android unit tests, including `ErrorHandlingTest.kt` |
| `npm run verify:bundle` | Scan `client/dist` for leaked secrets |
| `python error_handling/diagnostics/run_diagnostics.py --list` | The local diagnostics toolkit (if you have the folder) |

---

## 9. Known issues and documentation mismatches

| Item | Detail |
|---|---|
| CI depends on git-ignored files | `ci.yml` runs scripts in `error_handling/`, which is git-ignored (see [section 5](#5-the-error_handling-toolkit)). |
| `docs/` is git-ignored | README links to `docs/05-technical-reference/*.md` and `docs/04-developer-handbook/` do not work in a clone. |
| README says the seed "has no production guard" | The code has `seedGuard.js` (see 7.16). The guard exists; the README is out of date. |
| README script name | `create-IT support.mjs` in the README; the real file is `server/scripts/create-console-account.mjs`. |
| Node version | README: 18.18+ (CI 20). `server/package.json` engines: `24.x`. |
| Startup has no catch | `start()` in server.js (catalogue entry API-012). |
| Server tests | 17 fail on Sundays; 9 fail when Turnstile keys are in the local `.env` ([testing/REPORT.md](../testing/REPORT.md)). |
| Android "to do" | Outdated libraries, complex functions, dead code (`core/Http.kt:102` unused `r`), ktlint formatting; see [testing/REPORT.md](../testing/REPORT.md). |
