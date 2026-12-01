# File map — `mobile/` (Expo / React Native Android app)

Every tracked file in `mobile/` (122 files, from `git ls-files mobile`). Paths in the tables are relative to `mobile/`. For the full explanation see [09-mobile-expo.md](../09-mobile-expo.md).

Short names used in the "Uses" column: **ui** = `src/components/ui.js`, **api** = `src/services/api.js`, **auth** = `src/store/authSlice.js`, **theme** = `src/theme.js`, **format** = `src/utils/format.js`, **config** = `src/config.js`.

Route files under `src/app/` are not imported by other files. expo-router loads them by their path. Their "Used by" column says where the app navigates to them.

Not tracked (git-ignored, exist locally): `android/` (prebuild output), `.expo/`, `dist/`, `node_modules/`, `.env`.

## Root

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [package.json](../../mobile/package.json) | npm manifest `vexon-mobile`; entry `expo-router/entry`; scripts start/android/build:apk/test/lint/native:check | — | npm, Expo CLI, EAS |
| [package-lock.json](../../mobile/package-lock.json) | Locked dependency tree | — | npm |
| [app.config.js](../../mobile/app.config.js) | Expo config: name, package, permissions, plugins, cleartext rule, EAS project id from env | `assets/*` | Expo CLI, prebuild, EAS |
| [eas.json](../../mobile/eas.json) | EAS build profiles development / preview (APK) / production (AAB) with placeholder API URLs | — | `eas build` |
| [eslint.config.js](../../mobile/eslint.config.js) | ESLint flat config extending `eslint-config-expo` | — | `npm run lint` |
| [.env.example](../../mobile/.env.example) | Documents `EXPO_PUBLIC_API_URL` and `EAS_PROJECT_ID` | — | developers |
| [.gitignore](../../mobile/.gitignore) | Ignores node_modules, `.expo`, `dist`, `/android`, `/ios`, keystores, `.env` | — | git |
| [AGENTS.md](../../mobile/AGENTS.md) | Generic Expo instructions for AI coding agents | — | AI agents |
| [CLAUDE.md](../../mobile/CLAUDE.md) | One line: includes `AGENTS.md` | `AGENTS.md` | Claude Code |
| [.claude/settings.json](../../mobile/.claude/settings.json) | Enables the Expo Claude Code plugin | — | Claude Code |

## assets/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| assets/*.png — 6 files | `icon.png`, `splash-icon.png`, `favicon.png`, `android-icon-foreground.png`, `android-icon-background.png`, `android-icon-monochrome.png` | — | `app.config.js` |

## scripts/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [scripts/native-build-check.js](../../mobile/scripts/native-build-check.js) | `check` / `record` the Expo native fingerprint to know when the dev build must be rebuilt | `.expo/native-build-fingerprint.json` | `npm run native:check/record`, `run-android.bat` |

## tests/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [tests/dates.test.mjs](../../mobile/tests/dates.test.mjs) | Tests `dateKey`, `odLeaveCutoff` | `src/utils/dates.js` | `npm test` |
| [tests/events.test.mjs](../../mobile/tests/events.test.mjs) | Tests `eventDays`, `statusOnDay` | `src/utils/events.js` | `npm test` |
| [tests/gateQr.test.mjs](../../mobile/tests/gateQr.test.mjs) | Tests QR validation, scan gate, gate-code check | `src/utils/gateQr.js` | `npm test` |
| [tests/links.test.mjs](../../mobile/tests/links.test.mjs) | Tests notification link → route mapping | `src/utils/links.js` | `npm test` |

## src/ (top level)

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [src/config.js](../../mobile/src/config.js) | Backend URL selection (saved → env → Metro host), `checkServer`, `fetchWithTimeout`, `assetUrl` | — | api, session, socket, reports, `_layout.js`, `login.js`, ui, many screens |
| [src/theme.js](../../mobile/src/theme.js) | Design tokens + role/department/complaint/SOS/achievement constants | — | nearly every screen and component |

