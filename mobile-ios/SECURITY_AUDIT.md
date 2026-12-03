# iOS security audit — 2026-12-03

## Scope and remediation plan

Review the checked-out iOS app and resolved Swift packages. Preserve unrelated staged repository changes. Do not probe production, use real accounts for attacks, or publish changes automatically.

- Fix stale authentication work adopting credentials or returning account data after logout/server changes.
- Scope decrypted chat caches to account, conversation and complete authenticated envelope; clear them on session termination.
- Invalidate pending trip starts when signing out.
- Verify download storage boundaries and network configuration.
- Add regression tests, run the Swift package suite and active Xcode tests, and record outcomes below.
- Inspect applicable Swift build hardening. Do not enable hardware-specific protections without checking binary dependencies and device compatibility.

## Dependency inventory

| Dependency | Resolved version | Pinned commit |
|---|---|---|
| MapLibre iOS binary distribution | 6.31.0 | 13e41ab3d77ff5113e7e5d4ee87803b1f81f5683 |
| Socket.IO Swift | 16.1.1 | 42da871d9369f290d6ec4930636c40672143905b |
| Starscream | 4.0.8 | c6bfd1af48efcc9a9ad203665db12375ba6b145a |

OSV querybatch against these three exact commits returned empty results on 2026-12-03. An empty response means no indexed match, not proof that the packages are vulnerability-free. The MapLibre binary distribution repository is not the renderer source; embedded native dependencies require a separate upstream SBOM review.

Primary sources reviewed:
- https://github.com/maplibre/maplibre-native/security/advisories
- https://github.com/maplibre/maplibre-native/releases
- https://github.com/socketio/socket.io-client-swift/security/advisories
- https://github.com/daltoniam/Starscream/security/advisories
- https://api.osv.dev/v1/querybatch

MapLibre 7.1.0 is available with crash fixes, but is a major release. Do not describe 6.31.0 as a confirmed CVE finding or perform an unvalidated major upgrade. JavaScript Socket.IO/ws CVEs do not automatically apply to the Swift client.

## Build settings baseline

The app uses Swift strict concurrency checking, checked Swift safety, script sandboxing, system TLS validation, and ephemeral API sessions. Enhanced Security and arm64e pointer authentication are not enabled. The app links a precompiled MapLibre XCFramework; arm64e/hardware changes need device and binary-slice validation. Clang-only diagnostic switches do not harden the app's Swift source and are not a substitute for code fixes.

## Confirmed findings and remediation

| Severity | Finding | Remediation | Validation |
|---|---|---|---|
| High | Late refresh/login responses could re-adopt credentials after logout or server change; late logout could clear a newer session. | Session generations invalidate suspended authentication and normal request work. Logout clears local state before the network request. Upload and stream paths also reject stale work. | Controlled late-response tests, including 200 and 401 responses, pass. |
| High | Decrypted text cache keyed only by ephemeral key and IV could bypass authentication of modified ciphertext or return plaintext in another conversation/account. | Cache keys hash account, conversation and the complete sorted encrypted envelope. Session changes clear the cache and cancel key setup. Changed messages invalidate per-thread opened text. | Cross-account, cross-conversation, ciphertext-tamper, reset and history-read tests pass. |
| High | Incomplete participant encryption keys silently fell back to a server-readable message. | Sending now fails with a retry explanation when E2E keys are incomplete; existing history remains readable. | Incomplete-key regression confirms no message POST is made. |
| Medium | A trip start waiting on permission/network could restart location after sign-out; stale uploads/stops could mutate a newer trip. | Trip-generation guards cover startup/resume/stop/flush; sign-out releases permission waiters and invalidates pending starts. | Injected permission-delay/sign-out test passes without requesting location or calling the server. |
| Medium | Direct HTTP configuration bypassed the URL-entry validator; credential-bearing POST redirects could leave the API origin. | Every API request validates the configured base URL. Default API and stream sessions reject origin/scheme/port-changing redirects. System TLS verification remains intact. | HTTP-without-opt-in and redirect-policy tests pass. |
| Medium | Refresh-token persistence failure could still report successful login. | Read-back verification happens before adopting access credentials and user state. | Rejecting-store regression passes. |
| Medium | Downloads buffered entire responses and reserved memory from untrusted Content-Length; weak name suffixes could contain path syntax or collide. | Protected temporary files use bounded 64 KiB chunks, cleanup and cancellation checks; filenames use sanitized extensions and ID hashes; saved paths must remain direct children of the download directory. Signed-file requests use an ephemeral cookie-free session. | Filename/ID traversal and collision tests pass; implementation builds. Live large-download interruption/replacement needs device validation. |

## Validation results

- Xcode build-for-testing succeeded after all source fixes.
- Swift package suite: **137 tests in 26 suites passed**, including session races, crypto vectors, input boundaries, logging redaction and network policy.
- Active Xcode scheme: **30 app/UI tests passed** after encryption/cache/network fixes.
- Added afterward: the trip permission/sign-out test passed separately (31 distinct app/UI tests exercised across these runs).
- git diff --check passed.
- SWIFT_STRICT_MEMORY_SAFETY is enabled and persisted in project.yml. Existing framework/interoperability and Swift 6 concurrency diagnostics remain visible; build success does not resolve these warnings.
- No production attack testing, physical-device security testing, Release signing/archive validation or comprehensive UI walkthrough was performed.

## Recent platform CVEs and applicability

Apple's current bulletin (https://support.apple.com/en-us/149715, November 9, 2026) includes **CVE-2026-111497** in the OS brotli decoder and multiple platform authorization/Bluetooth fixes. These are OS-layer issues, not confirmed vulnerabilities in VEXON's Swift code. Install the supported security update for each device's OS branch; an app source patch does not replace an OS patch. The simulator's older runtime is not a production security validation environment.

See https://support.apple.com/en-us/100100 for current Apple security updates. JavaScript Socket.IO/ws, Grafana Geomap and MapLibre GL JS search hits must not be attributed to this Swift/Native dependency inventory without matching component/version evidence.

## Remaining limits and follow-up

- The embedded native dependencies in MapLibre's binary were not exhaustively enumerated or scanned. Upstream SBOM/source/build review is still required; OSV's distribution-commit result does not cover them.
- MapLibre 7.1.0 contains upstream crash fixes. A major-version upgrade requires separate map rendering, annotation, resource-loading and device validation; no confirmed matching package CVE was established here.
- arm64e/hardware hardening is deferred: the installed MapLibre device binary has only arm64. See xcode-security-settings.md.
- New compiler diagnostics flag existing MapLibre/AVFoundation boundaries, region-isolation patterns and SDK attributed-string key paths. They were not hidden with unsafe annotations; they remain review work.
- Chat now requires all participants to initialize encryption. Legacy clients can still send server-readable messages; enforcing E2E across every platform requires a backend/web/Android policy change. Server-provided public-key authenticity and device revocation need a separate protocol/threat-model review.
- Downloaded study materials remain explicit exports in Documents, available through Files and device-level storage after sign-out. This existing product behavior is not remote access revocation; shared-device policy needs a product decision.
- The Keychain adapter's nonthrowing interface still limits reporting of deletion failures; unlocked/locked-device Keychain error injection and persistence testing remain necessary.
- Backend authorization, session invalidation, rate limits, uploads, push delivery and database security were not audited. No claim of complete vulnerability removal or absence of CVEs is made.
