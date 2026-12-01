# File map — server core (`server/`)

Every tracked file under `server/` except `server/src/routes/`, `server/src/controllers/` (see the API chapter) and `server/ai/` (see the AI chapter).
Paths in the table are relative to `server/`; "Uses" and "Used by" paths are relative to `server/src/` unless they start with `scripts/` or `tests/`.
"Uses" lists local files only (npm packages are left out). Source of the connections: the project import graph.

Back to the chapter: [03-server.md](../03-server.md)


## server/ (root)

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [.env.example](../../server/.env.example) | Template of every server environment variable with comments (placeholders only). Copy to `.env`. | — | — |
| [package-lock.json](../../server/package-lock.json) | Locked dependency versions for `npm ci`. | — | — |
| [package.json](../../server/package.json) | Server npm manifest: scripts, Node 24 engine, dependencies. | — | — |

## server/scripts

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [check-fcm.mjs](../../server/scripts/check-fcm.mjs) | Checks the Firebase (FCM) push credentials end to end without a phone; optional real test push to a device token. | `config/env.js`, `services/fcm.js` | — |
| [create-console-account.mjs](../../server/scripts/create-console-account.mjs) | Creates or re-keys the IT support (`super_admin`) account from SUPER_ADMIN_* shell variables. The only way to create one. | `config/db.js`, `models/AuditLog.js`, `models/Session.js`, `models/User.js`, `services/securityAlerts.js` | — |
| [fix-break-periods.mjs](../../server/scripts/fix-break-periods.mjs) | Renumbers timetable periods so breaks do not take a period number. Dry run unless `--apply`. | `services/timetablePeriods.js` | — |
| [generateProfilesPdf.js](../../server/scripts/generateProfilesPdf.js) | Writes the profiles directory PDF (personal data) to a path outside the repo. | `services/profilesPdfService.js` | 1 test(s) |
| [migrate-academic-year.mjs](../../server/scripts/migrate-academic-year.mjs) | Backfills `academicYear` on timetable data and swaps indexes. Dry run unless `--apply`. | `constants.js`, `models/AttendanceSession.js`, `models/StudyMaterial.js`, `models/TimetableSlot.js`, `models/User.js` | — |
| [migrate-private-documents.mjs](../../server/scripts/migrate-private-documents.mjs) | Moves old public document uploads into private storage. Dry run unless `--apply`. | `config/env.js`, `models/Complaint.js`, `models/GatePass.js`, `models/ODLeaveRequest.js`, `models/StoredFile.js`, `services/privateDocuments.js`, `utils/storage.js` | — |
| [platform-mode.mjs](../../server/scripts/platform-mode.mjs) | Break-glass: show or reset the platform emergency mode from a shell; writes an audit record. | `config/db.js`, `models/AuditLog.js`, `models/PlatformState.js`, `services/securityAlerts.js` | — |
| [realtime-smoke.mjs](../../server/scripts/realtime-smoke.mjs) | Smoke test against a RUNNING server: a web user and a mobile user exchange chat over REST + Socket.io. | `utils/cipher.js` | — |
| [simulate-bus.mjs](../../server/scripts/simulate-bus.mjs) | Synthetic GPS tracker simulator for testing bus tracking; refuses in production. | — | — |

## server/src

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [app.js](../../server/src/app.js) | Builds the Express app: security headers, CORS, parsers, sanitizers, upload routes, /api pipeline, SPA static hosting, error handler. | `config/env.js`, `middleware/error.js`, `middleware/https.js`, `middleware/rateLimit.js`, `middleware/security.js`, `services/privateDocuments.js`, `services/soc/metrics.js`, `services/soc/monitors.js`, +3 more, 1 route file(s), 1 file(s) in server/ai | `server.js`, `services/soc/diagnostics/library.js`, 4 test(s) |
| [constants.js](../../server/src/constants.js) | Role lists and shared enums (roles, role groups, categories, transport constants, phone normalisation). | — | `scripts/migrate-academic-year.mjs`, `data/timetableData.js`, `middleware/auth.js`, `middleware/coeGuard.js`, `middleware/platform.js`, `models/Achievement.js`, +62 more, 35 controller(s), 4 route file(s), 1 file(s) in server/ai, 3 test(s) |
| [policies.js](../../server/src/policies.js) | Admin module policy catalogue, staff grants and delegation rules (who may do which admin action). | `constants.js`, `constants/adminModules.js` | `client/tests/adminPolicyCheckboxes.test.mjs`, `middleware/adminPolicy.js`, `services/adminPolicies.js`, `utils/peopleScope.js`, 5 controller(s), 1 route file(s), 1 test(s) |
| [server.js](../../server/src/server.js) | Process entry point: connects MongoDB, syncs legal/subjects/periods, builds the app, attaches Socket.io, starts background jobs, listens, handles shutdown. | `app.js`, `config/db.js`, `config/env.js`, `config/socket.js`, `services/attendanceTotals.js`, `services/fcm.js`, `services/gatePassCodeQueue.js`, `services/legal.js`, +14 more, 1 controller(s) | — |

## server/src/assets

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [pdf-logo.png](../../server/src/assets/pdf-logo.png) | College logo embedded in generated PDFs. | — | — |

## server/src/config

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [db.js](../../server/src/config/db.js) | MongoDB connection with retries, forced public DNS, and `syncIndexes()` for every model. | `config/env.js` | `scripts/create-console-account.mjs`, `scripts/platform-mode.mjs`, `seed/academic.js`, `seed/alumniUsers.js`, `seed/seed.js`, `server.js`, 2 test(s) |
| [env.js](../../server/src/config/env.js) | Loads `.env` (dotenv) and builds the typed `env` object with defaults; throws in production when required secrets are missing. | — | `scripts/check-fcm.mjs`, `scripts/migrate-private-documents.mjs`, `app.js`, `config/db.js`, `config/socket.js`, `middleware/auth.js`, +33 more, 12 controller(s), 1 route file(s), 1 file(s) in server/ai, 18 test(s) |
| [socket.js](../../server/src/config/socket.js) | Socket.io server: token auth on handshake, rooms (user/session/role/chat/bus/discussion), presence, emit helpers. | `config/env.js`, `middleware/auth.js`, `middleware/coeGuard.js`, `middleware/https.js`, `models/Bus.js`, `models/Conversation.js`, `models/Discussion.js`, `models/User.js`, +6 more | `middleware/realtime.js`, `server.js`, `services/attendanceLive.js`, `services/chatService.js`, `services/gatePassCodeQueue.js`, `services/transport/ingest.js`, +4 more, 20 controller(s), 2 test(s) |

## server/src/constants

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [adminModules.js](../../server/src/constants/adminModules.js) | The list of Admin dashboard modules (key, label, nav, API prefixes, policies) behind the IT support checkboxes. | — | `client/tests/adminPolicyCheckboxes.test.mjs`, `middleware/adminPolicy.js`, `policies.js`, 1 controller(s), 1 route file(s), 1 test(s) |

## server/src/data

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [aiDatasets.js](../../server/src/data/aiDatasets.js) | Reviewed catalogue of public datasets the Study Assistant may recommend. | — | `services/ai/sources/datasetSource.js` |
| [timetableData.js](../../server/src/data/timetableData.js) | Subject catalogue per department/semester; synced into `Subject` at start-up. | `constants.js` | `utils/syncSubjects.js` |

## server/src/legal

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [registry.js](../../server/src/legal/registry.js) | Registry of published Terms/Privacy versions; copied into `PolicyVersion` at start-up. | — | `models/PolicyAcceptance.js`, `models/PolicyVersion.js`, `models/User.js`, `services/legal.js`, 1 controller(s), 1 route file(s), 1 test(s) |

## server/src/legal/content

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [privacy-v1.md](../../server/src/legal/content/privacy-v1.md) | Privacy Policy text, version 1. | — | — |
| [privacy-v2.md](../../server/src/legal/content/privacy-v2.md) | Privacy Policy text, version 2. | — | — |
| [terms-management.md](../../server/src/legal/content/terms-management.md) | Terms for management (chairman and AO). | — | `legal/registry.js` |
| [terms-staff.md](../../server/src/legal/content/terms-staff.md) | Terms for staff (dean, principal, faculty, HOD, office, COE). | — | `legal/registry.js` |
| [terms-students.md](../../server/src/legal/content/terms-students.md) | Terms for students and every other role. | — | `legal/registry.js` |

