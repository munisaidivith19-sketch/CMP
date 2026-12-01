# File map: `client/` (React web app)

This page lists **every tracked file** in `client/` (237 files) with a one-line purpose and its local connections.
Read [06-website.md](../06-website.md) first for how the pieces fit together.

- **Uses** = local files this file imports. **Used by** = local files that import it.
- Paths in the Uses / Used-by columns are relative to `client/`. Lists longer than 8 entries are shortened to "+N more".
- Connections come from the project import graph (static `import` and `lazy(() => import(...))`). Files with "—" in both columns are entry points, assets, or config files loaded by tools (Vite, Tailwind, npm) rather than imported.
- npm packages are not listed here; see the "Tech stack" table in the chapter.

## client root

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [index.html](../../client/index.html) | HTML shell: `#root`, title, loads `/theme-init.js` then `/src/main.jsx`. | — | — |
| [package-lock.json](../../client/package-lock.json) | Exact locked dependency tree (used by `npm ci` on Render). | — | — |
| [package.json](../../client/package.json) | npm manifest: scripts `dev`, `build`, `preview`, `test`; runtime and dev dependencies. | — | — |
| [tailwind.config.js](../../client/tailwind.config.js) | Tailwind theme extension: font, `primary`/`ink` colours, shadows, keyframes, animations. | — | — |
| [vite.config.js](../../client/vite.config.js) | Vite config: React + Tailwind plugins, dev proxy to the API, MapLibre worker, vendor chunks, no source maps. | — | — |

## `public/.well-known`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [security.txt](../../client/public/.well-known/security.txt) | RFC 9116 vulnerability-contact file (placeholder address), served at `/.well-known/security.txt`. | — | — |

## `public`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [campus-bg.jpg](../../client/public/campus-bg.jpg) | Campus background photo used by the `.auth-bg` class in `src/index.css`. | — | — |
| [favicon.svg](../../client/public/favicon.svg) | SVG favicon asset; not referenced by `index.html` (which uses `/logo.jpeg`) or by source code. | — | — |
| [logo.jpeg](../../client/public/logo.jpeg) | College logo; used as the tab icon and on the auth / terms screens. | — | — |
| [pdf-logo.png](../../client/public/pdf-logo.png) | Logo used in server-generated PDF/Word documents (read by `server/src/utils/pdf.js` and `docx.js`), not by the React code. | — | — |
| [theme-init.js](../../client/public/theme-init.js) | Runs before React: adds/removes `.dark` on `<html>` from `localStorage['cc-theme']` (dark by default). | — | — |

## `src`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [App.jsx](../../client/src/App.jsx) | Root component: session restore, maintenance check, every route, and the guards `RequireAuth`, `RequireAdminPage`, `CoeConfine`, `ModuleGuard`, `GuestOnly`. | src/components/ErrorBoundary.jsx, src/components/layout/AppLayout.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/features/uiSlice.js, src/pages/Dashboard.jsx, src/pages/Notifications.jsx, src/pages/Search.jsx, +65 more | src/main.jsx |
| [index.css](../../client/src/index.css) | Tailwind 4 entry: font import, `@config`, `.dark` custom variant, CSS colour tokens, component classes (`.card`, `.btn-*`, `.input`, `.glass`…). | — | — |
| [main.jsx](../../client/src/main.jsx) | Entry point: installs the SOC error reporter, renders `<Provider store>` + `<BrowserRouter>` + `<App/>`, imports `index.css`. | src/App.jsx, src/app/store.js, src/index.css (unresolved), src/services/api.js, src/services/errorReporter.js | — |

## `src/app`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [store.js](../../client/src/app/store.js) | Redux store: `auth`, `ui` and the RTK Query `api` reducer + middleware. | src/features/authSlice.js, src/features/uiSlice.js, src/services/api.js | src/main.jsx, src/services/e2e.js, src/services/reports.js, src/services/studyAssistant.js, src/services/studyDoubts.js |

## `src/components`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [CalendarModal.jsx](../../client/src/components/CalendarModal.jsx) | Full campus calendar modal (events + holidays), opened from the top bar. | src/components/MiniCalendar.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js | src/components/layout/Topbar.jsx |
| [CreateUserModal.jsx](../../client/src/components/CreateUserModal.jsx) | Admin / IT-support "create or edit user" form with per-role fields and policies. | src/components/RestrictionPopupModal.jsx, src/components/console/PolicyEditor.jsx, src/components/console/Reauth.jsx, src/components/ui/MobileInput.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, +6 more | src/pages/admin/AdminUsers.jsx |
| [DashboardHero.jsx](../../client/src/components/DashboardHero.jsx) | Dashboard greeting card with the next class for students/faculty/HOD. | src/services/api.js, src/utils/format.js | src/pages/Dashboard.jsx |
| [DirectoryExportModal.jsx](../../client/src/components/DirectoryExportModal.jsx) | Chooser for the people-directory PDF export. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/reports.js, src/utils/constants.js, src/utils/format.js | src/pages/admin/AdminUsers.jsx, src/pages/people/People.jsx |
| [ErrorBoundary.jsx](../../client/src/components/ErrorBoundary.jsx) | Catches render crashes, shows a recovery screen, reports to SOC. | src/services/errorReporter.js | src/App.jsx |
| [FastGateScan.jsx](../../client/src/components/FastGateScan.jsx) | Continuous QR scanning panel for Security with sound feedback. | src/components/QrScannerModal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js, src/utils/gateQr.js | src/pages/gatepass/GatePass.jsx, src/pages/gatepass/GateVerify.jsx |
| [Markdown.jsx](../../client/src/components/Markdown.jsx) | Safe Markdown renderer (React elements only, no innerHTML). | — | src/components/StudyAssistant.jsx, src/components/StudyDoubtsChat.jsx, src/pages/legal/PolicyPage.jsx |
| [MiniCalendar.jsx](../../client/src/components/MiniCalendar.jsx) | Month calendar with event dots and holiday tints. | src/components/ui/primitives.jsx, src/utils/constants.js, src/utils/format.js, src/utils/holidays.js | src/components/CalendarModal.jsx, src/pages/attendance/Holidays.jsx |
| [QrScannerModal.jsx](../../client/src/components/QrScannerModal.jsx) | Camera QR scanner modal built on `jsQR`. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/utils/gateQr.js | src/components/FastGateScan.jsx, src/pages/gatepass/GatePass.jsx, src/pages/gatepass/GateVerify.jsx |
| [ResetPasswordModal.jsx](../../client/src/components/ResetPasswordModal.jsx) | Authorized password reset for another user (Admin / Class In-Charge). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js, src/utils/password.js | src/pages/admin/AdminUsers.jsx, src/pages/class/ClassStudents.jsx |
| [RestrictionPopupModal.jsx](../../client/src/components/RestrictionPopupModal.jsx) | Red alert popup for duplicate email/roll number/mobile errors when creating users. | src/components/ui/primitives.jsx | src/components/CreateUserModal.jsx, src/pages/admin/AdminUsers.jsx, src/pages/class/ClassStudents.jsx |
| [StudyAssistant.jsx](../../client/src/components/StudyAssistant.jsx) | JNN Study Assistant chat card on Study Materials. | src/components/Markdown.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/services/studyAssistant.js | src/pages/materials/StudyMaterials.jsx |
| [StudyDoubtsChat.jsx](../../client/src/components/StudyDoubtsChat.jsx) | "AI Doubts" tab chat UI for the self-hosted model. | src/components/Markdown.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/studyDoubts.js | src/pages/materials/StudyMaterials.jsx |
| [TodayStrip.jsx](../../client/src/components/TodayStrip.jsx) | Dashboard "Today" shortcuts (attendance, gate pass, unread chats). | src/components/ui/primitives.jsx, src/services/api.js | src/pages/Dashboard.jsx |
| [TurnstileWidget.jsx](../../client/src/components/TurnstileWidget.jsx) | Cloudflare Turnstile CAPTCHA widget, shown only when the server asks. | — | src/pages/auth/Login.jsx |
| [UserPoliciesModal.jsx](../../client/src/components/UserPoliciesModal.jsx) | Edit additional admin-module policies of one staff account. | src/components/console/PolicyEditor.jsx, src/components/console/Reauth.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/consoleApi.js, src/utils/constants.js, src/utils/delegation.js, src/utils/format.js | src/pages/admin/AdminUsers.jsx |
| [charts.jsx](../../client/src/components/charts.jsx) | Recharts charts for the dashboard (area, donut, bars, glass tooltip). | src/utils/constants.js | src/components/insights.jsx, src/pages/Dashboard.jsx, src/pages/admin/AttendanceDashboard.jsx |
| [domain.jsx](../../client/src/components/domain.jsx) | Shared domain UI: event/club cards, register button, announcement item/detail. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/Dashboard.jsx, src/pages/announcements/Announcements.jsx, src/pages/clubs/ClubDetail.jsx, src/pages/clubs/Clubs.jsx, src/pages/discussions/DiscussionDetail.jsx, src/pages/events/EventDetail.jsx, src/pages/events/Events.jsx, src/pages/people/Profile.jsx |
| [insights.jsx](../../client/src/components/insights.jsx) | Analytics widgets: range filter, percent ring/badge, trend charts (Recharts). | src/components/charts.jsx, src/components/ui/primitives.jsx | src/pages/admin/AttendanceDashboard.jsx, src/pages/admin/ComplaintDashboard.jsx, src/pages/admin/SecurityLogs.jsx, src/pages/attendance/AttendanceReports.jsx, src/pages/attendance/DailySummary.jsx, src/pages/attendance/MyClasses.jsx, src/pages/attendance/ODLeaveRequests.jsx, src/pages/attendance/ODLeaveReviewQueue.jsx, +15 more |

