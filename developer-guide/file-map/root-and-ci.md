# File map: repository root, `scripts/` and `.github/`

Every tracked file at the repository root, in `scripts/` and in `.github/` (from `git ls-files`). For how these are used, see [15-deployment-operations-testing.md](../15-deployment-operations-testing.md).

## Repository root

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [.gitignore](../../.gitignore) | Keeps secrets, signing keys, uploads, build output, root PDFs, `docs/`, `error_handling/`, `app-builds/` and personal notes out of git | — | git |
| [README.md](../../README.md) | Main project README: overview, setup, configuration, deployment (Render and VPS), runbook, security, testing, API overview | Links to `render.yaml`, workflows, `server/.env.example`, untracked `docs/` | Developers |
| [package.json](../../package.json) | Root helper scripts (`install:all`, `dev`, `build`, `start`, `test`, `seed`, `seed:academic`, `verify:bundle`, `mobile`) that call into `server/`, `client/`, `mobile/` | `server/package.json`, `client/package.json`, `mobile/package.json`, `scripts/verify-bundle.mjs` | Developers |
| [package-lock.json](../../package-lock.json) | Lock file for the root `concurrently` and `mongodb` packages | `package.json` | `npm install` / `npm ci` at root |
| [render.yaml](../../render.yaml) | Render Blueprint for the single `jnn-api` web service: build/start commands, health check, env var names | `server/` (rootDir), `client/` (build) | Render |
| [requirements.txt](../../requirements.txt) | Human-readable dependency list (not pip-installable; versions are stale) | — | Readers only |
| [run-android.bat](../../run-android.bat) | Windows one-click launcher: API, Android emulator `Vexon`, `adb reverse`, Expo dev-client rebuild check, Metro | `server/` (`npm run dev`), `mobile/scripts/native-build-check.js`, `mobile/` | Developers on Windows |

## scripts/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [verify-bundle.mjs](../../scripts/verify-bundle.mjs) | Scans `client/dist` (or a given dir) for secret patterns, `server/.env` secret values and `.map` files; exits 1 on any hit, 2 if the dir is missing | `client/dist/`, `server/.env` (optional, read-only) | `npm run verify:bundle` (root), `.github/workflows/ci.yml` |

## .github/workflows/

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [ci.yml](../../.github/workflows/ci.yml) | On PRs/pushes to main: `npm audit` (server, client); server tests on a `mongo:7` service; client build; error-catalogue checks; bundle secret scan | `server/`, `client/`, `error_handling/` (untracked!), `scripts/verify-bundle.mjs` | GitHub Actions |
| [ios.yml](../../.github/workflows/ios.yml) | On `mobile-ios/**` pushes: XcodeGen, VEXONKit `swift test`, unsigned simulator build, unit/UI tests, screenshot, Appetize.io zip | `mobile-ios/Scripts/generate-project.sh`, `mobile-ios/Packages/VEXONKit`, `mobile-ios/` | GitHub Actions (macOS) |
| [keep-alive.yml](../../.github/workflows/keep-alive.yml) | Twice each morning (~05:32/05:47 IST) curls `/api/health` to wake the Render free instance | Pairs with `server/src/utils/keepAlive.js` | GitHub Actions (cron) |
| [secret-scan.yml](../../.github/workflows/secret-scan.yml) | gitleaks over full git history on PRs and pushes to main | — | GitHub Actions |
| [zap-baseline.yml](../../.github/workflows/zap-baseline.yml) | Weekly passive OWASP ZAP scan of `ZAP_STAGING_URL`; skipped when unset | — | GitHub Actions (cron) |

## Not tracked (for reference)

`cluade.md`, `PROMPT.MD`, `skills-lock.json`, `.claude/`, `.vscode/`, `.idea/`, `HOSTINGER_SETUP.pdf`, `Login_Security_Report.pdf`, `app-builds/`, `docs/`, `error_handling/` are git-ignored. `testing/REPORT.md` is untracked and not ignored. See section 7 of the chapter.