## server/src/middleware

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [adminPolicy.js](../../server/src/middleware/adminPolicy.js) | `adminPolicyGuard` (deny-by-default for policy-managed admins) and `staffGrantGuard` (extra grants for staff). | `constants/adminModules.js`, `policies.js`, `utils/http.js`, `utils/securityLog.js` | 1 route file(s) |
| [auth.js](../../server/src/middleware/auth.js) | `authenticateAccessToken`, `protect`, `optionalUser`, `authorize(...roles)`. | `config/env.js`, `constants.js`, `models/Session.js`, `models/User.js`, `utils/consoleNetwork.js`, `utils/http.js`, `utils/securityLog.js`, `utils/sessionIdle.js` | `config/socket.js`, `middleware/platform.js`, 5 route file(s), 1 file(s) in server/ai |
| [coeGuard.js](../../server/src/middleware/coeGuard.js) | `confinedRoleGuard`: allow-lists for COE, Office, Transport and IT support roles. | `constants.js`, `utils/http.js` | `config/socket.js`, 1 route file(s) |
| [error.js](../../server/src/middleware/error.js) | `notFound`, `errorHandler` (maps errors to JSON, masks internals in prod), `captureRateLimited`. | `config/env.js`, `services/soc/capture.js`, `utils/http.js` | `app.js`, 4 test(s) |
| [gateScanner.js](../../server/src/middleware/gateScanner.js) | `gateDesktopScope`: a Gate Scanner session may reach only gate-scanner, /auth/me and legal routes. | `utils/http.js` | 1 route file(s) |
| [https.js](../../server/src/middleware/https.js) | HTTPS enforcement (`FORCE_HTTPS`), `trust proxy` hop count (`TRUST_PROXY`), secure check for raw sockets. | `config/env.js` | `app.js`, `config/socket.js`, `utils/consoleNetwork.js`, 1 test(s) |
| [platform.js](../../server/src/middleware/platform.js) | Maintenance/lockdown gates, first-sign-in Terms gate, password-change gate, Gate Scanner Terms gate, re-auth check. | `constants.js`, `middleware/auth.js`, `models/Session.js`, `services/legal.js`, `services/platformState.js`, `utils/http.js` | 2 route file(s), 1 file(s) in server/ai |
| [rateLimit.js](../../server/src/middleware/rateLimit.js) | All express-rate-limit limiters (global API, login, refresh, uploads, OTP, transport, AI, Skill Wallet, SOC...). | `config/env.js`, `services/turnstile.js`, `utils/tokens.js` | `app.js`, 5 route file(s), 1 file(s) in server/ai, 14 test(s) |
| [realtime.js](../../server/src/middleware/realtime.js) | After writes to announcements/events/clubs/discussions, broadcasts `<entity>:changed` over Socket.io. | `config/socket.js` | 1 route file(s) |
| [security.js](../../server/src/middleware/security.js) | CSRF double-submit cookie + Origin check, input hygiene (HPP, control chars, limit cap), log redaction. | `config/env.js`, `utils/http.js`, `utils/tokens.js` | `app.js`, 1 controller(s) |
| [validate.js](../../server/src/middleware/validate.js) | `validate` (express-validator result to 422) and `idParam(...)` Mongo id checks. | `utils/http.js` | 5 route file(s), 1 file(s) in server/ai |