## `src/components/console`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [DelegationEditor.jsx](../../client/src/components/console/DelegationEditor.jsx) | IT support: which roles a policy-managed Admin may create/delegate. | src/components/console/PolicyEditor.jsx, src/components/ui/primitives.jsx, src/utils/constants.js, src/utils/delegation.js | src/pages/console/Console.jsx |
| [ModuleCheckboxes.jsx](../../client/src/components/console/ModuleCheckboxes.jsx) | One checkbox per Admin dashboard module. | src/components/console/PolicyEditor.jsx, src/components/ui/primitives.jsx, src/utils/adminModules.js | src/pages/console/Console.jsx |
| [PolicyEditor.jsx](../../client/src/components/console/PolicyEditor.jsx) | Checkbox editor for module/action/scope policies. | src/components/ui/primitives.jsx, src/utils/constants.js | src/components/CreateUserModal.jsx, src/components/UserPoliciesModal.jsx, src/components/console/DelegationEditor.jsx, src/components/console/ModuleCheckboxes.jsx, src/pages/admin/AdminPoliciesTab.jsx |
| [Reauth.jsx](../../client/src/components/console/Reauth.jsx) | `useReauth()`: re-enter password when the server answers REAUTH_REQUIRED. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/consoleApi.js | src/components/CreateUserModal.jsx, src/components/UserPoliciesModal.jsx, src/pages/console/AiDoubtsControl.jsx, src/pages/console/Console.jsx, src/pages/console/EmergencyControl.jsx |
| [soc.jsx](../../client/src/components/console/soc.jsx) | Shared SOC widgets: status badge, run poller, run-test button. | src/components/ui/primitives.jsx, src/pages/console/socModel.js, src/services/consoleApi.js, src/utils/format.js | src/pages/console/Soc.jsx, src/pages/console/SocErrorDetail.jsx, src/pages/console/Troubleshooting.jsx |

## `src/components/layout`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AppLayout.jsx](../../client/src/components/layout/AppLayout.jsx) | Signed-in shell: sidebar, top bar, `<Outlet/>`, socket connection and live cache refresh, idle session. | src/components/layout/NotificationBell.jsx, src/components/layout/Sidebar.jsx, src/components/layout/Topbar.jsx, src/components/layout/useIdleSession.js, src/components/sos/SOSBroadcastPopup.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/features/uiSlice.js, +3 more | src/App.jsx, src/pages/alumni/AlumniClaim.jsx, src/pages/auth/AuthShell.jsx, src/pages/legal/LegalLayout.jsx, src/pages/legal/RequiredTermsAcceptance.jsx, src/pages/settings/RequiredPasswordChange.jsx, src/pages/skillwallet/Gallery.jsx |
| [NotificationBell.jsx](../../client/src/components/layout/NotificationBell.jsx) | Top-bar bell with unread notifications dropdown. | src/components/ui/primitives.jsx, src/services/api.js, src/services/consoleApi.js, src/utils/adminModules.js, src/utils/format.js | src/components/layout/AppLayout.jsx, src/components/layout/Topbar.jsx, src/pages/Notifications.jsx |
| [Sidebar.jsx](../../client/src/components/layout/Sidebar.jsx) | Renders the role-filtered sidebar with dropdown groups. | src/components/layout/navItems.js, src/components/ui/primitives.jsx, src/features/authSlice.js, src/features/uiSlice.js, src/services/api.js, src/services/consoleApi.js, src/services/skillWallet.js, src/utils/constants.js, +1 more | src/components/layout/AppLayout.jsx |
| [Topbar.jsx](../../client/src/components/layout/Topbar.jsx) | Top bar: search, calendar, Live/Reconnecting badge, theme toggle, bell, user menu. | src/components/CalendarModal.jsx, src/components/layout/NotificationBell.jsx, src/components/layout/UserMenu.jsx, src/components/sos/SOSModal.jsx, src/features/authSlice.js, src/features/uiSlice.js, src/services/socket.js, src/utils/constants.js | src/components/layout/AppLayout.jsx |
| [UserMenu.jsx](../../client/src/components/layout/UserMenu.jsx) | Avatar menu: profile, security, theme, sign out. | src/components/layout/useSignOut.js, src/components/ui/primitives.jsx, src/features/authSlice.js, src/utils/constants.js, src/utils/format.js | src/components/layout/Topbar.jsx |
| [navItems.js](../../client/src/components/layout/navItems.js) | Sidebar item lists and `sidebarSections(user, …)` role filtering (pure JS, tested). | src/utils/adminModules.js, src/utils/constants.js, src/utils/delegation.js | src/components/layout/Sidebar.jsx, tests/adminPolicyCheckboxes.test.mjs |
| [useIdleSession.js](../../client/src/components/layout/useIdleSession.js) | Idle-timeout hook: activity tracking, cross-tab logout, server logout on expiry. | src/features/authSlice.js, src/services/api.js, src/services/idleTracker.js, src/services/sessionSync.js, src/services/socket.js | src/components/layout/AppLayout.jsx |
| [useSignOut.js](../../client/src/components/layout/useSignOut.js) | Manual sign-out hook (server logout, socket close, cache reset, all tabs). | src/features/authSlice.js, src/services/api.js, src/services/sessionSync.js, src/services/socket.js | src/components/layout/UserMenu.jsx, src/pages/legal/RequiredTermsAcceptance.jsx, src/pages/settings/RequiredPasswordChange.jsx |

## `src/components/sos`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [SOSBroadcastPopup.jsx](../../client/src/components/sos/SOSBroadcastPopup.jsx) | Full-screen popup for responders when a `sos:new` event arrives. | src/features/authSlice.js, src/services/socket.js, src/utils/constants.js | src/components/layout/AppLayout.jsx |
| [SOSModal.jsx](../../client/src/components/sos/SOSModal.jsx) | Raise-an-SOS dialog. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/components/layout/Topbar.jsx, src/pages/sos/SOSAlerts.jsx |

## `src/components/ui`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [MobileInput.jsx](../../client/src/components/ui/MobileInput.jsx) | 10-digit mobile input with validation helpers. | src/components/ui/form.jsx | src/components/CreateUserModal.jsx, src/pages/admin/AdminUsers.jsx, src/pages/class/ClassStudents.jsx, src/pages/people/Profile.jsx |
| [Modal.jsx](../../client/src/components/ui/Modal.jsx) | `Modal` and `ConfirmDialog` primitives. | src/components/ui/primitives.jsx | src/components/CalendarModal.jsx, src/components/CreateUserModal.jsx, src/components/DirectoryExportModal.jsx, src/components/QrScannerModal.jsx, src/components/ResetPasswordModal.jsx, src/components/UserPoliciesModal.jsx, src/components/console/Reauth.jsx, src/components/domain.jsx, +72 more |
| [brandIcons.js](../../client/src/components/ui/brandIcons.js) | LinkedIn / GitHub / Instagram icons rebuilt with lucide's factory. | — | src/pages/alumni/AlumniDirectoryTab.jsx, src/pages/alumni/AlumniProfileTab.jsx, src/pages/clubs/ClubDetail.jsx |
| [form.jsx](../../client/src/components/ui/form.jsx) | Form controls: `Field`, `Input`, `Textarea`, `Select`, `TimeInput`, `ChipMultiSelect`… | src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/components/CreateUserModal.jsx, src/components/DirectoryExportModal.jsx, src/components/ResetPasswordModal.jsx, src/components/console/Reauth.jsx, src/components/domain.jsx, src/components/sos/SOSModal.jsx, src/components/ui/MobileInput.jsx, src/pages/achievements/AchievementDetail.jsx, +62 more |
| [primitives.jsx](../../client/src/components/ui/primitives.jsx) | Core UI: `cn`, `Button`, `Card`, `Badge`, `Avatar`, `Spinner`, `PageLoader`, `Skeleton`, `EmptyState`, `ErrorState`, `PageHeader`, `StatCard`, `Tabs`, `Pagination`… | src/utils/constants.js, src/utils/format.js | src/App.jsx, src/components/CalendarModal.jsx, src/components/CreateUserModal.jsx, src/components/DirectoryExportModal.jsx, src/components/FastGateScan.jsx, src/components/MiniCalendar.jsx, src/components/QrScannerModal.jsx, src/components/ResetPasswordModal.jsx, +138 more |

