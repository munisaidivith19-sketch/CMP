# 02 · Technology Stack

> **Summary.** This chapter lists every main technology, which part of the project uses it, and why.
> Versions come from the package files in the repo (`package.json`, `libs.versions.toml`, `project.yml`) as of this guide.
> **Note:** the main [README.md](../README.md) still lists some older versions (React 18, Express 4, Mongoose 8, Node 18). The package files below are the source of truth.

**In this chapter**

1. [Stack at a glance](#1-stack-at-a-glance)
2. [Server](#2-server-server)
3. [Website](#3-website-client)
4. [Android app](#4-android-app-mobile-kotlin)
5. [iOS app](#5-ios-app-mobile-ios)
6. [Expo app](#6-expo-app-mobile)
7. [Gate Scanner](#7-gate-scanner-gate-scanner)
8. [Infrastructure, external services and tooling](#8-infrastructure-external-services-and-tooling)
9. [Where each technology is used (matrix)](#9-where-each-technology-is-used)

---

## 1. Stack at a glance

```mermaid
flowchart TB
  subgraph FE["Front ends"]
    direction LR
    W["Website<br/>React 19 · Vite 8 · Redux Toolkit · Tailwind 4"]
    K["Android<br/>Kotlin 2.2 · Jetpack Compose · OkHttp"]
    I["iOS<br/>Swift · SwiftUI · iOS 17+"]
    E["Expo<br/>React Native 0.86 · Expo 57"]
    G["Gate Scanner<br/>Electron 44 · React 18 · Vite 5"]
  end
  subgraph BE["Back end"]
    N["Node.js 24 · Express 5 · Socket.io 4 · Mongoose 9"]
  end
  subgraph DATA["Data"]
    M[("MongoDB 6+/7 · Atlas")]
  end
  subgraph EXT["Services"]
    X["Cloudinary · Firebase FCM / Crashlytics · SMTP / Resend<br/>SMS gateway · Groq / Ollama · OSRM · Turnstile"]
  end
  subgraph OPS["Hosting & CI"]
    O["Render · GitHub Actions · gitleaks · OWASP ZAP"]
  end
  FE --> BE --> DATA
  BE --> EXT
  OPS -.-> BE
```

## 2. Server (`server/`)

Source: [server/package.json](../server/package.json). JavaScript **ES modules** (`"type": "module"`), Node **24.x**.

| Package | Version | What it does here |
|---|---|---|
| express | ^5.3 | HTTP server and routing |
| mongoose | ^9.12 | MongoDB models, validation, queries |
| socket.io | ^4.8 | Live events and chat |
| jsonwebtoken | ^9 | Access tokens (JWT) |
| bcryptjs | ^3 | Password hashing |
| helmet | ^8 | Security headers (CSP, HSTS, …) |
| cors | ^2.8 | Cross‑origin rules for non‑same‑origin clients |
| cookie-parser | ^1.4 | Reads refresh / CSRF cookies |
| compression | ^1.7 | Gzip responses |
| express-rate-limit | ^8 | Rate limiting per route group |
| express-mongo-sanitize | ^2.2 | Removes `$` / `.` operators from input (NoSQL injection) |
| express-validator | ^7.2 | Request validation rules |
| multer | ^2.5 | File uploads |
| file-type | ^22 | Checks real file type from the bytes, not the name |
| sharp | ^0.35 | Image resizing / re‑encoding |
| cloudinary | ^2.5 | Cloud file storage (optional) |
| nodemailer | ^10 | Email (password reset, security alerts) |
| qrcode | ^1.5 | Gate‑pass QR codes |
| unpdf | ^2.2 | Reads text from PDFs (study materials, certificates) |
| groq-sdk | ^1.6 | AI study assistant (cloud model) |
| morgan | ^1.10 | Request logging |
| dotenv | ^18 | Loads `server/.env` |
| nodemon (dev) | ^3.1 | Auto‑restart in development |
| socket.io-client (dev) | ^4.8 | Used by socket tests |

Testing uses Node's **built‑in test runner** (`node --test`), not Jest or Mocha.

## 3. Website (`client/`)

Source: [client/package.json](../client/package.json).

| Package | Version | What it does here |
|---|---|---|
| react, react-dom | ^19.3 | UI library |
| vite + @vitejs/plugin-react | ^8.3 / ^6.3 | Dev server and production build |
| @reduxjs/toolkit, react-redux | ^2.3 / ^9.1 | App state; **RTK Query** for all API calls ([services/api.js](../client/src/services/api.js)) |
| react-router-dom | ^7.18 | Page routing |
| tailwindcss + @tailwindcss/vite | ^4.3 | Styling |
| react-hook-form | ^7.53 | Forms |
| recharts | ^3.11 | Charts on dashboards |
| maplibre-gl | ^6.19 | Bus‑tracking and campus maps |
| jsqr | ^1.4 | Reads QR codes from the camera in the browser |
| socket.io-client | ^4.8 | Live events |
| react-hot-toast | ^2.4 | Pop‑up messages |
| lucide-react | ^1.77 | Icons |
| date-fns | ^4.1 | Date formatting |
| @fontsource-variable/plus-jakarta-sans | ^5.1 | Font (self‑hosted, no Google call) |

## 4. Android app (`mobile-kotlin/`)

Source: [gradle/libs.versions.toml](../mobile-kotlin/gradle/libs.versions.toml).

| Library | Version | What it does here |
|---|---|---|
| Android Gradle Plugin | 8.12.0 | Build system |
| Kotlin | 2.2.21 | Language |
| Jetpack Compose (BoM) | 2025.10.01 | UI (Material 3, icons) |
| AndroidX core / activity / lifecycle / splashscreen | 1.17 / 1.11 / 2.9.4 / 1.0.1 | App basics |
| kotlinx-coroutines | 1.10.2 | Background work |
| kotlinx-serialization-json | 1.9.0 | JSON parsing |
| OkHttp | 4.12.0 | HTTP client |
| socket.io-client (Java) | 2.1.2 | Live events |
| Coil 3 | 3.3.0 | Image loading |
| CameraX + ML Kit Barcode | 1.5.1 / 17.3.0 | QR scanning (gate passes, fast gate scan) |
| Play Services Location | 21.3.0 | GPS (gate‑pass return check, staff bus GPS) |
| MapLibre Android | 13.6.1 | Maps |
| Firebase BoM (Messaging, Crashlytics, Analytics) | 34.19.0 | Push notifications and crash reports |
| detekt / ktlint | 1.23.8 / 1.8.0 | Code checks (report only) |
| JUnit | 4.13.2 | Unit tests |

## 5. iOS app (`mobile-ios/`)

Source: [project.yml](../mobile-ios/project.yml).

| Item | Value | Notes |
|---|---|---|
| Project generator | XcodeGen | `VEXON.xcodeproj` is **not** committed; generate it from `project.yml` |
| Minimum iOS | 17.0 | |
| Swift | 5.10 language mode, strict concurrency `complete` | |
| UI | SwiftUI | |
| Local package | `VEXONKit` ([Packages/](../mobile-ios/Packages/)) | Shared app logic (networking, models) |
| MapLibre Native | from 6.8.0 | Maps |
| Socket.IO‑Client‑Swift | from 16.1.1 | Live events |
| Status | **Not production‑ready**, see [Chapter 08](08-ios.md) | |

## 6. Expo app (`mobile/`)

Source: [mobile/package.json](../mobile/package.json).

| Package | Version | What it does here |
|---|---|---|
| expo | ~57.0 | Managed React Native platform |
| react-native / react | 0.86.3 / 19.2.3 | UI |
| expo-router | ~57.0 | File‑based navigation (`src/app`) |
| expo-secure-store | ~57.0 | Stores tokens securely |
| expo-notifications | ~57.0 | Push notifications |
| expo-camera, expo-location, expo-image-picker, expo-file-system, expo-sharing | ~57.0 | Device features |
| @reduxjs/toolkit, react-redux | ^2.12 / ^9.3 | State |
| socket.io-client | ^4.8 | Live events |
| react-hook-form, date-fns, lucide-react-native, react-native-svg | – | Forms, dates, icons |
| EAS (`eas.json`) | – | Cloud builds |

## 7. Gate Scanner (`gate-scanner/`)

Source: [gate-scanner/package.json](../gate-scanner/package.json).

| Package | Version | What it does here |
|---|---|---|
| electron | 44.5.1 | Desktop shell (main process in [electron/main.cjs](../gate-scanner/electron/main.cjs)) |
| electron-builder | 26.17.0 | Windows NSIS installer (`npm run dist`) |
| react / react-dom | 18.3.1 | Renderer UI |
| vite | 5.4.21 | Renderer build |
| tailwindcss | 3.4.15 | Styling (v3, unlike the website's v4) |
| lucide-react | 0.460.0 | Icons |
| Production API | `https://jnn.onrender.com` | Set in `package.json → gateScanner.productionApiUrl` |

## 8. Infrastructure, external services and tooling

| Service / tool | Used by | Purpose | Required? | Config (names only) |
|---|---|---|---|---|
| **MongoDB Atlas** | Server | Production database | Yes | `MONGO_URI_ATLAS`, `DB_TARGET` |
| **MongoDB Community** | Server (dev / tests) | Local database, test DB `cmp_test` | Dev only | `MONGO_URI` |
| **Render** | Server + website | Hosting ([render.yaml](../render.yaml)) | Current production | Render dashboard env vars + secret files |
| **Cloudinary** | Server | File and image storage | Optional (falls back to `server/uploads`) | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| **Firebase Cloud Messaging** | Server → Android/iOS | Push notifications | Optional | `FCM_SERVICE_ACCOUNT_FILE` or `FCM_SERVICE_ACCOUNT` |
| **Firebase Crashlytics** | Android | Crash reports | Optional | `google-services.json` (not in git) |
| **Expo push** | Server → Expo app | Push for the Expo app | Optional | `EXPO_ACCESS_TOKEN` |
| **SMTP / Resend** | Server | Email (resets, alerts) | Optional | `SMTP_*`, `RESEND_API_KEY`, `SECURITY_ALERT_*` |
| **College SMS gateway** | Server | Parent OTP, exit SMS | Optional | `SMS_*`, `OTP_PROVIDER`, `OTP_SMS_ENABLED` |
| **Groq** | Server AI | Cloud AI model | Optional | `GROQ_API_KEY`, `GROQ_MODEL` |
| **Ollama (local AI server)** | Server AI | Self‑hosted model ([Modelfile](../server/ai/Modelfile), [install.sh](../server/ai/install.sh)) | Optional | see [Chapter 11](11-ai-assistant.md) |
| **OSRM** | Server (transport) | Road distances for bus routes | Optional | see [Chapter 03](03-server.md) |
| **Cloudflare Turnstile** | Server + website | Login captcha | Recommended in production | see [Chapter 13](13-security.md) |
| **GitHub Actions** | Repo | CI: tests, npm audit, iOS build, keep‑alive, gitleaks, ZAP | Yes | [.github/workflows/](../.github/workflows/) |
| **gitleaks** | CI | Stops committed secrets | Yes | [secret-scan.yml](../.github/workflows/secret-scan.yml) |
| **OWASP ZAP** | CI (weekly) | Web security baseline scan | Yes | [zap-baseline.yml](../.github/workflows/zap-baseline.yml) |
| **Python 3 + pytest** | `error_handling/` (untracked) | Error‑catalogue checks and PDF | Dev only | [Chapter 14](14-errors-troubleshooting.md) |

The complete list of server environment variables is in [Chapter 03](03-server.md).

## 9. Where each technology is used

| Technology | Server | Website | Android | iOS | Expo | Gate Scanner |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| JavaScript (ESM) | ✅ | ✅ | | | ✅ | ✅ |
| Kotlin | | | ✅ | | | |
| Swift | | | | ✅ | | |
| React | | ✅ (19) | | | ✅ (RN) | ✅ (18) |
| Redux Toolkit | | ✅ | | | ✅ | |
| Tailwind CSS | | ✅ (v4) | | | | ✅ (v3) |
| Socket.io | ✅ server | ✅ | ✅ | ✅ | ✅ | – (REST only) |
| MapLibre maps | | ✅ | ✅ | ✅ | | |
| QR codes | ✅ generate | ✅ scan (jsQR) | ✅ scan (ML Kit) | see [Ch. 08](08-ios.md) | ✅ (expo-camera) | ✅ USB/Bluetooth scanner (keyboard‑style or COM port), no camera |
| Push notifications | ✅ send | | ✅ FCM | ⚠️ registers with APNs but never uploads the token, so no lock‑screen push yet | ✅ Expo | |
| MongoDB / Mongoose | ✅ | | | | | |
| Electron | | | | | | ✅ |
| Node test runner | ✅ | ✅ | | | ✅ | ✅ |

Next: **[03 · Server →](03-server.md)**