## server/src/models

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [AIConversation.js](../../server/src/models/AIConversation.js) | Mongoose model `AIConversation` (collection `aiconversations`): One Study Assistant (Groq) conversation and its messages. | — | `services/ai/studyAssistantService.js` |
| [AIUsageLog.js](../../server/src/models/AIUsageLog.js) | Mongoose model `AIUsageLog` (collection `aiusagelogs`): Study Assistant usage analytics, no content (TTL 180 days). | — | `services/ai/studyAssistantService.js` |
| [Achievement.js](../../server/src/models/Achievement.js) | Mongoose model `Achievement` (collection `achievements`): Student achievement posted by Principal/HOD, with congratulations and hide requests. | `constants.js` | 3 controller(s) |
| [Activity.js](../../server/src/models/Activity.js) | Mongoose model `Activity` (collection `activities`): General activity/audit feed of user actions (TTL 180 days). | — | `seed/seed.js`, `utils/activity.js`, 3 controller(s) |
| [AlumniEvent.js](../../server/src/models/AlumniEvent.js) | Mongoose model `AlumniEvent` (collection `alumnievents`): Alumni network event (webinar/meetup) with approval status. | `constants.js` | `seed/alumniSeed.js`, `utils/alumniSchedulers.js`, 4 controller(s) |
| [AlumniEventRsvp.js](../../server/src/models/AlumniEventRsvp.js) | Mongoose model `AlumniEventRsvp` (collection `alumnieventrsvps`): One user RSVP / check-in for an alumni event. | `constants.js` | `seed/alumniSeed.js`, `utils/alumniSchedulers.js`, 3 controller(s) |
| [AlumniImportBatch.js](../../server/src/models/AlumniImportBatch.js) | Mongoose model `AlumniImportBatch` (collection `alumniimportbatches`): CSV import batch of alumni rows. | `constants.js` | `seed/alumniSeed.js`, 1 controller(s) |
| [AlumniInvite.js](../../server/src/models/AlumniInvite.js) | Mongoose model `AlumniInvite` (collection `alumniinvites`): Invite (hashed token) for an imported alumnus to claim an account. | `constants.js` | `seed/alumniSeed.js`, `utils/alumniSchedulers.js`, 1 controller(s) |
| [AlumniJob.js](../../server/src/models/AlumniJob.js) | Mongoose model `AlumniJob` (collection `alumnijobs`): Job/internship posted by an alumnus. | `constants.js` | `seed/alumniSeed.js`, `seed/alumniUsers.js`, `utils/alumniSchedulers.js`, 4 controller(s) |
| [AlumniProfile.js](../../server/src/models/AlumniProfile.js) | Mongoose model `AlumniProfile` (collection `alumniprofiles`): Alumni profile (company, mentorship availability, privacy). | `constants.js` | `seed/alumniSeed.js`, `seed/alumniUsers.js`, `utils/alumniPrivacy.js`, `utils/alumniSchedulers.js`, 8 controller(s) |
| [Announcement.js](../../server/src/models/Announcement.js) | Mongoose model `Announcement` (collection `announcements`): Announcement with audience targeting, attachments, pinning. | `constants.js` | `seed/seed.js`, 7 controller(s) |
| [AttendanceCorrectionRequest.js](../../server/src/models/AttendanceCorrectionRequest.js) | Mongoose model `AttendanceCorrectionRequest` (collection `attendancecorrectionrequests`): Student request to correct one attendance mark. | — | `seed/seed.js`, 1 controller(s) |
| [AttendanceFlow.js](../../server/src/models/AttendanceFlow.js) | Mongoose model `AttendanceFlow` (collection `attendanceflows`): Single document: period-wise or day-wise flow history. | — | `services/attendanceFlow.js` |
| [AttendanceRecord.js](../../server/src/models/AttendanceRecord.js) | Mongoose model `AttendanceRecord` (collection `attendancerecords`): One student, one period, one day: present/absent/OD etc.. | — | `seed/academic.js`, `seed/seed.js`, `services/attendanceFlow.js`, `services/attendanceReport.js`, `services/attendanceTotals.js`, `services/examAutoAttendance.js`, 7 controller(s) |
| [AttendanceSession.js](../../server/src/models/AttendanceSession.js) | Mongoose model `AttendanceSession` (collection `attendancesessions`): Frozen snapshot of one class meeting whose attendance was taken. | — | `scripts/migrate-academic-year.mjs`, `services/attendanceFlow.js`, `services/attendanceReport.js`, `services/attendanceSessions.js`, `services/examAutoAttendance.js`, `utils/academicScope.js`, 5 controller(s) |
| [AuditLog.js](../../server/src/models/AuditLog.js) | Mongoose model `AuditLog` (collection `auditlogs`): Protected audit trail of privileged (IT support) operations. | — | `scripts/create-console-account.mjs`, `scripts/platform-mode.mjs`, `services/soc/detections.js`, `utils/auditLog.js`, 1 controller(s), 1 route file(s) |
| [Bus.js](../../server/src/models/Bus.js) | Mongoose model `Bus` (collection `buses`): College bus, GPS source, tracking staff, last valid location. | `constants.js` | `config/socket.js`, `services/transport/access.js`, `services/transport/autoTrips.js`, `services/transport/ingest.js`, `services/transport/trips.js`, 2 controller(s) |
| [BusLocation.js](../../server/src/models/BusLocation.js) | Mongoose model `BusLocation` (collection `buslocations`): Accepted GPS fixes history (TTL, default 7 days). | `constants.js` | `services/transport/eta.js`, `services/transport/ingest.js`, 1 controller(s) |
| [BusRoute.js](../../server/src/models/BusRoute.js) | Mongoose model `BusRoute` (collection `busroutes`): Bus route: ordered stops, road geometry, return route. | — | `services/transport/autoTrips.js`, `services/transport/events.js`, `services/transport/stopEvents.js`, 1 controller(s) |
| [BusStopEvent.js](../../server/src/models/BusStopEvent.js) | Mongoose model `BusStopEvent` (collection `busstopevents`): Recorded stop arrivals/departures per trip (TTL ~365 days). | `constants.js` | `models/BusTrip.js`, `services/transport/stopEvents.js`, 1 controller(s) |
| [BusTrip.js](../../server/src/models/BusTrip.js) | Mongoose model `BusTrip` (collection `bustrips`): One run of a bus (phone or tracker), plan and progress. | `constants.js`, `models/BusStopEvent.js` | `services/soc/diagnostics/library.js`, `services/transport/autoTrips.js`, `services/transport/ingest.js`, `services/transport/stopEvents.js`, `services/transport/trips.js`, 2 controller(s) |
| [CertificationReview.js](../../server/src/models/CertificationReview.js) | Mongoose model `CertificationReview` (collection `certificationreviews`): Append-only verification history of an NPTEL certificate. | — | 1 controller(s) |
| [Chapter.js](../../server/src/models/Chapter.js) | Mongoose model `Chapter` (collection `chapters`): Alumni chapter (batch/department/city group). | `constants.js` | `seed/alumniSeed.js`, 4 controller(s) |
| [ChapterComment.js](../../server/src/models/ChapterComment.js) | Mongoose model `ChapterComment` (collection `chaptercomments`): Comment on a chapter post. | — | `seed/alumniSeed.js`, 1 controller(s) |
| [ChapterMember.js](../../server/src/models/ChapterMember.js) | Mongoose model `ChapterMember` (collection `chaptermembers`): Membership of a user in a chapter. | `constants.js` | `seed/alumniSeed.js`, 4 controller(s) |
| [ChapterPost.js](../../server/src/models/ChapterPost.js) | Mongoose model `ChapterPost` (collection `chapterposts`): Post inside an alumni chapter. | `constants.js` | `seed/alumniSeed.js`, 3 controller(s) |
| [ChatDevice.js](../../server/src/models/ChatDevice.js) | Mongoose model `ChatDevice` (collection `chatdevices`): A device public key for end-to-end encrypted chat. | — | `services/chatE2e.js` |
| [Club.js](../../server/src/models/Club.js) | Mongoose model `Club` (collection `clubs`): Student club with admins, members, join requests, advisor. | `constants.js` | `seed/seed.js`, `utils/visibility.js`, 9 controller(s) |
| [Complaint.js](../../server/src/models/Complaint.js) | Mongoose model `Complaint` (collection `complaints`): Grievance with escalation chain and status. | `constants.js` | `scripts/migrate-private-documents.mjs`, 1 controller(s) |
| [ComplaintHistory.js](../../server/src/models/ComplaintHistory.js) | Mongoose model `ComplaintHistory` (collection `complainthistories`): Timeline of actions on one complaint. | — | 1 controller(s) |
| [Conversation.js](../../server/src/models/Conversation.js) | Mongoose model `Conversation` (collection `conversations`): Chat conversation (private/group/class/club) with participants and unread counts. | `constants.js`, `models/Message.js` | `config/socket.js`, `seed/seed.js`, `services/chatService.js`, 3 controller(s) |
| [DeviceToken.js](../../server/src/models/DeviceToken.js) | Mongoose model `DeviceToken` (collection `devicetokens`): FCM push token of an Android device, tied to a session. | — | `services/pushService.js`, 2 controller(s) |
| [DiagnosticRun.js](../../server/src/models/DiagnosticRun.js) | Mongoose model `DiagnosticRun` (collection `diagnosticruns`): One SOC diagnostic test run and its result (TTL 180 days). | — | `services/soc/diagnostics/runner.js`, 1 controller(s), 1 route file(s) |
| [Discussion.js](../../server/src/models/Discussion.js) | Mongoose model `Discussion` (collection `discussions`): Public discussion thread with replies and upvotes. | `constants.js` | `config/socket.js`, `seed/seed.js`, 7 controller(s) |
| [ErrorEvent.js](../../server/src/models/ErrorEvent.js) | Mongoose model `ErrorEvent` (collection `errorevents`): SOC error grouped by fingerprint (TTL 90 days after last seen). | — | `services/soc/capture.js`, `services/soc/coverage.js`, `services/soc/detections.js`, `services/soc/diagnostics/library.js`, `services/soc/diagnostics/runner.js`, 1 controller(s), 1 route file(s) |
| [Event.js](../../server/src/models/Event.js) | Mongoose model `Event` (collection `events`): Campus event with registrations and coordinators. | `constants.js` | `seed/seed.js`, 10 controller(s) |
| [Exam.js](../../server/src/models/Exam.js) | Mongoose model `Exam` (collection `exams`): Exam timetable entry for a scope of departments/years/sections. | `constants.js` | `services/exams.js`, 1 controller(s) |
| [FacultyAttendance.js](../../server/src/models/FacultyAttendance.js) | Mongoose model `FacultyAttendance` (collection `facultyattendances`): One staff member per campus day attendance. | — | `services/facultyPresence.js`, `services/reminders.js`, 3 controller(s) |
| [FacultyEarlyExit.js](../../server/src/models/FacultyEarlyExit.js) | Mongoose model `FacultyEarlyExit` (collection `facultyearlyexits`): Faculty emergency early exit request and affected periods. | — | 2 controller(s) |
| [GatePass.js](../../server/src/models/GatePass.js) | Mongoose model `GatePass` (collection `gatepasses`): Student gate pass: approvals chain, OTP, codes, exit/return. | `constants.js` | `scripts/migrate-private-documents.mjs`, `seed/seed.js`, `services/gatePassCodeQueue.js`, `services/gatePassReturn.js`, 7 controller(s), 3 test(s) |
| [GatePassBindGroup.js](../../server/src/models/GatePassBindGroup.js) | Mongoose model `GatePassBindGroup` (collection `gatepassbindgroups`): Bulk (bind) approval group of gate passes for one class. | — | 1 controller(s) |
| [GateScanEvent.js](../../server/src/models/GateScanEvent.js) | Mongoose model `GateScanEvent` (collection `gatescanevents`): One Windows Gate Scanner scan attempt and outcome (TTL 1 year). | — | 1 controller(s), 1 route file(s) |
| [Holiday.js](../../server/src/models/Holiday.js) | Mongoose model `Holiday` (collection `holidays`): Declared holiday with hierarchical scope. | `constants.js` | `services/holidays.js`, 1 controller(s) |
| [Incident.js](../../server/src/models/Incident.js) | Mongoose model `Incident` (collection `incidents`): SOC incident grouping errors, security events and diagnostics. | — | 1 controller(s), 1 route file(s) |
| [InnovationProject.js](../../server/src/models/InnovationProject.js) | Mongoose model `InnovationProject` (collection `innovationprojects`): Skill Wallet project (team, visibility, review, publication). | `constants.js` | `services/skillWallet/assets.js`, `services/skillWallet/projects.js`, 5 controller(s) |
| [InnovationRecommendation.js](../../server/src/models/InnovationRecommendation.js) | Mongoose model `InnovationRecommendation` (collection `innovationrecommendations`): Reviewer recommendation of a project for funding/incubation. | `constants.js` | 2 controller(s) |
| [JobApplication.js](../../server/src/models/JobApplication.js) | Mongoose model `JobApplication` (collection `jobapplications`): Student application to an alumni job. | `constants.js` | `seed/alumniSeed.js`, `seed/alumniUsers.js`, 3 controller(s) |
| [LoginHistory.js](../../server/src/models/LoginHistory.js) | Mongoose model `LoginHistory` (collection `loginhistories`): Sign-in attempts per user (TTL 90 days). | — | `seed/seed.js`, `utils/loginSecurity.js`, 1 controller(s) |
| [LoginThrottle.js](../../server/src/models/LoginThrottle.js) | Mongoose model `LoginThrottle` (collection `loginthrottles`): Failed sign-in counters/locks shared by all instances (TTL). | — | `utils/loginSecurity.js` |
| [LostFoundItem.js](../../server/src/models/LostFoundItem.js) | Mongoose model `LostFoundItem` (collection `lostfounditems`): Lost or found item report and resolution. | — | `seed/seed.js`, 2 controller(s) |
| [MentorshipRequest.js](../../server/src/models/MentorshipRequest.js) | Mongoose model `MentorshipRequest` (collection `mentorshiprequests`): Student request for alumni mentorship. | `constants.js` | `seed/alumniSeed.js`, `seed/alumniUsers.js`, `utils/alumniPrivacy.js`, `utils/alumniSchedulers.js`, `utils/chatScope.js`, 4 controller(s) |
| [MentorshipSession.js](../../server/src/models/MentorshipSession.js) | Mongoose model `MentorshipSession` (collection `mentorshipsessions`): Scheduled mentorship session. | `constants.js` | `seed/alumniSeed.js`, `utils/alumniSchedulers.js`, 3 controller(s) |
| [MentorshipSlot.js](../../server/src/models/MentorshipSlot.js) | Mongoose model `MentorshipSlot` (collection `mentorshipslots`): Alumni open time slot for mentorship. | `constants.js` | `seed/alumniSeed.js`, `seed/alumniUsers.js`, 1 controller(s) |
| [Message.js](../../server/src/models/Message.js) | Mongoose model `Message` (collection `messages`): Chat message (encrypted body or E2E envelope), replies, read-by. | — | `models/Conversation.js`, `seed/seed.js`, `services/chatService.js`, 2 controller(s) |
| [Notification.js](../../server/src/models/Notification.js) | Mongoose model `Notification` (collection `notifications`): In-app notification per user with push delivery status (TTL 90 days). | `constants.js` | `seed/seed.js`, `services/pushService.js`, `utils/notify.js`, 3 controller(s) |
| [NptelCertification.js](../../server/src/models/NptelCertification.js) | Mongoose model `NptelCertification` (collection `nptelcertifications`): NPTEL certificate claimed by a student (hall ticket encrypted). | `constants.js` | `services/skillWallet/assets.js`, 3 controller(s) |
| [ODLeaveRequest.js](../../server/src/models/ODLeaveRequest.js) | Mongoose model `ODLeaveRequest` (collection `odleaverequests`): On-duty / leave request with faculty/HOD/principal reviews. | — | `scripts/migrate-private-documents.mjs`, 2 controller(s) |
| [OutpassOtp.js](../../server/src/models/OutpassOtp.js) | Mongoose model `OutpassOtp` (collection `outpassotps`): Parent OTP for a gate pass (hashed + sealed copy) (TTL 30 days). | — | `services/otp/otpService.js`, 2 route file(s) |
| [PeriodCover.js](../../server/src/models/PeriodCover.js) | Mongoose model `PeriodCover` (collection `periodcovers`): Substitute / cover arrangement for one period on one date. | — | `services/attendanceFlow.js`, `services/reminders.js`, 3 controller(s) |
| [PlatformState.js](../../server/src/models/PlatformState.js) | Mongoose model `PlatformState` (collection `platformstates`): Single document: platform emergency mode. | — | `scripts/platform-mode.mjs`, `services/platformState.js`, 1 route file(s) |
| [PolicyAcceptance.js](../../server/src/models/PolicyAcceptance.js) | Mongoose model `PolicyAcceptance` (collection `policyacceptances`): A user acceptance of one legal policy version. | `legal/registry.js` | `services/legal.js` |
| [PolicyVersion.js](../../server/src/models/PolicyVersion.js) | Mongoose model `PolicyVersion` (collection `policyversions`): One immutable published version of Terms/Privacy. | `legal/registry.js` | `services/legal.js` |
| [PrivateDocument.js](../../server/src/models/PrivateDocument.js) | Mongoose model `PrivateDocument` (collection `privatedocuments`): Metadata of a private document upload (owner, key). | — | `services/privateDocuments.js` |
| [PrivateFile.js](../../server/src/models/PrivateFile.js) | Mongoose model `PrivateFile` (collection `privatefiles`): Bytes of a private file kept in MongoDB. | — | `utils/privateStorage.js` |
| [ProfileLink.js](../../server/src/models/ProfileLink.js) | Mongoose model `ProfileLink` (collection `profilelinks`): Student external profile link (GitHub, LinkedIn...). | `constants.js` | 2 controller(s) |
| [ProjectInteraction.js](../../server/src/models/ProjectInteraction.js) | Four Innovation Gallery models in one file: `ProjectLike`, `ProjectComment`, `ProjectReport`, `ProjectContactRequest`. | `constants.js` | 2 controller(s) |
| [ProjectMilestone.js](../../server/src/models/ProjectMilestone.js) | Mongoose model `ProjectMilestone` (collection `projectmilestones`): Patent/startup/funding milestone claimed by a project team. | `constants.js` | 3 controller(s) |
| [ProjectPublicationEvent.js](../../server/src/models/ProjectPublicationEvent.js) | Mongoose model `ProjectPublicationEvent` (collection `projectpublicationevents`): Append-only consent/visibility history of a project. | `constants.js` | `services/skillWallet/projects.js`, 2 controller(s) |
| [ProjectReview.js](../../server/src/models/ProjectReview.js) | Mongoose model `ProjectReview` (collection `projectreviews`): Faculty rubric review of a project revision. | `constants.js` | 2 controller(s) |
| [ProjectRevision.js](../../server/src/models/ProjectRevision.js) | Mongoose model `ProjectRevision` (collection `projectrevisions`): Immutable content revision of a project. | — | 2 controller(s) |
| [PromotionBatch.js](../../server/src/models/PromotionBatch.js) | Mongoose model `PromotionBatch` (collection `promotionbatches`): Semester promotion run by the Principal (with undo). | — | 1 controller(s) |
| [Report.js](../../server/src/models/Report.js) | Mongoose model `Report` (collection `reports`): User report on content (moderation queue). | `constants.js` | `seed/seed.js`, `utils/moderation.js`, 2 controller(s) |
| [ReturnLocationCheck.js](../../server/src/models/ReturnLocationCheck.js) | Mongoose model `ReturnLocationCheck` (collection `returnlocationchecks`): Return-to-campus location check result (TTL 90 days). | — | 1 controller(s) |
| [SOSAlert.js](../../server/src/models/SOSAlert.js) | Mongoose model `SOSAlert` (collection `sosalerts`): Emergency SOS raised by a user. | `constants.js` | 1 controller(s) |
| [SecurityLog.js](../../server/src/models/SecurityLog.js) | Mongoose model `SecurityLog` (collection `securitylogs`): Security events shown in Security & Logs (TTL 1 year). | — | `services/soc/detections.js`, `services/soc/diagnostics/library.js`, `services/userRestore.js`, `utils/securityLog.js`, 3 controller(s), 2 route file(s) |
| [Session.js](../../server/src/models/Session.js) | Mongoose model `Session` (collection `sessions`): One signed-in device session (refresh jti, client, idle, revoke) (TTL). | — | `scripts/create-console-account.mjs`, `middleware/auth.js`, `middleware/platform.js`, `seed/seed.js`, `services/legal.js`, `services/pushService.js`, +2 more, 5 controller(s) |
| [SkillWalletAsset.js](../../server/src/models/SkillWalletAsset.js) | Mongoose model `SkillWalletAsset` (collection `skillwalletassets`): Privately stored Skill Wallet file metadata. | — | `services/skillWallet/assets.js`, 3 controller(s) |
| [SkillWalletConfig.js](../../server/src/models/SkillWalletConfig.js) | Mongoose model `SkillWalletConfig` (collection `skillwalletconfigs`): Single editable Skill Wallet configuration. | — | `services/skillWallet/config.js`, 1 controller(s) |
| [SkillWalletDesignation.js](../../server/src/models/SkillWalletDesignation.js) | Mongoose model `SkillWalletDesignation` (collection `skillwalletdesignations`): Skill Wallet capability granted to a staff member. | `constants.js` | `services/skillWallet/access.js`, 3 controller(s) |
| [SocMetric.js](../../server/src/models/SocMetric.js) | Mongoose model `SocMetric` (collection `socmetrics`): Hourly SOC counters (TTL 35 days). | — | `services/soc/metrics.js` |
| [StoredFile.js](../../server/src/models/StoredFile.js) | Mongoose model `StoredFile` (collection `storedfiles`): Uploaded public file kept in MongoDB (prod without Cloudinary). | — | `scripts/migrate-private-documents.mjs`, `services/orphanUploads.js`, `utils/storage.js` |
| [StudyMaterial.js](../../server/src/models/StudyMaterial.js) | Mongoose model `StudyMaterial` (collection `studymaterials`): Uploaded study material scoped to a class/subject. | `constants.js` | `scripts/migrate-academic-year.mjs`, `services/ai/pdfIndexer.js`, `services/ai/sources/studyMaterialSource.js`, 1 controller(s), 2 file(s) in server/ai |
| [StudyMaterialChunk.js](../../server/src/models/StudyMaterialChunk.js) | Mongoose model `StudyMaterialChunk` (collection `studymaterialchunks`): Text chunk of a study material for AI retrieval. | — | `services/ai/pdfIndexer.js`, `services/ai/sources/studyMaterialSource.js`, 1 file(s) in server/ai |
| [Subject.js](../../server/src/models/Subject.js) | Mongoose model `Subject` (collection `subjects`): Subject (course) per department/semester. | — | `seed/academic.js`, `seed/seed.js`, `services/attendanceReport.js`, `utils/syncSubjects.js`, 4 controller(s) |
| [TeamInvitation.js](../../server/src/models/TeamInvitation.js) | Mongoose model `TeamInvitation` (collection `teaminvitations`): Invitation to join a project team. | `constants.js` | 2 controller(s) |
| [TeamMembership.js](../../server/src/models/TeamMembership.js) | Mongoose model `TeamMembership` (collection `teammemberships`): Accepted membership of a project team. | — | `services/skillWallet/access.js`, `services/skillWallet/projects.js`, 3 controller(s) |
| [TimetableSlot.js](../../server/src/models/TimetableSlot.js) | Mongoose model `TimetableSlot` (collection `timetableslots`): Weekly timetable slot (class, day, period, subject, faculty). | `constants.js` | `scripts/migrate-academic-year.mjs`, `seed/academic.js`, `seed/seed.js`, `services/attendanceFlow.js`, `services/attendanceReport.js`, `services/exams.js`, +6 more, 9 controller(s) |
| [TrackerPing.js](../../server/src/models/TrackerPing.js) | Mongoose model `TrackerPing` (collection `trackerpings`): Last contact from each GPS tracker device. | — | 1 controller(s) |
| [TransportAssignment.js](../../server/src/models/TransportAssignment.js) | Mongoose model `TransportAssignment` (collection `transportassignments`): User route/bus/boarding stop assignment. | — | `services/transport/access.js`, `services/transport/events.js`, `services/transport/trips.js`, 1 controller(s) |
| [UploadQuota.js](../../server/src/models/UploadQuota.js) | Mongoose model `UploadQuota` (collection `uploadquotas`): Per-user per-day upload counter (TTL). | — | `utils/uploadQuota.js` |
| [User.js](../../server/src/models/User.js) | Mongoose model `User` (collection `users`): Every account: role, academic placement, policies, security and push fields. | `constants.js`, `legal/registry.js` | `scripts/create-console-account.mjs`, `scripts/migrate-academic-year.mjs`, `config/socket.js`, `middleware/auth.js`, `seed/academic.js`, `seed/alumniSeed.js`, +23 more, 44 controller(s), 1 file(s) in server/ai, 1 test(s) |