## `src/features`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [authSlice.js](../../client/src/features/authSlice.js) | Auth state: `user`, `accessToken`, `idleTimeoutSec`, `ready`; actions `setCredentials`, `setUser`, `loggedOut`, `sessionChecked`. | — | src/App.jsx, src/app/store.js, src/components/CalendarModal.jsx, src/components/CreateUserModal.jsx, src/components/StudyAssistant.jsx, src/components/StudyDoubtsChat.jsx, src/components/domain.jsx, src/components/layout/AppLayout.jsx, +63 more |
| [uiSlice.js](../../client/src/features/uiSlice.js) | UI state: `theme` (saved to localStorage), sidebar open/peek, `maintenance` message. | — | src/App.jsx, src/app/store.js, src/components/layout/AppLayout.jsx, src/components/layout/Sidebar.jsx, src/components/layout/Topbar.jsx, src/pages/auth/AuthShell.jsx, src/pages/legal/LegalLayout.jsx, src/services/api.js |

## `src/pages`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Dashboard.jsx](../../client/src/pages/Dashboard.jsx) | Home page; role-specific (Security dashboard, Alumni dashboard, staff/student widgets). | src/components/DashboardHero.jsx, src/components/TodayStrip.jsx, src/components/charts.jsx, src/components/domain.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/achievements/AchievementCard.jsx, src/pages/alumni/AlumniDashboard.jsx, +5 more | src/App.jsx |
| [Notifications.jsx](../../client/src/pages/Notifications.jsx) | Full notifications list. | src/components/layout/NotificationBell.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/App.jsx |
| [Search.jsx](../../client/src/pages/Search.jsx) | Global search results. | src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |

## `src/pages/achievements`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AchievementCard.jsx](../../client/src/pages/achievements/AchievementCard.jsx) | Card for one achievement with "congratulate". | src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/Dashboard.jsx, src/pages/achievements/Achievements.jsx |
| [AchievementDetail.jsx](../../client/src/pages/achievements/AchievementDetail.jsx) | One achievement page. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/achievements/AchievementForm.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |
| [AchievementForm.jsx](../../client/src/pages/achievements/AchievementForm.jsx) | Create/edit achievement (Principal, HOD). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/achievements/AchievementDetail.jsx, src/pages/achievements/Achievements.jsx |
| [Achievements.jsx](../../client/src/pages/achievements/Achievements.jsx) | Achievements feed with filters and stats. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/achievements/AchievementCard.jsx, src/pages/achievements/AchievementForm.jsx, src/services/api.js, src/services/reports.js, src/utils/constants.js, +1 more | src/App.jsx |

## `src/pages/admin`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AdminAcademics.jsx](../../client/src/pages/admin/AdminAcademics.jsx) | Academic setup: subjects and faculty assignments (Admin, HOD). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/timetable/SlotModal.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |
| [AdminActivity.jsx](../../client/src/pages/admin/AdminActivity.jsx) | Activity log (Admin). | src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/App.jsx |
| [AdminClubs.jsx](../../client/src/pages/admin/AdminClubs.jsx) | Club approval queue (Admin). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/App.jsx |
| [AdminPoliciesTab.jsx](../../client/src/pages/admin/AdminPoliciesTab.jsx) | Delegated policy assignment tab inside Users. | src/components/console/PolicyEditor.jsx, src/components/ui/primitives.jsx, src/services/consoleApi.js, src/utils/constants.js, src/utils/delegation.js, src/utils/format.js | src/pages/admin/AdminUsers.jsx |
| [AdminReports.jsx](../../client/src/pages/admin/AdminReports.jsx) | Moderation of reported content (staff). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/App.jsx |
| [AdminUsers.jsx](../../client/src/pages/admin/AdminUsers.jsx) | User management table (Admin, IT support). | src/components/CreateUserModal.jsx, src/components/DirectoryExportModal.jsx, src/components/ResetPasswordModal.jsx, src/components/RestrictionPopupModal.jsx, src/components/UserPoliciesModal.jsx, src/components/ui/MobileInput.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, +10 more | src/App.jsx |
| [AttendanceDashboard.jsx](../../client/src/pages/admin/AttendanceDashboard.jsx) | Attendance analytics dashboard (staff). | src/components/charts.jsx, src/components/insights.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js, src/utils/useDebounced.js | src/App.jsx |
| [ComplaintDashboard.jsx](../../client/src/pages/admin/ComplaintDashboard.jsx) | Grievance dashboard (Admin, Chairman). | src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |
| [FacultyRoleAssignmentsTab.jsx](../../client/src/pages/admin/FacultyRoleAssignmentsTab.jsx) | Class In-Charge / HOD reassignment and swap tab. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/admin/AdminUsers.jsx |
| [SecurityLogs.jsx](../../client/src/pages/admin/SecurityLogs.jsx) | Security & Logs: security events and OTP view (Admin). | src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx, src/pages/console/Console.jsx |

## `src/pages/alumni`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Alumni.jsx](../../client/src/pages/alumni/Alumni.jsx) | Alumni Network hub with role-based tabs. | src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/alumni/AlumniAnalyticsTab.jsx, src/pages/alumni/AlumniChaptersTab.jsx, src/pages/alumni/AlumniDirectoryTab.jsx, src/pages/alumni/AlumniEventsTab.jsx, src/pages/alumni/AlumniImportTab.jsx, src/pages/alumni/AlumniJobsTab.jsx, +3 more | src/App.jsx |
| [AlumniAnalyticsTab.jsx](../../client/src/pages/alumni/AlumniAnalyticsTab.jsx) | Alumni analytics tab. | src/components/ui/primitives.jsx, src/services/api.js | src/pages/alumni/Alumni.jsx |
| [AlumniChaptersTab.jsx](../../client/src/pages/alumni/AlumniChaptersTab.jsx) | Alumni chapters and posts. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |
| [AlumniClaim.jsx](../../client/src/pages/alumni/AlumniClaim.jsx) | Public page where an invited alumnus claims an account. | src/components/layout/AppLayout.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/password.js | src/App.jsx |
| [AlumniDashboard.jsx](../../client/src/pages/alumni/AlumniDashboard.jsx) | Dashboard shown to the `alumni` role. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/Dashboard.jsx |
| [AlumniDirectoryTab.jsx](../../client/src/pages/alumni/AlumniDirectoryTab.jsx) | Alumni directory with filters. | src/components/ui/Modal.jsx, src/components/ui/brandIcons.js, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |
| [AlumniEventsTab.jsx](../../client/src/pages/alumni/AlumniEventsTab.jsx) | Alumni events and reunions. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |
| [AlumniImportTab.jsx](../../client/src/pages/alumni/AlumniImportTab.jsx) | Bulk alumni import wizard. | src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js | src/pages/alumni/Alumni.jsx |
| [AlumniJobsTab.jsx](../../client/src/pages/alumni/AlumniJobsTab.jsx) | Alumni jobs / opportunities. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |
| [AlumniMentorshipTab.jsx](../../client/src/pages/alumni/AlumniMentorshipTab.jsx) | Mentorship requests, sessions, slots. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |
| [AlumniProfileTab.jsx](../../client/src/pages/alumni/AlumniProfileTab.jsx) | Own alumni profile and privacy. | src/components/ui/brandIcons.js, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |
| [AlumniVerificationTab.jsx](../../client/src/pages/alumni/AlumniVerificationTab.jsx) | Verify/reject alumni profiles. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/alumni/Alumni.jsx |