## src/store/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [src/store/index.js](../../mobile/src/store/index.js) | Redux store (auth + RTK Query) and AppState/online listeners | auth, api, `services/connection.js` | `app/_layout.js`, `services/reports.js` |
| [src/store/authSlice.js](../../mobile/src/store/authSlice.js) | Auth state `{user, accessToken, ready}`, actions, `selectUser` | — | store, api, reports, `_layout.js`, `login.js`, most screens |

## src/services/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [src/services/api.js](../../mobile/src/services/api.js) | RTK Query API (~200 endpoints), 401 refresh-and-replay, read retries, `errMsg` | config, auth, session, connection | store and almost all screens/components |
| [src/services/session.js](../../mobile/src/services/session.js) | Refresh token in SecureStore; single in-flight `refreshSession`; `mobileHeaders` | config | api, reports, `_layout.js`, `login.js`, `profile.js`, `settings/security.js` |
| [src/services/socket.js](../../mobile/src/services/socket.js) | One Socket.IO connection; `useSocketEvent`, `useSocketRoom`, `emit`, `emitWithAck` | config, connection | `_layout.js`, `(tabs)/chat.js`, `(tabs)/profile.js`, `chat/[id].js`, `discussions/[id].js` |
| [src/services/push.js](../../mobile/src/services/push.js) | Expo push token, foreground banner handler, tap listener, link mapping | `utils/native.js`, `utils/links.js` | `_layout.js`, `(tabs)/profile.js` |
| [src/services/connection.js](../../mobile/src/services/connection.js) | App-wide online flag + `useOnline` hook | — | api, socket, store, `_layout.js` |
| [src/services/reports.js](../../mobile/src/services/reports.js) | Download attendance-report PDF and open share sheet | config, store, auth, session | `components/AttendanceReports.js` |

## src/utils/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [src/utils/format.js](../../mobile/src/utils/format.js) | Date/time/name formatting helpers (date-fns) | — | most screens and components, `utils/chat.js` |
| [src/utils/dates.js](../../mobile/src/utils/dates.js) | `dateKey`, `odLeaveCutoff` (pure) | — | `achievements/new.js`, `gate-pass/new.js`, `holidays.js`, `od-leave.js`, `EventParticipants.js`, `utils/events.js`, tests |
| [src/utils/events.js](../../mobile/src/utils/events.js) | `eventDays`, `statusOnDay` (pure) | `utils/dates.js` | `EventParticipants.js`, tests |
| [src/utils/gateQr.js](../../mobile/src/utils/gateQr.js) | Gate QR prefixes, `scanProblem`, `createScanGate`, `isCompleteGateCode` (pure) | — | `gate-pass/index.js`, `GateVerify.js`, `QrScanner.js`, tests |
| [src/utils/links.js](../../mobile/src/utils/links.js) | `mobileRoute`: notification link → app route or null (pure) | — | `services/push.js`, `(tabs)/notifications.js`, tests |
| [src/utils/chat.js](../../mobile/src/utils/chat.js) | `describeConversation` (title, avatar, other member) | format | `(tabs)/chat.js`, `chat/[id].js` |
| [src/utils/native.js](../../mobile/src/utils/native.js) | `isExpoGo`, `hasNativeModule`, `UPDATE_APP_MESSAGE` | — | `services/push.js`, `QrScanner.js`, `ReturnToCampus.js` |

