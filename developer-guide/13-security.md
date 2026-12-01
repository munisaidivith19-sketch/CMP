# 13 · Security

This chapter explains how the whole system protects accounts and data: the API server, the website, the Android (Kotlin) app, the iPhone app, the older Expo app, the Windows Gate Scanner and the CI pipelines. Everything below was checked against the code as it is on disk. Where something could not be checked, the text says **"Not confirmed from code"**.

Read this chapter before you change anything in sign-in, sessions, roles, uploads, chat, or the deployment settings. Most security rules live in the **server**. The apps only add a second layer for a better user experience.

## Contents

1. [Security architecture overview](#1-security-architecture-overview)
2. [Authentication (who you are)](#2-authentication-who-you-are)
3. [Authorization (what you may do)](#3-authorization-what-you-may-do)
4. [Input handling and web protections](#4-input-handling-and-web-protections)
5. [Data protection](#5-data-protection)
6. [AI safety guards](#6-ai-safety-guards)
7. [Mobile and desktop clients](#7-mobile-and-desktop-clients)
8. [Secrets management](#8-secrets-management)
9. [CI security](#9-ci-security)
10. [Previous audits](#10-previous-audits)
11. [Security checklist for every change](#11-security-checklist-for-every-change)
12. [Known gaps and recommendations](#12-known-gaps-and-recommendations)

Some terms used here:

| Term | Meaning |
|---|---|
| JWT | JSON Web Token. A signed string that says "this is user X". The server checks the signature. |
| Access token | A short-lived JWT (default 15 minutes) sent as `Authorization: Bearer …` on every API call. |
| Refresh token | A longer-lived JWT (default 7 days) used only to get a new access token. |
| Session row | A document in the `Session` collection. Every token points to one. Revoking the row ends the tokens. |
| CSRF | Cross-Site Request Forgery: another website making your browser send a request to our API. |
| CSP | Content Security Policy: a header that tells the browser which scripts, images and frames it may load. |
| HSTS | HTTP Strict Transport Security: a header that makes the browser always use HTTPS for the site. |
| PII | Personally Identifiable Information: names, emails, phone numbers, roll numbers, etc. |

---

## 1. Security architecture overview

### Trust boundaries

```mermaid
flowchart LR
  subgraph Untrusted["Untrusted: user devices"]
    Web["Browser<br/>React website"]
    And["Android app<br/>mobile-kotlin"]
    IOS["iPhone app<br/>mobile-ios"]
    Expo["Expo app<br/>mobile"]
    Gate["Gate Scanner<br/>Electron, Windows"]
  end

  subgraph Server["Trusted: API server (Render or campus VPS)"]
    Edge["HTTPS, helmet, CORS,<br/>rate limits, CSRF guard"]
    Auth["protect<br/>JWT + Session row"]
    Gates["platform, terms, password,<br/>role and policy guards"]
    Ctl["Controllers<br/>ownership and scope checks"]
    AI["server/ai<br/>scope and output guards"]
  end

  subgraph External["External services"]
    Mongo[("MongoDB Atlas")]
    Cloud["Cloudinary<br/>public images"]
    FCM["Firebase FCM<br/>push"]
    Mail["SMTP and Resend<br/>email alerts"]
    Groq["Groq API"]
    Local["Local model<br/>Ollama"]
    Turn["Cloudflare Turnstile"]
    SMS["SMS vendor<br/>parent OTP"]
  end

  Web -->|"HTTPS, cookie + Bearer"| Edge
  And -->|"HTTPS, Bearer, x-client-platform: mobile"| Edge
  IOS -->|"HTTPS, Bearer"| Edge
  Expo -->|"HTTPS, Bearer"| Edge
  Gate -->|"HTTPS, Bearer, x-client-platform: gate-desktop"| Edge
  Edge --> Auth --> Gates --> Ctl
  Ctl --> AI
  Ctl --> Mongo
  Ctl --> Cloud
  Ctl --> FCM
  Ctl --> Mail
  Ctl --> SMS
  AI --> Groq
  AI --> Local
  Web -.->|"CAPTCHA widget"| Turn
  Ctl -->|"siteverify"| Turn
```

Rules that follow from this picture:

- **Nothing from a client is trusted.** Role, department, client type and idle limits are read from the database or from the server-side `Session` row, never from the request body or a token claim. See [auth.js](../server/src/middleware/auth.js) and [sessionIdle.js](../server/src/utils/sessionIdle.js).
- **Secrets stay on the server.** The apps hold only their own session tokens and, for chat, their own device key.
- The web bundle is scanned in CI for anything that looks like a server secret ([verify-bundle.mjs](../scripts/verify-bundle.mjs)).

### The request pipeline

Every API request passes through these layers in this order. The order matters: do not move a guard above `protect` unless it is meant for anonymous users.

```mermaid
flowchart TD
  A["httpsOnly<br/>middleware/https.js"] --> B["helmet headers + Permissions-Policy"]
  B --> C["cors (CLIENT_URL list)"]
  C --> D["express.json 200kb, urlencoded 50kb"]
  D --> E["mongoSanitize + inputHygieneGuard"]
  E --> F["/api: no-store, correlationId, metrics"]
  F --> G["apiLimiter 1000 per 15 min"]
  G --> H["csrfAndOriginGuard"]
  H --> I["public routes: login, refresh, legal pages"]
  I --> J["publicPlatformGate"]
  J --> K["protect: JWT + Session row"]
  K --> L["signPrivateDocumentLinks, checkPrivateDocumentRefs"]
  L --> M["gateDesktopScope"]
  M --> N["platformGate"]
  N --> O["firstSignInTermsGate"]
  O --> P["passwordChangeGate"]
  P --> Q["termsGate (Gate Scanner only)"]
  Q --> R["staffGrantGuard"]
  R --> S["confinedRoleGuard"]
  S --> T["adminPolicyGuard"]
  T --> U["route: authorize(roles), validators, controller"]
```

Where each layer lives:

| Layer | File |
|---|---|
| App-level middleware (helmet, CORS, parsers, static files) | [app.js](../server/src/app.js) |
| HTTPS enforcement and trusted proxies | [middleware/https.js](../server/src/middleware/https.js) |
| CSRF/origin guard, input hygiene, log redaction | [middleware/security.js](../server/src/middleware/security.js) |
| Rate limiters | [middleware/rateLimit.js](../server/src/middleware/rateLimit.js) |
| Route chain (order of guards) | [routes/index.js](../server/src/routes/index.js) |
| `protect`, `authorize` | [middleware/auth.js](../server/src/middleware/auth.js) |
| Platform, terms, password gates, IT re-auth | [middleware/platform.js](../server/src/middleware/platform.js) |
| Confined roles (COE, Office, IT support) | [middleware/coeGuard.js](../server/src/middleware/coeGuard.js) |
| Admin policies and staff grants | [middleware/adminPolicy.js](../server/src/middleware/adminPolicy.js), [policies.js](../server/src/policies.js) |
| Gate Scanner scope | [middleware/gateScanner.js](../server/src/middleware/gateScanner.js) |
| Socket.IO handshake auth | [config/socket.js](../server/src/config/socket.js) |

---

## 2. Authentication (who you are)

### 2.1 Passwords

| Item | Value | Where |
|---|---|---|
| Hashing | bcrypt (`bcryptjs`), cost **12** | [models/User.js](../server/src/models/User.js) (pre-save hook) |
| Password rule | 8–72 characters, with a capital, a small letter, a number and a symbol. Checked when a password is set, not at sign-in. | [utils/passwordPolicy.js](../server/src/utils/passwordPolicy.js) |
| Hash never returned | `password` has `select: false`; so do `tokenVersion`, lockout counters and reset fields | [models/User.js](../server/src/models/User.js) |
| Timing equalisation | For an unknown email the server still runs one bcrypt compare against a dummy hash | [authController.js](../server/src/controllers/authController.js) |
| Password in transit (web) | The website encrypts the password with the server's RSA public key (RSA-OAEP / SHA-256) before sending. Each envelope has a timestamp and one-time nonce (2-minute window). Mobile apps and the Gate Scanner send the plain password over HTTPS. | [services/loginCrypto.js](../server/src/services/loginCrypto.js), [client/src/services/loginCrypto.js](../client/src/services/loginCrypto.js) |

`LOGIN_RSA_PRIVATE_KEY` keeps the RSA key the same across restarts and instances. Without it, each server process makes a new key; a browser holding an old key is told to fetch the new one and retry. This variable is **not** listed in `server/.env.example` or `render.yaml`.

### 2.2 Tokens and sessions

| Item | Value | Where |
|---|---|---|
| Algorithm | HS256, pinned on verify (`algorithms: ['HS256']`) | [auth.js](../server/src/middleware/auth.js), [utils/tokens.js](../server/src/utils/tokens.js) |
| Access token lifetime | `JWT_ACCESS_EXPIRES`, default `15m` | [config/env.js](../server/src/config/env.js) |
| Refresh token lifetime | `JWT_REFRESH_EXPIRES`, default `7d`; session row and cookie use 7 days | same |
| Access token claims | `sub` (user id), `role`, `sid` (session id) | [utils/tokens.js](../server/src/utils/tokens.js) |
| Refresh token claims | `sub`, `v` (user's `tokenVersion`), `sid`, `jti` (one-time id) | same |
| Max sessions per user | 5; the oldest is revoked when a sixth is created | [authController.js](../server/src/controllers/authController.js) `issueSession` |
| Secrets required in production | `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CHAT_ENCRYPTION_KEY` — the server refuses to start without them | [config/env.js](../server/src/config/env.js) `secret()` |

On every request `authenticateAccessToken` checks: signature → `sid` exists → the `Session` row is not revoked, not expired and belongs to this user → idle limits → user is active → IT support is on an allowed network → a Gate Scanner session still belongs to a Security account. The same function is used by the Socket.IO handshake, so REST and real-time use the same rules.

**How a session ends early**

| Trigger | What happens |
|---|---|
| Logout | Session row revoked (`logout`) |
| Password change | `tokenVersion` +1 (all refresh tokens die) and every other session revoked |
| Admin role/status change | `tokenVersion` changes → next refresh fails |
| Refresh token reuse | The whole session is revoked (`refresh_token_reuse`) and logged |
| "Sign out other devices" | `POST /api/auth/sessions/revoke-others` |
| Idle (web, student / club admin / IT support) | `WEB_IDLE_TIMEOUT_MINUTES` (default 2) without **reported user activity**. The browser sends `POST /api/auth/activity` at most every ~30 s after real interaction; polling never keeps a session alive. A sweep every 30 s revokes stale sessions and drops their sockets. |
| Idle (everyone else, and all mobile sessions) | 7 days without use |
| IT support outside `CONSOLE_ALLOWED_NETWORKS` | Session revoked on the next request |

When a session is revoked, `revokeSessions` also disconnects its sockets and deletes push tokens bound to it.

### 2.3 Where each client keeps its tokens

| Client | Access token | Refresh token | Verified in |
|---|---|---|---|
| Website | Redux memory only (lost on reload, then refreshed) | `httpOnly` cookie `__Secure-cc_refresh` (prod), `Secure`, `SameSite=Strict`, `Path=/api/auth`, 7 days | [authSlice.js](../client/src/features/authSlice.js), [tokens.js](../server/src/utils/tokens.js) |
| Android (Kotlin) | Memory | `SecureStore`: AES-256-GCM with a key in the **Android Keystore**, ciphertext in private SharedPreferences. Backups and device transfer of shared prefs are excluded. Not `EncryptedSharedPreferences` or DataStore. | [SecureStore.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/SecureStore.kt), [Http.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Http.kt), [data_extraction_rules.xml](../mobile-kotlin/app/src/main/res/xml/data_extraction_rules.xml) |
| iPhone | Memory | **Keychain**, `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` | [KeychainStore.swift](../mobile-ios/VEXON/Core/Authentication/KeychainStore.swift), [SecureStore.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Authentication/SecureStore.swift) |
| Expo app | Memory | `expo-secure-store` | [session.js](../mobile/src/services/session.js) |
| Gate Scanner | Memory (main process) | `credentials.dat` encrypted with Electron `safeStorage` (Windows DPAPI). Nothing is saved if encryption is unavailable. | [credentialStore.cjs](../gate-scanner/electron/credentialStore.cjs) |

**How the server tells clients apart.** A request is "mobile" only when it sends `x-client-platform: mobile` **and has no** `Sec-Fetch-Site` header. Browsers always send `Sec-Fetch-Site` and page script cannot remove it, so a browser cannot pretend to be the app to escape the web idle rule or the CSRF check. The Gate Scanner uses `x-client-platform: gate-desktop` with the same rule. The client type is stored on the `Session` row at sign-in and never re-read from later requests ([tokens.js](../server/src/utils/tokens.js)).

### 2.4 Login and refresh sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as API server
  participant DB as MongoDB
  participant T as Turnstile

  B->>S: GET /api/auth/login-key
  S-->>B: RSA public key + key id
  B->>S: POST /api/auth/login (email, encrypted password, captchaToken?)
  S->>S: loginLimiter, decryptLoginPassword, validators
  S->>DB: IP throttle check (LoginThrottle)
  S->>DB: find user, take sign-in lease
  opt network failed recently and Turnstile is on
    S->>T: siteverify(captchaToken)
    T-->>S: ok / fail
  end
  S->>DB: lockout checks, bcrypt compare
  alt wrong password
    S->>DB: record strike, SecurityLog LOGIN_FAILED
    S-->>B: 401 (or 423 locked, or 428 CAPTCHA_REQUIRED)
  else correct
    S->>DB: create Session row (jti, client, expiresAt)
    S-->>B: accessToken + user, Set-Cookie refresh (httpOnly) + CSRF cookie
  end

  Note over B,S: 15 minutes later the access token expires
  B->>S: POST /api/auth/refresh (refresh cookie)
  S->>S: verify HS256 refresh JWT
  S->>DB: load Session (+jti)
  alt jti does not match (token reused)
    S->>DB: revoke session, log SESSION_REVOKED
    S-->>B: 401
  else tokenVersion changed or user inactive or idle
    S->>DB: revoke session
    S-->>B: 401
  else valid
    S->>DB: new jti on the same Session row
    S-->>B: new accessToken, new refresh cookie
  end
```

Native apps follow the same flow, but the refresh token travels in the JSON body (`refreshToken`) instead of a cookie, and they do not use the RSA envelope or Turnstile.

### 2.5 Lockout, throttling and CAPTCHA

All counters are stored in MongoDB (`LoginThrottle`), keyed by **SHA-256 hashes** of the IP, email or user id. They survive restarts and are shared across server instances ([loginSecurity.js](../server/src/utils/loginSecurity.js)).

| Rule | Limit |
|---|---|
| Per (account, network) | 3 fails → 5 min, 6 → 10 min, 9 → 30 min, 12+ → 60 min. Only that network is locked, so a stranger cannot lock the owner out. |
| Per IP, any account | 10 → 5 min, 20 → 15 min, 30 → 60 min. A successful sign-in does **not** reset it. |
| Account-wide backstop | 30 failures across networks → account locked 15 min, except for networks the owner used in the last 30 days |
| Unknown emails | Same counters and same wording as real accounts (no user enumeration) |
| Failure counter reset | 24 hours after the last failure |
| Parallel attempts | A 5-second per-account "lease" serialises sign-ins |
| Express limiter on `/auth/login` | 20 failed requests / 15 min per IP; 300 when Turnstile is on for browsers (`LOGIN_CAPTCHA_RATE_LIMIT`) |

**Turnstile (Cloudflare CAPTCHA)** is on only when both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` are set ([services/turnstile.js](../server/src/services/turnstile.js)). In this mode a **browser** from a network that recently failed (2 failures on that email, or 5 from that IP) must pass a CAPTCHA, and the network locks are replaced by the CAPTCHA. This protects people who share the college Wi-Fi. Native apps cannot show the widget and keep the normal locks. Token hostnames are checked against `TURNSTILE_HOSTNAMES` (or the hostnames of `CLIENT_URL` / `APP_URL`).

On a lockout the user gets an in-app notification and an email. A first sign-in from a new device label also creates a notification.

### 2.6 Password reset

Email self-service reset is **retired**. `POST /api/auth/forgot-password` and `/api/auth/reset-password` always answer `410` with "contact your Class In-Charge or Admin" and never touch an account ([authController.js](../server/src/controllers/authController.js)).

A reset is done by an authorised person through `POST /api/users/:id/reset-password` ([routes/index.js](../server/src/routes/index.js), `accountController.resetUserPassword`): an Admin for non-admin accounts, a faculty member for students of their own Class In-Charge class. IT support resets Admin accounts from the console. A reset of a non-admin account sets `mustChangePassword` (`accountController.js`), and then `passwordChangeGate` blocks everything except reading the profile, changing the password, sessions and notifications until the user picks a new password.

### 2.7 First-sign-in Terms acceptance

```mermaid
stateDiagram-v2
  [*] --> SignedIn
  SignedIn --> TermsPending : termsAcceptancePending (new chairman, AO, faculty, principal, dean, HOD)
  SignedIn --> PasswordPending : mustChangePassword only
  SignedIn --> Ready : nothing pending
  TermsPending --> PasswordPending : POST /api/legal/accept and mustChangePassword
  TermsPending --> Ready : POST /api/legal/accept
  PasswordPending --> Ready : POST /api/auth/change-password
  Ready --> [*]
```

- `firstSignInTermsGate` runs **before** `passwordChangeGate`. While Terms are pending only `/auth/me`, `/auth/activity`, `/auth/sessions`, `/auth/push-token`, `/legal/*` and `/client-errors` work; everything else gets `403 TERMS_ACCEPTANCE_REQUIRED` ([platform.js](../server/src/middleware/platform.js)).
- `termsGate` applies only to Gate Scanner sessions (`client === 'gate_desktop'`): they must accept the **current** Terms version before any other call.
- Acceptance is `POST /api/legal/accept` with `policyId: 'terms'`, `version`, and `agreed: true`. The account is always `req.user`.

### 2.8 IT support (super admin) extra rules

- Can sign in only from addresses in `CONSOLE_ALLOWED_NETWORKS` (default: the server itself). Elsewhere a correct password is answered exactly like a wrong one ([utils/consoleNetwork.js](../server/src/utils/consoleNetwork.js)). Forwarding headers on a loopback connection without a trusted proxy are refused.
- Cannot sign in from the mobile app (`403 Sign in from the web dashboard`).
- Sensitive console actions need the password re-entered in the last 5 minutes (`requireRecentReauth`, `POST /api/console/reauth`, `reauthLimiter`). The proof is stored on the session row.
- Has the 2-minute web idle rule.

### 2.9 Platform modes

`publicPlatformGate` and `platformGate` close the API in maintenance / lockdown / recovery modes; only IT support gets through. A Bearer header alone does not open the public gate: the token is fully verified first ([platform.js](../server/src/middleware/platform.js)).

---

## 3. Authorization (what you may do)

Authorization is checked in four layers. A request must pass **all** that apply.

```mermaid
flowchart TD
  R["Request after protect"] --> C1{"Confined role?<br/>COE, Office, IT support"}
  C1 -->|"route not on its list"| D1["403"]
  C1 -->|"ok or not confined"| C2{"Policy-managed Admin?"}
  C2 -->|"module/action not granted"| D2["403 POLICY_DENIED + SecurityLog"]
  C2 -->|"ok or not policy-managed"| C3{"authorize(roles) on route<br/>or req.policyGrant"}
  C3 -->|"no"| D3["403"]
  C3 -->|"yes"| C4{"Controller checks:<br/>ownership, academic scope,<br/>record state"}
  C4 -->|"no"| D4["403 or 404"]
  C4 -->|"yes"| OK["Handler runs"]
```

### 3.1 Roles

The full list is in [constants.js](../server/src/constants.js): `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `alumni`, `coe`, `office`, `transport`, `super_admin` (shown as "IT support"). The same file defines role groups such as `COLLEGE_WIDE_ROLES`, `ATTENDANCE_VIEW_ROLES`, `TIMETABLE_WRITE_ROLES`, `TRANSPORT_MANAGE_ROLES`. Always reuse a group constant instead of writing a new role list in a route.

`authorize(...roles)` in [auth.js](../server/src/middleware/auth.js) is the per-route role check. The role is read from the user's database record loaded by `protect`, not from the JWT.

### 3.2 Admin policies and delegation ([policies.js](../server/src/policies.js))

- `POLICY_CATALOGUE` lists modules (attendance, timetable, staff_management, events, clubs, …) and their actions (`view`, `create`, `edit`, `export`, …). No action implies another.
- A **policy-managed Admin** (`role === 'admin' && policyManaged === true`) may only use routes whose `(module, action)` it holds. `adminPolicyGuard` maps every admin-reachable route to a requirement and **denies by default**; unknown routes are refused and logged as `route_not_in_policy_catalogue` ([adminPolicy.js](../server/src/middleware/adminPolicy.js)). Legacy Admins (not policy-managed) have full access.
- Admins created by IT support are policy-managed.
- **Staff grants**: staff roles in `STAFF_GRANT_ROLES` can hold extra policies (`STAFF_GRANTABLE`). `staffGrantGuard` sets `req.policyGrant = true` for matching admin routes, and `authorize` then accepts it in place of the `admin` role. Baseline routes are never elevated.
- **Delegation** (`normalizeDelegation`, `effectiveDelegation`, `withinRoleLimit`, `exceedsAuthority`): which roles an account may create or change. `exceedsAuthority` stops someone granting more than they have.
- Policies are read from the database on every request, so a revoked policy stops working immediately.
- The dashboard module list shared with the client is in `server/src/constants/adminModules.js`.

### 3.3 Confined roles ([coeGuard.js](../server/src/middleware/coeGuard.js))

COE, Office and IT support accounts are confined to their own dashboards. `confinedRoleGuard` allows only their listed routes (deny by default).

### 3.4 Academic scope

Faculty and HOD access is limited to the classes they actually teach or lead. The timetable is the source of truth.

| Helper | Purpose |
|---|---|
| [academicScope.js](../server/src/utils/academicScope.js) | `facultyClasses`, `facultyAssignments`, `assertAssigned`, Class In-Charge scope, first-year HOD rules |
| [peopleScope.js](../server/src/utils/peopleScope.js) | Who can see whom in People / profiles (`peopleScopeFilter`, `canViewProfile`) |
| [chatScope.js](../server/src/utils/chatScope.js) | Who may start a chat with whom |
| [visibility.js](../server/src/utils/visibility.js) | Announcement audiences |
| [studyMaterialScope.js](../server/src/utils/studyMaterialScope.js) | Who can read which study material |
| [alumniPrivacy.js](../server/src/utils/alumniPrivacy.js) | Alumni profile privacy |
| `server/src/services/skillWallet/access.js` | Skill Wallet ownership, team membership, designations |

### 3.5 Ownership checks

Ownership is checked inside controllers, usually with `sameId` from [permissions.js](../server/src/utils/permissions.js), plus `canManageClub` and `canManageEvent`. Examples: a user can revoke only their own sessions (`revokeSessions({ _id, user: req.user._id })`); private document references in a request body must belong to the caller (section 5.3).

**Rule for new code:** a "get by id" or "update by id" handler must use the **same scope filter** as the matching list handler. Several past audit findings were exactly this mistake (section 10).

---

## 4. Input handling and web protections

### 4.1 Validation and sanitising

| Control | What it does | Where |
|---|---|---|
| `express-validator` | Per-route rules (`body()`, `query()`, `param()`), then `validate` returns `422` with messages | [middleware/validate.js](../server/src/middleware/validate.js), [routes/index.js](../server/src/routes/index.js) |
| `idParam` | Ensures `:id` is a Mongo ObjectId | routes |
| `express-mongo-sanitize` | Removes keys starting with `$` or containing `.` (NoSQL operator injection) | [app.js](../server/src/app.js) |
| Extended query parser | Keeps `?q[$ne]=x` as an object so validators reject it | [app.js](../server/src/app.js) |
| `inputHygieneGuard` | HTTP parameter pollution (duplicate query keys → last value, except an allowlist), strips null bytes/control characters, drops `__proto__` / `constructor` / `prototype` keys, caps `limit` at 50 | [security.js](../server/src/middleware/security.js) |
| Body size | JSON 200 kB, urlencoded 50 kB | [app.js](../server/src/app.js) |
| `safeUrl` validators | Links shown to users must be `https` web addresses | routes |

### 4.2 File uploads

| Check | Value | Where |
|---|---|---|
| Storage during upload | `multer.memoryStorage()`, 1 file, 5 fields, `MAX_UPLOAD_MB` (default 5 MB) | [utils/storage.js](../server/src/utils/storage.js) |
| Real type check | `file-type` reads magic bytes; the client MIME type and extension are ignored | same |
| Images allowed | JPEG, PNG, WebP, GIF | same |
| Documents allowed | Images + PDF, DOC, DOCX, TXT (text must be valid UTF-8 with no NUL bytes) | same |
| File name | Server-generated UUID; the original name is cleaned and kept only as metadata | same |
| Daily quota | `UPLOAD_DAILY_MAX_FILES` (60), `UPLOAD_DAILY_MAX_MB` (150) per user, reserved atomically | [uploadQuota.js](../server/src/utils/uploadQuota.js) |
| Orphan clean-up | Hourly job removes unattached uploads older than 24 h | `server/src/services/orphanUploads.js` |
| Skill Wallet images | `sharp` decodes and re-encodes (pixel limit, dimension limits, always WebP for certificates) | `server/src/services/skillWallet/imagePipeline.js` |
| Served files | `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'` on `/uploads` | [app.js](../server/src/app.js) |

Images go to Cloudinary when configured (public URLs), or to the database (`StoredFile`) in production without Cloudinary, or to disk in development. **Documents never go to Cloudinary or the public folder** — see private documents below.

### 4.3 Browser protections

| Control | Setting | Where |
|---|---|---|
| CSP (helmet) | defaults + `script-src 'self'` (+ Turnstile when on), `img-src` self/data/blob/Cloudinary/map origins, `connect-src` self + ws/wss + map origins, `frame-src` self (+ Turnstile), `worker-src` self/blob, `upgrade-insecure-requests` when HTTPS is forced | [app.js](../server/src/app.js) |
| HSTS | 2 years with subdomains when `FORCE_HTTPS` is on; 1 year in production otherwise; off in development | [app.js](../server/src/app.js) |
| Other headers | `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Resource-Policy: same-site`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Permissions-Policy: camera=(self), microphone=(), geolocation=(self)`, `x-powered-by` off | [app.js](../server/src/app.js) |
| API caching | Every `/api` response has `Cache-Control: no-store` | [app.js](../server/src/app.js) |
| XSS in React | No `dangerouslySetInnerHTML` was found in `client/src` | grep of client |
| Static files | Only `client/dist` is served; dotfiles ignored; `.map` files refused; paths that look like files never fall back to `index.html` | [app.js](../server/src/app.js) |
| security.txt | `client/public/.well-known/security.txt` served at `/.well-known/` | [app.js](../server/src/app.js) |

### 4.4 CORS and CSRF

- **CORS**: `cors({ origin: env.clientUrls, credentials: true })`. `clientUrls` comes from the comma-separated `CLIENT_URL`. Socket.IO uses the same list.
- **Origin check** (`csrfAndOriginGuard`): for `POST/PUT/PATCH/DELETE` from non-native clients, if `Origin` or `Referer` is present it must be in `CLIENT_URL` + `APP_URL`. In development, any `localhost` port is also allowed.
- **Double-submit CSRF token**: the server sets a readable cookie (`__Host-cc_csrf` in production, `SameSite=Strict`, `Secure`). The web client copies it into the `X-CSRF-Token` header ([client/src/services/api.js](../client/src/services/api.js)). A request that looks like a browser (has the CSRF cookie, the refresh cookie, or `Sec-Fetch-Site`) must carry both, compared in constant time.
- Exempt paths: `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/alumni-claim` (they issue the token pair).
- Native apps are exempt because they do not use cookies.

### 4.5 HTTPS

`FORCE_HTTPS` (default **on** in production) makes `httpsOnly` redirect `GET/HEAD` to the `https` `APP_URL` origin (never built from the `Host` header) and refuse other methods with `403 HTTPS_REQUIRED`. `/api/health` stays reachable over HTTP for the platform health probe. Socket.IO refuses plain-HTTP handshakes. `TRUST_PROXY` sets how many proxy hops to trust (default 1 in production) so `req.ip` and `req.secure` are correct ([https.js](../server/src/middleware/https.js)).

### 4.6 Rate limits

All Express limiters use `express-rate-limit` with its default **in-memory store** — counters are per server process (only the sign-in lockouts in section 2.5 are in MongoDB). Defined in [rateLimit.js](../server/src/middleware/rateLimit.js).

| Limiter | Window | Limit | Key | Used on |
|---|---|---|---|---|
| `apiLimiter` | 15 min | 1000 | IP | all `/api` (except tracker webhook) |
| `loginLimiter` | 15 min | 20 failed (300 with Turnstile for browsers, `LOGIN_CAPTCHA_RATE_LIMIT`) | IP | `POST /auth/login` |
| `authLimiter` | 15 min | 20 failed | IP | register, change-password, alumni claim |
| `refreshLimiter` | 15 min | 100 failed (`REFRESH_RATE_LIMIT`) | IP | `/auth/refresh`, `/auth/login-key` |
| `passwordResetLimiter` | 15 min | 5 | IP | `/auth/forgot-password` (retired) |
| `passwordResetSubmitLimiter` | 15 min | 10 | IP | `/auth/reset-password` (retired) |
| `reauthLimiter` | 15 min | 10 | user | IT support re-auth |
| `superAdminWriteLimiter` | 15 min | 60 | user | IT support writes |
| `writeLimiter` | 1 min | 40 | IP | most create/update routes |
| `uploadLimiter` | 10 min | 30 | IP | `/uploads`, avatar |
| `verifyLimiter` | 10 min | 120 | IP | gate-pass code checks |
| `gateScanLimiter` | 1 min | 600 (`GATE_SCAN_RATE_LIMIT`) | user | Gate Scanner scans |
| `otpLimiter` | 10 min | 30 | user | parent OTP send/verify |
| `returnLocationLimiter` | 10 min | 20 | user | return-to-campus check |
| `locationLimiter` | 1 min | 60 (`LOCATION_RATE_LIMIT`) | user | bus location from trip phone |
| `routingLimiter` | 1 min | 10 (`ROUTING_RATE_LIMIT`) | user | route previews |
| `trackerLimiter` | 1 min | 1200 (`TRACKER_RATE_LIMIT`) | IP | vehicle tracker webhook |
| `clientErrorLimiter` | 10 min | 30 | user | `/client-errors` |
| `smsTestLimiter` | 15 min | 5 (`SMS_TEST_RATE_LIMIT`) | user | SOC SMS test |
| `socRunLimiter` | 15 min | 60 (`SOC_RUN_RATE_LIMIT`) | user | SOC diagnostics |
| Skill Wallet write / upload / invite / comment / contact | 1–60 min | 60 / 20 / 20 / 20 / 10 (env `SKILL_WALLET_*_LIMIT`) | user | Skill Wallet |
| `skillWalletPublicLimiter` | 1 min | 300 | IP | public gallery, signed downloads |
| `aiMinuteLimiter` / `aiHourLimiter` | 1 min / 1 h | `AI_RATE_LIMIT_PER_MINUTE` (10) / `_PER_HOUR` (60) | user | Study Assistant |

The vehicle tracker webhook is authenticated by an HMAC-SHA256 signature of `timestamp.body` with `TRACKER_WEBHOOK_SECRET`, 5-minute clock window, constant-time compare (`transportController.trackerWebhook`). It is off when the secret is unset.

---

## 5. Data protection

### 5.1 What personal data is stored

| Data | Where (model) |
|---|---|
| Name, gender, email, phone, department, year, section, semester, roll number, employee id, stay type, bio, achievements | `User` |
| **Parent phone number** (gate-pass OTP) | `User.parentPhone` |
| Password hash, token version, lockout counters | `User` (`select: false`) |
| Device sessions: IP, user agent, device label | `Session`, `LoginHistory` |
| Push tokens | `User.pushTokens`, `DeviceToken` |
| Gate passes, OTPs (parent), return-location checks with GPS | `GatePass`, `OutpassOtp`, `ReturnLocationCheck` |
| Medical / leave certificates, grievance attachments | Private documents (`PrivateDocument`, `PrivateFile`) |
| Chat messages | `Message`, `Conversation` |
| Bus GPS positions | `BusLocation`, `TrackerPing` (with retention settings `TRANSPORT_*_RETENTION_DAYS`) |
| Attendance, exams, complaints, SOS alerts | their own models |
| AI questions | `AIConversation`, `AIUsageLog` |

Throttle keys store only **hashes** of IPs and emails. Deleted users keep a restore window (`USER_DELETE_GRACE_DAYS`, default 15) before they are purged ([userRestore.js](../server/src/services/userRestore.js)).

### 5.2 Chat encryption

There are two layers:

1. **At rest (always):** chat text without end-to-end encryption is sealed with AES-256-GCM before it is saved (`seal` / `open` in [utils/cipher.js](../server/src/utils/cipher.js)). The key is SHA-256 of `CHAT_ENCRYPTION_KEY`. Old keys in `CHAT_ENCRYPTION_KEYS_OLD` can still read old messages. **Changing `CHAT_ENCRYPTION_KEY` without moving the old value to `CHAT_ENCRYPTION_KEYS_OLD` makes older messages unreadable.**
2. **End-to-end (when every participant has a registered device):** each device makes an ECDH P-256 key pair. The private key stays on the device (web: non-extractable key in IndexedDB; Android: `SecureStore`; iOS: Keychain). Messages are encrypted with a random AES-256-GCM key, wrapped per device with ECDH + HKDF. The server only checks the envelope shape and that every active device got a copy ([services/chatE2e.js](../server/src/services/chatE2e.js), [client/src/services/e2eCrypto.js](../client/src/services/e2eCrypto.js), [E2e.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/E2e.kt)). If any participant has no device, the message falls back to layer 1 and the app says so. The protocol is documented in `docs/05-technical-reference/chat-e2e.md` (untracked).

### 5.3 Private documents

Gate-pass documents, OD/leave certificates, grievance attachments and study materials ([services/privateDocuments.js](../server/src/services/privateDocuments.js)):

- Stored in private storage (disk or database), never in `/uploads`, `StoredFile` or Cloudinary.
- Records store a bare reference `/uploads/private/<uuid>.<ext>`, which opens nothing.
- Every authenticated API response is scanned and each reference gets `?t=<token>` — an HMAC over (file, viewer, expiry), valid `PRIVATE_DOCUMENT_URL_MINUTES` (default 30). The key is `PRIVATE_DOCUMENT_URL_SECRET` (or derived from `JWT_ACCESS_SECRET`).
- Downloads re-check the signature, expiry and that the viewer is still active.
- A request body may refer to a private document only if the caller uploaded it or holds a token issued to them.

Skill Wallet certificates and private project images use the same idea with `SKILL_WALLET_ASSET_URL_SECRET` and re-authorise on each download.

### 5.4 Logs and monitoring

| Log | Content | Retention | Where |
|---|---|---|---|
| `SecurityLog` | Sign-ins, sessions, password changes, role/policy changes, OTP events, gate-pass decisions, data exports (`SECURITY_EVENTS` list). Append-only; the model refuses updates. | 365 days (TTL index) | [models/SecurityLog.js](../server/src/models/SecurityLog.js), written only by [utils/securityLog.js](../server/src/utils/securityLog.js) |
| `AuditLog` | IT support actions (admin accounts, policies, resets, re-auth, emergency mode, promotions). Append-only **and** undeletable at model level. | No TTL | [models/AuditLog.js](../server/src/models/AuditLog.js), [utils/auditLog.js](../server/src/utils/auditLog.js) |
| `Activity` | General user activity feed | — | [utils/activity.js](../server/src/utils/activity.js) |
| `LoginHistory` | Each sign-in attempt per user | — | `LoginHistory` model |
| `ErrorEvent`, `SocMetric` | Server and client errors, request metrics | — | `services/soc` |

Both security writers **scrub** any key that looks like a password, hash, token, secret, cookie, `jti`, API key or OTP. `redactSensitiveData` in [security.js](../server/src/middleware/security.js) does the same for server logs. The SOC sanitiser replaces ids and long high-entropy path segments with `:id` / `:token` before storing or sending to the AI explainer.

**SOC (Security Operations Centre)** for IT support, in [services/soc/](../server/src/services/soc/):

| File | Role |
|---|---|
| `monitors.js` | Correlation id (`X-Request-Id`) per request, background job registry |
| `metrics.js` | Response counters and error rates |
| `capture.js` | Stores each error once per fingerprint, with storm caps |
| `sanitize.js` | Redaction of tokens, ids, secrets |
| `detections.js` | Computes alerts on demand: failed logins per IP / account, policy denials per actor, OTP failures, rate-limit events, with medium/high thresholds |
| `explain.js` | AI explanation of an error (sanitised facts only) |
| `health.js`, `coverage.js`, `catalog.js`, `diagnostics/` | Health checks and read-only diagnostics |
| `smsTest.js` | Sends a real test SMS (rate-limited) |

**Security alert emails** go through Resend when `RESEND_API_KEY` and `SECURITY_ALERT_TO` are set: IT support sign-ins, failed sign-ins, Admin creation, recovery and emergency control ([services/securityAlerts.js](../server/src/services/securityAlerts.js)).

---

## 6. AI safety guards

Short summary; full details in [Chapter 11](11-ai-assistant.md).

| Guard | File | Purpose |
|---|---|---|
| Scope guard | [server/ai/scopeGuard.js](../server/ai/scopeGuard.js) | Runs before retrieval or the model. Refuses requests for personal data, other platform features, jailbreaks, sexual content; gives support for distress. |
| Output guard | [server/ai/outputGuard.js](../server/ai/outputGuard.js) | Tripwire: if an answer contains the prompt canary, a real `.env` secret value, the real DB host, server paths, or tool calls, the answer is dropped and AI is stopped for everyone. |
| Strikes | [server/ai/strikes.js](../server/ai/strikes.js) | Misuse strikes; too many in a window block that student (`LOCAL_AI_STRIKES_TO_BLOCK`, `LOCAL_AI_STRIKE_WINDOW_HOURS`, `LOCAL_AI_BLOCK_HOURS`). Audited. |
| Kill switch | [server/ai/killSwitch.js](../server/ai/killSwitch.js) | Lock file on disk. Only `npm run ai:resume` on the server turns AI back on. |

The model has no tools and no database access. The only data given to it is study material the student may already read.

---

## 7. Mobile and desktop clients

### 7.1 Android (Kotlin)

| Topic | Status | Where |
|---|---|---|
| Token storage | Android Keystore AES-GCM (`SecureStore`) | section 2.3 |
| Backups | `android:allowBackup="false"`; shared prefs excluded from cloud backup and device transfer | [AndroidManifest.xml](../mobile-kotlin/app/src/main/AndroidManifest.xml), [data_extraction_rules.xml](../mobile-kotlin/app/src/main/res/xml/data_extraction_rules.xml) |
| Cleartext HTTP | `usesCleartextTraffic` is set from the build: true only when the API URL is empty or `http://` (and always in debug) | [app/build.gradle.kts](../mobile-kotlin/app/build.gradle.kts) |
| Network security config XML | None (only `data_extraction_rules.xml` in `res/xml`) | — |
| Certificate pinning | **None** (no `CertificatePinner`) | — |
| Code shrinking | `isMinifyEnabled = true` for release | build file |
| Exported `MainActivity` | Notification link / `notificationId` extras are trusted only with a per-install nonce (`Push.trustedExtras`, `IntentNonce`) | [MainActivity.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/MainActivity.kt) |
| Release signing | From Gradle properties `vexon.release.storeFile`, `vexon.release.storePassword`, `vexon.release.keyAlias`, `vexon.release.keyPassword` (kept in `~/.gradle/gradle.properties` on the developer machine) or env vars `VEXON_RELEASE_STORE_FILE`, `VEXON_RELEASE_STORE_PASSWORD`, `VEXON_RELEASE_KEY_ALIAS`, `VEXON_RELEASE_KEY_PASSWORD`. A release build fails if any is missing; there is no debug-key fallback. | build file |
| Firebase | `app/google-services.json` is git-ignored; push and Crashlytics turn off when it is missing | build file, `.gitignore` |

> **Never regenerate or lose the upload keystore.** Play Store updates need the same key. Never put keystore passwords in the repository. See [Chapter 07](07-android-kotlin.md).

### 7.2 iPhone

- Refresh token in the Keychain, `AfterFirstUnlockThisDeviceOnly`.
- `Info.plist` App Transport Security allows only `NSAllowsLocalNetworking` (plain HTTP to LAN hosts for development).
- `ServerConfiguration.swift` (VEXONKit) refuses `http://` server URLs unless insecure HTTP is explicitly allowed.
- A `Redactor.swift` removes secret-looking keys from logs.
- No certificate pinning found.

### 7.3 Expo app

Refresh token and saved server address in `expo-secure-store`. `usesCleartextTraffic` is set via `expo-build-properties` from the API URL ([app.config.js](../mobile/app.config.js)). Firebase config comes from `GOOGLE_SERVICES_JSON` at build time.

### 7.4 Gate Scanner (Electron)

[gate-scanner/electron/main.cjs](../gate-scanner/electron/main.cjs):

| Setting | Value |
|---|---|
| `contextIsolation` | `true` |
| `sandbox` | `true` |
| `nodeIntegration` | `false` |
| `webSecurity` | `true` |
| `devTools` | only when not packaged |
| Preload | [preload.cjs](../gate-scanner/electron/preload.cjs) exposes a fixed `window.gate` API through `contextBridge` |
| Navigation | `will-navigate` blocked; `setWindowOpenHandler` denies new windows |
| Permissions | All refused except Web Serial for the app's own `file://` page |
| Server URL | Packaged builds accept `https://` only ([config.cjs](../gate-scanner/electron/config.cjs)) |
| Credentials | Refresh token in DPAPI-encrypted `credentials.dat`; never the password |
| Server side | Only `security` role may sign in; `gateDesktopScope` limits the session to gate-scanner endpoints; Terms must be accepted first |

---

## 8. Secrets management

**Names only.** Never paste values into code, docs, tickets or chat.

### 8.1 Server environment variables

Configured in `server/.env` locally (template: [server/.env.example](../server/.env.example)) and in the Render dashboard ([render.yaml](../render.yaml): `sync: false` = typed in by hand, `generateValue: true` = Render generates a random value). On the campus VPS they live in the server's `.env` file.

| Name | Purpose | In render.yaml |
|---|---|---|
| `MONGO_URI`, `MONGO_URI_ATLAS` (+ `DB_TARGET`) | Database connection strings | `MONGO_URI` (sync: false) |
| `JWT_ACCESS_SECRET` | Signs access tokens; also the fallback key for private-document and Skill Wallet URLs | generateValue |
| `JWT_REFRESH_SECRET` | Signs refresh tokens | generateValue |
| `CHAT_ENCRYPTION_KEY` | Chat at-rest encryption | generateValue |
| `CHAT_ENCRYPTION_KEYS_OLD` | Old chat keys, read only | sync: false |
| `PRIVATE_DOCUMENT_URL_SECRET` | Signs private document links | generateValue |
| `SKILL_WALLET_ASSET_URL_SECRET` | Signs Skill Wallet asset links | not listed |
| `LOGIN_RSA_PRIVATE_KEY` | RSA key for the web password envelope | not listed |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Cloudflare CAPTCHA | not listed |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Image hosting | sync: false |
| `GROQ_API_KEY` | Study Assistant | sync: false |
| `FCM_SERVICE_ACCOUNT` or `FCM_SERVICE_ACCOUNT_FILE` | Firebase Admin service-account JSON (or a path to it) for Android push | `FCM_SERVICE_ACCOUNT` (sync: false) |
| `EXPO_ACCESS_TOKEN` | Optional Expo push security | not listed |
| `RESEND_API_KEY`, `SECURITY_ALERT_TO`, `SECURITY_ALERT_FROM` | Security alert emails | sync: false / value |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Email | not listed |
| `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_OTP_TEMPLATE_ID`, `SMS_EXIT_TEMPLATE_ID`, `SMS_API_URL` | Parent OTP SMS | sync: false |
| `TRACKER_WEBHOOK_SECRET` | Vehicle tracker HMAC | sync: false |
| `CONSOLE_ALLOWED_NETWORKS` | Where IT support may sign in | value |

Security-relevant non-secret switches: `NODE_ENV`, `FORCE_HTTPS`, `TRUST_PROXY`, `CLIENT_URL`, `APP_URL`, `WEB_IDLE_TIMEOUT_MINUTES`, `ALLOW_SELF_SIGNUP`, `SMS_ALLOW_INSECURE_HTTP`, `OTP_SMS_ENABLED`, `DEV_OTP_PORTAL`, `TURNSTILE_HOSTNAMES`, `MAX_UPLOAD_MB`, `UPLOAD_DAILY_*`, `ALLOW_SEED_IN_PROD`.

### 8.2 Other secrets

| Secret | Where it lives | Tracked in git? |
|---|---|---|
| Android `google-services.json` | `mobile-kotlin/app/` on the build machine | No (git-ignored) |
| Expo Firebase file | path given by `GOOGLE_SERVICES_JSON` at build | No |
| Firebase Admin key JSON | server env (`FCM_SERVICE_ACCOUNT`) or file path (`FCM_SERVICE_ACCOUNT_FILE`) | No (`*firebase-adminsdk*.json`, `*service-account*.json` ignored) |
| Android upload keystore + passwords | keystore file outside the repo; passwords in `~/.gradle/gradle.properties` | No (`*.jks`, `*.keystore` ignored) |
| Mobile API URL | `EXPO_PUBLIC_API_URL`, `VEXON_API_URL`, `EAS_PROJECT_ID` ([mobile/.env.example](../mobile/.env.example)) — not secret | — |
| GitHub Actions secrets | `GITHUB_TOKEN` (automatic), `GITLEAKS_LICENSE` (only for an organisation repo), `ZAP_STAGING_URL` | — |

`.gitignore` ignores `.env`, `.env.*` (except `.env.example`), `server/.env*`, Firebase service-account files, keystores and certificates, `google-services.json`, and the AI emergency-stop file.

---

## 9. CI security

| Workflow | What it does |
|---|---|
| [secret-scan.yml](../.github/workflows/secret-scan.yml) | gitleaks over the **full git history** on every PR and push to `main`. A leak fails the run. Read-only permissions. Actions pinned to commit SHAs. |
| [zap-baseline.yml](../.github/workflows/zap-baseline.yml) | Weekly (Sunday 21:30 UTC) passive OWASP ZAP baseline scan of a **staging** URL (`ZAP_STAGING_URL`). Skipped when the secret is unset. Does not fail the build; results are an artifact. |
| [ci.yml](../.github/workflows/ci.yml) | `npm audit --audit-level=high --omit=dev`, server tests, client build, then `node scripts/verify-bundle.mjs client/dist` (fails on secret-like strings or source maps in the web bundle). |
| [ios.yml](../.github/workflows/ios.yml), [keep-alive.yml](../.github/workflows/keep-alive.yml) | No secrets used; `keep-alive.yml` has `permissions: {}`. |

If gitleaks finds a secret: **rotate it first**, then purge it from history (`git filter-repo`). Deleting the file in a new commit is not enough.

---

## 10. Previous audits

The reports are in `docs/06-security-reports/` (untracked, on the original developer's machine).

| Report | Date | Summary |
|---|---|---|
| `SECURITY_QA_REPORT.md` | 2026-10-12 | Security/QA pass on server and client; defense-in-depth tests in `server/tests/defense-in-depth.test.js` and `security-qa-audit.test.js`. Rated security 8/10. Asked for a profiles PDF to be purged from git history. |
| `SECURITY_AUDIT_AND_BUGFIX_REPORT.md` | 2026-10-17 | Skill Wallet, IT support, SOC, exams, transport, clients. 3 Skill Wallet defects (Medium ×2, Low ×1) fixed with tests. Lists unresolved risks (below). |
| `security_report.md` | run-1 | Source-only review, 26 "needs validation" leads, no confirmed findings. Praises the core auth design. |
| `AUDIT_FIXES_R1.md` | — | Fixes A1–A5 and B1–B8 for the leads above, each with a regression test (`server/tests/audit-fixes-r1.test.js`, client and Android tests). Part C lists policy decisions left open. |
| `ADMIN_POLICY_CHECKBOXES.md` | — | Design of the admin module checkboxes (`constants/adminModules.js`). |
| `CampusConnect_Handover_Prompt.md`, `CampusConnect_Security_Prompt.md` | Nov 2026 | Prompts for the campus server (HPE / nginx) deployment and a hardening plan. Not code findings. |

**Status of the main leads, checked in the current code**

| Lead (security_report.md) | Status in code now |
|---|---|
| 1 Exported MainActivity turns `notificationId` extra into an API call | Fixed: extras are trusted only with a nonce (`Push.trustedExtras`) |
| 2 Security guards read every gate pass and phone numbers | Fixed per AUDIT_FIXES_R1 B4 (not re-verified line by line) |
| 4 Plain-HTTP SMS allowed in production | Code now requires explicit `SMS_ALLOW_INSECURE_HTTP=true` and warns. **But `render.yaml` sets it to `"true"`** — still open in deployment config |
| 5 Any Bearer header passes the lockdown gate | Fixed: `publicPlatformGate` verifies the token |
| 6 Successful logins reset the per-IP throttle | Fixed (comment and code in `loginSecurity.js` / `authController.js`) |
| 7 Attempts-remaining reveals which emails exist | Fixed per B2: same wording and counters |
| 8 Login CSRF via `Origin: null` | **Not confirmed fixed**: `csrfAndOriginGuard` treats an unparsable `Origin` (such as `null`) as absent, and `/auth/login` is CSRF-exempt |
| 9 SOC stores invite tokens and sends them to AI | Fixed per B5 (sanitiser `:token`) |
| 10–14 Scope gaps (staff management, faculty analytics, corrections, OD/leave, alumni imports) | Fixed per B8 |
| 15, 17, 18, 22–24 State-machine and authorship questions | Left as product decisions (AUDIT_FIXES_R1 Part C); not confirmed from code whether later changed |
| 19 Legacy Expo push tokens survive session revoke | Fixed: `revokeSessions` deletes session-bound push tokens |
| 20 Unlimited `/uploads` growth | Fixed: daily quota + orphan sweep |
| 21 Anonymous 429s flood SOC | Fixed per B6 |
| Part C.5 Public `/uploads` for sensitive documents | Fixed for documents: private signed links (section 5.3). Images stay public. |

Unresolved risks still listed in `SECURITY_AUDIT_AND_BUGFIX_REPORT.md` (not confirmed fixed): sockets keep joined rooms after a role or membership change until they reconnect; a signed tracker webhook request can be replayed within 5 minutes (confirmed: only a ±5 minute timestamp window is checked).

---

## 11. Security checklist for every change

Use this before opening a pull request.

**New or changed API route**
- [ ] It is below `router.use(protect)` unless it must be public. If public, it has a rate limiter.
- [ ] It has `authorize(...)` with a role group from `constants.js`.
- [ ] If Admins can reach it, it has a rule in `adminPolicy.js` `RULES` (otherwise policy-managed Admins get `POLICY_DENIED`) and, if needed, a module in `constants/adminModules.js`.
- [ ] If COE / Office / IT support must reach it, add it to `confinedRoleGuard`.
- [ ] Every input has an `express-validator` rule; ids use `idParam`; lists have length limits.
- [ ] "By id" handlers use the same scope filter as the list handler. Check record **state** before state changes.
- [ ] Writes have `writeLimiter` (or a specific limiter).
- [ ] Sensitive actions call `logSecurity` (or `logAudit` for IT support) — never with a password, token or OTP in the details.
- [ ] Responses never include `password`, `tokenVersion`, reset fields, other users' phone numbers unless required.

**Uploads and files**
- [ ] Use `persistFile` / the Skill Wallet pipeline; never trust the client MIME type.
- [ ] Documents use `kind=document` (private storage), not public URLs.

**Auth and sessions**
- [ ] Do not read role, client type or idle settings from the request or a token claim.
- [ ] Any new way to end access calls `revokeSessions` (it also disconnects sockets and push tokens).
- [ ] Keep the CSRF exempt list short.

**Clients**
- [ ] Web: no `dangerouslySetInnerHTML`; user-supplied links through `safeHref` in `client/src/utils/format.js`; no secrets in `VITE_*` variables.
- [ ] Android/iOS/Expo: tokens only in `SecureStore` / Keychain / `expo-secure-store`; no `http://` production URLs.
- [ ] Gate Scanner: keep `contextIsolation`, `sandbox`, `nodeIntegration: false`; add new IPC calls only through `preload.cjs`.

**Secrets and config**
- [ ] New secret → add the **name** to `server/.env.example` and `render.yaml` (`sync: false`), read it only in `config/env.js` or its service.
- [ ] Run `npm test` in `server/` and `npm run build` + `npm run verify:bundle` for the client.
- [ ] After any `mobile-kotlin` change, rebuild debug and signed release builds.

---

## 12. Known gaps and recommendations

Honest list from what was seen in the code. None of these is a confirmed exploit.

| # | Gap | Recommendation |
|---|---|---|
| 1 | `render.yaml` sets `SMS_ALLOW_INSECURE_HTTP: "true"` → the SMS API key, parent numbers and OTPs may go over plain HTTP. | Use an HTTPS SMS endpoint and set it to `false`. |
| 2 | `LOGIN_RSA_PRIVATE_KEY`, `SKILL_WALLET_ASSET_URL_SECRET`, `TURNSTILE_*`, `SMTP_*` are not in `render.yaml`; `LOGIN_RSA_PRIVATE_KEY` is not in `.env.example`. Without separate secrets, signed-URL keys derive from `JWT_ACCESS_SECRET`. | Add the names to both files; set separate values in production. |
| 3 | Express rate limits use the in-memory store: limits reset on restart and are per instance. | Fine for one instance. For several instances, use a shared store (e.g. MongoDB or Redis). |
| 4 | `Origin: null` on `/auth/login` is treated as "no origin" (lead 8). | Treat the literal `null` origin as a mismatch for browser requests. |
| 5 | Tracker webhook allows replay within ±5 minutes. | Keep the last accepted timestamp per device and reject older ones. |
| 6 | Socket rooms are not left on role/membership change. | Disconnect or re-check rooms when roles or memberships change. |
| 7 | No certificate pinning in Android, iOS, Expo or Gate Scanner. | Optional; consider pinning for the production API host, with a backup pin. |
| 8 | The profiles directory PDF (student PII) is still in **git history** (the `SECURITY_QA_REPORT.md` purge was not done). | Run the history purge described in that report and ask GitHub to clear cached views. |
| 9 | Seed scripts use one known demo password; they are blocked against production/Atlas by [seedGuard.js](../server/src/utils/seedGuard.js) unless `ALLOW_SEED_IN_PROD=yes-i-am-sure`. | Never set that override on a real database. |
| 10 | Product decisions in AUDIT_FIXES_R1 Part C (cancelled complaints, HOD achievement posts, demoted authors, alumni edits after approval) are still open. | Decide and add tests. |
| 11 | ZAP runs only when `ZAP_STAGING_URL` is set and never fails the build. | Set up a staging URL and review the artifact weekly. |
| 12 | Profile directory PDF exports: every export is logged (`DATA_EXPORTED`), but files downloaded by staff are outside our control. | Keep export roles minimal (`DIRECTORY_EXPORT_ROLES` in `userController.js`). |
| 13 | iOS app not compiled or tested on a Mac in the audits. | Run the Xcode build and tests before any iOS release. |

---

Previous: [12 · File map](12-file-map.md) · Next: [14 · Errors and troubleshooting →](14-errors-troubleshooting.md)
