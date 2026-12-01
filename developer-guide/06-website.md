# 06 — The website (React web app in `client/`)

**Summary.** `client/` is the browser version of J.N.N Campus Connect ("VEXON"). It is a single-page application (SPA: one HTML page, React swaps the screens) built with React 19 and Vite 8.
All data comes from the Express API under `/api` (see the server chapters). State lives in a Redux store; almost every server call goes through one RTK Query API object in [api.js](../client/src/services/api.js).
In production there is **no separate web host**: Render builds `client/dist` and the Express server serves it from the same origin as the API.
The server is always the security authority. Route guards and hidden menu items in the client only decide what to *show*.

## Contents

1. [Tech stack and where each library is used](#1-tech-stack)
2. [How the app boots](#2-how-the-app-boots)
3. [Routing, guards and role-based screens](#3-routing-guards-and-role-based-screens)
4. [State: Redux slices and the API layer](#4-state-redux-slices-and-the-api-layer)
5. [Real-time (Socket.IO)](#5-real-time-socketio)
6. [Feature tour](#6-feature-tour)
7. [Styling, theming and the component library](#7-styling-theming-and-components)
8. [Build, environment variables and deployment](#8-build-environment-variables-and-deployment)
9. [Tests](#9-tests)
10. [How to add a new page safely](#10-how-to-add-a-new-page-safely)
11. [Common problems](#11-common-problems)

Per-file details: [file-map/client.md](file-map/client.md).

---

## 1. Tech stack

Versions are the ranges in [client/package.json](../client/package.json).

| Library | Version | What it does here | Where it is used |
|---|---|---|---|
| React / React DOM | ^19.3.1 | UI rendering | everywhere; root in [main.jsx](../client/src/main.jsx) |
| Vite | ^8.3.8 | Dev server (port 5173) and production bundler (Rolldown options) | [vite.config.js](../client/vite.config.js) |
| @vitejs/plugin-react | ^6.3.0 | JSX / fast refresh | [vite.config.js](../client/vite.config.js) |
| Redux Toolkit + react-redux | ^2.3.0 / ^9.1.2 | Global store, slices, **RTK Query** (data fetching + cache) | [store.js](../client/src/app/store.js), [features/](../client/src/features/), [services/api.js](../client/src/services/api.js) |
| react-router-dom | ^7.18.5 | Client-side routes | [main.jsx](../client/src/main.jsx) (`BrowserRouter`), [App.jsx](../client/src/App.jsx) (`Routes`) |
| Tailwind CSS 4 + @tailwindcss/vite | ^4.3.5 | Utility CSS | [index.css](../client/src/index.css), [tailwind.config.js](../client/tailwind.config.js) |
| react-hook-form | ^7.53.2 | Form state and validation | 16 files, e.g. [Login.jsx](../client/src/pages/auth/Login.jsx), [EventForm.jsx](../client/src/pages/events/EventForm.jsx), [GatePass.jsx](../client/src/pages/gatepass/GatePass.jsx), [SlotModal.jsx](../client/src/pages/timetable/SlotModal.jsx), [form.jsx](../client/src/components/ui/form.jsx) (used with `<Controller>`) |
| Recharts | ^3.11.0 | Charts | only [charts.jsx](../client/src/components/charts.jsx) and [insights.jsx](../client/src/components/insights.jsx); pages import those wrappers. Dashboard lazy-loads them. |
| maplibre-gl | ^6.19.0 | Maps for bus tracking | [BusMap.jsx](../client/src/pages/transport/BusMap.jsx), [RoutePreviewMap.jsx](../client/src/pages/transport/RoutePreviewMap.jsx) |
| jsQR | ^1.4.0 | Decode QR codes from the camera | only [QrScannerModal.jsx](../client/src/components/QrScannerModal.jsx) (used by gate-pass Security screens) |
| socket.io-client | ^4.8.1 | Real-time events | only [services/socket.js](../client/src/services/socket.js) |
| react-hot-toast | ^2.4.1 | Toast messages | `<Toaster>` in [App.jsx](../client/src/App.jsx); `toast()` in ~95 files |
| date-fns | ^4.1.0 | Date maths/formatting | calendar, dashboard, chat, charts (10 files) |
| lucide-react | ^1.77.0 | Icons | ~140 files; brand icons rebuilt in [brandIcons.js](../client/src/components/ui/brandIcons.js) |
| @fontsource-variable/plus-jakarta-sans | ^5.1.0 | Self-hosted font | imported at the top of [index.css](../client/src/index.css) |

There is **no** TypeScript, no ESLint config, no Prettier config and no test framework other than Node's built-in `node --test` in `client/`.

---

## 2. How the app boots

```mermaid
flowchart TD
  A["index.html"] --> B["public/theme-init.js<br/>adds .dark from localStorage cc-theme"]
  A --> C["src/main.jsx"]
  C --> D["errorReporter.install(window)<br/>uncaught errors to POST /api/client-errors"]
  C --> E["Provider store (app/store.js)"]
  E --> F["BrowserRouter"]
  F --> G["App.jsx"]
  G --> H["GET /api/platform/status<br/>maintenance?"]
  G --> I["refreshSession()<br/>POST /api/auth/refresh"]
  I -->|"accessToken"| J["setCredentials then sessionChecked"]
  I -->|"no session"| K["sessionChecked only"]
  J --> L["Routes"]
  K --> L
  L -->|"public paths"| M["Login, About, Privacy, Gallery, Alumni claim"]
  L -->|"signed-in paths"| N["RequireAuth, CoeConfine, ModuleGuard"]
  N --> O["AppLayout<br/>Sidebar, Topbar, socket, idle timer"]
  O --> P["page component via Outlet"]
```

Step by step:

1. [index.html](../client/index.html) loads [public/theme-init.js](../client/public/theme-init.js) **as a file** (an inline script would be blocked by the production Content Security Policy, `script-src 'self'`). It applies the saved theme before React renders, so there is no flash.
2. [main.jsx](../client/src/main.jsx) creates the SOC error reporter ([errorReporter.js](../client/src/services/errorReporter.js)). It only sends reports while signed in. Then it renders `<Provider store>` → `<BrowserRouter>` → `<App/>` and imports [index.css](../client/src/index.css).
3. [store.js](../client/src/app/store.js) combines `auth`, `ui` and `api` (RTK Query) reducers.
4. [App.jsx](../client/src/App.jsx) on mount:
   - calls `checkPlatform()` → `GET /api/platform/status` (credentials omitted). If `mode === 'maintenance'`, the message is stored in `ui.maintenance`.
   - calls `refreshSession()` → `POST /api/auth/refresh` with the httpOnly refresh cookie. On success it stores `{ user, accessToken, idleTimeoutSec }`. Either way it sets `auth.ready = true`.
   - Until `ready` is true, only a spinner is shown.
5. When ready, `<Routes>` picks a page. Signed-in pages render inside [AppLayout.jsx](../client/src/components/layout/AppLayout.jsx), which connects the socket and starts the idle timer.
6. Most pages are loaded lazily (`React.lazy`) inside a `<Suspense fallback={<PageLoader/>}>` and an `<ErrorBoundary resetKey={pathname}>`. Only `Login` and `Dashboard` are in the main bundle.

**Maintenance mode.** If `ui.maintenance` is set and a non-IT-support user is signed in, `App` shows `MaintenanceScreen` instead of the app (legal pages excepted). Signed-out visitors see an amber banner. `ui.maintenance` is also set by any API answer `503 { code: 'MAINTENANCE' }` (see section 4).

---

## 3. Routing, guards and role-based screens

### 3.1 Roles

Roles are defined in [utils/constants.js](../client/src/utils/constants.js) (`ROLES`): `student`, `club_admin`, `faculty`, `hod`, `principal`, `admin`, `security`, `dean`, `ao`, `chairman`, `warden`, `alumni`, `coe`, `office`, `transport`. `super_admin` ("IT support") is separate on purpose and never offered in role pickers.
These lists **mirror** `server/src/constants.js`. If you change a role group on the server, change the matching constant here too.

Role groups used by routes:

| Constant | Roles |
|---|---|
| `STAFF_VIEW` | admin, faculty, hod, principal |
| `PEOPLE_DIRECTORY` | student, club_admin, faculty, hod, admin, principal, chairman, dean, ao |
| `TIMETABLE_ROLES` (App.jsx) | all `ROLES` except warden, security, office, transport |
| `STUDY_MATERIAL_ROLES` (App.jsx) | all `ROLES` except warden, security, ao |
| `HOSTEL_ROLES` | admin, principal, dean, ao, chairman, warden, super_admin |
| `TRANSPORT_VIEW` | student, club_admin, faculty, hod, principal, admin, security, dean, ao, chairman, warden, transport |
| `TRANSPORT_MANAGERS` | admin, transport |
| `TRIP_SHARERS` | faculty, hod, dean, ao, transport |
| `TRANSPORT_HISTORY_VIEW` | admin, transport, principal, dean, ao, chairman + `TRIP_SHARERS` |
| `SW_STUDENT_ROLES` | student, club_admin |
| `SW_COLLEGE_ROLES` | student, club_admin, faculty, hod, principal, dean, ao, chairman, admin |
| `SW_STAFF_ROLES` | faculty, hod, principal, dean |

### 3.2 The guards (all in [App.jsx](../client/src/App.jsx))

| Guard | What it does |
|---|---|
| `GuestOnly` | Signed-in user opening `/login` is sent to `/`. |
| `RequireAuth({ roles, dayScholarOnly })` | No user → `/login` (remembers `from`). Wrong role → `/`. With `dayScholarOnly`, students whose `stayType` is not `day_scholar` → `/`. |
| `RequireAdminPage({ roles, page })` | Like `RequireAuth`, but staff in `STAFF_GRANT_ROLES` may also open the page if `GET /api/admin/my-policies` grants it (`grantedPages()` in [delegation.js](../client/src/utils/delegation.js)). |
| `CoeConfine` | Wraps the whole signed-in area. (1) If `user.legal.termsRequired` → shows [RequiredTermsAcceptance](../client/src/pages/legal/RequiredTermsAcceptance.jsx) instead of the app. (2) If `user.mustChangePassword` → shows [RequiredPasswordChange](../client/src/pages/settings/RequiredPasswordChange.jsx). (3) "Confined" roles may only open their listed pages (table below); anything else redirects to their home. |
| `ModuleGuard` | Only for `admin`. Polls `GET /api/account/modules` every 60 s. If the current path belongs to a module the Admin does not have (`routeAllowed` / `moduleForPath` in [adminModules.js](../client/src/utils/adminModules.js)), shows a toast and redirects to `/`. |

Confined roles (`CONFINED` in App.jsx):

| Role | Home | Allowed path prefixes |
|---|---|---|
| `coe` | `/timetable` | `/timetable`, `/attendance`, `/skill-wallet/review`, `/notifications`, `/settings/security` (+ granted admin pages) |
| `office` | `/attendance` | `/attendance`, `/notifications`, `/settings/security` (+ granted admin pages) |
| `transport` | `/transport` | `/transport`, `/notifications`, `/settings/security` |
| `super_admin` | `/console` | `/console`, `/ops/emergency-control`, `/admin/users`, `/attendance`, `/gate-pass`, `/hostel`, `/notifications`, `/settings/security` |

### 3.3 Guard order for a signed-in page

```mermaid
flowchart TD
  R["Request a signed-in path"] --> A1{"user in auth slice?"}
  A1 -->|"no"| L["Navigate to /login"]
  A1 -->|"yes"| T{"legal.termsRequired?"}
  T -->|"yes"| TA["RequiredTermsAcceptance screen"]
  T -->|"no"| P{"mustChangePassword?"}
  P -->|"yes"| PC["RequiredPasswordChange screen"]
  P -->|"no"| C{"confined role and path not allowed?"}
  C -->|"yes"| H["Navigate to role home"]
  C -->|"no"| M{"admin and module not ticked?"}
  M -->|"yes"| D["toast, Navigate to /"]
  M -->|"no"| AL["AppLayout"]
  AL --> RR{"route has RequireAuth roles?"}
  RR -->|"role not in list"| D2["Navigate to /"]
  RR -->|"ok"| PG["Page"]
```

### 3.4 Every route

Public routes (no `AppLayout`):

| Path | Component | Guard / roles |
|---|---|---|
| `/login` | [Login](../client/src/pages/auth/Login.jsx) | `GuestOnly` |
| `/forgot-password`, `/reset-password` | redirect → `/login` | email reset is retired |
| `/alumni/claim` | [AlumniClaim](../client/src/pages/alumni/AlumniClaim.jsx) | public |
| `/about` | [AboutApp](../client/src/pages/legal/AboutApp.jsx) | public |
| `/terms` | [PolicyPage](../client/src/pages/legal/PolicyPage.jsx) `policyId="terms"` | `RequireAuth` (any role) |
| `/privacy-policy` | PolicyPage `policyId="privacy"` | public |
| `/gallery` | `PublicGallery` in [Gallery.jsx](../client/src/pages/skillwallet/Gallery.jsx) | public |
| `/gallery/:id` | `PublicGalleryDetail` in [GalleryDetail.jsx](../client/src/pages/skillwallet/GalleryDetail.jsx) | public |

Signed-in routes (inside `RequireAuth → CoeConfine → ModuleGuard → AppLayout`). "any" means any signed-in role that passes the confinement rules.

| Path | Component | Extra guard / roles |
|---|---|---|
| `/` | [Dashboard](../client/src/pages/Dashboard.jsx) | any |
| `/events`, `/events/:id` | [Events](../client/src/pages/events/Events.jsx), [EventDetail](../client/src/pages/events/EventDetail.jsx) | any |
| `/clubs`, `/clubs/:slug` | [Clubs](../client/src/pages/clubs/Clubs.jsx), [ClubDetail](../client/src/pages/clubs/ClubDetail.jsx) | any |
| `/announcements` | [Announcements](../client/src/pages/announcements/Announcements.jsx) | any |
| `/achievements`, `/achievements/:id` | [Achievements](../client/src/pages/achievements/Achievements.jsx), [AchievementDetail](../client/src/pages/achievements/AchievementDetail.jsx) | any (server blocks some roles) |
| `/discussions`, `/discussions/:id` | [Discussions](../client/src/pages/discussions/Discussions.jsx), [DiscussionDetail](../client/src/pages/discussions/DiscussionDetail.jsx) | any |
| `/people` | [People](../client/src/pages/people/People.jsx) | `PEOPLE_DIRECTORY` |
| `/people/:id`, `/profile` | [Profile](../client/src/pages/people/Profile.jsx) | any |
| `/notifications` | [Notifications](../client/src/pages/Notifications.jsx) | any |
| `/search` | [Search](../client/src/pages/Search.jsx) | any |
| `/admin` | redirect → `/` | old Analytics page removed |
| `/admin/reports` | [AdminReports](../client/src/pages/admin/AdminReports.jsx) | `STAFF_VIEW` |
| `/admin/users` | [AdminUsers](../client/src/pages/admin/AdminUsers.jsx) | `RequireAdminPage` admin, super_admin (+ granted) |
| `/admin/clubs` | [AdminClubs](../client/src/pages/admin/AdminClubs.jsx) | admin |
| `/admin/activity` | [AdminActivity](../client/src/pages/admin/AdminActivity.jsx) | `RequireAdminPage` admin (+ granted) |
| `/admin/security` | [SecurityLogs](../client/src/pages/admin/SecurityLogs.jsx) | `RequireAdminPage` admin (+ granted) |
| `/class/students` | [ClassStudents](../client/src/pages/class/ClassStudents.jsx) | faculty |
| `/admin/academics` | [AdminAcademics](../client/src/pages/admin/AdminAcademics.jsx) | admin, hod |
| `/admin/attendance` | [AttendanceDashboard](../client/src/pages/admin/AttendanceDashboard.jsx) | `STAFF_VIEW` |
| `/principal/promotions` | [Promotions](../client/src/pages/principal/Promotions.jsx) | principal |
| `/dev/otp` | [DevOtpPortal](../client/src/pages/dev/DevOtpPortal.jsx) | admin (server answers 404 in production) |
| `/settings/security` | [Security](../client/src/pages/settings/Security.jsx) | any |
| `/chat`, `/chat/:id` | [Chat](../client/src/pages/chat/Chat.jsx) | any |
| `/timetable` | [Timetable](../client/src/pages/timetable/Timetable.jsx) | `TIMETABLE_ROLES` |
| `/study-materials` | [StudyMaterials](../client/src/pages/materials/StudyMaterials.jsx) | `STUDY_MATERIAL_ROLES` |
| `/attendance` | [Attendance](../client/src/pages/attendance/Attendance.jsx) | any (picks staff or student view) |
| `/attendance/corrections` | redirect → `/attendance?tab=corrections` | — |
| `/gate-pass` | [GatePass](../client/src/pages/gatepass/GatePass.jsx) | any |
| `/gate-pass/review` | redirect → `/gate-pass?tab=review` | — |
| `/gate-pass/in` | [GateVerify](../client/src/pages/gatepass/GateVerify.jsx) `direction="in"` | security, admin |
| `/gate-pass/out` | GateVerify `direction="out"` | security, admin |
| `/gate-pass/:id` | [GatePassDetail](../client/src/pages/gatepass/GatePassDetail.jsx) | any |
| `/lost-found`, `/lost-found/:id` | [LostFound](../client/src/pages/lostfound/LostFound.jsx), [LostFoundDetail](../client/src/pages/lostfound/LostFoundDetail.jsx) | any |
| `/complaints`, `/complaints/:id` | [Complaints](../client/src/pages/complaints/Complaints.jsx), [ComplaintDetail](../client/src/pages/complaints/ComplaintDetail.jsx) | any |
| `/admin/complaints` | [ComplaintDashboard](../client/src/pages/admin/ComplaintDashboard.jsx) | admin, chairman |
| `/alumni` | [Alumni](../client/src/pages/alumni/Alumni.jsx) | any |
| `/sos` | [SOSAlerts](../client/src/pages/sos/SOSAlerts.jsx) | any (feed API is responders only) |
| `/hostel` | [Hostel](../client/src/pages/hostel/Hostel.jsx) | `HOSTEL_ROLES` |
| `/transport` | [Transport](../client/src/pages/transport/Transport.jsx) | `TRANSPORT_VIEW` + `dayScholarOnly` |
| `/transport/manage` | [TransportAdmin](../client/src/pages/transport/TransportAdmin.jsx) | `TRANSPORT_MANAGERS` |
| `/transport/share` | [ShareLocation](../client/src/pages/transport/ShareLocation.jsx) | `TRIP_SHARERS` |
| `/transport/history` | [TransportHistory](../client/src/pages/transport/TransportHistory.jsx) | `TRANSPORT_HISTORY_VIEW` |
| `/skill-wallet` | [SkillWallet](../client/src/pages/skillwallet/SkillWallet.jsx) | `SW_STUDENT_ROLES` |
| `/skill-wallet/projects/:id` | [ProjectDetail](../client/src/pages/skillwallet/ProjectDetail.jsx) | `SW_COLLEGE_ROLES` |
| `/skill-wallet/gallery`, `/skill-wallet/gallery/:id` | Gallery, GalleryDetail | `SW_COLLEGE_ROLES` |
| `/skill-wallet/portfolio/:userId` | [Portfolio](../client/src/pages/skillwallet/Portfolio.jsx) | `SW_COLLEGE_ROLES` |
| `/skill-wallet/review` | [ReviewWorkspace](../client/src/pages/skillwallet/ReviewWorkspace.jsx) | `SW_STAFF_ROLES` + coe |
| `/skill-wallet/review/projects/:id` | `ReviewProject` in ReviewWorkspace.jsx | `SW_STAFF_ROLES` |
| `/skill-wallet/manage` | [Management](../client/src/pages/skillwallet/Management.jsx) | `SW_STAFF_ROLES` |
| `/console` | [Console](../client/src/pages/console/Console.jsx) | super_admin |
| `/console/soc` | [Soc](../client/src/pages/console/Soc.jsx) | super_admin |
| `/console/troubleshooting` | [Troubleshooting](../client/src/pages/console/Troubleshooting.jsx) | super_admin |
| `/console/soc/errors/:id` | [SocErrorDetail](../client/src/pages/console/SocErrorDetail.jsx) | super_admin |
| `/ops/emergency-control` | [EmergencyControl](../client/src/pages/console/EmergencyControl.jsx) | super_admin; **not linked** from any menu (`EMERGENCY_CONTROL_PATH`) |
| `*` | `NotFound` (in App.jsx) | any |

### 3.5 Role → menu tree

The sidebar is not the same as the route list. It is computed by `sidebarSections(user, { account, myPolicies, swRoles })` in [navItems.js](../client/src/components/layout/navItems.js) and drawn by [Sidebar.jsx](../client/src/components/layout/Sidebar.jsx).

```mermaid
flowchart LR
  U["signed-in user"] --> Q{"role"}
  Q -->|"coe"| C1["Timetable, NPTEL verification"]
  Q -->|"office"| C2["Attendance"]
  Q -->|"transport"| C3["Bus Tracking, Share location,<br/>Manage buses, Journey history"]
  Q -->|"super_admin"| C4["IT support, Security Ops,<br/>Troubleshooting, Users"]
  Q -->|"alumni"| C5["Dashboard, Achievements, Announcements<br/>+ Alumni, Events, Clubs, Discussions, Chat"]
  Q -->|"others"| C6["MAIN + ACADEMICS + CONNECT + CAMPUS<br/>filtered by excludeRoles"]
  C6 --> AD["ADMIN section by roles<br/>+ pages granted by policies"]
  C6 --> AM["admin only: filtered by ticked modules<br/>from GET /api/account/modules"]
  C6 --> CI["faculty Class In-Charge: + Students"]
  C6 --> IM["SW coordinator or Principal: + Innovation Management"]
```

Rules worth knowing: `security` never sees Announcements, Events, Clubs, Discussions, Attendance, Complaints, Alumni or Achievements (`HIDDEN_FOR_SECURITY`). A student who is a hosteler does not see Bus Tracking. A policy-managed Admin sees only the Dashboard until its module list loads.

### 3.6 Role-based dashboards

`/` renders [Dashboard.jsx](../client/src/pages/Dashboard.jsx):

- `security` → an internal `SecurityDashboard` (gate counts: total students, students in, students out).
- `alumni` → [AlumniDashboard](../client/src/pages/alumni/AlumniDashboard.jsx).
- everyone else → `GET /api/dashboard` widgets, [DashboardHero](../client/src/components/DashboardHero.jsx) (next class for student, club_admin, faculty, hod), [TodayStrip](../client/src/components/TodayStrip.jsx), achievements block (`/achievements/dashboard`, skipped for blocked roles), attendance popover for `SUMMARY_VIEW` roles. For an Admin, each widget is shown only if its module is ticked.
- confined roles never reach `/`: `CoeConfine` sends them to their home.

Some pages also switch by role internally, for example [Attendance.jsx](../client/src/pages/attendance/Attendance.jsx) shows `StaffAttendance` for `ATTENDANCE_VIEW` roles and `StudentAttendance` otherwise.

### 3.7 First-sign-in Terms acceptance gate

- The server sends `user.legal.termsRequired = true` for new chairman, AO, faculty and principal accounts (comment in [RequiredTermsAcceptance.jsx](../client/src/pages/legal/RequiredTermsAcceptance.jsx); server function named there: `firstSignInTermsGate`).
- `CoeConfine` shows the acceptance screen instead of the whole app. It renders the role's Terms via `GET /api/legal/policies/terms` and posts `POST /api/legal/accept { policyId: 'terms', version, agreed: true }` ([services/legal.js](../client/src/services/legal.js)).
- On success it dispatches `setUser({ ...user, legal })` and the app opens. If the server answers `POLICY_VERSION_CHANGED`, the page reloads the new text and asks again.
- The Terms gate runs **before** the temporary-password gate.

### 3.8 Idle-session timeout

The server ends idle web sessions itself; the client adds the user experience and cross-tab behaviour.

- `idleTimeoutSec` comes from the login / refresh response. `null` means the rule does not apply to this role.
- [useIdleSession.js](../client/src/components/layout/useIdleSession.js) (called in `AppLayout`) uses [idleTracker.js](../client/src/services/idleTracker.js):
  - Activity = `pointerdown`, `keydown`, `wheel`, `touchstart`, `mousemove`, and scroll. Network traffic and timers never count.
  - It reports activity with `POST /api/auth/activity` at most once every 30 s, and tells other tabs at most every 5 s via `BroadcastChannel('vexon-session')` ([sessionSync.js](../client/src/services/sessionSync.js)).
  - It checks every 5 s using `performance.now()` (changing the PC clock has no effect).
  - On expiry: `POST /api/auth/logout { reason: 'idle' }`, socket closed, `loggedOut()`, API cache reset, and a `logout` broadcast so every tab signs out. The login page then shows "Your session expired due to inactivity" (flag kept in `sessionStorage`).
  - When the tab becomes visible again, it checks the clock and calls `GET /api/auth/me` to confirm with the server.
- Any API `401` with `data.reason === 'idle'` also signs out all tabs (in the base query).

```mermaid
stateDiagram-v2
  [*] --> Active : sign in or reload
  Active --> Active : user input (report max 1 per 30s)
  Active --> Idle : no input
  Idle --> Active : user input in any tab
  Idle --> Expired : idleTimeoutSec passed
  Expired --> SignedOut : logout reason idle, broadcast to tabs
  Active --> SignedOut : server answers 401 reason idle
  SignedOut --> [*]
```

---

## 4. State: Redux slices and the API layer

### 4.1 Slices

| Slice | File | Holds | Persistence |
|---|---|---|---|
| `auth` | [authSlice.js](../client/src/features/authSlice.js) | `user`, `accessToken`, `idleTimeoutSec`, `ready` | **Memory only.** The access token is never written to storage. After a reload the session is restored from the httpOnly refresh cookie via `POST /api/auth/refresh`. |
| `ui` | [uiSlice.js](../client/src/features/uiSlice.js) | `theme`, `sidebarOpen`, `sidebarPeek`, `maintenance` | `theme` only, in `localStorage['cc-theme']` |
| `api` | [services/api.js](../client/src/services/api.js) | RTK Query cache of every server response | memory; fully reset on sign-out (`api.util.resetApiState()`) |

Other small client-side stores: `sessionStorage` (`vexon_logout_reason`, `campus_lockout`, `vexon:share:*` for bus sharing); IndexedDB (chat E2E device key, [e2e.js](../client/src/services/e2e.js)); a module-level store for AI Doubts chats ([studyDoubts.js](../client/src/services/studyDoubts.js)).

### 4.2 The API layer

There is one RTK Query API, `api`, created in [services/api.js](../client/src/services/api.js) (about 365 endpoints, ~1400 lines). Other files **inject** endpoints into it so they share the same cache and auth handling:

| File | Injected endpoints |
|---|---|
| [consoleApi.js](../client/src/services/consoleApi.js) | IT support console, SOC, troubleshooting, module policies |
| [aiDoubtsAdminApi.js](../client/src/services/aiDoubtsAdminApi.js) | `/console/ai-doubts` |
| [skillWallet.js](../client/src/services/skillWallet.js) | `/skill-wallet/*` (+ `useSkillWalletUpload` for upload progress) |
| [legal.js](../client/src/services/legal.js) | `/legal/policies/:id`, `/legal/accept` |

A few calls use plain `fetch` because RTK Query cannot handle them well (file downloads or streams). The download and AI helpers send the bearer token (the AI helpers also send the CSRF header on writes) and call `refreshSession()` on 401:

- [reports.js](../client/src/services/reports.js) — CSV/PDF/Word downloads (`/api/attendance/reports/:type`, `/api/achievements/export`, `/api/users/export-pdf`, `/api/timetable/master/pdf`, `/api/timetable/faculty-availability/pdf`, `/api/events/:id/participants-pdf`, `/api/timetable/export`, …).
- [studyAssistant.js](../client/src/services/studyAssistant.js) — Server-Sent Events stream from `POST /api/ai/study-assistant/chat`.
- [studyDoubts.js](../client/src/services/studyDoubts.js) — `/api/ai/study-doubts/*`.
- [loginCrypto.js](../client/src/services/loginCrypto.js) — `GET /api/auth/login-key`.
- `checkPlatform()` in App.jsx — `GET /api/platform/status`.

**Base URL.** The base URL is the relative path **`/api`**. No `VITE_*` variable chooses the API host. In development Vite proxies `/api`, `/uploads` and `/socket.io` to `VITE_API_PROXY` (default `http://localhost:5000`). In production the same Express server serves both the site and the API, so it is always same-origin.

**What every request does** (`baseQueryWithReauth` in api.js):

1. `credentials: 'include'` (sends cookies).
2. Adds `Authorization: Bearer <accessToken>` from the `auth` slice.
3. Adds `X-CSRF-Token` from the cookie `__Host-cc_csrf` (production) or `cc_csrf` (development) — double-submit CSRF protection ([csrfCookie.js](../client/src/services/csrfCookie.js)).
4. On **401** (not for `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout`):
   - if `reason === 'idle'` → sign out in all tabs;
   - otherwise call `refreshSession()` once (shared promise for parallel requests), store the new token, replay the request; if refresh fails → `loggedOut()`.
5. On **403 "Invalid or expired CSRF token"** → refresh once (issues a new CSRF pair) and replay.
6. On **403 `POLICY_DENIED`** → invalidate `AccountModules` and `MyPolicies` (max once per 3 s), so the sidebar and `ModuleGuard` update.
7. On **503 `MAINTENANCE`** → `setMaintenance(message)`.
8. Network errors and 5xx → reported to `POST /api/client-errors` (deduplicated, capped; never for `/client-errors` itself).
9. Every error passes through `sanitizeApiError` ([safeError.js](../client/src/services/safeError.js)) so pages never display HTML, stack traces or database text. Pages show messages with `errMsg()` from [format.js](../client/src/utils/format.js).

**Cache tags.** Queries declare `providesTags`, mutations `invalidatesTags`. The tag list is the `TAGS` array at the top of api.js (e.g. `Event`, `Attendance`, `GatePass`, `Transport`, `MyPolicies`). Socket events also invalidate tags (section 5).

### 4.3 Sequence: page → slice → service → API

```mermaid
sequenceDiagram
  participant P as "Page (e.g. Events.jsx)"
  participant Q as "RTK Query hook useGetEventsQuery"
  participant B as "baseQueryWithReauth (api.js)"
  participant S as "Redux store (auth slice)"
  participant X as "Express /api"
  P->>Q: render, call hook
  Q->>B: GET /events
  B->>S: read accessToken
  B->>X: GET /api/events + Bearer + X-CSRF-Token + cookies
  alt 200
    X-->>B: data
  else 401 (token expired)
    X-->>B: 401
    B->>X: POST /api/auth/refresh (refresh cookie)
    X-->>B: new accessToken + user
    B->>S: setCredentials
    B->>X: replay GET /api/events
    X-->>B: data
  end
  B-->>Q: data or sanitized error
  Q-->>P: data, isLoading, error
```

### 4.4 Sign-in flow

[Login.jsx](../client/src/pages/auth/Login.jsx):

1. Encrypts the password with the server's RSA public key (`GET /api/auth/login-key`, RSA-OAEP SHA-256, with timestamp + nonce). If WebCrypto is unavailable it sends the plain form (over HTTPS).
2. `POST /api/auth/login`. If the server says `LOGIN_KEY_STALE`, it fetches a new key and retries once.
3. If the server answers `captchaRequired` with a `siteKey`, it shows the Cloudflare Turnstile widget ([TurnstileWidget.jsx](../client/src/components/TurnstileWidget.jsx)) and sends `captchaToken` next time.
4. HTTP 423 / `locked` → shows a countdown (stored in `sessionStorage['campus_lockout']`).
5. On success → `setCredentials(data)` and navigate to the page the user first asked for.

Sign-out ([useSignOut.js](../client/src/components/layout/useSignOut.js)): `POST /api/auth/logout`, close socket, broadcast `logout` to other tabs, `loggedOut()`, reset API cache, go to `/login`.

There is no password-reset-by-email: passwords are reset by a Class In-Charge or Admin ([ResetPasswordModal.jsx](../client/src/components/ResetPasswordModal.jsx)).

---

## 5. Real-time (Socket.IO)

**Where it connects.** [services/socket.js](../client/src/services/socket.js) → `io({ path: '/socket.io', withCredentials: true, transports: ['websocket','polling'], auth: cb => cb({ token }) })`. No URL is given, so it connects to the **same origin** (proxied by Vite in development). The access token is read on every (re)connect. If the handshake is refused with `unauthorized`, or the server disconnects the socket (`io server disconnect`, e.g. revoked session), it refreshes the session and reconnects.

The socket is opened once per signed-in session by `useRealtime()` in [AppLayout.jsx](../client/src/components/layout/AppLayout.jsx) and closed on sign-out. The server side is `server/src/config/socket.js`.

Helpers: `useSocketEvent(event, fn)`, `useSocketRoom(joinEvent, leaveEvent, id)` (re-joins after every reconnect), `useSocketConnected()` (drives the "Live / Reconnecting…" badge in [Topbar.jsx](../client/src/components/layout/Topbar.jsx)), `emit`, `emitWithAck`.

### Events the web **emits**

| Event | Payload | Sent by |
|---|---|---|
| `chat:join` / `chat:leave` | conversation id | [Chat.jsx](../client/src/pages/chat/Chat.jsx) via `useSocketRoom` |
| `chat:typing` | `{ conversationId, isTyping }` | Chat.jsx |
| `chat:read` (with ack) | `{ conversationId }` | Chat.jsx |
| `discussion:join` / `discussion:leave` | discussion id | [DiscussionDetail.jsx](../client/src/pages/discussions/DiscussionDetail.jsx) |
| `transport:subscribe` / `transport:unsubscribe` | `'all'` or a bus id | [Transport.jsx](../client/src/pages/transport/Transport.jsx), [ShareLocation.jsx](../client/src/pages/transport/ShareLocation.jsx) |

Bus location itself is **sent over REST** (`POST /transport/trips/:tripId/locations` with an `X-Trip-Key` header, via `usePostTripLocationsMutation`) driven by [shareSession.js](../client/src/pages/transport/shareSession.js), not over the socket.

### Events the web **listens to**

Events that only refresh cached data (`LIVE_TAGS` in AppLayout.jsx; bursts are batched for 250 ms):

| Event | RTK Query tags invalidated |
|---|---|
| `announcement:changed` | Announcement, Dashboard |
| `event:changed` | Event, Dashboard |
| `club:changed` | Club, Dashboard |
| `discussion:changed` | Discussion, Dashboard |
| `attendance:updated` | Attendance, Analytics |
| `od_leave:updated` | ODLeave, Attendance |
| `gatepass:updated` | GatePass |
| `timetable:updated` | Timetable |
| `exam:updated` | Exam, Attendance |
| `bus:trip` | Transport |
| `holiday:changed` | Holiday, Attendance, Timetable |
| `lostfound:updated` | LostFound |
| `chat:conversation`, `chat:read`, `chat:messageDeleted` | Chat |
| `alumni:request` | MentorshipRequest |
| `alumni:request_updated` | MentorshipRequest, AlumniProfile |
| `alumni:session` | MentorshipSession, MentorshipSlot |
| `alumni:job` | AlumniJob |
| `alumni:job_application` | JobApplication, AlumniJob |
| `alumni:event` | AlumniEvent |
| `alumni:chapter_post` | ChapterPost |
| `sos:new`, `sos:updated` | SOSAlert |

Events with special handling:

| Event | Handler |
|---|---|
| `notification` | AppLayout: toast + invalidate `Notification`, `Dashboard` and type-specific tags |
| `chat:message` | AppLayout: toast (decrypted text) unless you are on `/chat`; Chat.jsx: append message |
| `chat:messageEdited`, `chat:messageDeleted`, `chat:read`, `chat:typing`, `presence:update` | Chat.jsx |
| `discussion:reply` | DiscussionDetail.jsx: refetch that discussion |
| `bus:location`, `bus:trip`, `bus:journey` | Transport.jsx and ShareLocation.jsx: move markers / update journey directly |
| `sos:new` | [SOSBroadcastPopup.jsx](../client/src/components/sos/SOSBroadcastPopup.jsx): full-screen alert |
| `connect` (after a drop) | AppLayout re-reads every live tag + Notification, Dashboard, Exam |

**Design rule:** socket payloads are mostly *signals*. The data is re-read over REST so the server applies the viewer's permissions.

---

## 6. Feature tour

API paths below are relative to `/api`. All endpoints are defined in [services/api.js](../client/src/services/api.js) unless another service is named. The server decides scope for every call.

| Feature | Pages / components | Who uses it | Main API endpoints |
|---|---|---|---|
| Auth & account security | [Login](../client/src/pages/auth/Login.jsx), [Security](../client/src/pages/settings/Security.jsx), [RequiredPasswordChange](../client/src/pages/settings/RequiredPasswordChange.jsx) | everyone | `/auth/login`, `/auth/login-key`, `/auth/refresh`, `/auth/logout`, `/auth/me`, `/auth/activity`, `/auth/change-password`, `/auth/sessions`, `/auth/sessions/revoke-others`, `/auth/login-history` |
| Legal | [AboutApp](../client/src/pages/legal/AboutApp.jsx), [PolicyPage](../client/src/pages/legal/PolicyPage.jsx), [RequiredTermsAcceptance](../client/src/pages/legal/RequiredTermsAcceptance.jsx) | public / new staff accounts | `/legal/policies/:id`, `/legal/accept` ([legal.js](../client/src/services/legal.js)) |
| Dashboard, search, uploads | [Dashboard](../client/src/pages/Dashboard.jsx), [Search](../client/src/pages/Search.jsx) | all | `/dashboard`, `/search`, `/uploads?kind=` |
| Notifications | [Notifications](../client/src/pages/Notifications.jsx), [NotificationBell](../client/src/components/layout/NotificationBell.jsx) | all | `/notifications`, `/notifications/read-all` |
| People & profiles | [People](../client/src/pages/people/People.jsx), [Profile](../client/src/pages/people/Profile.jsx), [DirectoryExportModal](../client/src/components/DirectoryExportModal.jsx) | directory roles | `/users`, `/users/people-filters`, `/users/me`, `/users/me/avatar`, `/users/export-pdf` |
| Clubs | [clubs/](../client/src/pages/clubs/), [AdminClubs](../client/src/pages/admin/AdminClubs.jsx) | all; admin approves | `/clubs`, `/clubs/:id/join`, `/clubs/:id/leave`, `/clubs/:id/review`, `/analytics/club` |
| Events | [events/](../client/src/pages/events/) | all; students register | `/events`, `/events/faculty-coordinators`, `/events/:id/participants-pdf` |
| Announcements | [announcements/](../client/src/pages/announcements/) | all; principal/HOD/club managers post | `/announcements` |
| Achievements | [achievements/](../client/src/pages/achievements/) | most roles; principal/HOD post | `/achievements`, `/achievements/dashboard`, `/achievements/stats`, `/achievements/student(s)`, `/achievements/export` |
| Discussions & moderation | [discussions/](../client/src/pages/discussions/), [AdminReports](../client/src/pages/admin/AdminReports.jsx) | all; staff moderate | `/discussions`, `/reports` |
| Chat (E2E encrypted) | [chat/](../client/src/pages/chat/), [e2e.js](../client/src/services/e2e.js) | all | `/chat/conversations`, `/chat/e2e`, `/chat/group-class`, `/chat/search`, `/chat/unread` + socket |
| Attendance | [attendance/](../client/src/pages/attendance/), [AttendanceDashboard](../client/src/pages/admin/AttendanceDashboard.jsx) | students (own), faculty/HOD (mark), college roles (read) | `/attendance/*` (`mark`, `my`, `my-classes`, `our-class`, `roster`, `sessions`, `records`, `reports`, `corrections`, `low`, `trends`, `summary`, `flow`, `od-leave`, `staff-report`, `low-monitor`…), `/staff/cover`, `/staff/early-exits`, `/holidays`, `/analytics/*` |
| Timetable & exams | [timetable/](../client/src/pages/timetable/) | `TIMETABLE_ROLES`; HOD/admin edit; HOD/COE manage exams | `/timetable`, `/timetable/master`, `/timetable/my-schedule`, `/timetable/faculty-availability`, `/timetable/faculty-busy`, `/timetable/faculty-options`, `/timetable/current`, `/exams`, `/subjects` |
| Study materials & AI | [materials/](../client/src/pages/materials/), [StudyAssistant](../client/src/components/StudyAssistant.jsx), [StudyDoubtsChat](../client/src/components/StudyDoubtsChat.jsx) | `STUDY_MATERIAL_ROLES` | `/study-materials`, `/study-materials/status`, `/study-materials/my-assignments`, `/ai/study-assistant/*` ([studyAssistant.js](../client/src/services/studyAssistant.js)), `/ai/study-doubts/*` ([studyDoubts.js](../client/src/services/studyDoubts.js)) |
| Gate pass | [gatepass/](../client/src/pages/gatepass/), [QrScannerModal](../client/src/components/QrScannerModal.jsx), [FastGateScan](../client/src/components/FastGateScan.jsx) | students request; faculty → HOD → principal approve; security scan | `/gate-pass`, `/gate-pass/outing`, `/gate-pass/emergency`, `/gate-pass/bind-groups`, `/gate-pass/mass-approve`, `/gate-pass/verify`, `/gate-pass/return`, `/gate-pass/dashboard`, `/gate-scanner/scans`, `/analytics/gate` |
| Grievances | [complaints/](../client/src/pages/complaints/), [ComplaintDashboard](../client/src/pages/admin/ComplaintDashboard.jsx) | students file; staff handle; admin/chairman dashboard | `/complaints`, `/complaints/dashboard` |
| Lost & found | [lostfound/](../client/src/pages/lostfound/) | all | `/lost-found` |
| SOS & hostel | [sos/](../client/src/pages/sos/), [SOSModal](../client/src/components/sos/SOSModal.jsx), [Hostel](../client/src/pages/hostel/Hostel.jsx) | responders; `HOSTEL_ROLES` | `/sos`, `/hostel/summary`, `/hostel/students` |
| Transport (bus tracking) | [transport/](../client/src/pages/transport/) | day scholars + staff; managers; trip sharers | `/transport/buses`, `/transport/routes`, `/transport/assignments`, `/transport/trips`, `/transport/history`, `/transport/me`, `/transport/config`, `/transport/people`, `/transport/search`, `/transport/tracker-status` + socket |
| Alumni network | [alumni/](../client/src/pages/alumni/) | alumni, students, staff | `/alumni/*`, `/mentorship/*`, `/mentorship-requests`, `/auth/alumni-claim` |
| Skill Wallet / Innovation Gallery | [skillwallet/](../client/src/pages/skillwallet/) | students own; staff review; public gallery | `/skill-wallet/*` incl. `/skill-wallet/public` ([skillWallet.js](../client/src/services/skillWallet.js)) |
| Admin tools | [admin/](../client/src/pages/admin/), [CreateUserModal](../client/src/components/CreateUserModal.jsx), [ClassStudents](../client/src/pages/class/ClassStudents.jsx), [Promotions](../client/src/pages/principal/Promotions.jsx) | admin, HOD, Class In-Charge, principal | `/admin/users`, `/admin/activity`, `/admin/security`, `/admin/role-assignments`, `/admin/my-policies`, `/admin/policy-targets`, `/class-students`, `/promotions`, `/promotions/preview` |
| IT support console | [console/](../client/src/pages/console/), [components/console/](../client/src/components/console/) | super_admin | `/console/*` (overview, admins, policies, reauth, recovery, security, monitoring, chats, emergency, soc, ai-doubts), `/account/modules` ([consoleApi.js](../client/src/services/consoleApi.js), [aiDoubtsAdminApi.js](../client/src/services/aiDoubtsAdminApi.js)) |
| Error reporting | [ErrorBoundary](../client/src/components/ErrorBoundary.jsx), [errorReporter.js](../client/src/services/errorReporter.js) | signed-in users | `/client-errors` |

Sensitive IT-support actions use `useReauth()` ([Reauth.jsx](../client/src/components/console/Reauth.jsx)): when the server answers `REAUTH_REQUIRED`, the page asks for the password, posts `/console/reauth`, then retries.

---

## 7. Styling, theming and components

**Tailwind 4 setup.** [index.css](../client/src/index.css) is the entry:

- `@import 'tailwindcss'` and `@config '../tailwind.config.js'` — the theme (font "Plus Jakarta Sans Variable", `primary-50…900` violet scale, `ink` text colours, `glass`/`soft`/`glow` shadows, `fade-up`/`scale-in`/`float` animations) still lives in the JS config [tailwind.config.js](../client/tailwind.config.js).
- `@custom-variant dark (&:where(.dark, .dark *))` — dark mode is the `.dark` class on `<html>`, not the OS setting.
- CSS tokens on `:root` and `.dark`: `--bg-app`, `--bg-surface`, `--bg-surface-hover`, `--text-primary`, `--text-secondary`, `--text-muted`, `--border-subtle`, `--border-glass`.
- Component classes in `@layer components`: `.glass`, `.glass-strong`, `.card`, `.card-hover`, `.btn` + `.btn-primary/-soft/-ghost/-outline/-danger/-success/-icon/-map`, `.input`, `.input-base`, `.input-error`, `.label`, `.chip`, `.chip-active`, `.nav-link`, `.nav-link-active`, `.section-title`, `.table-row`, `.divider`, `.muted`, `.text-gradient`, `.auth-bg` (uses `/campus-bg.jpg`), `.bus-marker`, `.scrollbar-none`, plus the `.app-blob` background shapes.

**Dark mode.** Default is **dark**. `theme-init.js` applies it before render; `uiSlice.toggleTheme` flips it and saves `cc-theme`; `App.jsx` toggles the `.dark` class when `ui.theme` changes.

**Component library** (home-made, no external UI kit):

| File | Contents |
|---|---|
| [ui/primitives.jsx](../client/src/components/ui/primitives.jsx) | `cn`, `Button`, `IconButton`, `Card`, `CardHeader`, `Badge`, `CategoryBadge`, `Avatar`, `AvatarStack`, `Spinner`, `PageLoader`, `Skeleton`, `EmptyState`, `ErrorState`, `PageHeader`, `StatCard`, `Tabs`, `Pagination`, `ProgressBar`, `FullImage` |
| [ui/form.jsx](../client/src/components/ui/form.jsx) | `Field`, `Input`, `Textarea`, `Select`, `TimeInput` (12-hour), `ChipMultiSelect` and more |
| [ui/Modal.jsx](../client/src/components/ui/Modal.jsx) | `Modal`, `ConfirmDialog` |
| [ui/MobileInput.jsx](../client/src/components/ui/MobileInput.jsx) | 10-digit mobile input |
| [layout/](../client/src/components/layout/) | `AppLayout`, `Sidebar`, `Topbar`, `UserMenu`, `NotificationBell`, `navItems`, hooks |
| [domain.jsx](../client/src/components/domain.jsx) | Event/club cards, announcement items |
| [charts.jsx](../client/src/components/charts.jsx), [insights.jsx](../client/src/components/insights.jsx) | Recharts wrappers and analytics widgets |
| [Markdown.jsx](../client/src/components/Markdown.jsx) | Safe Markdown (no `innerHTML`) for AI answers and legal text |

Use these before writing new markup, so pages stay consistent in both themes.

---

## 8. Build, environment variables and deployment

### npm scripts ([package.json](../client/package.json))

| Script | Command | Use |
|---|---|---|
| `npm run dev` | `vite` | Dev server on http://localhost:5173, proxying to the API |
| `npm run build` | `vite build` | Production bundle into `client/dist/` |
| `npm run preview` | `vite preview` | Serve the built bundle locally (no API proxy configured for preview — Not confirmed whether it is used) |
| `npm test` | `node --test "tests/*.test.mjs"` | Unit tests |

Local development: start the server on port 5000 (see the server chapter), then in `client/` run `npm install` and `npm run dev`.

### [vite.config.js](../client/vite.config.js)

- Plugins: `@vitejs/plugin-react`, `@tailwindcss/vite`.
- Dev proxy: `/api`, `/uploads`, `/socket.io` (WebSocket) → `VITE_API_PROXY` or `http://localhost:5000`. Because of the proxy the browser sees one origin, so cookies work.
- MapLibre's worker is bundled as a same-origin file (`?worker&url` import in BusMap.jsx), so the CSP never needs `blob:`.
- Production: `sourcemap: false`; `console.*` and `debugger` dropped; license comments removed; vendor chunks `react`, `redux`, `charts`; `chunkSizeWarningLimit: 900`.

### Environment variables used by the client

| Variable | Where read | Purpose |
|---|---|---|
| `VITE_API_PROXY` | `vite.config.js` (Node `process.env`, dev server only) | Where the dev proxy sends `/api`, `/uploads`, `/socket.io`. Default `http://localhost:5000`. |
| `VITE_OFFICIAL_WEBSITE_URL` | [AboutApp.jsx](../client/src/pages/legal/AboutApp.jsx) (`import.meta.env`, build time) | College website link on the About page. Shown only if it starts with `https://`. |
| `import.meta.env.DEV` | [Transport.jsx](../client/src/pages/transport/Transport.jsx) | Turns on console logging of raw location readings in development. |

There is no `.env` file in `client/`. The Turnstile site key is **not** an env var on the client; the server sends it in the login response.

### How the site is served in production

```mermaid
flowchart LR
  R["render.yaml service jnn-api<br/>rootDir server"] --> B["buildCommand:<br/>npm ci, then cd ../client,<br/>npm ci --include=dev, npm run build"]
  B --> D["client/dist"]
  S["server/src/app.js createApp()"] --> API["/api routes"]
  S --> WK["/.well-known from client/dist/.well-known"]
  S --> ST["express.static(client/dist), maxAge 1h"]
  S --> SPA["any path without a dot:<br/>send client/dist/index.html"]
  D --> ST
  Browser["Browser"] --> S
```

- [render.yaml](../render.yaml) has a single web service (`jnn-api`). Its build command builds the server deps and then the client. There is no separate Render static site.
- [server/src/app.js](../server/src/app.js) serves `client/dist` if it exists (override path with `CLIENT_DIST_DIR`). Paths that look like files but do not exist return 404 (never `index.html`); `*.map` files are always refused. Every other path returns `index.html`, so React Router handles deep links.
- The production CSP (helmet in app.js) is why there are no inline scripts and why the MapLibre worker is bundled.
- `CLIENT_URL` / `APP_URL` on the server must equal the real site URL, or the Socket.IO origin check rejects the browser.

### `client/public/`

Copied as-is into `dist/`: `theme-init.js`, `logo.jpeg` (tab icon and logos), `campus-bg.jpg` (sign-in background), `favicon.svg` (not referenced), `pdf-logo.png` (read by the server's PDF/Word generators from this folder), `.well-known/security.txt` (contains a **placeholder** contact address that should be replaced before going live).

---

## 9. Tests

- Location: [client/tests/](../client/tests/) — 21 files named `*.test.mjs`.
- Runner: Node's built-in test runner. Run `npm test` inside `client/` (no browser, no React rendering).
- They test **pure modules only** (files with no React or DOM): idle tracker, CSRF-free helpers, error reporter, safe errors, E2E crypto, delegation, navItems + admin modules, gate QR, password, parent mobile, legal paths, Skill Wallet rules, SOC model, and the transport helpers (busGeo, coordPaste, journeyFormat, myLocation, shareSession, returnLocation).
- `adminPolicyCheckboxes.test.mjs` also imports server files (`server/src/constants/adminModules.js`, `server/src/policies.js`) to check that client and server agree.
- Test data uses synthetic coordinates near 13.000 N, 80.000 E.

There are no component tests or end-to-end browser tests in `client/`. If you want to test logic, move it into a plain `.js` file (as `navItems.js`, `idleTracker.js` and `shareSession.js` do) and add a `tests/<name>.test.mjs`.

---

## 10. How to add a new page safely

1. **Server first.** Make sure the API route exists and enforces the role/scope. The client guard is only cosmetic.
2. **Add endpoints** to [services/api.js](../client/src/services/api.js) in the right section (or `injectEndpoints` in a new `services/<feature>.js` like [legal.js](../client/src/services/legal.js)). Use `providesTags`/`invalidatesTags`; add a new tag to `TAGS` if needed. Use a relative URL (`/my-feature`), never a full host.
3. **Create the page** under `src/pages/<feature>/MyPage.jsx`. Use `PageHeader`, `Card`, `EmptyState`, `ErrorState`, `PageLoader` from [primitives.jsx](../client/src/components/ui/primitives.jsx) and `errMsg()` for errors. Use react-hook-form for forms.
4. **Register the route** in [App.jsx](../client/src/App.jsx): add `const MyPage = lazy(() => import('./pages/feature/MyPage'))` and a `<Route path="my-feature" element={<RequireAuth roles={[...]}><MyPage/></RequireAuth>} />` inside the signed-in block. Put role lists in [constants.js](../client/src/utils/constants.js) and mirror the server's names.
5. **Confined roles.** If `coe`, `office`, `transport` or `super_admin` must reach it, add the path to `CONFINED` in App.jsx.
6. **Admin modules.** If Admins should see it only when a module is ticked, the path must map to a module (server catalogue → [adminModules.js](../client/src/utils/adminModules.js)); otherwise `ModuleGuard` may redirect. Test as a policy-managed Admin.
7. **Menu.** Add an item to the right list in [navItems.js](../client/src/components/layout/navItems.js) with `roles` / `excludeRoles`. Update `tests/adminPolicyCheckboxes.test.mjs` if the menu logic changes.
8. **Real-time (optional).** If the server emits an event that should refresh this page, add it to `LIVE_TAGS` in [AppLayout.jsx](../client/src/components/layout/AppLayout.jsx), or use `useSocketEvent`.
9. **Check both themes**, a phone width, and run `npm test` and `npm run build`.
10. **Mobile apps.** The Android and iOS apps are separate code; a new web page does not appear there.

---

## 11. Common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| Endless spinner on first load | `/api/auth/refresh` hangs (server down) | Start the API on :5000 or set `VITE_API_PROXY` |
| Every write fails with 403 "Invalid or expired CSRF token" | Missing/stale CSRF cookie; cookie set for another host | Sign in again; make sure you use the Vite proxy (same origin), not a direct `http://localhost:5000` URL from the page |
| "Live" badge stuck on "Reconnecting…" in production | `CLIENT_URL`/`APP_URL` on the server do not match the site URL | Fix the env vars on Render and redeploy |
| A new page redirects to `/` | Role not in the route's `roles`, confined role, or Admin module not ticked | Check `RequireAuth`, `CONFINED`, `ModuleGuard` |
| A menu item shows but the page shows errors (403) | Client role list differs from the server's | Align `constants.js` with `server/src/constants.js` |
| Deep link returns 404 in production | Path contains a dot (`looksLikeFile`) | Avoid dots in route paths |
| No console output in production | `dropConsole` in the production build | Expected; debug with `npm run dev` |
| Bus map blank under CSP | Worker loaded from `blob:` or CDN | Keep the `?worker&url` import pattern |
| Users signed out while reading | Idle timeout for their role (`idleTimeoutSec`) | Expected; the server sets the limit |
