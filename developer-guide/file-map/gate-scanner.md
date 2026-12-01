# File map: `gate-scanner/`

Every tracked file in [`gate-scanner/`](../../gate-scanner/). Paths in the "Uses" and "Used by" columns are relative to `gate-scanner/`. See the chapter [10-gate-scanner.md](../10-gate-scanner.md) for how the parts fit together.

## Root

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [.gitignore](../../gate-scanner/.gitignore) | Ignores `node_modules/`, `dist/`, `release/` | — | git |
| [README.md](../../gate-scanner/README.md) | Short how-to (install, test, dev, dist) and folder table | — | developers |
| [package.json](../../gate-scanner/package.json) | Name, version, scripts, devDependencies, `gateScanner.productionApiUrl`, electron-builder `build` config | — | npm, electron-builder, `electron/config.cjs` (reads `gateScanner.productionApiUrl`) |
| [package-lock.json](../../gate-scanner/package-lock.json) | Locked dependency versions | — | npm |
| [index.html](../../gate-scanner/index.html) | Page shell with strict CSP (`connect-src 'none'`), mounts `#root` | `src/main.jsx` | Vite build → `dist/index.html` loaded by `electron/main.cjs` |
| [vite.config.js](../../gate-scanner/vite.config.js) | Vite config: relative base, React plugin, dedupe React, drop console in production, output `dist/` | — | `npm run dev/dist/build:renderer` |
| [tailwind.config.js](../../gate-scanner/tailwind.config.js) | Tailwind 3 theme: CSS-variable colours, indigo primary, fonts, `darkMode: 'class'` | — | PostCSS / `src/styles.css` |
| [postcss.config.js](../../gate-scanner/postcss.config.js) | Enables Tailwind and Autoprefixer | — | Vite |

## build/

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [build/icon.ico](../../gate-scanner/build/icon.ico) | Windows app/installer icon | — | `package.json` `build.win.icon`, `electron/main.cjs` window icon |
| [build/icon.png](../../gate-scanner/build/icon.png) | PNG version of the icon | — | electron-builder build resources (not referenced directly in code) |

## electron/ (main process, Node)

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [electron/main.cjs](../../gate-scanner/electron/main.cjs) | App start, single instance, secure window, permission handlers (serial only), all IPC handlers, start-with-Windows | `electron/config.cjs`, `electron/credentialStore.cjs`, `electron/apiClient.cjs`, `electron/diagnosticsLog.cjs`, `electron/queries.cjs`, `electron/preload.cjs` (as preload), `dist/index.html` | `package.json` `main`; `tests/e2e/driver.cjs` |
| [electron/preload.cjs](../../gate-scanner/electron/preload.cjs) | Exposes the fixed `window.gate` API over IPC (invoke + event channels) | — | `electron/main.cjs` (`webPreferences.preload`); all of `src/` via `window.gate` |
| [electron/apiClient.cjs](../../gate-scanner/electron/apiClient.cjs) | HTTPS client: `x-client-platform: gate-desktop`, in-memory access token, single-flight refresh, retries, error classification, login/logout/restore/health | — (receives credential store by injection) | `electron/main.cjs`; `tests/main-process.test.cjs` |
| [electron/config.cjs](../../gate-scanner/electron/config.cjs) | API base URL resolution (dev env, ProgramData override, built-in), settings store and sanitiser, device name | `package.json` | `electron/main.cjs`; `tests/main-process.test.cjs` |
| [electron/credentialStore.cjs](../../gate-scanner/electron/credentialStore.cjs) | Saves/loads the refresh token in `credentials.dat`, encrypted with Electron `safeStorage` (DPAPI) | — | `electron/main.cjs`; `tests/main-process.test.cjs` |
| [electron/diagnosticsLog.cjs](../../gate-scanner/electron/diagnosticsLog.cjs) | Sanitised diagnostics trail in memory (300) and `logs/gate-scanner.log` (1 MB rotation) | — | `electron/main.cjs`; `tests/main-process.test.cjs` |
| [electron/queries.cjs](../../gate-scanner/electron/queries.cjs) | Builds whitelisted history/attempts query strings | — | `electron/main.cjs`; `tests/main-process.test.cjs` |

