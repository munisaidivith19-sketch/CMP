# File map — iOS app (`mobile-ios/`)

Every tracked file in `mobile-ios/` (88 files). Paths in the table cells are relative to `mobile-ios/`. "Kit/" means `Packages/VEXONKit/Sources/VEXONKit/`; "KitTests/" means `Packages/VEXONKit/Tests/VEXONKitTests/`.

"Uses" and "Used by" were worked out from Swift type names (which file declares a type, which files mention it). Swift has no per-file imports inside a module, so this is a best-effort map. Almost every screen also uses the design system (`Core/DesignSystem/*`), `AppModel`, `API`, `APIError` and `LoadState`; those are written as "design system" and "app core" to keep rows short.

See the chapter [08-ios.md](../08-ios.md) for how these parts fit together.

## Root

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [project.yml](../../mobile-ios/project.yml) | XcodeGen spec: targets VEXON / VEXONTests / VEXONUITests, packages, scheme, iOS 17, Swift settings | Config/*.xcconfig, VEXON/, Packages/VEXONKit | Scripts/generate-project.sh, `.github/workflows/ios.yml` |
| [README.md](../../mobile-ios/README.md) | Module README: setup, configuration, architecture, features, gaps, tests, verification status | — | developers |
| [.gitignore](../../mobile-ios/.gitignore) | Ignores generated `VEXON.xcodeproj`, build output, `Local.xcconfig`, signing files, `GoogleService-Info.plist` | — | git |

## Config/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Config/Base.xcconfig](../../mobile-ios/Config/Base.xcconfig) | Shared settings: `SLASH`, `VEXON_BUNDLE_ID`, `VEXON_DEVELOPMENT_TEAM`; includes optional Local.xcconfig | Config/Local.xcconfig (optional) | Debug.xcconfig, Release.xcconfig |
| [Config/Debug.xcconfig](../../mobile-ios/Config/Debug.xcconfig) | Debug: development environment, `http://localhost:5000`, insecure HTTP allowed | Base.xcconfig, Local.xcconfig | project.yml (VEXON Debug) |
| [Config/Release.xcconfig](../../mobile-ios/Config/Release.xcconfig) | Release: production, placeholder `https://vexon.example.edu`, HTTPS only | Base.xcconfig, Local.xcconfig | project.yml (VEXON Release) |
| [Config/Local.xcconfig.example](../../mobile-ios/Config/Local.xcconfig.example) | Template for the git-ignored per-machine overrides (team id, bundle id, LAN server) | — | copied by the developer |

## Scripts/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Scripts/generate-project.sh](../../mobile-ios/Scripts/generate-project.sh) | Runs `xcodegen generate` after checking XcodeGen is installed | project.yml | test-app.sh, ios.yml, developers |
| [Scripts/test-app.sh](../../mobile-ios/Scripts/test-app.sh) | Runs app unit + UI tests on a simulator via `xcodebuild test` | generate-project.sh | developers (Mac) |
| [Scripts/test-kit.sh](../../mobile-ios/Scripts/test-kit.sh) | Runs `swift test` for VEXONKit | Packages/VEXONKit | developers |
| [Scripts/test-kit.ps1](../../mobile-ios/Scripts/test-kit.ps1) | Windows: loads Swift toolchain + MSVC env, runs `swift test` for VEXONKit | Packages/VEXONKit | developers (Windows) |

## Packages/VEXONKit (package root)

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Package.swift](../../mobile-ios/Packages/VEXONKit/Package.swift) | SwiftPM manifest: library `VEXONKit` (iOS 17 / macOS 14, strict concurrency) + test target | — | project.yml, `swift test` |

## Kit/Authentication

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [FeatureAccess.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Authentication/FeatureAccess.swift) | `Feature` enum and `FeatureAccess`: which modules each role is shown (mirrors server role constants) | Kit/Models/User.swift | App/RootView, Dashboard, StaffAttendance, Profile, Timetable; KitTests/LogicTests |
| [SecureStore.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Authentication/SecureStore.swift) | `SecureStore` protocol, `SecureStoreKey` names, `MemorySecureStore` for tests/UI tests | — | Kit/Networking/APIClient, Core/Authentication/KeychainStore, App/AppModel; tests |

## Kit/BusTracking

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [BusMath.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/BusTracking/BusMath.swift) | `BusMath` (heading, freshness, labels, bounds, route split, detour) and `FixGate` (accept newer fixes only) | Kit/Models/Transport | TripFixBuffer, StudentLocator, BusMapView, BusMarker, BusTrackingModel, BusTrackingView; tests |
| [JourneyFormat.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/BusTracking/JourneyFormat.swift) | Text formatting for trip journeys (stops, ETA, direction, status) | Kit/Models/Transport | BusTrackingView, TransportHistoryView; KitTests/JourneyTests |
| [TripFixBuffer.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/BusTracking/TripFixBuffer.swift) | Filters and batches staff GPS fixes (accuracy, interval, max 20, stale drop, bounded queue) | BusMath, Kit/Models/Transport | Features/BusTracking/TripSharingService; KitTests/LogicTests, HardTests |

## Kit/Configuration, Kit/Errors, Kit/Logging, Kit/Notifications

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [ServerConfiguration.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Configuration/ServerConfiguration.swift) | `ServerConfiguration`, `AppEnvironment`, `ServerAddressError`: base URL, user override, `/api` URL building, address validation (`clean`) | — | APIClient, AppModel, BuildSettings, ProfileView, StudyMaterialsView; tests |
| [APIError.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Errors/APIError.swift) | `APIError` cases + mapping from HTTP status and `ServerErrorBody`; user-facing messages | — | APIClient, HTTPTransport, LoadState, nearly every Feature view; tests |
| [Redactor.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Logging/Redactor.swift) | `Redactor` (hides tokens, emails, phones, query values), `LogSink` protocol, `LogLevel`, `SilentLogSink` | — | APIClient, Core/Logging/OSLogSink; tests |
| [NotificationGate.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Notifications/NotificationGate.swift) | Maps notification authorisation to gate state (checking / allowed / canRequest / settingsOnly) | — | Core/Notifications/PushManager, NotificationRequiredView; KitTests/NotificationGateTests |

## Kit/Models

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [User.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/User.swift) | `User`, `Role` (server role strings ↔ enum), `PersonRef`, `SessionPayload` (login/refresh response) | — | FeatureAccess, other models, API, APIClient, AppModel, RootView, many views; tests |
| [Academics.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/Academics.swift) | Attendance summary/records, `AttendanceRange`, timetable, current class, exams, `Weekday`, `SubjectRef` | User, JSONCoding | API, other models, AttendanceView, Dashboard, StudyMaterials, Timetable; DecodingTests |
| [StaffAttendance.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/StaffAttendance.swift) | My periods, roster, mark request/response, attendance flow, subject options | Academics | API, StaffAttendanceView; DecodingTests |
| [StudyMaterials.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/StudyMaterials.swift) | Study materials page, filters, categories, faculty teaching assignments | Academics | API, StudyMaterialsView, ProfileView; LogicTests |
| [Community.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/Community.swift) | Complaints (+ catalogue/validation), chat conversations/messages/events, notifications, notification preferences | Academics, User, JSONCoding | API, RootView, Chat views, ComplaintsView, NotificationsView; tests |
| [Legal.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/Legal.swift) | `PolicyDocument`, `Legal` (policies, About entries, app/institution names, date formatting) | — | API, LegalViews; LegalTests |
| [PasswordRule.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/PasswordRule.swift) | Client-side password strength rules (mirrors the server) | — | PasswordChangeRequiredView; PasswordRuleTests, HardTests |
| [Transport.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Models/Transport.swift) | All bus models: buses, routes, stops, ETA, trips, journey/history, socket payloads (`bus:location`, `bus:trip`, `bus:journey`), outgoing fixes | BusMath, JSONCoding | FeatureAccess, BusMath, TripFixBuffer, JourneyFormat, API, Theme, all BusTracking files; tests |

## Kit/Networking

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [API.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/API.swift) | Catalogue of every backend endpoint used by iOS (`API.timetable()`, `API.buses()`, …) | Endpoint, all Models, JSONCoding | AppModel and every Feature view/model; tests |
| [APIClient.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/APIClient.swift) | Actor that sends requests: headers, tokens, single-flight refresh, GET retries, session events, login/logout/restore/change-password | SecureStore, ServerConfiguration, APIError, Redactor, User, Endpoint, HTTPTransport, JSONCoding | AppModel, BusTrackingModel, TripSharingService, ChatThreadView; tests |
| [Endpoint.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/Endpoint.swift) | `Endpoint<Response>` (method, path, query, body, auth, timeout) and `HTTPMethod` | — | API, APIClient; HardTests |
| [HTTPTransport.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/HTTPTransport.swift) | `HTTPTransport` protocol and the `URLSessionTransport` implementation (maps URL errors to `APIError`) | APIError | APIClient; KitTests/Support, VEXONTests |
| [JSONCoding.swift](../../mobile-ios/Packages/VEXONKit/Sources/VEXONKit/Networking/JSONCoding.swift) | `VEXONJSON` encoder/decoder (ISO dates), `EmptyResponse`, `Pagination`, `Ref` (id-or-object) | — | Models, API, APIClient, RealtimeClient, some views; tests |

## KitTests/ (Packages/VEXONKit/Tests/VEXONKitTests)

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Support.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/Support.swift) | Test helpers: `MockTransport`, `Fixtures`, `Counter` | SecureStore, ServerConfiguration, APIClient, HTTPTransport | APIClientTests, HardTests, LegalTests |
| [APIClientTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/APIClientTests.swift) | Headers, refresh-and-replay, single-flight refresh, retries, logout, server change, query encoding | APIClient, Support, … | swift test |
| [DecodingTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/DecodingTests.swift) | Decodes payloads copied from server controllers | Models, JSONCoding | swift test |
| [ErrorHandlingTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/ErrorHandlingTests.swift) | `APIError` catalogue and messages | APIError | swift test |
| [HardTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/HardTests.swift) | Edge cases: API client, error mapping, password rules, redaction, server address, trip buffer | many Kit files, Support | swift test |
| [JourneyTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/JourneyTests.swift) | Journey formatting and history decoding | JourneyFormat, Transport | swift test |
| [LegalTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/LegalTests.swift) | Legal policy endpoint and formatting | Legal, API, Support | swift test |
| [LogicTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/LogicTests.swift) | Bus maths, trip buffer, feature access, misc validation and redaction | many Kit files | swift test |
| [NotificationGateTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/NotificationGateTests.swift) | Gate state for each authorisation value | NotificationGate | swift test |
| [PasswordRuleTests.swift](../../mobile-ios/Packages/VEXONKit/Tests/VEXONKitTests/PasswordRuleTests.swift) | Password rules and `mustChangePassword` decoding | PasswordRule, User | swift test |

## VEXON/App

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [VEXONApp.swift](../../mobile-ios/VEXON/App/VEXONApp.swift) | `@main` entry: creates `AppModel`, wires `AppDelegate`, starts the session, reacts to foreground | AppModel, RootView, PushManager (AppDelegate), Theme | iOS (entry point) |
| [AppModel.swift](../../mobile-ios/VEXON/App/AppModel.swift) | App-wide session state: phase, sign in/out, restore, server address, socket connect, trip sharing owner | APIClient, API, SecureStore, ServerConfiguration, User, KeychainStore, BuildSettings, OSLogSink, RealtimeClient, PushManager, TripSharingService | VEXONApp, RootView, every Feature view via `@Environment` |
| [RootView.swift](../../mobile-ios/VEXON/App/RootView.swift) | Switches launch / offline / sign-in / password change / notification gate / tabs; `MainTabView` + in-app banners | AppModel, FeatureAccess, Community, User, LoginView, PasswordChangeRequiredView, NotificationRequiredView, Dashboard, Conversations, BusTracking, Notifications, Profile, InAppBannerView, design system | VEXONApp |

## VEXON/Core

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Core/Authentication/KeychainStore.swift](../../mobile-ios/VEXON/Core/Authentication/KeychainStore.swift) | Keychain implementation of `SecureStore` (this-device-only, not synced) | Kit/SecureStore | AppModel |
| [Core/Configuration/BuildSettings.swift](../../mobile-ios/VEXON/Core/Configuration/BuildSettings.swift) | Reads `VEXONAPIBaseURL` etc. from Info.plist; `isUITesting` flag; app version | Kit/ServerConfiguration | AppModel, LegalViews, ProfileView, StudyMaterialsView |
| [Core/DesignSystem/Glass.swift](../../mobile-ios/VEXON/Core/DesignSystem/Glass.swift) | Glass surfaces (Liquid Glass on iOS 26, material fallback), `AppBackground`, `Motion`, button styles, `FittingScroll`, `.screenBackground()`, `.glassList()`, `.minimizingTabBar()` | Theme | RootView and all Feature views |
| [Core/DesignSystem/Theme.swift](../../mobile-ios/VEXON/Core/DesignSystem/Theme.swift) | Colours, `StatusPill`, `CardBackground` / `.card()`, tracking-state colours | Glass, Kit/Transport | VEXONApp, RootView, all Feature views, BusMarker |
| [Core/DesignSystem/LoadState.swift](../../mobile-ios/VEXON/Core/DesignSystem/LoadState.swift) | `LoadState` enum + `LoadStateView` / `ErrorStateView` for loading, empty, error | Kit/APIError | most Feature views and models |
| [Core/Location/StudentLocator.swift](../../mobile-ios/VEXON/Core/Location/StudentLocator.swift) | One-shot Core Location request for the "My location" dot (never sent to server) | Kit/BusMath | BusTrackingView |
| [Core/Logging/OSLogSink.swift](../../mobile-ios/VEXON/Core/Logging/OSLogSink.swift) | `LogSink` backed by `os.Logger` (private, debug lines compiled out of Release) | Kit/Redactor | AppModel |
| [Core/Networking/RealtimeClient.swift](../../mobile-ios/VEXON/Core/Networking/RealtimeClient.swift) | Socket.IO connection: token handshake, re-auth, `events()` stream, `emit`, `emitWithAck` | Kit/JSONCoding, SocketIO package | AppModel, RootView, BusTrackingModel, ChatThreadView, and views that listen to events; VEXONTests |
| [Core/Notifications/PushManager.swift](../../mobile-ios/VEXON/Core/Notifications/PushManager.swift) | Notification permission + APNs registration (token not uploaded) and the `AppDelegate` | Kit/NotificationGate | VEXONApp, AppModel, RootView, NotificationRequiredView, NotificationsView |

## VEXON/Features

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Features/Auth/LoginView.swift](../../mobile-ios/VEXON/Features/Auth/LoginView.swift) | Sign-in screen, `LoginFormModel` (validation, lockout, attempts), `OfflineLaunchView`, `ServerSettingsView` | app core, design system | RootView; VEXONTests |
| [Features/Auth/PasswordChangeRequiredView.swift](../../mobile-ios/VEXON/Features/Auth/PasswordChangeRequiredView.swift) | Forced password change for new accounts | Kit/PasswordRule, app core, design system | RootView |
| [Features/Dashboard/DashboardView.swift](../../mobile-ios/VEXON/Features/Dashboard/DashboardView.swift) | Home: current/next class, attendance ring, module tiles; `FeatureDestination` routing | FeatureAccess, Academics, User, all module views, app core, design system | RootView, AttendanceView (`AttendanceRing`) |
| [Features/Attendance/AttendanceView.swift](../../mobile-ios/VEXON/Features/Attendance/AttendanceView.swift) | Student attendance: semester/range, subject %, records, live refresh | Academics, User, DashboardView (`AttendanceRing`), app core, design system | DashboardView |
| [Features/Attendance/StaffAttendanceView.swift](../../mobile-ios/VEXON/Features/Attendance/StaffAttendanceView.swift) | Staff: faculty periods, HOD/admin class picker, roster marking, principal attendance flow | FeatureAccess, StaffAttendance, User, app core, design system | DashboardView |
| [Features/Timetable/TimetableView.swift](../../mobile-ios/VEXON/Features/Timetable/TimetableView.swift) | Weekly timetable and `ExamsView` | FeatureAccess, Academics, User, app core, design system | DashboardView |
| [Features/StudyMaterials/StudyMaterialsView.swift](../../mobile-ios/VEXON/Features/StudyMaterials/StudyMaterialsView.swift) | Study materials list with semester/subject/category filters; opens files | StudyMaterials, Academics, ServerConfiguration, BuildSettings, app core, design system | DashboardView |
| [Features/Complaints/ComplaintsView.swift](../../mobile-ios/VEXON/Features/Complaints/ComplaintsView.swift) | Student grievances: paged list, cancel, `NewComplaintView` | Community, JSONCoding, app core, design system | DashboardView |
| [Features/Chat/ConversationsView.swift](../../mobile-ios/VEXON/Features/Chat/ConversationsView.swift) | Conversation list with search, unread, presence | Community, User, ChatThreadView, app core, design system | RootView, DashboardView |
| [Features/Chat/ChatThreadView.swift](../../mobile-ios/VEXON/Features/Chat/ChatThreadView.swift) | Chat thread + `ChatThreadModel` (paging, merge, send, join/leave room, mark read) | Community, APIClient, RealtimeClient, app core, design system | ConversationsView; VEXONTests |
| [Features/Notifications/NotificationsView.swift](../../mobile-ios/VEXON/Features/Notifications/NotificationsView.swift) | Notifications list (paged, live, mark read) and `NotificationSettingsView` (preferences, permission) | Community, PushManager, app core, design system | RootView, DashboardView, ProfileView |
| [Features/Notifications/NotificationRequiredView.swift](../../mobile-ios/VEXON/Features/Notifications/NotificationRequiredView.swift) | Mandatory notification-permission screen (Enable / Open Settings / Sign out) | NotificationGate, AppModel, design system | RootView |
| [Features/Notifications/InAppBannerView.swift](../../mobile-ios/VEXON/Features/Notifications/InAppBannerView.swift) | `InAppBanner` model and the top banner view for live notifications / chat | design system | RootView (`MainTabView`) |
| [Features/Profile/ProfileView.swift](../../mobile-ios/VEXON/Features/Profile/ProfileView.swift) | Account details, faculty assignments, server/version info, notification settings link, About section, sign-out | FeatureAccess, StudyMaterials, User, ServerConfiguration, BuildSettings, LegalViews, NotificationsView, app core, design system | RootView, DashboardView |
| [Features/Legal/LegalViews.swift](../../mobile-ios/VEXON/Features/Legal/LegalViews.swift) | About the App section, About screen, Terms / Privacy policy viewer | Kit/Legal, BuildSettings, app core, design system | ProfileView |
| [Features/BusTracking/BusTrackingView.swift](../../mobile-ios/VEXON/Features/BusTracking/BusTrackingView.swift) | Bus map screen: search, controls, detail panel, stop list, journey, bus list sheet, trip-sharing card | BusMath, JourneyFormat, Transport, StudentLocator, BusMapView, BusMarker, BusTrackingModel, TransportHistoryView, TripSharingService, app core, design system | RootView, DashboardView |
| [Features/BusTracking/BusTrackingModel.swift](../../mobile-ios/VEXON/Features/BusTracking/BusTrackingModel.swift) | Bus state: config, buses, detail/ETA, search, socket subscribe and live fixes, freshness | BusMath, Transport, API, APIClient, APIError, LoadState, RealtimeClient | BusTrackingView, BusMapView; VEXONTests |
| [Features/BusTracking/BusMapView.swift](../../mobile-ios/VEXON/Features/BusTracking/BusMapView.swift) | MapLibre `UIViewRepresentable`: style, markers, routes, camera commands (`MapCommand`) | BusMath, Transport, BusMarker, BusTrackingModel, MapLibre package | BusTrackingView |
| [Features/BusTracking/BusMarker.swift](../../mobile-ios/VEXON/Features/BusTracking/BusMarker.swift) | Bus icon renderer and MapLibre annotation/marker views (bus, stop, student dot, route line) | BusMath, Transport, Theme | BusMapView, BusTrackingView |
| [Features/BusTracking/TripSharingService.swift](../../mobile-ios/VEXON/Features/BusTracking/TripSharingService.swift) | Staff trip sharing: start/stop trip, background location, batch upload every 5 s | TripFixBuffer, Transport, API, APIClient, APIError, LoadState | AppModel, BusTrackingView |
| [Features/BusTracking/TransportHistoryView.swift](../../mobile-ios/VEXON/Features/BusTracking/TransportHistoryView.swift) | Journey history list and trip detail | JourneyFormat, Transport, app core, design system | BusTrackingView |

## VEXON/Resources

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Resources/Info.plist](../../mobile-ios/VEXON/Resources/Info.plist) | App metadata, `VEXON*` build keys, location usage text, background location mode, ATS local networking, launch screen, portrait only | Config/*.xcconfig values | project.yml (`INFOPLIST_FILE`), BuildSettings |
| [Resources/PrivacyInfo.xcprivacy](../../mobile-ios/VEXON/Resources/PrivacyInfo.xcprivacy) | Apple privacy manifest (precise location, email, user content; no tracking) | — | App Store submission |
| Resources/Assets.xcassets/* — 7 files | Asset catalogue: `Contents.json`, `AccentColor.colorset`, `Background.colorset`, `LaunchBackground.colorset`, `AppIcon.appiconset` (icon slot empty), `Logo.imageset` (`Contents.json` + `jnn_logo.png`) | — | project.yml (app icon / accent), Info.plist (launch colour), RootView / LoginView (`Image("Logo")`), Theme (`Background` colour) |

## VEXONTests/ and VEXONUITests/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [VEXONTests/AppModelTests.swift](../../mobile-ios/VEXONTests/AppModelTests.swift) | Swift Testing suites for `BusTrackingModel`, `LoginFormModel`, `ChatThreadModel` with a `StubTransport` | BusTrackingModel, LoginView, ChatThreadView, RealtimeClient, APIClient, HTTPTransport, Kit models | scheme VEXON test action |
| [VEXONUITests/LaunchUITests.swift](../../mobile-ios/VEXONUITests/LaunchUITests.swift) | XCTest UI smoke tests: sign-in shown, offline validation, invalid server address rejected | — (launches the app with `-ui-testing`) | scheme VEXON test action |