## server/src/seed

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [academic.js](../../server/src/seed/academic.js) | Demo academic data (sections, subjects, timetable, attendance). Development only. | `config/db.js`, `config/env.js`, `models/AttendanceRecord.js`, `models/Subject.js`, `models/TimetableSlot.js`, `models/User.js`, `utils/dates.js`, `utils/seedGuard.js` | `seed/seed.js` |
| [alumniSeed.js](../../server/src/seed/alumniSeed.js) | Demo alumni network data; clears alumni tables first. | `models/AlumniEvent.js`, `models/AlumniEventRsvp.js`, `models/AlumniImportBatch.js`, `models/AlumniInvite.js`, `models/AlumniJob.js`, `models/AlumniProfile.js`, `models/Chapter.js`, `models/ChapterComment.js`, +7 more | `seed/seed.js` |
| [alumniUsers.js](../../server/src/seed/alumniUsers.js) | Idempotent demo alumni logins (upsert only, never deletes). | `config/db.js`, `config/env.js`, `models/AlumniJob.js`, `models/AlumniProfile.js`, `models/JobApplication.js`, `models/MentorshipRequest.js`, `models/MentorshipSlot.js`, `models/User.js`, +1 more | — |
| [seed.js](../../server/src/seed/seed.js) | Main demo seeder. WIPES many collections then inserts demo data. Guarded by seedGuard. | `config/db.js`, `config/env.js`, `models/Activity.js`, `models/Announcement.js`, `models/AttendanceCorrectionRequest.js`, `models/AttendanceRecord.js`, `models/Club.js`, `models/Conversation.js`, +15 more | — |

