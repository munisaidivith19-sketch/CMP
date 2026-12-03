# JNN iOS app — developer guide

Everything a developer needs to build, change, re-point and release the JNN
iPhone app (folder `mobile-ios/` of this repo). For the App Store submission
steps themselves see [APP_STORE_RELEASE.md](APP_STORE_RELEASE.md).

**Contents**

1. [What the app is](#1-what-the-app-is)
2. [Set up a Mac](#2-set-up-a-mac)
3. [Build and run](#3-build-and-run)
4. [Project layout](#4-project-layout)
5. [Changing the server (tech.jnn.edu.in → another address)](#5-changing-the-server)
6. [Other things to change for a different college or deployment](#6-other-per-deployment-settings)
7. [How the code fits together](#7-how-the-code-fits-together)
8. [Adding or changing a feature](#8-adding-or-changing-a-feature)
9. [Design system rules](#9-design-system-rules)
10. [Roles and permissions](#10-roles-and-permissions)
11. [Testing](#11-testing)
12. [Releasing an update](#12-releasing-an-update)
13. [Git workflow](#13-git-workflow)
14. [Security rules](#14-security-rules)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. What the app is

- **JNN** (bundle id `com.vexon.campus`) is the native SwiftUI iPhone app of the
  college portal (VEXON / CampusConnect) of J.N.N Institute of Engineering.
- It talks to the **same backend** as the web app and the Android app
  (Node/Express + MongoDB + Socket.IO). It calls the same `/api/...` endpoints
  and listens to the same Socket.IO events. **The server enforces every
  permission**; the app only decides what to show.
- Feature parity target: the Android app (`mobile-kotlin/`). Screens were ported
  from it one by one, using the same paths, query parameters and bodies.
- Look: crimson "Liquid Glass" design (iOS 26 `glassEffect`), with a lighter
  material fallback on iOS 17–25.
- Minimum iOS **17.0**, iPhone only, portrait. That covers iPhone XS / XR and
  newer, including iPhone 12 onwards.

Main modules: Home, Chat (end-to-end encrypted), Campus grid, Alerts, Profile,
Attendance (student, staff marking, college overview for Principal / Chairman /
AO / Dean), Timetable & exams, Gate pass (all roles, QR scanning, parent OTP,
mass outpass), SOS, Hostel, Bus tracking (day scholars and staff), Study
materials with the Study Assistant, OD & leave, Holidays, Announcements, Events,
Clubs, Discussions, Lost & found, Complaints, Achievements, People, Alumni
network, Account security.

## 2. Set up a Mac

| Need | How |
|---|---|
| macOS + **Xcode 16 or newer** (tested with Xcode 27.2) | Mac App Store |
| XcodeGen | `brew install xcodegen` |
| An iOS simulator | Xcode → Settings → Components (the project is tested on "iPhone 16", iOS 18.2) |
| Apple ID in Xcode (only for real devices / App Store) | Xcode → Settings → Accounts |

Then, once per Mac:

```bash
cd mobile-ios
cp Config/Local.xcconfig.example Config/Local.xcconfig   # git-ignored, per-machine settings
bash Scripts/generate-project.sh                          # creates VEXON.xcodeproj from project.yml
open VEXON.xcodeproj
```

`VEXON.xcodeproj` is **generated** and git-ignored. Never edit it by hand —
change `project.yml` and run `bash Scripts/generate-project.sh` again.

## 3. Build and run

1. In Xcode pick the scheme **VEXON** and a simulator (for example iPhone 16).
2. Press **Run** (⌘R). The first open downloads the Swift packages (MapLibre,
   Socket.IO) — internet needed.
3. Sign in with a **test account** (never real student data).

On a real iPhone: set your team in `Config/Local.xcconfig`
(`VEXON_DEVELOPMENT_TEAM = ABCDE12345`), connect the phone, pick it as the
destination and Run.

Command line:

```bash
bash Scripts/test-kit.sh          # VEXONKit unit tests (no simulator)
bash Scripts/test-app.sh          # app unit + UI tests on the "iPhone 16" simulator
bash Scripts/archive-appstore.sh  # App Store .ipa (needs the team id)
```

## 4. Project layout

```
mobile-ios/
├── project.yml                 XcodeGen spec (targets, packages, version numbers)
├── Config/
│   ├── Base.xcconfig           bundle id, team id placeholder
│   ├── Debug.xcconfig          Debug server address + settings
│   ├── Release.xcconfig        Release (App Store) server address + settings
│   ├── Local.xcconfig.example  copy to Local.xcconfig (git-ignored) for this Mac
├── Packages/VEXONKit/          Swift package, no UI: networking, models, session, crypto
│   ├── Sources/VEXONKit/
│   │   ├── Networking/         APIClient, Endpoint, API*.swift (all endpoints), JSONValue, SSE
│   │   ├── Configuration/      ServerConfiguration (base URL rules)
│   │   ├── Authentication/     FeatureAccess (role lists), SecureStore
│   │   ├── Models/             typed models (User, Academics, Transport, …)
│   │   ├── Chat/               ChatE2ECrypto (P-256 + HKDF + AES-GCM)
│   │   └── GatePass/ BusTracking/ Notifications/ Logging/ Errors/
│   └── Tests/VEXONKitTests/    unit tests
├── VEXON/                      the app target
│   ├── App/                    VEXONApp, AppModel (session), RootView + tabs, Navigation (routes)
│   ├── Core/                   DesignSystem (Theme, Glass, Components), Keychain, Socket.IO,
│   │                           location, push, formatting, build settings
│   ├── Features/<Module>/      one folder per screen group (GatePass, Chat, Alumni, …)
│   └── Resources/              Info.plist, PrivacyInfo.xcprivacy, Assets.xcassets (icon, colours)
├── VEXONTests/ VEXONUITests/   app unit tests and UI tests
├── Scripts/                    generate-project, tests, App Store archive
├── APP_STORE_RELEASE.md        App Store guide
└── DEVELOPER_GUIDE.md          this file
```

## 5. Changing the server

The app talks to **one** server, chosen **at build time**. Today that is
`https://tech.jnn.edu.in` for both Debug and Release. There is no "Server"
option in the app any more (it was removed on purpose).

### 5.1 The one setting that matters

The server root (**without** `/api`) is the build setting `VEXON_API_BASE_URL`:

| Build | File | Line today |
|---|---|---|
| Debug (Xcode Run) | `Config/Debug.xcconfig` | `VEXON_API_BASE_URL = https:$(SLASH)$(SLASH)tech.jnn.edu.in` |
| Release (App Store / TestFlight) | `Config/Release.xcconfig` | `VEXON_API_BASE_URL = https:$(SLASH)$(SLASH)tech.jnn.edu.in` |

`$(SLASH)$(SLASH)` is required: in xcconfig files `//` starts a comment, so
`https://…` must be written as `https:$(SLASH)$(SLASH)…`.

The value flows: xcconfig → `Info.plist` key `VEXONAPIBaseURL` →
`BuildSettings.apiBaseURL` → `ServerConfiguration`. From there:

- every REST call goes to `<base>/api/<path>`,
- Socket.IO (live chat, alerts, buses) connects to `<base>`,
- uploaded files and photos are loaded from `<base>/<path>` (e.g. `/uploads/…`),
- the bus map style comes from the server (`GET /api/transport/config`, the
  server's `MAP_STYLE_URL`), so it changes with the server automatically.

### 5.2 Point the app at a new server permanently (everyone)

Example: moving to `https://portal.jnn.edu.in`.

1. Edit **both** files:

   ```
   // Config/Release.xcconfig
   VEXON_API_BASE_URL = https:$(SLASH)$(SLASH)portal.jnn.edu.in

   // Config/Debug.xcconfig
   VEXON_API_BASE_URL = https:$(SLASH)$(SLASH)portal.jnn.edu.in
   ```

   A port is fine: `https:$(SLASH)$(SLASH)portal.jnn.edu.in:8443`. Do **not**
   add `/api` or a trailing slash. Serve the backend at the **root of its own
   host name**: REST calls would work under a sub-path (`…/portal/api`), but the
   Socket.IO client always connects at `<host>/socket.io/`, so live chat, alerts
   and buses would break behind a sub-path.
2. Update the comment in `VEXON/App/AppModel.swift` (`start()`, it names
   tech.jnn.edu.in) so it stays true. No code change is needed: on launch the
   app drops any server address that an older build saved on the phone if it
   differs from the build's address, which signs those users out once.
3. If the web app moves too, update the **Privacy Policy URL**
   (`https://<new host>/privacy-policy`) in App Store Connect and in
   `APP_STORE_RELEASE.md`.
4. `bash Scripts/generate-project.sh`, build, sign in on the simulator with a
   test account and check: Home loads, a chat message arrives live, a photo
   (profile or upload) shows, Alerts update.
5. Raise the build number and release an update (section 12). Phones keep using
   the old server until they install the new build — so keep the old address
   working (or redirecting) until most users have updated.

### 5.3 Point only your Mac at another server (testing, no commit)

Put an override in `Config/Local.xcconfig` (git-ignored; it is included last,
so it wins over Debug/Release):

```
VEXON_API_BASE_URL = https:$(SLASH)$(SLASH)staging.jnn.edu.in
```

Regenerate the project, Run. Remove the line to go back.

### 5.4 A server on your own Mac or the campus LAN (plain http)

Only **Debug** builds may use `http://` (`VEXON_ALLOW_INSECURE_HTTP = YES` in
`Debug.xcconfig`; Release is `NO` and refuses http). iOS also only allows plain
http to **local** addresses (`NSAllowsLocalNetworking` in `Info.plist`):

```
// Config/Local.xcconfig
VEXON_API_BASE_URL = http:$(SLASH)$(SLASH)localhost:5000         // simulator → server on this Mac
VEXON_API_BASE_URL = http:$(SLASH)$(SLASH)192.168.1.20:5000      // real iPhone → Mac on the same Wi-Fi
```

Start the backend (`cd server && npm run dev`). A public http address will not
work (blocked by App Transport Security) — use https for anything not local.
Never add ATS exceptions to `Info.plist`.

### 5.5 What the server must provide

- A valid, publicly trusted **TLS certificate** (no self-signed certificates in
  Release; iOS rejects them).
- The REST API under `/api`, Socket.IO (protocol v4, `socket.io ^4.8`) at
  `/socket.io/` on the same host (WebSocket transport must pass through any
  proxy), uploads served at their returned paths.
- The same API version as the Android app. When the server changes an
  endpoint, change the matching call in `Packages/VEXONKit/Sources/VEXONKit/Networking/`.
- No CORS setup is needed for the iPhone app (CORS is a browser rule).

### 5.6 Checklist when the server address changes

- [ ] `Config/Release.xcconfig` and `Config/Debug.xcconfig` updated
- [ ] comment in `AppModel.start()` updated
- [ ] Privacy Policy URL (App Store Connect, `APP_STORE_RELEASE.md`)
- [ ] App Review notes / support URL if they mention the host
- [ ] build number raised, TestFlight check, update submitted
- [ ] old address kept alive or redirected until users update

## 6. Other per-deployment settings

| What | Where | Notes |
|---|---|---|
| Name under the icon ("JNN") | `VEXON/Resources/Info.plist` → `CFBundleDisplayName` | |
| Bundle id | `Config/Base.xcconfig` → `VEXON_BUNDLE_ID` (or `Local.xcconfig`) | Can never change after the first App Store upload |
| Apple team | `Config/Local.xcconfig` → `VEXON_DEVELOPMENT_TEAM` | Never commit it |
| Version / build number | `project.yml` → `MARKETING_VERSION`, `CURRENT_PROJECT_VERSION` | Regenerate after editing |
| App icon | `VEXON/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png` | One 1024×1024 PNG, no transparency |
| Launch / in-app logo | `Assets.xcassets/Logo.imageset` | Round seal on transparent background |
| Colours, fonts, spacing, glass | `VEXON/Core/DesignSystem/Theme.swift`, `Glass.swift` | Primary = logo crimson |
| Email hint on sign-in ("you@jnn.edu.in") | `VEXON/Features/Auth/LoginView.swift` (and `VEXONUITests/LaunchUITests.swift`, which checks it) | |
| Department list | `VEXON/Features/Community/CommunityViews.swift` → `enum Campus` | Must match the server's departments |
| Permission texts | `Info.plist` (`NSCameraUsageDescription`, location keys) | App Review reads them |
| Privacy manifest | `VEXON/Resources/PrivacyInfo.xcprivacy` | Update when the app collects new data types |

## 7. How the code fits together

- **Session** — `VEXON/App/AppModel.swift` (`@Observable`). It owns the
  `APIClient` (an actor in VEXONKit), the signed-in `User`, the Socket.IO
  `RealtimeClient`, push and chat encryption. Tokens live in the Keychain
  (`KeychainStore`, this device only).
- **Requests** — every endpoint is a static function on `API` in
  `Packages/VEXONKit/Sources/VEXONKit/Networking/` (`API.swift` typed models,
  `API+Parity.swift` and `API+Alumni.swift` flexible `JSONValue` responses, ported
  from Android's `core/Api.kt`). Screens call them with:
  - `state = await app.fetch(API.something(...), keeping: state)` → a
    `LoadState` (idle / loading / loaded / failed), shown with `JSONStateView`;
  - `switch await app.perform(API.doSomething(...))` → `.success(JSONValue)` /
    `.failure(AppFailure)` for writes, shown with `.dialogs(alert:…)`.
- **Path safety** — ids going into a URL path must pass `API.oid(_:)` (24 hex
  characters), `API.slug(_:)` or `API.keyword(_:)`; anything else becomes
  `invalid`. Free text goes in the query or the JSON body, never the path.
- **JSONValue** — `value["key"].str / .text / .int / .bool / .list / .id / .date`;
  `JSONValue.obj([...])` builds a body and drops `nil` values.
- **Navigation** — each tab has its own `NavigationStack`. Screens are opened by
  path, exactly like the web and Android (`AppRoute("/gate-pass/123")`), through
  `NavigationLink(value: AppRoute(...))` or `nav.push("/...")`. The route table
  is `RouteView` in `VEXON/App/Navigation.swift`; unknown paths show
  `NotOnIOSView`. Notification links use the same paths.
- **Live updates** — `app.realtime.events()` is an async stream of Socket.IO
  events, e.g. `for await e in app.realtime.events() where e.name == "complaint:updated" { … }`.
- **Uploads** — `AttachmentField` (photo library, camera, Files) uploads to
  `/api/uploads` and returns `{ url, name, mimeType }`.

## 8. Adding or changing a feature

Example: a new "Library" screen at `/library`.

1. **Endpoint** — add it to a file in `Packages/VEXONKit/Sources/VEXONKit/Networking/`,
   copied exactly from the Android call (`mobile-kotlin/.../core/Api.kt`):

   ```swift
   static func libraryBooks(_ query: [String: String?]) -> JSONEndpoint { getJSON("/library/books", query: query) }
   static func borrowBook(id: String) -> JSONEndpoint { sendJSON(.post, "/library/books/\(oid(id))/borrow") }
   ```

   Add endpoints; do not change or remove existing ones without checking every
   caller.
2. **Screen** — new folder `VEXON/Features/Library/LibraryView.swift`. Follow an
   existing screen (e.g. `LostFoundViews.swift`): `@Environment(AppModel.self)`,
   a `LoadState`, `ScrollView` + `.screenBackground()`, cards with `.card()` /
   `.glassCard()`, `JSONStateView`, `.refreshable`, `.task`.
3. **Route** — add `case "/library": LibraryView()` to `RouteView` in
   `VEXON/App/Navigation.swift`.
4. **Entry point** — add a tile to the Campus grid (`VEXON/Features/Campus/CampusView.swift`,
   the `items` list, with any role filter) and/or Home.
5. **New files** are picked up automatically: run `bash Scripts/generate-project.sh`.
6. Build (fix every warning in your files), run the tests, try it in the
   simulator with test accounts of each role that can see it, in light and dark
   mode and with a large text size.

## 9. Design system rules

- All colours, fonts, spacing, corner radii, backgrounds and glass effects come
  from `Core/DesignSystem` (`Theme`, `GlassTokens`, `.card()`, `.glassCard()`,
  `.screenBackground()`, `.buttonStyle(.primary / .secondaryGlass / .pressable)`).
  Do not hard-code colours in screens.
- Shared pieces in `Components.swift`: `StatTile`, `TileGrid`, `SectionHeader`,
  `FormField`, `SegmentedChoice`, `ChipChoice` / `ChoiceChip`, `FlowLayout`,
  `StatusBadge`, `EmptyCard`, `Callout`, `PercentBar`, `PagerBar`, `AvatarView`,
  `SearchBox`, dialogs (`AlertMessage`, `TextPrompt`, `ConfirmPrompt`).
- One accent colour (crimson). Status is never shown by colour alone — always a
  label or icon too.
- Accessibility is required: Dynamic Type (use text styles such as `.headline`,
  `.caption`), VoiceOver labels on icon-only buttons, Reduce Motion and Reduce
  Transparency (handled in `Glass.swift`).
- iOS 26-only APIs (Liquid Glass) stay behind `if #available(iOS 26, *)` /
  `#if compiler(>=6.2)`; iOS 17 is the minimum.

## 10. Roles and permissions

- Role names come from the server: student, club_admin, faculty, hod, principal,
  admin, dean, ao, chairman, warden, security, alumni, coe, office, transport
  (`Role` in `VEXONKit/Models/User.swift`).
- What a role **sees** is decided in the app (Campus grid filters in
  `CampusView.swift`, `FeatureAccess.swift`, per-screen checks such as
  `CollegeAttendance.roles`, `AchievementRules`, `AlumniRules`).
- What a role **can do** is decided only by the server. Hiding a button is a
  convenience, never security. Never weaken a server check to make a screen work.
- Bus tracking: staff roles plus **day-scholar** students only
  (`CampusView.canTrackBuses`); hostellers see a Gate pass tile instead.

## 11. Testing

| Suite | Run | Covers |
|---|---|---|
| VEXONKit unit tests | `bash Scripts/test-kit.sh` | networking, JSON, SSE parser, chat crypto, gate-pass rules, password rules |
| App unit tests | Xcode ⌘U or `bash Scripts/test-app.sh` | bus tracking model, chat merge, sign-in form |
| UI tests | same | launch, sign-in validation, no Server option, hostel search typing |

- The UI test `testHostelSearchKeepsTypedText` uses a Debug-only launch hook
  (`-ui-testing -ui-test-hostel` in `RootView.swift`); it is compiled out of
  Release.
- Use **test accounts only**. Never put real student data in tests, screenshots
  or issues.

## 12. Releasing an update

1. Raise the numbers in `project.yml`:
   - `CURRENT_PROJECT_VERSION` +1 for **every** upload (1 → 2 → 3),
   - `MARKETING_VERSION` for each public release (1.0.0 → 1.0.1 for fixes,
     1.1.0 for new features).
2. `bash Scripts/generate-project.sh`, build, run the tests.
3. `bash Scripts/archive-appstore.sh` (or Xcode → Product → Archive →
   Distribute → App Store Connect → Upload).
4. Check the build in TestFlight with test accounts.
5. App Store Connect → new version → "What's New" text → Submit for review.

Details, screenshots, privacy answers and review notes: [APP_STORE_RELEASE.md](APP_STORE_RELEASE.md).

## 13. Git workflow

- Repo: <https://github.com/munisaidivith19-sketch/CMP>, folder `mobile-ios/`.
- Commit only what you changed in `mobile-ios/` (check `git status` first —
  the repo also holds `server/`, `client/`, `mobile-kotlin/`).
- Never commit: `Config/Local.xcconfig`, `VEXON.xcodeproj/`, `build/`,
  signing files (`*.p12`, `*.p8`, `*.mobileprovision`), tokens or passwords. The
  `.gitignore` already excludes them.
- GitHub needs a login for `git push`: run `gh auth login` once (browser sign-in)
  and `gh auth setup-git`, or use a personal access token as the password.
  GitHub passwords do not work for git.
- Typical flow:

  ```bash
  git pull
  # … change, build, test …
  git add mobile-ios/<changed files>
  git commit -m "iOS: <what changed>"
  git push
  ```

## 14. Security rules

- The app holds **no secrets**: everything in an xcconfig or Info.plist ships
  inside the app. Server keys, APNs keys and tokens belong on the server.
- Release builds accept **https only**; never add ATS exceptions.
- Tokens and the chat private key stay in the Keychain
  (`AfterFirstUnlockThisDeviceOnly`). Downloaded study materials are the only
  files shown in the Files app.
- Open only `http(s)` links from server data (`AlumniRules.safeURL`,
  `app.assetURL`, `MarkdownText` already enforce this).
- Never log tokens, passwords or personal data (`Redactor` / `OSLogSink`).
- Chat end-to-end encryption (`ChatE2ECrypto`) must stay byte-compatible with
  the web and Android apps; its tests check this.

## 15. Troubleshooting

| Problem | Fix |
|---|---|
| "Build cancelled by user interaction" right after `generate-project.sh` | Xcode is reloading the project — build again. |
| "No such module MapLibre / SocketIO" | File → Packages → Resolve Package Versions (needs internet). |
| Simulator types Hindi letters or digits (११०२) | The simulator has a Hindi Transliteration keyboard. Settings → General → Keyboard → Keyboards → remove it, or press ⌃Space to switch to English. |
| Mac keyboard does not type in the simulator | I/O → Keyboard → Connect Hardware Keyboard (⇧⌘K). |
| "Could not connect" in a Debug build on a phone | Phone and Mac on the same Wi-Fi, LAN address in `Local.xcconfig`, server running; Release builds need https. |
| Signed out after an update | Expected once when the server address changes (section 5.2). |
| `git push` asks for a password and fails | GitHub needs a token or `gh auth login`, not the account password. |
| Liquid Glass does not show | It needs iOS 26 or later; iOS 17–25 show the material fallback. |
