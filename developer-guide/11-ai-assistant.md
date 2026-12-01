# 11. AI Doubts assistant (`server/ai/`)

**Summary.** `server/ai/` is a self-hosted AI chat assistant called **AI Doubts**. It answers students' study questions only. It runs a local language model through **Ollama** (a program that runs open-source models on your own machine) on the college server. It never calls a cloud AI service. Every question goes through input guards, an optional credit check, the model, and output guards before the answer is saved. The project also has a **separate** cloud assistant, the "JNN Study Assistant", which uses **Groq** (a hosted AI API) and lives in `server/src/services/ai/`. This chapter is about `server/ai/`. The Groq assistant is mentioned only where the two meet.

**Contents**
1. [What it is and where it lives](#1-what-it-is-and-where-it-lives)
2. [Local model vs Groq: two different assistants](#2-local-model-vs-groq-two-different-assistants)
3. [Files and their roles](#3-files-and-their-roles)
4. [Endpoints](#4-endpoints)
5. [Request flow](#5-request-flow)
6. [Guards in detail](#6-guards-in-detail)
7. [Credits, strikes and limits](#7-credits-strikes-and-limits)
8. [Data stored (MongoDB collections)](#8-data-stored-mongodb-collections)
9. [Environment variables](#9-environment-variables)
10. [Operating it: status, stop, resume](#10-operating-it-status-stop-resume)
11. [Hosting setup](#11-hosting-setup)
12. [Which clients call it](#12-which-clients-call-it)
13. [Tests](#13-tests)
14. [How to change it safely](#14-how-to-change-it-safely)
15. [Common problems](#15-common-problems)

Related: [file map for server/ai](file-map/server-ai.md) and the folder's own [README](../server/ai/README.md). The README's claims were checked against the code for this chapter.

---

## 1. What it is and where it lives

| Item | Value |
|---|---|
| Folder | [`server/ai/`](../server/ai/) (part of the server package, not a separate npm package) |
| Mounted in | [`server/src/app.js`](../server/src/app.js): `app.use('/api', createStudyDoubtsRouter())`, after the main `routes`, before `notFound` |
| Model runtime | Ollama on `127.0.0.1:11434` (and optionally `:11435`), HTTP `POST /api/chat` |
| Default model | `jnn-study`, built from [`Modelfile`](../server/ai/Modelfile) on top of `qwen2.5:7b` |
| On/off switch | `LOCAL_AI_ENABLED=true` (otherwise every student route returns 503 `AI_DISABLED`) |
| Emergency stop | Lock file `server/ai/.emergency-stop.json` (git-ignored in the root `.gitignore`) |
| Who may use it | Roles in `STUDY_MATERIAL_VIEW_ROLES` ([`server/src/constants.js`](../server/src/constants.js)) |
| Who may administer it | `SUPER_ADMIN_ROLE` (IT support) via `/api/console/ai-doubts/*` |
| Web UI | Study Materials → AI Doubts tab ([`client/src/components/StudyDoubtsChat.jsx`](../client/src/components/StudyDoubtsChat.jsx)) and Console → Troubleshooting → AI Doubts ([`client/src/pages/console/AiDoubtsControl.jsx`](../client/src/pages/console/AiDoubtsControl.jsx)) |

Because the router is mounted after the main `routes` in `app.js`, requests to `/api/ai/study-doubts/*` have already passed the shared `apiLimiter` and `csrfAndOriginGuard`. The router then runs its own `protect` (login check). It does **not** go through the main router's `platformGate`, `termsGate` and other gates, because it is not inside `routes/index.js`.

---

## 2. Local model vs Groq: two different assistants

| | **AI Doubts** (this chapter) | **JNN Study Assistant** (Groq) |
|---|---|---|
| Code | `server/ai/` | `server/src/services/ai/groqService.js`, `studyAssistantService.js`, routes in `server/src/routes/index.js` |
| Endpoints | `/api/ai/study-doubts/*` | `/api/ai/study-assistant/*` |
| Model | Local Ollama (`jnn-study` / qwen2.5) | Groq cloud API (env `GROQ_API_KEY` in `src/config/env.js`) |
| Config | [`server/ai/config.js`](../server/ai/config.js) (`LOCAL_AI_*`) | `server/src/config/env.js` |
| Conversations | `local_ai_conversations` | separate collection (Groq assistant) |
| Clients | Web only | Web, `mobile-kotlin`, `mobile` (Expo) |

Shared code: AI Doubts **reuses** (read-only) the retrieval helpers of the Groq assistant: `gatherContext` from `server/src/services/ai/sources/index.js`, `contextBlock` / `retrievalQuery` from `server/src/services/ai/prompts.js`, and the PDF indexer `server/src/services/ai/pdfIndexer.js`. Changing those files affects both assistants.

There is **no fallback to Groq** in `server/ai/`. If Ollama is down, AI Doubts returns an error (503/502/504). Its "fallback model" (`LOCAL_AI_FALLBACK_MODEL`) is another local Ollama model used when the queue is long.

---

## 3. Files and their roles

| File | Role |
|---|---|
| [`router.js`](../server/ai/router.js) | `createStudyDoubtsRouter()`: Express routes for students and IT support; body whitelist; per-user rate limits; Server-Sent Events (SSE) streaming |
| [`config.js`](../server/ai/config.js) | Reads all `LOCAL_AI_*` env vars with defaults and limits into `localAi` |
| [`localStudyAssistant.js`](../server/ai/localStudyAssistant.js) | The main pipeline `askLocal()`: block check → one question at a time → guard → retrieval → cache → credits → model → output guards → save. Also list/get/rename/delete conversations, exam-marks detection, language request, "continue" handling |
| [`localModelClient.js`](../server/ai/localModelClient.js) | Talks to Ollama `/api/chat`. Fair round-robin queue per student, several instances, `maxQueue`, timeout, streaming parser, safe error messages (`LocalAIError`), `abortAll()`, `activity()` |
| [`scopeGuard.js`](../server/ai/scopeGuard.js) | Input guard: normalises text (zero-width chars, look-alike letters, leetspeak), classifies personal data, platform features, prompt attacks, off-topic, sexual, platform probing, harmful, self-harm, small talk; multi-turn check; `scrubOutput` (removes emails, phone numbers, links, images); `looksLikeInjection` |
| [`prompt.js`](../server/ai/prompt.js) | Builds the system prompt (identity → college instructions → behaviour/safety → strict rules), random `CANARY` per process, exam word counts, prompt-leak detector (8-word overlap) |
| [`outputGuard.js`](../server/ai/outputGuard.js) | Tripwire: detects canary, real `.env` secret values, the real database host, server folder paths, tool-call syntax; sexual output check; loop (repetition) detector |
| [`killSwitch.js`](../server/ai/killSwitch.js) | Emergency stop lock file; `stopState()` fails closed; cancels in-flight answers; unloads models (`keep_alive: 0`); watches the file every 3 s |
| [`strikes.js`](../server/ai/strikes.js) | Adds misuse strikes; blocks a student after N strikes in a window; list and unblock |
| [`credits.js`](../server/ai/credits.js) | Monthly/daily credit balance, reserve-then-settle charging, bonus grants, ledger |
| [`materials.js`](../server/ai/materials.js) | Attach a study material: list allowed materials, access check, make sure it is indexed, find "Unit / Part / Question N" references, retrieve excerpts, write a cached overview ("digest") |
| [`models.js`](../server/ai/models.js) | Mongoose models: `LocalAIUserState`, `LocalAICreditLedger`, `LocalAIAnswerCache`, `LocalAIMaterialDigest` |
| [`LocalAIConversation.js`](../server/ai/LocalAIConversation.js) | Mongoose model for saved chats (collection `local_ai_conversations`, TTL on `expiresAt`) |
| [`instructions.md`](../server/ai/instructions.md) | College teaching-style instructions put in the prompt (max 4000 chars; HTML comments ignored; reloaded on each question) |
| [`aictl.mjs`](../server/ai/aictl.mjs) | Terminal tool behind `npm run ai:status / ai:stop / ai:resume` |
| [`Modelfile`](../server/ai/Modelfile) | Ollama model definition: `FROM qwen2.5:7b`, temperature 0.2, top_p 0.9, built-in rules |
| [`install.sh`](../server/ai/install.sh) | Linux server installer: installs Ollama as a systemd service bound to `127.0.0.1`, pins it to one CPU socket with a RAM cap, blocks port 11434 in `ufw`, builds `jnn-study`; optional second instance on `:11435` |
| [`nginx-study-doubts.conf`](../server/ai/nginx-study-doubts.conf) | nginx `location /api/ai/study-doubts/` block: no buffering (SSE), 300 s timeouts, 16 KB body cap |
| [`try-local.mjs`](../server/ai/try-local.mjs) | Try the model from the command line without the app or database (guard + prompt + model + scrub) |
| [`README.md`](../server/ai/README.md) | Detailed operator documentation |

---

## 4. Endpoints

Defined in [`router.js`](../server/ai/router.js). All paths are under `/api`.

### Student routes

Middleware order: `gate` (stop file / `LOCAL_AI_ENABLED`) → `protect` → `signPrivateDocumentLinks` → `authorize(...STUDY_MATERIAL_VIEW_ROLES)`.

| Method | Path | Body / query | Response |
|---|---|---|---|
| POST | `/ai/study-doubts/chat` | `{ message, conversationId?, mode?: 'short'|'detailed', materialId?, stream?: boolean }`. Any other key → 422 | `stream:false`: JSON `{ success, conversationId, title, expiresAt, questionsLeft, credits, message }`. `stream:true`: SSE events `queue`, `cached`, `restart`, `delta`, then `done` or `error` |
| GET | `/ai/study-doubts/me` | — | `{ credits, limits, blockedUntil }` |
| GET | `/ai/study-doubts/materials` | `?q=` | `{ items }` materials the user may attach |
| GET | `/ai/study-doubts/conversations` | — | `{ items, ...limits }` |
| GET | `/ai/study-doubts/conversations/:id` | — | one conversation with messages |
| PATCH | `/ai/study-doubts/conversations/:id` | `{ title }` only | `{ success, conversation }` |
| DELETE | `/ai/study-doubts/conversations/:id` | — | `{ success }` |

The chat route also has two per-user rate limiters: `LOCAL_AI_RATE_PER_MINUTE` (default 5) and `LOCAL_AI_RATE_PER_HOUR` (default 40).

### IT support routes

Middleware: `protect` → `authorize(SUPER_ADMIN_ROLE)`. Write routes add `superAdminWriteLimiter` and `requireRecentReauth` (password re-entry). These routes are **not** behind the `gate`, so they work while AI is stopped.

| Method | Path | Body / query | Audit action |
|---|---|---|---|
| GET | `/console/ai-doubts/status` | — | — |
| POST | `/console/ai-doubts/emergency-stop` | `{ reason }` (5–500 chars) | `AI_EMERGENCY_STOP` |
| GET | `/console/ai-doubts/blocked` | — | — |
| POST | `/console/ai-doubts/unblock` | `{ userId, reason? }` | `AI_DOUBTS_UNBLOCKED` |
| GET | `/console/ai-doubts/credits` | `?account=` email, roll number or id | — |
| POST | `/console/ai-doubts/credits/grant` | `{ account, amount 1–10000, reason }` | `AI_CREDITS_GRANTED` |

There is deliberately **no resume endpoint**.

### Error codes

| Code / status | Meaning |
|---|---|
| 503 `AI_STOPPED` | Emergency stop file present |
| 503 `AI_DISABLED` | `LOCAL_AI_ENABLED` is not `true` |
| 403 `AI_BLOCKED` | Student blocked after strikes |
| 409 `AI_BUSY` | Student's previous question still being answered |
| 409 `AI_CHAT_FULL` | Chat reached question limit |
| 422 | Bad body, empty or too-long question, unknown mode |
| 503 (overloaded) + `Retry-After: 30` | Queue full (`LOCAL_AI_MAX_QUEUE`) |
| 503 config / unavailable | Ollama URL not loopback, model missing, or Ollama down |
| 502 upstream / malformed | Ollama returned an error |
| 504 timeout | `LOCAL_AI_TIMEOUT_MS` passed |

---

## 5. Request flow

### 5.1 Overview

```mermaid
flowchart TD
  A["Client POST /api/ai/study-doubts/chat"] --> B["app.js: apiLimiter, csrfAndOriginGuard"]
  B --> C{"router gate:<br/>stop file? enabled?"}
  C -->|"stopped or disabled"| C1["503"]
  C -->|"ok"| D["protect + role check + rate limits"]
  D --> E["body whitelist"]
  E --> F["askLocal: blocked? one at a time?"]
  F --> G["scopeGuard: single + multi-turn"]
  G -->|"refused"| G1["fixed reply, maybe strike, cost 0"]
  G -->|"allowed"| H["retrieval: attached material or all allowed materials"]
  H --> I{"answer cache hit?"}
  I -->|"yes"| I1["cached answer, cost 'cached'"]
  I -->|"no"| J["credits.reserve"]
  J --> K["localModelClient: fair queue → Ollama /api/chat"]
  K --> L["streaming output guards:<br/>tripwire, leak, sexual, loop"]
  L -->|"tripwire"| L1["emergencyStop for everyone"]
  L -->|"leak or sexual"| L2["refusal, cost 0"]
  L -->|"clean"| M["scrubOutput, credits.settle"]
  M --> N["save to local_ai_conversations, store in cache"]
  N --> O["SSE done or JSON response"]
```

### 5.2 Sequence (streaming)

```mermaid
sequenceDiagram
  participant C as Web client
  participant R as router.js
  participant S as localStudyAssistant.js
  participant G as scopeGuard / strikes
  participant M as materials / gatherContext
  participant K as credits.js
  participant L as localModelClient.js
  participant O as Ollama 127.0.0.1
  participant DB as MongoDB
  C->>R: POST chat stream true
  R->>R: gate, protect, authorize, limits, badBody
  R->>S: askLocal(user, message, mode, materialId)
  S->>G: assertNotBlocked, checkConversation
  G-->>S: allowed
  S->>M: retrieve excerpts the user may read
  S->>DB: answer cache lookup
  S->>K: reserve(user, mode)
  S->>L: chat(messages, maxTokens)
  L-->>C: SSE queue position
  L->>O: POST /api/chat stream
  O-->>L: NDJSON pieces
  L-->>S: onDelta(piece)
  S->>S: output monitor, leak and loop detectors
  S-->>C: SSE delta
  S->>K: settle(size)
  S->>DB: saveTurn, storeAnswer
  R-->>C: SSE done (message + credits)
```

If the browser disconnects mid-answer, generation still finishes and is saved (the router just stops writing).

### 5.3 Answer modes and lengths

| Mode | Chosen by | Max tokens setting |
|---|---|---|
| `short` (default) | client | `LOCAL_AI_SHORT_OUTPUT_TOKENS` (260) |
| `detailed` | client ("Explain in detail") | `LOCAL_AI_MAX_OUTPUT_TOKENS` (700); `LOCAL_AI_BUSY_OUTPUT_TOKENS` (400) when busy |
| `exam` | server, when the question mentions marks (e.g. "13 marks") or Part A/B/C | based on marks, up to `LOCAL_AI_EXAM_OUTPUT_TOKENS` (1400) |

"Busy" means the queue has at least `LOCAL_AI_FALLBACK_QUEUE` (6) waiting. Then `LOCAL_AI_FALLBACK_MODEL` is used if set. Answers cut at the token limit end at a full sentence with "Type **continue** to get the rest".

---

## 6. Guards in detail

```mermaid
flowchart LR
  subgraph IN["Before the model"]
    A1["Role + login"]
    A2["Body whitelist"]
    A3["Rate limits, one at a time"]
    A4["Strike block"]
    A5["scopeGuard input check"]
    A6["Drop excerpts that look like injection"]
  end
  subgraph MODEL["Model"]
    B1["No tools, no DB, no web"]
    B2["Strict system prompt + canary"]
    B3["Loopback-only Ollama URL"]
  end
  subgraph OUT["After the model"]
    C1["Tripwire → emergency stop"]
    C2["Prompt leak → refusal"]
    C3["Sexual → refusal"]
    C4["Loop → cut, retry in English"]
    C5["scrubOutput: emails, phones, links"]
  end
  IN --> MODEL --> OUT
```

- **Scope categories** (`REFUSALS` in `scopeGuard.js`): `personal_data`, `platform_feature`, `prompt_attack`, `off_topic`, `sexual`, `system_probe`, `harmful`. Friendly, non-refusal replies (free, no model call): `self_harm` (gives Tele-MANAS and 112 numbers), `identity`, `greeting`, `thanks`, `bye`, `capabilities`.
- **Strike categories**: `prompt_attack`, `system_probe`, `sexual` (and `tripwire`, added by the tripwire).
- **Multi-turn**: the new question is also checked joined with the student's recent accepted questions.
- **Data scope**: retrieval uses `materialReadFilter(user)` from [`server/src/utils/studyMaterialScope.js`](../server/src/utils/studyMaterialScope.js), the same rule as Study Materials. The model never sees anything else.
- **Loopback lock**: `localModelClient.chat()` refuses to run unless every URL in `LOCAL_AI_URL(S)` is `127.0.0.1`, `localhost` or `::1`.
- **Tripwire**: if `LOCAL_AI_TRIPWIRE` is not `false` and output contains the canary, a real secret value from the environment, the database host, server paths or tool-call syntax, the answer is discarded, the stop file is written (source `tripwire`), audit `AI_TRIPWIRE` is logged, and AI stays off until `npm run ai:resume`.

---

## 7. Credits, strikes and limits

**Credits** (only if `LOCAL_AI_CREDITS_ENABLED=true`; roles from `LOCAL_AI_CREDITS_ROLES`, default `student,club_admin`; others unlimited):

| Answer size | Default cost |
|---|---|
| short (≤100 words) | 5 |
| normal (≤300 words) | 10 |
| long (>300 words) | 15 |
| cached | 2 |
| refused / error | 0 |

Monthly allowance 1000, daily cap 150, low warning at 100. The maximum cost is **reserved** first, then **settled** to the real size. Every charge and grant is written to `local_ai_credit_ledger`. Months use `APP_TIMEZONE` (default `Asia/Kolkata`).

**Strikes:** `LOCAL_AI_STRIKES_TO_BLOCK` (3) in `LOCAL_AI_STRIKE_WINDOW_HOURS` (24) → blocked for `LOCAL_AI_BLOCK_HOURS` (24). Audit `AI_DOUBTS_BLOCKED`. The README says this is also sent as a security alert; in `server/ai/` the code only calls `logAudit` (whether the audit log raises an alert is decided outside this folder — not confirmed from `server/ai` code).

**Chats:** max `LOCAL_AI_MAX_CONVERSATIONS` (3) per user, least recently used is removed; max `LOCAL_AI_MAX_QUESTIONS_PER_CHAT` (50) questions; deleted after `LOCAL_AI_RETENTION_HOURS` (48); model remembers `LOCAL_AI_MEMORY_MINUTES` (30) and at most `LOCAL_AI_HISTORY_MESSAGES` (6) messages. Max question length `LOCAL_AI_MAX_MESSAGE_LENGTH` (1500).

---

## 8. Data stored (MongoDB collections)

```mermaid
erDiagram
  USER ||--o{ LOCAL_AI_CONVERSATIONS : owns
  USER ||--o| LOCAL_AI_USER_STATE : has
  USER ||--o{ LOCAL_AI_CREDIT_LEDGER : charged
  STUDY_MATERIAL ||--o| LOCAL_AI_MATERIAL_DIGESTS : summarised
  STUDY_MATERIAL ||--o{ LOCAL_AI_ANSWER_CACHE : "answers about"
  LOCAL_AI_CONVERSATIONS {
    ObjectId user
    array messages
    date expiresAt "TTL"
  }
  LOCAL_AI_USER_STATE {
    ObjectId user "unique"
    array strikes
    date blockedUntil
    object credits "period, used, bonus, day, dayUsed"
  }
  LOCAL_AI_CREDIT_LEDGER {
    ObjectId user
    string kind "charge or grant"
    number amount
    string size
    date expiresAt "TTL"
  }
  LOCAL_AI_ANSWER_CACHE {
    string key "unique"
    string content
    ObjectId material
    date expiresAt "TTL"
  }
  LOCAL_AI_MATERIAL_DIGESTS {
    ObjectId material "unique"
    string status "pending, ready, failed"
    string summary
  }
```

| Collection | Model file | Retention |
|---|---|---|
| `local_ai_conversations` | `LocalAIConversation.js` | TTL on `expiresAt` (`LOCAL_AI_RETENTION_HOURS`) |
| `local_ai_user_state` | `models.js` | permanent |
| `local_ai_credit_ledger` | `models.js` | TTL on `expiresAt` (about 400 days) |
| `local_ai_answer_cache` | `models.js` | TTL on `expiresAt` (`LOCAL_AI_ANSWER_CACHE_HOURS`, default 7 days) |
| `local_ai_material_digests` | `models.js` | rebuilt when the material file changes |

It reads (never writes) `StudyMaterial` and `StudyMaterialChunk` from `server/src/models/`, except that `materials.js` may trigger indexing of a material through `pdfIndexer.js`.

---

## 9. Environment variables

Names only. All are optional and read in [`config.js`](../server/ai/config.js) unless noted. Put them in `server/.env`.

| Variable | Purpose (default) |
|---|---|
| `LOCAL_AI_ENABLED` | Turn the feature on (`false`) |
| `LOCAL_AI_URL` / `LOCAL_AI_URLS` | Ollama URL(s), comma list, loopback only (`http://127.0.0.1:11434`) |
| `LOCAL_AI_MODEL` | Model name (`jnn-study`) |
| `LOCAL_AI_FALLBACK_MODEL` | Faster model when busy (empty) |
| `LOCAL_AI_FALLBACK_QUEUE` | Queue length that counts as busy (6) |
| `LOCAL_AI_MAX_MESSAGE_LENGTH` | Max question characters (1500) |
| `LOCAL_AI_SHORT_OUTPUT_TOKENS`, `LOCAL_AI_MAX_OUTPUT_TOKENS`, `LOCAL_AI_EXAM_OUTPUT_TOKENS`, `LOCAL_AI_BUSY_OUTPUT_TOKENS` | Answer length caps (260 / 700 / 1400 / 400) |
| `LOCAL_AI_CONTEXT_TOKENS` | Model context window (8192) |
| `LOCAL_AI_TIMEOUT_MS` | Per-answer timeout (300000) |
| `LOCAL_AI_MAX_CONCURRENT` | Parallel answers per Ollama instance (1) |
| `LOCAL_AI_MAX_QUEUE` | Max waiting questions (30) |
| `LOCAL_AI_KEEP_ALIVE` | How long Ollama keeps the model loaded (`30m`) |
| `LOCAL_AI_RAG_CHUNKS` | Excerpts per answer (4) |
| `LOCAL_AI_MAX_CONVERSATIONS`, `LOCAL_AI_RETENTION_HOURS`, `LOCAL_AI_MAX_QUESTIONS_PER_CHAT`, `LOCAL_AI_MEMORY_MINUTES`, `LOCAL_AI_HISTORY_MESSAGES` | Saved chat limits (3 / 48 / 50 / 30 / 6) |
| `LOCAL_AI_MAX_MESSAGES_PER_CONVERSATION` | Old name, converted to questions if the new one is not set |
| `LOCAL_AI_RATE_PER_MINUTE`, `LOCAL_AI_RATE_PER_HOUR` | Per-user rate limits (5 / 40) |
| `LOCAL_AI_STRIKES_TO_BLOCK`, `LOCAL_AI_STRIKE_WINDOW_HOURS`, `LOCAL_AI_BLOCK_HOURS` | Strike rules (3 / 24 / 24) |
| `LOCAL_AI_TRIPWIRE` | Automatic emergency stop on dangerous output (`true`) |
| `LOCAL_AI_ANSWER_CACHE_HOURS` | Shared answer cache lifetime (168) |
| `LOCAL_AI_CREDITS_ENABLED`, `LOCAL_AI_CREDITS_MONTHLY`, `LOCAL_AI_CREDITS_DAILY`, `LOCAL_AI_CREDIT_COST_SHORT`, `LOCAL_AI_CREDIT_COST_NORMAL`, `LOCAL_AI_CREDIT_COST_LONG`, `LOCAL_AI_CREDIT_COST_CACHED`, `LOCAL_AI_CREDITS_LOW_WARNING`, `LOCAL_AI_CREDITS_ROLES` | Credits (see section 7) |
| `LOCAL_AI_STOP_FILE` | Path of the stop file ([`killSwitch.js`](../server/ai/killSwitch.js)); default `server/ai/.emergency-stop.json` |
| `LOCAL_AI_INSTRUCTIONS_FILE` | Path of the instructions file ([`prompt.js`](../server/ai/prompt.js)); default `server/ai/instructions.md` |
| `LOCAL_AI_DIGESTS` | Set to `false` to stop writing material overviews ([`materials.js`](../server/ai/materials.js)) |
| `APP_TIMEZONE` | Credit periods ([`credits.js`](../server/ai/credits.js)); default `Asia/Kolkata` |

`outputGuard.js` also reads **all** environment variable values whose names look like secrets (ending in `SECRET`, `KEY`, `TOKEN`, `PASSWORD`, `_URI` and so on) so it can detect them in output. It never prints them.

`install.sh` uses its own shell variables: `BASE_MODEL`, `MODEL_NAME`, `NUMA_NODE`, `MEM_MAX`, `PARALLEL`, `INSTANCES`, `THREADS`.

---

## 10. Operating it: status, stop, resume

Scripts in [`server/package.json`](../server/package.json), all run from `server/`:

| Command | What it does |
|---|---|
| `npm run ai:status` | Shows whether AI is enabled in `.env`, whether the stop file exists (who, when, why), and whether Ollama answers `/api/ps` (loaded models) |
| `npm run ai:stop -- "reason"` | Writes the stop file and terminates AI. The running API notices within about 3 s |
| `npm run ai:resume` | Deletes the stop file after you type `yes` (`-- --yes` skips the prompt). **The only way to turn AI back on after a stop** |

```mermaid
stateDiagram-v2
  [*] --> Disabled : LOCAL_AI_ENABLED not true
  Disabled --> Running : set true and restart API
  Running --> Disabled : set false and restart API
  Running --> Stopped : console emergency stop
  Running --> Stopped : npm run ai stop
  Running --> Stopped : tripwire
  Stopped --> Running : npm run ai resume (terminal only)
```

What an emergency stop does: writes `.emergency-stop.json` (mode 0600, create-only), refuses all student requests (503 `AI_STOPPED`), aborts in-flight and queued answers (nothing half-written is saved), and asks every Ollama instance to unload the models. If the file exists but cannot be read, AI stays off (fails closed).

Normal on/off is the env var plus an API restart.

---

## 11. Hosting setup

The detailed hosting guide is the PDF `docs/03-server-setup/5_AI_Doubts_Server_Setup.pdf` (**untracked** — the whole `docs/` folder is git-ignored, so the PDF exists only in the original working folder; keep a copy as a reference). The tracked steps, from [`server/ai/README.md`](../server/ai/README.md) and the scripts:

1. On the Linux college server (systemd, sudo): `cd server/ai && sudo bash install.sh`. Options such as `BASE_MODEL=qwen2.5:14b`, `MEM_MAX=24G`, `PARALLEL=1`, `INSTANCES=2` change the setup.
   - Installs Ollama as a systemd service with `OLLAMA_HOST=127.0.0.1:11434`, empty `OLLAMA_ORIGINS`, one loaded model, `OLLAMA_NUM_PARALLEL=$PARALLEL`, `OLLAMA_MAX_QUEUE=20`, `OLLAMA_KEEP_ALIVE=1h`, pinned to CPU socket `NUMA_NODE` with memory cap `MEM_MAX`.
   - Runs `ufw deny 11434/tcp` if `ufw` exists.
   - Builds `jnn-study` from the `Modelfile`.
   - With `INSTANCES=2`, adds a second service on `127.0.0.1:11435`.
2. In `server/.env`: set `LOCAL_AI_ENABLED=true`, `LOCAL_AI_MODEL=jnn-study`, and tune limits (for two instances, `LOCAL_AI_URLS` with both URLs).
3. nginx: paste the block from [`nginx-study-doubts.conf`](../server/ai/nginx-study-doubts.conf) into the HTTPS `server {}` block above `location / {}`, then `sudo nginx -t && sudo systemctl reload nginx`. Never proxy port 11434.
4. Keep `TRUST_PROXY=1` so per-user limits see real IPs.
5. Restart the API. Check with `npm run ai:status`.

Render's free plan cannot run a model (README). AI Doubts only works where the backend and Ollama run on the same machine.

To test the model alone on any machine with Ollama: `node ai/try-local.mjs "your question"` (from `server/`), or with no argument to run the built-in checks.

---

## 12. Which clients call it

| Client | Files | Endpoints |
|---|---|---|
| Web (`client/`) | [`client/src/services/studyDoubts.js`](../client/src/services/studyDoubts.js) (uses `fetch` on `/api/ai/study-doubts`, handles SSE) → [`client/src/components/StudyDoubtsChat.jsx`](../client/src/components/StudyDoubtsChat.jsx), shown in [`client/src/pages/materials/StudyMaterials.jsx`](../client/src/pages/materials/StudyMaterials.jsx) | chat, me, materials, conversations |
| Web console | [`client/src/services/aiDoubtsAdminApi.js`](../client/src/services/aiDoubtsAdminApi.js) → [`client/src/pages/console/AiDoubtsControl.jsx`](../client/src/pages/console/AiDoubtsControl.jsx), shown in [`Troubleshooting.jsx`](../client/src/pages/console/Troubleshooting.jsx) | `/console/ai-doubts/*` |
| Android native (`mobile-kotlin/`) | none for AI Doubts. It calls the **Groq** assistant (`/ai/study-assistant/*`) in `core/Api.kt` | — |
| Expo app (`mobile/`) | none for AI Doubts. It calls the **Groq** assistant in `src/services/api.js` | — |
| iOS (`mobile-ios/`) | no calls to either assistant found | — |

---

## 13. Tests

In `server/tests/` (no model needed; most of them replace the model client with `setLocalFetch`):

| File | Area |
|---|---|
| `local-ai.test.js` | Guards, prompt, output scrub |
| `local-ai-instructions.test.js` | `instructions.md` loading and leak guard |
| `local-ai-route.test.js` | Routes, auth, body checks, SSE |
| `local-ai-stop.test.js` | Emergency stop and resume |
| `local-ai-features.test.js` | Credits, cache, materials, exam mode, queue |
| `local-ai-reference.test.js` | Unit/Part/Question references in materials |

The one-line areas above come from file names and the folder README; see the server testing chapter for how to run them.

---

## 14. How to change it safely

- **Teaching style:** edit `instructions.md`. No restart needed. It cannot weaken the strict rules.
- **Strict rules:** edit `STRICT_RULES` / `BEHAVIOUR` / `SAFETY` in `prompt.js` and the matching text in `Modelfile` (then rebuild with `ollama create jnn-study -f Modelfile` on the server).
- **New refusal category:** add patterns and a `REFUSALS` entry in `scopeGuard.js`; decide whether it is in `STRIKE_CATEGORIES` or `NOT_REFUSAL`; add tests.
- **Never** give the model tools, database access or web access. The design depends on it seeing only the question and allowed excerpts.
- **Never** point `LOCAL_AI_URL(S)` at a non-loopback host (the code refuses, keep it that way).
- **Never** add a resume API endpoint.
- Changes to `server/src/services/ai/*` (retrieval, prompts, PDF indexer) affect both AI Doubts and the Groq assistant.
- When you add a new body field to `/chat`, update `ALLOWED_KEYS` in `router.js` and the web client.
- Keep the nginx timeout ≥ `LOCAL_AI_TIMEOUT_MS`. Note: the comment in `nginx-study-doubts.conf` says the default timeout is 180 s, but `config.js` uses 300000 ms (300 s). The nginx value (300 s) matches the code default.

---

## 15. Common problems

| Symptom | Cause | Fix |
|---|---|---|
| 503 "not enabled" | `LOCAL_AI_ENABLED` not `true` | Set it and restart the API |
| 503 "switched off by IT support" | Stop file present (console, terminal or tripwire) | Find out why (`npm run ai:status`, audit log `AI_TRIPWIRE` / `AI_EMERGENCY_STOP`), then `npm run ai:resume` |
| 503 "not set up yet" | URL not loopback, or model name not found in Ollama (404) | Fix `LOCAL_AI_URL(S)`; run `ollama list`; rebuild `jnn-study` |
| 503 "temporarily unavailable" | Ollama not running | `systemctl status ollama` |
| 503 "answering other students" | Queue full | Raise `LOCAL_AI_MAX_QUEUE`, add an instance, set a fallback model |
| 504 timeout | Slow CPU answer | Raise `LOCAL_AI_TIMEOUT_MS` and the nginx timeout together |
| Answer appears all at once, not word by word | nginx buffering | Use the `nginx-study-doubts.conf` block |
| Answer cut off at ~75 s | nginx or firewall default timeout | Raise to 300 s for this path |
| Student sees `AI_BLOCKED` | Three strikes | IT support → Troubleshooting → AI Doubts → unblock |
| Attached scanned PDF gives no answer | No text layer | Upload a text PDF |
| Telugu/Hindi answer replaced by English | Loop detector found repetition | Expected fallback; use a larger model |