## server/src/services

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [adminPolicies.js](../../server/src/services/adminPolicies.js) | Applies, validates and audits Admin module policies and delegation limits. | `models/User.js`, `policies.js`, `utils/auditLog.js`, `utils/http.js`, `utils/notify.js`, `utils/securityLog.js` | 2 controller(s), 1 route file(s) |
| [attendanceFlow.js](../../server/src/services/attendanceFlow.js) | Period-wise vs day-wise attendance flow chosen by the Principal; which flow applies on a date. | `constants.js`, `models/AttendanceFlow.js`, `models/AttendanceRecord.js`, `models/AttendanceSession.js`, `models/PeriodCover.js`, `models/TimetableSlot.js`, `models/User.js`, `services/attendanceSessions.js`, +5 more | 1 controller(s) |
| [attendanceLive.js](../../server/src/services/attendanceLive.js) | Emits live attendance-changed events to every screen showing a class. | `config/socket.js`, `constants.js`, `models/User.js`, `services/attendanceTotals.js`, `utils/dates.js` | 3 controller(s) |
| [attendanceReport.js](../../server/src/services/attendanceReport.js) | Builds authorized attendance reports (period/date/week/month/semester). | `config/env.js`, `constants.js`, `models/AttendanceRecord.js`, `models/AttendanceSession.js`, `models/Subject.js`, `models/TimetableSlot.js`, `models/User.js`, `services/holidays.js`, +4 more | 1 controller(s), 1 route file(s) |
| [attendanceReportPdf.js](../../server/src/services/attendanceReportPdf.js) | Renders an attendance report object to PDF. | `constants.js`, `utils/pdf.js` | 1 controller(s) |
| [attendanceSessions.js](../../server/src/services/attendanceSessions.js) | `ensureSession`: freezes a timetable slot into an `AttendanceSession` for a date. | `constants.js`, `models/AttendanceSession.js`, `models/User.js` | `services/attendanceFlow.js`, `services/examAutoAttendance.js`, 1 controller(s) |
| [attendanceTotals.js](../../server/src/services/attendanceTotals.js) | Cached per-student present/conducted totals for dashboards; warmed at start-up. | `models/AttendanceRecord.js`, `utils/dates.js` | `server.js`, `services/attendanceLive.js`, `services/reminders.js`, 2 controller(s) |
| [chatE2e.js](../../server/src/services/chatE2e.js) | End-to-end encrypted chat: device key registry and envelope checks. | `models/ChatDevice.js`, `utils/http.js` | 1 controller(s) |
| [chatService.js](../../server/src/services/chatService.js) | `markConversationRead` (read receipts, unread reset). | `config/socket.js`, `models/Conversation.js`, `models/Message.js` | `config/socket.js`, 1 controller(s) |
| [eventParticipantsPdf.js](../../server/src/services/eventParticipantsPdf.js) | Event participant list PDF. | `utils/pdf.js` | 1 controller(s) |
| [examAutoAttendance.js](../../server/src/services/examAutoAttendance.js) | Auto-marks exam-blocked periods Present when the post-exam period is marked. | `models/AttendanceRecord.js`, `models/AttendanceSession.js`, `services/attendanceSessions.js`, `services/exams.js`, `utils/permissions.js` | 1 controller(s) |
| [exams.js](../../server/src/services/exams.js) | Rules linking the exam timetable to class attendance (which periods an exam blocks). | `models/Exam.js`, `models/TimetableSlot.js`, `utils/dates.js` | `services/attendanceFlow.js`, `services/examAutoAttendance.js`, `services/reminders.js`, 4 controller(s) |
| [facultyAvailabilityPdf.js](../../server/src/services/facultyAvailabilityPdf.js) | Faculty availability PDF (landscape A4). | `utils/pdf.js` | 1 controller(s) |
| [facultyPresence.js](../../server/src/services/facultyPresence.js) | Marks a faculty member present when they take their first class of the day. | `models/FacultyAttendance.js`, `utils/clock.js`, `utils/dates.js`, `utils/permissions.js` | 1 controller(s) |
| [fcm.js](../../server/src/services/fcm.js) | Firebase Cloud Messaging HTTP v1 client (service-account JWT, send to token). | — | `scripts/check-fcm.mjs`, `server.js`, `services/pushService.js`, 1 test(s) |
| [gatePassCodeQueue.js](../../server/src/services/gatePassCodeQueue.js) | Background queue issuing gate codes + QR for bulk (bind-group) approvals. | `config/env.js`, `config/socket.js`, `models/GatePass.js`, `services/soc/monitors.js`, `utils/notify.js`, 1 controller(s) | `server.js`, 1 controller(s), 1 test(s) |
| [gatePassReturn.js](../../server/src/services/gatePassReturn.js) | Return-to-campus geofence check and return credentials. | `config/env.js`, `models/GatePass.js`, `models/TimetableSlot.js`, `models/User.js`, `services/otp/otpService.js`, `services/otp/providers/collegeSmsProvider.js`, `utils/academicScope.js`, `utils/geo.js`, +2 more | `services/soc/smsTest.js`, 2 controller(s), 1 test(s) |
| [holidays.js](../../server/src/services/holidays.js) | Decides whether a holiday applies to a class on a date. | `models/Holiday.js`, `utils/academicScope.js`, `utils/clock.js`, `utils/dates.js`, `utils/http.js` | `services/attendanceReport.js`, `services/reminders.js`, 4 controller(s) |
| [legal.js](../../server/src/services/legal.js) | Publishes registry versions to DB, tracks acceptance, Terms gates. | `legal/registry.js`, `models/PolicyAcceptance.js`, `models/PolicyVersion.js`, `models/Session.js`, `models/User.js`, `utils/http.js` | `middleware/platform.js`, `server.js`, 2 controller(s), 3 test(s) |
| [loginCrypto.js](../../server/src/services/loginCrypto.js) | RSA envelope for web sign-in passwords (`LOGIN_RSA_PRIVATE_KEY`), nonce replay protection. | `utils/http.js` | 1 route file(s), 1 test(s) |
| [masterTimetablePdf.js](../../server/src/services/masterTimetablePdf.js) | Master timetable PDF. | `utils/pdf.js` | 1 controller(s) |
| [orphanUploads.js](../../server/src/services/orphanUploads.js) | Hourly sweep deleting `StoredFile` uploads never attached within 24 h. | `models/StoredFile.js`, `utils/http.js` | `server.js`, 1 test(s) |
| [platformState.js](../../server/src/services/platformState.js) | Emergency-mode state machine (normal / maintenance / lockdown / recovery). | `constants.js`, `models/PlatformState.js`, `models/User.js` | `config/socket.js`, `middleware/platform.js`, `services/soc/diagnostics/library.js`, 2 controller(s), 1 route file(s), 2 test(s) |
| [privateDocuments.js](../../server/src/services/privateDocuments.js) | Private document storage, signed viewer-bound links, request reference checks, download handler. | `config/env.js`, `models/PrivateDocument.js`, `models/User.js`, `utils/http.js`, `utils/privateStorage.js` | `scripts/migrate-private-documents.mjs`, `app.js`, `services/ai/pdfIndexer.js`, `utils/storage.js`, 1 controller(s), 1 route file(s), 1 file(s) in server/ai, 1 test(s) |
| [profilesPdfService.js](../../server/src/services/profilesPdfService.js) | Profiles directory PDF generation and filters. | `models/User.js`, `utils/pdf.js` | `scripts/generateProfilesPdf.js`, 1 controller(s) |
| [pushService.js](../../server/src/services/pushService.js) | Push delivery to device tokens via FCM, retries of failed pushes. | `config/env.js`, `models/DeviceToken.js`, `models/Notification.js`, `models/Session.js`, `models/User.js`, `services/fcm.js` | `server.js`, `utils/notify.js`, 1 controller(s), 2 test(s) |
| [reminders.js](../../server/src/services/reminders.js) | Minute tick: next-period reminders, exam reminders, daily attendance digest (`DIGEST_TIME`). | `models/FacultyAttendance.js`, `models/PeriodCover.js`, `models/TimetableSlot.js`, `models/User.js`, `services/attendanceTotals.js`, `services/exams.js`, `services/holidays.js`, `services/soc/monitors.js`, +3 more | `server.js`, 1 test(s) |
| [securityAlerts.js](../../server/src/services/securityAlerts.js) | Security alert e-mails through Resend (`RESEND_API_KEY`). | `config/env.js`, `constants.js` | `scripts/create-console-account.mjs`, `scripts/platform-mode.mjs`, `utils/auditLog.js`, `utils/securityLog.js`, 2 test(s) |
| [timetableExport.js](../../server/src/services/timetableExport.js) | Weekly timetable as PDF or DOCX. | `utils/docx.js`, `utils/pdf.js` | 1 controller(s) |
| [timetablePeriods.js](../../server/src/services/timetablePeriods.js) | Period numbering rules; `normaliseBreakPeriods` at start-up. | `models/TimetableSlot.js`, `utils/http.js` | `scripts/fix-break-periods.mjs`, `server.js`, 1 controller(s), 1 test(s) |
| [turnstile.js](../../server/src/services/turnstile.js) | Cloudflare Turnstile CAPTCHA config and verification for web sign-in. | `config/env.js` | `app.js`, `middleware/rateLimit.js`, 1 controller(s) |
| [userRestore.js](../../server/src/services/userRestore.js) | Soft-deleted users: 15-day restore window and purge job. | `config/env.js`, `models/SecurityLog.js`, `models/User.js`, `utils/http.js`, `utils/securityLog.js` | `server.js`, 3 controller(s), 1 test(s) |

