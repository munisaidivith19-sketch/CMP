# File map: `mobile-kotlin/` (native Android app)

This page lists **every tracked file** in `mobile-kotlin/` (131 files) with a one-line purpose and its local connections.
Read [07-android-kotlin.md](../07-android-kotlin.md) first for how the pieces fit together.

- **Uses** = local Kotlin files whose top-level declarations this file refers to. **Used by** = files that refer to it.
- Kotlin files in the same package need no `import`, so connections were found by searching each file (comments removed) for the public top-level names (objects, classes, functions, values) declared in every other file. Treat them as a very good guide, not a compiler-exact graph.
- Paths in the Uses / Used-by columns are relative to `app/src/main/java/com/vexon/campus/`. Test files are shown as `src/test/…/Name.kt`. Lists longer than 8 entries are shortened to "+N more".
- Libraries (Compose, OkHttp, Firebase, ...) are not listed; see the tech-stack table in the chapter.
- Files on disk but **not tracked** by git (so not listed below): `.editorconfig`, `config/detekt/detekt.yml`, `app/google-services.json` (git-ignored, Firebase config, never commit), `local.properties`, `build/` output.

## Root and Gradle files

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [.gitignore](../../mobile-kotlin/.gitignore) | Ignores build output, `local.properties`, IDE files, `app/google-services.json`, `*.jks`, `*.keystore`. | — | git |
| [README.md](../../mobile-kotlin/README.md) | Short build/config notes and the Expo-to-Kotlin mapping; mandatory-notification table. Partly out of date (Expo push-token exchange, in-app "Server" setting). | — | — |
| [settings.gradle.kts](../../mobile-kotlin/settings.gradle.kts) | Plugin and dependency repositories (google, mavenCentral); root project `Vexon`; includes `:app`. | — | Gradle |
| [build.gradle.kts](../../mobile-kotlin/build.gradle.kts) | Declares all plugins with `apply false` (AGP, Kotlin, Compose, serialization, google-services, Crashlytics, detekt, ktlint). | gradle/libs.versions.toml | Gradle |
| [gradle.properties](../../mobile-kotlin/gradle.properties) | Gradle JVM/caching flags, AndroidX flags, default `vexon.apiUrl` (`https://jnn.onrender.com`), empty `vexon.easProjectId`. | — | app/build.gradle.kts |
| [gradle/libs.versions.toml](../../mobile-kotlin/gradle/libs.versions.toml) | Version catalog: every library and plugin version. | — | build.gradle.kts, app/build.gradle.kts |
| [gradle/wrapper/gradle-wrapper.properties](../../mobile-kotlin/gradle/wrapper/gradle-wrapper.properties) | Pins Gradle 9.3.1 for the wrapper. | — | gradlew, gradlew.bat |
| [gradle/wrapper/gradle-wrapper.jar](../../mobile-kotlin/gradle/wrapper/gradle-wrapper.jar) | Wrapper bootstrap binary (downloads Gradle). | — | gradlew, gradlew.bat |
| [gradlew](../../mobile-kotlin/gradlew) / [gradlew.bat](../../mobile-kotlin/gradlew.bat) | Wrapper scripts for macOS/Linux and Windows. Run all builds through these. | gradle/wrapper/* | developers |

## `app/` module files

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [app/build.gradle.kts](../../mobile-kotlin/app/build.gradle.kts) | The real build: SDK levels, app id, version, `BuildConfig` fields (`API_URL`, `PUSH_ENABLED`, `FIREBASE_ENABLED`, `EAS_PROJECT_ID`), conditional Firebase plugins, release signing from `vexon.release.*`, `checkReleaseSigning`, ABI splits, dependencies, detekt/ktlint setup. | gradle/libs.versions.toml, gradle.properties, proguard-rules.pro, google-services.json (if present), config/detekt/detekt.yml | Gradle |
| [app/proguard-rules.pro](../../mobile-kotlin/app/proguard-rules.pro) | R8 keep/dontwarn rules for kotlinx.serialization, socket.io, OkHttp; keeps line numbers for Crashlytics. | — | app/build.gradle.kts (release) |
| [app/src/main/AndroidManifest.xml](../../mobile-kotlin/app/src/main/AndroidManifest.xml) | Permissions (and removed ones), `VexonApp`, `MainActivity` (launcher + `vexon://` scheme), FCM service, trip foreground service, Firebase/ML Kit meta-data. | res/xml/data_extraction_rules.xml, res/values/themes.xml, drawables, mipmaps | Android |

## Kotlin source

### `app/src/main/java/com/vexon/campus/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AppRoot.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/AppRoot.kt) | Top composable: `AppState` (session restore, pending link), gates (terms / password / notifications), socket + push + E2E setup, animated screen stack, offline pill. | core/Config.kt, core/CrashReporter.kt, core/E2e.kt, core/Http.kt, core/Query.kt, core/Realtime.kt, nav/Nav.kt, push/NotificationGate.kt, +10 more | MainActivity.kt |
| [MainActivity.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/MainActivity.kt) | The only Activity: splash, theme, notification-permission launcher, notification-tap and `vexon://` link handling (nonce-checked). | AppRoot.kt, core/Api.kt, core/Http.kt, core/Query.kt, push/IntentNonce.kt, push/NotificationGate.kt, push/Push.kt, ui/Theme.kt | push/Push.kt, transport/TripLocationService.kt |
| [VexonApp.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/VexonApp.kt) | `Application` class: inits SecureStore and Crashlytics, foreground observer (reconnect, refetch, push re-register), Coil image loader on the shared OkHttp client. | core/CrashReporter.kt, core/Http.kt, core/Query.kt, core/Realtime.kt, core/SecureStore.kt, push/Push.kt | core/Http.kt, screens/Tabs.kt |

### `app/src/main/java/com/vexon/campus/core/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Api.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Api.kt) | Every backend endpoint the app calls: cached `@Composable` reads and `suspend` writes that invalidate cache tags. | core/ApiPath.kt, core/Http.kt, core/Json.kt, core/Query.kt | MainActivity.kt, push/Push.kt, screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, +16 more |
| [ApiPath.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/ApiPath.kt) | Safe URL building: validates ids (`oid`, `slug`, `keyword`) and adds path segments one by one; bad ids send no request. | — | core/Api.kt, core/E2e.kt, core/Http.kt, push/Push.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/Community.kt, screens/Tabs.kt, +4 more |
| [BusMath.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/BusMath.kt) | Pure bus-map maths (movement, rotation, labels, my-location state), same rules as the web `busGeo.js`. | core/ReturnLocation.kt | screens/BusTracking.kt, src/test/…/BusMathTest.kt, transport/BusMapController.kt |
| [Config.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Config.kt) | `ServerConfig` (base URL: saved override > BuildConfig.API_URL, health check, asset URLs) and `Connection` (online flag). | core/Http.kt, core/Json.kt, core/Query.kt, core/SecureStore.kt | AppRoot.kt, core/CrashReporter.kt, core/Http.kt, core/Realtime.kt, screens/Complaints.kt, screens/Explore.kt, screens/GatePass.kt, screens/Parity.kt, +1 more |
| [CrashReporter.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/CrashReporter.kt) | Thin wrapper over Firebase Crashlytics; no-op when Firebase is not configured; privacy rules for what may be logged. | core/Config.kt | AppRoot.kt, VexonApp.kt, push/Push.kt, screens/Legal.kt |
| [E2e.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/E2e.kt) | End-to-end encrypted chat on the phone: device key registration (`/chat/e2e/devices`), peer keys, decrypting message text. | core/ApiPath.kt, core/E2eCrypto.kt, core/Http.kt, core/Json.kt, core/SecureStore.kt | AppRoot.kt, screens/Chat.kt, screens/Tabs.kt, ui/InAppBanner.kt |
| [E2eCrypto.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/E2eCrypto.kt) | Pure JVM crypto for chat protocol v1 (same bytes as the web `e2eCrypto.js`). | core/Json.kt | core/E2e.kt, src/test/…/E2eCryptoTest.kt |
| [ExternalLink.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/ExternalLink.kt) | Allow-list of URL schemes that may be opened in another app. | — | screens/Explore.kt, src/test/…/ExternalLinkTest.kt |
| [Format.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Format.kt) | Formatting helpers: dates (`Fmt`), numbers, conversation titles, `ParentMobile` rules, `GateLeave` text, `GateQr` helpers (scan ids). | core/Json.kt | screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, screens/Chat.kt, screens/Community.kt, +16 more |
| [Http.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Http.kt) | `Http` (OkHttp client, headers, 401 refresh-and-replay, GET retry, multipart upload), `ApiException`/`errMsg`, and `Auth` (session state, refresh token, single in-flight refresh). | VexonApp.kt, core/ApiPath.kt, core/Config.kt, core/Json.kt, core/SecureStore.kt | AppRoot.kt, MainActivity.kt, VexonApp.kt, core/Api.kt, core/Config.kt, core/E2e.kt, core/Query.kt, core/Realtime.kt, +28 more |
| [Journey.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Journey.kt) | Display rules for recorded bus journeys (campus clock, recorded vs predicted times). | — | screens/BusTracking.kt, screens/TransportHistory.kt, src/test/…/JourneyTest.kt |
| [Json.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Json.kt) | JSON helpers over kotlinx `JsonElement` (`d["a"]["b"].str` style), `jsonOf`, `Omit`, `parseJson`. | — | core/Api.kt, core/Config.kt, core/E2e.kt, core/E2eCrypto.kt, core/Format.kt, core/Http.kt, core/Realtime.kt, core/ReturnLocation.kt, +26 more |
| [Legal.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Legal.kt) | Terms / Privacy constants, About-the-App entries, effective-date formatting. | — | screens/Legal.kt, screens/Routes.kt, src/test/…/LegalTest.kt |
| [PasswordRule.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/PasswordRule.kt) | Client copy of the server password rule (server is the real check). | — | screens/Account.kt, screens/Parity.kt, src/test/…/PasswordRuleTest.kt |
| [Query.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Query.kt) | Small RTK-Query-like cache: `QueryClient` (entries, tags, invalidate, refetch, reset), `rememberQuery`, `rememberMutation`. | core/Http.kt, ui/Fields.kt | AppRoot.kt, MainActivity.kt, VexonApp.kt, core/Api.kt, core/Config.kt, core/Realtime.kt, push/Push.kt, screens/Academics.kt, +22 more |
| [Realtime.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/Realtime.kt) | Socket.io client: connect with access token, re-auth, `LIVE_TAGS` map, `emit`/`emitWithAck`, `SocketEvent` and `SocketRoom` composables. | core/Config.kt, core/Http.kt, core/Json.kt, core/Query.kt | AppRoot.kt, VexonApp.kt, push/Push.kt, screens/BusTracking.kt, screens/Chat.kt, screens/Community.kt, screens/Tabs.kt, ui/InAppBanner.kt |
| [ReturnLocation.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/ReturnLocation.kt) | Device-side rules for the gate-pass "return to campus" location reading (`Fix`, `FixSampler`, `LocationRead`). | core/Http.kt, core/Json.kt | core/BusMath.kt, screens/BusTracking.kt, screens/GatePass.kt, src/test/…/BusMathTest.kt, src/test/…/ReturnLocationTest.kt, ui/Native.kt |
| [SecureStore.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/core/SecureStore.kt) | Encrypted key-value store: AES-256-GCM key in Android Keystore, ciphertext in private SharedPreferences. | — | VexonApp.kt, core/Config.kt, core/E2e.kt, core/Http.kt |

### `app/src/main/java/com/vexon/campus/nav/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Nav.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/nav/Nav.kt) | `Route` parser and `Nav` path-based stack (push, replace, back, tabs). | — | AppRoot.kt, screens/Academics.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, screens/BusTracking.kt, screens/Chat.kt, +17 more |

### `app/src/main/java/com/vexon/campus/push/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [IntentNonce.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/push/IntentNonce.kt) | Per-install random secret that notification PendingIntents must carry. | — | MainActivity.kt, push/Push.kt, src/test/…/AuditFixesR1Test.kt |
| [NotificationGate.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/push/NotificationGate.kt) | Decides if notifications are on (`Granted` / `CanRequest` / `SettingsOnly`) and opens settings or the dialog. | push/Push.kt | AppRoot.kt, MainActivity.kt, screens/NotificationSettings.kt, src/test/…/NotificationGateTest.kt |
| [Push.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/push/Push.kt) | `Push` (channels, FCM token, `POST /devices`, link allow-list, showing notifications) and `VexonMessagingService` (FCM receiver). | MainActivity.kt, core/Api.kt, core/ApiPath.kt, core/CrashReporter.kt, core/Http.kt, core/Query.kt, core/Realtime.kt, push/IntentNonce.kt | AppRoot.kt, MainActivity.kt, VexonApp.kt, push/NotificationGate.kt, screens/NotificationSettings.kt, screens/Tabs.kt, src/test/…/PushLinkTest.kt, src/test/…/SkillWalletTest.kt, +2 more |

### `app/src/main/java/com/vexon/campus/screens/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Academics.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Academics.kt) | Timetable and Attendance screens (student view, staff marking, summaries, reports, faculty attendance). | core/Api.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/AttendanceTools.kt, screens/Common.kt, +4 more | screens/Routes.kt |
| [Account.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Account.kt) | Security settings (sessions, login history, change password), Create-login (admin), forced password change gate. | core/Api.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/PasswordRule.kt, core/Query.kt, screens/Common.kt, screens/Tabs.kt, +3 more | AppRoot.kt, screens/Routes.kt, src/test/…/AdminDelegationTest.kt |
| [Achievements.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Achievements.kt) | Student achievements: list, dashboard, detail, create/edit form, spotlight and honors widgets. | core/Api.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, screens/Explore.kt, +4 more | screens/Explore.kt, screens/Routes.kt, screens/Tabs.kt |
| [Alumni.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Alumni.kt) | Alumni Network hub, alumni profile, post-a-job, mentorship request sheet. | core/Api.kt, core/ApiPath.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, +4 more | screens/AlumniMore.kt, screens/Routes.kt |
| [AlumniMore.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/AlumniMore.kt) | Alumni job detail, events (host/detail), mentorship sessions and booking, chapter wall, analytics, verification. | core/Api.kt, core/ApiPath.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Alumni.kt, +5 more | screens/Routes.kt |
| [AttendanceTools.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/AttendanceTools.kt) | Attendance sub-tabs (class overview, corrections, low attendance, my classes), Holidays screen, People directory. | core/Api.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, ui/Fields.kt, +3 more | screens/Academics.kt, screens/Routes.kt, screens/TransportHistory.kt |
| [BusTracking.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/BusTracking.kt) | Live bus tracking (MapLibre map, search, ETA, socket updates) and starting/stopping a driver trip. | core/Api.kt, core/BusMath.kt, core/Http.kt, core/Journey.kt, core/Json.kt, core/Query.kt, core/Realtime.kt, core/ReturnLocation.kt, +7 more | screens/Routes.kt |
| [Chat.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Chat.kt) | New chat and chat thread (messages, typing, read receipts, E2E text, socket room). | core/Api.kt, core/E2e.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, core/Realtime.kt, nav/Nav.kt, +5 more | screens/Routes.kt |
| [Common.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Common.kt) | `me()` (signed-in user), shared `ListScreen` / `DetailScreen` layouts, `Wide` modifier. | core/Http.kt, core/Json.kt, core/Query.kt, ui/Ui.kt | screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, screens/Chat.kt, screens/Community.kt, +10 more |
| [Community.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Community.kt) | Announcements, clubs, events, discussions (lists, details, new discussion). | core/Api.kt, core/ApiPath.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, core/Realtime.kt, nav/Nav.kt, +5 more | screens/Routes.kt, screens/Tabs.kt |
| [Complaints.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Complaints.kt) | Complaints list/dashboard, register complaint, complaint detail and authority actions. | core/Api.kt, core/Config.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, +5 more | screens/Routes.kt |
| [Exams.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Exams.kt) | Exam timetable; also COE / Office / Transport home cards, `TRANSPORT_VIEW`, `isCoe`. | core/Api.kt, core/Format.kt, core/Json.kt, nav/Nav.kt, screens/Common.kt, ui/Ui.kt | screens/Routes.kt, screens/Tabs.kt |
| [Explore.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Explore.kt) | Person profile, calendar, study materials + AI study assistant, `openUrl` helper. | core/Api.kt, core/Config.kt, core/ExternalLink.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, +7 more | screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/Complaints.kt, screens/GatePass.kt, screens/Parity.kt, screens/Routes.kt, screens/SkillWallet.kt |
| [FastGateScan.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/FastGateScan.kt) | Continuous security gate scanning: each QR verified and recorded via `POST /gate-scanner/scans`, retried with the same scan id. | core/Api.kt, core/Format.kt, core/Http.kt, core/Query.kt, ui/Native.kt | screens/GatePass.kt |
| [GatePass.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/GatePass.kt) | Gate pass: student passes, staff reviews, security console, verify in/out, new pass, detail with QR, students in/out lists. | core/Api.kt, core/Config.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, core/ReturnLocation.kt, nav/Nav.kt, +9 more | screens/GatePassTracker.kt, screens/Routes.kt |
| [GatePassTracker.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/GatePassTracker.kt) | Home-screen tracker that shows the stages of the student's current gate pass. | core/Format.kt, screens/GatePass.kt, ui/Liquid.kt, ui/Theme.kt, ui/Ui.kt | screens/Tabs.kt |
| [Legal.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Legal.kt) | Policy screen, About the App (with debug Test Crash), Terms acceptance gate. | core/Api.kt, core/CrashReporter.kt, core/Http.kt, core/Legal.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, screens/Tabs.kt, +2 more | AppRoot.kt, screens/Routes.kt, screens/Tabs.kt |
| [Login.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Login.kt) | Sign-in, forgot-password info screen, offline launch screen. | core/Api.kt, core/Http.kt, core/Query.kt, ui/Glass.kt, ui/Liquid.kt, ui/Theme.kt, ui/Ui.kt | AppRoot.kt, screens/Routes.kt |
| [LostFound.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/LostFound.kt) | Lost & found list, item detail with matches, report item. | core/Api.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, ui/Fields.kt, +1 more | screens/Routes.kt |
| [NotificationSettings.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/NotificationSettings.kt) | Per-category notification preferences and the mandatory "Notifications Required" screen. | core/Api.kt, core/Http.kt, core/Json.kt, core/Query.kt, push/NotificationGate.kt, push/Push.kt, screens/Common.kt, screens/Tabs.kt, +5 more | AppRoot.kt, screens/Routes.kt |
| [Parity.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Parity.kt) | Screens ported for web parity: OD/Leave, Hostel, Class students, Mass outpass + bind groups, SOS, announcement form, material upload, event participants. | core/Api.kt, core/Config.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/PasswordRule.kt, core/Query.kt, nav/Nav.kt, +5 more | screens/Community.kt, screens/Explore.kt, screens/GatePass.kt, screens/Routes.kt, screens/Tabs.kt, src/test/…/ParityTest.kt |
| [Routes.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Routes.kt) | Route table `RouteContent(route)` (path to screen) and `NotFoundScreen`. | core/Legal.kt, nav/Nav.kt, screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, +16 more | AppRoot.kt, screens/GatePass.kt |
| [SkillWallet.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/SkillWallet.kt) | Skill Wallet projects, project detail, new project, invitations; `safeHttps` link check. | core/Api.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, nav/Nav.kt, screens/Common.kt, screens/Explore.kt, +3 more | screens/Routes.kt, src/test/…/SkillWalletTest.kt |
| [Tabs.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/Tabs.kt) | Bottom tab bar and the five tabs (Home per role, Chat list, Campus grid, Notifications, Profile) and sign-out. | VexonApp.kt, core/Api.kt, core/ApiPath.kt, core/E2e.kt, core/Format.kt, core/Http.kt, core/Json.kt, core/Query.kt, +15 more | screens/Account.kt, screens/Legal.kt, screens/NotificationSettings.kt, screens/Routes.kt |
| [TransportHistory.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/screens/TransportHistory.kt) | Past bus trips list and single-trip journey view. | core/Api.kt, core/Journey.kt, core/Json.kt, nav/Nav.kt, screens/AttendanceTools.kt, ui/Ui.kt | screens/Routes.kt |

### `app/src/main/java/com/vexon/campus/transport/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [BusIcon.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/transport/BusIcon.kt) | Draws the top-down bus marker bitmap (same geometry as the web marker). | — | transport/BusMapController.kt |
| [BusMapController.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/transport/BusMapController.kt) | Puts buses, routes and stops on the MapLibre map (GeoJSON sources and layers). | core/BusMath.kt, transport/BusIcon.kt | screens/BusTracking.kt |
| [TripLocationService.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/transport/TripLocationService.kt) | Foreground location service for one active bus trip: batches fixes to `/transport/trips/:id/locations`. | MainActivity.kt, core/ApiPath.kt, core/Http.kt, core/Query.kt, push/Push.kt | screens/BusTracking.kt |

### `app/src/main/java/com/vexon/campus/ui/`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Fields.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/Fields.kt) | Form inputs and dialogs: date/time pickers, select fields, sheets, `Dialogs`/`DialogHost`, markdown text, holiday cards. | core/Format.kt, ui/Glass.kt, ui/Theme.kt, ui/Ui.kt | AppRoot.kt, core/Query.kt, screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, +12 more |
| [Glass.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/Glass.kt) | Glass look: backdrop, glass modifier, motion timings, entrance animation. | ui/Liquid.kt, ui/Theme.kt | AppRoot.kt, screens/Academics.kt, screens/Achievements.kt, screens/AttendanceTools.kt, screens/BusTracking.kt, screens/Chat.kt, screens/Complaints.kt, screens/Explore.kt, +8 more |
| [InAppBanner.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/InAppBanner.kt) | In-app pop-up for new notifications / chat messages while the app is open (from socket events). | core/E2e.kt, core/Http.kt, core/Json.kt, core/Realtime.kt, nav/Nav.kt, push/Push.kt, ui/Glass.kt, ui/Theme.kt, +1 more | AppRoot.kt |
| [Liquid.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/Liquid.kt) | "Liquid glass" buttons and backdrop, reduced-motion check, rise animation. | ui/Glass.kt, ui/Theme.kt, ui/Ui.kt | screens/GatePassTracker.kt, screens/Login.kt, screens/NotificationSettings.kt, screens/Tabs.kt, ui/Glass.kt |
| [Native.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/Native.kt) | Android-specific helpers: QR image, CameraX + ML Kit `QrScanner`, location reads and settings, app settings. | core/Format.kt, core/ReturnLocation.kt, ui/Theme.kt, ui/Ui.kt | screens/BusTracking.kt, screens/FastGateScan.kt, screens/GatePass.kt |
| [Theme.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/Theme.kt) | Colours (`C`), fonts (`Jakarta`), light/dark `ThemeState`, `VexonTheme`, role and option constants (`STUDENT_ROLES`, `COLLEGE_WIDE`, ...). | ui/Glass.kt | AppRoot.kt, MainActivity.kt, screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, +17 more |
| [Ui.kt](../../mobile-kotlin/app/src/main/java/com/vexon/campus/ui/Ui.kt) | Shared widgets: `Screen`, `Header`, `Card`, `Button`, `Input`, `Avatar`, badges, empty/error/loading states, `QueryContent`, images. | core/Config.kt, core/Http.kt, core/Query.kt, nav/Nav.kt, ui/Glass.kt, ui/Theme.kt | screens/Academics.kt, screens/Account.kt, screens/Achievements.kt, screens/Alumni.kt, screens/AlumniMore.kt, screens/AttendanceTools.kt, screens/BusTracking.kt, screens/Chat.kt, +20 more |

## Resources: `app/src/main/res/`

| File(s) | What they do | Used by |
|---|---|---|
| [values/themes.xml](../../mobile-kotlin/app/src/main/res/values/themes.xml) | `app_name` ("JNN"), `notification_icon_color` (#CB0101), `iconBackground`, `splashscreen_background`, `Theme.Vexon` and `Theme.Vexon.Splash`. | AndroidManifest.xml, push/Push.kt (colour) |
| [values-night/themes.xml](../../mobile-kotlin/app/src/main/res/values-night/themes.xml) | Dark-mode `Theme.Vexon` (dark window background, light status-bar icons). | AndroidManifest.xml |
| [xml/data_extraction_rules.xml](../../mobile-kotlin/app/src/main/res/xml/data_extraction_rules.xml) | Excludes shared prefs from cloud backup and device transfer (Keystore-bound tokens cannot move). | AndroidManifest.xml |
| `drawable-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_notification.png` (5 files) | Monochrome small icon for notifications. | push/Push.kt, manifest FCM default icon |
| `drawable-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/splashscreen_logo.png` (5 files) | Logo on the splash screen. | values/themes.xml (`windowSplashScreenAnimatedIcon`) |
| [drawable-nodpi/jnn_logo.png](../../mobile-kotlin/app/src/main/res/drawable-nodpi/jnn_logo.png) | JNN institute logo. | screens/Login.kt |
| `font/jakarta_{regular,semibold,bold,extrabold}.ttf` (4 files) | Plus Jakarta Sans font family. | ui/Theme.kt (`Jakarta`) |
| `mipmap-anydpi-v26/ic_launcher.xml`, `ic_launcher_round.xml` (2 files) | Adaptive launcher icon definitions (foreground + monochrome). | AndroidManifest.xml |
| `mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher*.png` (20 files: `ic_launcher`, `_foreground`, `_monochrome`, `_round` per density) | Launcher icon bitmaps. | AndroidManifest.xml, adaptive icon XML |

## Unit tests: `app/src/test/java/com/vexon/campus/`

18 JUnit 4 test files (JVM only, no phone needed). Run with `./gradlew.bat :app:testDebugUnitTest`. "Uses" is relative to `app/src/main/java/com/vexon/campus/`.

| File | What it tests | Uses (local files) |
|---|---|---|
| [AdminDelegationTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/AdminDelegationTest.kt) | Create-login offers only delegated roles | screens/Account.kt |
| [AuditFixesR1Test.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/AuditFixesR1Test.kt) | Intent nonce, id validation, per-segment URL building | core/ApiPath.kt, push/IntentNonce.kt |
| [BusMathTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/BusMathTest.kt) | Bus map maths (synthetic coordinates) | core/BusMath.kt, core/ReturnLocation.kt, nav/Nav.kt |
| [E2eCryptoTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/E2eCryptoTest.kt) | Chat encryption matches the shared web test vector | core/E2eCrypto.kt, core/Json.kt |
| [ErrorHandlingTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/ErrorHandlingTest.kt) | Error messages vs `error_handling/catalog/error_catalog.json` | core/Http.kt, core/Json.kt |
| [ExternalLinkTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/ExternalLinkTest.kt) | Only allowed URL schemes open | core/ExternalLink.kt |
| [GateLeaveTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/GateLeaveTest.kt) | Leave-window text on Security lists | core/Format.kt |
| [GateQrTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/GateQrTest.kt) | Gate-pass QR helpers (port of `mobile/tests/gateQr.test.mjs`) | core/Format.kt |
| [JourneyTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/JourneyTest.kt) | Bus journey wording and campus-clock times | core/Journey.kt |
| [LegalTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/LegalTest.kt) | About/Terms/Privacy entries and policy URLs | core/ApiPath.kt, core/Legal.kt |
| [NotificationGateTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/NotificationGateTest.kt) | Mandatory-notification states | push/NotificationGate.kt |
| [ParentMobileTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/ParentMobileTest.kt) | Parent mobile number rules | core/Format.kt |
| [ParityTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/ParityTest.kt) | Helpers in screens/Parity.kt shared with web | core/Json.kt, nav/Nav.kt, screens/Parity.kt |
| [PasswordRuleTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/PasswordRuleTest.kt) | Password rule | core/PasswordRule.kt |
| [PortingTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/PortingTest.kt) | Behaviour shared with the JS helpers | core/Format.kt, core/Json.kt, nav/Nav.kt |
| [PushLinkTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/PushLinkTest.kt) | Notification links open only known screens; channel mapping | core/ApiPath.kt, push/Push.kt |
| [ReturnLocationTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/ReturnLocationTest.kt) | Gate-pass return location rules | core/Http.kt, core/Json.kt, core/ReturnLocation.kt |
| [SkillWalletTest.kt](../../mobile-kotlin/app/src/test/java/com/vexon/campus/SkillWalletTest.kt) | Skill Wallet links and safe https links | push/Push.kt, screens/SkillWallet.kt |
