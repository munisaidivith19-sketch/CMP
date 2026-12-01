# 16 · Known Issues, Risks and Out‑of‑Date Docs

> **Summary.** While writing this guide, every folder was read against the code. This chapter collects the problems found along the way, so the new developer knows them on day one.
> Nothing here has been fixed yet. Each item says where the problem is and what to do about it. Items marked *(unconfirmed)* were seen in the code but not tested against a running system.

**In this chapter**

1. [High priority](#1-high-priority)
2. [Medium priority](#2-medium-priority)
3. [Low priority / housekeeping](#3-low-priority--housekeeping)
4. [Where README.md is out of date](#4-where-readmemd-is-out-of-date)
5. [Things that surprise new developers](#5-things-that-surprise-new-developers)

---

## 1. High priority

| # | Issue | Where | Why it matters | Suggested fix |
|---|---|---|---|---|
| H1 | **CI runs scripts from a git‑ignored folder.** `ci.yml` calls scripts in `error_handling/`, but that folder is in `.gitignore`. | [.github/workflows/ci.yml](../.github/workflows/ci.yml), [.gitignore](../.gitignore) | Those steps fail on GitHub or a fresh clone. | Commit `error_handling/` (without reports/PDFs), or remove those steps from CI. |
| H2 | **Personal data is still in git history.** The file `CampusConnect_Profiles_Directory.pdf` was removed but never purged from history (the purge was requested in the security QA report). | git history | Anyone with repo access can recover student/staff details. | Purge with `git filter-repo`, force‑push, and ask every clone to re‑clone. **Coordinate with the owner first.** |
| H3 | **Secrets are missing from `render.yaml`.** `LOGIN_RSA_PRIVATE_KEY` is read by the server but is absent from both `render.yaml` and `.env.example`. `SKILL_WALLET_ASSET_URL_SECRET` and `TURNSTILE_*` are also absent from `render.yaml`. | [render.yaml](../render.yaml), [server/.env.example](../server/.env.example) | A fresh deploy may run without login‑payload encryption or captcha, or create a new secret on each restart. | Add the names (not values) to both files and document them. See [Chapter 13](13-security.md). |
| H4 | **iOS and Expo apps do not handle the first‑sign‑in Terms gate.** The server requires new chairman, AO, faculty, principal, dean and HOD accounts to accept the terms for management / staff before doing anything (`firstSignInTermsGate` in `middleware/platform.js`). Even `/auth/change-password` is blocked. | [server/src/middleware/platform.js](../server/src/middleware/platform.js), `mobile-ios/`, `mobile/` | Such users get `403 TERMS_ACCEPTANCE_REQUIRED` on iOS/Expo and are stuck. *(unconfirmed at runtime)* | Add a terms screen to those apps, or tell those users to sign in first on the web or Android. |
| H5 | **Two production URLs.** `jnn.onrender.com` is used by `render.yaml`, the keep‑alive, the Gate Scanner and `gradle.properties`. Android **release** builds use `tech.jnn.edu.in`. | [render.yaml](../render.yaml), [mobile-kotlin/app/build.gradle.kts](../mobile-kotlin/app/build.gradle.kts), [gate-scanner/package.json](../gate-scanner/package.json) | If the custom domain or the Render service changes, some apps silently break. | Pick one canonical URL, keep the other as a redirect, and write the choice down. |

## 2. Medium priority

| # | Issue | Where | Suggested fix |
|---|---|---|---|
| M1 | **iPhone has no lock‑screen push.** The app registers with APNs but never sends the token to the server (`backendSupportsAPNs = false`), and there is no Firebase SDK. | `mobile-ios/` ([Chapter 08](08-ios.md)) | Add APNs or Firebase push on the server and upload the token. |
| M2 | **The iOS app has never been compiled.** Its Release server URL is still the placeholder `https://vexon.example.edu`. | `mobile-ios/Config/Release.xcconfig` | Build on a Mac, fix compile errors, set the real URL. |
| M3 | **iOS CI can pass while tests fail.** The package‑test and app‑test steps use `continue-on-error`. | [.github/workflows/ios.yml](../.github/workflows/ios.yml) | Remove `continue-on-error` once the app compiles. |
| M4 | **Expo and Kotlin apps share the package ID `com.vexon.campus`.** | `mobile/app.config.js`, `mobile-kotlin/app/build.gradle.kts` | They cannot be installed side by side. Change the Expo ID if both must stay. |
| M5 | **Rate limits live in memory.** Only login lockouts are stored in MongoDB. | [server/src/middleware/rateLimit.js](../server/src/middleware/rateLimit.js) | Limits reset on restart and are per process. Use a shared store before running more than one instance. |
| M6 | **Background jobs run inside the web process.** | [server/src/server.js](../server/src/server.js) | Run only **one** server instance, or move jobs out first ([Chapter 01](01-architecture.md#5-server-start-up-and-background-jobs)). |
| M7 | **`render.yaml` sets `SMS_ALLOW_INSECURE_HTTP: "true"`.** | [render.yaml](../render.yaml) | Use HTTPS for the SMS gateway if it supports it, then set this to false. |
| M8 | **No certificate pinning in any client.** | all apps | Acceptable for now; consider it for the mobile apps. |
| M9 | **CSRF exemption on `/auth/login` with `Origin: null`** may not be handled. *(unconfirmed)* | [server/src/middleware/security.js](../server/src/middleware/security.js) | Review against audit lead 8 in [Chapter 13](13-security.md). |
| M10 | **Gate Scanner installers are not code‑signed.** | [gate-scanner/package.json](../gate-scanner/package.json) | Windows SmartScreen warns on install. Get a code‑signing certificate. |
| M11 | **Deploys drop old indexes.** `connectDB` runs `syncIndexes()`, which removes any index not declared in the models. | [server/src/config/db.js](../server/src/config/db.js) | Never add indexes by hand in Atlas; declare them in the model. |
| M12 | **Changing published legal text stops the server.** In production, start‑up fails if the text of a published Terms / Privacy version was edited. | [server/src/legal/registry.js](../server/src/legal/registry.js) | Add a new version instead of editing a published one. |

## 3. Low priority / housekeeping

| # | Issue | Where |
|---|---|---|
| L1 | `client/public/.well-known/security.txt` has a placeholder contact address. | [security.txt](../client/public/.well-known/security.txt) |
| L2 | The AI nginx config says the local AI timeout is 180 s, but `config.js` defaults to 300 s. | [server/ai/nginx-study-doubts.conf](../server/ai/nginx-study-doubts.conf), [server/ai/config.js](../server/ai/config.js) |
| L3 | Keep‑alive runs in two places (server timer **and** a GitHub Action). | [keepAlive.js](../server/src/utils/keepAlive.js), [keep-alive.yml](../.github/workflows/keep-alive.yml) |
| L4 | `requirements.txt` at the root has stale versions. | [requirements.txt](../requirements.txt) |
| L5 | Server tests: about 17 fail on Sundays and about 9 fail if real Turnstile keys are in the local `.env` (from `testing/REPORT.md`). | `server/tests/` |
| L6 | The whole `docs/` folder is git‑ignored, so the README's links into `docs/` do not work in a fresh clone. | [.gitignore](../.gitignore) |
| L7 | Demo passwords appear in seed files and `realtime-smoke.mjs`. The seeds refuse production/Atlas (`seedGuard.js`), but never reuse those passwords. | `server/src/seed/`, `server/scripts/` |
| L8 | `client/public/favicon.svg` is not referenced anywhere. | `client/public/` |
| L9 | `mobile-kotlin/README.md` is out of date. It says the FCM token is swapped for an Expo token, but the code sends the raw FCM token to `POST /api/devices`. It also describes an in‑app "Server" setting that no screen uses. `BuildConfig.EAS_PROJECT_ID` and `Api.registerPushToken` are unused. | [mobile-kotlin/README.md](../mobile-kotlin/README.md) |
| L10 | The Android app has no CI job and no instrumented (`androidTest`) tests, only 18 JVM unit tests. | `mobile-kotlin/app/src/test` |
| L11 | `run-android.bat` starts the **Expo** app in `mobile/`, not the Kotlin app, despite its name. | [run-android.bat](../run-android.bat) |
| L13 | **Socket events that don't match.** All 4 clients listen for `chat:messageDeleted`, but the server never sends it (`deleteMessage` always returns 403). The website listens for `alumni:job`, which is never sent. The server sends `chat:messagePinned` and `platform:state`, but no client listens. `alumni:chapter_post` goes to `chapter:` rooms that no socket can join. | [Chapter 05](05-sockets.md), [server/src/config/socket.js](../server/src/config/socket.js) |
| L12 | `mobile-kotlin/.editorconfig` and `mobile-kotlin/config/detekt/` are not committed yet, so other developers won't get the same code checks. | `mobile-kotlin/` |

## 4. Where README.md is out of date

| README says | The code actually says |
|---|---|
| Node 18.18+ (CI uses 20) | `engines: node 24.x` in `server/package.json`; CI uses Node 24 |
| React 18, Vite 7, Express 4, Mongoose 8 | React 19, Vite 8, Express 5, Mongoose 9 ([Chapter 02](02-tech-stack.md)) |
| IT support is created with `server/scripts/create-IT support.mjs` | The real file is `server/scripts/create-console-account.mjs` |
| "The seed script has no production guard" | `server/src/utils/seedGuard.js` refuses production, Atlas and `DB_TARGET=atlas` |
| CI table lists the workflows | It leaves out `ios.yml` |

## 5. Things that surprise new developers

- **On Windows, a stopped dev server can keep running.** An old `node` process can stay on port 5000 and still answer `/api/health`. Check the "listening" log line, not only the health check.
- **`DB_TARGET=atlas` in your `.env` means you are working on real data.**
- **Mobile requests skip CSRF.** The server treats a request as mobile only if it sends `X-Client-Platform: mobile` **and** has no `Sec-Fetch-Site` header.
- **The Gate Scanner uses its own session type** (`gate_desktop`, Security role only). That session can reach only `/gate-scanner/*`, `/auth/me` and the legal status routes.
- **Bus GPS from a phone goes over REST** (`POST /transport/trips/:tripId/locations` with an `X-Trip-Key` header), not over the socket.
- **The Gate Scanner imports a file from the website** (`client/src/utils/gateQr.js`).
- **The mobile AI features differ.** Only the website uses the local‑model "study doubts" assistant. Android and Expo use the Groq study assistant, and iOS uses neither.

Back to the **[index](README.md)**.