## src/components/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [ui.js](../../mobile/src/components/ui.js) | Design-system primitives (T, Screen, Header, Card, Button, Input, Badge, Avatar, PercentRing…) | config, theme | every screen and most components |
| [AnnouncementForm.js](../../mobile/src/components/AnnouncementForm.js) | Post-announcement modal; `canPostAnnouncements` (principal, hod) | ui, PickerField, FullImage, api, auth, theme | `announcements.js` |
| [AttachDocument.js](../../mobile/src/components/AttachDocument.js) | Pick photo and upload as supporting document | ui, api, theme | `gate-pass/new.js`, `od-leave.js` |
| [AttendanceReports.js](../../mobile/src/components/AttendanceReports.js) | Attendance report options, preview, PDF download | ui, DateField, Dropdown, HolidayCard, `services/reports.js`, api, auth, theme, format | `StaffAttendance.js` |
| [BindGroups.js](../../mobile/src/components/BindGroups.js) | Gate-pass bind groups (`BindPanel`, `BindButton`) and reviews | ui, ReasonSheet, api, auth, theme, format | `gate-pass/index.js` |
| [DateField.js](../../mobile/src/components/DateField.js) | Date input (native picker) | ui, theme | `achievements/new.js`, `gate-pass/new.js`, `holidays.js`, `od-leave.js`, `AttendanceReports.js`, `OurClassAttendance.js` |
| [DateTimeField.js](../../mobile/src/components/DateTimeField.js) | Date + time input | ui, theme, format | `gate-pass/mass.js`, `lost-found/new.js`, `EmergencyGatePass.js` |
| [Dropdown.js](../../mobile/src/components/Dropdown.js) | Compact dropdown menu | ui, theme | `AttendanceReports.js`, `StaffAttendance.js` |
| [EmergencyGatePass.js](../../mobile/src/components/EmergencyGatePass.js) | Emergency pass form, details, approved code, labels | ui, DateTimeField, PickerField, api, auth, theme, format, config | `gate-pass/[id].js`, `gate-pass/index.js`, `gate-pass/new.js`, `PassTimeline.js` |
| [EventParticipants.js](../../mobile/src/components/EventParticipants.js) | Event participants + per-day present/absent | ui, api, `utils/dates.js`, `utils/events.js`, format | `events/[id].js` |
| [FullImage.js](../../mobile/src/components/FullImage.js) | Image shown at its natural aspect ratio | config, theme | `achievements/[id].js`, `announcements.js`, `events/[id].js`, `AnnouncementForm.js` |
| [GateVerify.js](../../mobile/src/components/GateVerify.js) | Security IN/OUT screen: scan QR or type code, record exit/return | ui, QrScanner, `utils/gateQr.js`, api, theme, format | `gate-pass/in.js`, `gate-pass/out.js` |
| [HolidayCard.js](../../mobile/src/components/HolidayCard.js) | Holiday notice card; `holidaysOn`, `fmtHolidayDates` | ui, theme, format | `calendar.js`, `holidays.js`, `timetable.js`, `AttendanceReports.js`, `StaffAttendance.js` |
| [MarkdownText.js](../../mobile/src/components/MarkdownText.js) | Minimal Markdown renderer | theme | `StudyAssistant.js` |
| [OurClassAttendance.js](../../mobile/src/components/OurClassAttendance.js) | Class In-Charge attendance over a date range | ui, DateField, api, theme, format | `StaffAttendance.js` |
| [ParentVerification.js](../../mobile/src/components/ParentVerification.js) | Parent OTP request/verify for a gate pass | ui, api, theme, format | `gate-pass/index.js` |
| [PassQr.js](../../mobile/src/components/PassQr.js) | Shows the server-generated gate-pass QR image | ui, api, theme, format | `gate-pass/[id].js`, `gate-pass/index.js` |
| [PassTimeline.js](../../mobile/src/components/PassTimeline.js) | Gate-pass approval/status timeline | ui, EmergencyGatePass, theme, format | `gate-pass/[id].js`, `gate-pass/index.js` |
| [PickerField.js](../../mobile/src/components/PickerField.js) | Select-one field in a sheet | ui, theme | `gate-pass/new.js`, `holidays.js`, `od-leave.js`, `AnnouncementForm.js`, `EmergencyGatePass.js` |
| [QrScanner.js](../../mobile/src/components/QrScanner.js) | Camera QR scanner modal (expo-camera, guarded) | ui, `utils/native.js`, `utils/gateQr.js` | `gate-pass/index.js`, `GateVerify.js` |
| [ReasonSheet.js](../../mobile/src/components/ReasonSheet.js) | Bottom sheet asking for a reason | ui | `achievements/[id].js`, `gate-pass/index.js`, `od-leave.js`, `BindGroups.js` |
| [ReturnToCampus.js](../../mobile/src/components/ReturnToCampus.js) | Student return: location check or return QR | ui, api, theme, `utils/native.js` | `gate-pass/[id].js`, `gate-pass/index.js` |
| [StaffAttendance.js](../../mobile/src/components/StaffAttendance.js) | Staff attendance hub: mark class/faculty attendance, summaries | ui, api, auth, theme, OurClassAttendance, AttendanceReports, Dropdown, HolidayCard, format | `attendance.js` |
| [StudyAssistant.js](../../mobile/src/components/StudyAssistant.js) | JNN Study Assistant AI chat | api, config, theme, MarkdownText | `study-materials.js` |

