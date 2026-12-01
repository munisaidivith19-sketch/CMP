# J.N.N Campus Connect · Developer Handover Guide

This guide explains **everything a new developer needs** to understand, run, change, debug, secure and deploy J.N.N Campus Connect (the VEXON campus platform). It was written by reading the actual source code in this repository, and it covers:

- the API server
- the website
- the Android (Kotlin), iOS (Swift) and Expo apps
- the Windows Gate Scanner
- the AI study assistant

> **New here? Start with [00 · Start Here](00-start-here.md).** It gets you running on day one and gives you a one‑week reading plan.

A combined PDF of the whole guide is in this folder: **[Campus-Connect-Developer-Guide.pdf](Campus-Connect-Developer-Guide.pdf)**.

---

## Chapters

| # | Chapter | What you will learn |
|---|---|---|
| 00 | [Start Here](00-start-here.md) | What the product is, the 7 parts, first‑day setup, glossary, safety rules |
| 01 | [Architecture](01-architecture.md) | Big‑picture diagrams, request lifecycle, sockets, background jobs, production layout |
| 02 | [Technology Stack](02-tech-stack.md) | Every technology, its version, where and why it is used |
| 03 | [Server](03-server.md) | Server start‑up, middleware, folders, all database models (ER diagrams), env variables, roles, tests |
| 04 | [API Reference](04-api-reference.md) | Every REST endpoint, who can call it, and which controller handles it |
| 05 | [Sockets](05-sockets.md) | Every Socket.io event, who sends it and who listens |
| 06 | [Website](06-website.md) | React app boot, routes, state, API calls, build |
| 07 | [Android App (Kotlin)](07-android-kotlin.md) | Screens, networking, push, build and signed release |
| 08 | [iOS App (Swift)](08-ios.md) | XcodeGen project, packages, screens, current status |
| 09 | [Expo App (React Native)](09-mobile-expo.md) | The original mobile app: routes, state, push, EAS builds |
| 10 | [Gate Scanner (Windows)](10-gate-scanner.md) | Electron app for security guards: scanning flow, packaging |
| 11 | [AI Study Assistant](11-ai-assistant.md) | Groq and local‑model assistants, guards, operations |
| 12 | [File Map](12-file-map.md) | Which file connects to which file, and the cross‑project links |
| 13 | [Security](13-security.md) | Auth, roles, input checks, secrets, audits, checklist |
| 14 | [Errors & Troubleshooting](14-errors-troubleshooting.md) | How errors flow, the most common errors, 18 fix‑it playbooks |
| 14a | [Error Catalog (appendix)](14a-error-catalog.md) | Every server error message with file and line, generated from code |
| 15 | [Deployment, Operations & Testing](15-deployment-operations-testing.md) | Render/VPS, CI/CD, releases, runbook, all test suites |
| 16 | [Known Issues & Risks](16-known-issues-and-risks.md) | Problems found while writing this guide, and where the README is out of date |

### Detailed file maps

[Server core](file-map/server-core.md) · [Server API](file-map/server-api.md) · [AI](file-map/server-ai.md) · [Website](file-map/client.md) · [Android](file-map/android-kotlin.md) · [iOS](file-map/ios.md) · [Expo](file-map/mobile-expo.md) · [Gate Scanner](file-map/gate-scanner.md) · [Root & CI](file-map/root-and-ci.md)

---

## The whole system on one page

```mermaid
flowchart LR
  subgraph Apps
    WEB["Website<br/>client/"]
    AND["Android<br/>mobile-kotlin/"]
    IOS["iOS<br/>mobile-ios/"]
    EXPO["Expo<br/>mobile/"]
    GATE["Gate Scanner<br/>gate-scanner/"]
  end
  subgraph Server["server/ (Node.js 24 + Express 5)"]
    REST["REST /api"]
    IO["Socket.io"]
    JOBS["Background jobs"]
    AI["server/ai"]
  end
  DB[("MongoDB Atlas")]
  EXT["Cloudinary · FCM · SMTP · SMS<br/>Groq / Ollama · OSRM · Turnstile"]
  WEB & AND & IOS & EXPO & GATE -->|HTTPS| REST
  WEB & AND & IOS & EXPO -->|WSS| IO
  REST & IO & JOBS --> DB
  REST --> AI
  REST --> EXT
```

## Where to find things fast

| I want to… | Go to |
|---|---|
| Run the project locally | [00 §4](00-start-here.md#4-your-first-day-run-it-locally) |
| Find which endpoint a screen calls | [04 API Reference](04-api-reference.md), then the app's chapter |
| Add a new endpoint | [04 API Reference](04-api-reference.md) (section "How to add a new endpoint") |
| Add a new database field or model | [03 Server](03-server.md) |
| Understand an error message | [14a Error Catalog](14a-error-catalog.md) |
| Fix "server won't start", CORS, sockets, push… | [14 Errors & Troubleshooting](14-errors-troubleshooting.md) |
| Release a new Android version | [07 Android](07-android-kotlin.md) and [15 Deployment](15-deployment-operations-testing.md) |
| Deploy the server | [15 Deployment](15-deployment-operations-testing.md) |
| Check what is risky before changing code | [13 Security](13-security.md) and [16 Known Issues](16-known-issues-and-risks.md) |

## About this guide

- **Accuracy.** Every chapter was written by reading the code as it was on 30 November 2026, including changes that were not yet committed. Where something could not be confirmed from the code, the text says **"Not confirmed from code"**.
- **No secrets.** The guide names environment variables and secret files but never includes their values.
- **Diagrams** are Mermaid code blocks. They render on GitHub, in VS Code (with a Mermaid preview extension) and in the PDF.
- **Links to code** are relative, so they work on GitHub and in VS Code.
- **Generated parts.** [14a Error Catalog](14a-error-catalog.md) is generated by the scripts in [tools/error-catalog/](tools/error-catalog/). Re‑run them after big changes (see Chapter 14, section 3.3).
- **Keep it up to date.** When you change a feature, update the matching chapter in the same pull request.
