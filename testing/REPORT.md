# JNN Android app (mobile-kotlin) — test report

## Step 1 — Code check (Lint + detekt + ktlint)

Run from `mobile-kotlin/`:

```
.\gradlew.bat :app:lintDebug
.\gradlew.bat :app:detekt
.\gradlew.bat :app:ktlintCheck
```

Reports: `mobile-kotlin/app/build/reports/` (`lint-results-debug.html`, `detekt/`, `ktlint/`).
detekt and ktlint only report; they never fail the build.

| Tool   | Findings | Notes |
|--------|---------:|-------|
| Android Lint | 83 | 0 errors, all warnings |
| detekt | 849 | mostly complexity and style |
| ktlint | 7,263 | all formatting (spacing, line breaks, import order) |

### Fixed (items 1, 2, 4, 5)

When a screen is closed, Kotlin cancels its background work with a
`CancellationException`. Nine places caught that as a normal error, so they
could show a wrong "failed" message and leave the work half-finished. They now
let the cancellation pass through quietly:

| # | Place | What it does |
|---|-------|--------------|
| 1 | `screens/Achievements.kt` — photo upload | |
| 1 | `screens/Complaints.kt` — photo upload | |
| 1 | `screens/GatePass.kt` — document upload | |
| 1 | `screens/LostFound.kt` — photo upload | |
| 1 | `screens/Parity.kt` — document upload | |
| 2 | `screens/FastGateScan.kt` — sending a scan | see below |
| 4 | `screens/Achievements.kt` — congratulate | |
| 5 | `screens/Explore.kt` — Study Assistant question | |

Fast Gate Scan (item 2):

- **App:** it used to catch every `Throwable`, including `OutOfMemoryError`. It now
  catches only real errors (`Exception`) after letting cancellation through.
- **App:** when the result is unclear (no connection, timeout, server error, "too
  many requests" or the server still finishing), the row shows **"Checking with
  the server…"**. The same scan (same scanId) is asked again after 0, 1, 2, 4,
  8, 15 and 30 seconds (about a minute), so it is never recorded twice. If it is
  still unclear after that, the row turns amber: **"Could not confirm — check
  this student's gate pass before letting them pass."** The old "Not sent —
  scan again" message is gone. A clear refusal from the server (such as signed
  out or not allowed) is still shown as failed straight away.
- **Server** (`server/src/controllers/gateScannerController.js`): a new scan of the
  same student at the same gate in the same direction within **60 seconds** does
  not create a second record. The earlier record is returned as success with
  code `ALREADY_RECORDED` and "Already recorded at HH:MM — nothing was changed."
  New index on `GateScanEvent { student, outcome, createdAt }`.
  Tests: `server/tests/gate-scanner.test.js` (repeat within a minute, after a
  minute, exit → return → exit, different gate).

### Results after the fixes (29 Nov 2026)

- App version raised to **1.0.4 (versionCode 5)**.
- Android unit tests: **95 / 95 pass** (`.\gradlew.bat :app:testDebugUnitTest`).
- Debug and signed release builds succeed for both servers. Named copies are in `app-builds/`; the 1.0.3 files moved to `app-builds/old-v1.0.3/`.
- Server gate tests: `gate-scanner.test.js` 31 / 31; other gate test files 65 / 65.
- Full server suite: **1,221 / 1,247 pass**. None of the 26 failures is in code changed here:
  - **Sunday tests (17):** `attendance-od-leave`, `event-attendance-integration` and `defense-in-depth` L5.14 create a timetable slot for "today", and `sunday` is not an allowed day. They pass on weekdays.
  - **Sign-in tests (9):** in `audit-fixes-r1`, `console-network`, `defense-in-depth`, `login-lockout-per-network`, `security-qa-audit` and `soc`. The local `server/.env` has the Turnstile CAPTCHA keys set, which switches web sign-in to CAPTCHA mode (428). Rerun with `TURNSTILE_SITE_KEY=` and `TURNSTILE_SECRET=` cleared: all of them pass (97 / 98; the one left is the Sunday test L5.14).

## To do later

| # | Item | Notes |
|---|------|-------|
| — | Server tests that fail on Sundays (17) | Use a fixed weekday date in those tests. |
| — | Sign-in tests depend on `server/.env` CAPTCHA keys (9) | Make the tests clear `TURNSTILE_*` themselves so they don't depend on the local `.env`. |

| # | Item | Notes |
|---|------|-------|
| 3 | Outdated libraries | Update AndroidX / Compose / others one group at a time, then retest. Firebase BoM must stay on 34.x until Kotlin is 2.3+. |
| 6 | 101 overly complex functions (detekt `LongMethod`, `CyclomaticComplexMethod`, `NestedBlockDepth`) | Split the biggest screens into smaller composables. Refactor only, no feature changes. |
| 7 | Target SDK is not the newest | Raise `targetSdk` and check the behaviour changes for that Android version. |
| 8 | `AutoboxingStateCreation` (14) | Use `mutableIntStateOf` / `mutableLongStateOf` / `mutableFloatStateOf` instead of `mutableStateOf` for numbers. |
| 9 | Dead code | Unused `emoji` in `ui/Tabs.kt:344`; unused `r` in `core/Http.kt:102`. |
| 10 | `ModifierParameter` (10) | Make `modifier` the first optional parameter in those composables. |
| — | ktlint formatting (7,263) | Run `.\gradlew.bat :app:ktlintFormat` in its own commit (formatting only), then review the diff. |

## Next

Step 2 has not started yet.