## `src/pages/announcements`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AnnouncementForm.jsx](../../client/src/pages/announcements/AnnouncementForm.jsx) | Create announcement with audience (department × year × section). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/announcements/Announcements.jsx, src/pages/clubs/ClubDetail.jsx |
| [Announcements.jsx](../../client/src/pages/announcements/Announcements.jsx) | Announcements list. | src/components/domain.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/announcements/AnnouncementForm.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js, +1 more | src/App.jsx |

## `src/pages/attendance`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Attendance.jsx](../../client/src/pages/attendance/Attendance.jsx) | Chooses `StaffAttendance` (ATTENDANCE_VIEW roles) or `StudentAttendance`. | src/features/authSlice.js, src/pages/attendance/StaffAttendance.jsx, src/pages/attendance/StudentAttendance.jsx, src/utils/constants.js | src/App.jsx |
| [AttendanceFlowPanel.jsx](../../client/src/pages/attendance/AttendanceFlowPanel.jsx) | Principal chooses period-wise or day-wise attendance flow. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/pages/attendance/StaffAttendance.jsx |
| [AttendanceReports.jsx](../../client/src/pages/attendance/AttendanceReports.jsx) | Attendance report builder and downloads. | src/components/insights.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/attendance/Holidays.jsx, src/services/api.js, src/services/reports.js, src/utils/constants.js, src/utils/format.js, +1 more | src/pages/attendance/StaffAttendance.jsx |
| [DailySummary.jsx](../../client/src/pages/attendance/DailySummary.jsx) | Daily college/department attendance summary; faculty marking status. | src/components/insights.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/attendance/StaffAttendance.jsx |
| [FacultyClassCards.jsx](../../client/src/pages/attendance/FacultyClassCards.jsx) | Class In-Charge attendance cards. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/attendance/StaffAttendance.jsx |
| [HodDepartmentCards.jsx](../../client/src/pages/attendance/HodDepartmentCards.jsx) | HOD department attendance cards. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/attendance/StaffAttendance.jsx |
| [Holidays.jsx](../../client/src/pages/attendance/Holidays.jsx) | Holiday banner, list and Principal-only editor. | src/components/MiniCalendar.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js, src/utils/holidays.js | src/pages/attendance/AttendanceReports.jsx, src/pages/attendance/StaffAttendance.jsx, src/pages/timetable/MasterTimetable.jsx, src/pages/timetable/Timetable.jsx |
| [MyClasses.jsx](../../client/src/pages/attendance/MyClasses.jsx) | Faculty "My Classes" attendance. | src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js | src/pages/attendance/StaffAttendance.jsx |
| [ODLeaveModal.jsx](../../client/src/pages/attendance/ODLeaveModal.jsx) | Student OD/leave request form. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/pages/attendance/ODLeaveRequests.jsx |
| [ODLeaveRequests.jsx](../../client/src/pages/attendance/ODLeaveRequests.jsx) | Student's OD/leave requests list. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/pages/attendance/ODLeaveModal.jsx, src/services/api.js, src/utils/format.js | src/pages/attendance/StudentAttendance.jsx |
| [ODLeaveReviewQueue.jsx](../../client/src/pages/attendance/ODLeaveReviewQueue.jsx) | Staff OD/leave review queue. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/attendance/StaffAttendance.jsx |
| [OurClass.jsx](../../client/src/pages/attendance/OurClass.jsx) | Class In-Charge "Our Class" attendance. | src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js | src/pages/attendance/StaffAttendance.jsx |
| [StaffAttendance.jsx](../../client/src/pages/attendance/StaffAttendance.jsx) | Staff attendance console (marking, tabs, corrections, reports) — largest page (~2400 lines). | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/attendance/AttendanceFlowPanel.jsx, src/pages/attendance/AttendanceReports.jsx, src/pages/attendance/DailySummary.jsx, src/pages/attendance/FacultyClassCards.jsx, +11 more | src/pages/attendance/Attendance.jsx, src/pages/timetable/Timetable.jsx |
| [StaffMonitoring.jsx](../../client/src/pages/attendance/StaffMonitoring.jsx) | Staff attendance report, low-attendance monitor, cover manager, early exits. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/services/reports.js, src/utils/constants.js, src/utils/format.js | src/pages/attendance/StaffAttendance.jsx |
| [StudentAttendance.jsx](../../client/src/pages/attendance/StudentAttendance.jsx) | Student's own attendance. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/attendance/ODLeaveRequests.jsx, src/services/api.js, src/utils/format.js | src/pages/attendance/Attendance.jsx |

## `src/pages/auth`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AuthShell.jsx](../../client/src/pages/auth/AuthShell.jsx) | Visual frame for the sign-in page. | src/components/layout/AppLayout.jsx, src/features/uiSlice.js | src/pages/auth/Login.jsx |
| [Login.jsx](../../client/src/pages/auth/Login.jsx) | Sign-in form: encrypted password, CAPTCHA when asked, lockout countdown, idle-logout message. | src/components/TurnstileWidget.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/auth/AuthShell.jsx, src/services/api.js, src/services/loginCrypto.js, src/services/sessionSync.js, +1 more | src/App.jsx |

## `src/pages/chat`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Chat.jsx](../../client/src/pages/chat/Chat.jsx) | Chat list and conversation view (E2E, typing, read receipts, presence). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/chat/GroupInfoModal.jsx, src/pages/chat/HodGroupModal.jsx, src/services/api.js, src/services/e2e.js, +4 more | src/App.jsx |
| [GroupInfoModal.jsx](../../client/src/pages/chat/GroupInfoModal.jsx) | Group details and member management. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/chat/Chat.jsx |
| [HodGroupModal.jsx](../../client/src/pages/chat/HodGroupModal.jsx) | HOD group builder. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/chat/Chat.jsx |

## `src/pages/class`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [ClassStudents.jsx](../../client/src/pages/class/ClassStudents.jsx) | Class In-Charge manages their students' logins. | src/components/ResetPasswordModal.jsx, src/components/RestrictionPopupModal.jsx, src/components/ui/MobileInput.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, +2 more | src/App.jsx |

## `src/pages/clubs`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [ClubDetail.jsx](../../client/src/pages/clubs/ClubDetail.jsx) | One club page. | src/components/domain.jsx, src/components/ui/Modal.jsx, src/components/ui/brandIcons.js, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/announcements/AnnouncementForm.jsx, src/pages/clubs/ClubForm.jsx, +5 more | src/App.jsx |
| [ClubForm.jsx](../../client/src/pages/clubs/ClubForm.jsx) | Create/edit club. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/clubs/ClubDetail.jsx, src/pages/clubs/Clubs.jsx |
| [ClubInsights.jsx](../../client/src/pages/clubs/ClubInsights.jsx) | Club analytics block. | src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js | src/pages/clubs/ClubDetail.jsx |
| [Clubs.jsx](../../client/src/pages/clubs/Clubs.jsx) | Clubs list. | src/components/domain.jsx, src/components/ui/primitives.jsx, src/pages/clubs/ClubForm.jsx, src/services/api.js, src/utils/constants.js | src/App.jsx |

## `src/pages/complaints`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [ComplaintDetail.jsx](../../client/src/pages/complaints/ComplaintDetail.jsx) | One grievance with timeline. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |
| [ComplaintFormModal.jsx](../../client/src/pages/complaints/ComplaintFormModal.jsx) | File a grievance. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/complaints/Complaints.jsx |
| [Complaints.jsx](../../client/src/pages/complaints/Complaints.jsx) | Student grievances list. | src/components/insights.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/complaints/ComplaintFormModal.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |

