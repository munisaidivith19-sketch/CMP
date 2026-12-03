# Publishing JNN on the App Store

How to get the iOS app (display name **JNN**, bundle id `com.vexon.campus`,
version 1.0.0 build 1) from this repo onto the App Store. It is the iPhone
counterpart of the Play Store app.

## What is already prepared in the repo

| Item | Where | State |
|---|---|---|
| App icon (1024 px, JNN seal) | `VEXON/Resources/Assets.xcassets/AppIcon.appiconset` | Ready |
| Launch screen | `Info.plist` → `UILaunchScreen` | Ready |
| Permission texts (camera, location, one-time precise location) | `Info.plist` | Ready |
| Privacy manifest (data collected, required-reason APIs) | `VEXON/Resources/PrivacyInfo.xcprivacy` | Ready, review it with the college |
| Export compliance flag | `Info.plist` → `ITSAppUsesNonExemptEncryption = NO` | Confirm (see step 6) |
| Release server, HTTPS only | `Config/Release.xcconfig` → `https://tech.jnn.edu.in` | Ready |
| iPhone only, portrait, iOS 17 or later (iPhone XS / XR and newer, including iPhone 12 onwards) | `project.yml` | Ready |
| One-command archive and .ipa | `Scripts/archive-appstore.sh` | Ready |

## 1. Apple Developer account (once)

1. Enrol at <https://developer.apple.com/programs/enroll/> (USD 99 / year).
   Enrol as an **Organization** in the name of J.N.N Institute of Engineering
   so the store shows the college as the seller. This needs a **D-U-N-S number**
   (free from Dun & Bradstreet, takes a few days) and someone who can sign for
   the college.
2. In Xcode → Settings → Accounts, sign in with that Apple ID.
3. Note the **Team ID** (10 characters) from <https://developer.apple.com/account> → Membership.

## 2. Bundle id and team on this Mac

1. Copy `Config/Local.xcconfig.example` to `Config/Local.xcconfig` (it is git-ignored) and set:

   ```
   VEXON_DEVELOPMENT_TEAM = ABCDE12345
   ```

2. Decide the bundle id **before the first upload — it can never change afterwards**.
   The default is `com.vexon.campus`. If the college prefers its own domain, add to
   `Local.xcconfig`, for example `VEXON_BUNDLE_ID = in.edu.jnn.campus`.
3. At <https://developer.apple.com/account/resources/identifiers> register that
   bundle id (Xcode can also create it automatically on the first archive).
   Turn on **Push Notifications** if Alerts should arrive while the app is closed
   (see "Push notifications" below).

## 3. Create the app in App Store Connect

<https://appstoreconnect.apple.com> → Apps → **+** → New App:

| Field | Value |
|---|---|
| Platform | iOS |
| Name | JNN (or "JNN Campus" if "JNN" is taken; the name on the home screen stays JNN) |
| Primary language | English (India) |
| Bundle ID | the one from step 2 |
| SKU | `jnn-campus-ios` |
| User access | Full access |

## 4. Build and upload

Either way works:

**A. Xcode (simplest)**

1. `bash Scripts/generate-project.sh`, then open `VEXON.xcodeproj`.
2. Choose the scheme **VEXON** and the destination **Any iOS Device (arm64)**.
3. Product → **Archive**. When it finishes, the Organizer opens.
4. **Distribute App** → **App Store Connect** → **Upload** → keep automatic signing → Upload.

**B. Terminal**

```
bash Scripts/archive-appstore.sh
```

This writes `build/AppStore/VEXON.ipa`. Upload it with Apple's free
**Transporter** app (Mac App Store): sign in, drag the .ipa in, Deliver.

After 10–30 minutes the build appears in App Store Connect → TestFlight.

**Every new upload needs a higher build number.** Raise `CURRENT_PROJECT_VERSION`
in `project.yml` (1 → 2 → 3 …), and `MARKETING_VERSION` (1.0.0 → 1.0.1) for each
public release, then regenerate the project.

## 5. Test with TestFlight first

App Store Connect → TestFlight:

- Internal testing: add college staff by Apple ID (up to 100, no review).
- External testing: add students by email or a public link (a short beta review first).