## server/src/services/ai

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [groqService.js](../../server/src/services/ai/groqService.js) | The one Groq API client for the Study Assistant (key from env, retries, timeouts). | `config/env.js` | `services/ai/studyAssistantService.js`, `services/soc/diagnostics/library.js`, 1 controller(s), 3 test(s) |
| [pdfIndexer.js](../../server/src/services/ai/pdfIndexer.js) | Extracts and chunks study-material text into `StudyMaterialChunk` (RAG index). | `models/StudyMaterial.js`, `models/StudyMaterialChunk.js`, `services/privateDocuments.js`, `utils/storage.js` | `services/ai/sources/studyMaterialSource.js`, 1 controller(s), 1 file(s) in server/ai, 1 test(s) |
| [prompts.js](../../server/src/services/ai/prompts.js) | Builds the Study Assistant system prompt and fenced retrieved context. | — | `services/ai/studyAssistantService.js`, 1 file(s) in server/ai, 1 test(s) |
| [studyAssistantService.js](../../server/src/services/ai/studyAssistantService.js) | Study Assistant orchestration: ask, list/get/delete conversations, usage logging. | `config/env.js`, `models/AIConversation.js`, `models/AIUsageLog.js`, `services/ai/groqService.js`, `services/ai/prompts.js`, `services/ai/sources/index.js`, `utils/http.js` | 1 controller(s) |

## server/src/services/ai/sources

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [datasetSource.js](../../server/src/services/ai/sources/datasetSource.js) | Retrieval source: approved dataset catalogue. | `data/aiDatasets.js` | `services/ai/sources/index.js` |
| [index.js](../../server/src/services/ai/sources/index.js) | Registry of retrieval sources; `gatherContext`. | `services/ai/sources/datasetSource.js`, `services/ai/sources/studyMaterialSource.js` | `services/ai/studyAssistantService.js`, 1 file(s) in server/ai |
| [studyMaterialSource.js](../../server/src/services/ai/sources/studyMaterialSource.js) | Retrieval source: study-material chunks the user may read. | `models/StudyMaterial.js`, `models/StudyMaterialChunk.js`, `services/ai/pdfIndexer.js`, `utils/studyMaterialScope.js` | `services/ai/sources/index.js` |

## server/src/services/otp

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [otpService.js](../../server/src/services/otp/otpService.js) | Parent OTP generation, hashing, sending, verification for gate passes. | `config/env.js`, `models/OutpassOtp.js`, `models/User.js`, `services/otp/providers/collegeSmsProvider.js`, `services/otp/providers/testOtpProvider.js`, `utils/http.js` | `services/gatePassReturn.js`, `services/soc/smsTest.js`, 2 controller(s), 1 test(s) |

## server/src/services/otp/providers

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [collegeSmsProvider.js](../../server/src/services/otp/providers/collegeSmsProvider.js) | College SMS vendor adapter (DLT templates, HTTPS API). | `config/env.js`, `utils/http.js` | `services/gatePassReturn.js`, `services/otp/otpService.js`, `services/soc/smsTest.js`, 4 test(s) |
| [testOtpProvider.js](../../server/src/services/otp/providers/testOtpProvider.js) | In-memory stand-in OTP provider while SMS is disabled. | — | `gate-scanner/tests/e2e/demo-server.mjs`, `services/otp/otpService.js`, 10 test(s) |

## server/src/services/skillWallet

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [access.js](../../server/src/services/skillWallet/access.js) | Skill Wallet authorization (actors, designations, coordinators). | `constants.js`, `models/SkillWalletDesignation.js`, `models/TeamMembership.js`, `utils/http.js` | `services/skillWallet/assets.js`, 8 controller(s), 1 route file(s) |
| [assets.js](../../server/src/services/skillWallet/assets.js) | Signed asset URLs, private asset storage, orphan asset sweep. | `config/env.js`, `models/InnovationProject.js`, `models/NptelCertification.js`, `models/SkillWalletAsset.js`, `services/skillWallet/access.js`, `utils/privateStorage.js` | `server.js`, `services/skillWallet/projects.js`, 5 controller(s), 1 test(s) |
| [config.js](../../server/src/services/skillWallet/config.js) | Default and editable Skill Wallet configuration (domains, institutions, rubric). | `models/SkillWalletConfig.js`, `utils/http.js` | `services/skillWallet/projects.js`, 5 controller(s) |
| [imagePipeline.js](../../server/src/services/skillWallet/imagePipeline.js) | Image sniffing and re-encoding to WebP with sharp. | `config/env.js`, `utils/http.js` | 3 controller(s), 1 test(s) |
| [notify.js](../../server/src/services/skillWallet/notify.js) | Generic Skill Wallet notifications. | `utils/notify.js` | 7 controller(s) |
| [projects.js](../../server/src/services/skillWallet/projects.js) | Server-side project validation and loading helpers. | `constants.js`, `models/InnovationProject.js`, `models/ProjectPublicationEvent.js`, `models/TeamMembership.js`, `services/skillWallet/assets.js`, `services/skillWallet/config.js`, `services/skillWallet/urls.js`, `utils/http.js` | 8 controller(s) |
| [urls.js](../../server/src/services/skillWallet/urls.js) | External link validation (https only, allowed hosts). | `utils/http.js` | `services/skillWallet/projects.js`, 1 controller(s) |

## server/src/services/soc

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [capture.js](../../server/src/services/soc/capture.js) | `captureError`: the only writer of `ErrorEvent` (redacted, deduplicated). | `models/ErrorEvent.js`, `services/soc/catalog.js`, `services/soc/metrics.js`, `services/soc/sanitize.js` | `middleware/error.js`, `services/soc/coverage.js`, `services/soc/detections.js`, `services/soc/diagnostics/library.js`, `services/soc/diagnostics/runner.js`, `services/soc/monitors.js`, 1 controller(s), 2 test(s) |
| [catalog.js](../../server/src/services/soc/catalog.js) | Catalogue of known error definitions and classification. | — | `services/soc/capture.js`, `services/soc/coverage.js`, `services/soc/explain.js`, 1 controller(s), 1 test(s) |
| [coverage.js](../../server/src/services/soc/coverage.js) | Measures SOC coverage of routes, definitions and tests. | `models/ErrorEvent.js`, `services/soc/capture.js`, `services/soc/catalog.js`, `services/soc/diagnostics/registry.js`, `services/soc/monitors.js`, 1 route file(s) | 1 controller(s) |
| [detections.js](../../server/src/services/soc/detections.js) | SOC overview and computed alerts from stored logs. | `models/AuditLog.js`, `models/ErrorEvent.js`, `models/SecurityLog.js`, `services/soc/capture.js`, `services/soc/metrics.js` | 1 controller(s), 1 route file(s) |
| [explain.js](../../server/src/services/soc/explain.js) | Builds the explanation page for one error. | `services/soc/catalog.js`, `services/soc/diagnostics/library.js`, `services/soc/diagnostics/registry.js` | 1 controller(s), 1 test(s) |
| [health.js](../../server/src/services/soc/health.js) | System health checks built from diagnostics (cached). | `services/soc/diagnostics/library.js`, `services/soc/diagnostics/registry.js`, `services/soc/monitors.js` | 1 controller(s), 1 test(s) |
| [metrics.js](../../server/src/services/soc/metrics.js) | In-process request counters flushed to `SocMetric` every minute. | `models/SocMetric.js` | `app.js`, `server.js`, `services/soc/capture.js`, `services/soc/detections.js`, `services/soc/diagnostics/library.js` |
| [monitors.js](../../server/src/services/soc/monitors.js) | Job heartbeats (`registerJob`/`runJob`), DB/socket/process monitors, `correlationId` middleware. | `services/soc/capture.js`, `services/soc/sanitize.js` | `app.js`, `config/socket.js`, `server.js`, `services/gatePassCodeQueue.js`, `services/reminders.js`, `services/soc/coverage.js`, +5 more |
| [sanitize.js](../../server/src/services/soc/sanitize.js) | Redaction of secrets and personal data before SOC storage. | `utils/securityLog.js` | `services/soc/capture.js`, `services/soc/diagnostics/runner.js`, `services/soc/monitors.js`, 1 controller(s), 2 test(s) |
| [smsTest.js](../../server/src/services/soc/smsTest.js) | IT support SMS/OTP vendor test. | `config/env.js`, `services/gatePassReturn.js`, `services/otp/otpService.js`, `services/otp/providers/collegeSmsProvider.js` | 1 controller(s) |

