# 12 · File Map: Which File Connects to Which

> **Summary.** This chapter is the index for the detailed file maps. Every tracked source file in the project is listed in one of the files below, with a one‑line purpose, the local files it **uses**, and the files that **use it**.
> For JavaScript, the links come from a scan of the real `import` / `require` statements. For Kotlin and Swift, they come from package and type usage, so treat them as best‑effort.

**In this chapter**

1. [How to read a file map](#1-how-to-read-a-file-map)
2. [The file maps](#2-the-file-maps)
3. [Cross‑project links (files that connect two parts)](#3-cross-project-links)
4. [How to trace a feature end to end](#4-how-to-trace-a-feature-end-to-end)
5. [How to regenerate the import graph](#5-how-to-regenerate-the-import-graph)

---

## 1. How to read a file map

Each file map is a set of tables, one per folder:

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| `app.js` | Builds the Express app: middleware, routes, static site | `config/env.js`, `middleware/*`, `routes/index.js`, … | `server.js`, several tests |

- **Uses** = files this file imports. If you change one of those, this file may break.
- **Used by** = files that import this file. If you change **this** file, check every file in this column.
- A file with an empty **Used by** column is usually an entry point (for example `server.js`, `main.jsx`, a screen registered by the router) or a test.

## 2. The file maps

| Area | File map | Files | Chapter |
|---|---|---|---|
| Server core (config, middleware, models, services, utils, seeds, scripts, tests) | [file-map/server-core.md](file-map/server-core.md) | server/ minus routes, controllers, ai | [03](03-server.md) |
| Server API (routes, controllers) | [file-map/server-api.md](file-map/server-api.md) | server/src/routes, server/src/controllers | [04](04-api-reference.md) |
| AI assistant | [file-map/server-ai.md](file-map/server-ai.md) | server/ai | [11](11-ai-assistant.md) |
| Website | [file-map/client.md](file-map/client.md) | client/ | [06](06-website.md) |
| Android app | [file-map/android-kotlin.md](file-map/android-kotlin.md) | mobile-kotlin/ | [07](07-android-kotlin.md) |
| iOS app | [file-map/ios.md](file-map/ios.md) | mobile-ios/ | [08](08-ios.md) |
| Expo app | [file-map/mobile-expo.md](file-map/mobile-expo.md) | mobile/ | [09](09-mobile-expo.md) |
| Gate Scanner | [file-map/gate-scanner.md](file-map/gate-scanner.md) | gate-scanner/ | [10](10-gate-scanner.md) |
| Root files, scripts, CI | [file-map/root-and-ci.md](file-map/root-and-ci.md) | repo root, scripts/, .github/ | [15](15-deployment-operations-testing.md) |

## 3. Cross‑project links

Most parts of the project never import each other's code. They talk only through the API. These are the exceptions, and they are the places where a change in one folder can silently break another:

| File | Used by (other part) | What to watch out for |
|---|---|---|
| [client/src/utils/gateQr.js](../client/src/utils/gateQr.js) | Gate Scanner [src/lib/payload.js](../gate-scanner/src/lib/payload.js) | Changing the QR prefixes changes what the scanner accepts. Rebuild the scanner too. |
| [client/public/pdf-logo.png](../client/public/pdf-logo.png) | Server `utils/pdf.js`, `utils/docx.js` | Deleting or renaming it breaks PDF/Word exports. |
| [server/src/policies.js](../server/src/policies.js), `server/src/constants/adminModules.js` | Website test `client/tests/adminPolicyCheckboxes.test.mjs` | Admin policy changes must keep the website checkboxes in sync. |
| [server/src/constants.js](../server/src/constants.js) (roles) | Copied by hand into `client/src/utils/constants.js`, Kotlin, Swift and Expo role lists | Adding a role means updating **every** client by hand. |
| [server/ai/router.js](../server/ai/router.js) | Mounted by [server/src/app.js](../server/src/app.js) | Reuses `server/src/services/ai/*`. |
| `client/dist` (build output) | Served by [server/src/app.js](../server/src/app.js) | Production website = whatever was last built. |
| Socket event names in [server/src/config/socket.js](../server/src/config/socket.js) and the controllers | Every client's socket code | Renaming an event silently stops live updates. See [Chapter 05](05-sockets.md). |
| JSON response shapes from controllers | Every client's models (RTK Query, Kotlin `@Serializable`, Swift `Codable`, Expo) | Removing or renaming a field can crash the mobile apps. Search every client folder for the field name. |

```mermaid
flowchart LR
  GQ["client/src/utils/gateQr.js"] --> GS["gate-scanner/src/lib/payload.js"]
  LOGO["client/public/pdf-logo.png"] --> PDF["server/src/utils/pdf.js + docx.js"]
  POL["server/src/policies.js"] --> CT["client/tests/adminPolicyCheckboxes.test.mjs"]
  AIR["server/ai/router.js"] --> APP["server/src/app.js"]
  DIST["client/dist"] --> APP
  CONST["server/src/constants.js (roles)"] -.->|"copied by hand"| CC["client/src/utils/constants.js"]
  CONST -.->|"copied by hand"| MOB["Kotlin / Swift / Expo role lists"]
```

## 4. How to trace a feature end to end

Example: **"Gate pass"**.

```mermaid
flowchart LR
  P["Website page<br/>client/src/pages/... (see file-map/client.md)"] --> S["RTK Query endpoint<br/>client/src/services/api.js"]
  K["Android screen<br/>screens/GatePass.kt"] --> KA["core/Api.kt"]
  S --> R["Route<br/>server/src/routes/index.js (/gate-pass...)"]
  KA --> R
  R --> C["Controller<br/>gatePassController.js"]
  C --> SV["Services<br/>gatePassCodeQueue.js, gatePassReturn.js"]
  C --> M["Model<br/>models/GatePass*.js"]
  C --> IO["Socket signal<br/>gatepass:updated"]
```

Steps you can repeat for any feature:

1. Find the route: search [server/src/routes/index.js](../server/src/routes/index.js) for the URL (or check [Chapter 04](04-api-reference.md)).
2. Open the controller function named in the route.
3. In [file-map/server-core.md](file-map/server-core.md), look up the models and services it uses.
4. Search each client folder for the URL path to find the screens that call it.
5. Search for the socket event name to find which screens refresh live.

## 5. How to regenerate the import graph

The JavaScript links were produced by a small script that reads every tracked `.js/.jsx/.mjs/.cjs/.ts/.tsx` file and resolves its relative imports. To refresh it after big changes, run a similar scan, or use an editor's "Find all references". In VS Code, right‑click a file and choose **Find File References**.

Next: **[13 · Security →](13-security.md)**