## `src/pages/console`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AiDoubtsControl.jsx](../../client/src/pages/console/AiDoubtsControl.jsx) | IT support: AI Doubts status and emergency stop. | src/components/console/Reauth.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/aiDoubtsAdminApi.js, src/services/consoleApi.js, src/utils/format.js | src/pages/console/Troubleshooting.jsx |
| [Console.jsx](../../client/src/pages/console/Console.jsx) | IT support console (overview, admins, policies, recovery…). | src/components/console/DelegationEditor.jsx, src/components/console/ModuleCheckboxes.jsx, src/components/console/Reauth.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/admin/SecurityLogs.jsx, src/services/consoleApi.js, +4 more | src/App.jsx |
| [EmergencyControl.jsx](../../client/src/pages/console/EmergencyControl.jsx) | Unlinked emergency switches page (IT support only). | src/components/console/Reauth.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/consoleApi.js, src/utils/format.js | src/App.jsx |
| [Soc.jsx](../../client/src/pages/console/Soc.jsx) | Security Operations dashboard. | src/components/console/soc.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/console/socModel.js, src/services/consoleApi.js, src/utils/format.js | src/App.jsx, src/pages/console/SocErrorDetail.jsx |
| [SocErrorDetail.jsx](../../client/src/pages/console/SocErrorDetail.jsx) | One reported error explained. | src/components/console/soc.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/console/Soc.jsx, src/pages/console/socModel.js, src/services/consoleApi.js, src/utils/format.js | src/App.jsx |
| [Troubleshooting.jsx](../../client/src/pages/console/Troubleshooting.jsx) | System health, diagnostics, error catalog, AI Doubts tabs. | src/components/console/soc.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/console/AiDoubtsControl.jsx, src/pages/console/socModel.js, src/services/consoleApi.js, src/utils/format.js | src/App.jsx |
| [socModel.js](../../client/src/pages/console/socModel.js) | Pure helpers for SOC screens (status tones, labels). | — | src/components/console/soc.jsx, src/pages/console/Soc.jsx, src/pages/console/SocErrorDetail.jsx, src/pages/console/Troubleshooting.jsx, tests/socModel.test.mjs |

## `src/pages/dev`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [DevOtpPortal.jsx](../../client/src/pages/dev/DevOtpPortal.jsx) | Development OTP viewer for admins (unlinked; server returns 404 in production). | src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/App.jsx |

## `src/pages/discussions`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [DiscussionDetail.jsx](../../client/src/pages/discussions/DiscussionDetail.jsx) | One discussion with live replies. | src/components/domain.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/services/socket.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |
| [Discussions.jsx](../../client/src/pages/discussions/Discussions.jsx) | Discussions list and new-thread form. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js, src/utils/useDebounced.js | src/App.jsx |

## `src/pages/events`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [EventDetail.jsx](../../client/src/pages/events/EventDetail.jsx) | One event: registration, attendance, participants. | src/components/domain.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/pages/events/EventForm.jsx, src/services/api.js, src/services/reports.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |
| [EventForm.jsx](../../client/src/pages/events/EventForm.jsx) | Create/edit event. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/clubs/ClubDetail.jsx, src/pages/events/EventDetail.jsx, src/pages/events/Events.jsx |
| [Events.jsx](../../client/src/pages/events/Events.jsx) | Events list. | src/components/domain.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/events/EventForm.jsx, src/services/api.js, src/utils/constants.js | src/App.jsx |

## `src/pages/gatepass`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [BindGroups.jsx](../../client/src/pages/gatepass/BindGroups.jsx) | Bulk ("Bind") gate-pass approval groups. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js | src/pages/gatepass/GatePass.jsx |
| [EmergencyGatePass.jsx](../../client/src/pages/gatepass/EmergencyGatePass.jsx) | Emergency gate-pass form and details. | src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/gatepass/GatePass.jsx, src/pages/gatepass/GatePassDetail.jsx, src/pages/gatepass/GatePassListModal.jsx |
| [GatePass.jsx](../../client/src/pages/gatepass/GatePass.jsx) | Gate-pass hub: request, review queues, QR codes, timelines. | src/components/FastGateScan.jsx, src/components/QrScannerModal.jsx, src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/gatepass/BindGroups.jsx, +9 more | src/App.jsx, src/pages/gatepass/GatePassDetail.jsx |
| [GatePassDetail.jsx](../../client/src/pages/gatepass/GatePassDetail.jsx) | One gate pass. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/gatepass/EmergencyGatePass.jsx, src/pages/gatepass/GatePass.jsx, src/services/api.js, +2 more | src/App.jsx |
| [GatePassListModal.jsx](../../client/src/pages/gatepass/GatePassListModal.jsx) | List modal of passes by stage. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/pages/gatepass/EmergencyGatePass.jsx, src/utils/constants.js, src/utils/format.js | src/pages/gatepass/GatePass.jsx |
| [GateVerify.jsx](../../client/src/pages/gatepass/GateVerify.jsx) | Security OUT / IN verification by code or QR. | src/components/FastGateScan.jsx, src/components/QrScannerModal.jsx, src/components/insights.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js, src/utils/gateQr.js | src/App.jsx |
| [MassOutpassModal.jsx](../../client/src/pages/gatepass/MassOutpassModal.jsx) | Mass out-pass creation. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/pages/gatepass/GatePass.jsx |
| [ParentVerification.jsx](../../client/src/pages/gatepass/ParentVerification.jsx) | Faculty parent-OTP verification step. | src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js, src/utils/parentMobile.js | src/pages/gatepass/GatePass.jsx |
| [ReturnStatus.jsx](../../client/src/pages/gatepass/ReturnStatus.jsx) | Student "return to campus" location check. | src/components/ui/primitives.jsx, src/services/api.js, src/utils/returnLocation.js | src/pages/gatepass/GatePass.jsx |

## `src/pages/hostel`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Hostel.jsx](../../client/src/pages/hostel/Hostel.jsx) | Hostel dashboard. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |

## `src/pages/legal`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AboutApp.jsx](../../client/src/pages/legal/AboutApp.jsx) | Public "About the App" page. | src/components/ui/primitives.jsx, src/pages/legal/LegalLayout.jsx, src/utils/legal.js | src/App.jsx |
| [LegalLayout.jsx](../../client/src/pages/legal/LegalLayout.jsx) | Frame for public legal pages. | src/components/layout/AppLayout.jsx, src/components/ui/primitives.jsx, src/features/uiSlice.js, src/utils/legal.js | src/pages/legal/AboutApp.jsx, src/pages/legal/PolicyPage.jsx |
| [PolicyPage.jsx](../../client/src/pages/legal/PolicyPage.jsx) | Shows the Terms or Privacy Policy text from the server. | src/components/Markdown.jsx, src/components/ui/primitives.jsx, src/pages/legal/LegalLayout.jsx, src/services/legal.js, src/utils/legal.js | src/App.jsx, src/pages/legal/RequiredTermsAcceptance.jsx |
| [RequiredTermsAcceptance.jsx](../../client/src/pages/legal/RequiredTermsAcceptance.jsx) | First-sign-in Terms acceptance screen (blocks the app). | src/components/layout/AppLayout.jsx, src/components/layout/useSignOut.js, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/legal/PolicyPage.jsx, src/services/legal.js, src/utils/format.js | src/App.jsx |

## `src/pages/lostfound`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [LostFound.jsx](../../client/src/pages/lostfound/LostFound.jsx) | Lost & found list and report form. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/format.js | src/App.jsx, src/pages/lostfound/LostFoundDetail.jsx |
| [LostFoundDetail.jsx](../../client/src/pages/lostfound/LostFoundDetail.jsx) | One lost/found item. | src/components/insights.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/pages/lostfound/LostFound.jsx, src/services/api.js, src/utils/format.js | src/App.jsx |

## `src/pages/materials`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [MaterialStatusModal.jsx](../../client/src/pages/materials/MaterialStatusModal.jsx) | Upload status of a class's subjects. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/materials/StudyMaterials.jsx |
| [StudyMaterials.jsx](../../client/src/pages/materials/StudyMaterials.jsx) | Study materials page with Assistant and AI Doubts tabs. | src/components/StudyAssistant.jsx, src/components/StudyDoubtsChat.jsx, src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/materials/MaterialStatusModal.jsx, src/pages/materials/UploadMaterialModal.jsx, src/services/api.js, +2 more | src/App.jsx |
| [UploadMaterialModal.jsx](../../client/src/pages/materials/UploadMaterialModal.jsx) | Upload/edit a study material. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/materials/StudyMaterials.jsx |

## `src/pages/people`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [People.jsx](../../client/src/pages/people/People.jsx) | People directory with server-decided filters. | src/components/DirectoryExportModal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, src/utils/format.js, src/utils/useDebounced.js | src/App.jsx |
| [Profile.jsx](../../client/src/pages/people/Profile.jsx) | Own or another user's profile. | src/components/domain.jsx, src/components/ui/MobileInput.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, +3 more | src/App.jsx |

## `src/pages/principal`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Promotions.jsx](../../client/src/pages/principal/Promotions.jsx) | Principal's year-end student promotions. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/App.jsx |

