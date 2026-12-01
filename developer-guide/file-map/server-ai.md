# File map: `server/ai/`

Every tracked file in [`server/ai/`](../../server/ai/). Paths in the "Uses" and "Used by" columns are relative to `server/`. See the chapter [11-ai-assistant.md](../11-ai-assistant.md) for the request flow and operations.

The git-ignored runtime file `ai/.emergency-stop.json` (the emergency-stop lock) is not tracked and so not listed below.

## server/ai/ — code

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [router.js](../../server/ai/router.js) | `createStudyDoubtsRouter()`: student routes `/ai/study-doubts/*` and IT support routes `/console/ai-doubts/*`, body whitelist, rate limits, SSE | `src/middleware/auth.js`, `src/services/privateDocuments.js`, `src/constants.js`, `src/middleware/platform.js`, `src/middleware/rateLimit.js`, `src/middleware/validate.js`, `src/utils/auditLog.js`, `src/models/User.js`, `ai/config.js`, `ai/localStudyAssistant.js`, `ai/credits.js`, `ai/materials.js`, `ai/strikes.js`, `ai/models.js`, `ai/localModelClient.js`, `ai/killSwitch.js` | `src/app.js` (mounted at `/api`); `tests/local-ai-route.test.js` and other local-ai tests |
| [config.js](../../server/ai/config.js) | Reads `LOCAL_AI_*` env vars into the `localAi` settings object (loads `.env` via `src/config/env.js`) | `src/config/env.js` | `ai/router.js`, `ai/localStudyAssistant.js`, `ai/localModelClient.js`, `ai/credits.js`, `ai/strikes.js`, `ai/materials.js`, `ai/killSwitch.js`, `ai/aictl.mjs`, `ai/try-local.mjs` |
| [localStudyAssistant.js](../../server/ai/localStudyAssistant.js) | Main pipeline `askLocal()` (guard → retrieval → cache → credits → model → output guards → save) and conversation list/get/rename/delete | `ai/config.js`, `ai/scopeGuard.js`, `ai/localModelClient.js`, `ai/prompt.js`, `ai/outputGuard.js`, `ai/killSwitch.js`, `ai/strikes.js`, `ai/credits.js`, `ai/materials.js`, `ai/LocalAIConversation.js`, `ai/models.js`, `src/utils/auditLog.js`, `src/models/StudyMaterial.js`, `src/utils/studyMaterialScope.js`, `src/services/ai/sources/index.js`, `src/services/ai/prompts.js` | `ai/router.js`; local-ai tests |
| [localModelClient.js](../../server/ai/localModelClient.js) | Ollama `/api/chat` client: loopback check, fair per-student queue, several instances, timeout, streaming, `LocalAIError`, `abortAll`, `activity`, `setLocalFetch` (tests) | `ai/config.js` | `ai/localStudyAssistant.js`, `ai/router.js`, `ai/killSwitch.js`, `ai/materials.js`, `ai/try-local.mjs`; local-ai tests |
| [scopeGuard.js](../../server/ai/scopeGuard.js) | Input guard (normalisation, categories, multi-turn), refusal texts, `scrubOutput`, `looksSexual`, `looksLikeInjection` | — | `ai/localStudyAssistant.js`, `ai/outputGuard.js`, `ai/materials.js`, `ai/try-local.mjs`; local-ai tests |
| [prompt.js](../../server/ai/prompt.js) | System prompt builder, `instructions.md` loader, `CANARY`, `REFUSAL_LINE`, exam word counts, prompt-leak detector | `ai/instructions.md` (read at runtime) | `ai/localStudyAssistant.js`, `ai/outputGuard.js`, `ai/try-local.mjs`; local-ai tests |
| [outputGuard.js](../../server/ai/outputGuard.js) | Tripwire (canary, secret values, DB host, server paths, tool calls), sexual output check, streaming monitor, loop detector | `ai/prompt.js`, `ai/scopeGuard.js` | `ai/localStudyAssistant.js`; local-ai tests |
| [killSwitch.js](../../server/ai/killSwitch.js) | Emergency stop lock file (`stopState`, `emergencyStop`, `clearStop`), unload models, 3 s file watcher | `ai/config.js`, `ai/localModelClient.js` | `ai/router.js`, `ai/localStudyAssistant.js`, `ai/aictl.mjs`; `tests/local-ai-stop.test.js` |
| [strikes.js](../../server/ai/strikes.js) | Misuse strikes, temporary blocks (`assertNotBlocked`, `addStrike`, `listBlocked`, `unblock`) | `ai/config.js`, `ai/models.js`, `src/utils/auditLog.js` | `ai/localStudyAssistant.js`, `ai/router.js` |
| [credits.js](../../server/ai/credits.js) | Credits: `balance`, `reserve`, `settle`, `grant`, `isCharged`, size and cost rules | `ai/config.js`, `ai/models.js` | `ai/localStudyAssistant.js`, `ai/router.js`; `tests/local-ai-features.test.js` |
| [materials.js](../../server/ai/materials.js) | Attachable study materials: list, access check, indexing, Unit/Part/Question reference finder, retrieval, overview digests | `ai/config.js`, `ai/localModelClient.js`, `ai/scopeGuard.js`, `ai/models.js`, `src/models/StudyMaterial.js`, `src/models/StudyMaterialChunk.js`, `src/utils/studyMaterialScope.js`, `src/services/ai/pdfIndexer.js` | `ai/localStudyAssistant.js`, `ai/router.js`; `tests/local-ai-reference.test.js`, `tests/local-ai-features.test.js` |
| [models.js](../../server/ai/models.js) | Mongoose models `LocalAIUserState`, `LocalAICreditLedger`, `LocalAIAnswerCache`, `LocalAIMaterialDigest` | — (mongoose only) | `ai/router.js`, `ai/localStudyAssistant.js`, `ai/credits.js`, `ai/strikes.js`, `ai/materials.js` |
| [LocalAIConversation.js](../../server/ai/LocalAIConversation.js) | Mongoose model for saved AI Doubts chats (`local_ai_conversations`, TTL) | — (mongoose only) | `ai/localStudyAssistant.js` |

