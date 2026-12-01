# 00 · Start Here

> **Who this is for:** a developer who is taking over J.N.N Campus Connect and has never seen the code before.
> Read this chapter first. It tells you what the product is, how the pieces fit together, how to get it running on your machine on day one, and where to look next.

**In this chapter**

1. [What the product is](#1-what-the-product-is)
2. [The seven parts of the project](#2-the-seven-parts-of-the-project)
3. [The one rule to remember](#3-the-one-rule-to-remember)
4. [Your first day: run it locally](#4-your-first-day-run-it-locally)
5. [Your first week: reading plan](#5-your-first-week-reading-plan)
6. [Glossary](#6-glossary)
7. [Safety rules before you change anything](#7-safety-rules-before-you-change-anything)

---

## 1. What the product is

**J.N.N Campus Connect** (built by the **VEXON** team, so you will see both names in the code) is a campus management platform for one college. Students, faculty, heads of department, the principal, administrators, security guards, transport staff, wardens and alumni all use it.

It handles:

- **Academics** – timetables, student attendance, faculty attendance, exams, study materials, OD/leave requests.
- **Campus safety** – digital gate passes with parent OTP and single‑use QR codes, SOS alerts, complaints, lost & found.
- **Communication** – announcements, clubs, events, discussion forum, private and group chat, push notifications.
- **Transport** – live college bus tracking on a map.
- **Growth** – achievements, Skill Wallet (projects and certificates), Innovation Gallery, alumni network, an AI study assistant.
- **Administration** – user management, admin policies, Security & Logs, audit trail, analytics, SOC monitoring.

## 2. The seven parts of the project

```mermaid
flowchart TB
  subgraph Clients["Apps people use"]
    WEB["Website<br/>client/ (React)"]
    AND["Android app<br/>mobile-kotlin/ (Kotlin)"]
    IOS["iPhone app<br/>mobile-ios/ (Swift)"]
    EXPO["Older mobile app<br/>mobile/ (React Native, Expo)"]
    GATE["Gate Scanner PC app<br/>gate-scanner/ (Electron)"]
  end
  subgraph Backend["Backend"]
    API["API server<br/>server/ (Node.js + Express + Socket.io)"]
    AI["AI study assistant<br/>server/ai/"]
  end
  DB[("MongoDB<br/>(Atlas in production)")]
  WEB --> API
  AND --> API
  IOS --> API
  EXPO --> API
  GATE --> API
  API --> AI
  API --> DB
```

| # | Part | Folder | Language / framework | Status | Chapter |
|---|---|---|---|---|---|
| 1 | API server | [server/](../server/) | Node.js 24, Express 5, Mongoose 9, Socket.io 4 | Production | [03](03-server.md), [04](04-api-reference.md), [05](05-sockets.md) |
| 2 | Website | [client/](../client/) | React 19, Vite 8, Redux Toolkit, Tailwind 4 | Production (served by the API server) | [06](06-website.md) |
| 3 | Android app | [mobile-kotlin/](../mobile-kotlin/) | Kotlin 2.2, Jetpack Compose | Production | [07](07-android-kotlin.md) |
| 4 | iPhone app | [mobile-ios/](../mobile-ios/) | Swift, SwiftUI, iOS 17+ | Not production‑ready yet | [08](08-ios.md) |
| 5 | Older mobile app | [mobile/](../mobile/) | React Native 0.86, Expo SDK 57 | Original Android client; the Kotlin app replaces it | [09](09-mobile-expo.md) |
| 6 | Gate Scanner | [gate-scanner/](../gate-scanner/) | Electron 44, React 18, Vite 5 | Production (security staff only) | [10](10-gate-scanner.md) |
| 7 | AI study assistant | [server/ai/](../server/ai/) | Node.js, local model (Ollama) / Groq | Optional module | [11](11-ai-assistant.md) |

There are also helper folders that are **not tracked by git** (they exist only on the original developer's machine): `docs/` (PDF manuals, security reports, diagrams), `error_handling/` (Python error catalogue), `testing/`, and `app-builds/` (built APK/AAB files). See [Chapter 15](15-deployment-operations-testing.md).

## 3. The one rule to remember

> **The server decides everything.** Every app is only a screen on top of the same API.
> If an app hides a button, that is only cosmetic. Every permission check that matters happens in `server/`.

This means:

- To change **what someone is allowed to do**, change the server.
- To change **how something looks**, change the app(s). Usually you must change the website **and** the Android app (and the iOS / Expo apps if they have the feature).
- Reads and writes go over **REST (HTTPS)**. **Socket.io** only sends "something changed" signals and chat messages.

## 4. Your first day: run it locally

### 4.1 Install the tools

| Tool | Version | Needed for |
|---|---|---|
| Node.js | 24.x (see `engines` in [server/package.json](../server/package.json)) | Server, website, gate scanner, Expo app |
| MongoDB Community Server | 6.0+ (CI uses 7) | Local database |
| Git | any recent | Source control |
| JDK 17 + Android SDK + Android Studio | latest stable | Android app |
| Xcode 16 + XcodeGen (Mac only) | – | iPhone app |
| Python 3 | 3.10+ | Only for `error_handling/` checks |

### 4.2 Start the server and website

```bash
# 1. Install dependencies (root, server, client)
npm run install:all

# 2. Create the server settings file from the example
copy server\.env.example server\.env      # Windows
#   cp server/.env.example server/.env    # macOS / Linux
#   Open server/.env and make sure DB_TARGET=local

# 3. (Optional) Load demo data — THIS WIPES THE DATABASE IT POINTS AT
npm run seed

# 4. Start API (http://localhost:5000) and website (http://localhost:5173) together
npm run dev
```

> ⚠️ **`DB_TARGET` decides which database you touch.** `server/.env` can contain both a local connection string (`MONGO_URI`) and the real Atlas one (`MONGO_URI_ATLAS`). If `DB_TARGET=atlas`, everything you run — including `npm run seed` — hits the **real production data**. Always check this line first.

### 4.3 Check that it works

- Open <http://localhost:5000/api/health> (or the health route listed in [Chapter 04](04-api-reference.md)) – you should get a JSON "ok".
- Open <http://localhost:5173> – you should see the login page.
- On Windows, if the server says the port is already in use, an old `node` process is still running on port 5000. Stop it (Task Manager or `Get-NetTCPConnection -LocalPort 5000`) and start again. See [Chapter 14](14-errors-troubleshooting.md).

### 4.4 Run the mobile and desktop apps

| App | Quick start | Details |
|---|---|---|
| Android | Open `mobile-kotlin/` in Android Studio, run the `debug` variant | [Chapter 07](07-android-kotlin.md) |
| iPhone | On a Mac: `cd mobile-ios && xcodegen generate`, open `VEXON.xcodeproj` | [Chapter 08](08-ios.md) |
| Expo app | `npm run mobile` (runs `expo start` in `mobile/`) | [Chapter 09](09-mobile-expo.md) |
| Gate Scanner | `cd gate-scanner && npm install && npm run dev` | [Chapter 10](10-gate-scanner.md) |

## 5. Your first week: reading plan

| Day | Read | Do |
|---|---|---|
| 1 | This chapter, [01 Architecture](01-architecture.md), [02 Tech stack](02-tech-stack.md) | Run server + website locally |
| 2 | [03 Server](03-server.md), [13 Security](13-security.md) | Follow one request through the code with breakpoints |
| 3 | [04 API reference](04-api-reference.md), [05 Sockets](05-sockets.md) | Call a few endpoints with a REST client |
| 4 | [06 Website](06-website.md) | Make a tiny UI change and see it hot‑reload |
| 5 | [07 Android](07-android-kotlin.md) (and [08 iOS](08-ios.md) / [09 Expo](09-mobile-expo.md) if relevant) | Build and run the debug Android app against your local server |
| 6 | [14 Errors & troubleshooting](14-errors-troubleshooting.md), [15 Deployment](15-deployment-operations-testing.md) | Run `npm test` and read a failing‑test output |
| 7 | [12 File map](12-file-map.md) | Find the files for one feature end‑to‑end (UI → API → model) |

## 6. Glossary

| Term | Meaning in this project |
|---|---|
| **API** | The server's HTTP endpoints under `/api/...`. All apps call them. |
| **REST** | Style of API where each URL is a resource and the HTTP method (GET, POST, PATCH, DELETE) is the action. |
| **Socket.io / socket** | A live two‑way connection between an app and the server. Used for chat, typing indicators and "data changed, please refresh" signals. |
| **JWT (access token)** | A short‑lived signed token (about 15 minutes) that proves who you are on every request. |
| **Refresh token** | A longer‑lived, per‑device token used to get a new access token without logging in again. It rotates (changes) each time it is used. |
| **CSRF** | Cross‑Site Request Forgery. A browser attack; the server has protection for cookie‑based requests from the website. |
| **RBAC / role** | Role‑Based Access Control. Every user has a role (`student`, `faculty`, `hod`, `admin`, `security`, …) that limits what they can do. Roles are listed in [server/src/constants.js](../server/src/constants.js). |
| **Admin policy** | Extra fine‑grained permissions for admins. Deny by default: an admin can only use the modules ticked in their policy. |
| **IT support / super admin** | The highest account. It can only be created with a server script, never through the API. |
| **HOD** | Head of Department. |
| **OD** | "On Duty" – an approved absence for college work. |
| **Gate pass** | Digital permission for a student to leave campus. Flow: request → approval → parent OTP → QR code → scanned at the gate on exit and return. |
| **Gate Scanner** | The Windows desktop app the security guards use to scan gate‑pass QR codes. |
| **Skill Wallet** | A student portfolio of projects and certificates, with private files served by signed URLs. |
| **SOC** | Security Operations Centre. Here it means the built‑in monitoring of errors, suspicious logins and system health. |
| **Mongoose model** | A JavaScript class that describes one MongoDB collection (fields, validation, indexes). Lives in [server/src/models/](../server/src/models/). |
| **Controller** | Server function that handles one endpoint: reads the request, uses models/services, sends the response. |
| **Middleware** | A function that runs before the controller (auth check, rate limit, validation…). |
| **Service** | Server code with business logic shared between controllers (PDF generation, push, attendance calculations…). |
| **FCM** | Firebase Cloud Messaging – Google's push notification service, used for Android (and iOS through Firebase if configured). |
| **Atlas** | MongoDB's cloud‑hosted database. Production uses it. |
| **Render** | The cloud host that runs the production server (see [render.yaml](../render.yaml)). |
| **Cloudinary** | Cloud storage for uploaded images and files (optional; local disk is the fallback). |
| **Turnstile** | Cloudflare's CAPTCHA, used to protect login. |
| **Groq / Ollama** | AI model providers for the study assistant: Groq is a cloud API; Ollama runs a model on a local server. |
| **XcodeGen** | A tool that creates the Xcode project file from `mobile-ios/project.yml`. |
| **AAB / APK** | Android App Bundle (uploaded to Play Store) / Android Package (installable file). |
| **EAS** | Expo Application Services – Expo's cloud build service. |
| **Electron** | A framework for desktop apps built with web technology (used by the Gate Scanner). |

## 7. Safety rules before you change anything

1. **Check `DB_TARGET`** before running the server, seeds or scripts. Never run `npm run seed` against production.
2. **Never commit secrets.** `.env` files, `google-services.json`, Firebase admin keys, the Android keystore and its passwords stay out of git. The CI secret scan will fail if you commit one.
3. **Change the server first** for any permission or data change, then update every app that uses the feature.
4. **Run the tests** (`npm test` at the root runs the server tests) before you push.
5. **Never regenerate the Android upload keystore.** If it is lost, Play Store updates are blocked. See [Chapter 07](07-android-kotlin.md) and [Chapter 13](13-security.md).
6. **Do not push to `main` without review.** CI runs tests, secret scanning and security scans on every push.

Next: **[01 · Architecture →](01-architecture.md)**