## server/src/services/soc/diagnostics

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [library.js](../../server/src/services/soc/diagnostics/library.js) | Read-only diagnostic tests. | `app.js`, `config/env.js`, `models/BusTrip.js`, `models/ErrorEvent.js`, `models/SecurityLog.js`, `models/Session.js`, `models/User.js`, `services/ai/groqService.js`, +6 more | `services/soc/diagnostics/runner.js`, `services/soc/explain.js`, `services/soc/health.js` |
| [registry.js](../../server/src/services/soc/diagnostics/registry.js) | Registry of allowed diagnostic tests. | — | `services/soc/coverage.js`, `services/soc/diagnostics/library.js`, `services/soc/diagnostics/runner.js`, `services/soc/explain.js`, `services/soc/health.js`, 1 controller(s), 1 test(s) |
| [runner.js](../../server/src/services/soc/diagnostics/runner.js) | Runs diagnostics with concurrency limits; stores `DiagnosticRun`. | `constants.js`, `models/DiagnosticRun.js`, `models/ErrorEvent.js`, `services/soc/capture.js`, `services/soc/diagnostics/library.js`, `services/soc/diagnostics/registry.js`, `services/soc/sanitize.js` | 1 controller(s) |

## server/src/services/transport

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [access.js](../../server/src/services/transport/access.js) | Who may see which bus (REST and socket rooms). | `constants.js`, `models/Bus.js`, `models/TransportAssignment.js`, `models/User.js`, `services/transport/config.js` | `config/socket.js`, 2 controller(s) |
| [autoTrips.js](../../server/src/services/transport/autoTrips.js) | Automatic start/stop of trips for GPS-tracker buses. | `models/Bus.js`, `models/BusRoute.js`, `models/BusTrip.js`, `services/transport/config.js`, `services/transport/geo.js`, `services/transport/stopEvents.js`, `services/transport/trips.js` | 1 controller(s) |
| [config.js](../../server/src/services/transport/config.js) | Bus-tracking settings from env (read on every call). | — | `app.js`, `services/transport/access.js`, `services/transport/autoTrips.js`, `services/transport/detour.js`, `services/transport/eta.js`, `services/transport/events.js`, +3 more, 2 controller(s), 2 test(s) |
| [detour.js](../../server/src/services/transport/detour.js) | Road path back to the route when a bus is off route (OSRM). | `services/transport/config.js`, `services/transport/geo.js`, `services/transport/routing.js` | 1 controller(s), 1 test(s) |
| [eta.js](../../server/src/services/transport/eta.js) | ETA along the route. | `models/BusLocation.js`, `services/transport/config.js`, `services/transport/geo.js` | `services/transport/events.js`, `services/transport/stopEvents.js`, 1 controller(s), 1 test(s) |
| [events.js](../../server/src/services/transport/events.js) | Bus events to notifications (approaching, arrived...). | `models/BusRoute.js`, `models/TransportAssignment.js`, `services/transport/config.js`, `services/transport/eta.js`, `services/transport/geo.js`, `utils/dates.js`, `utils/notify.js` | `services/transport/ingest.js`, 3 test(s) |
| [geo.js](../../server/src/services/transport/geo.js) | Pure geometry helpers (haversine, projection). | — | `services/transport/autoTrips.js`, `services/transport/detour.js`, `services/transport/eta.js`, `services/transport/events.js`, `services/transport/ingest.js`, `services/transport/journey.js`, +1 more, 1 controller(s), 1 test(s) |
| [ingest.js](../../server/src/services/transport/ingest.js) | The only way a GPS fix reaches the map: validate, store, broadcast. | `config/socket.js`, `models/Bus.js`, `models/BusLocation.js`, `models/BusTrip.js`, `services/transport/config.js`, `services/transport/events.js`, `services/transport/geo.js`, `services/transport/stopEvents.js` | 1 controller(s), 5 test(s) |
| [journey.js](../../server/src/services/transport/journey.js) | Pure journey/direction logic for stop tracking. | `services/transport/geo.js` | `services/transport/stopEvents.js`, 2 test(s) |
| [routing.js](../../server/src/services/transport/routing.js) | OSRM road geometry client with throttling. | `services/transport/geo.js` | `services/transport/detour.js`, 1 controller(s), 2 test(s) |
| [stopEvents.js](../../server/src/services/transport/stopEvents.js) | Authoritative stop arrival/departure state per trip. | `config/socket.js`, `models/BusRoute.js`, `models/BusStopEvent.js`, `models/BusTrip.js`, `services/transport/config.js`, `services/transport/eta.js`, `services/transport/journey.js`, `utils/dates.js`, +1 more | `services/transport/autoTrips.js`, `services/transport/ingest.js`, `services/transport/trips.js`, 2 controller(s), 1 test(s) |
| [trips.js](../../server/src/services/transport/trips.js) | Start/stop trips, authorization, and the trip sweeper job. | `config/socket.js`, `constants.js`, `models/Bus.js`, `models/BusTrip.js`, `models/TransportAssignment.js`, `models/User.js`, `services/soc/monitors.js`, `services/transport/config.js`, +4 more | `server.js`, `services/transport/autoTrips.js`, 2 controller(s), 1 test(s) |

