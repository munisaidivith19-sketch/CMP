# 01 · System Architecture

> **Summary.** Campus Connect is one Node.js server with one MongoDB database, used by five client apps.
> The server exposes a REST API under `/api`, a Socket.io connection for live updates and chat, and (in production) the built website.
> Background jobs inside the same server process handle sweeps, reminders and push retries.
> External services (Cloudinary, Firebase, SMS/email, Groq or a local AI server, OSRM, GPS trackers) are optional add‑ons.

**In this chapter**

1. [Big picture](#1-big-picture)
2. [How the parts talk to each other](#2-how-the-parts-talk-to-each-other)
3. [Life of a request](#3-life-of-a-request)
4. [Live updates with Socket.io](#4-live-updates-with-socketio)
5. [Server start‑up and background jobs](#5-server-start-up-and-background-jobs)
6. [Production layout](#6-production-layout)
7. [Which folder depends on which](#7-which-folder-depends-on-which)
8. [Key design decisions](#8-key-design-decisions)

---

## 1. Big picture

```mermaid
flowchart LR
  subgraph Users["People"]
    U1["Students / Faculty / HOD / Admin"]
    U2["Security guards"]
    U3["Bus GPS trackers"]
  end
  subgraph Clients["Client apps"]
    WEB["Website<br/>React SPA"]
    AND["Android<br/>Kotlin + Compose"]
    IOS["iOS<br/>SwiftUI"]
    EXPO["Expo app<br/>React Native"]
    GATE["Gate Scanner<br/>Electron (Windows)"]
  end
  subgraph Server["API server (one Node.js process)"]
    REST["REST API<br/>/api/..."]
    SOCK["Socket.io<br/>live signals + chat"]
    JOBS["Background jobs<br/>sweeps, reminders, push retry"]
    STATIC["Static website<br/>client/dist"]
    AIR["AI router<br/>server/ai"]
  end
  DB[("MongoDB Atlas")]
  subgraph Ext["External services (optional)"]
    CLD["Cloudinary<br/>files"]
    FCM["Firebase FCM<br/>push"]
    MAIL["SMTP / Resend<br/>email"]
    SMS["College SMS gateway<br/>OTP"]
    LLM["Groq API or<br/>local Ollama server"]
    OSRM["OSRM<br/>route distances"]
    TS["Cloudflare Turnstile<br/>captcha"]
  end
  U1 --> WEB & AND & IOS & EXPO
  U2 --> GATE
  U3 -->|"HMAC webhook"| REST
  WEB & AND & IOS & EXPO & GATE -->|"HTTPS"| REST
  WEB & AND & IOS & EXPO -->|"WSS"| SOCK
  WEB -.->|"loads page"| STATIC
  REST --> DB
  SOCK --> DB
  JOBS --> DB
  REST --> AIR --> LLM
  REST --> CLD & FCM & MAIL & SMS & OSRM & TS
```

## 2. How the parts talk to each other

| From | To | How | Used for |
|---|---|---|---|
| Website | Server | HTTPS through RTK Query (`fetchBaseQuery` in [client/src/services/api.js](../client/src/services/api.js)) to `/api/...` (same origin in production), cookies for refresh + CSRF header | All data reads/writes |
| Website | Server | Socket.io (WSS) | Chat, typing, read receipts, "data changed" signals, live bus position |
| Android / iOS / Expo | Server | HTTPS with `Authorization: Bearer <access token>` | All data reads/writes |
| Android / iOS / Expo | Server | Socket.io | Same live features as the website |
| Server | Phones | Firebase Cloud Messaging (and Expo push for the Expo app) | Push notifications when the app is closed |
| Gate Scanner | Server | HTTPS, dedicated gate‑scanner routes ([gateScannerRoutes.js](../server/src/routes/gateScannerRoutes.js)) | Verify a gate‑pass QR, record exit / return |
| GPS tracker device | Server | HTTPS webhook `/api/transport/tracker/...`, signed with HMAC | Bus positions |
| Server | MongoDB | Mongoose ([config/db.js](../server/src/config/db.js)) | All storage |
| Server | AI model | HTTP from [server/ai/](../server/ai/) | Study‑doubt answers |

Details: endpoints in [Chapter 04](04-api-reference.md), socket events in [Chapter 05](05-sockets.md).

## 3. Life of a request

Every REST request goes through the same pipeline in [server/src/app.js](../server/src/app.js):

```mermaid
flowchart TD
  A["Request arrives<br/>(HTTPS)"] --> B["Security headers, HTTPS redirect<br/>helmet, https.js"]
  B --> C["CORS, compression, cookies,<br/>JSON body parsing, Mongo sanitize"]
  C --> D["/api: correlation ID + request metrics"]
  D --> E{"/api/health?"}
  E -->|yes| H["{ status: ok }"]
  E -->|no| F["API rate limiter +<br/>CSRF / origin guard"]
  F --> G["Router: routes/index.js<br/>+ alumni, skill wallet, gate scanner, super admin"]
  G --> I["Route middleware:<br/>auth (JWT) → role / policy → validation"]
  I --> J["Controller<br/>controllers/*.js"]
  J --> K["Services + Models<br/>services/*.js, models/*.js"]
  K --> L[("MongoDB")]
  J --> M["JSON response"]
  J -.->|"after a change"| N["Socket.io emit<br/>to affected users"]
  I -.->|"error"| X["Error handler<br/>middleware/error.js"]
  J -.->|"error"| X
  X --> M
```

A concrete example (a student requests a gate pass):

```mermaid
sequenceDiagram
  participant App as Android app
  participant API as Express API
  participant MW as Middleware
  participant C as gatePassController
  participant DB as MongoDB
  participant IO as Socket.io
  participant FCM as Firebase
  App->>API: POST /api/gate-pass (Bearer token)
  API->>MW: rate limit, auth, role check, validation
  MW->>C: request is allowed
  C->>DB: save new GatePass (status pending)
  C->>IO: emit change signal to approvers
  C->>FCM: push "new gate pass request" to approver phones
  C-->>App: 201 Created + gate pass JSON
  IO-->>App: (other users' screens refresh their lists)
```

> The exact gate‑pass paths and the approval steps are listed in [Chapter 04](04-api-reference.md).

## 4. Live updates with Socket.io

Socket.io is set up in [server/src/config/socket.js](../server/src/config/socket.js) and attached to the same HTTP server in [server/src/server.js](../server/src/server.js).

- A socket must present a valid **access token** and a **live session**. If an admin revokes the session, its sockets are disconnected.
- The server puts each socket in **rooms** (for example, per user and per chat) so events only go to people who should see them.
- Most events are **signals** ("gate passes changed"). The app then re‑fetches through REST. This keeps all permission checks in one place.

```mermaid
sequenceDiagram
  participant A as User A (web)
  participant S as Server
  participant B as User B (Android)
  A->>S: REST: POST chat message
  S->>S: save (encrypted at rest)
  S-->>B: socket event chat:message
  S-->>A: socket event chat:message (own copy, other tabs/devices)
  B->>S: socket emit chat:read
  S-->>A: socket event chat:read (read receipt)
```

Full event list: [Chapter 05](05-sockets.md).

## 5. Server start‑up and background jobs

[server/src/server.js](../server/src/server.js) starts everything in this order:

```mermaid
flowchart TD
  S1["Load and validate env<br/>config/env.js"] --> S2["Attach SOC process + DB monitors"]
  S2 --> S3["Connect MongoDB<br/>config/db.js"]
  S3 --> S4["Publish Terms / Privacy versions<br/>services/legal.js (stops start-up on failure)"]
  S4 --> S5["Sync subjects, renumber break periods"]
  S5 --> S6["createApp() → Express app"]
  S6 --> S7["http.createServer + initSocket()"]
  S7 --> S8["Start background jobs"]
  S8 --> S9["Listen on PORT (default 5000)"]
```

Background jobs (all inside the same process, using `setInterval`):

| Job | How often | What it does | Code |
|---|---|---|---|
| Gate pass expiry sweep | every 5 min | Closes gate passes whose time window has passed | [gatePassController.js](../server/src/controllers/gatePassController.js) |
| Gate pass code queue | continuous | Issues QR codes for bulk approvals a few at a time | [gatePassCodeQueue.js](../server/src/services/gatePassCodeQueue.js) |
| Keep‑alive | every 14 min, 05:30–22:00 IST | Pings its own URL so Render's free tier does not sleep | [keepAlive.js](../server/src/utils/keepAlive.js) |
| Idle session sweeper | every 30 s | Revokes idle web sessions and drops their sockets | [sessionIdle.js](../server/src/utils/sessionIdle.js) |
| Alumni schedulers | various | Reminders, housekeeping | [alumniSchedulers.js](../server/src/utils/alumniSchedulers.js) |
| Reminders | every minute | Next‑period reminders, daily attendance digest | [reminders.js](../server/src/services/reminders.js) |
| Push retry | every 3 min | Retries failed FCM pushes | [pushService.js](../server/src/services/pushService.js) |
| Bus trip sweeper | periodic | Closes stale bus trips | [transport/trips.js](../server/src/services/transport/trips.js) |
| Skill Wallet / upload sweeps | hourly | Remove orphan files and partial writes | [orphanUploads.js](../server/src/services/orphanUploads.js) |
| Deleted‑user purge | every 10 min | Permanently removes users after the grace period | [userRestore.js](../server/src/services/userRestore.js) |
| SOC metrics flusher | periodic | Saves request/job metrics for the SOC dashboard | [soc/metrics.js](../server/src/services/soc/metrics.js) |

> Because jobs run inside the web process, **run only one server instance** unless you first move the jobs elsewhere. Two instances would run every job twice.

## 6. Production layout

```mermaid
flowchart LR
  subgraph Internet
    Browser["Browser"]
    Phone["Android / iOS"]
    PC["Gate PC"]
  end
  subgraph Render["Render web service (jnn.onrender.com)"]
    Node["node server/src/server.js<br/>serves /api + Socket.io + client/dist"]
  end
  Atlas[("MongoDB Atlas")]
  AIBox["Optional AI server<br/>(Ollama behind nginx)"]
  Browser & Phone & PC -->|HTTPS / WSS| Node
  Node --> Atlas
  Node --> AIBox
```

- **One origin, one port.** In production Express serves both the API and the built website (`client/dist`), so the website needs no CORS setup.
- The service is defined in [render.yaml](../render.yaml). A VPS (Ubuntu + Nginx + systemd) setup is also documented. See [Chapter 15](15-deployment-operations-testing.md).
- There are **two production URLs**. The Gate Scanner, `render.yaml` and the keep‑alive use `https://jnn.onrender.com`. Android release builds use `https://tech.jnn.edu.in`. Both must reach the same server. See [Chapter 15](15-deployment-operations-testing.md).

## 7. Which folder depends on which

```mermaid
flowchart TD
  client["client/ (website)"] -->|"HTTP + socket"| server
  kotlin["mobile-kotlin/"] -->|"HTTP + socket"| server
  ios["mobile-ios/"] -->|"HTTP + socket"| server
  expo["mobile/"] -->|"HTTP + socket"| server
  gate["gate-scanner/"] -->|"HTTP"| server
  server["server/src"] --> ai["server/ai"]
  server -->|"serves built files"| dist["client/dist"]
  client -->|"npm run build"| dist
  ci[".github/workflows"] -->|"tests + scans"| server
  ci --> client
  ci --> ios
  render["render.yaml"] -->|"deploys"| server
```

Inside the server, the layers depend on each other in **one direction only**:

```mermaid
flowchart LR
  R["routes/"] --> MW["middleware/"]
  R --> C["controllers/"]
  C --> SV["services/"]
  C --> M["models/"]
  SV --> M
  C --> U["utils/"]
  SV --> U
  MW --> M
  M --> K["constants / config"]
```

No app shares code with another app. The shared "contract" is the API: JSON shapes, endpoint paths and socket event names. **When you change an API response, search every client folder for the field name.** The file‑by‑file import links are in [Chapter 12](12-file-map.md).

## 8. Key design decisions

| Decision | Why | Consequence for you |
|---|---|---|
| One server process for API, sockets, jobs and website | Simple and cheap to host on Render | Do not scale to several instances without moving the jobs and adding a Socket.io adapter |
| REST for data, sockets only for signals and chat | Permission checks live in one place | After a socket signal, apps re‑fetch through REST |
| Short access token (memory) + rotating refresh token (per device) | Limits damage from a stolen token | Apps must handle `401` by refreshing once, then sending the user to login |
| Deny‑by‑default admin policies and confined roles | Least privilege | New admin features need a policy entry, or admins cannot use them |
| Native Android (Kotlin) replaces the Expo app | Performance and native features | Feature changes usually go to the Kotlin app first |
| Chat encrypted at rest | Privacy | Keep the chat encryption keys safe. Losing them makes old messages unreadable ([Chapter 13](13-security.md)) |
| Terms / Privacy versions published at start‑up | Legal acceptance gate | A bad edit to [legal/registry.js](../server/src/legal/registry.js) stops the server from starting |

Next: **[02 · Technology Stack →](02-tech-stack.md)**
