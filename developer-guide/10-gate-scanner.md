# 10. Gate Scanner (Windows desktop app)

**Summary.** `gate-scanner/` is a Windows desktop app for Security staff at the college gate. A guard signs in with a Security account. The guard then scans a student's gate-pass QR code with a USB or Bluetooth scanner, and the app records the student's exit (OUT) or return (IN) on the main server. It is built with Electron (a framework that runs a web page inside a desktop window, with a Node.js "main process" behind it), Vite (the bundler), React and Tailwind CSS. It does not keep a database or an offline queue of its own. Every scan goes straight to the backend at `/api/gate-scanner/*`.

**Contents**
1. [What it is and where it lives](#1-what-it-is-and-where-it-lives)
2. [Architecture](#2-architecture)
3. [Electron main process](#3-electron-main-process)
4. [IPC channels (page to main process)](#4-ipc-channels-page-to-main-process)
5. [Renderer (the React page)](#5-renderer-the-react-page)
6. [Scanner hardware input](#6-scanner-hardware-input)
7. [Authentication with the server](#7-authentication-with-the-server)
8. [Server endpoints used](#8-server-endpoints-used)
9. [Scan → verify → log flow](#9-scan--verify--log-flow)
10. [Build, package and install](#10-build-package-and-install)
11. [Tests](#11-tests)
12. [How to change it safely](#12-how-to-change-it-safely)
13. [Common problems](#13-common-problems)

Related: [file map for gate-scanner](file-map/gate-scanner.md) and the older operations note [docs/05-technical-reference/GATE_SCANNER.md](../docs/05-technical-reference/GATE_SCANNER.md) (untracked: the whole `docs/` folder is git-ignored, so it exists only on the original developer's disk). The facts in that note were checked against the code for this chapter.

---

## 1. What it is and where it lives

| Item | Value (from code) |
|---|---|
| Folder | [`gate-scanner/`](../gate-scanner/) |
| Package name / product | `jnn-gate-scanner` / "J.N.N Gate Scanner" ([package.json](../gate-scanner/package.json)) |
| Version | `1.0.0` |
| Electron entry | [`electron/main.cjs`](../gate-scanner/electron/main.cjs) |
| Renderer entry | [`index.html`](../gate-scanner/index.html) → [`src/main.jsx`](../gate-scanner/src/main.jsx) |
| Production server | `gateScanner.productionApiUrl` in `package.json` (`https://jnn.onrender.com`) |
| Electron version | `44.5.1` (devDependency) |
| Installer output | `release/JNN-Gate-Scanner-Setup-<version>.exe` (git-ignored) |
| Backend routes | [`server/src/routes/gateScannerRoutes.js`](../server/src/routes/gateScannerRoutes.js) + [`gateScannerController.js`](../server/src/controllers/gateScannerController.js) |

The app has **no runtime npm dependencies**. Everything is a devDependency, because Vite bundles the React code into `dist/`. The main process only uses Node and Electron built-ins.

The renderer also imports one file from the web client: [`client/src/utils/gateQr.js`](../client/src/utils/gateQr.js) (the `GATE_QR_PREFIX` constants), used by [`src/lib/payload.js`](../gate-scanner/src/lib/payload.js). If you change the QR prefixes in the web client, the gate scanner changes too on its next build.

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph PC["Gate PC (Windows)"]
    HW["QR scanner<br/>HID keyboard or USB COM"]
    subgraph R["Renderer (sandboxed page)"]
      APP["App.jsx + pages"]
      SCN["useScanner.jsx<br/>hidWedge / serialReader"]
      Q["scanQueue.js"]
    end
    PRE["preload.cjs<br/>window.gate API"]
    subgraph M["Main process (Node)"]
      MAIN["main.cjs<br/>IPC handlers"]
      API["apiClient.cjs<br/>tokens, retries"]
      CRED["credentialStore.cjs<br/>DPAPI file"]
      CFG["config.cjs<br/>settings.json"]
      LOG["diagnosticsLog.cjs<br/>gate-scanner.log"]
    end
  end
  SRV["Backend /api<br/>gate-scanner, auth, legal, health"]
  HW --> SCN --> Q --> PRE --> MAIN --> API --> SRV
  APP --> PRE
  MAIN --> CRED
  MAIN --> CFG
  MAIN --> LOG
```

Key design rule: **the page never talks to the network**. The Content-Security-Policy in [`index.html`](../gate-scanner/index.html) sets `connect-src 'none'`. The page can only call the fixed list of operations exposed by [`preload.cjs`](../gate-scanner/electron/preload.cjs). All HTTP requests, and all tokens, live in the main process.

---

## 3. Electron main process

File: [`electron/main.cjs`](../gate-scanner/electron/main.cjs).

### 3.1 Start-up order

```mermaid
sequenceDiagram
  participant E as Electron
  participant M as main.cjs
  participant C as config.cjs
  participant S as credentialStore.cjs
  participant A as apiClient.cjs
  participant W as BrowserWindow
  E->>M: requestSingleInstanceLock()
  Note over M: second copy quits, first copy is focused
  E->>M: app.whenReady()
  M->>M: Menu.setApplicationMenu(null)
  M->>C: createSettingsStore(userData)
  M->>M: createDiagnosticsLog(userData)
  M->>S: createCredentialStore(userData, safeStorage)
  M->>C: resolveApiBaseUrl(packaged)
  M->>A: createApiClient(baseUrl, store, identityHeaders)
  M->>M: configureSession() and registerIpc()
  M->>M: applyStartup(settings)
  M->>W: createWindow() loads dist/index.html
```

If the server URL is invalid, the app does not crash. It records `config_error` and uses `https://invalid.invalid`, so every request fails visibly in Diagnostics.

### 3.2 Window security settings

| Setting | Value | Why |
|---|---|---|
| `contextIsolation` | `true` | Page JS cannot reach preload internals |
| `sandbox` | `true` | Renderer has no Node access |
| `nodeIntegration` | `false` | No `require` in the page |
| `webSecurity` | `true` | Normal browser security |
| `devTools` | only when not packaged | Installed builds have no DevTools |
| `will-navigate` | prevented | The window can never leave the bundled page |
| `setWindowOpenHandler` | always `deny` | No pop-up windows |
| Menu | `Menu.setApplicationMenu(null)` | No menu bar |
| IPC sender check | `senderFrame.url` must start with `file://` | Refuses calls from any other origin |
| Size | 1280×820, min 980×640 | Fixed console layout |

Crash recovery: if the renderer process dies (`render-process-gone`, not a clean exit) the window reloads. If the window is `unresponsive` it reloads after 8 s. If loading fails (`did-fail-load`) it retries after 2 s. `uncaughtException` and `unhandledRejection` are logged, not fatal.

### 3.3 Permissions and devices

In `configureSession()`:

- `setPermissionRequestHandler` refuses **every** permission request (camera, microphone, notifications and so on). The app does **not** use a camera.
- `setPermissionCheckHandler` and `setDevicePermissionHandler` allow only `serial` (Web Serial), only for this window, only for a `file://` page.
- `select-serial-port` event: the main process sends the real Windows COM-port list to the page on the `serial:choose` channel. The guard picks one, and the page answers through `serial:choose` (invoke).
- `serial-port-added` / `serial-port-removed` are forwarded as `serial:changed`.

### 3.4 Other main-process features

| Feature | Where | Notes |
|---|---|---|
| Start with Windows | `applyStartup()` | `app.setLoginItemSettings`; only in packaged builds; setting `startWithWindows` (default `true`) |
| Always on top | `settings:set` handler | `win.setAlwaysOnTop(next.alwaysOnTop)` |
| Identity headers | `identityHeaders()` | `user-agent: JNNGateScanner/<ver>`, `x-app-version`, `x-device-name` (PC hostname), `x-gate-name` (from settings) |
| Diagnostics log | [`diagnosticsLog.cjs`](../gate-scanner/electron/diagnosticsLog.cjs) | `%APPDATA%\J.N.N Gate Scanner\logs\gate-scanner.log`, rotated at 1 MB to `.log.1`, last 300 entries in memory. Keys matching token/password/secret/payload/cookie/credential are dropped. |
| Settings | [`config.cjs`](../gate-scanner/electron/config.cjs) | `settings.json` in userData; written atomically (tmp + rename); unknown keys dropped |
| Auto-update | none | There is **no auto-updater** (no `electron-updater`, no `autoUpdater` in code). Updates mean installing a new `.exe`. |
| Offline queue | none | Scans are **never stored for later replay**. See section 9. |

### 3.5 Settings (`settings.json`)

| Key | Default | Allowed values |
|---|---|---|
| `gateName` | `''` | label, max 60 chars, safe characters only; sent as `x-gate-name` |
| `scannerMode` | `'hid'` | `hid` or `serial` |
| `terminator` | `'Enter'` | `Enter`, `Tab`, `none` |
| `maxKeyGapMs` | `60` | 15–250 |
| `serialBaudRate` | `9600` | 1200–921600 |
| `serialPortHint` | `null` | `{ usbVendorId, usbProductId }` of the last chosen port |
| `alwaysOnTop` | `false` | boolean |
| `startWithWindows` | `true` | boolean |

### 3.6 Server URL resolution

[`resolveApiBaseUrl()`](../gate-scanner/electron/config.cjs) picks the first that applies:

1. **Development only** (not packaged): env var `GATE_SCANNER_API_URL`.
2. Machine-wide file `%ProgramData%\JNN Gate Scanner\config.json` with key `apiBaseUrl` (only admins can write there).
3. `package.json` → `gateScanner.productionApiUrl`.

A packaged build accepts only `https://`. `http://` is allowed only for `localhost` / `127.0.0.1` / `[::1]` in an unpackaged dev run. URLs with a username or password are refused. Only the origin is kept (path is dropped).

### 3.7 Files on the gate PC

All in Electron `userData` (`%APPDATA%\J.N.N Gate Scanner\`): `settings.json`, `credentials.dat` (encrypted refresh token), `logs\gate-scanner.log`. The NSIS installer has `deleteAppDataOnUninstall: false`, so uninstalling keeps them.

---

## 4. IPC channels (page to main process)

IPC (inter-process communication) is how the sandboxed page asks the main process to do something. The page sees these as `window.gate.*` (defined in [`preload.cjs`](../gate-scanner/electron/preload.cjs)).

### 4.1 Invoke channels (page asks, main answers)

| `window.gate` call | Channel | What the main process does |
|---|---|---|
| `app.info()` | `app:info` | Version, API URL and its source, device name, packaged flag, secure-storage availability, OS, log file path |
| `auth.restore()` | `auth:restore` | Loads saved refresh token and refreshes it with the server |
| `auth.login(email, password)` | `auth:login` | `POST /api/auth/login` (email lower-cased, trimmed, max 120 chars) |
| `auth.logout(reason)` | `auth:logout` | `POST /api/auth/logout`, then deletes `credentials.dat`. Reason `manual` or `switch_guard` |
| `auth.guard()` | `auth:guard` | Current guard `{ name, role, legal, mustChangePassword }` |
| `api.session()` | `api:session` | `GET /api/gate-scanner/session` |
| `api.dashboard()` | `api:dashboard` | `GET /api/gate-scanner/dashboard` |
| `api.outside()` | `api:outside` | `GET /api/gate-scanner/outside` |
| `api.history(params)` | `api:history` | `GET /api/gate-scanner/history?…` (query built by [`queries.cjs`](../gate-scanner/electron/queries.cjs)) |
| `api.attempts(params)` | `api:attempts` | `GET /api/gate-scanner/attempts?…` (adds `outcome`) |
| `api.scan({scanId, payload, source, kind})` | `api:scan` | Validates scanId (`^[A-Za-z0-9-]{8,64}$`), `POST /api/gate-scanner/scans`, up to 2 retries, 12 s timeout |
| `api.scanStatus(scanId)` | `api:scanStatus` | `GET /api/gate-scanner/scans/:scanId`, 1 retry |
| `api.legalStatus()` | `api:legalStatus` | `GET /api/legal/status` |
| `api.terms()` | `api:terms` | `GET /api/legal/policies/terms` (authenticated, so the server returns the Security role's Terms edition) |
| `api.acceptTerms(version)` | `api:acceptTerms` | `POST /api/legal/accept` `{ policyId: 'terms', version, agreed: true }` |
| `diag.health()` | `diag:health` | `GET /api/health` (no auth, 5 s) with timing |
| `diag.dns()` | `diag:dns` | DNS lookup of the server host and `dns.google` |
| `diag.log()` | `diag:log` | Last 150 diagnostics entries |
| `diag.record(entry)` | `diag:record` | Adds a sanitised entry (`from: 'ui'`) |
| `diag.openLogFolder()` | `diag:openLogFolder` | Opens Explorer at the log file |
| `settings.get()` / `settings.set(patch)` | `settings:get` / `settings:set` | Read / validate and save settings; applies always-on-top and start-up |
| `serial.choose(portId)` | `serial:choose` | Answers the pending Web Serial port request |

### 4.2 Event channels (main pushes to page)

| Subscribe with | Channel | Payload |
|---|---|---|
| `auth.onSignedOut(cb)` | `auth:signedOut` | `{ reason, code?, message? }` when the session ends |
| `serial.onChoose(cb)` | `serial:choose` | List of `{ portId, portName, displayName, vendorId, productId }` |
| `serial.onChanged(cb)` | `serial:changed` | `'added'` or `'removed'` |
| `window.onFocus(cb)` | `window:focus` | `true` / `false` |

**To add a new operation** you must change three places: the handler in `main.cjs` (`registerIpc`), the bridge entry in `preload.cjs`, and the caller in `src/`. Validate every argument in the main process; never pass a raw URL or path from the page.

---

## 5. Renderer (the React page)

### 5.1 App phases

[`src/App.jsx`](../gate-scanner/src/App.jsx) is a small state machine. No router library is used.

```mermaid
stateDiagram-v2
  [*] --> booting
  booting --> ready : restore signed-in, no blockers
  booting --> unverified : server unreachable, saved session kept
  booting --> login : no saved session or session ended
  unverified --> booting : retry every 15 s or 'Try again now
  unverified --> login : Sign in as someone else
  login --> password : mustChangePassword
  login --> terms : legal.termsRequired
  login --> ready : signed in
  terms --> ready : Terms accepted
  terms --> login : sign out
  password --> login : back to sign-in
  ready --> login : signed out or session ended
  ready --> terms : server answers TERMS_ACCEPTANCE_REQUIRED
```

In `ready`, the `Shell` shows a sidebar (Scanner, Dashboard, Gate History, Diagnostics), a status bar (server status, scanner status, "Recording scans" flag, clock), a theme switch and "Switch guard / shift" / "Sign out" buttons. Sign-out is blocked while scans are still `queued`, `sending` or `uncertain`.

### 5.2 Pages

| Page | File | What it shows | Calls |
|---|---|---|---|
| Login | [`pages/Login.jsx`](../gate-scanner/src/pages/Login.jsx) | Security sign-in | `auth.login` |
| Terms | [`pages/Terms.jsx`](../gate-scanner/src/pages/Terms.jsx) | Terms text and accept button | `api.terms`, `api.acceptTerms` |
| Scanner | [`pages/ScannerPage.jsx`](../gate-scanner/src/pages/ScannerPage.jsx) | Big result panel, session tally, recent scans, manual code entry. Scans are recorded **only while this page is open** ("armed"). | via `useScanner` |
| Dashboard | [`pages/Dashboard.jsx`](../gate-scanner/src/pages/Dashboard.jsx) | Live counts from server | `api.dashboard` |
| Stat detail | [`pages/StatDetail.jsx`](../gate-scanner/src/pages/StatDetail.jsx) | List behind a dashboard card | `api.outside`, `api.history` |
| Gate History | [`pages/History.jsx`](../gate-scanner/src/pages/History.jsx) | Events and attempts, filters, paging | `api.history`, `api.attempts` |
| Diagnostics | [`pages/Diagnostics.jsx`](../gate-scanner/src/pages/Diagnostics.jsx) | Checks (internet/DNS, server, session, PC clock vs `serverTime`, secure storage, scanner), scanner setup, scanner test mode, log | `diag.*`, `api.session` |

### 5.3 Hooks and libraries

| File | Role |
|---|---|
| [`hooks/useConnection.js`](../gate-scanner/src/hooks/useConnection.js) | Polls `diag.health()` every 15 s when online, every 5 s when offline; rechecks on browser `online`/`offline` events |
| [`hooks/useScanner.jsx`](../gate-scanner/src/hooks/useScanner.jsx) | `ScannerProvider` context: listens for keystrokes or serial lines, builds the scan queue, plays sounds, exposes status to the UI |
| [`lib/hidWedge.js`](../gate-scanner/src/lib/hidWedge.js) | Tells scanner keystrokes apart from human typing by timing |
| [`lib/serialReader.js`](../gate-scanner/src/lib/serialReader.js) / [`serialFraming.js`](../gate-scanner/src/lib/serialFraming.js) | Web Serial port open/read; split bytes into lines |
| [`lib/scanQueue.js`](../gate-scanner/src/lib/scanQueue.js) | De-duplication, per-credential order, parallel send (max 8), "uncertain" settling |
| [`lib/payload.js`](../gate-scanner/src/lib/payload.js) | Reads direction from QR prefix; makes a hashed key (FNV-1a) so the QR itself is not kept |
| [`lib/scanId.js`](../gate-scanner/src/lib/scanId.js) | Random UUID v4 per scan |
| [`lib/explain.js`](../gate-scanner/src/lib/explain.js) | Guard-friendly text for error kinds, server scan codes and input problems |
| [`lib/sound.js`](../gate-scanner/src/lib/sound.js) | Web Audio beeps: success, warning, error |
| [`lib/theme.js`](../gate-scanner/src/lib/theme.js) | Light / Dark / System theme in `localStorage` key `gate.theme` |
| [`ui.jsx`](../gate-scanner/src/ui.jsx) | Buttons, cards, badges, status dots, time formatters |
| [`ErrorBoundary.jsx`](../gate-scanner/src/ErrorBoundary.jsx) | Catches React errors, logs `ui_error`, shows a reload button |

---

## 6. Scanner hardware input

| Mode | How the app reads it | Status it can show |
|---|---|---|
| **HID ("keyboard wedge")**, USB or Bluetooth | The scanner types the QR as fast keystrokes. `hidWedge.js` treats a burst as a scan only if every gap is ≤ `maxKeyGapMs` (default 60 ms), length is 6–200 characters, and it ends with the configured terminator. Keys typed into input fields are ignored (`isEditableTarget`). | Cannot detect the device itself. Shows "Waiting for first scan", "Keyboard scanner ready", "Window not focused" or "Caps Lock is on". |
| **Serial (USB virtual COM)** | Web Serial (`navigator.serial`). Lines end with CR, LF or CRLF; max 256 chars. Remembers the port by USB vendor/product id and reconnects on re-plug. | Connected, initializing, disconnected, unsupported, error, idle |

Input problems (`INPUT_PROBLEMS` in `explain.js`): `too_short`, `too_long`, `no_terminator` (fast burst with no Enter after 500 ms), `incomplete` (serial port closed mid-line).

Caps Lock matters because return QRs (`CCRT:` prefix) are case-sensitive. The queue fails such a scan locally with kind `caps_lock` before sending.

---

## 7. Authentication with the server

The desktop app reuses the normal account system, with a special **client type**.

| Step | Client side | Server side |
|---|---|---|
| Identify | Every request sends `x-client-platform: gate-desktop` and never sends `Sec-Fetch-Site` (requests come from Node, not a browser) | [`utils/tokens.js`](../server/src/utils/tokens.js): `isGateDesktopClient(req)`; session row gets `client = 'gate_desktop'` |
| Sign in | `POST /api/auth/login { email, password }` | [`authController.js`](../server/src/controllers/authController.js): if gate-desktop and role is not `security` → 403 `GATE_SCANNER_ROLE_REQUIRED` |
| Tokens | Access token in memory only. Refresh token returned in the body (no cookies), saved encrypted with Electron `safeStorage` (Windows DPAPI) in `credentials.dat` | Native clients get the refresh token in the body |
| Refresh | On a 401, one shared ("single-flight") `POST /api/auth/refresh { refreshToken }`, then retries the request once | Refresh also refuses a non-security gate session |
| Every request | `Authorization: Bearer <access token>` | [`middleware/auth.js`](../server/src/middleware/auth.js) `protect`: if a gate session's user is no longer `security`, the session is revoked → 401 `GATE_SCANNER_ROLE_REQUIRED` |
| Scope | — | [`middleware/gateScanner.js`](../server/src/middleware/gateScanner.js) `gateDesktopScope`: a gate session may reach only `/gate-scanner/*`, `/auth/me`, `/legal/status`, `/legal/accept`. Anything else → 403 `GATE_SCANNER_SCOPE` |
| Terms | Shows the Terms page | `termsGate` in [`middleware/platform.js`](../server/src/middleware/platform.js), used in `routes/index.js` → `TERMS_ACCEPTANCE_REQUIRED` |
| Sign out | `POST /api/auth/logout { refreshToken }` (best effort), then always deletes `credentials.dat` | Revokes the session |

`/api/legal/policies/terms` and `/api/health` are mounted **before** `protect` in the server, so the gate scope does not block them.

### Error kinds

[`apiClient.cjs`](../gate-scanner/electron/apiClient.cjs) converts every response into `{ ok: true, status, data }` or `{ ok: false, kind, … }`. The renderer explains each kind with [`explain.js`](../gate-scanner/src/lib/explain.js).

| Server code / status | `kind` |
|---|---|
| `GATE_SCANNER_ROLE_REQUIRED` | `role` |
| `GATE_SCANNER_SCOPE` | `scope` |
| `TERMS_ACCEPTANCE_REQUIRED` | `terms` |
| `PASSWORD_CHANGE_REQUIRED` | `password` |
| `MAINTENANCE` or `maintenance` flag | `maintenance` |
| 401 / 403 / 404 / 423 / 429 | `auth` / `forbidden` / `notfound` / `locked` / `rate` |
| 400, 409, 410, 422 | `validation` |
| ≥ 500 | `server` |
| Network: abort/timeout | `timeout` (may have arrived) |
| Network: TLS/certificate codes | `tls` |
| Network: ECONNREFUSED, ENOTFOUND, etc. | `offline` (did not arrive) |
| Network: ECONNRESET and others | `offline` (may have arrived) |

Retries: GET retries 2 times by default; POST retries only when the caller asks (only the scan POST does, because it is idempotent). Delays 400 / 1200 / 3000 ms. Only `offline`, `timeout` and 502/503/504 are retried. Redirects are refused (`redirect: 'error'`).

---

## 8. Server endpoints used

All under `/api`. Gate-scanner routes are in [`gateScannerRoutes.js`](../server/src/routes/gateScannerRoutes.js), mounted at `/gate-scanner` in [`routes/index.js`](../server/src/routes/index.js) after `protect`, `gateDesktopScope`, `platformGate`, `passwordChangeGate` and `termsGate`. The router itself runs `authorize('security')`, so a Security user on the web portal or mobile can also call them.

| Method | Path | Handler | Notes |
|---|---|---|---|
| GET | `/gate-scanner/session` | `session` | Guard name, role, employee id, `client`, `serverTime`, timezone, college name |
| GET | `/gate-scanner/dashboard` | `dashboard` | Counts from gate-pass records (runs `expireGatePasses` first) |
| GET | `/gate-scanner/outside` | `outside` | Students currently on an active pass |
| POST | `/gate-scanner/scans` | `submitScan` | Body `{ scanId, payload (1–200), source?, kind? }`; rate limit `gateScanLimiter` |
| GET | `/gate-scanner/scans/:scanId` | `getScan` | Settle an uncertain scan; 202 while pending; 404 `SCAN_NOT_FOUND` if never received |
| GET | `/gate-scanner/history` | `history` | `range` (today/yesterday/week/month/custom), `from`, `to`, `type` (in/out), `q`, `page`, `limit ≤ 100` |
| GET | `/gate-scanner/attempts` | `attempts` | Same filters plus `outcome` (success/rejected/duplicate) |
| POST | `/auth/login`, `/auth/refresh`, `/auth/logout` | auth controller | Public routes |
| GET | `/health` | `app.js` | Unauthenticated |
| GET | `/legal/status`, `/legal/policies/terms`; POST `/legal/accept` | legal controller | Terms flow |

Rate limit: `gateScanLimiter` in [`middleware/rateLimit.js`](../server/src/middleware/rateLimit.js), 1-minute window, `GATE_SCAN_RATE_LIMIT` env var (default 600), keyed per user.

Data model: [`server/src/models/GateScanEvent.js`](../server/src/models/GateScanEvent.js). Unique index on `{ guard, scanId }` (this gives idempotency). Stores a keyed HMAC digest of the credential (`payloadDigest`), never the QR text. Rows are deleted after 365 days (TTL index). Sources allowed by the server: `hid`, `serial`, `manual`, `camera` (the desktop app sends only the first three).

---

## 9. Scan → verify → log flow

```mermaid
sequenceDiagram
  participant G as Guard and scanner
  participant H as useScanner + hidWedge
  participant Q as scanQueue.js
  participant P as preload / main.cjs
  participant A as apiClient.cjs
  participant S as gateScannerController
  participant DB as MongoDB
  G->>H: fast keystrokes + Enter
  H->>H: timing check, length 6-200
  H->>Q: enqueue(payload, source)
  Q->>Q: dedupe same QR within 2.5 s
  Q->>Q: Caps Lock check, online check
  Q->>P: gate.api.scan(scanId, payload, source, kind)
  P->>A: POST /api/gate-scanner/scans
  A->>S: Bearer token, x-gate-name, x-device-name
  S->>S: parseScanPayload (CCGP exit or CCRT return)
  S->>DB: recentRepeat? same student, gate, direction in 60 s
  S->>DB: GateScanEvent.create (unique guard+scanId)
  S->>DB: find GatePass, check problems
  S->>DB: confirmExit / confirmReturn (existing gate-pass commit)
  S->>DB: finish(): outcome, code, recordedAt
  S-->>A: outcome + code + student
  A-->>Q: ok result
  Q-->>H: state success / rejected / duplicate
  H-->>G: result panel + beep
```

### Server-side decision (simplified)

```mermaid
flowchart TD
  A["payload"] --> B{"prefix?"}
  B -->|"CCGP: exit"| C["find GatePass by verificationCode"]
  B -->|"CCRT: return"| D["find GatePass by returnToken"]
  B -->|"none, manual + kind"| E["4-char code with chosen direction"]
  B -->|"none, scanned"| X["rejected NOT_A_GATE_PASS"]
  C --> F{"pass found?"}
  D --> F
  E --> F
  F -->|"no"| G{"same digest succeeded in last 10 min?"}
  G -->|"yes"| H["duplicate ALREADY_RECORDED"]
  G -->|"no"| I["rejected UNKNOWN_CREDENTIAL / UNKNOWN_RETURN"]
  F -->|"yes"| J{"pass problems?"}
  J -->|"yes"| K["rejected EXPIRED / NOT_YET_OPEN / REVOKED / ..."]
  J -->|"no"| L["confirmExit or confirmReturn"]
  L --> M["success EXIT_RECORDED / RETURN_RECORDED"]
```

The controller does **not** invent new gate rules. It calls the same `confirmExit` / `confirmReturn` functions used by the web gate screens in [`gatePassController.js`](../server/src/controllers/gatePassController.js).

### Scan job states (client)

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> failed : offline or Caps Lock
  queued --> sending
  sending --> success
  sending --> rejected
  sending --> duplicate
  sending --> failed : did not arrive
  sending --> uncertain : timeout, may have arrived
  uncertain --> success : GET scans/scanId
  uncertain --> rejected
  uncertain --> failed : 404 not recorded
  uncertain --> uncertain : still unknown after 6 checks
```

Settling checks run at 1, 2, 4, 8, 15 and 30 s. **There is no offline queue by design.** When the server is offline the scan fails at once with "Not recorded … use the manual gate register". A late replay could record an exit at the wrong time.

Server-side idempotency layers:
1. Same `scanId` from the same guard → the stored answer is returned (duplicate key 11000 → `settle`).
2. Same student, same gate, same direction within 60 s (`REPEAT_WINDOW_MS`) → earlier success is returned as `ALREADY_RECORDED`, nothing new written.
3. Same credential digest succeeded within 10 min (`DUPLICATE_WINDOW_MS`) → `duplicate`.
4. A scan stuck in `processing` for more than 30 s (`STALE_SCAN_MS`) is settled as `NOT_RECORDED`.

---

## 10. Build, package and install

### 10.1 Scripts ([package.json](../gate-scanner/package.json))

| Script | Command | Use |
|---|---|---|
| `dev` | `vite build --mode development && cross-env GATE_SCANNER_API_URL=http://localhost:5000 electron .` | Run against a local backend on port 5000 |
| `build:renderer` | `vite build` | Build `dist/` only |
| `start` | `electron .` | Run with the built `dist/` (uses production URL unless env var set) |
| `test` | `node --test "tests/*.test.mjs" "tests/*.test.cjs"` | Unit tests |
| `dist` | `vite build && electron-builder --win --x64` | Installer `.exe` in `release/` |
| `dist:dir` | `vite build && electron-builder --win --x64 --dir` | Unpacked app folder only (quick check) |

There is no Vite dev server with hot reload: `dev` builds once and then launches Electron, because the window always loads `dist/index.html` from disk.

**VS Code tip:** run `unset ELECTRON_RUN_AS_NODE` (bash) first in a VS Code terminal, or Electron starts as plain Node ([README](../gate-scanner/README.md)).

### 10.2 Vite ([vite.config.js](../gate-scanner/vite.config.js))

`base: './'` (file:// paths), React plugin, `dedupe: ['react','react-dom']` (because it imports from `../client/src`), production build drops `console` and `debugger`, output `dist/`, no source maps.

### 10.3 electron-builder config (`build` key in package.json)

| Key | Value |
|---|---|
| `appId` | `edu.jnn.campusconnect.gatescanner` |
| `artifactName` | `JNN-Gate-Scanner-Setup-${version}.${ext}` |
| `directories` | output `release`, buildResources `build` |
| `files` | `electron/**/*`, `dist/**/*`, `package.json` |
| `asar` | `true` |
| `win.target` | `nsis`, icon `build/icon.ico` |
| `nsis` | not one-click, per-machine (needs admin), can change folder, desktop + start menu shortcut "J.N.N Gate Scanner", keeps app data on uninstall |

`build/` holds `icon.ico` and `icon.png`. `dist/`, `release/` and `node_modules/` are git-ignored ([.gitignore](../gate-scanner/.gitignore)).

**Code signing:** no signing settings are in the config, so installers are unsigned and Windows SmartScreen will warn. electron-builder reads `CSC_LINK` / `CSC_KEY_PASSWORD` if you add a certificate (from the older docs; not configured in code).

### 10.4 Release steps

1. Deploy the backend first (it must have `/api/gate-scanner` and the `gate_desktop` client type).
2. Raise `version` in `gate-scanner/package.json`.
3. `npm test`, then `npm run dist`.
4. Copy `release/JNN-Gate-Scanner-Setup-<version>.exe` to the gate PC and run it over the old version. Sign-in and settings are kept.
5. Rollback: uninstall, install the previous `.exe`. Keep every released installer.

### 10.5 Installing at a gate

Install with admin rights → sign in with a Security account → accept Terms → in Diagnostics set gate name and scanner mode and use Scanner test → open Scanner. To point one PC at another server (for example the campus server), an admin writes `%ProgramData%\JNN Gate Scanner\config.json` with `{ "apiBaseUrl": "https://…" }`.

---

## 11. Tests

| File | Runner | Covers |
|---|---|---|
| [`tests/main-process.test.cjs`](../gate-scanner/tests/main-process.test.cjs) | `node --test` | apiClient (login, refresh single-flight, retries, classification, sign-out), credential store (encrypted, cleared), config (https only, machine override), settings sanitising, diagnostics never log secrets, history query whitelist |
| [`tests/scan-queue.test.mjs`](../gate-scanner/tests/scan-queue.test.mjs) | `node --test` | Parallel scans, dedupe, per-credential order, uncertain settling, not-recorded, offline refusal, Caps Lock |
| [`tests/scanner-input.test.mjs`](../gate-scanner/tests/scanner-input.test.mjs) | `node --test` | HID timing parser, terminators, serial framing, payload direction, scan ids |
| [`tests/theme.test.mjs`](../gate-scanner/tests/theme.test.mjs) | `node --test` | Theme choice storage and apply |
| [`tests/e2e/demo-server.mjs`](../gate-scanner/tests/e2e/demo-server.mjs) | `node` | Starts the real backend on a throw-away local MongoDB (`TEST_MONGO_URI`, default `gate_scanner_e2e_test`) using `server/tests/helpers.js`, seeds guards, students and approved passes, prints a JSON fixture |
| [`tests/e2e/driver.cjs`](../gate-scanner/tests/e2e/driver.cjs) | `electron tests/e2e/driver.cjs <fixture.json> <outDir> <phase> <userDataDir>` | Launches the real app and types scans with real OS key events. Phases `full`, `restore`, `signout-check` |

Backend tests for this feature live in `server/tests/` (see the server testing chapter).

---

## 12. How to change it safely

- **Add a server call:** add an IPC handler in `main.cjs` with fixed path and validated arguments → expose it in `preload.cjs` → call `window.gate.api.x()`. Never let the page pass a URL.
- **New server scan code:** add it to `SCAN_MESSAGES` in the controller and to `SCAN_CODES` in [`explain.js`](../gate-scanner/src/lib/explain.js), or the guard sees a generic "Rejected".
- **New server error code:** map it in `classifyHttp()` and add a `PROBLEMS` entry.
- **Gate-desktop scope:** if the app needs another server path, add it to `GATE_DESKTOP_OPEN` in [`server/src/middleware/gateScanner.js`](../server/src/middleware/gateScanner.js), unless it is mounted before `protect`.
- **Never** store QR payloads, tokens or passwords in logs. `diagnosticsLog.cjs` drops keys by name; keep new keys out of that pattern only if they are safe.
- **Never** add an offline replay queue without a product decision: it changes the legal meaning of recorded exit times.
- Keep the CSP `connect-src 'none'`.
- Run `npm test` in `gate-scanner/` and the server gate-scanner tests after changes.

---

## 13. Common problems

| Symptom | Likely cause | Fix |
|---|---|---|
| Electron opens as plain Node / "app.whenReady is not a function" | `ELECTRON_RUN_AS_NODE` set (VS Code terminal) | `unset ELECTRON_RUN_AS_NODE` |
| Blank window in dev | `dist/` not built | Use `npm run dev` (it builds first) |
| "Server unreachable" | No network, wrong URL, server down | Diagnostics page; check `apiSource` in `app:info`; check `%ProgramData%` override |
| "Secure connection failed" (`tls`) | Wrong PC clock or bad certificate | Fix Windows time; check server certificate |
| "Not authorized" (`role`) | Account is not `security`, or its role changed | Use a Security account |
| "Not available here" (`scope`) | The app called a path outside `GATE_DESKTOP_OPEN` | Add the path to the server allow-list or remove the call |
| Sign-in not remembered after restart | `safeStorage` unavailable | Diagnostics shows "Saved sign-in" warning; normal on some Windows profiles |
| Scan arrives as typing / partial | `maxKeyGapMs` too low, Bluetooth latency | Raise *Max key gap* in Diagnostics |
| "Scanner suffix mismatch" | Scanner sends Tab or nothing, app expects Enter | Change scanner suffix or *Scan ending key* setting |
| Nothing happens on scan | Scanner page not open, or focus in a text box, or window not focused | Open Scanner, click empty area |
| Return QR "Invalid" but exit QR works | Caps Lock on | Turn Caps Lock off |
| COM port not listed | Scanner in HID mode or driver missing | Switch scanner to USB-COM / CDC mode |
| "Checking…" stays | Request timed out after server may have committed | Wait; app polls `GET /scans/:scanId`; if still unknown, check Gate History |
| Sign-in fails right after a backend rollback | Old backend has no `gate_desktop` client type | Redeploy a backend with the gate-scanner feature |