## src/app/ (root routes)

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [_layout.js](../../mobile/src/app/_layout.js) | Root layout: Provider, fonts, session restore, offline launch, socket LIVE_TAGS, push, ErrorBoundary | store, auth, api, session, socket, push, theme, config, connection, ui | expo-router (entry) |
| [login.js](../../mobile/src/app/login.js) | Sign-in form and server-address setting | ui, api, session, auth, config, theme | `(app)/_layout.js` redirect |
| [+not-found.js](../../mobile/src/app/+not-found.js) | "Open this on the web" for unknown/web-only paths | ui | expo-router fallback |

## src/app/(app)/ and (tabs)/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [(app)/_layout.js](../../mobile/src/app/%28app%29/_layout.js) | Auth gate: redirect to `/login` when signed out | theme | expo-router |
| [(tabs)/_layout.js](../../mobile/src/app/%28app%29/%28tabs%29/_layout.js) | Bottom tabs with chat/notification badges | api, theme | expo-router |
| [(tabs)/index.js](../../mobile/src/app/%28app%29/%28tabs%29/index.js) | Home dashboard (student/staff, security, alumni variants) | ui, config, api, auth, theme, format | Home tab |
| [(tabs)/chat.js](../../mobile/src/app/%28app%29/%28tabs%29/chat.js) | Conversation list, live typing/presence | ui, api, socket, auth, theme, format, `utils/chat.js` | Chat tab |
| [(tabs)/campus.js](../../mobile/src/app/%28app%29/%28tabs%29/campus.js) | Role-filtered feature tile grid | ui, theme, auth | Campus tab |
| [(tabs)/notifications.js](../../mobile/src/app/%28app%29/%28tabs%29/notifications.js) | Notification list, mark read, open link | ui, api, theme, format, `utils/links.js` | Alerts tab |
| [(tabs)/profile.js](../../mobile/src/app/%28app%29/%28tabs%29/profile.js) | Profile edit, avatar, sign out | ui, api, session, socket, push, auth, config, theme, format | Profile tab |

