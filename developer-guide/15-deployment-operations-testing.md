# 15. Deployment, operations, CI and testing

This chapter explains where the system runs, how each part is built and released, how GitHub checks every change, how to keep production healthy, and how to run every test suite.
It also explains the files at the root of the repository and the local-only folders that are **not** in git.
Read it before your first deploy, and keep it open during incidents.

**Contents**

1. [Environments](#1-environments)
2. [How the website and API URL are wired](#2-how-the-website-and-the-api-url-are-wired)
3. [CI/CD (GitHub Actions)](#3-cicd-github-actions)
4. [Release processes and version numbers](#4-release-processes-and-version-numbers)
5. [Operations runbook](#5-operations-runbook)
6. [Testing strategy](#6-testing-strategy)
7. [Root-level files and local-only folders](#7-root-level-files-and-local-only-folders)
8. [Known gaps and inconsistencies](#8-known-gaps-and-inconsistencies)

Glossary for this chapter:

- **Render**: a hosting platform (render.com). It builds the repo and runs it as a "web service".
- **Blueprint**: Render's name for a `render.yaml` file that describes services as code.
- **Atlas**: MongoDB's hosted database service. Connection strings start with `mongodb+srv://`.
- **VPS**: Virtual Private Server, a Linux machine you manage yourself.
- **systemd**: the Linux service manager that keeps the Node process running.
- **Nginx**: a web server used here as a reverse proxy (it terminates HTTPS and forwards to Node).
- **AAB / APK**: Android App Bundle (uploaded to Google Play) / Android Package (installed directly).
- **EAS**: Expo Application Services, Expo's cloud build service.
- **DAST**: dynamic application security testing (scanning a running site).

---

## 1. Environments

There are three places the server runs:

| Environment | Where | Database | Notes |
|---|---|---|---|
| Local development | Developer PC, `npm run dev` | Local MongoDB **or** Atlas, chosen by `DB_TARGET` | API on `http://localhost:5000`, web on `http://localhost:5173` |
| Production (cloud) | Render web service `jnn-api` ([render.yaml](../render.yaml)) | MongoDB Atlas (`MONGO_URI` set in the Render dashboard) | Public URL in render.yaml: `https://jnn.onrender.com` |
| Production (self-hosted) | Ubuntu VPS or the college server, Nginx + systemd | Self-hosted MongoDB or Atlas | Described in [README.md](../README.md) section 8, Option B. The Android release builds point at `https://tech.jnn.edu.in` (see section 4) |

### 1.1 Local development and `DB_TARGET`

**What it is.** The server can hold two connection strings at once in `server/.env`. `DB_TARGET` picks one.

**Where it lives.** `resolveMongoUri()` in [server/src/config/env.js](../server/src/config/env.js); connection and retry logic in [server/src/config/db.js](../server/src/config/db.js).

**How it works.**

| `DB_TARGET` | Connection string used | Default if unset |
|---|---|---|
| `local` (default) | `MONGO_URI` | `mongodb://127.0.0.1:27017/campusconnect` |
| `atlas` | `MONGO_URI_ATLAS` | none: startup throws `DB_TARGET=atlas but MONGO_URI_ATLAS is not set in .env` |

- `connectDB()` tries 5 times, 3 seconds apart, then exits with a hint (Atlas: check the IP access list; local: is MongoDB running?).
- `db.js` forces public DNS servers (8.8.8.8, 1.1.1.1) and IPv4-first, because some Windows/ISP resolvers fail Atlas SRV lookups.
- After connecting it runs `syncIndexes()` on every Mongoose model. This creates and drops indexes to match the schemas.
- The log line `[db] MongoDB connected (<target>) → host:port/name` tells you which database you are on. Always check it.

> **Warning.** If `server/.env` says `DB_TARGET=atlas`, every local run, script and migration writes to the real Atlas database. Override for one command, for example `DB_TARGET=local npm run dev` (bash). The server also starts background jobs (schedulers, sweepers) that write to whichever database is connected.

Quick start (from [README.md](../README.md) section 6):

```bash
npm run install:all                     # root, server, client deps
cp server/.env.example server/.env      # then edit; keep DB_TARGET=local
npm run seed                            # WIPES the configured DB (refused on Atlas/production)
npm run dev                             # API + Vite together (concurrently)
```

On Windows, [run-android.bat](../run-android.bat) starts the API, an Android emulator (AVD `Vexon`) and the Expo dev server in three windows (see section 7).

> **Windows tip.** Stopping a background `npm run dev` can leave the child `node src/server.js` holding port 5000. The new server then fails with `EADDRINUSE` while `/api/health` still answers from the old one. Check that the new log shows both `[db] MongoDB connected` and `[api] CampusConnect API listening …`.

### 1.2 Production on Render

**What it is.** One Render web service, `jnn-api`, runs the API **and** serves the built website from the same origin. There is no separate static site, so no CORS setup is needed.

**Where it lives.** [render.yaml](../render.yaml).

| Setting | Value |
|---|---|
| Service type / runtime / plan | `web` / `node` / `free` |
| `rootDir` | `server` |
| `buildCommand` | `npm ci && cd ../client && npm ci --include=dev && npm run build` |
| `startCommand` | `npm start` (= `node src/server.js`) |
| `healthCheckPath` | `/api/health` |
| Disks | **None declared.** The local disk is wiped on every deploy/restart, so use Cloudinary for uploads |
| Secret files | **None declared in render.yaml.** FCM can use a Render Secret File (mounted under `/etc/secrets/`) with `FCM_SERVICE_ACCOUNT_FILE` pointing at it, or the JSON in `FCM_SERVICE_ACCOUNT`. Which one production uses is set in the dashboard: not confirmed from code |
| Node version | `server/package.json` `engines.node` = `24.x` |

The client install uses `--include=dev` because Render sets `NODE_ENV=production`, and Vite is a dev dependency.

**Environment variables declared in render.yaml** (names only; values marked "dashboard" are typed into Render, never committed):

| Variable | How it is set | Purpose |
|---|---|---|
| `NODE_ENV` | fixed `production` | Production mode: secret checks, HTTPS, serve `client/dist` |
| `APP_TIMEZONE` | fixed `Asia/Kolkata` | Campus time zone |
| `TRUST_PROXY` | fixed `1` | One proxy hop (Render). Use `2` if Cloudflare is in front |
| `FORCE_HTTPS` | fixed `true` | Redirect HTTP GETs, refuse HTTP writes and socket handshakes, send HSTS |
| `MONGO_URI` | dashboard (`sync: false`) | Atlas connection string |
| `CLIENT_URL`, `APP_URL` | fixed `https://jnn.onrender.com` | Allowed browser origin(s) and canonical HTTPS URL. Must match the real URL or Socket.IO is refused |
| `OTP_SMS_ENABLED` | fixed `true` | Send parent OTPs by SMS |
| `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_OTP_TEMPLATE_ID`, `SMS_EXIT_TEMPLATE_ID`, `SMS_API_URL` | dashboard | College SMS gateway |
| `SMS_ALLOW_INSECURE_HTTP` | fixed `true` | The SMS vendor has no HTTPS endpoint |
| `DEV_OTP_PORTAL` | fixed `false` | Legacy page; always 404 in production |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CHAT_ENCRYPTION_KEY`, `PRIVATE_DOCUMENT_URL_SECRET` | `generateValue: true` (Render makes them) | Token signing, chat encryption, signed private-document links |
| `CHAT_ENCRYPTION_KEYS_OLD` | dashboard | Old chat keys, read-only |
| `CONSOLE_ALLOWED_NETWORKS` | fixed `127.0.0.1,::1` | The IT support account is unusable on Render by design |
| `RESEND_API_KEY`, `SECURITY_ALERT_TO` | dashboard | Security alert emails via Resend |
| `SECURITY_ALERT_FROM` | fixed | Sender address for alerts |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | dashboard | Persistent upload storage |
| `GROQ_API_KEY` | dashboard | AI Study Assistant (optional) |
| `FCM_SERVICE_ACCOUNT` | dashboard | Android push (optional) |
| `TRANSPORT_STUDENT_VISIBILITY` | fixed `all` | Bus visibility for students |
| `TRACKER_WEBHOOK_SECRET` | dashboard | GPS tracker webhook (unset = off) |

Render also sets `RENDER_EXTERNAL_URL` automatically. [server/src/utils/keepAlive.js](../server/src/utils/keepAlive.js) uses it to ping itself (see 3.3). The full list of server variables is in [server/.env.example](../server/.env.example) and chapter on server configuration.

> **Important.** `JWT_*` and `CHAT_ENCRYPTION_KEY` are generated by Render. If you ever recreate the Blueprint, new values are generated: everyone is signed out, and **old chat messages become unreadable** unless you copy the old `CHAT_ENCRYPTION_KEY` into `CHAT_ENCRYPTION_KEYS_OLD`. Back up these values.

**Free plan.** The service sleeps after 15 minutes idle; a cold start takes up to about a minute. See [keep-alive](#33-keep-aliveyml).

### 1.3 Alternative: VPS (Ubuntu + Nginx + systemd + MongoDB)

From [README.md](../README.md) section 8, Option B (the step-by-step PDFs live in the untracked `docs/03-server-setup/`):

1. `git clone` to `/opt/campusconnect`.
2. `npm ci --prefix server --omit=dev`, then `npm ci --prefix client --include=dev && npm run build --prefix client`.
3. Copy `server/.env.example` to `server/.env`, fill in production values, `chmod 600`.
4. Create `/etc/systemd/system/campusconnect.service` running `/usr/bin/node src/server.js` from `/opt/campusconnect/server` as a non-root user, `Restart=always`.
5. Nginx terminates TLS on 443 and proxies everything to `127.0.0.1:5000`, with WebSocket upgrade headers (`Upgrade`, `Connection "upgrade"`) for Socket.IO, `client_max_body_size 10m`, `X-Forwarded-For` / `X-Forwarded-Proto`.
6. Set `TRUST_PROXY=1`. The server handles `SIGTERM`/`SIGINT` (graceful shutdown in [server/src/server.js](../server/src/server.js)), so `systemctl restart` is safe.

The optional self-hosted AI Doubts model (Ollama) runs on the college server; see [server/ai/README.md](../server/ai/README.md) and `server/ai/nginx-study-doubts.conf`. It is configured by `LOCAL_AI_ENABLED`, `LOCAL_AI_URL(S)` (default `http://127.0.0.1:11434`), `LOCAL_AI_MODEL` in [server/ai/config.js](../server/ai/config.js).

> **Scaling.** The API is a single process. Socket.IO rooms, rate-limit counters and background jobs live in memory. Do not run more than one instance without a shared Socket.IO adapter, a shared rate-limit store, and single-instance job scheduling.

### 1.4 Deployment diagram

```mermaid
flowchart LR
  subgraph Users
    Web["Browser (React web app)"]
    And["Android app (Kotlin)"]
    Expo["Expo app (mobile/)"]
    IOS["iOS app (not released)"]
    Gate["Gate Scanner (Windows, Electron)"]
    Tracker["Bus GPS trackers"]
  end
  DNS["DNS / optional Cloudflare"]
  subgraph Hosting["One of"]
    Render["Render web service jnn-api<br/>Express API + client/dist + Socket.IO"]
    VPS["VPS / college server<br/>Nginx -> systemd node :5000"]
  end
  Atlas[("MongoDB Atlas or self-hosted MongoDB")]
  Cloud["Cloudinary (uploads)"]
  FCM["Firebase Cloud Messaging"]
  Mail["Resend / SMTP (alerts)"]
  SMS["College SMS gateway"]
  Groq["Groq API (Study Assistant)"]
  Ollama["Local AI server (Ollama, college)"]
  OSM["Map tiles / OSRM routing"]

  Web --> DNS
  And --> DNS
  Expo --> DNS
  IOS --> DNS
  Gate --> DNS
  Tracker -->|"signed webhook"| DNS
  DNS --> Render
  DNS --> VPS
  Render --> Atlas
  VPS --> Atlas
  Render --> Cloud
  Render --> FCM
  Render --> Mail
  Render --> SMS
  Render --> Groq
  VPS --> Ollama
  VPS --> FCM
  Web --> OSM
```

Cloudflare in front is only implied by the `TRUST_PROXY` comment in [server/src/middleware/https.js](../server/src/middleware/https.js) ("2 = Cloudflare in front of Render"); whether it is used in production is not confirmed from code.

---

## 2. How the website and the API URL are wired

### 2.1 How the website is served in production

In [server/src/app.js](../server/src/app.js), `createApp()`:

1. Mounts all `/api/...` routes, and `GET /api/health` → `{ status: "ok", time }`.
2. Unknown `/api/*` paths return the JSON 404 (`notFound`).
3. If `client/dist` exists (built by `npm run build`):
   - serves `/.well-known` (for example `security.txt`) from `client/dist/.well-known`;
   - refuses any `*.map` request (no source maps in production);
   - serves static files with `maxAge: 1h`, ignoring dotfiles;
   - for any other path that does not look like a file, returns `index.html` so React Router can handle it (SPA fallback).

```mermaid
sequenceDiagram
  participant B as Browser
  participant P as "Render proxy / Nginx"
  participant E as "Express (app.js)"
  participant D as "client/dist"
  B->>P: GET https://host/attendance
  P->>E: GET /attendance (X-Forwarded-Proto https)
  E->>E: httpsOnly check, helmet, CORS
  E->>D: not /api, not a file
  D-->>B: index.html (React app boots)
  B->>P: GET /api/auth/refresh (same origin)
  P->>E: /api/* route
  E-->>B: JSON
  B->>P: WebSocket /socket.io
  P->>E: upgrade (origin must match CLIENT_URL)
```

### 2.2 API URL per client

| Client | How it finds the server | Where |
|---|---|---|
| Web (React) | Always relative: `baseUrl: '/api'`, same origin. In dev, Vite proxies `/api`, `/uploads`, `/socket.io` to `VITE_API_PROXY` (default `http://localhost:5000`) | [client/src/services/api.js](../client/src/services/api.js), [client/vite.config.js](../client/vite.config.js) |
| Android (Kotlin) | Build time: `-Pvexon.apiUrl=…` > env `VEXON_API_URL` > env `EXPO_PUBLIC_API_URL` > `vexon.apiUrl` in `mobile-kotlin/gradle.properties` (currently `https://jnn.onrender.com`). Becomes `BuildConfig.API_URL`. Debug builds with no URL use `http://10.0.2.2:5000` (the host PC from the emulator). Users can change the server at runtime from the login screen (**Server → Test & save**) | [mobile-kotlin/app/build.gradle.kts](../mobile-kotlin/app/build.gradle.kts), [mobile-kotlin/gradle.properties](../mobile-kotlin/gradle.properties) |
| Expo (React Native) | `EXPO_PUBLIC_API_URL` at build time, set per profile in `eas.json` (placeholders: `http://192.168.1.10:5000` dev, `https://vexon.your-college.edu` preview/production) | [mobile/app.config.js](../mobile/app.config.js), [mobile/eas.json](../mobile/eas.json) |
| iOS | `VEXON_API_BASE_URL` build setting → `Info.plist`. Debug: `http://localhost:5000`; Release: placeholder `https://vexon.example.edu`. CI's Appetize build overrides it to `https://jnn.onrender.com` | [mobile-ios/Config/](../mobile-ios/Config/), [mobile-ios/VEXON/Resources/Info.plist](../mobile-ios/VEXON/Resources/Info.plist) |
| Gate Scanner | 1) `GATE_SCANNER_API_URL` (development only), 2) `%ProgramData%\JNN Gate Scanner\config.json` `apiBaseUrl` (admin-only), 3) `gateScanner.productionApiUrl` in `gate-scanner/package.json` (`https://jnn.onrender.com`). Packaged builds accept `https://` only | [gate-scanner/electron/config.cjs](../gate-scanner/electron/config.cjs) |

Android release builds allow plain HTTP only when the configured URL starts with `http://` (campus LAN); see `allowCleartext` in the Gradle file.

---

## 3. CI/CD (GitHub Actions)

All workflows are in [.github/workflows/](../.github/workflows/). All third-party actions are pinned to commit SHAs. **There is no deploy workflow**: Render deploys from GitHub by itself (Blueprint auto-deploy is the Render default; the exact dashboard setting is not confirmed from code).

```mermaid
flowchart TD
  PR["Pull request or push to main"] --> CI["ci.yml"]
  PR --> GL["secret-scan.yml (gitleaks)"]
  IOSP["Push touching mobile-ios/**"] --> IOS["ios.yml (macOS)"]
  CRON1["Daily 00:02 and 00:17 UTC"] --> KA["keep-alive.yml"]
  CRON2["Sunday 21:30 UTC"] --> ZAP["zap-baseline.yml"]
  CI --> A["job audit: npm audit server + client"]
  CI --> T["job test: mongo:7 service"]
  T --> T1["server npm ci + npm test"]
  T1 --> T2["client npm ci + npm run build"]
  T2 --> T3["validate error catalogue (python)"]
  T3 --> T4["error-handling node tests"]
  T4 --> T5["verify-bundle.mjs client/dist"]
  KA --> H["curl /api/health (05:30-22:00 IST only)"]
  ZAP --> ZS["passive scan of ZAP_STAGING_URL"]
  Main["main branch"] -.->|"Render auto-deploy"| R["Render jnn-api"]
```

### 3.1 ci.yml

| Item | Value |
|---|---|
| Triggers | `pull_request`, `push` to `main`, manual |
| Concurrency | `ci-<ref>`, cancels older runs |
| Secrets needed | none |

**Job `audit`** (ubuntu, Node 24): `npm audit --audit-level=high --omit=dev` in `server/` and in `client/`.

**Job `test`** (ubuntu, Node 24, 60 min timeout): service container `mongo:7` on 27017 with a `mongosh` ping health check; `TEST_MONGO_URI=mongodb://127.0.0.1:27017/cmp_test`. Steps:

1. `npm ci` + `npm test` in `server/`.
2. `npm ci` + `npm run build` in `client/`.
3. `python3 error_handling/diagnostics/validate_catalog.py --no-pdf-check`.
4. `node --test error_handling/tests/backend/error_handler.test.mjs error_handling/tests/web/client_error_handling.test.mjs`.
5. `node scripts/verify-bundle.mjs client/dist`.

> **Problem.** Steps 3 and 4 use `error_handling/`, which is listed in `.gitignore` and is **not tracked**. On GitHub's runner those files do not exist, so these steps will fail. Either commit `error_handling/` or remove those steps. (Not changed by this guide.)

CI does **not** run client tests, gate-scanner tests, Expo tests, Kotlin tests or iOS tests.

### 3.2 ios.yml

| Item | Value |
|---|---|
| Triggers | manual, or `push` touching `mobile-ios/**` or the workflow file |
| Runner | `macos-15`, 45 min |
| Secrets needed | none (builds are unsigned) |

Steps: select the newest Xcode 16 → pick the first available iPhone simulator → `brew install xcodegen` + `bash Scripts/generate-project.sh` → `swift test` in `Packages/VEXONKit` (continue on error) → `xcodebuild build` (unsigned, Debug) → `xcodebuild test` (unit + UI, continue on error, `.xcresult` saved) → boot simulator, install, launch, screenshot → build a universal simulator app for Appetize.io with `VEXON_API_BASE_URL=https://jnn.onrender.com` and zip it. Artifacts: `ios-appetize-app`, `ios-screenshots`, `ios-build-log`, `ios-xcresult`.

### 3.3 keep-alive.yml

| Item | Value |
|---|---|
| Triggers | cron `2 0 * * *` and `17 0 * * *` (05:32 and 05:47 IST; second is a backup), manual |
| Permissions | none |
| Variable (not secret) | `PING_URL` repository variable; default `https://jnn.onrender.com/api/health` |

It exits without pinging outside 05:30–22:00 IST. Inside the window it `curl`s the health URL with 4 retries. After that the server itself pings every 14 minutes until 22:00 IST ([server/src/utils/keepAlive.js](../server/src/utils/keepAlive.js); runs only when `RENDER_EXTERNAL_URL` or `KEEP_ALIVE_URL` is set; `KEEP_ALIVE=false` turns it off). Reason: only two GitHub runs a day fits the free Actions minutes of a private repo.

### 3.4 secret-scan.yml

Triggers: `pull_request`, `push` to `main`, manual. Checks out full history (`fetch-depth: 0`) and runs `gitleaks/gitleaks-action`. Secrets: `GITHUB_TOKEN` (automatic), `GITLEAKS_LICENSE` (needed only if the repo moves to a GitHub organization). If it finds a leak: rotate the secret first, then purge history with `git filter-repo`.

### 3.5 zap-baseline.yml

Triggers: cron `30 21 * * 0` (Monday 03:00 IST), manual. Secret: `ZAP_STAGING_URL`. If it is unset the job skips itself. Runs `zaproxy/action-baseline` (passive scan, `fail_action: false`, no issues written). Report uploaded as the `zap_scan` artifact. **Never point it at production.**

### 3.6 Secrets and variables summary

| Name | Kind | Used by |
|---|---|---|
| `GITHUB_TOKEN` | automatic | secret-scan.yml |
| `GITLEAKS_LICENSE` | optional secret | secret-scan.yml |
| `ZAP_STAGING_URL` | optional secret | zap-baseline.yml |
| `PING_URL` | optional variable | keep-alive.yml |

---

## 4. Release processes and version numbers

### 4.1 Server and website

Server and website ship together (one Render service).

1. Make sure CI on `main` is green (tests, audit, secret scan, build).
2. Run locally: `npm test --prefix server`, `npm run build`, `npm run verify:bundle`.
3. Merge/push to `main`. Render builds with the `buildCommand` and restarts. Watch the Render log for `[db] MongoDB connected (…)` and `[api] CampusConnect API listening …`, then check `/api/health`.
4. On startup the server also: publishes Terms/Privacy versions from `server/src/legal/registry.js` (a failure stops startup), syncs subjects, and renumbers break periods (idempotent). See [server/src/server.js](../server/src/server.js).
5. If you added a migration script, run it (dry run first) against production **after** taking a backup.

On a VPS: `git pull`, repeat the two `npm ci` commands and the client build, then `sudo systemctl restart campusconnect`.

> Remember: new mobile features that call new endpoints only work after the server is deployed.

### 4.2 Android (Kotlin) — the main mobile app

From [mobile-kotlin/app/build.gradle.kts](../mobile-kotlin/app/build.gradle.kts):

- Version: `versionCode = 7`, `versionName = "1.0.6"` (on disk now). **Raise `versionCode` before every Play upload.**
- Release signing comes only from `vexon.release.storeFile / storePassword / keyAlias / keyPassword` Gradle properties (keep them in `~/.gradle/gradle.properties`, never in the repo) or env vars `VEXON_RELEASE_STORE_FILE`, `VEXON_RELEASE_STORE_PASSWORD`, `VEXON_RELEASE_KEY_ALIAS`, `VEXON_RELEASE_KEY_PASSWORD`. Without them the task `checkReleaseSigning` fails the release build; it never falls back to the debug key.
- The upload keystore is the Play "upload key". **Never regenerate it.** If it is lost, Google must reset the upload key.
- `mobile-kotlin/app/google-services.json` (Firebase) is git-ignored and must be present for push/Crashlytics. It must contain both `com.vexon.campus` and the debug `com.vexon.campus.native`.

Build commands (Windows, from `mobile-kotlin/`):

```bat
:: Debug (emulator / test phones): tests + APK
gradlew.bat :app:testDebugUnitTest :app:assembleDebug
:: -> app/build/outputs/apk/debug/app-debug.apk

:: Release: TWO separate commands (never one invocation)
gradlew.bat bundleRelease   -Pvexon.apiUrl=https://tech.jnn.edu.in
:: -> app/build/outputs/bundle/release/app-release.aab      (upload to Google Play)
gradlew.bat assembleRelease -Pvexon.apiUrl=https://tech.jnn.edu.in
:: -> app/build/outputs/apk/release/app-arm64-v8a-release.apk
::    app/build/outputs/apk/release/app-armeabi-v7a-release.apk
```

Why two commands: ABI splits switch on only when a task name contains both "assemble" and "Release". If `bundleRelease` runs in the same invocation it fails with "Multiple shrunk-resources files".

**Named copies in `app-builds/`.** The current practice (not enforced by code) is to copy outputs into the git-ignored `app-builds/` folder, named by version and server, for example:

| File pattern | Meaning |
|---|---|
| `JNN-v<ver>-<server>-arm64.apk` | Release APK for almost every phone |
| `JNN-v<ver>-<server>-32bit-old-phones.apk` | Release APK for old 32-bit phones |
| `JNN-v<ver>-<server>-DEBUG-test-app.apk` | Debug build |
| `JNN-v<ver>-tech.jnn.edu.in-PLAY-STORE.aab` | Play upload |
| `old-v<ver>/` | Previous versions |

`<server>` is `tech.jnn.edu.in` or `jnn.onrender.com`. Build the onrender variant with `-Pvexon.apiUrl=https://jnn.onrender.com` first, copy, then rebuild tech so `build/outputs` ends on the tech build.

### 4.3 iOS

`ios.yml` builds and tests only unsigned simulator builds. [mobile-ios/README.md](../mobile-ios/README.md) marks signing, provisioning and App Store validation as **not run**. There is no TestFlight or App Store upload process in the code: not confirmed from code. Version: `MARKETING_VERSION "1.0.0"`, `CURRENT_PROJECT_VERSION "1"` in [mobile-ios/project.yml](../mobile-ios/project.yml). iPhone push is not implemented on the server (no APNs sender).

### 4.4 Expo app (mobile/)

`cd mobile && eas build -p android --profile preview` (APK) or `--profile production` (app bundle). Set the real server in `EXPO_PUBLIC_API_URL` in [mobile/eas.json](../mobile/eas.json) first (it holds placeholders). Push needs FCM v1 credentials (`eas credentials`) and the server's `EXPO_ACCESS_TOKEN`. Version: `version '1.0.0'`, `versionCode 1` in [mobile/app.config.js](../mobile/app.config.js); `appVersionSource: local`.

### 4.5 Gate Scanner (Windows installer)

`cd gate-scanner && npm run dist` = `vite build && electron-builder --win --x64`. Output: `gate-scanner/release/JNN-Gate-Scanner-Setup-<version>.exe` (NSIS, per-machine). Version comes from `gate-scanner/package.json` (`1.0.0`). `npm run dist:dir` builds an unpacked folder for quick checks. To point a gate PC at another server, an administrator writes `%ProgramData%\JNN Gate Scanner\config.json`.

### 4.6 Version numbers at a glance

| Part | Where | Current |
|---|---|---|
| Root / server / client | `package.json` `version` | `1.0.0` (not used for releases) |
| Android Kotlin | `versionCode` / `versionName` | 7 / 1.0.6 |
| Expo | `app.config.js` | 1.0.0 / 1 |
| iOS | `project.yml` | 1.0.0 / 1 |
| Gate Scanner | `gate-scanner/package.json` | 1.0.0 |
| Terms / Privacy | `server/src/legal/registry.js` | see the legal chapter |

---

## 5. Operations runbook

### 5.1 Health and monitoring

- `GET /api/health` → `{"status":"ok","time":"…"}`. It stays reachable over plain HTTP so platform probes work. Point an uptime monitor at it. Note: it does not check the database.
- **SOC** (in-app error tracking): server errors are stored in MongoDB and shown in the IT support console. Settings: `SOC_CAPTURE_ENABLED`, `SOC_ENVIRONMENT`, `SOC_VERIFY_WINDOW_MS`, `SOC_DIAG_MAX_CONCURRENT`, `SOC_RUN_RATE_LIMIT` (see `server/.env.example`). Process and DB monitors attach at startup (`attachProcessMonitor`, `attachDbMonitor` in server.js). Background request metrics are flushed by `startMetricsFlusher`.
- **Security & Logs** (Admin) and the audit log record sign-ins, sessions, admin actions; audit entries expire after 180 days (TTL index, per README).
- **Push check:** `node scripts/check-fcm.mjs` in `server/`. Startup logs `[fcm] push enabled (Firebase project …)` or `[fcm] push disabled …`.
- **Android crashes:** Firebase Crashlytics (project configured in `google-services.json`).

### 5.2 Backups

The app does **not** back itself up. Use Atlas automated backups or a cron job such as:

```bash
mongodump --uri="$MONGO_URI" --gzip --archive=/backups/campus-$(date +%F).gz
```

Have the job write a JSON status file (`lastBackupAt`, `lastVerifiedAt`, `lastResult`) and set `BACKUP_STATUS_FILE` to it so the console shows backup health. Also back up: the secrets (especially `CHAT_ENCRYPTION_KEY`), `server/uploads/` and `server/private-uploads/` if you use disk storage, the Android upload keystore and its passwords, and the Firebase service-account file. Test a restore regularly.

### 5.3 Rotating secrets

| Secret | Effect |
|---|---|
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Everyone is signed out |
| `CHAT_ENCRYPTION_KEY` | Old messages unreadable unless the old key goes into `CHAT_ENCRYPTION_KEYS_OLD` |
| `PRIVATE_DOCUMENT_URL_SECRET`, `SKILL_WALLET_ASSET_URL_SECRET` | Outstanding signed file links expire |
| `TRACKER_WEBHOOK_SECRET` | Trackers must be reconfigured with the new value |
| `SMS_*`, `GROQ_API_KEY`, `CLOUDINARY_*`, `FCM_*`, `RESEND_API_KEY` | Update and restart; no user impact |

Generate a value: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. If a secret reaches git: rotate first, then purge history.

### 5.4 Server scripts and common admin tasks

All scripts read `server/.env` and use the database chosen by `DB_TARGET`. **Set it explicitly every time.**

| Command (from `server/`) | What it does | Writes data? |
|---|---|---|
| `npm run seed` (`src/seed/seed.js`) | Deletes 18 collections (users, clubs, events, attendance, gate passes, chats, sessions…) and loads demo data | **Wipes data** |
| `npm run seed:academic` | Adds demo academic data | Yes |
| `npm run seed:alumni` | Adds demo alumni users | Yes |
| `npm run migrate:academic` (`scripts/migrate-academic-year.mjs`) | Academic-year migration | Yes |
| `npm run migrate:break-periods [-- --apply]` (`scripts/fix-break-periods.mjs`) | Renumbers legacy break periods. Dry run unless `--apply`. Also runs automatically at startup | With `--apply` |
| `node scripts/migrate-private-documents.mjs --storage=db\|disk [--apply]` | Moves old gate-pass / OD / grievance files from public `/uploads` into private storage. `--storage` must match `SKILL_WALLET_PRIVATE_STORAGE` | With `--apply` |
| `SUPER_ADMIN_EMAIL=… SUPER_ADMIN_NAME=… SUPER_ADMIN_PASSWORD=… node scripts/create-console-account.mjs [--reset-password] [--force-change]` | The only way to create or re-key the IT support account | Yes |
| `node scripts/platform-mode.mjs [normal]` | Show or force the platform emergency mode (break-glass). Or set `PLATFORM_MODE_OVERRIDE=normal` | Yes (audited) |
| `node scripts/check-fcm.mjs` | Checks the FCM credentials; can send a test push | No |
| `node scripts/realtime-smoke.mjs` | Web ↔ Android chat round trip against a **running** server | Yes (test messages) |
| `node scripts/simulate-bus.mjs` | Synthetic GPS positions through the real tracker webhook. Refuses when `NODE_ENV=production` | Yes |
| `node scripts/generateProfilesPdf.js` | Generates a profiles PDF (root PDFs are git-ignored because they contain personal data) | No |
| `npm run ai:status \| ai:stop \| ai:resume` | AI Doubts emergency stop (`server/ai/aictl.mjs`) | Lock file |

**Seed guard.** [server/src/utils/seedGuard.js](../server/src/utils/seedGuard.js) makes `seed.js`, `academic.js` and `alumniUsers.js` refuse to run when `NODE_ENV=production`, `DB_TARGET=atlas`, or the URI points at Atlas (`mongodb+srv://` or `*.mongodb.net`). `ALLOW_SEED_IN_PROD=yes-i-am-sure` overrides it. **Never use the override on real data.**

### 5.5 What wipes data

| Action | What is lost |
|---|---|
| `npm run seed` | 18 collections in the connected database |
| Server tests | They `dropDatabase()` on the test DB, but refuse unless the DB name ends in `_test` ([server/tests/helpers.js](../server/tests/helpers.js)) |
| Render deploy or restart | Everything on local disk (`uploads/`, disk-stored private files). Use Cloudinary and `SKILL_WALLET_PRIVATE_STORAGE=db` (default in production) |
| Losing `CHAT_ENCRYPTION_KEY` | All chat history becomes unreadable |
| Model `syncIndexes()` at startup | Drops indexes not declared in schemas (not data) |

```mermaid
stateDiagram-v2
  [*] --> Asleep : 22 00 IST, no traffic 15 min
  Asleep --> Waking : keep-alive.yml curl ~05 32 IST
  Waking --> Running : cold start, up to ~60 s
  Running --> Running : self-ping every 14 min (05 30-22 00 IST)
  Running --> Deploying : push to main
  Deploying --> Running : build ok, health check ok
  Running --> Asleep : after 22 00 IST, idle
```

### 5.6 Common problems

| Symptom | Likely cause |
|---|---|
| Web loads but realtime (chat, live updates) never connects | `CLIENT_URL`/`APP_URL` do not match the real public URL |
| Every sign-in fails with 403 `HTTPS_REQUIRED` | Plain HTTP with `FORCE_HTTPS` on; or `TRUST_PROXY` wrong behind a proxy |
| Everybody locked out together / rate limits hit all users | `TRUST_PROXY` off behind a proxy, so all users share the proxy IP |
| Server refuses to start in production | A required secret is missing or still a `replace_with…` placeholder |
| Photos vanish after deploy | Cloudinary not configured on Render |
| `[db] … Atlas Network Access` | Your IP is not on the Atlas access list |
| `[fcm] FCM_SERVICE_ACCOUNT_FILE could not be read` | Wrong secret-file path |
| Android release build fails at `checkReleaseSigning` | `vexon.release.*` properties missing |

---

## 6. Testing strategy

| Suite | Location | Runner | Count | Database / needs | Command | In CI? |
|---|---|---|---|---|---|---|
| Server integration + security | `server/tests/*.test.js` | `node --test --test-concurrency=1` | 133 test files + 3 helpers (`helpers.js`, `announcement-fixtures.js`, `skill-wallet-fixtures.js`) | `TEST_MONGO_URI`, default `mongodb://127.0.0.1:27017/cmp_test`; must end in `_test` | `npm test --prefix server` (or `npm test` at root) | Yes |
| Web client unit | `client/tests/*.test.mjs` | `node --test` | 21 files | none | `npm test --prefix client` | No (only the build) |
| Gate Scanner | `gate-scanner/tests/*.test.mjs`, `*.test.cjs` | `node --test` | 4 test files + `tests/e2e/` helpers (`demo-server.mjs`, `driver.cjs`) | none | `cd gate-scanner && npm test` | No |
| Expo app | `mobile/tests/*.test.mjs` | `node --no-warnings --test` | 4 files | none | `cd mobile && npm test` | No |
| Android Kotlin unit | `mobile-kotlin/app/src/test/` | JUnit via Gradle | 18 files (95 tests on 29 Nov 2026 per `testing/REPORT.md`) | none | `gradlew.bat :app:testDebugUnitTest` | No |
| Android code checks | Gradle | Lint, detekt, ktlint (report only) | — | — | `:app:lintDebug`, `:app:detekt`, `:app:ktlintCheck` | No |
| iOS package | `mobile-ios/Packages/VEXONKit/Tests/` | `swift test` | 9 test files + `Support.swift` | none | `mobile-ios/Scripts/test-kit.sh` / `.ps1` | ios.yml |
| iOS app | `mobile-ios/VEXONTests/`, `VEXONUITests/` | `xcodebuild test` | 2 files | macOS | `mobile-ios/Scripts/test-app.sh` | ios.yml |
| Error-handling catalogue | `error_handling/` (**untracked**) | pytest + node | api, database, deployment pytest suites; 2 node tests | local MongoDB, `mongosh` for DB checks | `python error_handling/diagnostics/run_diagnostics.py --list`, `validate_catalog.py` | Referenced, but folder missing on GitHub |
| Realtime smoke | `server/scripts/realtime-smoke.mjs` | node | 1 | running server | `node server/scripts/realtime-smoke.mjs` | No |
| Bundle secret scan | `scripts/verify-bundle.mjs` | node | — | `client/dist` | `npm run verify:bundle` | Yes |

### 6.1 Server tests in detail

- [server/tests/helpers.js](../server/tests/helpers.js) sets `NODE_ENV=test`, forces `MONGO_URI` to `TEST_MONGO_URI` (default `cmp_test`), fills test JWT secrets, and blanks SMTP, SMS, Resend and OSRM so nothing leaves the machine. It refuses to run unless the DB name ends in `_test`, then drops that database.
- Tests run one file at a time (`--test-concurrency=1`) because they share one database.
- Run one file: `cd server && node --test tests/gate-scanner.test.js`.

**Known flaky conditions** (from `testing/REPORT.md`, 29 Nov 2026: 1,221 / 1,247 passed):

- 17 tests fail **on Sundays** (`attendance-od-leave`, `event-attendance-integration`, `defense-in-depth` L5.14) because they create a timetable slot for "today" and Sunday is not an allowed day.
- 9 sign-in tests fail when your local `server/.env` has Turnstile CAPTCHA keys. Run with `TURNSTILE_SITE_KEY=` and `TURNSTILE_SECRET=` cleared.

### 6.2 What to run before you push

1. `npm test --prefix server` (local MongoDB running).
2. `npm test --prefix client`, plus the suite of whichever app you touched.
3. `npm run build` then `npm run verify:bundle`.
4. For Kotlin changes: unit tests, then the debug and release builds (section 4.2).

---

## 7. Root-level files and local-only folders

### 7.1 Tracked root files

| File | Purpose |
|---|---|
| [package.json](../package.json) | Workspace helper scripts: `install:all`, `dev` (concurrently runs API + web), `build`, `start`, `test`, `seed`, `seed:academic`, `verify:bundle`, `mobile`. Dev dependency `concurrently`; dependency `mongodb` (its use from the root is not confirmed from code) |
| `package-lock.json` | Lock file for the root package |
| [README.md](../README.md) | Main project README: overview, setup, config, deployment, runbook, security, testing, API overview |
| [render.yaml](../render.yaml) | Render Blueprint (section 1.2) |
| [requirements.txt](../requirements.txt) | Human-readable dependency summary only; **not installable with pip**. It is out of date (for example it says Express ^4 and Mongoose ^8; `server/package.json` has Express ^5 and Mongoose ^9) |
| [run-android.bat](../run-android.bat) | Windows launcher: API (`npm run dev`), emulator AVD `Vexon`, waits for boot, `adb reverse` 8081 and 5000, rebuilds the Expo dev client if native deps changed (`mobile/scripts/native-build-check.js`), then starts Metro. For the **Expo** app, not Kotlin |
| [.gitignore](../.gitignore) | See 7.3 |
| [scripts/verify-bundle.mjs](../scripts/verify-bundle.mjs) | Fails if `client/dist` contains secret-like strings, values from `server/.env`, or `.map` files |
| [.github/workflows/](../.github/workflows/) | Five workflows (section 3) |

### 7.2 Untracked / local-only items at the root

| Item | What it is | Tracked? |
|---|---|---|
| `cluade.md` | Personal scratch note (a feature idea about one-day attendance). Misspelled name is intentional in `.gitignore` | Ignored |
| `PROMPT.MD` | A long (~900 lines) AI prompt used during development describing project goals | Ignored |
| `skills-lock.json` | Lock file for an AI coding-assistant skill (`security-audit`) | Ignored |
| `.claude/` | AI assistant settings | Ignored |
| `.vscode/settings.json` | Editor settings only | Ignored |
| `.idea/` | JetBrains / Android Studio project files | Ignored |
| `HOSTINGER_SETUP.pdf`, `Login_Security_Report.pdf` | Reference PDFs | Ignored by `/*.pdf` |
| `app-builds/` | Named Android build copies (section 4.2) | Ignored |
| `testing/REPORT.md` | Android test/lint report and to-do list (29 Nov 2026) | **Untracked but not ignored**: it appears in `git status` |
| `error_handling/` | Error catalogue, Python diagnostics, pytest suites, generated PDF | Ignored (but CI uses it) |
| `docs/` | Reference library (7.4) | Ignored ("removed from GitHub in d34bb3b") |
| `server/SECERT/` | Holds the Firebase service-account key file locally; the file is ignored by `*firebase-adminsdk*.json` | Contents ignored |
| `node_modules/`, `dist/` | Installed packages, build output | Ignored |

### 7.3 What `.gitignore` excludes and why

| Pattern | Why |
|---|---|
| `node_modules/`, `dist/`, `*.log`, `.DS_Store` | Generated files |
| `.env`, `.env.*`, `server/.env*` (except `*.env.example`) | Real secrets |
| `server/uploads/*` (keeps `.gitkeep`), `server/private-uploads/` | User uploads, private documents |
| `/*.pdf` | Root PDFs can contain personal data (reports, profile directories) |
| `*firebase-adminsdk*.json`, `*service-account*.json`, `mobile-kotlin/app/google-services.json` | Firebase credentials |
| `*.jks`, `*.keystore`, `*.pem`, `*.p12`, `*.p8`, `*.mobileprovision` | Signing keys and certificates |
| `server/ai/.emergency-stop.json` | Runtime state of the AI emergency stop |
| `.claude/`, `skills-lock.json`, `cluade.md`, `PROMPT.MD`, `.vscode/`, `.idea/` | Personal tools and notes |
| `error_handling/`, `docs/` (and several specific docs paths) | Kept local only |
| `app-builds/` | Large binary build copies |

### 7.4 The `docs/` reference library (local only)

Not in git. If you received the project folder, you may have it; if you cloned from GitHub, you will not. Its own index is `docs/README.md`.

| Folder | Contents |
|---|---|
| `01-user-manuals` | Bus tracking user manual (PDF) |
| `02-mobile-apps` | Android/iOS build and store release guide (PDF) |
| `03-server-setup` | 5 PDFs: VPS deployment, Hostinger Ubuntu 24 production setup, college server upgrade (tech.jnn.edu.in), GPS tracker webhook, AI Doubts server |
| `04-developer-handbook` | 11 handbook PDFs, `INDEX.md`, `PROJECT_STATUS.md`, sources in `src/`, Python builders |
| `05-technical-reference` | `CONSOLE.md`, `SOC.md`, `SKILL_WALLET.md`, `GATE_SCANNER.md`, `LEGAL_POLICIES.md`, `USER_CREATION_POLICY_ASSIGNMENT.md`, `chat-e2e.md`, `chat-e2e-vector.json` (read by web and Android tests: do not move) |
| `06-security-reports` | Security audits, QA reports, fix logs |
| `07-diagrams-and-screenshots` | Diagrams and screenshots |
| `08-demo-video` | Demo videos and render scripts |
| `09-pdf-generators` | Python generators for the PDFs |
| `10-legal` | Open-source licences, third-party package list |

> Several links in README.md point into `docs/`. They are broken on GitHub because `docs/` is not tracked.

---

## 8. Known gaps and inconsistencies

Found while writing this chapter. None were changed.

1. **CI uses untracked files.** `ci.yml` runs `error_handling/...` steps, but `error_handling/` is git-ignored. On GitHub these steps fail.
2. **README is out of date in places:** it says Node 18.18+ and "CI uses 20" (CI and `engines` use Node 24); it names a script `create-IT support.mjs` (the real file is `server/scripts/create-console-account.mjs`); it says the seed has "no production guard" (it does: `seedGuard.js`); its CI table does not list `ios.yml`.
3. **`requirements.txt` versions are stale** compared with `server/package.json` and `client/package.json`.
4. **Two production URLs.** `render.yaml`, `gradle.properties`, gate-scanner and keep-alive use `https://jnn.onrender.com`; Android release builds are made for `https://tech.jnn.edu.in`. Decide which is canonical before releases.
5. **No staging environment** is defined in code, though `zap-baseline.yml` expects one.
6. **`testing/` is neither tracked nor ignored.**
7. **CI does not run** client, gate-scanner, Expo or Kotlin tests. Run them yourself.