## src/ (renderer, React)

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [src/main.jsx](../../gate-scanner/src/main.jsx) | React root: font, styles, theme, `ErrorBoundary` + `App` | `src/App.jsx`, `src/lib/theme.js`, `src/ErrorBoundary.jsx`, `src/styles.css` | `index.html` |
| [src/App.jsx](../../gate-scanner/src/App.jsx) | Boot/sign-in phase machine, shell (sidebar, status bar, clock, theme switch, guard switch), serial port chooser dialog | `src/lib/theme.js`, `src/hooks/useConnection.js`, `src/hooks/useScanner.jsx`, `src/lib/explain.js`, `src/ui.jsx`, `src/pages/Login.jsx`, `src/pages/Terms.jsx`, `src/pages/Dashboard.jsx`, `src/pages/ScannerPage.jsx`, `src/pages/History.jsx`, `src/pages/Diagnostics.jsx` | `src/main.jsx` |
| [src/ErrorBoundary.jsx](../../gate-scanner/src/ErrorBoundary.jsx) | Catches render errors, logs `ui_error`, offers reload | — | `src/main.jsx` |
| [src/ui.jsx](../../gate-scanner/src/ui.jsx) | Shared UI pieces (`Button`, `Card`, `Badge`, `StatusDot`, `Stat`, `Spinner`, `Initials`) and formatters (`fmtTime`, `fmtDateTime`, `studentLine`) | — | `src/App.jsx`, `src/hooks/useScanner.jsx`, all `src/pages/*` |
| [src/styles.css](../../gate-scanner/src/styles.css) | Tailwind layers, light/dark CSS variables, component classes (`btn`, `card`, `nav-link` …) | — | `src/main.jsx` |

## src/hooks/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [src/hooks/useConnection.js](../../gate-scanner/src/hooks/useConnection.js) | Server reachability polling via `gate.diag.health()` (15 s online / 5 s offline) | — | `src/App.jsx` |
| [src/hooks/useScanner.jsx](../../gate-scanner/src/hooks/useScanner.jsx) | `ScannerProvider`/`useScanner`: HID and serial input → scan queue → server; status, sounds, test mode | `src/lib/hidWedge.js`, `src/lib/scanQueue.js`, `src/lib/serialReader.js`, `src/lib/payload.js`, `src/lib/explain.js`, `src/lib/sound.js`, `src/ui.jsx` | `src/App.jsx`, `src/pages/ScannerPage.jsx`, `src/pages/Dashboard.jsx`, `src/pages/Diagnostics.jsx` |

## src/lib/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [src/lib/explain.js](../../gate-scanner/src/lib/explain.js) | Guard-facing text for error kinds (`PROBLEMS`), server scan codes (`SCAN_CODES`), input problems; `explainJob` | — | `src/App.jsx`, `src/hooks/useScanner.jsx`, all pages except Terms; `tests/scan-queue.test.mjs` |
| [src/lib/hidWedge.js](../../gate-scanner/src/lib/hidWedge.js) | Keyboard-wedge parser: timing-based scan detection, terminators, stall check; `isEditableTarget` | — | `src/hooks/useScanner.jsx`; `tests/scanner-input.test.mjs` |
| [src/lib/payload.js](../../gate-scanner/src/lib/payload.js) | Detects exit/return QR by prefix, FNV-1a fingerprint key, masked label | `../client/src/utils/gateQr.js` (outside this folder) | `src/lib/scanQueue.js`, `src/hooks/useScanner.jsx`; `tests/scanner-input.test.mjs` |
| [src/lib/scanId.js](../../gate-scanner/src/lib/scanId.js) | Generates a UUID v4 per scan | — | `src/lib/scanQueue.js`; `tests/scanner-input.test.mjs` |
| [src/lib/scanQueue.js](../../gate-scanner/src/lib/scanQueue.js) | Scan queue: dedupe (2.5 s), max 8 parallel, per-credential order, uncertain settling, offline refusal | `src/lib/scanId.js`, `src/lib/payload.js` | `src/hooks/useScanner.jsx`; `tests/scan-queue.test.mjs` |
| [src/lib/serialFraming.js](../../gate-scanner/src/lib/serialFraming.js) | Splits serial byte chunks into lines (CR/LF), max 256 chars | — | `src/lib/serialReader.js`; `tests/scanner-input.test.mjs` |
| [src/lib/serialReader.js](../../gate-scanner/src/lib/serialReader.js) | Web Serial port choose/reconnect/open/read/close with state callbacks | `src/lib/serialFraming.js` | `src/hooks/useScanner.jsx`, `src/pages/Diagnostics.jsx` |
| [src/lib/sound.js](../../gate-scanner/src/lib/sound.js) | Success/warning/error beeps with Web Audio | — | `src/hooks/useScanner.jsx` |
| [src/lib/theme.js](../../gate-scanner/src/lib/theme.js) | Light/Dark/System theme read/save (`gate.theme` in localStorage) and apply | — | `src/main.jsx`, `src/App.jsx`; `tests/theme.test.mjs` |