## src/app/(app)/ feature routes

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [announcements.js](../../mobile/src/app/%28app%29/announcements.js) | Announcements list, post, pin, delete | ui, api, auth, theme, format, FullImage, AnnouncementForm | Campus tile |
| [attendance.js](../../mobile/src/app/%28app%29/attendance.js) | Student attendance + corrections; staff → StaffAttendance | StaffAttendance, ui, api, auth, theme, format | Campus tile, Home |
| [calendar.js](../../mobile/src/app/%28app%29/calendar.js) | Month calendar of events and holidays | ui, api, auth, HolidayCard, theme | Home calendar icon |
| [holidays.js](../../mobile/src/app/%28app%29/holidays.js) | Holidays; principal adds/deletes | ui, DateField, PickerField, HolidayCard, api, auth, theme, `utils/dates.js` | Campus tile |
| [hostel.js](../../mobile/src/app/%28app%29/hostel.js) | Hostel summary and students | ui, api, auth, theme, format | Campus tile (HOSTEL_ROLES) |
| [od-leave.js](../../mobile/src/app/%28app%29/od-leave.js) | OD & Leave apply and review | ui, DateField, PickerField, AttachDocument, ReasonSheet, api, config, auth, theme, `utils/dates.js`, format | Campus tile, notification links |
| [search.js](../../mobile/src/app/%28app%29/search.js) | Global search | ui, api, theme, format | Campus tile |
| [sos.js](../../mobile/src/app/%28app%29/sos.js) | Campus SOS raise / acknowledge / resolve | ui, api, auth, theme, format | Campus tile |
| [study-materials.js](../../mobile/src/app/%28app%29/study-materials.js) | Study materials + AI assistant | ui, StudyAssistant, api, auth, theme, config | Campus tile |
| [timetable.js](../../mobile/src/app/%28app%29/timetable.js) | Timetable, master timetable, faculty availability | ui, api, auth, theme, format, HolidayCard | Campus tile |
| [achievements/index.js](../../mobile/src/app/%28app%29/achievements/index.js) | Achievement feed | ui, api, config, auth, theme, format | Campus tile |
| [achievements/new.js](../../mobile/src/app/%28app%29/achievements/new.js) | Post achievement (principal, hod) | ui, DateField, api, config, auth, theme, `utils/dates.js`, format | achievements list |
| [achievements/[id].js](../../mobile/src/app/%28app%29/achievements/[id].js) | Achievement detail and actions | ui, FullImage, ReasonSheet, api, config, theme, format | achievements list |
| [admin/chat-requests.js](../../mobile/src/app/%28app%29/admin/chat-requests.js) | Review group-chat requests (admin, principal) | ui, api, auth, theme, format | Campus tile |
| [admin/create-user.js](../../mobile/src/app/%28app%29/admin/create-user.js) | Create login (admin) | ui, api, auth, theme, format | Campus tile |
| [alumni/index.js](../../mobile/src/app/%28app%29/alumni/index.js) | Alumni network hub (directory, jobs, events, chapters, mentorship) | ui, api, auth, theme, format | Campus tile, alumni Home |
| [alumni/[id].js](../../mobile/src/app/%28app%29/alumni/[id].js) | Alumni profile, mentorship request, verify/reject | ui, api, auth, theme, format | alumni hub |
| [alumni/admin/analytics.js](../../mobile/src/app/%28app%29/alumni/admin/analytics.js) | Alumni analytics | ui, api, theme | alumni hub (staff) |
| [alumni/admin/verification.js](../../mobile/src/app/%28app%29/alumni/admin/verification.js) | Alumni verification queue | ui, api, auth, theme, format | alumni hub (staff) |
| [alumni/chapters/[slug].js](../../mobile/src/app/%28app%29/alumni/chapters/[slug].js) | Chapter wall, posts, comments, likes | ui, api, auth, theme, format | alumni hub |
| [alumni/events/new.js](../../mobile/src/app/%28app%29/alumni/events/new.js) | Host alumni event | ui, api, theme | alumni hub |
| [alumni/events/[id].js](../../mobile/src/app/%28app%29/alumni/events/[id].js) | Alumni event RSVP, attendees, check-in | ui, api, auth, theme, format | alumni hub |
| [alumni/jobs/new.js](../../mobile/src/app/%28app%29/alumni/jobs/new.js) | Post job | ui, api, theme | alumni hub |
| [alumni/jobs/[id].js](../../mobile/src/app/%28app%29/alumni/jobs/[id].js) | Job detail, apply, manage applications | ui, api, auth, theme, format | alumni hub |
| [alumni/sessions/index.js](../../mobile/src/app/%28app%29/alumni/sessions/index.js) | Mentorship sessions list and actions | ui, api, auth, theme, format | alumni hub |
| [alumni/sessions/book.js](../../mobile/src/app/%28app%29/alumni/sessions/book.js) | Book a mentorship slot | ui, api, auth, theme, format | alumni hub |
| [chat/[id].js](../../mobile/src/app/%28app%29/chat/[id].js) | Conversation screen with live socket events | ui, api, socket, auth, theme, format, `utils/chat.js` | Chat tab, `people/[id].js`, notifications |
| [chat/new.js](../../mobile/src/app/%28app%29/chat/new.js) | New direct chat or group | ui, api, auth, theme, format | Chat tab |
| [class/students.js](../../mobile/src/app/%28app%29/class/students.js) | Class In-Charge student logins | ui, api, auth, theme, format | Campus tile (in-charge faculty) |
| [clubs/index.js](../../mobile/src/app/%28app%29/clubs/index.js) | Club list | ui, api, format | Campus tile |
| [clubs/[slug].js](../../mobile/src/app/%28app%29/clubs/[slug].js) | Club detail, join/leave | ui, api, auth, theme, format | clubs list |
| [complaints/index.js](../../mobile/src/app/%28app%29/complaints/index.js) | Complaints list / authority dashboard | ui, api, auth, theme, format | Campus tile |
| [complaints/new.js](../../mobile/src/app/%28app%29/complaints/new.js) | Register complaint | ui, api, theme | complaints list |
| [complaints/[id].js](../../mobile/src/app/%28app%29/complaints/[id].js) | Complaint detail and status actions | ui, api, config, auth, theme, format | complaints list, notifications |
| [discussions/index.js](../../mobile/src/app/%28app%29/discussions/index.js) | Discussion list | ui, api, theme, format | Campus tile |
| [discussions/new.js](../../mobile/src/app/%28app%29/discussions/new.js) | Start discussion | ui, api, format | discussions list |
| [discussions/[id].js](../../mobile/src/app/%28app%29/discussions/[id].js) | Thread with live replies and upvote | ui, api, socket, theme, format | discussions list |
| [events/index.js](../../mobile/src/app/%28app%29/events/index.js) | Event list | ui, api, config, theme | Campus tile |
| [events/[id].js](../../mobile/src/app/%28app%29/events/[id].js) | Event detail, registration, participants | ui, EventParticipants, api, FullImage, auth, theme, format | events list, calendar |
| [gate-pass/index.js](../../mobile/src/app/%28app%29/gate-pass/index.js) | Gate-pass hub for students, reviewers, security | ui, PassQr, PassTimeline, ParentVerification, ReturnToCampus, QrScanner, ReasonSheet, BindGroups, EmergencyGatePass, `utils/gateQr.js`, api, auth, theme, format | Campus tile, Home |
| [gate-pass/new.js](../../mobile/src/app/%28app%29/gate-pass/new.js) | Request pass / day-scholar outing / emergency | auth, ui, DateField, PickerField, AttachDocument, api, theme, EmergencyGatePass, `utils/dates.js` | gate-pass hub |
| [gate-pass/[id].js](../../mobile/src/app/%28app%29/gate-pass/[id].js) | Pass detail | ui, PassQr, PassTimeline, ReturnToCampus, EmergencyGatePass, api, auth, theme, format | gate-pass hub, notifications |
| [gate-pass/in.js](../../mobile/src/app/%28app%29/gate-pass/in.js) | Security return verification (`GateVerify direction="in"`) | GateVerify | security Home, gate-pass hub |
| [gate-pass/out.js](../../mobile/src/app/%28app%29/gate-pass/out.js) | Security exit verification (`GateVerify direction="out"`) | GateVerify | security Home |
| [gate-pass/mass.js](../../mobile/src/app/%28app%29/gate-pass/mass.js) | Institutional mass outpass (principal) | ui, DateTimeField, api, auth | gate-pass hub |
| [lost-found/index.js](../../mobile/src/app/%28app%29/lost-found/index.js) | Lost & found list | ui, api, config, theme, format | Campus tile |
| [lost-found/new.js](../../mobile/src/app/%28app%29/lost-found/new.js) | Report item with photo | ui, DateTimeField, api, theme, format | lost & found list |
| [lost-found/[id].js](../../mobile/src/app/%28app%29/lost-found/[id].js) | Item detail, matches, close | ui, api, config, theme, format | lost & found list |
| [people/[id].js](../../mobile/src/app/%28app%29/people/[id].js) | User profile with "Message" button | ui, api, auth, theme, format | `search.js` |
| [settings/security.js](../../mobile/src/app/%28app%29/settings/security.js) | Password, sessions, login history | ui, api, session, auth, theme, format | Campus tile |