## server/ai/ — command-line tools

| File | What it does (one line) | Uses (local files) | Used by |
|---|---|---|---|
| [aictl.mjs](../../server/ai/aictl.mjs) | Terminal control: `status`, `stop "reason"`, `resume [--yes]`; checks Ollama `/api/ps` | `ai/config.js`, `ai/killSwitch.js` | `server/package.json` scripts `ai:status`, `ai:stop`, `ai:resume` |
| [try-local.mjs](../../server/ai/try-local.mjs) | Ask the local model a question (or run built-in checks) without the app or database | `ai/scopeGuard.js`, `ai/localModelClient.js`, `ai/prompt.js`, `ai/config.js` | run manually: `node ai/try-local.mjs "question"` |
| [install.sh](../../server/ai/install.sh) | Linux installer: Ollama systemd service on 127.0.0.1, CPU/RAM limits, ufw rule, builds `jnn-study`, optional 2nd instance | `ai/Modelfile` | run manually with `sudo bash install.sh` on the server |

## server/ai/ — configuration and documents

| File | What it does (one line) | Uses | Used by |
|---|---|---|---|
| [Modelfile](../../server/ai/Modelfile) | Ollama model definition: `FROM qwen2.5:7b`, temperature 0.2, top_p 0.9, built-in rules | — | `ai/install.sh` (`ollama create jnn-study -f Modelfile`) |
| [instructions.md](../../server/ai/instructions.md) | College teaching-style instructions inserted into the prompt (max 4000 chars, comments ignored) | — | `ai/prompt.js` (path overridable by `LOCAL_AI_INSTRUCTIONS_FILE`); `tests/local-ai-instructions.test.js` |
| [nginx-study-doubts.conf](../../server/ai/nginx-study-doubts.conf) | nginx `location /api/ai/study-doubts/` block: proxy to `127.0.0.1:5000`, no buffering, 300 s timeouts, 16 KB body limit | — | copied by hand into the server's nginx site config |
| [README.md](../../server/ai/README.md) | Operator documentation: model choice, safety layers, credits, install, nginx, endpoints, on/off | — | developers and server admins |

## Outside this folder that depends on it

| File | How it depends on `server/ai/` |
|---|---|
| [server/src/app.js](../../server/src/app.js) | Imports `createStudyDoubtsRouter` from `ai/router.js` and mounts it at `/api` |
| [server/package.json](../../server/package.json) | `ai:status`, `ai:stop`, `ai:resume` scripts run `ai/aictl.mjs` |
| `server/tests/local-ai.test.js`, `local-ai-instructions.test.js`, `local-ai-route.test.js`, `local-ai-stop.test.js`, `local-ai-features.test.js`, `local-ai-reference.test.js` | Tests for this folder |
| [.gitignore](../../.gitignore) | Ignores `server/ai/.emergency-stop.json` |