## src/pages/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [src/pages/Login.jsx](../../gate-scanner/src/pages/Login.jsx) | Security sign-in form (`gate.auth.login`) | `src/lib/explain.js`, `src/ui.jsx` | `src/App.jsx` |
| [src/pages/Terms.jsx](../../gate-scanner/src/pages/Terms.jsx) | Shows and accepts the Terms (`gate.api.terms`, `gate.api.acceptTerms`) | `src/ui.jsx` | `src/App.jsx` |
| [src/pages/ScannerPage.jsx](../../gate-scanner/src/pages/ScannerPage.jsx) | Gate screen: arms recording, result panel, tally, recent scans with re-check, manual code entry | `src/hooks/useScanner.jsx`, `src/lib/explain.js`, `src/ui.jsx` | `src/App.jsx` |
| [src/pages/Dashboard.jsx](../../gate-scanner/src/pages/Dashboard.jsx) | Live counts (`gate.api.dashboard`) and stat cards | `src/hooks/useScanner.jsx`, `src/lib/explain.js`, `src/ui.jsx`, `src/pages/StatDetail.jsx` | `src/App.jsx` |
| [src/pages/StatDetail.jsx](../../gate-scanner/src/pages/StatDetail.jsx) | Drill-down list for a dashboard card (`gate.api.outside`, `gate.api.history`) | `src/lib/explain.js`, `src/ui.jsx` | `src/pages/Dashboard.jsx` |
| [src/pages/History.jsx](../../gate-scanner/src/pages/History.jsx) | Gate events and scan attempts with filters and paging | `src/lib/explain.js`, `src/ui.jsx` | `src/App.jsx` |
| [src/pages/Diagnostics.jsx](../../gate-scanner/src/pages/Diagnostics.jsx) | Automatic checks (DNS, server, session, clock skew, storage, scanner), scanner setup, scanner test, log viewer | `src/hooks/useScanner.jsx`, `src/lib/explain.js`, `src/lib/serialReader.js`, `src/ui.jsx` | `src/App.jsx` |

## tests/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [tests/main-process.test.cjs](../../gate-scanner/tests/main-process.test.cjs) | Unit tests for apiClient, credential store, config, settings, diagnostics sanitising, query whitelist (13 tests) | `electron/apiClient.cjs`, `electron/credentialStore.cjs`, `electron/config.cjs`, `electron/diagnosticsLog.cjs`, `electron/queries.cjs` | `npm test` |
| [tests/scan-queue.test.mjs](../../gate-scanner/tests/scan-queue.test.mjs) | Unit tests for the scan queue with a fake server (10 tests) | `src/lib/scanQueue.js`, `src/lib/explain.js` | `npm test` |
| [tests/scanner-input.test.mjs](../../gate-scanner/tests/scanner-input.test.mjs) | Unit tests for HID parser, serial framing, payload, scan ids (11 tests) | `src/lib/hidWedge.js`, `src/lib/serialFraming.js`, `src/lib/payload.js`, `src/lib/scanId.js` | `npm test` |
| [tests/theme.test.mjs](../../gate-scanner/tests/theme.test.mjs) | Unit tests for theme choice (3 tests) | `src/lib/theme.js` | `npm test` |
| [tests/e2e/demo-server.mjs](../../gate-scanner/tests/e2e/demo-server.mjs) | Starts the real backend on a throw-away local MongoDB and seeds guards, students and passes; prints a fixture | `../server/tests/helpers.js`, `../server/src/services/otp/providers/testOtpProvider.js` (outside this folder) | run manually for e2e |
| [tests/e2e/driver.cjs](../../gate-scanner/tests/e2e/driver.cjs) | Launches the real Electron app and drives it with simulated scanner keystrokes; phases `full`, `restore`, `signout-check` | `electron/main.cjs` | run manually with `electron` |
