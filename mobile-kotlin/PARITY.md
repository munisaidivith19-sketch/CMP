# Mobile Kotlin — Parity & Build Guide

## 1. Web ↔ Mobile ↔ Server Parity Rule
Whenever a backend endpoint, role permission, or status enum is added or changed:
1. Update `server/` (model, controller, route, tests).
2. Update `client/` (web UI and RTK Query hooks).
3. Update `mobile-kotlin/` (`core/Api.kt` and the matching screen in `screens/`) in the **same change** so the Android app never renders stale options (e.g., disabled endpoints returning `403`) or misses new statuses.

## 2. Mobile Efficiency & Resilience Rules
- **Debounce live searches**: Use `rememberDebounced(query.trim())` from `ui/Ui.kt` (`250–300ms`) and `keep = false` on autocomplete queries so typing does not spam the API.
- **Keep list pages lean**: Prefer `limit = 20` on initial list queries rather than large unbounded fetches.
- **Cold-start retries**: `Http.kt` retries `GET` requests on network drops and `502`/`503`/`504` responses, and `ErrorState` / `errMsg` show a friendly retry message while the Render server wakes up.

## 3. Local Build Setup (JDK 17)
Gradle requires a **JDK 17** toolchain, and `JAVA_HOME` must point to the JDK root (without `\bin`):
```powershell
$env:JAVA_HOME = "C:\Program Files\Java\jdk-17"
cd mobile-kotlin
.\gradlew.bat compileDebugKotlin
```