## `src/pages/settings`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [RequiredPasswordChange.jsx](../../client/src/pages/settings/RequiredPasswordChange.jsx) | Forced change of a temporary password (blocks the app). | src/components/layout/AppLayout.jsx, src/components/layout/useSignOut.js, src/pages/settings/Security.jsx | src/App.jsx |
| [Security.jsx](../../client/src/pages/settings/Security.jsx) | Account security: password, sessions, sign-in history. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/format.js, src/utils/password.js | src/App.jsx, src/pages/settings/RequiredPasswordChange.jsx |

## `src/pages/skillwallet`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [Certifications.jsx](../../client/src/pages/skillwallet/Certifications.jsx) | NPTEL certificates tab. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/skillWallet.js | src/pages/skillwallet/SkillWallet.jsx |
| [Gallery.jsx](../../client/src/pages/skillwallet/Gallery.jsx) | Innovation Gallery (college and public modes). | src/components/layout/AppLayout.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/constants.js | src/App.jsx, src/pages/skillwallet/GalleryDetail.jsx |
| [GalleryDetail.jsx](../../client/src/pages/skillwallet/GalleryDetail.jsx) | One gallery project (college and public modes). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/Gallery.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/skillWallet.js | src/App.jsx |
| [Invitations.jsx](../../client/src/pages/skillwallet/Invitations.jsx) | Project team invitations. | src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js | src/pages/skillwallet/SkillWallet.jsx |
| [Links.jsx](../../client/src/pages/skillwallet/Links.jsx) | Profile links tab. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/skillWallet.js | src/pages/skillwallet/SkillWallet.jsx |
| [Management.jsx](../../client/src/pages/skillwallet/Management.jsx) | Innovation Management (coordinators, Principal). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/constants.js, src/utils/format.js, src/utils/useDebounced.js | src/App.jsx |
| [Portfolio.jsx](../../client/src/pages/skillwallet/Portfolio.jsx) | Own or another student's portfolio. | src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js | src/App.jsx, src/pages/skillwallet/SkillWallet.jsx |
| [ProjectDetail.jsx](../../client/src/pages/skillwallet/ProjectDetail.jsx) | One Skill Wallet project. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/ProjectForm.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/skillWallet.js | src/App.jsx |
| [ProjectForm.jsx](../../client/src/pages/skillwallet/ProjectForm.jsx) | Create/edit project. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/skillWallet.js | src/pages/skillwallet/ProjectDetail.jsx, src/pages/skillwallet/SkillWallet.jsx |
| [ReviewWorkspace.jsx](../../client/src/pages/skillwallet/ReviewWorkspace.jsx) | Staff review/verification workspace and project review. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/useDebounced.js | src/App.jsx |
| [SkillWallet.jsx](../../client/src/pages/skillwallet/SkillWallet.jsx) | Student Skill Wallet with tabs. | src/components/ui/primitives.jsx, src/pages/skillwallet/Certifications.jsx, src/pages/skillwallet/Invitations.jsx, src/pages/skillwallet/Links.jsx, src/pages/skillwallet/Portfolio.jsx, src/pages/skillwallet/ProjectForm.jsx, src/pages/skillwallet/components.jsx, src/services/skillWallet.js | src/App.jsx |
| [components.jsx](../../client/src/pages/skillwallet/components.jsx) | Shared Skill Wallet badges, cards and safe links. | src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/skillWallet.js, src/utils/format.js, src/utils/skillWallet.js | src/pages/skillwallet/Certifications.jsx, src/pages/skillwallet/Gallery.jsx, src/pages/skillwallet/GalleryDetail.jsx, src/pages/skillwallet/Invitations.jsx, src/pages/skillwallet/Links.jsx, src/pages/skillwallet/Management.jsx, src/pages/skillwallet/Portfolio.jsx, src/pages/skillwallet/ProjectDetail.jsx, +3 more |

## `src/pages/sos`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [SOSAlerts.jsx](../../client/src/pages/sos/SOSAlerts.jsx) | SOS alert feed for responders. | src/components/insights.jsx, src/components/sos/SOSModal.jsx, src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/utils/constants.js, +1 more | src/App.jsx |

## `src/pages/timetable`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [EditTimetable.jsx](../../client/src/pages/timetable/EditTimetable.jsx) | HOD timetable editor. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/timetable/SlotModal.jsx, src/pages/timetable/TimetableGrid.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/timetable/Timetable.jsx |
| [ExamTimetable.jsx](../../client/src/pages/timetable/ExamTimetable.jsx) | Exam timetable (read; HOD/COE manage). | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/timetable/TimetableGrid.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/timetable/Timetable.jsx |
| [FacultyAvailability.jsx](../../client/src/pages/timetable/FacultyAvailability.jsx) | Free/busy faculty finder. | src/components/ui/primitives.jsx, src/features/authSlice.js, src/services/api.js, src/services/reports.js, src/utils/constants.js | src/pages/timetable/Timetable.jsx |
| [MasterTimetable.jsx](../../client/src/pages/timetable/MasterTimetable.jsx) | Master timetable grid editor. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/attendance/Holidays.jsx, src/pages/timetable/SlotModal.jsx, src/services/api.js, src/services/reports.js, src/utils/constants.js, +1 more | src/pages/timetable/Timetable.jsx |
| [MySchedule.jsx](../../client/src/pages/timetable/MySchedule.jsx) | Faculty weekly schedule. | src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js | src/pages/timetable/Timetable.jsx |
| [SlotModal.jsx](../../client/src/pages/timetable/SlotModal.jsx) | Add/edit one timetable period with clash detection. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/services/api.js, src/utils/constants.js, src/utils/format.js | src/pages/admin/AdminAcademics.jsx, src/pages/timetable/EditTimetable.jsx, src/pages/timetable/MasterTimetable.jsx, src/pages/timetable/Timetable.jsx |
| [Timetable.jsx](../../client/src/pages/timetable/Timetable.jsx) | Timetable dashboard with tabs and export. | src/components/ui/Modal.jsx, src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/attendance/Holidays.jsx, src/pages/attendance/StaffAttendance.jsx, src/pages/timetable/EditTimetable.jsx, src/pages/timetable/ExamTimetable.jsx, src/pages/timetable/FacultyAvailability.jsx, +8 more | src/App.jsx |
| [TimetableGrid.jsx](../../client/src/pages/timetable/TimetableGrid.jsx) | Timetable grid and slot cards. | src/components/ui/primitives.jsx, src/utils/constants.js, src/utils/format.js | src/pages/timetable/EditTimetable.jsx, src/pages/timetable/ExamTimetable.jsx, src/pages/timetable/Timetable.jsx |

