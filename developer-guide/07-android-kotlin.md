# 07 · Android App (`mobile-kotlin/`)

> **Summary.** `mobile-kotlin/` is the native Android app ("J.N.N Campus Connect", Kotlin package `com.vexon.campus`).
> It is written in Kotlin with Jetpack Compose and talks to the **same backend** as the website: the same REST endpoints under `/api`, the same Socket.io events and server-side role checks.
> It replaces the older Expo/React Native app in `mobile/` for Android users. Its code is a close port of that app, so many comments say "port of …js".
> This chapter covers the stack, the folders, how the app starts, navigation, networking, push notifications, builds and releases, tests, and common problems.
> For a per-file list see [file-map/android-kotlin.md](file-map/android-kotlin.md).

**In this chapter**

1. [What it is and where it lives](#1-what-it-is-and-where-it-lives)
2. [Tech stack](#2-tech-stack)
3. [Project structure](#3-project-structure)
4. [How the app starts](#4-how-the-app-starts)
5. [Navigation and screens](#5-navigation-and-screens)
6. [Networking: REST, auth, cache, sockets](#6-networking-rest-auth-cache-sockets)
7. [Push notifications](#7-push-notifications)
8. [Other native features (camera, location, bus map, E2E chat)](#8-other-native-features)
9. [Build variants and releases](#9-build-variants-and-releases)
10. [Tests and code checks](#10-tests-and-code-checks)
11. [How to change it safely](#11-how-to-change-it-safely)
12. [Common problems](#12-common-problems)

---

## 1. What it is and where it lives

| Item | Value (from code) |
|---|---|
| Folder | [`mobile-kotlin/`](../mobile-kotlin/) |
| Gradle root project name | `Vexon` ([settings.gradle.kts](../mobile-kotlin/settings.gradle.kts)) |
| Modules | one: `:app` |
| Kotlin namespace / package | `com.vexon.campus` |
| Application ID (release) | `com.vexon.campus` by default. It can be overridden with the Gradle property `ANDROID_PACKAGE` ([app/build.gradle.kts](../mobile-kotlin/app/build.gradle.kts)) |
| Application ID (debug) | `com.vexon.campus.native` (suffix `.native`), app name "JNN (Kotlin)" |
| App name (release) | "JNN" (`app_name` in `res/values/themes.xml`) |
| Version (on disk now) | `versionCode = 7`, `versionName = "1.0.6"` |
| SDK levels | `minSdk 26` (Android 8.0), `targetSdk 36`, `compileSdk 36` |
| Java / JVM target | 17 (`jvmToolchain(17)`) |
| Production server | `https://tech.jnn.edu.in` is the server used for current Play Store builds (passed at build time, see [section 9](#9-build-variants-and-releases)). The default in `gradle.properties` is still `https://jnn.onrender.com`. |

> **Note.** `tech.jnn.edu.in` is a **server address**, not the application ID. The application ID stays `com.vexon.campus`.

The app has no business rules of its own that the server does not repeat. Role checks in the app only hide buttons and tiles. The server makes every real decision (see "The one rule to remember" in [00-start-here.md](00-start-here.md)).

---

## 2. Tech stack

All versions come from [gradle/libs.versions.toml](../mobile-kotlin/gradle/libs.versions.toml) (a Gradle "version catalog": one file that holds every library version).

| Area | Library / tool | Version | Used in |
|---|---|---|---|
| Build | Gradle wrapper | 9.3.1 (`gradle-wrapper.properties`) | whole project |
| Build | Android Gradle Plugin (AGP) | 8.12.0 | `app/build.gradle.kts` |
| Language | Kotlin (+ Compose compiler plugin, serialization plugin) | 2.2.21 | all `.kt` files |
| UI | Jetpack Compose BOM | 2025.10.01 | all screens (`ui/`, `screens/`) |
| UI | Material 3, material-icons-extended, foundation | from BOM | `ui/Ui.kt`, screens |
| UI | `activity-compose` | 1.11.0 | `MainActivity.kt` |
| UI | `core-splashscreen` | 1.0.1 | `MainActivity.kt` (keeps splash until session restored) |
| Lifecycle | `lifecycle-runtime-compose`, `lifecycle-process` | 2.9.4 | `VexonApp.kt` (foreground / background detection) |
| Navigation | **Own code**, no Jetpack Navigation library | — | `nav/Nav.kt`, `screens/Routes.kt` |
| Coroutines | `kotlinx-coroutines-android`, `-play-services` | 1.10.2 | everywhere; `await()` on Firebase tasks |
| JSON | `kotlinx-serialization-json` (dynamic `JsonElement`, no typed models) | 1.9.0 | `core/Json.kt` |
| HTTP | OkHttp | 4.12.0 | `core/Http.kt` |
| Realtime | `io.socket:socket.io-client` (Java client) | 2.1.2 | `core/Realtime.kt` |
| Images | Coil 3 (`coil-compose`, `coil-network-okhttp`) | 3.3.0 | `VexonApp.kt` (shares the OkHttp client), `ui/Ui.kt` |
| Camera | CameraX (`camera2`, `lifecycle`, `view`) | 1.5.1 | `ui/Native.kt` (`QrScanner`) |
| QR decoding | ML Kit `barcode-scanning` | 17.3.0 | `ui/Native.kt` |
| Location | Play Services Location (fused location) | 21.3.0 | `ui/Native.kt`, `transport/TripLocationService.kt` |
| Maps | MapLibre Android SDK | 13.6.1 | `transport/BusMapController.kt`, `screens/BusTracking.kt` |
| Push | Firebase Cloud Messaging (via Firebase BOM) | BOM 34.19.0 | `push/Push.kt` |
| Crash reports | Firebase Crashlytics (+ Gradle plugin 3.0.8) | BOM 34.19.0 | `core/CrashReporter.kt` |
| Analytics | Firebase Analytics (advertising ID removed in manifest) | BOM 34.19.0 | added as dependency; ad-ID permissions are stripped |
| Google services plugin | `com.google.gms.google-services` | 4.6.0 | applied only if `app/google-services.json` exists |
| Secure storage | **Own code**: Android Keystore AES-256-GCM + SharedPreferences (no DataStore) | — | `core/SecureStore.kt` |
| Static checks | detekt / ktlint-gradle / ktlint | 1.23.8 / 14.2.0 / 1.8.0 | report only |
| Unit tests | JUnit 4 | 4.13.2 | `app/src/test` |

> **Why Firebase BOM 34.19.0?** A comment in `libs.versions.toml` says BOM 35+ needs Kotlin 2.3+. The project is on Kotlin 2.2.21. Do not bump the BOM without bumping Kotlin.

---

## 3. Project structure

```text
mobile-kotlin/
├── settings.gradle.kts        # repositories (google, mavenCentral), includes :app
├── build.gradle.kts           # declares plugins (apply false)
├── gradle.properties          # JVM args, vexon.apiUrl default, vexon.easProjectId (empty)
├── gradle/libs.versions.toml  # version catalog
├── gradle/wrapper/            # Gradle 9.3.1 wrapper
├── gradlew, gradlew.bat       # run Gradle without installing it
├── .editorconfig              # ktlint style (untracked on disk right now)
├── config/detekt/detekt.yml   # detekt rule changes (untracked on disk right now)
├── README.md                  # short build notes (partly out of date, see below)
└── app/
    ├── build.gradle.kts       # the real build: SDKs, BuildConfig, signing, splits, deps
    ├── proguard-rules.pro     # R8 keep rules for release
    ├── google-services.json   # Firebase config — git-ignored, NOT in the repo
    └── src/
        ├── main/
        │   ├── AndroidManifest.xml
        │   ├── java/com/vexon/campus/   # all Kotlin code (see below)
        │   └── res/                     # icons, splash logo, fonts, themes, backup rules
        └── test/java/com/vexon/campus/  # 18 JUnit test files
```

There is **no** `app/src/androidTest` folder (no on-device instrumentation tests), even though `testInstrumentationRunner` is set.

### Kotlin packages under `app/src/main/java/com/vexon/campus/`

| Package / file | What it holds |
|---|---|
| `VexonApp.kt` | The `Application` class. Starts SecureStore and Crashlytics, watches foreground/background, gives Coil the shared OkHttp client. |
| `MainActivity.kt` | The only Activity. Splash, theme, notification permission launcher, deep-link handling. |
| `AppRoot.kt` | Top composable: session restore, gates (terms, password, notifications), socket, push registration, the screen stack. |
| `core/` | Non-UI logic: `Api` (every endpoint), `Http` (OkHttp + auth refresh), `Query` (cache), `Realtime` (Socket.io), `Config` (server URL, online flag), `SecureStore`, `ApiPath` (safe URLs), `Json` helpers, `E2e`/`E2eCrypto` (encrypted chat), `CrashReporter`, pure helpers (`BusMath`, `Journey`, `Format`, `ReturnLocation`, `Legal`, `PasswordRule`, `ExternalLink`). |
| `nav/` | `Nav.kt`: path-based navigation stack and the `Route` parser. |
| `push/` | `Push.kt` (FCM, channels, link safety, messaging service), `NotificationGate.kt` (mandatory notifications), `IntentNonce.kt` (protects notification intents). |
| `screens/` | One file per feature area. `Routes.kt` is the route table. `Tabs.kt` holds the 5 bottom tabs. |
| `transport/` | Live bus map drawing (`BusMapController`, `BusIcon`) and the foreground location service for bus drivers (`TripLocationService`). |
| `ui/` | Design system: theme and colours (`Theme.kt`), common widgets (`Ui.kt`), form fields and dialogs (`Fields.kt`), glass look (`Glass.kt`, `Liquid.kt`), camera/location helpers (`Native.kt`), in-app notification banner (`InAppBanner.kt`). |

```mermaid
flowchart TB
  subgraph Entry["App entry"]
    VA["VexonApp.kt"]
    MA["MainActivity.kt"]
    AR["AppRoot.kt"]
  end
  subgraph NavP["nav/"]
    NAV["Nav.kt"]
  end
  subgraph Scr["screens/"]
    RT["Routes.kt"]
    TABS["Tabs.kt"]
    FEAT["feature screens<br/>GatePass, Academics, Chat, ..."]
  end
  subgraph Core["core/"]
    API["Api.kt"]
    QRY["Query.kt"]
    HTTP["Http.kt (Http + Auth)"]
    RTM["Realtime.kt"]
    CFG["Config.kt"]
    SS["SecureStore.kt"]
  end
  subgraph PushP["push/"]
    PUSH["Push.kt"]
    GATE["NotificationGate.kt"]
  end
  subgraph UIP["ui/"]
    UI["Ui.kt, Fields.kt, Theme.kt"]
  end
  VA --> SS
  MA --> AR
  AR --> NAV
  AR --> RT
  RT --> TABS
  RT --> FEAT
  FEAT --> API
  FEAT --> UI
  API --> QRY
  API --> HTTP
  HTTP --> CFG
  HTTP --> SS
  AR --> RTM
  RTM --> QRY
  AR --> PUSH
  AR --> GATE
  PUSH --> API
```

---

## 4. How the app starts

1. **Android reads [AndroidManifest.xml](../mobile-kotlin/app/src/main/AndroidManifest.xml).** It names `.VexonApp` as the `Application`, `.MainActivity` as the launcher (`singleTask`, portrait only), the `vexon://` deep-link scheme, the FCM service `.push.VexonMessagingService`, and the foreground service `.transport.TripLocationService` (type `location`).
2. **`VexonApp.onCreate()`** runs first: `SecureStore.init`, `CrashReporter.init`, and a process-lifecycle observer. When the app comes back to the foreground it reconnects the socket (`Realtime.onForeground()`), refetches visible data (`QueryClient.refetchActive()`) and re-sends the push token if stale (`Push.registerIfStale`).
3. **`MainActivity.onCreate()`** installs the splash screen. The splash stays until `Auth.state.ready` is true or the app decides it is offline. It loads the theme choice, wires the notification-permission launcher into `Push.permissionRequester`, refreshes `NotificationGate`, handles any incoming link, then calls `setContent { VexonTheme { AppRoot() } }`.
4. **`AppRoot()`** calls `AppState.restore()` once: it loads a saved server address (`ServerConfig.loadOverride()`), then tries `Auth.refreshSession()` with the refresh token from SecureStore.
   - `Offline` → shows `OfflineLaunch` ("Try again" / "Go to sign in"). The saved session is kept.
   - `Ok` or `Expired` → marks the session checked. Signed in → stack reset to `/` (tabs). Signed out → stack reset to `/login`.
5. **Gates.** When signed in, AppRoot may show a blocking screen instead of the app, in this order:
   1. `TermsAcceptanceRequiredScreen` if `user.legal.termsRequired` is true.
   2. `PasswordChangeRequiredScreen` if `user.mustChangePassword` is true.
   3. `NotificationsRequiredScreen` if notifications are not allowed (see [section 7](#7-push-notifications)).
6. **Per session side effects** (keyed on the user id): register this phone for E2E chat (`E2e.ensureDevice()`), connect the socket, set Crashlytics user id + role, register the FCM token once notifications are on, and open any pending link from a notification.

```mermaid
sequenceDiagram
  participant OS as Android
  participant App as VexonApp
  participant Act as MainActivity
  participant Root as AppRoot
  participant Auth as core/Http.kt Auth
  participant API as Server

  OS->>App: onCreate()
  App->>App: SecureStore.init, CrashReporter.init
  OS->>Act: onCreate(intent)
  Act->>Act: splash, ThemeState.init, NotificationGate.refresh, handleLink
  Act->>Root: setContent(AppRoot)
  Root->>Auth: AppState.restore() -> refreshSession()
  Auth->>API: POST /api/auth/refresh (refresh token from SecureStore)
  alt network down / 5xx
    API-->>Auth: error
    Root->>Root: show OfflineLaunch
  else 401
    API-->>Auth: 401
    Auth->>Auth: clear refresh token
    Root->>Root: Nav.resetSignedOut() -> /login
  else ok
    API-->>Auth: user, accessToken, new refreshToken
    Root->>Root: gates, then Nav.resetSignedIn() -> tabs
    Root->>API: socket connect, POST /api/devices, POST /api/chat/e2e/devices
  end
```

### Gate state machine (from `AppRoot.kt`)

```mermaid
stateDiagram-v2
  [*] --> Restoring
  Restoring --> OfflineLaunch : refresh Offline
  OfflineLaunch --> Restoring : Try again
  OfflineLaunch --> SignedOut : Go to sign in
  Restoring --> SignedOut : no token or 401
  Restoring --> SignedIn : refresh Ok
  SignedOut --> SignedIn : login
  SignedIn --> TermsGate : termsRequired
  SignedIn --> PasswordGate : mustChangePassword
  SignedIn --> NotificationsGate : notifications off
  SignedIn --> App : no gate
  TermsGate --> SignedIn : accepted
  PasswordGate --> SignedIn : changed
  NotificationsGate --> SignedIn : enabled
  App --> SignedOut : sign out or session expired
```

---

## 5. Navigation and screens

### How navigation works

- There is **no** Jetpack Navigation library. [nav/Nav.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/nav/Nav.kt) keeps a list (`Nav.stack`) of `Entry(id, Route)`. A `Route` is parsed from a path string such as `/gate-pass/123?tab=review`.
- The paths copy the Expo Router paths and the website paths, so links sent by the server (for example in notifications) work unchanged.
- `Nav.push(link)`, `Nav.replace(link)`, `Nav.back()`. Pushing a tab path (`/`, `/chat`, `/campus`, `/notifications`, `/profile`) just switches tab. Pushing the same link twice is ignored.
- `AppRoot`'s `StackHost` draws every entry. Screens under the top one stay composed (so scroll position and typed text are kept) but are hidden. New screens slide in from the right.
- [screens/Routes.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Routes.kt) `RouteContent(route)` is one big `when` that maps a path to a composable. Unknown paths show `NotFoundScreen` ("Open this on the web").

### Bottom tabs (`screens/Tabs.kt`)

| Tab | Path | Composable | Notes |
|---|---|---|---|
| Home | `/` | `HomeScreen` | Different home per role: `SecurityHome`, `AlumniHome`, `CoeHome`, `OfficeHome`, `TransportHome`, otherwise `GeneralHome` |
| Chat | `/chat` | `ChatListScreen` | Hidden for `coe`, `office`, `transport` |
| Campus | `/campus` | `CampusScreen` | Grid of feature tiles, filtered by role (rules below). Hidden for `coe`, `office`, `transport` |
| Alerts | `/notifications` | `NotificationsScreen` | |
| Profile | `/profile` | `ProfileScreen` | Sign out calls `POST /auth/logout` with the refresh token and push token |

**Campus tile rules** (`CampusScreen` in `Tabs.kt`; the server enforces the same):

- `security` does not see: timetable, study materials, attendance, events, clubs, announcements, discussions, complaints, alumni, holidays.
- `warden` and `security` do not see timetable, study materials, holidays.
- `alumni` does not see timetable, attendance, study materials, gate pass, lost & found, complaints, holidays. Alumni Network is moved first.
- OD & Leave: students (`student`, `club_admin`) and `faculty`, `hod`, `principal`, `admin`.
- Hostel: `HOSTEL_ROLES` = `admin`, `principal`, `dean`, `ao`, `chairman`, `warden`.
- Skill Wallet: students only. Achievements: hidden for `warden`, `security`.
- Bus tracking: `TRANSPORT_VIEW` (defined in `Exams.kt`).
- People: `faculty`, `hod` and `COLLEGE_WIDE` (`admin`, `principal`, `chairman`, `dean`, `ao`).
- "Create login" tile: `admin` only. "My class" tile: faculty who are class in-charge (`isClassInCharge`).

### Screen table

"Roles" means who can reach the screen from the app UI; "All" means every signed-in role that has the tile. Endpoints are relative to `/api` and are taken from the `Api.*` functions each screen file calls.

| Path | Composable | File | Roles (app UI) | Main endpoints |
|---|---|---|---|---|
| `/login` | `LoginScreen` | Login.kt | signed out | `POST /auth/login` (then saves the refresh token) |
| `/forgot-password` | `ForgotPasswordScreen` | Login.kt | signed out | none. Email reset is retired; the screen only says "Contact your Class In-Charge or Admin" |
| `/` | `TabsScreen` → Home/Chat/Campus/Alerts/Profile | Tabs.kt | All | `/dashboard`, `/chat/unread`, `/chat/conversations`, `/notifications`, `PATCH /notifications/:id/read`, `/notifications/read-all`, `PUT /users/me`, `/uploads` (avatar), `/timetable/current`, `/attendance/my`, `/attendance/summary`, `/exams`, `/gate-pass`, `/gate-pass/dashboard/security`, `/transport/me`, `/alumni` dashboard |
| `/about`, `/terms`, `/privacy-policy` | `AboutAppScreen`, `PolicyScreen` | Legal.kt | All (also signed out) | `GET /legal/policies/:id` |
| (gate) | `TermsAcceptanceRequiredScreen` | Legal.kt | accounts with `termsRequired` | `POST /legal/accept` |
| (gate) | `PasswordChangeRequiredScreen` | Account.kt | accounts with `mustChangePassword` | `POST /auth/change-password` |
| (gate) | `NotificationsRequiredScreen` | NotificationSettings.kt | signed in, notifications off | none (Android settings) |
| `/settings/security` | `SecuritySettingsScreen` | Account.kt | All | `/auth/sessions`, `DELETE /auth/sessions/:id`, `/auth/sessions/revoke-others`, `/auth/login-history`, `/auth/change-password` |
| `/settings/notifications` | `NotificationSettingsScreen` | NotificationSettings.kt | All | `GET/PUT /notifications/preferences` |
| `/admin/create-user` | `CreateUserScreen` | Account.kt | `admin` | `GET /admin/my-policies`, `POST /admin/users` |
| `/announcements` | `AnnouncementsScreen` | Community.kt | not security | `/announcements`, `PATCH /announcements/:id/pin`, `DELETE /announcements/:id`, `POST /announcements` (form in Parity.kt) |
| `/clubs`, `/clubs/:id` | `ClubsScreen`, `ClubDetailScreen` | Community.kt | not security | `/clubs`, `/clubs/:id`, `/clubs/:id/join`, `/clubs/:id/leave` |
| `/events`, `/events/:id` | `EventsScreen`, `EventDetailScreen` | Community.kt | not security | `/events`, `/events/:id`, `/events/:id/register`, `/events/:id/participants`, event attendance |
| `/discussions`, `/discussions/new`, `/discussions/:id` | `DiscussionsScreen`, `NewDiscussionScreen`, `DiscussionDetailScreen` | Community.kt | not security | `/discussions`, `/discussions/:id/replies`, `/discussions/:id/upvote`; socket room `discussion:join` |
| `/people/:id` | `PersonScreen` | Explore.kt | All | `GET /users/:id`, `POST /chat/conversations` |
| `/calendar` | `CalendarScreen` | Explore.kt | All | `/events`, `/holidays` |
| `/study-materials` | `StudyMaterialsScreen` | Explore.kt | not warden / security / alumni; upload: `faculty`, `hod` | `/study-materials`, `/study-materials/filters`, `/ai/study-assistant/chat` (90 s timeout), `/ai/study-assistant/conversations/:id`, `/uploads?kind=document` |
| `/lost-found`, `/lost-found/new`, `/lost-found/:id` | `LostFoundScreen`, `ReportItemScreen`, `LostFoundItemScreen` | LostFound.kt | not alumni | `/lost-found`, `/lost-found/:id`, `/lost-found/:id/matches`, `PATCH /lost-found/:id/status`, `/uploads` |
| `/chat/new`, `/chat/:id` | `NewChatScreen`, `ThreadScreen` | Chat.kt | not coe/office/transport | `/chat/conversations`, `/chat/conversations/:id/messages`, `/users`, `/users/people-filters`, `/chat/group-class`, `/chat/conversations/:id/e2e-keys`; socket events `chat:*`, `presence:update` |
| `/timetable` | `TimetableScreen` | Academics.kt | not warden / security / alumni | `/timetable`, `/timetable/master`, `/timetable/faculty-availability` |
| `/attendance`, `/attendance/corrections` | `AttendanceScreen` | Academics.kt (+ tabs in AttendanceTools.kt) | not security / alumni; marking: staff | `/attendance/my`, `/attendance/roster`, `/attendance/mark`, `/attendance/my-periods`, `/attendance/summary*`, `/attendance/reports/*`, `/attendance/corrections`, `/attendance/faculty/*`, `/attendance/flow`, `/attendance/low`, `/attendance/notify/:id`, `/attendance/my-classes*` |
| `/od-leave` (also `/attendance?tab=od-leave`) | `OdLeaveScreen` | Parity.kt | students apply; `faculty`, `hod`, `principal`, `admin` review | `/attendance/od-leave/my`, `/attendance/od-leave/reviews`, `POST /attendance/od-leave`, `PATCH .../review`, `PATCH .../cancel`, `/uploads?kind=document` |
| `/hostel` | `HostelScreen` | Parity.kt | `HOSTEL_ROLES` | `/hostel/summary`, `/hostel/students` |
| `/class/students` | `ClassStudentsScreen` | Parity.kt | class in-charge faculty | `/class-students`, `/class-students/:id`, `POST /users/:id/reset-password` |
| `/sos` | `SosScreen` | Parity.kt | All raise; responders `security`, `admin`, `hod`, `principal`, `chairman` | `/sos`, `PATCH /sos/:id/ack`, `PATCH /sos/:id/resolve` |
| `/gate-pass` | `GatePassScreen` | GatePass.kt | not alumni. Students: own passes. `security`: Security console (with Fast scan). Others: staff review | `/gate-pass`, `/gate-pass/dashboard`, `/gate-pass/dashboard/security`, `/gate-pass/:id/*-review`, parent OTP endpoints |
| `/gate-pass/new` | `NewGatePassScreen` | GatePass.kt | students (and staff for emergency/outing variants) | `POST /gate-pass`, `/gate-pass/emergency`, `/gate-pass/outing`, `/uploads` |
| `/gate-pass/in`, `/gate-pass/out` | `GateVerifyScreen` | GatePass.kt | `security` | `POST /gate-pass/verify`, `PATCH /gate-pass/:id/out`, `PATCH /gate-pass/:id/in`, `POST /gate-pass/return/verify`, `POST /gate-scanner/scans` (Fast scan) |
| `/gate-pass/students/:view` (`in`, `out`, `left`) | `GateStudentsScreen` | GatePass.kt | `security` | `/gate-pass/dashboard/security/students` |
| `/gate-pass/:id` | `GatePassDetailScreen` | GatePass.kt | owner and reviewers (server checks) | `/gate-pass/:id`, `/gate-pass/:id/qr`, `/gate-pass/:id/return-credential`, `/gate-pass/:id/return-location/verify`, `/gate-pass/:id/cancel`, `/gate-pass/:id/revoke` |
| `/gate-pass/mass` | `MassOutpassScreen` | Parity.kt | staff; bind groups `BIND_ROLES` (`faculty`, `hod`, `principal`, `admin`) | `/gate-pass/mass-approve`, `/gate-pass/bind-groups*`, `/gate-pass/:id/bind` |
| `/complaints`, `/complaints/new`, `/complaints/:id` | `ComplaintsScreen`, `RegisterComplaintScreen`, `ComplaintDetailScreen` | Complaints.kt | not security / alumni | `/complaints`, `/complaints/dashboard`, `/complaints/:id/*`, `/uploads` |
| `/achievements`, `/achievements/new`, `/achievements/:id`, `/achievements/:id/edit` | `AchievementsScreen`, `AchievementFormScreen`, `AchievementDetailScreen` | Achievements.kt | not warden / security | `/achievements*` (list, dashboard, stats, students, CRUD, restore, feature, congratulate, hide requests), `/uploads` |
| `/holidays` | `HolidaysScreen` | AttendanceTools.kt | not warden / security / alumni | `/holidays`, `/holidays/options`, CRUD |
| `/exams` | `ExamTimetableScreen` | Exams.kt | All with access | `/exams` |
| `/transport` | `BusTrackingScreen` | BusTracking.kt | `TRANSPORT_VIEW` | `/transport/config`, `/transport/buses`, `/transport/buses/:id`, `/transport/search`, `/transport/me`, `POST /transport/trips`, `.../direction`, `.../stop`; socket `transport:subscribe`, `bus:location`, `bus:trip`, `bus:journey` |
| `/transport/history`, `/transport/history/:id` | `TransportHistoryScreen`, `TransportHistoryTripScreen` | TransportHistory.kt | Not confirmed from code (no role check in the screen; server decides) | `/transport/history/trips`, `/transport/history/trips/:id` |
| `/people` | `PeopleScreen` | AttendanceTools.kt | `faculty`, `hod`, `COLLEGE_WIDE` | `/users`, `/users/people-filters` |
| `/skill-wallet`, `/skill-wallet/new`, `/skill-wallet/projects/:id` | `SkillWalletScreen`, `NewSwProjectScreen`, `SwProjectScreen` | SkillWallet.kt | students | `/skill-wallet/config`, `/skill-wallet/projects*`, `/skill-wallet/invitations*` |
| `/alumni` and sub-paths | `AlumniScreen`, `AlumniProfileScreen`, `PostJobScreen` | Alumni.kt | not security | `/alumni*`, `/mentorship-requests*` |
| `/alumni/jobs/:id`, `/alumni/events/new`, `/alumni/events/:id`, `/alumni/sessions`, `/alumni/sessions/book`, `/alumni/chapters/:slug`, `/alumni/admin/analytics`, `/alumni/admin/verification` | `AlumniJobDetailScreen`, `HostAlumniEventScreen`, `AlumniEventDetailScreen`, `MentorshipSessionsScreen`, `BookSessionScreen`, `ChapterWallScreen`, `AlumniAnalyticsScreen`, `AlumniVerificationScreen` | AlumniMore.kt | alumni / students / staff as the server allows | `/alumni/jobs*`, `/alumni/job-applications*`, `/alumni/events*`, `/mentorship/slots`, `/mentorship/sessions*`, `/alumni/chapters*`, `/alumni/analytics` |
| anything else | `NotFoundScreen` | Routes.kt | — | — |

---

## 6. Networking: REST, auth, cache, sockets

### 6.1 Which server the app talks to

The base URL is chosen in this order ([core/Config.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Config.kt) `ServerConfig`, and `setting()` in `app/build.gradle.kts`):

1. **A server address saved on the phone**, stored encrypted in SecureStore under the key `vexon.serverUrl` and read at launch by `ServerConfig.loadOverride()`. `ServerConfig.setServerUrl()` and `ServerConfig.checkServer()` (which calls `GET {url}/api/health` and expects `{"status":"ok"}`) exist, **but no screen calls them in the current code**. So in practice there is no in-app way to change the server; the build-time value is used. (The README and comments still mention a "Server" setting on the login screen.)
2. **Build time value** → `BuildConfig.API_URL`, from (first non-blank wins):
   `-Pvexon.apiUrl=…` → env `VEXON_API_URL` → env `EXPO_PUBLIC_API_URL` → `vexon.apiUrl` in `gradle.properties` (currently `https://jnn.onrender.com`).
3. **Debug build with nothing set** → `http://10.0.2.2:5000` (the PC running the server, as seen from the Android emulator). Because `gradle.properties` already has a value, this fallback is only used if you blank it.

A trailing `/` or `/api` is removed. Every request goes to `{base}/api{path}`.

**Plain HTTP:** release builds allow `http://` only when the configured URL starts with `http://` (`usesCleartextTraffic` manifest placeholder). Debug builds always allow it.

### 6.2 Request flow (`core/Http.kt`)

- One shared `OkHttpClient` (connect 15 s, read 30 s, call 20 s).
- Every request sends `x-client-platform: mobile` and `x-device-name: <manufacturer model>`. With `x-client-platform: mobile` the server returns the refresh token in the JSON body instead of a cookie.
- `Authorization: Bearer <accessToken>`; the access token is kept in memory only (`Auth.state`).
- URLs are built segment by segment by [core/ApiPath.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/ApiPath.kt). Every id in a path goes through `oid()`, `slug()` or `keyword()`. A bad id means **no request is sent** and the user sees "This item could not be opened (invalid link)".
- **401 handling:** the request triggers `Auth.refreshSession()` once and is replayed. Not for `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/forgot-password`, `/auth/reset-password`.
- **Retries:** only `GET` requests are retried on network errors (up to 2 more times, 1 s then 2 s backoff). Writes are never retried, so a slow "Save" cannot happen twice.
- **Errors:** `ApiException(status, data, kind)` where `kind` is `HTTP`, `NETWORK` or `TIMEOUT`. `errMsg(e)` turns it into the text the user sees: the server's `message` if present, otherwise a network or timeout message.
- `Connection.online` is set to false on network errors and true on any HTTP answer. AppRoot shows an "Offline — reconnecting…" pill while it is false.

### 6.3 Auth tokens

| Token | Where it lives | Lifetime handling |
|---|---|---|
| Access token | Memory only (`Auth.state.accessToken`) | Replaced on every refresh |
| Refresh token | `SecureStore` key `vexon.refreshToken` (AES-256-GCM, key in Android Keystore alias `vexon.securestore.v1`, ciphertext in SharedPreferences file `vexon_secure_store`) | The server rotates it on every `/auth/refresh`. Only **one** refresh runs at a time (`Mutex` + shared `CompletableDeferred`), because replaying an old token makes the server revoke the session |

`refreshSession()` results: `Ok` (new session saved), `Expired` (401 → token deleted → sign-in screen with a "session ended" note), `Offline` (any other error → token kept).

App data is **never backed up** (`allowBackup="false"`, `data_extraction_rules.xml` excludes shared prefs) because the Keystore key cannot move to another phone.

```mermaid
sequenceDiagram
  participant S as Screen
  participant H as Http.request
  participant A as Auth.refreshSession
  participant API as Server

  S->>H: GET /api/gate-pass
  H->>API: request with Bearer access token
  API-->>H: 401
  H->>A: refreshSession() (shared, one at a time)
  A->>API: POST /api/auth/refresh {refreshToken}
  alt 200
    API-->>A: user, accessToken, refreshToken
    A->>A: save new refresh token in SecureStore
    H->>API: replay request with new token
    API-->>H: 200 data
    H-->>S: JsonElement
  else 401
    API-->>A: 401
    A->>A: delete token, Auth.sessionExpired()
    H-->>S: ApiException 401
  end
```

### 6.4 `core/Api.kt` and the cache (`core/Query.kt`)

- [core/Api.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Api.kt) is the **single list of every endpoint** the app calls (a port of the Expo app's `services/api.js`, RTK Query).
- **Reads** are `@Composable` functions returning a `Query`, for example `Api.gatePasses(params)`. They are cached by key (path + params) and tagged (for example `"GatePass"`). Options: `skip`, `pollMs` (polling), `keep = false` (always fresh, dropped when unused).
- **Writes** are `suspend` functions (`post`, `put`, `patch`, `delete`) that invalidate tags after success, so every screen showing those tags refetches.
- `QueryClient.refetchActive()` runs on app foreground and when the server becomes reachable again. `QueryClient.reset()` runs on sign-out so one account never sees another account's cached data.
- `rememberMutation()` gives a loading flag and shows an error dialog by default.

### 6.5 Socket.io (`core/Realtime.kt`)

- One socket per signed-in session, WebSocket transport only, reconnect delay max 10 s. It connects to the **same base URL** as REST.
- Auth: `auth: { token: <accessToken> }`; the token is re-read before every reconnect attempt. On `connect_error` with message `unauthorized`, or on server disconnect (`io server disconnect`), the app refreshes the session and reconnects.
- Every incoming event is put on `Realtime.events`. AppRoot maps event names to cache tags with `LIVE_TAGS` and invalidates them. It also feeds the in-app banner (`ui/InAppBanner.kt`).

| Incoming event | Cache tags invalidated |
|---|---|
| `notification` | Notification, Dashboard, Achievement |
| `announcement:changed` | Announcement, Dashboard |
| `event:changed` | Event, Dashboard |
| `club:changed` | Club, Dashboard |
| `discussion:changed` | Discussion, Dashboard |
| `attendance:updated` | Attendance, Correction |
| `od_leave:updated` | ODLeave, Attendance |
| `gatepass:updated` | GatePass, Hostel |
| `timetable:updated` | Timetable |
| `exam:updated` | Exam, Attendance |
| `holiday:changed` | Holiday, Attendance, Timetable |
| `lostfound:updated` | LostFound |
| `complaint:updated` | Complaint |
| `chat:message`, `chat:conversation`, `chat:read`, `chat:messageDeleted` | Chat |
| `sos:new`, `sos:updated` | SOSAlert, Dashboard |
| `connect` (local) | all of the above |

Screen-level socket use:

| Screen | Emits | Listens to |
|---|---|---|
| Chat thread (`Chat.kt`) | `chat:join` / `chat:leave` (room, re-joined after reconnect), `chat:read` (with ack), `chat:typing` | `chat:message`, `chat:messageDeleted`, `chat:read`, `chat:typing`, `presence:update` |
| Chat list (`Tabs.kt`) | — | `presence:update`, `chat:typing`, `chat:message` |
| Discussion detail (`Community.kt`) | `discussion:join` / `discussion:leave` | `discussion:reply` |
| Bus tracking (`BusTracking.kt`) | `transport:subscribe` `"all"` (with ack), `transport:unsubscribe` | `bus:location`, `bus:trip`, `bus:journey` |

The server side of these events is in `server/src/config/socket.js` (see the server chapter).

---

## 7. Push notifications

### 7.1 Pieces

| Piece | File | Job |
|---|---|---|
| `Push` object | [push/Push.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/push/Push.kt) | Creates channels, gets the FCM token, registers it with the server, shows notifications, makes links safe |
| `VexonMessagingService` | push/Push.kt (registered in the manifest) | Receives FCM data messages (`onMessageReceived`) and new tokens (`onNewToken`) |
| `NotificationGate` | [push/NotificationGate.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/push/NotificationGate.kt) | Decides if notifications are on: `Granted`, `CanRequest`, `SettingsOnly` |
| `IntentNonce` | [push/IntentNonce.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/push/IntentNonce.kt) | A random 64-hex secret per install. Only intents carrying it may open a link or mark a notification read |
| `NotificationSettingsScreen` / `NotificationsRequiredScreen` | screens/NotificationSettings.kt | Per-category preferences (`/notifications/preferences`); the mandatory-notifications gate |
| `InAppBanner` | ui/InAppBanner.kt | Pop-up while the app is open (driven by socket events, not FCM) |

### 7.2 Registration

- Push works **only if `app/google-services.json` exists at build time.** Then the Google services and Crashlytics plugins are applied and `BuildConfig.PUSH_ENABLED` / `FIREBASE_ENABLED` are `true`. Without the file the app still builds; push and crash reporting are simply off.
- When the user is signed in **and** `NotificationGate.status == Granted`, AppRoot calls `Push.register()`: get the FCM token → `POST /api/devices` with `token`, `deviceName`, `appVersion`. The server ties the token to the account and the current session (route in `server/src/routes/index.js`).
- Re-registration: on every foreground if the last success was more than 12 hours ago or failed (`registerIfStale`), and on `onNewToken`.
- On sign-out, the push token is sent with `POST /auth/logout` so the server can drop it.
- The server sends **data-only** FCM HTTP v1 messages (`server/src/services/fcm.js`, called from `server/src/services/pushService.js`) with keys `notificationId`, `title`, `body`, `link`, `category`. The server's service-account key is never in the app.

> **Out-of-date docs.** `mobile-kotlin/README.md` says the FCM token is exchanged for an Expo push token. The current code does not do this: it registers the raw FCM token with `POST /devices`. `BuildConfig.EAS_PROJECT_ID` and `Api.registerPushToken` (`/auth/push-token`) still exist but no Kotlin code uses them.

### 7.3 Channels

| Channel id | Name | Server `category` values |
|---|---|---|
| `alerts` | Urgent alerts | `sos`, `gate_pass` |
| `classes` | Classes & reminders | `reminder`, `substitute` |
| `messages_popup` | Messages | `chat` |
| `updates_popup` | Updates | anything else |

All four are `IMPORTANCE_HIGH` (heads-up). The old channels `messages` and `updates` are deleted on start (Android cannot change a channel's importance after it is created). Notification text is hidden on the lock screen (`VISIBILITY_PRIVATE`, public version "JNN / New notification"). The manifest's default FCM channel is `updates`.

**While the app is open:** only urgent categories (`sos`, `gate_pass`, `reminder`, `substitute`) show a system notification. Others are shown by the in-app banner from the socket. If the socket is down, the system notification is shown anyway.

### 7.4 Deep links and taps

- `Push.safeLink(link)` allows only paths starting with one of: `/attendance`, `/gate-pass`, `/chat`, `/announcements`, `/events`, `/timetable`, `/exams`, `/notifications`, `/sos`, `/holidays`, `/complaints`, `/lost-found`, `/discussions`, `/clubs`, `/achievements`, `/alumni`, `/od-leave`, `/transport`, `/skill-wallet`. It rejects `//` and `..`. Anything else becomes `/notifications`.
- `vexon://host/path?query` links from outside the app go through `Push.externalLink()`: unknown paths are **ignored** (no fallback).
- `MainActivity` is exported (it is the launcher), so it trusts `vexon.link` / `vexon.notificationId` extras **only** when they carry the install nonce (`Push.trustedExtras`).
- The link is stored in `AppState.pendingLink` and opened by AppRoot once the user is signed in, not gated, and on the root tab screen. A tapped notification is also marked read (`PATCH /notifications/:id/read`).
- Tests: `PushLinkTest`, `AuditFixesR1Test`, `SkillWalletTest`.

```mermaid
sequenceDiagram
  participant Srv as Server (pushService.js / fcm.js)
  participant FCM as Firebase Cloud Messaging
  participant Svc as VexonMessagingService
  participant P as Push.show
  participant User as User
  participant Act as MainActivity
  participant Root as AppRoot

  Srv->>FCM: data {notificationId, title, body, link, category}
  FCM->>Svc: onMessageReceived
  Svc->>P: show(title, body, link, category, id)
  alt app in foreground and not urgent and socket connected
    P-->>P: skip (in-app banner shows it)
  else
    P->>P: safeLink(link), channelFor(category)
    P->>User: system notification (PendingIntent with nonce)
  end
  User->>Act: tap
  Act->>Act: trustedExtras(intent, nonce)
  Act->>Root: AppState.pendingLink = link
  Act->>Srv: PATCH /api/notifications/:id/read
  Root->>Root: Nav.push(link) when signed in and not gated
```

### 7.5 Mandatory notifications

Notifications are required once signed in. "On" means `NotificationManagerCompat.areNotificationsEnabled()` is true and, on Android 13+, `POST_NOTIFICATIONS` is granted. The status is re-read in `MainActivity.onCreate` and every `onResume`. The system dialog is shown only after a tap. Sign-in, the offline screen and the server setting are never blocked. See the table in [mobile-kotlin/README.md](../mobile-kotlin/README.md) and `NotificationGateTest`.

---

## 8. Other native features

| Feature | Where | How it works |
|---|---|---|
| QR scanner | `ui/Native.kt` `QrScanner` | CameraX preview + ML Kit barcode scanning. ML Kit model is downloaded at install (`com.google.mlkit.vision.DEPENDENCIES` meta-data). Camera permission asked at runtime |
| Fast gate scan | [screens/FastGateScan.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/FastGateScan.kt) | Used by security in `GatePass.kt` (Security console and `GateVerifyScreen`). Camera stays on; each QR is sent to `POST /gate-scanner/scans` with a unique `scanId` (`GateQr.newScanId()`) and `source: "camera"`. If the answer is unclear the same `scanId` is retried for about a minute (waits 0, 1, 2, 4, 8, 15, 30 s), so a scan is recorded at most once. Beeps by outcome |
| Gate pass return check | `core/ReturnLocation.kt`, `ui/Native.kt` `readFreshLocation` | Reads one fresh, non-mock location and sends the raw reading to `POST /gate-pass/:id/return-location/verify`. The server decides |
| Live bus map | `screens/BusTracking.kt`, `transport/BusMapController.kt`, `transport/BusIcon.kt`, `core/BusMath.kt` | MapLibre map; style URL comes from the server (`/transport/config`); positions from socket `bus:location` |
| Driver trip sharing | `transport/TripLocationService.kt` | Foreground service (type `location`) started from Bus Tracking after `POST /transport/trips`. Posts batches to `POST /transport/trips/:id/locations` about every 5 s, keeps max 20 fixes offline, stops via `POST /transport/trips/:id/stop` or when the server says the trip is over. No background-location permission (it is removed in the manifest) |
| End-to-end encrypted chat | `core/E2e.kt`, `core/E2eCrypto.kt` | Device key pair; private key in SecureStore; public key sent to `POST /chat/e2e/devices` (platform `android`); peer keys from `GET /chat/conversations/:id/e2e-keys`. Same bytes as the web (`E2eCryptoTest` uses the shared vector in `docs/05-technical-reference/chat-e2e-vector.json`) |
| Crash reporting | `core/CrashReporter.kt` | Wraps Crashlytics; no-op without Firebase. Sends account id and role only. Debug builds report unless built with `-Pvexon.crashlytics.debug=false`. A debug-only "Test Crash" button exists (About the App) |
| Photo picking | screens using `Api.uploadImage` | System photo picker; no storage permission. Upload is multipart `file` to `POST /uploads?kind=image` (60 s timeout) |

Manifest permissions: `INTERNET`, `POST_NOTIFICATIONS`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `CAMERA`, `VIBRATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`. Removed on purpose: `AD_ID`, ad-services permissions, `RECORD_AUDIO`, `ACCESS_BACKGROUND_LOCATION`.

---

## 9. Build variants and releases

### 9.1 Requirements

- JDK 17 and Android SDK 36 (README). Use the Gradle wrapper (`gradlew.bat` on Windows); do not install Gradle separately.
- For push and Crashlytics: `mobile-kotlin/app/google-services.json` from the Firebase console. It is **git-ignored**; get it from the project owner. It must contain **both** app ids `com.vexon.campus` and `com.vexon.campus.native`, or the debug build fails with "No matching client found".

### 9.2 Variants

| | Debug | Release |
|---|---|---|
| App id | `com.vexon.campus.native` | `com.vexon.campus` (optional `-Pvexon.appIdSuffix=.qa` for a QA copy) |
| Name | JNN (Kotlin) | JNN |
| Minify (R8) / shrink resources | no | yes, rules in [proguard-rules.pro](../mobile-kotlin/app/proguard-rules.pro) |
| Cleartext HTTP | always allowed | only if API URL is `http://` |
| Crashlytics | on (unless `-Pvexon.crashlytics.debug=false`) | always on; R8 mapping file uploaded |
| Signing | Android debug key | **release key only**; build fails if missing |
| APK splits | one APK | `assemble*Release` makes one APK per CPU: `arm64-v8a`, `armeabi-v7a`. No universal APK |

### 9.3 Release signing

`app/build.gradle.kts` reads four values, Gradle property first, then environment variable:

| Gradle property | Environment variable |
|---|---|
| `vexon.release.storeFile` | `VEXON_RELEASE_STORE_FILE` |
| `vexon.release.storePassword` | `VEXON_RELEASE_STORE_PASSWORD` |
| `vexon.release.keyAlias` | `VEXON_RELEASE_KEY_ALIAS` |
| `vexon.release.keyPassword` | `VEXON_RELEASE_KEY_PASSWORD` |

Put them in your user-level `~/.gradle/gradle.properties` (outside the repo). **Never commit them and never print them.** The keystore file (`*.jks`, `*.keystore`) is git-ignored. If any value is missing, the task `checkReleaseSigning` stops the release build with a list of what is missing. It never falls back to the debug key.

> The upload keystore is the Google Play "upload key". If it is lost, nobody can publish updates until Google resets the upload key. Keep a backup of the keystore and its passwords with the project owner. Do **not** create a new keystore to replace it.

### 9.4 Commands (run inside `mobile-kotlin/`)

```bash
# Debug APK + unit tests (uses vexon.apiUrl from gradle.properties)
./gradlew.bat :app:testDebugUnitTest :app:assembleDebug
#   -> app/build/outputs/apk/debug/app-debug.apk

# Debug APK against a server on your PC, from the emulator
./gradlew.bat assembleDebug -Pvexon.apiUrl=http://10.0.2.2:5000

# Play Store bundle (signed)
./gradlew.bat bundleRelease -Pvexon.apiUrl=https://tech.jnn.edu.in
#   -> app/build/outputs/bundle/release/app-release.aab

# Sideload APKs (signed, one per CPU) — run as a SEPARATE command
./gradlew.bat assembleRelease -Pvexon.apiUrl=https://tech.jnn.edu.in
#   -> app/build/outputs/apk/release/app-arm64-v8a-release.apk   (almost every phone)
#   -> app/build/outputs/apk/release/app-armeabi-v7a-release.apk (old 32-bit phones)

# Install the debug build on a connected device/emulator
./gradlew.bat installDebug
```

> **Run `bundleRelease` and `assembleRelease` as two separate commands.** ABI splits switch on when any task name contains both "assemble" and "Release". In one invocation the bundle task then fails ("Multiple shrunk-resources files").

**Always pass `-Pvexon.apiUrl` for release builds.** `gradle.properties` still defaults to `https://jnn.onrender.com`.

**Before each Play upload, increase `versionCode`** (and usually `versionName`) in `app/build.gradle.kts`. Play rejects a bundle with a version code it has already seen.

R8 mapping for Crashlytics: `app/build/outputs/mapping/release/`.

### 9.5 `app-builds/` and `run-android.bat`

- `app-builds/` at the repo root is **git-ignored**. The previous developer copied finished builds there with names like `JNN-v1.0.6-tech.jnn.edu.in-arm64.apk`, `…-32bit-old-phones.apk`, `…-DEBUG-test-app.apk`, `…-PLAY-STORE.aab`, and the same set for `jnn.onrender.com`. Older versions are in `old-v1.0.x` subfolders. This is a manual habit; no script does it.
- `run-android.bat` at the repo root is **not for this app**. It starts the server, the `Vexon` emulator and the **Expo** app in `mobile/` (`npx expo start --dev-client`). For the Kotlin app, start the server yourself, start an emulator, and run `installDebug` (or open `mobile-kotlin/` in Android Studio).

```mermaid
flowchart LR
  P["gradle.properties<br/>vexon.apiUrl"] --> S["setting() in app/build.gradle.kts"]
  CLI["-Pvexon.apiUrl"] --> S
  ENV["VEXON_API_URL / EXPO_PUBLIC_API_URL"] --> S
  S --> BC["BuildConfig.API_URL"]
  GS["app/google-services.json<br/>(git-ignored)"] --> FB["PUSH_ENABLED / FIREBASE_ENABLED"]
  KS["~/.gradle/gradle.properties<br/>vexon.release.*"] --> SIGN["signingConfigs.release"]
  BC --> APK["debug APK / release AAB / split APKs"]
  FB --> APK
  SIGN --> APK
```

There is no CI job for the Android app in `.github/workflows/`. Builds are made by hand.

---

## 10. Tests and code checks

| What | Command | Output |
|---|---|---|
| Unit tests (JVM, no phone) | `./gradlew.bat :app:testDebugUnitTest` | `app/build/reports/tests/testDebugUnitTest/index.html` |
| One test class | `./gradlew.bat :app:testDebugUnitTest --tests com.vexon.campus.PushLinkTest` | |
| detekt (bugs, complexity) | `./gradlew.bat detekt` | `app/build/reports/detekt/detekt.html` |
| ktlint (style) | `./gradlew.bat ktlintCheck` | `app/build/reports/ktlint/` |

detekt and ktlint are **report only** (`ignoreFailures = true`); they never fail the build. Their config files (`config/detekt/detekt.yml`, `.editorconfig`) are on disk but **not yet committed**.

The 18 test files in `app/src/test/java/com/vexon/campus/` cover pure logic only (no Compose UI tests, no instrumentation tests):

| Test | What it checks |
|---|---|
| AdminDelegationTest | Create-login offers only delegated roles |
| AuditFixesR1Test | Intent nonce, id validation, per-segment URL building |
| BusMathTest | Bus map movement/rotation/labels (synthetic coordinates) |
| E2eCryptoTest | Chat encryption matches the web's shared vector |
| ErrorHandlingTest | Error messages against `error_handling/catalog/error_catalog.json` |
| ExternalLinkTest | Only allowed schemes are opened |
| GateLeaveTest, GateQrTest | Security list text; gate-pass QR helpers (port of `mobile/tests/gateQr.test.mjs`) |
| JourneyTest | Bus journey wording and campus-clock times |
| LegalTest | About/Terms/Privacy entries and policy URLs |
| NotificationGateTest | Mandatory-notification states |
| ParentMobileTest | Parent mobile number rules (mirror of server) |
| ParityTest, PortingTest | Behaviour shared with the JS helpers |
| PasswordRuleTest | Password rule (mirror of `server/src/utils/passwordPolicy.js`) |
| PushLinkTest | Notification links open only known screens; channel mapping |
| ReturnLocationTest | Fresh-fix rules for gate-pass return |
| SkillWalletTest | Skill Wallet links and safe https links |

---

## 11. How to change it safely

### Add a new screen

1. **Server first.** Make sure the endpoint exists and checks roles on the server (see the server chapter). The app must never be the only check.
2. **Add the endpoint to [core/Api.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Api.kt).** Reads: `@Composable fun thing(id: String) = get("/things/${oid(id)}", "Thing")`. Writes: `suspend fun saveThing(body: JsonElement) = post("/things", body, "Thing")`. Wrap every path variable in `oid()`, `slug()` or `keyword()`. Pick tags so writes refresh the right lists.
3. **If the server emits a socket event** for this data, add it to `Realtime.LIVE_TAGS` so screens refresh live.
4. **Write the composable** in the matching `screens/*.kt` file. Start from `Screen { … }`, `ListScreen` / `DetailScreen` (`screens/Common.kt`) and widgets from `ui/Ui.kt` / `ui/Fields.kt`. Show results with `QueryContent` / `Query` state; run writes with `rememberMutation()`.
5. **Register the path in [screens/Routes.kt](../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Routes.kt).** Put specific paths (like `/things/new`) **before** generic ones (`s.size == 2 && s[0] == "things"`), because the first match wins.
6. **Make it reachable:** a tile in `CAMPUS_ITEMS` (with role filtering in `CampusScreen`) or a button that calls `Nav.push("/things")`.
7. **If notifications should open it**, add the path prefix to `Push.ALLOWED` in `push/Push.kt` and add a case to `PushLinkTest`.
8. Add a unit test for any pure logic. Run `:app:testDebugUnitTest :app:assembleDebug`, try the screen with each role, then build release as in [section 9](#9-build-variants-and-releases).

### Other safe-change rules

- Keep the paths the same as the website and the server's notification `link` values. Changing a path breaks notification taps.
- Do not log or send to Crashlytics any token, password, OTP, message text or location (rule in `CrashReporter.kt`).
- Do not add `ACCESS_BACKGROUND_LOCATION`; the trip service is designed to work without it.
- Do not change a notification channel's importance in place; create a new id and delete the old one (as done with `*_popup`).
- When you add a library, add it to `libs.versions.toml` and, if it uses reflection, check whether `proguard-rules.pro` needs a keep rule. Test a **release** build, because R8 only runs there.
- Bump `versionCode` before every Play upload.

---

## 12. Common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| `Release signing is not configured … Missing: …` | `vexon.release.*` not set | Add them to `~/.gradle/gradle.properties` (or env vars) and point `storeFile` at the existing keystore |
| `No matching client found for package name 'com.vexon.campus.native'` | `google-services.json` lacks the debug app | Download a fresh file from Firebase that includes both app ids |
| No push notifications at all | Build had no `google-services.json` (`PUSH_ENABLED=false`), notification permission off, or server FCM key missing | Check the file was present at build time; check Settings; check server logs for `[fcm]` |
| Push arrives late on Xiaomi/Oppo/Vivo/Realme | Battery optimisation | `Push.batteryRestricted()` detects it; the user must allow unrestricted battery use |
| `Multiple shrunk-resources files` | `bundleRelease` and `assembleRelease` in one Gradle command | Run them separately |
| App shows "Cannot reach the JNN server" on the emulator | Wrong API URL | Rebuild with `-Pvexon.apiUrl=http://10.0.2.2:5000` (there is no in-app server setting in the current UI); make sure the server is running on port 5000 |
| Release build crashes but debug works | R8 removed or renamed something | Check Crashlytics (mapping is uploaded) and add a keep rule to `proguard-rules.pro` |
| Gradle/Kotlin version errors after bumping Firebase | Firebase BOM 35+ needs Kotlin 2.3+ | Keep BOM 34.19.0 or upgrade Kotlin first |
| Play Console rejects the bundle | `versionCode` not increased | Increase it in `app/build.gradle.kts` |
| User signed out after phone restore / lock-screen removal | Keystore key lost; SecureStore cannot decrypt | Expected; the user signs in again |
| detekt fails to run after a Kotlin upgrade | detekt 1.23 uses its own Kotlin compiler | The build file already forces detekt's Kotlin version; keep that block |
| Screen shows "Open this on the web" | Path not in `Routes.kt` | Add the route, or the feature is web-only |
