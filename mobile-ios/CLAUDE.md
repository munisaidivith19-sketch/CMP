# VEXON iOS app — notes for Claude

## What this is
Native SwiftUI iPhone app for VEXON / CampusConnect, the college portal of
J.N.N Institute of Engineering. Same backend as the web app and Android app
(Node/Express + MongoDB + Socket.IO). The server enforces every permission.

## Layout
- project.yml: XcodeGen spec. After editing it, run `bash Scripts/generate-project.sh`.
- Packages/VEXONKit: networking, models, session, errors (no UI). Do not change its existing API
  without asking. Approved (2026-12-02): ADD new endpoints and models to port Android features,
  copied exactly from mobile-kotlin's calls. Never change or remove existing ones.
- VEXON/App: app entry, AppModel (session), RootView and tabs
- VEXON/Core/DesignSystem: Theme.swift and Glass.swift. ALL colours, fonts, spacing,
  backgrounds and glass effects live here. Screens must use these, not their own styles.
- VEXON/Features: one folder per module (Auth, Dashboard, Attendance, Timetable,
  Complaints, Chat, Notifications, Profile, BusTracking, StudyMaterials)
- VEXON/Resources: Info.plist, Assets.xcassets (app icon, colours)

## Rules
- Keep iOS 17 as the minimum. iOS 26+ only features stay behind `if #available`.
- Do not change API calls, endpoints, request/response models or security code.
- Do not touch signing, bundle id, Config/*.xcconfig values or secrets.
  (Exception approved 2026-12-02: VEXON_API_BASE_URL is https://tech.jnn.edu.in in Debug and Release.)
- Keep accessibility: Dynamic Type, VoiceOver labels, Reduce Motion, Reduce Transparency.
- Change one screen or one part at a time. Build after every change and fix errors.
- Do not run git commit or git push unless I ask.

## How to test
- Xcode 27.2, scheme VEXON, simulator "iPhone 16" (iOS 18.2).
- Server: the app always uses https://tech.jnn.edu.in. There is no Server option in the app
  (removed at the user's request); a server address saved by older builds is cleared at launch.
- Use test accounts only, never real student data.

## Redesign goal
- Brand: J.N.N Institute of Engineering.
- Colours: primary is the logo red (deep crimson), with white and a dark
  navy/charcoal for text. Only one accent colour.
- Style: clean and modern. Rounded cards, generous spacing, clear headings,
  simple icons (SF Symbols). Keep the existing glass effect, but lighter and less busy.
- Must work well in light and dark mode, meet WCAG AA contrast, and support Dynamic Type.
- Order of work:
  1. Design system (Theme.swift, Glass.swift)
  2. Sign-in screen
  3. Dashboard
  4. Bottom tab bar
  5. The other screens, one at a time
- Style is full Liquid Glass (iOS 26+ `glassEffect`, glass buttons, glass cards) tinted with
  the crimson, with a lighter material fallback on iOS 17–25.
- Feature parity goal: every feature of the Android app (mobile-kotlin, read it with
  `git show HEAD:mobile-kotlin/...`). Phases: 1 design system, 2 navigation shell like
  Android, 3 gate pass + SOS + hostel, then academics tools, community, full chat,
  Skill Wallet + alumni, complaints handling + account + admin tools.
- Plan each step first and wait for approval before editing (phases 1–3 approved to run without asking). After each step,
  build and list what to check in the simulator.