## `src/pages/transport`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [BusMap.jsx](../../client/src/pages/transport/BusMap.jsx) | MapLibre live bus map. | src/pages/transport/busGeo.js, src/pages/transport/busMarker.js, src/pages/transport/myLocation.js | src/pages/transport/ShareLocation.jsx, src/pages/transport/Transport.jsx |
| [JourneyPanel.jsx](../../client/src/pages/transport/JourneyPanel.jsx) | Active trip journey (stops, recorded/predicted times). | src/components/ui/primitives.jsx, src/pages/transport/journeyFormat.js | src/pages/transport/ShareLocation.jsx, src/pages/transport/Transport.jsx |
| [RoutePlan.jsx](../../client/src/pages/transport/RoutePlan.jsx) | Route stops with distances and times. | src/components/ui/primitives.jsx, src/pages/transport/journeyFormat.js | src/pages/transport/Transport.jsx, src/pages/transport/TransportAdmin.jsx |
| [RoutePreviewMap.jsx](../../client/src/pages/transport/RoutePreviewMap.jsx) | MapLibre route preview in the route editor. | src/pages/transport/busGeo.js, src/pages/transport/coordPaste.js | src/pages/transport/TransportAdmin.jsx |
| [ShareLocation.jsx](../../client/src/pages/transport/ShareLocation.jsx) | Staff page that shares a bus's live location. | src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/transport/BusMap.jsx, src/pages/transport/JourneyPanel.jsx, src/pages/transport/busGeo.js, src/pages/transport/journeyFormat.js, src/pages/transport/shareSession.js, src/services/api.js, +2 more | src/App.jsx |
| [Transport.jsx](../../client/src/pages/transport/Transport.jsx) | Bus tracking page (live map, my bus). | src/components/ui/primitives.jsx, src/features/authSlice.js, src/pages/transport/BusMap.jsx, src/pages/transport/JourneyPanel.jsx, src/pages/transport/RoutePlan.jsx, src/pages/transport/busGeo.js, src/pages/transport/journeyFormat.js, src/pages/transport/myLocation.js, +2 more | src/App.jsx |
| [TransportAdmin.jsx](../../client/src/pages/transport/TransportAdmin.jsx) | Manage buses, routes, stops, riders. | src/components/ui/Modal.jsx, src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/transport/RoutePlan.jsx, src/pages/transport/RoutePreviewMap.jsx, src/pages/transport/busGeo.js, src/pages/transport/coordPaste.js, src/pages/transport/journeyFormat.js, +2 more | src/App.jsx |
| [TransportHistory.jsx](../../client/src/pages/transport/TransportHistory.jsx) | Journey history and reports. | src/components/ui/form.jsx, src/components/ui/primitives.jsx, src/pages/transport/journeyFormat.js, src/services/api.js, src/utils/format.js | src/App.jsx |
| [busGeo.js](../../client/src/pages/transport/busGeo.js) | Pure geo helpers for the bus map. | — | src/pages/transport/BusMap.jsx, src/pages/transport/RoutePreviewMap.jsx, src/pages/transport/ShareLocation.jsx, src/pages/transport/Transport.jsx, src/pages/transport/TransportAdmin.jsx, src/pages/transport/busMarker.js, src/pages/transport/myLocation.js, tests/busGeo.test.mjs, +1 more |
| [busMarker.js](../../client/src/pages/transport/busMarker.js) | Bus marker SVG element. | src/pages/transport/busGeo.js | src/pages/transport/BusMap.jsx |
| [coordPaste.js](../../client/src/pages/transport/coordPaste.js) | Parses pasted coordinates / map links. | — | src/pages/transport/RoutePreviewMap.jsx, src/pages/transport/TransportAdmin.jsx, tests/coordPaste.test.mjs |
| [journeyFormat.js](../../client/src/pages/transport/journeyFormat.js) | Campus-time and journey text formatting. | — | src/pages/transport/JourneyPanel.jsx, src/pages/transport/RoutePlan.jsx, src/pages/transport/ShareLocation.jsx, src/pages/transport/Transport.jsx, src/pages/transport/TransportAdmin.jsx, src/pages/transport/TransportHistory.jsx, tests/journeyFormat.test.mjs, tests/routePlanFormat.test.mjs |
| [myLocation.js](../../client/src/pages/transport/myLocation.js) | Viewer's own device location on the map. | src/pages/transport/busGeo.js, src/utils/returnLocation.js | src/pages/transport/BusMap.jsx, src/pages/transport/Transport.jsx, tests/myLocation.test.mjs |
| [shareSession.js](../../client/src/pages/transport/shareSession.js) | Pure live-location sharing session logic. | — | src/pages/transport/ShareLocation.jsx, tests/shareSession.test.mjs |

## `src/services`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [aiDoubtsAdminApi.js](../../client/src/services/aiDoubtsAdminApi.js) | Injected endpoints for IT-support control of the self-hosted AI Doubts model (`/console/ai-doubts`). | src/services/api.js | src/pages/console/AiDoubtsControl.jsx |
| [api.js](../../client/src/services/api.js) | The single RTK Query API (`/api` base): auth header, CSRF header, 401 refresh-and-retry, CSRF retry, policy/maintenance handling, SOC error reports; about 365 endpoints. | src/features/authSlice.js, src/features/uiSlice.js, src/services/csrfCookie.js, src/services/errorReporter.js, src/services/safeError.js, src/services/sessionSync.js | src/App.jsx, src/app/store.js, src/components/CalendarModal.jsx, src/components/CreateUserModal.jsx, src/components/DashboardHero.jsx, src/components/FastGateScan.jsx, src/components/ResetPasswordModal.jsx, src/components/StudyAssistant.jsx, +109 more |
| [consoleApi.js](../../client/src/services/consoleApi.js) | Injected endpoints for the IT-support console, SOC, troubleshooting, admin module policies (`/console/*`, `/account/modules`, `/admin/my-policies`). | src/services/api.js, src/services/safeError.js | src/App.jsx, src/components/CreateUserModal.jsx, src/components/UserPoliciesModal.jsx, src/components/console/Reauth.jsx, src/components/console/soc.jsx, src/components/layout/NotificationBell.jsx, src/components/layout/Sidebar.jsx, src/pages/Dashboard.jsx, +9 more |
| [csrfCookie.js](../../client/src/services/csrfCookie.js) | Reads the double-submit CSRF cookie (`__Host-cc_csrf` or `cc_csrf`) and detects the CSRF 403. | — | src/services/api.js, src/services/skillWallet.js, server/tests/csrf-legacy-cookie.test.js, server/tests/csrf-self-heal.test.js |
| [e2e.js](../../client/src/services/e2e.js) | End-to-end encrypted chat in the browser: device key in IndexedDB, decrypt hooks (`useDecrypted`, `textOf`). | src/app/store.js, src/services/api.js, src/services/e2eCrypto.js | src/components/layout/AppLayout.jsx, src/pages/chat/Chat.jsx |
| [e2eCrypto.js](../../client/src/services/e2eCrypto.js) | Pure WebCrypto primitives for chat E2E protocol v1 (shared byte-for-byte with mobile apps). | — | src/services/e2e.js, tests/e2eCrypto.test.mjs, server/tests/chat-e2e.test.js |
| [errorReporter.js](../../client/src/services/errorReporter.js) | Deduplicated, rate-capped client error reports to `POST /api/client-errors` (SOC). | — | src/components/ErrorBoundary.jsx, src/main.jsx, src/services/api.js, tests/auditFixesR1.test.mjs, tests/errorReporter.test.mjs |
| [idleTracker.js](../../client/src/services/idleTracker.js) | Pure idle-timer logic (injected clock): activity, report throttling, expiry. | — | src/components/layout/useIdleSession.js, tests/idleTracker.test.mjs |
| [legal.js](../../client/src/services/legal.js) | Injected endpoints: `getPolicy` (`/legal/policies/:id`) and `acceptTerms` (`/legal/accept`). | src/services/api.js | src/pages/legal/PolicyPage.jsx, src/pages/legal/RequiredTermsAcceptance.jsx |
| [loginCrypto.js](../../client/src/services/loginCrypto.js) | Encrypts the sign-in password with the server's RSA key from `/api/auth/login-key` (RSA-OAEP). | — | src/pages/auth/Login.jsx |
| [reports.js](../../client/src/services/reports.js) | Plain `fetch` downloads of server-generated CSV/PDF/Word files (attendance, achievements, users, timetable, event participants). | src/app/store.js, src/features/authSlice.js, src/services/api.js | src/components/DirectoryExportModal.jsx, src/pages/achievements/Achievements.jsx, src/pages/attendance/AttendanceReports.jsx, src/pages/attendance/StaffMonitoring.jsx, src/pages/events/EventDetail.jsx, src/pages/timetable/FacultyAvailability.jsx, src/pages/timetable/MasterTimetable.jsx, src/pages/timetable/Timetable.jsx |
| [safeError.js](../../client/src/services/safeError.js) | Strips backend internals (HTML, stacks, paths) from API error messages before the UI shows them. | — | src/services/api.js, src/services/consoleApi.js, src/utils/format.js, tests/safeError.test.mjs |
| [sessionSync.js](../../client/src/services/sessionSync.js) | Cross-tab BroadcastChannel (`vexon-session`) for activity/logout events; remembers "signed out for inactivity" in sessionStorage. | — | src/components/layout/useIdleSession.js, src/components/layout/useSignOut.js, src/pages/auth/Login.jsx, src/services/api.js |
| [skillWallet.js](../../client/src/services/skillWallet.js) | Injected Skill Wallet endpoints (`/skill-wallet/*`) and `useSkillWalletUpload` (XHR upload with progress). | src/features/authSlice.js, src/services/api.js, src/services/csrfCookie.js | src/components/layout/Sidebar.jsx, src/pages/skillwallet/Certifications.jsx, src/pages/skillwallet/Gallery.jsx, src/pages/skillwallet/GalleryDetail.jsx, src/pages/skillwallet/Invitations.jsx, src/pages/skillwallet/Links.jsx, src/pages/skillwallet/Management.jsx, src/pages/skillwallet/Portfolio.jsx, +5 more |
| [socket.js](../../client/src/services/socket.js) | Socket.IO client singleton + hooks `useSocketEvent`, `useSocketRoom`, `useSocketConnected`, `emit`, `emitWithAck`. | — | src/components/layout/AppLayout.jsx, src/components/layout/Topbar.jsx, src/components/layout/useIdleSession.js, src/components/layout/useSignOut.js, src/components/sos/SOSBroadcastPopup.jsx, src/pages/chat/Chat.jsx, src/pages/discussions/DiscussionDetail.jsx, src/pages/transport/ShareLocation.jsx, +1 more |
| [studyAssistant.js](../../client/src/services/studyAssistant.js) | Streams the JNN Study Assistant answer (SSE over `POST /api/ai/study-assistant/chat`). | src/app/store.js, src/features/authSlice.js, src/services/api.js | src/components/StudyAssistant.jsx |
| [studyDoubts.js](../../client/src/services/studyDoubts.js) | Client + module-level chat store for the self-hosted AI Doubts model (`/api/ai/study-doubts/*`). | src/app/store.js, src/features/authSlice.js, src/services/api.js | src/components/StudyDoubtsChat.jsx |

