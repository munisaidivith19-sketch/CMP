# 05 — Real-time sockets (Socket.io)

**Summary.** The server pushes live updates (chat messages, notifications, attendance changes, bus positions and more) over one Socket.io server. It is set up in [server/src/config/socket.js](../server/src/config/socket.js) and attached to the same HTTP server as the API. Every socket must present a valid access token at the handshake. Most events carry only ids and a status: clients then **refetch over REST**, so all permission rules stay in the API. Clients: the web app, the Android Kotlin app, the iOS app and the Expo app. The Gate Scanner desktop app does **not** use sockets.

## Contents

1. [Where it lives and how it starts](#1-where-it-lives-and-how-it-starts)
2. [Handshake and authentication](#2-handshake-and-authentication)
3. [Rooms](#3-rooms)
4. [Server helper functions](#4-server-helper-functions)
5. [Event table](#5-event-table)
6. [Sequence diagrams](#6-sequence-diagrams)
7. [Client implementations and reconnection](#7-client-implementations-and-reconnection)
8. [How to add a new event safely](#8-how-to-add-a-new-event-safely)
9. [Common problems](#9-common-problems)

---

## 1. Where it lives and how it starts

| Piece | File |
|---|---|
| Socket.io server, auth middleware, room handlers, emit helpers | [server/src/config/socket.js](../server/src/config/socket.js) |
| Start-up: `initSocket(server)` after `http.createServer(app)` | [server/src/server.js](../server/src/server.js) |
| Broadcast `<entity>:changed` after REST writes | [server/src/middleware/realtime.js](../server/src/middleware/realtime.js) |
| Notification emit (`notification`) + push | [server/src/utils/notify.js](../server/src/utils/notify.js) |
| Connection-error capture for the SOC (`attachSocketMonitor`) | [server/src/services/soc/monitors.js](../server/src/services/soc/monitors.js) |
| Web client wrapper | [client/src/services/socket.js](../client/src/services/socket.js) |
| Android client | [mobile-kotlin/.../core/Realtime.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Realtime.kt) |
| iOS client | [mobile-ios/VEXON/Core/Networking/RealtimeClient.swift](../mobile-ios/VEXON/Core/Networking/RealtimeClient.swift) |
| Expo client | [mobile/src/services/socket.js](../mobile/src/services/socket.js) |

- **Path:** default `/socket.io`. In development the Vite dev server proxies `/socket.io` to the API with `ws: true` ([client/vite.config.js](../client/vite.config.js)).
- **Namespaces:** only the default namespace `/` is used.
- **CORS:** `cors: { origin: env.clientUrls, credentials: true }` (same `CLIENT_URL` list as the REST API). Native apps are not affected by CORS.
- **HTTPS:** `allowRequest` refuses a plain-HTTP handshake when HTTPS is enforced (`forceHttpsEnabled()` / `isSecureRawRequest` in [middleware/https.js](../server/src/middleware/https.js)), because the token would travel in clear text.
- **Scaling:** no Socket.io adapter (Redis or similar) is configured, and the online-user map is in process memory. The server must run as **one instance**; with two instances, users on different instances would not see each other's events.

```mermaid
flowchart LR
  subgraph Clients
    W["client/ (web)"]
    K["mobile-kotlin/ (Android)"]
    I["mobile-ios/ (iOS)"]
    E["mobile/ (Expo)"]
  end
  W --> S["config/socket.js (Socket.io server)"]
  K --> S
  I --> S
  E --> S
  C["controllers/*.js and services/*"] -->|"emitTo / emitToUsers / emitToRoles / emitToRooms"| S
  M["middleware/realtime.js"] -->|"broadcast entity:changed"| S
  N["utils/notify.js"] -->|"emitTo user:id notification"| S
  GS["gate-scanner/ (no socket)"] -.->|"REST polling only"| API["/api"]
```

---

## 2. Handshake and authentication

`io.use(async (socket, next) => …)` in `config/socket.js`:

1. Reads `socket.handshake.auth.token` (the **access token**, not the refresh token).
2. Calls `authenticateAccessToken()` from [middleware/auth.js](../server/src/middleware/auth.js) — exactly the same checks as REST `protect` (signature, live session, idle timeout, active account, IT support network rule).
3. If the platform is not in `normal` mode and the user is not IT support → `next(new Error('maintenance'))`.
4. If the session's client is `gate_desktop` → `next(new Error('unauthorized'))`.
5. Stores `userId`, `role`, `sessionId`, `client` and `roleRoom` on `socket.data`.
6. Any failure → `next(new Error('unauthorized'))`. Clients look for this exact message and refresh their token.

The token is only checked **at handshake time**. A connected socket stays connected after its access token expires. Sessions are cut off actively instead: `disconnectSessions()` (logout, session revoke, idle expiry, admin deactivation) and `disconnectAllExcept()` (maintenance / lockdown, keeps IT support).

---

## 3. Rooms

| Room name | Joined when | Who |
|---|---|---|
| `user:<userId>` | automatically on connect | every socket of that user (web + phone at once) |
| `session:<sessionId>` | automatically on connect | used to disconnect one session |
| `role:<role>` | automatically on connect | e.g. `role:hod`. A policy-managed admin joins `role:admin_policy` instead of `role:admin` so it does not get all-admin broadcasts. |
| `chat:<conversationId>` | client emits `chat:join` (membership checked in MongoDB) | conversation members with the screen open |
| `discussion:<discussionId>` | client emits `discussion:join` | viewers of a thread (hidden threads: `admin`, `faculty`, `hod`, `principal` only; confined roles refused) |
| `bus:<busId>` | client emits `transport:subscribe` with a bus id, or with no id when the viewer sees only some buses | viewers allowed by `services/transport/access.js` |
| `transport:all` | `transport:subscribe` (`'all'` or empty) when the viewer may see every bus | transport managers etc. |
| `chapter:<chapterId>` | **never joined** — no join handler exists | see note on `alumni:chapter_post` |

Rooms do **not** survive a reconnect. Every client re-joins its rooms on each `connect` event (see [§7](#7-client-implementations-and-reconnection)).

---

## 4. Server helper functions

All exported from `config/socket.js`:

| Function | Use |
|---|---|
| `emitTo(room, event, payload)` | one room |
| `emitToRooms(rooms, event, payload)` | several rooms, each socket receives once |
| `emitToUsers(userIds, event, payload)` | `user:<id>` rooms |
| `emitToRoles(roles, event, payload)` | `role:<r>` rooms |
| `broadcast(event, payload)` | every connected socket — never put private data in it |
| `removeUsersFromRoom(userIds, room)`, `closeRoom(room)` | remove a member from / empty a chat room |
| `disconnectSessions(ids)`, `disconnectAllExcept(roles)` | force disconnects |
| `isUserOnline(id)`, `onlineUserIds()` | presence (used by `GET /api/chat/users/online`) |
| `getIO()` | raw server instance |

---

## 5. Event table

Payload fields are taken from the emitting code. Client file lists come from a search of each client folder for the event string (tests excluded).

### 5.1 Client → server

All handled in [server/src/config/socket.js](../server/src/config/socket.js).

| Event | Payload | Ack reply | Emitted by (client files) |
|---|---|---|---|
| `chat:join` | `conversationId` (string) | `{ ok, error? }` | `client/src/pages/chat/Chat.jsx` (via `useSocketRoom`), `mobile/src/app/(app)/chat/[id].js`, `mobile-kotlin/.../screens/Chat.kt` (`SocketRoom`), `mobile-ios/VEXON/Features/Chat/ChatThreadView.swift` |
| `chat:leave` | `conversationId` | — | same files as `chat:join` |
| `chat:typing` | `{ conversationId, isTyping }` (only relayed if the socket is already in the room) | — | `client/src/pages/chat/Chat.jsx`, `mobile/src/app/(app)/chat/[id].js`, `mobile-kotlin/.../screens/Chat.kt` |
| `chat:read` | `{ conversationId }` → `markConversationRead()` | `{ ok }` | `client/src/pages/chat/Chat.jsx`, `mobile/src/app/(app)/chat/[id].js`, `mobile-kotlin/.../screens/Chat.kt` |
| `discussion:join` | `discussionId` | `{ ok, error? }` | `client/src/pages/discussions/DiscussionDetail.jsx`, `mobile/src/app/(app)/discussions/[id].js`, `mobile-kotlin/.../screens/Community.kt` |
| `discussion:leave` | `discussionId` | — | same files |
| `transport:subscribe` | `busId`, `'all'`, or nothing | `{ ok, rooms? , all?, error? }` | `client/src/pages/transport/Transport.jsx`, `client/src/pages/transport/ShareLocation.jsx`, `mobile-kotlin/.../screens/BusTracking.kt`, `mobile-ios/VEXON/Features/BusTracking/BusTrackingModel.swift` |
| `transport:unsubscribe` | `busId` or `'all'` / nothing (leaves all bus rooms) | — | same files |

### 5.2 Server → client

`mobile-kotlin/...` means `mobile-kotlin/app/src/main/java/com/vexon/campus/...`. "Realtime.kt LIVE_TAGS", "AppLayout LIVE_TAGS" and "_layout.js" mean the event only triggers a cache refresh in that app.

| Event | Payload | Emitted in (server) | Sent to | Listened in (clients) |
|---|---|---|---|---|
| `notification` | the saved `Notification` document | `utils/notify.js` | `user:<id>` | `client/src/components/layout/AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../core/Realtime.kt`, `ui/InAppBanner.kt`; `mobile-ios/VEXON/App/RootView.swift`, `Features/Notifications/NotificationsView.swift` |
| `presence:update` | `{ userId, online, lastSeenAt }` | `config/socket.js` (first connect / last disconnect) | users sharing a conversation | `client/src/pages/chat/Chat.jsx`; `mobile/src/app/(app)/(tabs)/chat.js`, `chat/[id].js`; `mobile-kotlin/.../screens/Chat.kt`, `Tabs.kt` |
| `chat:message` | `{ conversationId, message }` | `controllers/chatController.js` (`sendMessage`) | all participants (`user:` rooms) | `client/.../AppLayout.jsx`, `pages/chat/Chat.jsx`; `mobile/src/app/_layout.js`, `(tabs)/chat.js`, `chat/[id].js`; `mobile-kotlin/.../Realtime.kt`, `Chat.kt`, `Tabs.kt`, `InAppBanner.kt`; `mobile-ios/VEXON/App/RootView.swift`, `Features/Chat/ChatThreadView.swift`, `ConversationsView.swift` |
| `chat:messageEdited` | `{ conversationId, message }` | `chatController.js` (`editMessage`) | participants | `client/src/pages/chat/Chat.jsx`; `mobile/src/app/(app)/chat/[id].js` |
| `chat:messagePinned` | `{ conversationId, messageId, pinned }` | `chatController.js` (`togglePinMessage`) | participants | **no client listens** |
| `chat:conversation` | `{ conversationId, removed?, deleted? }` | `chatController.js` (create, update, members, admins, delete) | participants | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt`; `mobile-ios/.../ConversationsView.swift` |
| `chat:read` | `{ conversationId, userId, readAt, updated }` | `services/chatService.js` (`markConversationRead`) | participants | `client/.../AppLayout.jsx`, `Chat.jsx`; `mobile/src/app/_layout.js`, `chat/[id].js`; `mobile-kotlin/.../Realtime.kt`, `Chat.kt`; `mobile-ios/.../ConversationsView.swift` |
| `chat:typing` | `{ conversationId, userId, isTyping }` | `config/socket.js` (relay) | others in `chat:<id>` | `client/.../Chat.jsx`; `mobile/.../(tabs)/chat.js`, `chat/[id].js`; `mobile-kotlin/.../Chat.kt`, `Tabs.kt` |
| `announcement:changed`, `event:changed`, `club:changed`, `discussion:changed` | `{ entity, id, action: created/updated/deleted, by }` | `middleware/realtime.js` | everyone (`broadcast`) | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt` |
| `discussion:reply` | `{ discussionId }` | `controllers/discussionController.js` | `discussion:<id>` | `client/src/pages/discussions/DiscussionDetail.jsx`; `mobile/src/app/(app)/discussions/[id].js`; `mobile-kotlin/.../screens/Community.kt` |
| `attendance:updated` | varies: `{ subjectId?, date, period? }`, `{ kind: 'faculty', date }`, `{ kind: 'class', department, section, date }`, `{ date, dayWise }` | `attendanceController.js`, `odLeaveController.js`, `staffAttendanceController.js`, `services/attendanceLive.js` | affected students/faculty, class watchers, `ACADEMIC_OVERSIGHT_ROLES` | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt`; `mobile-ios/VEXON/Features/Attendance/AttendanceView.swift`, `StaffAttendanceView.swift`, `Features/Dashboard/DashboardView.swift` |
| `od_leave:updated` | `{ requestId, status }` | `controllers/odLeaveController.js` | student, reviewing faculty, `role:principal`, `role:admin` | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt` |
| `complaint:updated` | `{ complaintId, status, currentAuthorityRole, mine? }` | `controllers/complaintController.js` | student and current authority | `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt`; `mobile-ios/VEXON/Features/Complaints/ComplaintsView.swift` (web app does not listen) |
| `exam:updated` | `{ dates: [YYYY-MM-DD] }` | `controllers/examController.js` | `EXAM_VIEW_ROLES` | `client/.../AppLayout.jsx`; `mobile-kotlin/.../Realtime.kt`; `mobile-ios/VEXON/Features/Timetable/TimetableView.swift` |
| `timetable:updated` | `{ department?, section? }` | `controllers/timetableController.js` | `TIMETABLE_VIEW_ROLES` | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt`; `mobile-ios/.../StaffAttendanceView.swift`, `DashboardView.swift`, `TimetableView.swift` |
| `holiday:changed` | `{ id, action }` | `controllers/holidayController.js` | `TIMETABLE_VIEW_ROLES` | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt`; `mobile-ios/.../DashboardView.swift`, `TimetableView.swift` |
| `gatepass:updated` | `{ passId, status, studentId, … }`; bulk: `{ massOutpass }`, `{ bindGroup: true }`, `{ codeReady, count }` | `gatePassController.js` (`publish`), `gatePassBindController.js`, `services/gatePassCodeQueue.js` | the student + `GATE_STAFF` roles | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt` |
| `lostfound:updated` | `{ itemId, status, type }` | `controllers/lostFoundController.js` | everyone (`broadcast`) | `client/.../AppLayout.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt` |
| `sos:new` | full alert for responders; reduced `bystanderView` for other roles | `controllers/sosController.js` | `SOS_RESPONDER_ROLES` / all other roles except IT support | `client/.../AppLayout.jsx`, `components/sos/SOSBroadcastPopup.jsx`; `mobile/src/app/_layout.js`; `mobile-kotlin/.../Realtime.kt` |
| `sos:updated` | populated alert | `sosController.js` (ack, resolve) | `SOS_RESPONDER_ROLES` | same as `sos:new` (except the popup) |
| `bus:location` | `{ busId, lat, lng, at, accuracy, speed, heading, source, tripId }` | `services/transport/ingest.js` | `bus:<id>` + `transport:all` | `client/src/pages/transport/Transport.jsx`, `ShareLocation.jsx`; `mobile-kotlin/.../screens/BusTracking.kt`; `mobile-ios/VEXON/Features/BusTracking/BusTrackingModel.swift` |
| `bus:journey` | `{ busId, tripId, events: [{ type, order, stopName, at, source }], status? }` | `services/transport/stopEvents.js` | `bus:<id>` + `transport:all` | same as `bus:location` |
| `bus:trip` | `{ busId, tripId, status, direction?, … }` | `services/transport/trips.js`, `stopEvents.js` | `bus:<id>` + `transport:all` | same + `client/.../AppLayout.jsx` |
| `platform:state` | `{ mode, version }` | `controllers/superAdminController.js` (emergency transition) | `role:super_admin` | **no client listens** |
| `alumni:request`, `alumni:request_updated` | mentorship request (parties redacted) | `controllers/alumni/mentorshipController.js` | the alumnus / student | `client/.../AppLayout.jsx` only |
| `alumni:session` | mentorship session | `mentorshipController.js` | student and alumnus | `client/.../AppLayout.jsx` only |
| `alumni:job_application` | job application | `controllers/alumni/alumniJobsController.js` | job poster / student | `client/.../AppLayout.jsx` only |
| `alumni:event` | alumni event or `{ eventId, status }` | `controllers/alumni/alumniEventsController.js` | creator / RSVP user | `client/.../AppLayout.jsx` only |
| `alumni:chapter_post` | chapter post | `controllers/alumni/alumniChaptersController.js` | room `chapter:<id>` | `client/.../AppLayout.jsx` — but **nobody ever joins `chapter:` rooms**, so this event is never delivered |

**Mismatches found (verified by search):**

- `chat:messageDeleted` is listened to by every client (`Chat.jsx`, `AppLayout.jsx`, Expo `chat/[id].js` and `_layout.js`, Kotlin `Realtime.kt` and `Chat.kt`, iOS `ConversationsView.swift`) but **the server never emits it**: `deleteMessage` in `chatController.js` always answers 403 ("Message deletion is not allowed").
- `alumni:job` is in the web `LIVE_TAGS` map but never emitted.
- `chat:messagePinned` and `platform:state` are emitted but no client listens.
- `alumni:chapter_post` is emitted to a room no socket can join.

---

## 6. Sequence diagrams

### 6.1 Chat message delivery

```mermaid
sequenceDiagram
  participant A as "Sender app"
  participant API as "POST /api/chat/conversations/:id/messages"
  participant C as "chatController.sendMessage"
  participant DB as MongoDB
  participant IO as "config/socket.js"
  participant B as "Receiver app"
  B->>IO: "connect (auth.token)"
  B->>IO: "chat:join conversationId (when the thread is open)"
  IO->>DB: "canUseConversation (member, active, private-chat scope)"
  IO-->>B: "ack { ok: true }"
  A->>IO: "chat:typing { conversationId, isTyping: true }"
  IO-->>B: "chat:typing { conversationId, userId, isTyping }"
  A->>API: "{ body } or { e2e } (+ attachment url)"
  API->>C: "protect, writeLimiter, validators"
  C->>DB: "save Message, update Conversation"
  C->>IO: "emitToUsers(participants, chat:message, { conversationId, message })"
  C-->>A: "201 message"
  IO-->>B: "chat:message (to user:<id>, so also on the conversation list)"
  Note over B: "Push notification for offline users is sent from the controller (services/pushService.js)"
  B->>IO: "chat:read { conversationId }"
  IO->>DB: "markConversationRead"
  IO-->>A: "chat:read { conversationId, userId, readAt }"
```

Note that `chat:message` goes to every participant's **user room**, not the `chat:<id>` room. The `chat:<id>` room is used only for typing relay and for access checks.

### 6.2 Live bus tracking

```mermaid
sequenceDiagram
  participant D as "Staff phone (TRIP_SHARER_ROLES)"
  participant T as "GPS tracker device"
  participant API as "transportController"
  participant ING as "services/transport/ingest.js"
  participant SE as "services/transport/stopEvents.js"
  participant IO as "config/socket.js"
  participant V as "Viewer (web Transport.jsx, Android, iOS)"
  V->>IO: "transport:subscribe 'all'"
  IO-->>V: "ack { ok, all } or { ok, rooms: [busIds] }"
  D->>API: "POST /api/transport/trips (start)"
  API->>IO: "bus:trip { busId, tripId, status: active }"
  IO-->>V: "bus:trip"
  loop "every few seconds"
    D->>API: "POST /api/transport/trips/:id/locations"
    T->>API: "POST /api/transport/tracker/locations (HMAC)"
    API->>ING: "validate fix, conditional Bus.lastLocation update"
    ING->>IO: "emitToRooms([bus:id, transport:all], bus:location)"
    IO-->>V: "bus:location { busId, lat, lng, at, ... }"
    ING->>SE: "detect stop arrival / departure"
    SE->>IO: "bus:journey { events }"
    IO-->>V: "bus:journey"
  end
  D->>API: "POST /api/transport/trips/:id/stop"
  API->>IO: "bus:trip { status: completed or stopped }"
```

### 6.3 Generic "refetch" flow (notifications and entity changes)

```mermaid
sequenceDiagram
  participant U as "Any controller"
  participant N as "utils/notify.js"
  participant IO as Socket.io
  participant APP as "Client app"
  participant API as "REST API"
  U->>N: "notifyUsers(ids, { type, title, message, link })"
  N->>N: "insert Notification docs (dedupe by eventKey)"
  N->>IO: "emitTo(user:id, notification, doc)"
  N->>N: "deliverPush (FCM) if push enabled"
  IO-->>APP: notification
  APP->>APP: "toast / banner, invalidate cache tags (LIVE_TAGS)"
  APP->>API: "GET /api/notifications, /api/dashboard ..."
```

---

## 7. Client implementations and reconnection

All four clients follow the same design (the Kotlin and iOS files say they are ports of the web `services/socket.js`):

| Behaviour | Web `client/src/services/socket.js` | Android `core/Realtime.kt` | iOS `RealtimeClient.swift` | Expo `mobile/src/services/socket.js` |
|---|---|---|---|---|
| Server URL | same origin, path `/socket.io` | `ServerConfig.apiUrl` | configured API URL | `getApiUrl()` |
| Transports | websocket, then polling | websocket only | Socket.IO-Client-Swift, protocol v3/v4 | websocket only |
| Token | `auth` callback reads the latest token on every (re)connect | `auth` map refreshed on `EVENT_RECONNECT_ATTEMPT` | `connect(withPayload: ["token": …])` | `auth` callback |
| Reconnect delay | library default | max 10 s | 1–10 s | max 10 s |
| On `connect_error` "unauthorized" | call `onUnauthorized` (refresh session), then `socket.connect()` | same (`reauth()`) | same (`reauth()`) | same |
| On disconnect reason `io server disconnect` | re-auth and reconnect (server dropped a revoked/expired session) | same | same | same |
| Room re-join | `connectHooks` run on every `connect` (`useSocketRoom`) | `addConnectHook` (`SocketRoom`) | features re-join on `connect` | `connectHooks` |
| Background | — | `onForeground()` reconnects | `resume()` reconnects with a fresh token | reconnects on `AppState` `active` |
| Events to cache | `LIVE_TAGS` in `AppLayout.jsx` → RTK Query tags | `LIVE_TAGS` in `Realtime.kt` | per-screen `for await event in realtime.events()` | `LIVE_TAGS` in `_layout.js` |

Socket.io does **not** retry automatically after the server's auth middleware rejects the handshake. That is why each client must refresh the token and call `connect()` itself.

```mermaid
stateDiagram-v2
  [*] --> Connecting
  Connecting --> Connected : handshake ok
  Connecting --> Refreshing : connect_error unauthorized
  Connecting --> Offline : network error
  Connected --> Rejoining : connect event
  Rejoining --> Connected : chat join / transport subscribe re-sent
  Connected --> Refreshing : disconnect io server disconnect
  Connected --> Offline : transport close / ping timeout
  Offline --> Connecting : auto reconnect or app foregrounded
  Refreshing --> Connecting : POST /api/auth/refresh ok
  Refreshing --> [*] : refresh failed, user signed out
```

---

## 8. How to add a new event safely

1. Emit from the controller **after** the database write succeeds, using a helper from `config/socket.js`. Prefer `emitToUsers` / `emitToRoles` over `broadcast`.
2. Send ids and a status, not full private documents. Let clients refetch over REST (the API applies the viewer's permissions).
3. If clients must join a room, add a `socket.on('<x>:join', …)` handler that **checks access in MongoDB** before `socket.join()`, and an ack reply.
4. Add the event to each client's `LIVE_TAGS` (web `AppLayout.jsx`, Kotlin `Realtime.kt`, Expo `_layout.js`) or a screen listener; iOS needs a screen listener.
5. Test with `ctx.connect(token)`, `nextEvent(socket, 'event')` and `noEvent(...)` from [server/tests/helpers.js](../server/tests/helpers.js) (see `attendance-realtime.test.js`).
6. Add the row to the table above.

---

## 9. Common problems

| Symptom | Cause | Fix / where to look |
|---|---|---|
| Socket never connects in production, "unauthorized" | expired access token and the client did not refresh | client `onUnauthorized`; `POST /api/auth/refresh` |
| Socket refused with "maintenance" | platform not in normal mode | IT console, `services/platformState.js` |
| Handshake refused on a plain-HTTP server | HTTPS enforcement (`FORCE_HTTPS`) | `middleware/https.js`; set `FORCE_HTTPS=false` only for a campus HTTP server |
| Web works locally but not behind a proxy | proxy does not forward WebSocket upgrades | enable WebSocket on the reverse proxy; the web client falls back to polling |
| Browser CORS error on `/socket.io` | front-end origin missing from `CLIENT_URL` | `config/env.js` |
| Typing indicator never shows | sender has not joined `chat:<id>` (join ack failed) | `canUseConversation` in `config/socket.js` |
| Bus map frozen after network change | rooms lost on reconnect and not re-joined | check the client's connect hook re-sends `transport:subscribe` |
| Events missing for some users after scaling to 2+ instances | no shared adapter; in-memory rooms and presence | run one instance, or add a Socket.io adapter (not implemented) |
| Gate Scanner has no live updates | by design; its sessions are refused | it polls `/api/gate-scanner/*` |
| Deleted chat message still visible | message deletion is disabled server-side; `chat:messageDeleted` is never sent | `chatController.deleteMessage` |
