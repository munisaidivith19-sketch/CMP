# 09 — The Expo / React Native Android app (`mobile/`)

**Summary.** `mobile/` holds the original Android client, written in React Native with Expo SDK 57 and `expo-router`. The npm package name is `vexon-mobile` and the app name is "Vexon". It talks to the same Node.js API and Socket.IO server as the web app. The project README now calls it "the original Android client"; the native Kotlin app in `mobile-kotlin/` is a rewrite of it and is the one marked as production. The Expo app still builds and is still useful as a reference, but new features (Terms acceptance, bus tracking, exams, skill wallet and others) were added only to the Kotlin app.

## Contents

1. [Status and relationship to the native apps](#1-status-and-relationship-to-the-native-apps)
2. [Tech stack](#2-tech-stack)
3. [Configuration files](#3-configuration-files)
4. [Folder layout](#4-folder-layout)
5. [Boot flow](#5-boot-flow)
6. [Routes (screens)](#6-routes-screens)
7. [State, API client and auth](#7-state-api-client-and-auth)
8. [Real-time (Socket.IO)](#8-real-time-socketio)
9. [Push notifications and deep links](#9-push-notifications-and-deep-links)
10. [Theme, components and utils](#10-theme-components-and-utils)
11. [Running, building and testing](#11-running-building-and-testing)
12. [How to add a screen](#12-how-to-add-a-screen)
13. [Common problems](#13-common-problems)

Words used here: **Expo** = a toolkit on top of React Native that manages native modules and builds. **EAS** = Expo Application Services, Expo's cloud build service. **Prebuild** = Expo generating the `android/` native project from `app.config.js`. **Dev client** = a debug APK of this app that loads JavaScript from your computer (Metro). **Expo Go** = Expo's generic store app; it lacks some native modules. **RTK Query** = the data-fetching part of Redux Toolkit. See also the glossary in [00-start-here.md](00-start-here.md).

---

## 1. Status and relationship to the native apps

| Fact | Source |
|---|---|
| README lists `mobile/` as "Android app (Expo) — The original Android client; the Kotlin app is a rewrite of it". | [README.md](../README.md) (repository table) |
| README lists `mobile-kotlin/` as "Production: release builds target `https://jnn.onrender.com`". | [README.md](../README.md) |
| `mobile-kotlin/README.md` says: "A Kotlin + Jetpack Compose rewrite of the Expo app in `../mobile`" and "The Expo app is unchanged and still builds as before." | [mobile-kotlin/README.md](../mobile-kotlin/README.md) |
| Both apps use Android package `com.vexon.campus` for release. The Kotlin *debug* build uses `com.vexon.campus.native` so it can sit next to the Expo dev build. | `app.config.js`, `mobile-kotlin/README.md` |
| Last commit touching `mobile/`: 14 Nov 2026. Last commit touching `mobile-kotlin/`: 29 Nov 2026 (plus many uncommitted Kotlin changes). | `git log` |
| `mobile/AGENTS.md` and `mobile/CLAUDE.md` contain only generic Expo guidance for AI coding agents (use expo-router, `npx expo install`, never hand-edit generated `android/`). They do not describe project status. | [AGENTS.md](../mobile/AGENTS.md) |

**Which app ships to users?** The README marks the Kotlin app as production. Not confirmed from code whether any Expo build is still installed on users' phones. Because both release builds use the same package name, they cannot be installed side by side; a user has one or the other.

**Feature parity (verified by searching the source).** The Kotlin app has screen files the Expo app has no equivalent for: `Legal.kt` (Terms), `BusTracking.kt`, `TransportHistory.kt`, `Exams.kt`, `SkillWallet.kt`, `FastGateScan.kt`, `NotificationSettings.kt`. A search of `mobile/src` finds no code for Terms acceptance, `mustChangePassword`, `PASSWORD_CHANGE_REQUIRED` or `TERMS_ACCEPTANCE_REQUIRED`. Consequence: the server's `firstSignInTermsGate` and `passwordChangeGate` ([server/src/middleware/platform.js](../server/src/middleware/platform.js)) answer 403 to most requests for a new staff account or an account with a temporary password, and the Expo app has no screen to resolve that. It will just show the error message. Treat the Expo app as **feature-frozen** unless you decide to revive it.

```mermaid
flowchart LR
  Server["server/ (Express + Socket.IO)"]
  Web["client/ (web)"]
  Expo["mobile/ (Expo, original Android)"]
  Kotlin["mobile-kotlin/ (native Android, production)"]
  IOS["mobile-ios/ (SwiftUI, not production-ready)"]
  Web --> Server
  Expo --> Server
  Kotlin --> Server
  IOS --> Server
  Expo -. "rewritten as" .-> Kotlin
```

---

## 2. Tech stack

All versions come from [mobile/package.json](../mobile/package.json). Entry point: `"main": "expo-router/entry"`.

| Package | Version | What it is for | Where it is used |
|---|---|---|---|
| `expo` | ~57.0.24 | Expo SDK | `utils/native.js` (`requireOptionalNativeModule`) |
| `react` / `react-native` | 19.2.3 / 0.86.3 | UI runtime (New Architecture on: `newArchEnabled: true`) | everywhere |
| `expo-router` | ~57.0.22 | File-based routing under `src/app/` | all route files, `_layout.js` files |
| `@reduxjs/toolkit`, `react-redux` | ^2.12 / ^9.3 | Store + RTK Query API client | `store/`, `services/api.js` |
| `socket.io-client` | ^4.8.3 | Live updates, chat | `services/socket.js` |
| `expo-secure-store` | ~57.0.4 | Encrypted storage for refresh token and saved server URL | `config.js`, `services/session.js` |
| `expo-notifications` | ~57.0.20 | Expo push token, tap handling | `services/push.js` |
| `expo-device` | ~57.0.2 | Real-device check for push; device name header | `services/push.js`, `services/session.js` |
| `expo-constants` | ~57.0.19 | EAS project id, dev-server host, Expo Go detection | `config.js`, `services/push.js`, `utils/native.js` |
| `expo-camera` | ~57.0.6 | Gate-pass QR scanner (loaded only if native module exists) | `components/QrScanner.js` |
| `expo-location` | ~57.0.20 | One foreground location read for "Return to campus" | `components/ReturnToCampus.js` |
| `expo-image-picker` | ~57.0.19 | Photos for avatar, lost & found, complaints, achievements, announcements, documents, emergency pass | `profile.js`, `achievements/new.js`, `complaints/new.js`, `lost-found/new.js`, `AnnouncementForm.js`, `AttachDocument.js`, `EmergencyGatePass.js` |
| `expo-file-system` (legacy API), `expo-sharing` | ~57.0.7 / ~57.0.22 | Download attendance-report PDF and open the share sheet | `services/reports.js` |
| `expo-linear-gradient` | ~57.0.2 | Gradient hero cards and tiles | `ui.js`, `login.js`, `(tabs)/index.js`, `events/index.js`, `StudyAssistant.js` |
| `expo-font`, `@expo-google-fonts/plus-jakarta-sans` | — | Plus Jakarta Sans font | `app/_layout.js` (`useFonts`), `theme.js` |
| `expo-splash-screen`, `expo-status-bar` | — | Keep splash until session restored; status bar style | `app/_layout.js` |
| `expo-linking` | ~57.0.10 | Listed as a dependency; not imported directly by any source file (expo-router uses it) | — |
| `expo-build-properties` | ~57.0.21 | Config plugin: `usesCleartextTraffic` | `app.config.js` |
| `@react-native-community/datetimepicker` | 9.1.0 | Native date/time picker | `DateField.js`, `DateTimeField.js` |
| `react-hook-form` | ^7.88 | Login form | `app/login.js` |
| `react-native-svg` | 15.15.4 | Percent ring drawing | `components/ui.js` |
| `lucide-react-native` | ^1.48 | Icons | almost every screen |
| `date-fns` | ^4.4 | Date formatting | `utils/format.js` and several screens |
| `react-native-safe-area-context`, `react-native-screens` | — | Safe areas; native screen containers | layouts, `ui.js` |
| `react-dom` | ^19.2.3 | Not imported by any source file; the app targets Android only | — |
| Dev: `eslint`, `eslint-config-expo` | ^9 / ~57.0.2 | Lint (`npm run lint`) | `eslint.config.js` |

`scripts/native-build-check.js` also requires `@expo/fingerprint` (comes with Expo, not listed directly).

---

## 3. Configuration files

### 3.1 `app.config.js` (Expo config)

[mobile/app.config.js](../mobile/app.config.js) is JavaScript, not JSON, so it can read environment variables.

| Item | Value / rule |
|---|---|
| Name / slug / URL scheme | `Vexon` / `vexon` / `vexon` (so `vexon://…` deep links open the app) |
| Version | `1.0.0`, Android `versionCode: 1` (EAS `appVersionSource: local`, so you must bump these by hand) |
| Orientation / UI style | portrait / light only |
| Android package | env `ANDROID_PACKAGE`, else `com.vexon.campus` |
| iOS bundle id | `com.vexon.campus` (iOS was never the focus of this app) |
| Permissions | `POST_NOTIFICATIONS`, `READ_MEDIA_IMAGES`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `CAMERA` |
| Blocked permissions | `RECORD_AUDIO`, `ACCESS_BACKGROUND_LOCATION` |
| Cleartext HTTP | Allowed only when `EXPO_PUBLIC_API_URL` is empty or starts with `http://` |
| Plugins | expo-router, expo-secure-store, expo-font, expo-sharing, expo-notifications (colour), expo-image-picker (photo permission text), expo-location (foreground only), expo-camera (no microphone), expo-splash-screen, expo-build-properties |
| `extra.eas.projectId` | env `EAS_PROJECT_ID` (needed for Expo push tokens) |

**Environment variables read (names only):**

| Variable | Read in | Purpose |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `app.config.js`, `src/config.js` | Backend base URL (no trailing slash, no `/api`). Inlined into the JS bundle at build time. |
| `EAS_PROJECT_ID` | `app.config.js` | EAS project id for push tokens |
| `ANDROID_PACKAGE` | `app.config.js` | Override application id |
| `GOOGLE_SERVICES_JSON` | `app.config.js` | Path to a `google-services.json` for FCM (only added if set) |

[mobile/.env.example](../mobile/.env.example) documents `EXPO_PUBLIC_API_URL` and `EAS_PROJECT_ID`. A real `mobile/.env` exists locally but is git-ignored.

### 3.2 `eas.json` (cloud build profiles)

| Profile | Output | `EXPO_PUBLIC_API_URL` set in file | Notes |
|---|---|---|---|
| `development` | APK, internal distribution | a LAN placeholder address | `developmentClient: false` — so this is a normal debug-free APK pointed at a LAN server, **not** a dev client |
| `preview` | APK, internal | `https://vexon.your-college.edu` (placeholder) | Used by `npm run build:apk` |
| `production` | Android App Bundle (`.aab`) | same placeholder | For Play Store |

The URLs in `eas.json` are placeholders. Replace them (or rely on the in-app server setting, see §7.2) before building. `cli.version` requires EAS CLI ≥ 16.

### 3.3 `android/` folder

`mobile/android/` exists on disk but is **git-ignored** (`/android` in [.gitignore](../mobile/.gitignore)). It is prebuild output, created by `npx expo prebuild -p android` (which `run-android.bat` runs when needed). Never edit it by hand; change `app.config.js` and re-run prebuild. `mobile/dist/` (from `expo export`) and `mobile/.expo/` are also git-ignored.

### 3.4 Other config

| File | Purpose |
|---|---|
| [eslint.config.js](../mobile/eslint.config.js) | Flat config: `eslint-config-expo/flat`, ignores `dist/*` |
| [.gitignore](../mobile/.gitignore) | Ignores node_modules, `.expo/`, `dist/`, `/android`, `/ios`, keystores (`*.jks`, `*.p12`, `*.key`…), `.env` |
| [.claude/settings.json](../mobile/.claude/settings.json) | Enables the `expo` Claude Code plugin; no effect on the app |
| [scripts/native-build-check.js](../mobile/scripts/native-build-check.js) | Compares the current Expo native fingerprint with the one saved after the last native build (`.expo/native-build-fingerprint.json`). `check` exits 1 if a rebuild is needed; `record` saves it. |
| `assets/` | `icon.png`, `splash-icon.png`, `favicon.png`, `android-icon-foreground/background/monochrome.png` (adaptive icon) |

---

## 4. Folder layout

```
mobile/
├── app.config.js, eas.json, package.json, eslint.config.js
├── assets/                 icons + splash
├── scripts/native-build-check.js
├── tests/*.test.mjs        node:test unit tests for pure utils
└── src/
    ├── app/                expo-router routes (every file = screen)
    │   ├── _layout.js      root: Redux Provider, session restore, socket, push
    │   ├── login.js, +not-found.js
    │   └── (app)/          signed-in group (auth gate in _layout.js)
    │       ├── (tabs)/     bottom tabs: Home, Chat, Campus, Alerts, Profile
    │       └── …feature folders
    ├── components/         shared UI and feature widgets
    ├── services/           api.js (RTK Query), session, socket, push, reports, connection
    ├── store/              Redux store + auth slice
    ├── utils/              pure helpers (some unit-tested)
    ├── config.js           backend URL selection
    └── theme.js            design tokens + role/domain constants
```

Folder names in parentheses, like `(app)` and `(tabs)`, are expo-router **groups**: they organise layouts but do not appear in the URL. So `src/app/(app)/(tabs)/chat.js` is the route `/chat`.

---

## 5. Boot flow

```mermaid
flowchart TD
  Entry["expo-router/entry (package.json main)"] --> Root["src/app/_layout.js Layout"]
  Root --> Prov["Redux Provider + SafeAreaProvider"]
  Prov --> RootC["Root component"]
  RootC --> Fonts["useFonts Plus Jakarta Sans"]
  RootC --> Restore["useSessionRestore"]
  Restore --> LoadSrv["loadServerOverride (SecureStore)"]
  LoadSrv --> Refresh["refreshSession POST /api/auth/refresh"]
  Refresh -->|"offline"| Offline["OfflineLaunch screen (retry or skip)"]
  Refresh -->|"session or none"| Ready["dispatch sessionChecked"]
  Ready --> Stack["Root Stack"]
  Stack --> AppGroup["(app)/_layout.js"]
  AppGroup -->|"no user"| Login["Redirect to /login"]
  AppGroup -->|"user"| Tabs["(tabs)/_layout.js bottom tabs"]
  RootC --> RT["useRealtime: socket + push token + tap handler"]
```

Step by step:

1. `SplashScreen.preventAutoHideAsync()` keeps the splash visible.
2. `useSessionRestore` loads a saved server URL, then calls `refreshSession()` with the refresh token from SecureStore.
   - Server unreachable → `OfflineLaunch` screen ("Can't reach Vexon") with **Try again** and **Change server / sign in**. The user stays signed in.
   - 401 → token cleared, user goes to login.
   - Success → `setCredentials({ user, accessToken })`.
3. When fonts are loaded (or failed) and the session check is done, the splash hides.
4. The root `Stack` renders. `(app)/_layout.js` redirects to `/login` if `auth.user` is null.
5. `useRealtime` (runs when a user id exists) opens the socket, registers the push token once per user, and listens for notification taps.
6. `ErrorBoundary` exported from `_layout.js` catches render errors in any screen and shows "Something went wrong" with Try again / Go home.
7. `ConnectionBanner` shows "Offline — reconnecting…" while signed in and the server is unreachable.

### Login sequence

```mermaid
sequenceDiagram
  participant U as User
  participant L as "login.js"
  participant API as "RTK Query api"
  participant S as "Server /api"
  participant SS as SecureStore
  U->>L: email + password
  L->>API: login mutation
  API->>S: POST /auth/login (x-client-platform: mobile)
  S-->>API: user, accessToken, refreshToken
  L->>SS: saveRefreshToken
  L->>L: dispatch setCredentials
  L-->>U: Redirect to home once user is set
```

Login shows a lockout message on HTTP 423 and the remaining attempts when the server sends them. Once `auth.user` is set, `login.js` renders `<Redirect href="/" />`. The login screen also has a **Server** section: "Test & save" calls `checkServer(url)` (GET `/api/health`, expects `{ status: 'ok' }`) and then `setServerUrl`; "Use default server" clears the override.

Logout (in `(tabs)/profile.js`): POST `/api/auth/logout` with the refresh token, `clearRefreshToken()`, `disconnectSocket()`, `dispatch(loggedOut())`.

---

## 6. Routes (screens)

Paths are relative to `mobile/src/app/`. "Roles" means what the **app** shows or hides; the server always enforces the real rules. Role names: `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `alumni`. All endpoints below are under `/api`.

### 6.1 Root and tabs

| Route file | URL | Purpose | Roles (app-side) | API endpoints |
|---|---|---|---|---|
| `_layout.js` | — | Root layout (see §5) | all | `POST /auth/refresh`, `POST /auth/push-token` |
| `login.js` | `/login` | Sign in + server address setting | public | `POST /auth/login`, `GET /health` |
| `+not-found.js` | any unknown | "Open this on the web" for web-only links | all | — |
| `(app)/_layout.js` | — | Auth gate (redirect to `/login`) | signed in | — |
| `(app)/(tabs)/_layout.js` | — | Bottom tabs with unread badges | signed in | `GET /chat/unread`, `GET /notifications?limit=1` |
| `(tabs)/index.js` | `/` | Home dashboard; separate layouts for security (`SecurityHome`, IN/OUT buttons) and alumni (`AlumniHome`) | all; summary cards for `hod` + college-wide roles | `GET /dashboard`, `/attendance/my`, `/attendance/summary`, `/timetable/current`, `/gate-pass`, `/gate-pass/dashboard/security`, `/chat/unread`, `/alumni/dashboard` |
| `(tabs)/chat.js` | `/chat` | Conversation list, typing/presence; HOD sees pending group requests | all | `GET /chat/conversations`, `GET /chat/requests` |
| `(tabs)/campus.js` | `/campus` | Grid of feature tiles, filtered by role (see below) | all | — |
| `(tabs)/notifications.js` | `/notifications` | Notification list; tap opens mapped route | all | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` |
| `(tabs)/profile.js` | `/profile` | Edit profile, avatar, sign out | all | `PUT /users/me`, `PUT /users/me/avatar`, `POST /auth/logout` |

**Campus tile rules** (`campus.js`): admin sees "Create login" and "Group requests"; principal sees "Group requests"; a faculty member with `section`, `inChargeYear` and `inChargeSemester` sees "My class". Security hides academics/community tiles; warden and security hide timetable, study materials, holidays, achievements; alumni hide timetable, attendance, study materials, gate pass, lost & found, complaints, holidays; AO hides study materials; OD & Leave only for students, faculty, HOD, principal, admin; Hostel only for `HOSTEL_ROLES` (admin, principal, dean, ao, chairman, warden).

### 6.2 Academics

| Route file | URL | Purpose | Roles | API endpoints |
|---|---|---|---|---|
| `(app)/timetable.js` | `/timetable` | Own timetable; faculty/HOD master timetable and faculty availability | not warden/security | `GET /timetable`, `/timetable/master`, `/timetable/faculty-availability` |
| `(app)/attendance.js` | `/attendance` | Students: own % + records + correction requests. Staff: renders `StaffAttendance` | all except alumni/security tiles | `GET /attendance/my`, `/attendance/records`, `GET/POST /attendance/corrections` (+ staff endpoints in §10) |
| `(app)/od-leave.js` | `/od-leave` | Apply for OD/leave (students); review queue (faculty, hod, principal, admin) | see roles | `GET /attendance/od-leave/my`, `/attendance/od-leave/reviews`, `POST /attendance/od-leave`, `PATCH /attendance/od-leave/:id/review`, `PATCH …/:id/cancel`, `POST /uploads?kind=document` |
| `(app)/holidays.js` | `/holidays` | Upcoming holidays; principal can add/delete | all; add = principal | `GET /holidays`, `GET /holidays/options`, `POST /holidays`, `DELETE /holidays/:id` |
| `(app)/calendar.js` | `/calendar` | Month view of events and holidays | all | `GET /events`, `GET /holidays` |
| `(app)/study-materials.js` | `/study-materials` | Materials list + AI Study Assistant (students) | not AO/warden/security | `GET /study-materials`, `POST /ai/study-assistant/chat`, `DELETE /ai/study-assistant/conversations/:id` |
| `(app)/class/students.js` | `/class/students` | Class In-Charge manages own students' logins | faculty in-charge | `GET/POST /class-students`, `GET/PATCH /class-students/:id`, `POST /users/:id/reset-password` |

### 6.3 Gate pass and hostel

| Route file | URL | Purpose | Roles | API endpoints |
|---|---|---|---|---|
| `(app)/gate-pass/index.js` | `/gate-pass` | Student: current pass, QR, parent OTP, return. Staff: review queue (faculty → HOD → principal), emergency review (ao/dean/chairman), bind groups, security verify/OUT | all except alumni | `GET /gate-pass`, `/gate-pass/dashboard`, `/gate-pass/dashboard/security`, `PATCH /gate-pass/:id/{faculty-review,hod-review,principal-review,emergency-review,cancel,out}`, `POST /gate-pass/verify` |
| `(app)/gate-pass/new.js` | `/gate-pass/new` | Request a pass (or day-scholar outing; emergency form) | students | `POST /gate-pass`, `POST /gate-pass/outing`, `POST /gate-pass/emergency`, uploads |
| `(app)/gate-pass/[id].js` | `/gate-pass/:id` | Pass detail, QR, timeline, return-to-campus | owner / reviewers | `GET /gate-pass/:id` (+ components) |
| `(app)/gate-pass/out.js` | `/gate-pass/out` | Security exit screen (`GateVerify direction="out"`) | security | `POST /gate-pass/verify`, `PATCH /gate-pass/:id/out` |
| `(app)/gate-pass/in.js` | `/gate-pass/in` | Security return screen (`GateVerify direction="in"`) | security | `POST /gate-pass/return/verify`, `PATCH /gate-pass/:id/in` |
| `(app)/gate-pass/mass.js` | `/gate-pass/mass` | Institutional mass outpass | principal | `GET /gate-pass/dashboard`, `POST /gate-pass/mass-approve` |
| `(app)/hostel.js` | `/hostel` | Hostel summary and student list (inside/outside) | `HOSTEL_ROLES` | `GET /hostel/summary`, `GET /hostel/students` |
| `(app)/sos.js` | `/sos` | Raise SOS; responders acknowledge/resolve | all; respond = security, admin, hod, principal, chairman | `GET/POST /sos`, `PATCH /sos/:id/ack`, `PATCH /sos/:id/resolve` |

### 6.4 Community and communication

| Route file | URL | Purpose | Roles | API endpoints |
|---|---|---|---|---|
| `(app)/announcements.js` | `/announcements` | List; post (via `AnnouncementForm`), pin, delete | post = principal, hod (`scopesFor` in `AnnouncementForm.js`); admin or the author can delete | `GET/POST /announcements`, `DELETE /announcements/:id`, `PATCH /announcements/:id/pin` |
| `(app)/events/index.js` | `/events` | Event list | all | `GET /events` |
| `(app)/events/[id].js` | `/events/:id` | Detail, register/cancel, participants + per-day attendance | register = students | `GET /events/:id`, `POST/DELETE /events/:id/register`, `GET /events/:id/participants`, `PATCH /events/:id/attendance/:userId` |
| `(app)/clubs/index.js` | `/clubs` | Club list | all | `GET /clubs` |
| `(app)/clubs/[slug].js` | `/clubs/:slug` | Club detail, join request, cancel, leave | students | `GET /clubs/:id`, `POST/DELETE /clubs/:id/join`, `POST /clubs/:id/leave` |
| `(app)/discussions/index.js` | `/discussions` | Forum list | all | `GET /discussions` |
| `(app)/discussions/new.js` | `/discussions/new` | New thread | all | `POST /discussions` |
| `(app)/discussions/[id].js` | `/discussions/:id` | Thread, live replies, upvote | all | `GET /discussions/:id`, `POST /discussions/:id/replies`, `POST /discussions/:id/upvote` |
| `(app)/chat/[id].js` | `/chat/:id` | Conversation: send/edit, typing, read receipts, presence | members | `GET /chat/conversations/:id`, `GET/POST /chat/conversations/:id/messages`, `PATCH …/messages/:msgId` |
| `(app)/chat/new.js` | `/chat/new` | Start direct chat or create group (HOD class groups) | groups: admin, hod, faculty | `GET /users`, `/users/people-filters`, `/chat/group-class`, `POST /chat/conversations` |
| `(app)/admin/chat-requests.js` | `/admin/chat-requests` | Approve/reject group requests | admin, principal | `GET /chat/requests`, `PATCH /chat/requests/:id` |
| `(app)/admin/create-user.js` | `/admin/create-user` | Create a login | admin | `POST /admin/users` |
| `(app)/people/[id].js` | `/people/:id` | User profile, "Message" button | all | `GET /users/:id`, `POST /chat/conversations` |
| `(app)/search.js` | `/search` | Global search | all | `GET /search?q=` |
| `(app)/lost-found/index.js` | `/lost-found` | Lost & found list | not alumni | `GET /lost-found` |
| `(app)/lost-found/new.js` | `/lost-found/new` | Report item with photo | not alumni | `POST /uploads?kind=image`, `POST /lost-found` |
| `(app)/lost-found/[id].js` | `/lost-found/:id` | Item, matches, close | owner/staff | `GET /lost-found/:id`, `/lost-found/:id/matches`, `PATCH /lost-found/:id/status` |
| `(app)/complaints/index.js` | `/complaints` | My complaints / authority dashboard | not alumni/security | `GET /complaints`, `GET /complaints/dashboard` |
| `(app)/complaints/new.js` | `/complaints/new` | Register complaint | students etc. | `POST /uploads?kind=image`, `POST /complaints` |
| `(app)/complaints/[id].js` | `/complaints/:id` | Detail; authority update; resolved / not resolved / cancel | owner/authority | `GET /complaints/:id`, `PATCH /complaints/:id/{authority-update,resolved,not-resolved,cancel}` |
| `(app)/achievements/index.js` | `/achievements` | Achievement feed | not warden/security | `GET /achievements` |
| `(app)/achievements/new.js` | `/achievements/new` | Post achievement | principal, hod | `GET /achievements/students`, `POST /uploads?kind=image`, `POST /achievements` |
| `(app)/achievements/[id].js` | `/achievements/:id` | Detail; congratulate, feature, delete, hide request + resolve | per server | `GET/DELETE /achievements/:id`, `PATCH …/feature`, `POST …/congratulate`, `POST …/hide-request`, `PATCH …/hide-request/:reqId` |
| `(app)/settings/security.js` | `/settings/security` | Change password, sessions, login history | all | `POST /auth/change-password`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `POST /auth/sessions/revoke-others`, `GET /auth/login-history` |

### 6.5 Alumni network

| Route file | URL | Purpose | Roles | API endpoints |
|---|---|---|---|---|
| `(app)/alumni/index.js` | `/alumni` | Tabs: directory, my profile, jobs, events, chapters, mentorship; staff links to verification/analytics | all; staff = admin, hod, principal, dean, chairman | `GET /alumni`, `/alumni/filters`, `/alumni/me` (GET/PUT), `/alumni/jobs`, `/alumni/events`, `/alumni/chapters`, `/mentorship-requests` (GET/POST/PATCH) |
| `(app)/alumni/[id].js` | `/alumni/:id` | Alumni profile; request mentorship; verify/reject | all; verify = staff | `GET /alumni/:id`, `POST /mentorship-requests`, `PATCH /alumni/:id/verify`, `POST /alumni/:id/reject` |
| `(app)/alumni/admin/verification.js` | `/alumni/admin/verification` | Verification queue | staff (server-enforced) | `GET /alumni`, verify/reject |
| `(app)/alumni/admin/analytics.js` | `/alumni/admin/analytics` | Analytics | staff (server-enforced) | `GET /alumni/analytics` |
| `(app)/alumni/jobs/new.js` | `/alumni/jobs/new` | Post job | per server | `POST /alumni/jobs` |
| `(app)/alumni/jobs/[id].js` | `/alumni/jobs/:id` | Job detail, apply/withdraw, applications, close/reopen/remove | per server | `GET /alumni/jobs/:id`, `/alumni/jobs/:id/applications`, `/alumni/job-applications/mine`, `POST …/apply`, `PATCH /alumni/job-applications/:id`, `…/withdraw`, `PATCH …/close`, `…/reopen`, `DELETE /alumni/jobs/:id` |
| `(app)/alumni/events/new.js` | `/alumni/events/new` | Host alumni event | per server | `POST /alumni/events` |
| `(app)/alumni/events/[id].js` | `/alumni/events/:id` | RSVP, attendees, check-in | per server | `GET /alumni/events/:id`, `POST/DELETE …/rsvp`, `GET …/attendees`, `POST …/checkin` |
| `(app)/alumni/chapters/[slug].js` | `/alumni/chapters/:slug` | Chapter wall: join/leave, posts, likes, comments | per server | `GET /alumni/chapters/:slug`, `POST/DELETE …/join`, `GET/POST …/posts`, `POST /alumni/chapters/posts/:id/like`, `GET/POST …/posts/:id/comments` |
| `(app)/alumni/sessions/index.js` | `/alumni/sessions` | Mentorship sessions; complete, cancel, notes | alumni + mentees | `GET /mentorship/sessions`, `PATCH /mentorship/sessions/:id/{cancel,complete,notes}` |
| `(app)/alumni/sessions/book.js` | `/alumni/sessions/book?mentor=` | Book a slot | mentees | `GET /mentorship/slots`, `GET /mentorship-requests`, `POST /mentorship/sessions` |

`services/api.js` defines more alumni endpoints (slots create/delete, invites, chapter admin, post pin/delete, comments delete) than the screens currently call.

---

## 7. State, API client and auth

### 7.1 Redux store — [src/store/](../mobile/src/store/)

- `store/index.js`: `configureStore` with two reducers: `auth` and `api` (RTK Query). `setupListeners` is customised: "focus" = Android `AppState` becoming `active`; "online/offline" = the app's own connection flag from `services/connection.js`. RTK Query then refetches stale data at those moments.
- `store/authSlice.js`: state `{ user, accessToken, ready }`. Actions `setCredentials`, `setUser`, `loggedOut`, `sessionChecked`; selector `selectUser`. The **refresh token is never in Redux**; it is only in SecureStore.

### 7.2 Backend URL — [src/config.js](../mobile/src/config.js)

Priority order:

1. A server URL saved on the device (SecureStore key `vexon.serverUrl`, set from the login screen).
2. `EXPO_PUBLIC_API_URL` at build time.
3. In development only (`__DEV__`), `http://<host that served the JS bundle>:5000`.

Other exports: `getApiUrl`, `setServerUrl`, `checkServer` (GET `/api/health`), `fetchWithTimeout` (15 s default), `assetUrl` (turns `/uploads/x.png` into a full URL).

### 7.3 API client — [src/services/api.js](../mobile/src/services/api.js)

- One RTK Query `createApi` with ~200 endpoints and generated hooks (`useGetXQuery`, `useXMutation`).
- `baseUrl` is built **per request** as `${getApiUrl()}/api`, so changing the server applies at once. Default timeout 20 s (study assistant 90 s).
- Every request sends `Authorization: Bearer <accessToken>` plus `x-client-platform: mobile` and `x-device-name`. The server's `isMobileClient` ([server/src/utils/tokens.js](../server/src/utils/tokens.js)) uses this header to return the refresh token in the response body instead of a cookie.
- On 401 (except login/refresh/logout) it calls `refreshSession()` once and replays. If refresh says "offline", the user is not logged out.
- Reads (queries) are retried up to 2 times on network errors; writes are never retried.
- Tags (e.g. `GatePass`, `Chat`, `Attendance`) drive cache invalidation; socket events invalidate them too (§8).
- `errMsg(err)` turns errors into user-friendly text.

### 7.4 Session — [src/services/session.js](../mobile/src/services/session.js)

`refreshSession()` POSTs `{ refreshToken }` to `/api/auth/refresh`. The server rotates the refresh token each call and revokes the session if an old one is replayed, so only **one refresh runs at a time** (shared promise `inflight`). Results: `null` (no token / 401 → token deleted), `{ offline: true }` (network or non-401 error → token kept), or a new session.

```mermaid
stateDiagram-v2
  [*] --> Launch
  Launch --> Restoring : loadServerOverride and refreshSession
  Restoring --> SignedIn : session ok
  Restoring --> SignedOut : no token or 401
  Restoring --> OfflineLaunch : network error
  OfflineLaunch --> Restoring : Try again
  OfflineLaunch --> SignedOut : Change server / sign in
  SignedOut --> SignedIn : login
  SignedIn --> SignedIn : 401 then refresh ok
  SignedIn --> SignedOut : refresh 401 or logout
```

### 7.5 Other services

- [connection.js](../mobile/src/services/connection.js): app-wide online flag (`useOnline`), set by socket events and API network errors. No NetInfo module is used.
- [reports.js](../mobile/src/services/reports.js): `downloadAttendanceReport(type, params)` downloads `GET /api/attendance/reports/:type?format=pdf` to the cache folder (token in header, never in URL), renames it to the server's filename, then opens the share sheet.

---

## 8. Real-time (Socket.IO)

[src/services/socket.js](../mobile/src/services/socket.js) keeps **one** connection to `getApiUrl()` (websocket transport only). The access token is sent through the `auth` callback. On `connect_error` with message `unauthorized`, or on `io server disconnect`, it refreshes the session and reconnects. When the app returns to the foreground it reconnects.

Helpers: `useSocketEvent(event, handler)`, `useSocketRoom(joinEvent, leaveEvent, id)` (re-joins after every reconnect), `emit`, `emitWithAck` (5 s timeout).

**Events the app listens to** (in `_layout.js` `LIVE_TAGS` → RTK tags invalidated):

| Server event | Invalidated tags |
|---|---|
| `notification` | Notification, Dashboard |
| `announcement:changed` | Announcement, Dashboard |
| `event:changed` | Event, Dashboard |
| `club:changed` | Club, Dashboard |
| `discussion:changed` | Discussion, Dashboard |
| `attendance:updated` | Attendance, Correction |
| `od_leave:updated` | ODLeave, Attendance |
| `gatepass:updated` | GatePass, Hostel |
| `timetable:updated` | Timetable |
| `holiday:changed` | Holiday, Attendance, Timetable |
| `lostfound:updated` | LostFound |
| `complaint:updated` | Complaint |
| `chat:message`, `chat:conversation`, `chat:read`, `chat:messageDeleted` | Chat |
| `sos:new`, `sos:updated` | SOSAlert, Dashboard |

On every (re)connect all of these tags are invalidated.

**Screen-level events:**

| Screen | Listens | Emits |
|---|---|---|
| `(tabs)/chat.js` | `chat:message`, `chat:typing`, `presence:update` | — |
| `chat/[id].js` | `chat:message`, `chat:messageEdited`, `chat:messageDeleted`, `chat:read`, `chat:typing`, `presence:update` | `chat:join` / `chat:leave` (room), `chat:typing`, `chat:read` (with ack) |
| `discussions/[id].js` | `discussion:reply` | `discussion:join` / `discussion:leave` |

The server side of these events is described in the server/socket chapter (`server/src/config/socket.js`).

---

## 9. Push notifications and deep links

[src/services/push.js](../mobile/src/services/push.js):

- `expo-notifications` is `require`d only when **not** in Expo Go (it crashes on import there).
- Foreground notifications show as banners.
- `getPushToken()`: creates Android channel `default` ("Vexon", high importance), returns null on emulators, asks permission, needs an EAS project id (`EAS_PROJECT_ID`), then returns an **Expo push token** (`getExpoPushTokenAsync`).
- `_layout.js` sends it to `POST /api/auth/push-token` once per signed-in user.
- The server sends Expo pushes via `https://exp.host/--/api/v2/push/send` ([server/src/services/pushService.js](../server/src/services/pushService.js)), optionally with `EXPO_ACCESS_TOKEN`. FCM credentials for the Android build must be set up in EAS (`eas credentials`) or with `GOOGLE_SERVICES_JSON`.

```mermaid
sequenceDiagram
  participant App as "Expo app"
  participant Expo as "Expo push service"
  participant S as Server
  App->>Expo: getExpoPushTokenAsync(projectId)
  Expo-->>App: ExponentPushToken
  App->>S: POST /api/auth/push-token
  S->>Expo: POST exp.host push/send (data.link)
  Expo-->>App: notification
  App->>App: tap, mobileRoute(link), router.push
```

**Deep links.** Notifications carry a web-style `link` (e.g. `/gate-pass/123`). `utils/links.js` `mobileRoute(link)`:

- Rejects anything not starting with a single `/`.
- `/attendance?tab=od-leave` → `/od-leave`.
- Web-only paths (`/admin/reports`, `/admin/clubs`, `/admin/users`, `/admin/activity`, `/admin/security`, `/admin/academics`, `/admin/attendance`, `/admin/complaints`, `/dev/otp`) → `null` (no navigation).
- Otherwise the link is used as-is, because expo-router paths match the web paths. Unknown paths land on `+not-found.js`.

The URL scheme `vexon://` is registered in `app.config.js`; no extra handling code for incoming URLs was found beyond what expo-router does automatically.

---

## 10. Theme, components and utils

### 10.1 [theme.js](../mobile/src/theme.js)

Design tokens: `colors` (light sky-blue "glass" palette), `gradients`, `fonts` (Plus Jakarta Sans weights), `space`, `radius`, `shadow`/`shadowSoft`/`shadowLg`. It also holds **domain constants** shared by screens: `ROLE_LABELS`, `STUDENT_ROLES`, `STAFF`, `COLLEGE_WIDE`, `ATTENDANCE_READ_ONLY`, `SUMMARY_VIEW`, `GROUP_CREATORS`, `DEPARTMENTS`, `SECTIONS`, `ACADEMIC_YEARS`, complaint categories/statuses, `SOS_*`, `ACHIEVEMENT_*`, `HOSTEL_ROLES`. If the server changes a role list or department, update it here too.

### 10.2 Components ([src/components/](../mobile/src/components/))

| Component | Purpose |
|---|---|
| `ui.js` | Design system: `T` (text variants), `Screen`, `Header`, `Card`, `SoftRow`, `Tile`, `SectionTitle`, `Button`, `IconButton`, `Input`, `Segmented`, `Chip`, `Badge`, `StatusBadge`, `Avatar`, `IconTile`, `Loading`, `EmptyState`, `ErrorState`, `PercentRing` (SVG), `ProgressBar`, `pctColor` |
| `DateField`, `DateTimeField`, `PickerField`, `Dropdown` | Form inputs |
| `ReasonSheet` | Bottom sheet asking for a reason (reject/revoke/hide) |
| `FullImage`, `MarkdownText` | Image at natural aspect ratio; minimal Markdown renderer for AI answers |
| `AttachDocument` | Pick a photo and upload as document (`/uploads?kind=document`) |
| `AnnouncementForm` | Post announcement modal; `canPostAnnouncements(user)` |
| `StaffAttendance` | Staff attendance hub: today's classes, mark class/faculty attendance, summaries; contains `OurClassAttendance` and `AttendanceReports` |
| `OurClassAttendance`, `AttendanceReports` | Class In-Charge view; report options + PDF download |
| `EventParticipants` | Participants list and per-day attendance |
| `PassQr`, `PassTimeline`, `ParentVerification`, `ReturnToCampus`, `EmergencyGatePass`, `BindGroups` | Gate-pass pieces: QR image from server, status timeline, parent OTP, location-checked return, emergency pass flow, bind groups (group outings) |
| `QrScanner`, `GateVerify` | Security scanner (expo-camera) and IN/OUT verify screens (scan or 4-character code) |
| `HolidayCard` | Holiday notice; `holidaysOn`, `fmtHolidayDates` |
| `StudyAssistant` | AI study assistant chat |

### 10.3 Utils ([src/utils/](../mobile/src/utils/))

| File | Purpose | Unit tested |
|---|---|---|
| `format.js` | Date/time and name formatting (`fmtDate`, `timeAgo`, `displayName`, `sameId`…) | no |
| `dates.js` | `dateKey` (local calendar day), `odLeaveCutoff` (mirror of server rule: before 5 PM the day before) | yes |
| `events.js` | `eventDays`, `statusOnDay` | yes |
| `gateQr.js` | QR prefixes `CCGP:` (exit) and `CCRT:` (return), `scanProblem`, `createScanGate` (fire once), `isCompleteGateCode` | yes |
| `links.js` | `mobileRoute` for notification links | yes |
| `chat.js` | `describeConversation` (title/avatar of a conversation) | no |
| `native.js` | `isExpoGo`, `hasNativeModule`, `UPDATE_APP_MESSAGE` — lets features degrade when the installed build lacks a native module | no |

---

## 11. Running, building and testing

All commands run inside `mobile/`. You need Node.js, and for local native builds JDK 17 and the Android SDK.

| Task | Command | Notes |
|---|---|---|
| Install | `npm install` (add packages with `npx expo install <pkg>`) | `expo install` picks SDK-compatible versions |
| Start Metro | `npm start` (`expo start`), or `npx expo start --dev-client` | Press `a` to open on Android |
| Build + install a dev build locally | `npm run android` (`expo run:android`) | Runs prebuild if `android/` is missing |
| One-click (Windows) | `run-android.bat` in the repo root | Starts server, emulator `Vexon`, runs `adb reverse` for 8081 and 5000, runs `native-build-check` and rebuilds if needed, then Metro with `--dev-client` |
| Check if native rebuild needed | `npm run native:check` / after build `npm run native:record` | |
| Cloud APK | `npm run build:apk` (EAS `preview`) | Needs an Expo account and `eas` CLI |
| Local EAS APK | `npm run build:apk:local` | EAS build on your machine |
| Play Store bundle | `eas build -p android --profile production` | `.aab` |
| JS bundle only | `npm run export` | Output in `dist/` (git-ignored) |
| Lint | `npm run lint` | |
| Diagnose | `npm run doctor` | expo-doctor |
| Tests | `npm test` | `node --test tests/*.test.mjs` |

**Tests** ([mobile/tests/](../mobile/tests/)) use Node's built-in test runner and import pure util files directly (no React Native):

| File | Covers |
|---|---|
| `dates.test.mjs` | `dateKey`, `odLeaveCutoff` |
| `events.test.mjs` | `eventDays`, `statusOnDay` |
| `gateQr.test.mjs` | scan validation, scan gate, `isCompleteGateCode` |
| `links.test.mjs` | `mobileRoute` mapping and web-only links |

There are no component or screen tests.

**Local backend from a phone/emulator:** leave `EXPO_PUBLIC_API_URL` empty in development; the app uses the Metro host on port 5000. On the emulator with `adb reverse tcp:5000 tcp:5000` this is `localhost`. A physical phone must be on the same Wi-Fi, and the server must listen on the LAN.

---

## 12. How to add a screen

1. Decide if it needs a signed-in user. If yes, create the file under `src/app/(app)/`, e.g. `src/app/(app)/parking.js` → URL `/parking`. Use `[id].js` for dynamic segments and read them with `useLocalSearchParams()`.
2. Add the endpoint to `src/services/api.js`: a `b.query` or `b.mutation` with `providesTags` / `invalidatesTags`, and add the generated hook to the export list at the bottom. If it is a new tag type, add it to `tagTypes`.
3. If the server emits a socket event for this data, add it to `LIVE_TAGS` in `src/app/_layout.js`.
4. Build the screen with `Screen`, `Header back title="…"`, `Card`, `Loading`, `ErrorState`, `EmptyState` from `components/ui.js`. Show errors with `errMsg(err)`.
5. Read the user with `useSelector(selectUser)` and hide UI by role using constants in `theme.js`. Remember the server must still enforce it.
6. Link to it: add a tile to `ITEMS` in `(tabs)/campus.js` (and update the hide lists), or `router.push('/parking')`.
7. If notifications link to a web path that differs, update `utils/links.js` and `tests/links.test.mjs`.
8. If you added a package with native code, run `npx expo install <pkg>`, add its config plugin to `app.config.js` if needed, and rebuild the dev client (`npm run android`). Guard the import with `hasNativeModule` like `QrScanner.js`.
9. Run `npm run lint` and `npm test`.
10. Consider whether the same change is needed in `mobile-kotlin/` (the production app). Usually it is the Kotlin app you should change.

---

## 13. Common problems

| Symptom | Cause | Fix |
|---|---|---|
| "Cannot find native module ExpoX" / "This feature needs the latest version of the Vexon app" | Installed dev build is older than the JS (new native package or plugin) | `npm run native:check`; rebuild with `npx expo prebuild -p android` + `npx expo run:android`, then `npm run native:record` |
| Black screen on emulator after restart | `adb reverse` links lost | `adb reverse tcp:8081 tcp:8081` and `adb reverse tcp:5000 tcp:5000` (run-android.bat does this) |
| "Can't reach Vexon" at launch | Server down, wrong URL, phone offline | Check `/api/health`; use "Change server / sign in" to set the URL |
| HTTP server works in debug but not in release APK | Cleartext blocked | Release with an `https://` URL, or build with an `http://` `EXPO_PUBLIC_API_URL` so `usesCleartextTraffic` is on |
| No push notifications | Expo Go, emulator, permission denied, missing `EAS_PROJECT_ID`, or no FCM credentials in EAS | Use a real device and a real build; set `EAS_PROJECT_ID`; configure `eas credentials` |
| App crashes on import of `expo-notifications` in Expo Go | Expo Go (SDK 53+) blocks it on Android | Already guarded with `isExpoGo`; use a dev build |
| Every call returns 403 "Please read and accept the Terms…" or "Change your temporary password…" | Server gates (`firstSignInTermsGate`, `passwordChangeGate`) the Expo app does not handle | Complete the step on the web app or the Kotlin app, then retry |
| `EXPO_PUBLIC_API_URL` change not applied | It is inlined at bundle time | Restart Metro with `--clear`, or rebuild for EAS |
| Version not increasing on Play | `appVersionSource: local` | Bump `version` and `versionCode` in `app.config.js` |
| Two Android apps conflict on install | Expo release and Kotlin release share `com.vexon.campus` | Uninstall one, or set `ANDROID_PACKAGE` for the Expo build |