## `src/utils`

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [adminModules.js](../../client/src/utils/adminModules.js) | Maps paths to Admin dashboard modules; `routeAllowed`, `navItemAllowed` for policy-managed Admins. | — | src/App.jsx, src/components/console/ModuleCheckboxes.jsx, src/components/layout/NotificationBell.jsx, src/components/layout/navItems.js, src/pages/Dashboard.jsx, src/pages/console/Console.jsx, tests/adminPolicyCheckboxes.test.mjs |
| [constants.js](../../client/src/utils/constants.js) | Role lists and labels, role groups mirroring the server, departments, sections, category labels and styles. | — | src/App.jsx, src/components/CalendarModal.jsx, src/components/CreateUserModal.jsx, src/components/DirectoryExportModal.jsx, src/components/MiniCalendar.jsx, src/components/UserPoliciesModal.jsx, src/components/charts.jsx, src/components/console/DelegationEditor.jsx, +75 more |
| [delegation.js](../../client/src/utils/delegation.js) | Role-policy delegation helpers; `grantedPages()` = admin pages a staff account was granted. | — | src/App.jsx, src/components/CreateUserModal.jsx, src/components/UserPoliciesModal.jsx, src/components/console/DelegationEditor.jsx, src/components/layout/Sidebar.jsx, src/components/layout/navItems.js, src/pages/admin/AdminPoliciesTab.jsx, src/pages/admin/AdminUsers.jsx, +3 more |
| [format.js](../../client/src/utils/format.js) | Date/time formatting, `timeAgo`, `errMsg` (readable message from an RTK Query error). | src/services/safeError.js | src/components/CreateUserModal.jsx, src/components/DashboardHero.jsx, src/components/DirectoryExportModal.jsx, src/components/FastGateScan.jsx, src/components/MiniCalendar.jsx, src/components/ResetPasswordModal.jsx, src/components/UserPoliciesModal.jsx, src/components/console/soc.jsx, +107 more |
| [gateQr.js](../../client/src/utils/gateQr.js) | Gate-pass QR prefixes (`CCGP:`, `CCRT:`), scan checks and duplicate-scan gates. | — | src/components/FastGateScan.jsx, src/components/QrScannerModal.jsx, src/pages/gatepass/GatePass.jsx, src/pages/gatepass/GateVerify.jsx, tests/gateFastScan.test.mjs, gate-scanner/src/lib/payload.js |
| [holidays.js](../../client/src/utils/holidays.js) | Display helpers for holidays returned by `/holidays`. | src/utils/format.js | src/components/MiniCalendar.jsx, src/pages/attendance/AttendanceReports.jsx, src/pages/attendance/Holidays.jsx |
| [legal.js](../../client/src/utils/legal.js) | App name/version and legal paths (`/about`, `/terms`, `/privacy-policy`). | — | src/App.jsx, src/pages/legal/AboutApp.jsx, src/pages/legal/LegalLayout.jsx, src/pages/legal/PolicyPage.jsx, src/pages/people/Profile.jsx, tests/legal.test.mjs |
| [parentMobile.js](../../client/src/utils/parentMobile.js) | Indian mobile-number checks for the parent-OTP field. | — | src/pages/gatepass/ParentVerification.jsx, tests/parentMobile.test.mjs |
| [password.js](../../client/src/utils/password.js) | Password rule (mirror of the server) and password suggestion. | — | src/components/CreateUserModal.jsx, src/components/ResetPasswordModal.jsx, src/pages/alumni/AlumniClaim.jsx, src/pages/class/ClassStudents.jsx, src/pages/people/Profile.jsx, src/pages/settings/Security.jsx, tests/password.test.mjs |
| [returnLocation.js](../../client/src/utils/returnLocation.js) | Browser side of the gate-pass "return to campus" location reading. | — | src/pages/gatepass/ReturnStatus.jsx, src/pages/transport/myLocation.js, tests/returnLocation.test.mjs |
| [skillWallet.js](../../client/src/utils/skillWallet.js) | Skill Wallet form rules, status labels, image pre-checks. | — | src/pages/skillwallet/Certifications.jsx, src/pages/skillwallet/GalleryDetail.jsx, src/pages/skillwallet/Links.jsx, src/pages/skillwallet/ProjectDetail.jsx, src/pages/skillwallet/ProjectForm.jsx, src/pages/skillwallet/components.jsx, tests/skillWallet.test.mjs |
| [useDebounced.js](../../client/src/utils/useDebounced.js) | `useDebounced(value, ms)` hook for search boxes. | — | src/pages/admin/AdminUsers.jsx, src/pages/admin/AttendanceDashboard.jsx, src/pages/announcements/Announcements.jsx, src/pages/chat/Chat.jsx, src/pages/discussions/Discussions.jsx, src/pages/people/People.jsx, src/pages/skillwallet/Management.jsx, src/pages/skillwallet/ReviewWorkspace.jsx |

## `tests`

`tests/*.test.mjs` — 21 Node built-in test files (`node --test`). Each imports pure (React-free) modules from `src/` directly.

| File | What it tests (imports) |
|---|---|
| [adminPolicyCheckboxes.test.mjs](../../client/tests/adminPolicyCheckboxes.test.mjs) | src/components/layout/navItems.js, src/utils/adminModules.js, server/src/constants/adminModules.js, server/src/policies.js |
| [auditFixesR1.test.mjs](../../client/tests/auditFixesR1.test.mjs) | src/services/errorReporter.js, src/utils/format.js |
| [busGeo.test.mjs](../../client/tests/busGeo.test.mjs) | src/pages/transport/busGeo.js |
| [busRoute.test.mjs](../../client/tests/busRoute.test.mjs) | src/pages/transport/busGeo.js |
| [coordPaste.test.mjs](../../client/tests/coordPaste.test.mjs) | src/pages/transport/coordPaste.js |
| [delegation.test.mjs](../../client/tests/delegation.test.mjs) | src/utils/delegation.js |
| [e2eCrypto.test.mjs](../../client/tests/e2eCrypto.test.mjs) | src/services/e2eCrypto.js |
| [errorReporter.test.mjs](../../client/tests/errorReporter.test.mjs) | src/services/errorReporter.js |
| [gateFastScan.test.mjs](../../client/tests/gateFastScan.test.mjs) | src/utils/gateQr.js |
| [idleTracker.test.mjs](../../client/tests/idleTracker.test.mjs) | src/services/idleTracker.js |
| [journeyFormat.test.mjs](../../client/tests/journeyFormat.test.mjs) | src/pages/transport/journeyFormat.js |
| [legal.test.mjs](../../client/tests/legal.test.mjs) | src/utils/legal.js |
| [myLocation.test.mjs](../../client/tests/myLocation.test.mjs) | src/pages/transport/myLocation.js |
| [parentMobile.test.mjs](../../client/tests/parentMobile.test.mjs) | src/utils/parentMobile.js |
| [password.test.mjs](../../client/tests/password.test.mjs) | src/utils/password.js |
| [returnLocation.test.mjs](../../client/tests/returnLocation.test.mjs) | src/utils/returnLocation.js |
| [routePlanFormat.test.mjs](../../client/tests/routePlanFormat.test.mjs) | src/pages/transport/journeyFormat.js |
| [safeError.test.mjs](../../client/tests/safeError.test.mjs) | src/services/safeError.js |
| [shareSession.test.mjs](../../client/tests/shareSession.test.mjs) | src/pages/transport/shareSession.js |
| [skillWallet.test.mjs](../../client/tests/skillWallet.test.mjs) | src/utils/skillWallet.js |
| [socModel.test.mjs](../../client/tests/socModel.test.mjs) | src/pages/console/socModel.js |