## server/src/utils

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [academicScope.js](../../server/src/utils/academicScope.js) | Classes a faculty member teaches (from the timetable); class in-charge filters. | `constants.js`, `models/AttendanceSession.js`, `models/TimetableSlot.js`, `utils/http.js` | `services/attendanceFlow.js`, `services/attendanceReport.js`, `services/gatePassReturn.js`, `services/holidays.js`, `utils/chatScope.js`, `utils/peopleScope.js`, 10 controller(s) |
| [activity.js](../../server/src/utils/activity.js) | `logActivity` into `Activity` (never throws). | `models/Activity.js` | `utils/sessionIdle.js`, 37 controller(s) |
| [alumniPrivacy.js](../../server/src/utils/alumniPrivacy.js) | Redacts alumni-network party fields per viewer. | `constants.js`, `models/AlumniProfile.js`, `models/MentorshipRequest.js`, `utils/permissions.js` | 5 controller(s) |
| [alumniSchedulers.js](../../server/src/utils/alumniSchedulers.js) | Alumni background jobs (reminders, expiries, reconcile). | `models/AlumniEvent.js`, `models/AlumniEventRsvp.js`, `models/AlumniInvite.js`, `models/AlumniJob.js`, `models/AlumniProfile.js`, `models/MentorshipRequest.js`, `models/MentorshipSession.js`, `services/soc/monitors.js`, +1 more | `server.js` |
| [auditLog.js](../../server/src/utils/auditLog.js) | `logAudit` into protected `AuditLog`. | `models/AuditLog.js`, `services/securityAlerts.js`, `utils/securityLog.js` | `services/adminPolicies.js`, 8 controller(s), 1 route file(s), 3 file(s) in server/ai |
| [chatScope.js](../../server/src/utils/chatScope.js) | Who may chat with whom. | `constants.js`, `models/MentorshipRequest.js`, `models/User.js`, `utils/academicScope.js` | `config/socket.js`, `utils/peopleScope.js`, 2 controller(s) |
| [cipher.js](../../server/src/utils/cipher.js) | AES-256-GCM `seal`/`open` for chat text at rest (`CHAT_ENCRYPTION_KEY`). | `config/env.js` | `scripts/realtime-smoke.mjs`, 3 controller(s), 2 test(s) |
| [clock.js](../../server/src/utils/clock.js) | Replaceable server clock (tests override `clock.now`). | — | `services/attendanceFlow.js`, `services/attendanceReport.js`, `services/facultyPresence.js`, `services/holidays.js`, `services/reminders.js`, `utils/dates.js`, 8 controller(s), 18 test(s) |
| [consoleNetwork.js](../../server/src/utils/consoleNetwork.js) | Client IP + CIDR checks for `CONSOLE_ALLOWED_NETWORKS`. | `config/env.js`, `middleware/https.js` | `config/socket.js`, `middleware/auth.js`, 1 controller(s), 1 test(s) |
| [csv.js](../../server/src/utils/csv.js) | Safe CSV writer (formula-injection safe). | — | 4 controller(s), 1 test(s) |
| [dates.js](../../server/src/utils/dates.js) | Campus-day date helpers (class day = UTC midnight of campus date). | `config/env.js`, `utils/clock.js`, `utils/http.js` | `seed/academic.js`, `services/attendanceFlow.js`, `services/attendanceLive.js`, `services/attendanceReport.js`, `services/attendanceTotals.js`, `services/exams.js`, +5 more, 16 controller(s), 11 test(s) |
| [device.js](../../server/src/utils/device.js) | User-Agent parsing (browser, OS, device name). | `utils/tokens.js` | `utils/securityLog.js`, 1 controller(s) |
| [docx.js](../../server/src/utils/docx.js) | Tiny DOCX writer (no dependency). | — | `services/timetableExport.js` |
| [geo.js](../../server/src/utils/geo.js) | `distanceMeters` (haversine). | — | `services/gatePassReturn.js`, 1 test(s) |
| [http.js](../../server/src/utils/http.js) | `ApiError`, `asyncHandler`, pagination, regex escape, URL assertion. | — | `middleware/adminPolicy.js`, `middleware/auth.js`, `middleware/coeGuard.js`, `middleware/error.js`, `middleware/gateScanner.js`, `middleware/platform.js`, +30 more, 58 controller(s), 1 route file(s), 2 test(s) |
| [keepAlive.js](../../server/src/utils/keepAlive.js) | Self-ping on Render during daytime IST to avoid free-tier sleep. | — | `server.js`, 1 test(s) |
| [loginSecurity.js](../../server/src/utils/loginSecurity.js) | Progressive lockouts and per-network throttles (`LoginThrottle`). | `models/LoginHistory.js`, `models/LoginThrottle.js` | 4 controller(s), 2 test(s) |
| [mailer.js](../../server/src/utils/mailer.js) | Nodemailer SMTP sender (no-op when `SMTP_HOST` unset). | `config/env.js` | 2 controller(s) |
| [moderation.js](../../server/src/utils/moderation.js) | Blocked-word check and auto-flag. | `models/Report.js`, `utils/notify.js` | 1 controller(s) |
| [notify.js](../../server/src/utils/notify.js) | `notifyUsers`/`notifyRoles`: store Notification, emit socket `notification`, push. | `config/socket.js`, `constants.js`, `models/Notification.js`, `models/User.js`, `services/pushService.js` | `services/adminPolicies.js`, `services/gatePassCodeQueue.js`, `services/gatePassReturn.js`, `services/reminders.js`, `services/skillWallet/notify.js`, `services/transport/events.js`, +3 more, 27 controller(s), 1 test(s) |
| [passwordPolicy.js](../../server/src/utils/passwordPolicy.js) | Password strength rule. | — | 1 controller(s), 3 route file(s), 1 test(s) |
| [pdf.js](../../server/src/utils/pdf.js) | Tiny PDF 1.4 writer. | `utils/pngImage.js` | `services/attendanceReportPdf.js`, `services/eventParticipantsPdf.js`, `services/facultyAvailabilityPdf.js`, `services/masterTimetablePdf.js`, `services/profilesPdfService.js`, `services/timetableExport.js`, 4 controller(s) |
| [peopleScope.js](../../server/src/utils/peopleScope.js) | People directory visibility rules. | `constants.js`, `models/TimetableSlot.js`, `models/User.js`, `policies.js`, `utils/academicScope.js`, `utils/chatScope.js`, `utils/http.js` | 2 controller(s) |
| [permissions.js](../../server/src/utils/permissions.js) | Small permission helpers (moderator, club/event manager). | `constants.js` | `services/examAutoAttendance.js`, `services/facultyPresence.js`, `services/transport/trips.js`, `utils/alumniPrivacy.js`, 21 controller(s) |
| [pngImage.js](../../server/src/utils/pngImage.js) | Minimal PNG decoder for PDF logos. | — | `utils/pdf.js` |
| [privateStorage.js](../../server/src/utils/privateStorage.js) | Private object store (disk or DB via `PrivateFile`) for Skill Wallet and private documents. | `config/env.js`, `models/PrivateFile.js` | `server.js`, `services/privateDocuments.js`, `services/skillWallet/assets.js`, 1 controller(s), 2 test(s) |
| [securityLog.js](../../server/src/utils/securityLog.js) | `logSecurity` into `SecurityLog` (scrubbed, never throws). | `models/SecurityLog.js`, `services/securityAlerts.js`, `utils/device.js`, `utils/tokens.js` | `middleware/adminPolicy.js`, `middleware/auth.js`, `services/adminPolicies.js`, `services/soc/sanitize.js`, `services/userRestore.js`, `utils/auditLog.js`, +1 more, 8 controller(s) |
| [seedGuard.js](../../server/src/utils/seedGuard.js) | Refuses seeding in production / Atlas unless `ALLOW_SEED_IN_PROD` override. | — | `seed/academic.js`, `seed/alumniUsers.js`, `seed/seed.js`, 1 test(s) |
| [sessionIdle.js](../../server/src/utils/sessionIdle.js) | Web idle-session rule and the 30 s idle sweeper job. | `config/env.js`, `config/socket.js`, `models/Session.js`, `services/soc/monitors.js`, `utils/activity.js`, `utils/securityLog.js` | `middleware/auth.js`, `server.js`, 1 controller(s), 1 test(s) |
| [storage.js](../../server/src/utils/storage.js) | Multer upload config, file-type checks, persist to Cloudinary / StoredFile / disk / private. | `config/env.js`, `models/StoredFile.js`, `services/privateDocuments.js`, `utils/http.js` | `scripts/migrate-private-documents.mjs`, `app.js`, `services/ai/pdfIndexer.js`, `services/soc/diagnostics/library.js`, 2 controller(s), 2 route file(s), 5 test(s) |
| [studyMaterialScope.js](../../server/src/utils/studyMaterialScope.js) | Faculty teaching assignments and study-material read filters. | `models/TimetableSlot.js`, `utils/http.js` | `services/ai/sources/studyMaterialSource.js`, 1 controller(s), 2 file(s) in server/ai |
| [syncSubjects.js](../../server/src/utils/syncSubjects.js) | Inserts catalogue subjects missing from DB. | `data/timetableData.js`, `models/Subject.js` | `server.js`, 1 test(s) |
| [tokens.js](../../server/src/utils/tokens.js) | JWT sign/verify, refresh cookie, client type detection (`X-Client-Platform`). | `config/env.js` | `middleware/rateLimit.js`, `middleware/security.js`, `utils/device.js`, `utils/securityLog.js`, 3 controller(s), 1 test(s) |
| [transaction.js](../../server/src/utils/transaction.js) | `withTransaction` (falls back to no transaction on standalone mongod). | — | 4 controller(s) |
| [uploadQuota.js](../../server/src/utils/uploadQuota.js) | Per-user daily upload quota (`UploadQuota`). | `config/env.js`, `models/UploadQuota.js`, `utils/http.js` | 1 controller(s) |
| [visibility.js](../../server/src/utils/visibility.js) | Announcement audience visibility filters. | `constants.js`, `models/Club.js`, `models/User.js` | 3 controller(s) |

## server/tests

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [announcement-fixtures.js](../../server/tests/announcement-fixtures.js) | Fixtures for announcement tests. | 1 test(s) | 2 test(s) |
| [helpers.js](../../server/tests/helpers.js) | Test harness: real server on a random port, throw-away `*_test` DB, user/login/socket helpers. | `app.js`, `config/db.js`, `config/socket.js`, `models/User.js` | `gate-scanner/tests/e2e/demo-server.mjs`, 122 test(s) |
| [skill-wallet-fixtures.js](../../server/tests/skill-wallet-fixtures.js) | Fixtures for Skill Wallet tests. | — | 4 test(s) |

## server/uploads

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [.gitkeep](../../server/uploads/.gitkeep) | Keeps the empty local `uploads/` folder in git (public images in development). | — | — |

## server/tests

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [tests/*.test.js](../../server/tests) | 133 integration test files (Node built-in test runner), mostly one per feature or security fix. Each imports `helpers.js` and starts a real server against a throw-away `*_test` database. | `tests/helpers.js`, the server source | `npm test` |

Test files (name without `.test.js`):

`academic-authorization`, `academic-scope`, `academic`, `accounts-security-logs`, `achievements`, `admin-delegation`, `admin-delete-policy`, `admin-login-restrictions`, `admin-policy-checkboxes`, `alumni-flows`, `alumni-security`, `announcement-audience`, `announcement-tampering`, `attendance-day-wise`, `attendance-monitor`, `attendance-od-leave`, `attendance-realtime`, `attendance-reports`, `attendance-timetable`, `audit-fixes-r1`, `auth`, `campus`, `capability-consistency`, `chat-direct-group`, `chat-e2e`, `chat-edit-message`, `chat-group-admin-scope`, `chat-groups`, `chat-old-keys`, `chat-scope`, `chat`, `class-in-charge-students`, `class-in-charge`, `college-wide-roles`, `complaints`, `console-network`, `console-rbac`, `console`, `csrf-legacy-cookie`, `csrf-self-heal`, `data-roundtrip`, `day-scholar-outing-hard`, `day-scholar-outing`, `db-connect-retry`, `defense-in-depth`, `emergency-gate-pass`, `error-disclosure`, `event-attendance-integration`, `events-management`, `exam-timetable`, `faculty-availability`, `faculty-class-cards`, `faculty-cover`, `first-sign-in-terms`, `first-year-hod`, `force-https`, `fuzz-regressions`, `gate-card-popups-and-mass-outpass`, `gate-dashboard-roles`, `gate-exit-campus-day`, `gate-qr-scan`, `gate-scanner`, `gatepass-bind`, `gatepass-return`, `hod-dashboard-cards`, `holidays`, `hostel`, `idle-session`, `input-hardening`, `keep-alive`, `legal-policies`, `local-ai-features`, `local-ai-instructions`, `local-ai-reference`, `local-ai-route`, `local-ai-stop`, `local-ai`, `login-captcha`, `login-lockout-per-network`, `mobile-parity`, `notifications-push`, `od-leave-scope`, `otp-failed-send-cooldown`, `otp-send-error-message`, `outpass-otp`, `parent-otp-alternate-mobile`, `password-policy`, `people`, `principal-reject-approved`, `private-documents`, `profiles-export`, `promotions`, `refresh-rate-limit`, `role-assignments`, `roles`, `security-alerts`, `security-audit-skill-wallet`, `security-audit`, `security-qa-audit`, `security-student-lists`, `skill-wallet-invitations`, `skill-wallet-nptel`, `skill-wallet-projects`, `sms-insecure-http-optin`, `sms-test`, `soc`, `sos-hardening`, `sos`, `staff-attendance-policies`, `staff-policies`, `student-mobile-rules`, `student-people`, `study-assistant`, `study-materials-filters`, `study-materials`, `timetable-edit-periods`, `timetable-export`, `timetable-faculty-busy`, `timetable-master`, `timetable-roles`, `transport-auto-trips`, `transport-detour`, `transport-journey`, `transport-route-stats`, `transport-routing`, `transport-sharing`, `transport-tracker-test`, `transport`, `user-creation-policies`, `user-restore-alumni`, `user-restore-staff`, `user-restore`, `user-title`