Test with test accounts only — never real student data. Check sign-in, Home,
gate pass, bus tracking (day scholar), chat, study materials, alerts.

## 6. Store listing and the questionnaires

App Store Connect → the app → the 1.0 version:

**Screenshots** (required): at least 3 for the **6.9-inch iPhone** size
(1320 × 2868 or 1290 × 2796). The "iPhone 16 Pro Max" simulator produces the right
size: run the app, then File → Save Screen (⌘S). Use a test account and no real names.

**Text**

- Subtitle (30 chars): `J.N.N Institute of Engineering`
- Promotional text / Description: what students and staff can do — attendance,
  timetable and exams, gate pass, bus tracking, campus chat, study materials with
  the Study Assistant, announcements, events, clubs, complaints, achievements,
  alumni network. Say that a J.N.N college account is required.
- Keywords: `JNN,college,campus,attendance,gate pass,bus,timetable,students`
- Support URL: the college website contact page.
- Privacy Policy URL: `https://tech.jnn.edu.in/privacy-policy` (the web app's public policy page — open it to check).
- Category: **Education** (secondary: Productivity).

**App Privacy** (must match `PrivacyInfo.xcprivacy`): Data is collected, linked to
the user, **not** used for tracking, purpose **App Functionality** only:
Contact Info → Name, Email Address, Phone Number; Location → Precise Location;
User Content → Emails or Text Messages, Photos or Videos, Other User Content;
Identifiers → User ID.

**Age rating**: answer the questionnaire honestly; campus chat and discussions are
user-generated content, so expect **12+** or **13+**.

**Export compliance**: the app only uses HTTPS and Apple's own CryptoKit (for chat
end-to-end encryption), which is why `ITSAppUsesNonExemptEncryption` is `NO` and
App Store Connect will not ask on every upload. This is a legal declaration — the
college should confirm it. If the app is offered in France, Apple may ask for the
French encryption declaration.

**Pricing and availability**: Free; India (or all countries).

## 7. App Review notes (important — the app needs a college login)

Under **App Review Information**:

- **Sign-in required**: give a working **test student** account and, ideally, a
  **test staff** account, with passwords, that will stay active during review.
  Reviewers reject apps they cannot sign in to (Guideline 2.1).
- Notes, for example:

  > JNN is the official app of J.N.N Institute of Engineering for its students,
  > staff and alumni. Accounts are created by the college; there is no public
  > sign-up, so account deletion is handled by the college administration (see the
  > Privacy Policy). Location: shown on the bus map when the user taps "My location";
  > read once with precise location to confirm a student is back on campus after a
  > gate pass; and, only for transport staff who start a bus trip, shared in the
  > background until they end the trip (this is why the app uses background
  > location). Camera: gate pass QR scanning and optional photo attachments.

Then **Add for Review** → **Submit**. Review usually takes 1–3 days.

### Points App Review may raise

- **Background location** (Guideline 2.5.4): keep the explanation above; bus trip
  sharing must stay visible to the staff member (iOS shows the blue location pill).
- **User-generated content** (Guideline 1.2): chat and discussions may prompt a
  request for a way to report content and block users. If asked, point to the
  college's moderation (admins can remove posts) or add a Report action.
- **Limited audience**: if Apple says the app is only for one institution, choose
  **Unlisted app distribution** (App Store Connect → request link) or **Apple
  Business Manager / School Manager custom app** — same build, not searchable.

## Push notifications

Alerts already work while the app is open (live updates over the socket). For
notifications while the app is closed, three things are needed together:

1. The Push Notifications capability on the bundle id (step 2) and an
   `aps-environment` entitlement in the app (add `entitlements:` for the VEXON
   target in `project.yml`, then regenerate).
2. An APNs key (.p8) from the developer account, given to the server (never
   committed — `*.p8` is git-ignored).
3. The server sending to iOS device tokens.

Until then the app works normally; it just does not wake for alerts.

## Each later release

1. Raise `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in `project.yml`.
2. `bash Scripts/archive-appstore.sh` (or Archive in Xcode) and upload.
3. TestFlight check → new version in App Store Connect → "What's New" text → Submit.
