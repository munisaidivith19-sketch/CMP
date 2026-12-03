# Xcode security settings decisions — 2026-12-03

The VEXON application is Swift source with Swift packages and a precompiled MapLibre XCFramework.

| Setting or protection | Decision | Evidence or rationale |
|---|---|---|
| SWIFT_STRICT_MEMORY_SAFETY | Enabled on VEXON | Applied in Xcode and persisted in project.yml; build succeeds. Diagnostics remain visible for unsafe framework boundaries and existing concurrency issues. |
| SWIFT_STRICT_CONCURRENCY | Already complete | Verified through GetTargetBuildSettings. |
| SWIFT_DISABLE_SAFETY_CHECKS | Already NO | Checked Swift memory safety remains enabled. |
| ENABLE_USER_SCRIPT_SANDBOXING | Already YES | Verified through GetTargetBuildSettings. |
| ENABLE_ENHANCED_SECURITY and pointer authentication | Deferred | Installed MapLibre device XCFramework contains arm64 only, not arm64e. Enabling an additional app slice before obtaining compatible dependency binaries would break linking. |
| Hardware tagging / checked pointer arithmetic entitlements | Deferred | Hardware-specific protections require compatible dependency builds, signing, and tests on supported physical hardware. No entitlement changes were made. |
| Clang-only analyzer warnings | Not applied to Swift-only app source | They would not check the Swift implementation or retroactively harden the precompiled MapLibre binary. |
| Swift 6 language-mode migration | Deferred | Existing SDK key-path, MapLibre annotation, AVFoundation and region-isolation warnings need a dedicated migration with runtime checks; diagnostics are not silenced. |

The new strict-memory diagnostics do not demonstrate an exploitable vulnerability by themselves. Unsafe C/Objective-C interoperability must be reviewed at its boundary rather than merely annotated to hide a warning.

Retest Release archives and physical-device flows before distributing. Simulator builds do not prove arm64e, allocator, tagging, signing or runtime protections.
