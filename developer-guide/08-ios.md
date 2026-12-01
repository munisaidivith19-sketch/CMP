# 08 — The native iOS app (`mobile-ios/`)

**Summary.** `mobile-ios/` is a native iPhone client written in Swift and SwiftUI. It talks to the same Node/Express backend (`/api` + Socket.IO) as the web app and the Android app, and changes nothing on the server. It is split into two parts: **VEXONKit**, a local Swift package with all non-UI logic (networking, session refresh, models, error mapping, bus maths), and the **VEXON** app target (SwiftUI screens, Keychain, Socket.IO, MapLibre map, push permission). The Xcode project is generated from `project.yml` with XcodeGen and is not committed.

> **Status warning (from the module README, still true on disk):** the app target has **never been compiled** on a Mac. Only the VEXONKit package has been built and tested (on Windows). Expect compile fixes on the first Xcode build, mainly in MapLibre / Socket.IO delegate signatures and Swift 6 concurrency checks. The GitHub Actions workflow `ios.yml` is the first place it will be built.

## Contents

1. [Tech stack](#1-tech-stack)
2. [Project generation: XcodeGen, Config, Scripts](#2-project-generation-xcodegen-config-scripts)
3. [The local package VEXONKit](#3-the-local-package-vexonkit)
4. [App start and navigation](#4-app-start-and-navigation)
5. [Screens](#5-screens)
6. [Networking, session and errors](#6-networking-session-and-errors)
7. [Real-time (Socket.IO)](#7-real-time-socketio)
8. [Push notifications and deep links](#8-push-notifications-and-deep-links)
9. [Bus tracking and location](#9-bus-tracking-and-location)
10. [Build, sign, archive, TestFlight](#10-build-sign-archive-testflight)
11. [CI: `.github/workflows/ios.yml`](#11-ci-githubworkflowsiosyml)
12. [Tests](#12-tests)
13. [Feature parity with Android](#13-feature-parity-with-android)
14. [How to add a new screen safely](#14-how-to-add-a-new-screen-safely)
15. [Common problems](#15-common-problems)

Every source file is listed in [file-map/ios.md](file-map/ios.md).

---

## 1. Tech stack

All values below are read from [project.yml](../mobile-ios/project.yml), [Package.swift](../mobile-ios/Packages/VEXONKit/Package.swift) and the source.

| Item | Value | Where it is set |
|---|---|---|
| Language | Swift. Build setting `SWIFT_VERSION: "5.10"` (Swift 5 language mode) with `SWIFT_STRICT_CONCURRENCY: complete`. VEXONKit uses `swift-tools-version:5.10` and the `StrictConcurrency` experimental feature. The README asks for Xcode 16+ (Swift 6 toolchain). | `project.yml`, `Package.swift` |
| UI | SwiftUI, with the Observation framework (`@Observable`, `@Environment(AppModel.self)`). A small `UIApplicationDelegateAdaptor` (`AppDelegate`) for APNs callbacks. | `VEXON/App/VEXONApp.swift` |
| Minimum iOS | **iOS 17.0** (`deploymentTarget`). iPhone only (`TARGETED_DEVICE_FAMILY: "1"`), portrait only (Info.plist). VEXONKit also supports macOS 14 so it can be tested without a simulator. | `project.yml`, `Package.swift`, `Info.plist` |
| Xcode | `xcodeVersion: "16.0"` in project.yml. iOS 26 "Liquid Glass" code is behind `#if compiler(>=6.2)` and `#available(iOS 26.0, *)`, so Xcode 16 still builds it. | `Core/DesignSystem/Glass.swift` |
| Concurrency | `async/await` everywhere. `APIClient` is an **actor**. `AppModel`, `RealtimeClient`, `PushManager` are `@MainActor`. Event streams use `AsyncStream`. | `APIClient.swift`, `AppModel.swift` |
| HTTP | Foundation `URLSession` behind a `HTTPTransport` protocol (so tests can inject a mock). JSON via `VEXONJSON` encoder/decoder. | `Networking/HTTPTransport.swift`, `JSONCoding.swift` |
| Socket client | `socket.io-client-swift` ≥ 16.1.1 (SPM, MIT). WebSocket only, Socket.IO protocol v3/v4. | `project.yml`, `Core/Networking/RealtimeClient.swift` |
| Maps | **MapLibre Native** (`maplibre-gl-native-distribution` ≥ 6.8.0, SPM, BSD-2). Not MapKit. The map style URL comes from the server (`GET /transport/config`). | `project.yml`, `Features/BusTracking/BusMapView.swift` |
| Push | Apple `UserNotifications` + APNs registration only. **No Firebase SDK** in the app. The device token is **not** sent to the server (see §8). | `Core/Notifications/PushManager.swift` |
| Secure storage | iOS Keychain (`kSecClassGenericPassword`, `AfterFirstUnlockThisDeviceOnly`, not synchronised). | `Core/Authentication/KeychainStore.swift` |
| Location | Core Location: one-shot "My location" for everyone; background updates only for a staff-started bus trip. | `Core/Location/StudentLocator.swift`, `Features/BusTracking/TripSharingService.swift` |
| Camera / QR | **None.** There is no camera or QR code in the iOS app (gate pass / gate scanning exist only on Android, web and the desktop gate scanner). | — |
| Logging | `os.Logger` through `OSLogSink`; tokens, emails, phone numbers and query values are redacted by `Redactor`. | `Core/Logging/OSLogSink.swift`, `Logging/Redactor.swift` |
| Tests | Swift Testing (`@Suite`, `@Test`, `#expect`) for VEXONKit and VEXONTests; XCTest for VEXONUITests. | `Tests/`, `VEXONTests/`, `VEXONUITests/` |

There are no third-party packages other than MapLibre and Socket.IO.

---

## 2. Project generation: XcodeGen, Config, Scripts

### What it is
[XcodeGen](https://github.com/yonaskolb/XcodeGen) is a command-line tool that builds an `.xcodeproj` from a YAML file. Here, `project.yml` is the **source of truth**. `VEXON.xcodeproj/` is listed in [mobile-ios/.gitignore](../mobile-ios/.gitignore) and is not committed. This avoids merge conflicts in the huge `project.pbxproj` file and means new `.swift` files are picked up automatically (the `VEXON` folder is a source path).

### How to generate and open (Mac only)

```bash
brew install xcodegen
cd mobile-ios
cp Config/Local.xcconfig.example Config/Local.xcconfig   # optional, per machine
bash Scripts/generate-project.sh                          # runs `xcodegen generate`
open VEXON.xcodeproj
```

On first open Xcode downloads MapLibre and Socket.IO (needs internet). Choose the **VEXON** scheme and an iPhone simulator, then Run. Start the backend first (`cd server && npm run dev`); a Debug simulator build uses `http://localhost:5000`.

**Re-run `xcodegen generate` every time you add, move or delete a file**, or change `project.yml`.

### What `project.yml` defines

| Section | Content |
|---|---|
| `packages` | `VEXONKit` (local path `Packages/VEXONKit`), `MapLibre`, `SocketIO` (remote SPM URLs) |
| Target `VEXON` | iOS application; sources `VEXON/` (Info.plist excluded from sources); config files `Config/Debug.xcconfig` / `Config/Release.xcconfig`; bundle id `$(VEXON_BUNDLE_ID)`; team `$(VEXON_DEVELOPMENT_TEAM)`; `MARKETING_VERSION 1.0.0`, `CURRENT_PROJECT_VERSION 1`; automatic signing |
| Target `VEXONTests` | unit-test bundle, bundle id `com.vexon.campus.tests`, depends on VEXON + VEXONKit |
| Target `VEXONUITests` | UI-test bundle, bundle id `com.vexon.campus.uitests` |
| Scheme `VEXON` | Run/Test = Debug (coverage on), Archive = Release |

### `Config/*.xcconfig` (build settings, no secrets)

| File | Purpose |
|---|---|
| [Base.xcconfig](../mobile-ios/Config/Base.xcconfig) | `SLASH = /` helper (xcconfig treats `//` as a comment, so URLs are written `https:$(SLASH)$(SLASH)host`), `VEXON_BUNDLE_ID = com.vexon.campus`, empty `VEXON_DEVELOPMENT_TEAM`. Optionally includes `Local.xcconfig`. |
| [Debug.xcconfig](../mobile-ios/Config/Debug.xcconfig) | `VEXON_ENVIRONMENT = development`, `VEXON_API_BASE_URL = http://localhost:5000`, `VEXON_ALLOW_INSECURE_HTTP = YES`. |
| [Release.xcconfig](../mobile-ios/Config/Release.xcconfig) | `VEXON_ENVIRONMENT = production`, `VEXON_API_BASE_URL = https://vexon.example.edu` (**a placeholder that does not resolve — replace it before archiving**), `VEXON_ALLOW_INSECURE_HTTP = NO`. |
| [Local.xcconfig.example](../mobile-ios/Config/Local.xcconfig.example) | Template for the git-ignored `Config/Local.xcconfig`: team id, a unique bundle id, a LAN server address. Included last, so it overrides the others. |

These values flow into [Info.plist](../mobile-ios/VEXON/Resources/Info.plist) as keys `VEXONAPIBaseURL`, `VEXONEnvironment`, `VEXONAllowInsecureHTTP`, and are read at run time by [BuildSettings.swift](../mobile-ios/VEXON/Core/Configuration/BuildSettings.swift). Everything in an xcconfig ends up inside the app bundle, so **never put a secret there**.

The user can also type a server address on the sign-in screen (**Server** button → `ServerSettingsView`). It is saved in the Keychain (key `SecureStoreKey.serverURL`); changing it signs the user out. Release builds refuse `http://` addresses (`ServerConfiguration.clean`).

### `Scripts/`

| Script | Purpose | Runs on |
|---|---|---|
| [generate-project.sh](../mobile-ios/Scripts/generate-project.sh) | Checks XcodeGen is installed, runs `xcodegen generate`. | Mac |
| [test-kit.sh](../mobile-ios/Scripts/test-kit.sh) | `swift test` in `Packages/VEXONKit` (passes extra arguments through). | Mac / Linux / Windows with a Swift toolchain |
| [test-kit.ps1](../mobile-ios/Scripts/test-kit.ps1) | Windows helper: finds the Swift toolchain (`winget install Swift.Toolchain`), loads Visual Studio C++ tools (`vcvars64.bat`) and `SDKROOT`, then runs `swift test`. | Windows |
| [test-app.sh](../mobile-ios/Scripts/test-app.sh) | Generates the project if missing, then `xcodebuild test` on a simulator (default "iPhone 16"), unsigned. | Mac |

---

## 3. The local package VEXONKit

There is **one** local package: `Packages/VEXONKit`. It depends only on Foundation, so its tests run with plain `swift test` (no simulator, and even on Windows). It holds the security-sensitive logic so it can be tested in isolation.

| Folder (under `Sources/VEXONKit/`) | Role |
|---|---|
| `Configuration/` | `ServerConfiguration` — base URL from the build, optional user override, URL building, address validation (`clean`) |
| `Networking/` | `APIClient` (actor), `Endpoint<T>`, `API` (catalogue of every endpoint), `HTTPTransport`, `VEXONJSON` |
| `Authentication/` | `SecureStore` protocol (+ `MemorySecureStore` for tests), `FeatureAccess` (which modules a role sees) |
| `Errors/` | `APIError` and mapping from HTTP status + server error body |
| `Logging/` | `Redactor`, `LogSink` protocol |
| `Models/` | Decodable models: `User`/`Role`, academics, staff attendance, study materials, community (complaints, chat, notifications), legal, transport, password rules |
| `BusTracking/` | `BusMath`, `FixGate` (marker maths shared with web/Android), `TripFixBuffer` (staff GPS batching), `JourneyFormat` |
| `Notifications/` | `NotificationGate` — decides whether the mandatory-permission screen is shown |

```mermaid
flowchart LR
  App["VEXON app target<br/>(SwiftUI)"]
  Tests["VEXONTests"]
  UITests["VEXONUITests"]
  Kit["VEXONKit<br/>(local SPM package)"]
  KitTests["VEXONKitTests"]
  Map["MapLibre<br/>(remote SPM)"]
  Sock["SocketIO<br/>(remote SPM)"]
  Found["Foundation only"]
  App --> Kit
  App --> Map
  App --> Sock
  Tests --> App
  Tests --> Kit
  UITests -->|"launches"| App
  KitTests --> Kit
  Kit --> Found
```

Inside the app target, the layers look like this:

```mermaid
flowchart TB
  Features["Features/*<br/>(screens + view models)"]
  AppLayer["App/<br/>VEXONApp, AppModel, RootView"]
  Core["Core/<br/>Keychain, RealtimeClient, PushManager,<br/>DesignSystem, StudentLocator, OSLogSink"]
  KitAPI["VEXONKit: APIClient + API"]
  KitModels["VEXONKit: Models, FeatureAccess,<br/>BusMath, NotificationGate"]
  AppLayer --> Features
  Features --> AppLayer
  Features --> Core
  Features --> KitAPI
  Features --> KitModels
  AppLayer --> Core
  AppLayer --> KitAPI
  Core --> KitModels
  KitAPI --> KitModels
```

---

## 4. App start and navigation

### How it works

1. [VEXONApp.swift](../mobile-ios/VEXON/App/VEXONApp.swift) is the `@main` entry. It creates one `AppModel`, puts it in the SwiftUI environment, hands `model.push` to the `AppDelegate`, and calls `model.start()`. When the scene becomes active it calls `model.didBecomeActive()`.
2. [AppModel.swift](../mobile-ios/VEXON/App/AppModel.swift) owns the single `APIClient`, `RealtimeClient`, `PushManager` and `TripSharingService`. Its `phase` is one of `launching`, `offlineLaunch`, `signedOut(sessionEnded:)`, `signedIn(User)`.
3. `start()` reads the notification permission, then calls `client.restore()` (exchange the saved refresh token). Result → signed in, signed out, or "offline launch" (server unreachable — the user is **not** signed out).
4. [RootView.swift](../mobile-ios/VEXON/App/RootView.swift) switches the whole UI on `phase`, `user.mustChangePassword`, and the notification gate.
5. `MainTabView` shows tabs: **Home**, **Chat** (if allowed), **Bus** (if allowed), **Alerts**, **Profile**. Each tab has its own `NavigationStack`. The view is keyed with `.id(user.id)` so a new account gets a completely fresh view tree.

```mermaid
stateDiagram-v2
  [*] --> launching
  launching --> signedIn : restore() ok
  launching --> signedOut : no / rejected token
  launching --> offlineLaunch : server unreachable
  offlineLaunch --> signedOut : Continue
  signedOut --> signedIn : login()
  signedIn --> signedOut : signOut() or session expired
  signedIn --> signedOut : server address changed
```

```mermaid
flowchart TD
  Phase{"AppModel.phase"}
  Phase -->|launching| Launch["LaunchView"]
  Phase -->|offlineLaunch| Offline["OfflineLaunchView"]
  Phase -->|signedOut| Login["LoginView"]
  Phase -->|signedIn| Pwd{"mustChangePassword?"}
  Pwd -->|yes| PwdView["PasswordChangeRequiredView"]
  Pwd -->|no| Gate{"push.gate"}
  Gate -->|checking| Launch
  Gate -->|"canRequest / settingsOnly"| NotifReq["NotificationRequiredView"]
  Gate -->|allowed| Tabs["MainTabView"]
  Tabs --> Home["Home: DashboardView"]
  Tabs --> Chat["Chat: ConversationsView"]
  Tabs --> Bus["Bus: BusTrackingView"]
  Tabs --> Alerts["Alerts: NotificationsView"]
  Tabs --> Profile["Profile: ProfileView"]
  Home -->|"module tile"| Dest["FeatureDestination"]
```

`MainTabView` also listens to socket events `notification` and `chat:message` and shows an `InAppBannerView` at the top (auto-hides after 4.5 s; tapping opens the Chat or Alerts tab). It skips chat messages from the conversation already open (`AppModel.openConversationId`).

### Role-based presentation
[FeatureAccess.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Authentication/FeatureAccess.swift) decides which modules to **show** for each `Role`. It mirrors `server/src/constants.js` and `middleware/coeGuard.js`. It is not security: the server still returns 403, and the app shows the server's message.

| Feature | Shown for |
|---|---|
| Notifications, Profile | everyone |
| Attendance | students (`student`, `club_admin`) → `AttendanceView`; `faculty`, `hod`, `admin`, `principal` → `StaffAttendanceView` |
| Timetable, Exams | everyone except `warden`, `security`, `alumni`, `office`, `transport` and unknown roles |
| Study materials | everyone except `warden`, `security`, `alumni`, `ao`, `coe`, `office`, `transport` and unknown roles |
| Grievances (complaints) | students only |
| Chat | everyone except `coe`, `office`, `transport` and unknown roles |
| Bus tracking | `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `transport` |

If you change roles on the server, update this file and `LogicTests` (`FeatureAccessTests`).

---

## 5. Screens

Paths are under `mobile-ios/VEXON/Features/`. Endpoints are relative to `/api` (see [API.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/API.swift)).

| Screen | File | Roles | API endpoints | Socket events |
|---|---|---|---|---|
| Launch / Offline launch | `App/RootView.swift`, `Auth/LoginView.swift` (`OfflineLaunchView`) | all | `POST /auth/refresh` (via `restore`) | — |
| Sign in + Server address | `Auth/LoginView.swift` (`LoginView`, `LoginFormModel`, `ServerSettingsView`) | all | `POST /auth/login` | — |
| Forced password change | `Auth/PasswordChangeRequiredView.swift` | accounts with `mustChangePassword` | `POST /auth/change-password` | — |
| Notifications required | `Notifications/NotificationRequiredView.swift` | all signed in | — (system permission) | — |
| Dashboard (Home) | `Dashboard/DashboardView.swift` | all | `GET /timetable/current`, `GET /attendance/my` (students) | `attendance:updated`, `timetable:updated` |
| Attendance (student) | `Attendance/AttendanceView.swift` | student, club_admin | `GET /attendance/my?range=&semester=`, `GET /attendance/records` | `attendance:updated` |
| Attendance (staff) | `Attendance/StaffAttendanceView.swift` | faculty, hod, admin, principal | `GET /attendance/my-periods`, `GET /attendance/roster`, `POST /attendance/mark`, `GET`/`PUT /attendance/flow` (PUT = principal), `GET /subjects` | `attendance:updated`, `timetable:updated` |
| Timetable / Exams | `Timetable/TimetableView.swift` | see §4 | `GET /timetable`, `GET /exams` | `exam:updated` |
| Study materials | `StudyMaterials/StudyMaterialsView.swift` | see §4 | `GET /study-materials`, `GET /study-materials/filters` | — |
| Grievances | `Complaints/ComplaintsView.swift` (`ComplaintsView`, `NewComplaintView`) | students | `GET /complaints`, `POST /complaints`, `PATCH /complaints/:id/cancel` | `complaint:updated` |
| Conversations | `Chat/ConversationsView.swift` | see §4 | `GET /chat/conversations?search=` | — |
| Chat thread | `Chat/ChatThreadView.swift` (`ChatThreadModel`) | see §4 | `GET`/`POST /chat/conversations/:id/messages`, `PATCH /chat/conversations/:id/read` | emits `chat:join` (ack), `chat:leave`; receives `chat:message` |
| Notifications (Alerts) | `Notifications/NotificationsView.swift` | all | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` | `notification` |
| Notification settings | `Notifications/NotificationsView.swift` (`NotificationSettingsView`) | all | `GET`/`PUT /notifications/preferences` | — |
| Profile | `Profile/ProfileView.swift` | all | `GET /auth/me` (via `AppModel.reloadUser`), `GET /study-materials/my-assignments` (faculty) | — |
| About / Terms / Privacy | `Legal/LegalViews.swift` | all (reached from Profile) | `GET /legal/policies/terms`, `GET /legal/policies/privacy` (no token) | — |
| Bus tracking map | `BusTracking/BusTrackingView.swift`, `BusMapView.swift`, `BusMarker.swift`, `BusTrackingModel.swift` | see §4 | `GET /transport/config`, `/transport/buses`, `/transport/buses/:id?stopId=`, `/transport/search?q=`, `/transport/me`, `PATCH /transport/trips/:id/direction` | emits `transport:subscribe` (ack) / `transport:unsubscribe` with `"all"`; receives `bus:location`, `bus:trip`, `bus:journey` |
| Staff trip sharing | `BusTracking/TripSharingService.swift` (card in `BusTrackingView`) | staff when `/transport/config` returns `canShare` | `POST /transport/trips`, `POST /transport/trips/:id/locations`, `POST /transport/trips/:id/stop` | — |
| Journey history | `BusTracking/TransportHistoryView.swift` | from the bus map menu | `GET /transport/history/trips`, `GET /transport/history/trips/:id` | — |

Sign-out (`POST /auth/logout`) is in `ProfileView`, and also offered on `NotificationRequiredView`.

---

## 6. Networking, session and errors

### What it is / where
[APIClient.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/APIClient.swift) is the only code that talks HTTP. Each call is an `Endpoint<Response>` built by a function in `API` (`API.swift`), e.g. `try await model.client.send(API.timetable())`.

### How it works
- Every request sends `Accept: application/json`, `x-client-platform: mobile`, `x-device-name: Apple iPhone` (a fixed generic label, never the user's device name) and `Authorization: Bearer <access token>` when signed in.
- Because of `x-client-platform: mobile`, the server returns the **refresh token in the response body** and creates a mobile session (see the auth chapter for the server side).
- **Access token**: memory only (actor property). **Refresh token**: Keychain only (`SecureStoreKey.refreshToken`).
- **401 handling**: `refreshSession()` is *single-flight* — concurrent 401s share one `POST /auth/refresh`, because the server rotates the refresh token and revokes the session if an old token is replayed. Then the original request is replayed once. `/auth/login`, `/auth/refresh`, `/auth/logout` never trigger a refresh.
- A rejected refresh (401) clears the token and emits `SessionEvent.expired`; `AppModel` then shows `LoginView(sessionEnded: true)`. A network failure during refresh keeps the token (offline, not signed out).
- **Retries**: only GET requests, at most 2 retries with exponential back-off (0.5 s, 1 s), after network errors, timeouts or 502/503/504. POST/PUT/PATCH are **never** retried automatically.
- `SessionEvent.reachability(Bool)` drives the "Offline — reconnecting…" pill in `RootView`.

```mermaid
sequenceDiagram
  participant V as "Screen"
  participant C as "APIClient (actor)"
  participant K as "Keychain"
  participant S as "Server /api"
  V->>C: "send(API.x())"
  C->>S: "GET /x + Bearer access"
  S-->>C: "401"
  C->>K: "read refreshToken"
  C->>S: "POST /auth/refresh {refreshToken}"
  alt refreshed
    S-->>C: "200 {accessToken, refreshToken, user}"
    C->>K: "save new refreshToken"
    C->>S: "GET /x (replay)"
    S-->>C: "200"
    C-->>V: "decoded result"
  else rejected
    S-->>C: "401"
    C->>K: "delete refreshToken"
    C-->>V: "APIError.unauthorized + SessionEvent.expired"
  end
```

### Errors
[APIError.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Errors/APIError.swift) maps status codes: 400/422 → `validation` (with per-field messages), 401 `unauthorized`, 403 `forbidden`, 404 `notFound`, 409 `conflict`, 423 `locked`, 429 `rateLimited`, 5xx `server`, plus `notConfigured`, `network`, `timeout`, `cancelled`, `decoding`. The server's own `message` is shown as-is. Screens use `LoadState` / `LoadStateView` / `ErrorStateView` from [LoadState.swift](../mobile-ios/VEXON/Core/DesignSystem/LoadState.swift) for loading, empty and error states.

---

## 7. Real-time (Socket.IO)

[RealtimeClient.swift](../mobile-ios/VEXON/Core/Networking/RealtimeClient.swift) holds **one** connection per signed-in session (`AppModel.connectRealtime`).

- Connects to the server root with `forceWebsockets`, auto-reconnect (1–10 s) and the handshake payload `{ token: <access token> }`.
- An `unauthorized` connect error, or `io server disconnect`, triggers `reauthenticate` → `APIClient.refreshSession()` → reconnect with the new token. If the session is expired, `AppModel` signs out.
- `events()` returns an `AsyncStream<RealtimeEvent>`; any screen can `for await` it. Synthetic events `connect` and `disconnect` are also broadcast, so features re-join rooms after every reconnect.
- `emitWithAck` waits at most 5 s for the server's acknowledgement.
- `resume()` reconnects when the app returns to the foreground.

| Event | Direction | Used by |
|---|---|---|
| `notification` | server → app | `NotificationsView`, `MainTabView` banner |
| `chat:message` | server → app | `ChatThreadView`, `MainTabView` banner |
| `chat:join` (ack) / `chat:leave` | app → server, payload = conversation id | `ChatThreadView` |
| `transport:subscribe` (ack) / `transport:unsubscribe` | app → server, payload `"all"` | `BusTrackingModel` |
| `bus:location`, `bus:trip`, `bus:journey` | server → app | `BusTrackingModel` |
| `attendance:updated` | server → app | `AttendanceView`, `StaffAttendanceView`, `DashboardView` |
| `timetable:updated` | server → app | `StaffAttendanceView`, `DashboardView` |
| `exam:updated` | server → app | `TimetableView` |
| `complaint:updated` | server → app | `ComplaintsView` |

The server side of these events lives in `server/src/config/socket.js` (join/leave/subscribe handlers) and the controllers/services that emit them (see the server and real-time chapters).

---

## 8. Push notifications and deep links

### What exists
- [PushManager.swift](../mobile-ios/VEXON/Core/Notifications/PushManager.swift) reads `UNUserNotificationCenter` settings at launch and on every return to the foreground, asks for permission **only** after a tap, and calls `registerForRemoteNotifications()` once authorised.
- [NotificationGate.swift](../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Notifications/NotificationGate.swift) turns the authorisation into a gate state: `authorized`/`ephemeral` → `allowed`; `notDetermined`/`provisional` → `canRequest`; `denied`/unknown → `settingsOnly`; not yet read → `checking`. **Notifications are mandatory once signed in**: `RootView` shows `NotificationRequiredView` instead of the tabs until the gate is `allowed`.
- The `AppDelegate` (same file) receives the APNs token and shows remote notifications only in the Notification Centre list while the app is open (in-app banners come from the socket instead).

### What does NOT exist (important)
- `PushManager.backendSupportsAPNs = false`. The APNs token is **never sent to the server**. The server's device-token storage and sender are Firebase Cloud Messaging for Android (data-only messages, which iOS would not display). There is no Firebase SDK, no `GoogleService-Info.plist` (it is git-ignored), and no `aps-environment` entitlement in this project.
- So on iPhone, notifications work **only while the app is running** (socket + in-app list). There are no lock-screen pushes.
- To enable real push: add server support (an APNs sender with a `.p8` key kept on the server, or FCM for iOS with notification payloads), register the token, add the Push Notifications capability, and flip `backendSupportsAPNs`. Not confirmed from code which server endpoint the token would go to on iOS (the README mentions `/devices`; the server's `TERMS_OPEN` list mentions `/auth/push-token`) — check the server's push chapter before implementing.

```mermaid
sequenceDiagram
  participant U as "User"
  participant R as "RootView"
  participant P as "PushManager"
  participant N as "iOS UNUserNotificationCenter"
  participant A as "APNs"
  R->>P: "refreshStatus() at launch / foreground"
  P->>N: "notificationSettings()"
  N-->>P: "notDetermined"
  R->>U: "NotificationRequiredView"
  U->>P: "tap Enable"
  P->>N: "requestAuthorization(alert, badge, sound)"
  N-->>P: "authorized"
  P->>A: "registerForRemoteNotifications()"
  A-->>P: "device token (kept locally, NOT uploaded)"
  R->>U: "MainTabView"
```

### Deep links
**None.** There is no URL scheme, no universal links, and notification `link` values are not opened. Tapping an in-app banner only switches to the Chat or Alerts tab.

---

## 9. Bus tracking and location

- `BusTrackingModel` loads `/transport/config` (map style URL, `canShare`), `/transport/buses`, then subscribes to `transport:subscribe` with `"all"`. Live `bus:location` fixes go through `FixGate.accept` (ignores older/invalid fixes). Freshness (live → stale → offline) is re-evaluated every 5 s on the device.
- `BusMapView` wraps MapLibre (`UIViewRepresentable`); `BusMarker.swift` draws the bus icon (same geometry as Android `BusIcon.kt` and web `busMarker.js`), stops, route lines and the student dot.
- The ETA comes **only from the server** (`GET /transport/buses/:id?stopId=`); the app shows the server's reason when unavailable.
- `StudentLocator` gets the user's position once per "My location" tap; it is never sent to the server.
- `TripSharingService` (staff fallback when a bus has no tracker): `POST /transport/trips`, then batches of up to 20 fixes every 5 s via `TripFixBuffer`; uses background location (`allowsBackgroundLocationUpdates`, blue indicator). It stops on End trip, sign-out, session expiry, permission loss, or server answers `trip_not_active` / 403 / 404. It lives on `AppModel` so it keeps running while the user switches tabs.
- Info.plist declares `UIBackgroundModes: location` and `NSLocationWhenInUseUsageDescription`. App Review will ask why; the institution must approve this policy.

---

## 10. Build, sign, archive, TestFlight

**Requires a Mac with Xcode 16+ and an Apple Developer Program account.** None of these steps has been run yet for this project (README "Verification status").

1. `cp Config/Local.xcconfig.example Config/Local.xcconfig` and set `VEXON_DEVELOPMENT_TEAM` (your Team ID) and, if needed, a unique `VEXON_BUNDLE_ID`.
2. Replace the Release `VEXON_API_BASE_URL` placeholder (`vexon.example.edu`) with the real HTTPS server — in `Local.xcconfig` or `Release.xcconfig`. Otherwise the Release app cannot reach any server until the user types one.
3. Add a 1024×1024 app icon to `VEXON/Resources/Assets.xcassets/AppIcon.appiconset` (the slot is empty).
4. Bump `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` in `project.yml` for every upload, then `bash Scripts/generate-project.sh`.
5. In Xcode: select **Any iOS Device (arm64)** → *Product → Archive* (the scheme's Archive uses Release). Signing is Automatic.
6. In the Organizer: *Distribute App → App Store Connect → Upload*. Then in App Store Connect add the build to TestFlight, fill in export compliance (`ITSAppUsesNonExemptEncryption = false` is already in Info.plist), privacy answers (see `PrivacyInfo.xcprivacy`) and the background-location justification.

Never commit `.p12`, `.p8`, `.mobileprovision`, `.cer` or `GoogleService-Info.plist` — `.gitignore` already blocks them.

---

## 11. CI: `.github/workflows/ios.yml`

[ios.yml](../.github/workflows/ios.yml) runs on `workflow_dispatch` and on pushes that touch `mobile-ios/**` or the workflow itself. It needs **no secrets** and does **not** sign or upload to App Store Connect.

```mermaid
flowchart TD
  A["checkout"] --> B["Select newest Xcode 16"]
  B --> C["Pick first available iPhone simulator"]
  C --> D["brew install xcodegen + generate-project.sh"]
  D --> E["swift test in Packages/VEXONKit<br/>(continue-on-error)"]
  E --> F["xcodebuild build Debug, unsigned"]
  F --> G["xcodebuild test (unit + UI)<br/>(continue-on-error)"]
  G --> H["Boot simulator, install, launch,<br/>screenshot launch.png"]
  H --> I["Appetize build: generic simulator,<br/>arm64+x86_64, API = https://jnn.onrender.com"]
  I --> J["Upload artifacts: ios-appetize-app,<br/>ios-screenshots, ios-build-log, ios-xcresult"]
```

Notes:
- Runner `macos-15`, timeout 45 min, concurrency group per ref (older runs are cancelled).
- Package tests and app tests use `continue-on-error`, so **a green run does not prove the tests passed** — open the `ios-build-log` / `ios-xcresult` artifacts.
- The Appetize step overrides `VEXON_API_BASE_URL` on the command line so the browser-hosted simulator build points at the deployed server. Upload `VEXON-simulator.zip` to appetize.io to try the app without a Mac.

---

## 12. Tests

| Suite | Framework | Location | What it covers |
|---|---|---|---|
| VEXONKitTests | Swift Testing | `Packages/VEXONKit/Tests/VEXONKitTests/` | API client (headers, single-flight refresh, retries, logout, server change), decoding of real payload shapes, error mapping, bus maths, trip buffer, feature access, redaction, legal, password rules, notification gate, journey formatting. `Support.swift` has `MockTransport` and fixtures. |
| VEXONTests | Swift Testing | `VEXONTests/AppModelTests.swift` | `BusTrackingModel` (snapshot, live fixes, stale/offline, 403/404), `LoginFormModel` (validation, lockout, attempts), `ChatThreadModel` merge/order. Uses a `StubTransport`. |
| VEXONUITests | XCTest | `VEXONUITests/LaunchUITests.swift` | Launch shows sign-in; empty submit validates without network; server sheet rejects an invalid address. Launched with `-ui-testing` (in-memory secure store, no saved session). |

How to run:

```bash
bash mobile-ios/Scripts/test-kit.sh                 # VEXONKit: Mac, Linux, or Windows with Swift
bash mobile-ios/Scripts/test-app.sh "iPhone 16"     # app unit + UI tests (Mac)
```

```powershell
powershell -ExecutionPolicy Bypass -File mobile-ios\Scripts\test-kit.ps1   # Windows
```

All test data is synthetic. The README records 47 VEXONKit tests passing on Windows (Swift 6.4.1); app and UI tests have not been run yet.

---

## 13. Feature parity with Android

The iOS app is a **subset** of the Android app (`mobile-kotlin/`). Shared: sign-in with mobile sessions, dashboard, student and staff attendance, timetable/exams, study materials, student grievances, chat (existing conversations), notifications + preferences, profile, legal pages, bus tracking with staff trip sharing and journey history.

Present on Android but **not** on iOS (from the README and the Android `screens/` folder): push notifications (Android uses FCM), notification deep links, gate pass and gate pass tracking, fast gate scanning (camera/QR), OD/leave, attendance correction requests and staff reports, lost & found, achievements, skill wallet, alumni, explore/community, transport administration, complaint authority actions and attachments, creating chats/groups, chat attachments, profile editing, voluntary password change, session management.

**First-sign-in Terms acceptance gap (verify before release).** The server's `firstSignInTermsGate` (`server/src/middleware/platform.js`) says new chairman, AO, faculty, principal, dean and HOD accounts must accept the Terms at first sign-in "on every client (web, Android, iOS)", and blocks other routes with `403 TERMS_ACCEPTANCE_REQUIRED`. The iOS `User` model has no `termsAcceptancePending` field and there is no acceptance screen. Not confirmed by running it, but from the code such a new staff account on iOS would see 403 messages (including on the forced password change, which is not in `FIRST_SIGN_IN_OPEN`) until it accepts the Terms on web or Android.

---

## 14. How to add a new screen safely

1. **Endpoint**: add a `static func` to `API` in `API.swift` returning `Endpoint<YourModel>`. Use the exact server path (relative to `/api`). Use GET for reads only — GETs are retried automatically.
2. **Model**: add a `Decodable & Sendable` struct in `Packages/VEXONKit/Sources/VEXONKit/Models/`. Make optional any field the server might omit. Add a decoding test in `DecodingTests.swift` with a payload copied from the controller.
3. **Role visibility**: if it is a new module, add a case to `Feature` and a rule in `FeatureAccess.allows`, mirroring the server's role constants. Add it to `FeatureDestination` in `DashboardView.swift` (and to the `modules` filter there) or to `MainTabView`.
4. **View**: create `VEXON/Features/<Area>/<Name>View.swift`. Read `@Environment(AppModel.self) private var model`, call `try await model.client.send(API.yourEndpoint())` from `.task`, and render through `LoadState` / `LoadStateView`. Use `.screenBackground()` / `.glassList()` and `.card()` from the design system — do not draw your own backgrounds.
5. **Live updates**: `for await event in model.realtime.events()` inside a `.task`; re-join rooms on `"connect"`; leave rooms on disappear.
6. Disable submit buttons while a write is in flight (writes are not retried and must not be double-sent).
7. Run `xcodegen generate` (new file), build, and run `Scripts/test-kit.sh` + `Scripts/test-app.sh`.

---

## 15. Common problems

| Problem | Cause / fix |
|---|---|
| New `.swift` file "not found" / not compiled | The `.xcodeproj` is generated. Run `bash Scripts/generate-project.sh` again. Never edit the `.xcodeproj` by hand — changes are lost on the next generate. |
| `xcodegen: command not found` | `brew install xcodegen`. |
| `Permission denied` running a script | The executable bit is lost on Windows checkouts. Run with `bash Scripts/...`. |
| Package resolution fails | Needs internet to fetch MapLibre / Socket.IO. *File → Packages → Reset Package Caches*. `Package.resolved` is git-ignored, so versions float within the `from:` ranges. |
| Signing error "No account for team" / bundle id taken | Set `VEXON_DEVELOPMENT_TEAM` and a unique `VEXON_BUNDLE_ID` in `Config/Local.xcconfig`, regenerate. |
| A URL in an xcconfig is cut off at `//` | xcconfig treats `//` as a comment. Write `https:$(SLASH)$(SLASH)host`. |
| App says "No VEXON server is configured" | `VEXONAPIBaseURL` was empty or invalid (e.g. an `http://` URL in Release). Fix the xcconfig or set the address on the sign-in screen. |
| Phone cannot reach `localhost:5000` | `localhost` is the phone itself. Use the Mac's LAN address via the **Server** button (Debug builds accept `http://`). |
| Release build refuses `http://` | By design (`VEXON_ALLOW_INSECURE_HTTP = NO`). Use HTTPS. |
| Signed out after changing the server | By design: a session belongs to one server. |
| Strict-concurrency compile errors in MapLibre / Socket.IO callbacks | Expected on the first Xcode build (code was written without a compiler). Callbacks use `MainActor.assumeIsolated`; adjust signatures to the installed package versions. |
| Liquid Glass code not compiled | Only compiled with Xcode 26 (`#if compiler(>=6.2)`); older Xcode uses a blurred material fallback. |
| No lock-screen notifications | Expected — the server has no iOS push support yet (§8). |
| CI is green but tests failed | Test steps use `continue-on-error`; read the uploaded logs / `.xcresult`. |
| `swift test` fails on Windows with link errors | Use `Scripts/test-kit.ps1`, which loads `vcvars64.bat` and `SDKROOT`. |
