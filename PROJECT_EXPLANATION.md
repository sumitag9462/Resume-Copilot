# Resume Copilot (`resume-analyzer`) — Deep Technical Architecture & Interview Guide

> **Prepared from:** Live inspection of the corrected repository on branch `remediation/december-review` (post `E1`–`E15` remediation, exhaustive codebase audit `BF-16`–`BF-25`, and adversarial QA/security hardening `BF-26`–`BF-30`).  
> **Goal:** Give you complete first-principles command over every file, workflow, invariant, mathematical formula, security boundary, bug fix, complexity bound, and architectural trade-off in this codebase—so you can defend it cleanly in Senior/SDE interviews.

---

## 1. Complete System Architecture

**Resume Copilot** is a modular monolith full-stack MERN application powered by Google Gemini. Users upload private PDF/DOCX résumés, extract canonical text once on upload, and run two complementary AI execution pipelines:

1. **Unified 17-Feature AI Arena (`POST /api/arena/run`)**: Deterministic request canonicalization, 24-hour MongoDB result caching, in-flight promise coalescing (`ActiveRuns`), Gemini-backed profanity/gibberish input screening (`ValidationEngine`), single or parallel model execution (`ComparisonEngine`), schema & anti-hallucination verification (`OutputValidator` + `groundClaims`), quantitative rubric scoring (`ScoringEngine`), and persistent history (`ArenaHistory`).
2. **Real-Time Streaming Copilot & Specialized Workflows**:
   - **Streaming AI Copilot (`POST /api/copilot/chat`)**: Server-Sent Events (SSE) chat backed by `CopilotSession` atomic turn claiming, slash-command prompt routing (`/resume`, `/ats`, `/jd`, `/interview`, `/mock`, `/cover`, `/outreach`, `/salary`, `/linkedin`, `/roadmap`), strict alternating `user`/`model` conversation normalization, and premature disconnect cancellation (`AbortController`).
   - **Specialized Domain Endpoints**: Direct persistence/history workflows for Interview Prep (`/api/interview/*`), Resume Reconstruction (`/api/resume/rebuild`, `/history`), Bullet Enhancement (`/api/bullets/*`, `/api/resume/enhance`), Weak Language Scanning (`/api/weak-language/*`, `/api/resume/scan`), Legacy Analysis + Dashboard Analytics (`/api/analysis/*`), Outreach (`/api/outreach/generate`), and Public Contact Inquiries (`/api/contact/submit`).

```mermaid
flowchart TB
  subgraph Client["React 18 SPA (ai-resume-frontend, Vite 7)"]
    UI["Pages & UI (Analyzer, Copilot, Resumes, Boost, InterviewPrep, Outreach, Settings)"]
    Ctx["Contexts: AuthProvider / ModelProvider / ArenaProvider / ThemeProvider"]
    HTTP["Axios Instance (15s REST / 90s AI, JWT header, 401/Verify interceptors)"]
    SSE["Fetch ReadableStream + readChatStream (UTF-8 TextDecoder, \r?\n\r?\n parser)"]
    UI --> Ctx
    Ctx --> HTTP
    UI --> SSE
  end

  subgraph Edge["HTTP Edge & Express 5 Pipeline (ai-resume-backend/app.js)"]
    Proxy["Vite /api Proxy (dev) | CORS Origin Allowlist"]
    Guard["Helmet + 250kb JSON Cap + IP Rate Limiters + /uploads 403 Blocker"]
    AuthMW["authMiddleware: TokenBlocklist -> JWT verify -> purpose check -> tokenVersion -> requireVerified"]
    ErrMW["Centralized errorHandler (413, 403 CORS, 11000, ValidationError, CastError, JWT, LIMIT_FILE_SIZE, redaction)"]
  end

  HTTP --> Proxy --> Guard --> AuthMW
  SSE --> Proxy

  subgraph Pipelines["Backend Domain & AI Execution Pipelines"]
    ArenaCtrl["arenaController: canonicalize -> computeCacheKey -> 24h cache -> ActiveRuns coalesce"]
    CompEng["ComparisonEngine: ValidationEngine -> ModelRouter -> Gemini (retry/fallback) -> aiHelper JSON extractor"]
    ValidScore["OutputValidator + featureContracts + groundClaims -> ScoringEngine"]
    CopilotCtrl["copilotController: atomic $nin turn claim -> slash cmd inject -> generateContentStream -> SSE"]
    DocCtrl["resumeController: Multer UUID disk write -> validateMagicBytes -> pdf-parse/mammoth -> finishDeletion"]
    AuthCtrl["authController: SHA-256 OTP + 5-attempt lock -> JTI password reset -> Google OAuth verifyIdToken"]
  end

  AuthMW --> ArenaCtrl --> CompEng --> ValidScore
  AuthMW --> CopilotCtrl
  AuthMW --> DocCtrl
  Guard --> AuthCtrl

  subgraph Storage["Persistence & External Providers"]
    Mongo["MongoDB Atlas / Mongoose (Users, Resumes, Analyses, ArenaHistories, CopilotSessions, InterviewHistories, ResumeBoostHistories, OTPs, TokenBlocklists)"]
    FS["Private Local Disk Storage (UPLOAD_DIRECTORY / uploads/resumes)"]
    Gemini["Google Gemini API via KeyManager Round-Robin Rotation"]
    Mail["Brevo HTTP v3 API -> Nodemailer SMTP Fallback"]
  end

  ArenaCtrl --> Mongo
  CompEng --> Gemini
  CopilotCtrl --> Gemini
  CopilotCtrl --> Mongo
  DocCtrl --> FS
  DocCtrl --> Mongo
  AuthCtrl --> Mongo
  AuthCtrl --> Mail
```

---

## 2. Technology Stack and Justification

| Layer | Choice (Exact Repo Version) | Why Chosen | Alternatives Considered | Impact if Changed |
| --- | --- | --- | --- | --- |
| **Runtime** | Node.js `24.x` (`.nvmrc`) | Non-blocking event loop handles high-concurrency SSE streams and parallel Gemini `Promise.all` network I/O without OS thread-per-request overhead; native `fetch`, `crypto.randomUUID`, `Object.hasOwn`. | Go, Python FastAPI | Switching to synchronous Python WSGI would exhaust worker processes during 25–45s AI HTTP holds; FastAPI ASGI works well too if JS full-stack sharing isn't prioritized. |
| **Web Framework** | Express `^5.2.1` | Minimalist routing, native async/await promise rejection forwarding in Express 5, massive middleware ecosystem (`helmet`, `multer`, `express-rate-limit`). Note: Express 5 leaves `req.body === undefined` when no body parser runs, requiring `req.body \|\| {}` guards. | Fastify, NestJS | Switching to Fastify adds schema-first serialization speed (~2x JSON throughput) but breaks Multer/middleware signatures without adapters. |
| **Database & ODM** | MongoDB + Mongoose `^9.6.3` | AI outputs vary cleanly across 17 feature shapes (`ArenaHistory.results.output` as `Mixed`, polymorphic `Analysis` collection); TTL indexes auto-expire `OTP` (3600s), `TokenBlocklist` (`expiresAt` TTL 0), and `ContactQuery` (90 days). | PostgreSQL + Prisma/Drizzle | Relational SQL gives strict ACID transactions for multi-collection cascade deletes (`finishDeletion`) instead of application-level `deleteMany` + `deletionPending` + `reconcileResumes`, at the cost of rigid JSONB/migration boilerplate across 17 evolving AI schemas. |
| **LLM SDK** | `@google/generative-ai` `^0.24.1` | Supports low-cost high-speed Flash Lite, balanced Flash, streaming `startChat().sendMessageStream()`, system instructions, and metadata `usageMetadata` reporting. | OpenAI SDK, Vercel AI SDK, LangChain | Switching to LangChain would bloat bundle/abstractions unnecessarily; a thin internal `ComparisonEngine` + `KeyManager` + `aiHelper` gives full control over fallback aliases, token caps (`8192`), and abort signals. |
| **Document Parsing** | `pdf-parse` `^2.4.5` (`PDFParse`) + `mammoth` `^1.12.0` | Pure-JS extraction of text from PDF/DOCX buffers on disk without spawning OS binaries (`pdftotext`/`libreoffice`) inside lightweight containers. Remember `pdf-parse` v2 creates a worker instance that must call `.destroy()` in `finally` to avoid memory leaks. | Apache Tika, AWS Textract, PyMuPDF | Switching to Textract adds OCR for scanned/image PDFs (`< 50` chars currently rejected cleanly with `400`), at higher per-page cost and cloud vendor lock-in. |
| **File Upload** | `multer` `^2.1.1` (DiskStorage) | Streams multipart uploads directly to temporary UUID disk files (`5 MB` cap) so large buffers aren't pinned in Node heap during upload. | `multer.memoryStorage()`, Direct-to-S3 Pre-signed URLs | Pre-signed S3 uploads decouple binary I/O from the API server and unblock multi-instance horizontal scaling (`uploads/resumes` is single-node only). |
| **Auth & Crypto** | `jsonwebtoken` `^9.0.3`, `bcryptjs` `^3.0.3`, `google-auth-library` `^11.0.0`, Node `crypto` | Signed stateless JWTs with stateful safety nets (`tokenVersion`, `passwordChangedAt`, `TokenBlocklist` SHA-256 hash), separate `JWT_RESET_SECRET` + single-use `resetPasswordJti`, bcrypt salt factor 10, cryptographic `randomInt` 6-digit OTPs hashed with SHA-256. | Session cookies (`express-session` + Redis), Auth0/Clerk | Moving to `HttpOnly; SameSite` cookies eliminates `localStorage` XSS token exposure, but requires CSRF protection (`SameSite=Lax/Strict` + CSRF token) and cross-domain cookie config if frontend/backend domains split. |
| **Frontend UI** | React `^18.2.0`, Vite `^7.3.8`, Tailwind CSS `^3.4.0`, React Router `^7.18.7` | Fast HMR, route-level `React.lazy` code splitting (`manualChunks`), utility styling with light/dark theme tokens (`ThemeContext`). | Next.js (SSR) | Switching to Next.js improves landing-page SEO via SSR/SSG, though authenticated AI tools remain purely interactive CSR apps. |
| **Client Networking** | `axios` `^1.6.2` + native `fetch` (`ReadableStream`) | Axios provides centralized request/response interceptors (dual `15s` vs `90s` AI timeouts, global `401` and `VERIFICATION_REQUIRED` redirects), whereas Axios in browser XHR cannot incrementally consume SSE text chunks cleanly without buffering—hence native `fetch` + `readChatStream` for Copilot SSE. | `EventSource` (GET only), TanStack Query | Browser native `EventSource` only supports `GET` and does **not** allow custom `Authorization: Bearer` headers or long JSON bodies—making `fetch` + `ReadableStream` mandatory here. |
| **Safe Markdown & PDF Export** | `react-markdown` `^10.1.0` + `html2pdf.js` `^0.14.0` (dynamic import) | `react-markdown` renders LLM Markdown without `dangerouslySetInnerHTML` or `rehype-raw`, blocking unsafe links via `defaultUrlTransform`. `html2pdf.js` (`975.75 kB` chunk) is dynamically imported inside `generatePDF()` only when clicked so initial page loads stay fast. | `marked` + `DOMPurify`, Server Puppeteer PDF | Moving PDF generation to backend Playwright/Puppeteer yields higher typographic fidelity but adds heavy Chromium memory pressure on the backend. |
| **Testing & QA** | `jest` `^30.4.2`, `supertest` `^7.2.2`, `mongodb-memory-server` `^11.2.0`, `node --test`, `eslint` `^9.39.4`, `playwright-core`, `axe-core` | Real MongoDB query/index execution in isolated RAM (`MongoMemoryServer`), real `pdfkit` binary PDF generation, byte-by-byte UTF-8 SSE chunk testing, real headless browser concurrency + responsive + WCAG 2.1 AA audits. | Mocking Mongoose models, Cypress | Mocking Mongoose hides real MongoDB query bugs (like `CastError`, `$ne` operator injection, duplicate-key `11000`, and compound index errors). |

---

## 3. Directory-Wise Explanation

```text
resume-analyzer/
├── .github/workflows/qa.yml       # CI pipeline: install -> backend Jest -> frontend test/lint/build -> Playwright E2E + git upload check
├── package.json                   # Root workspace scripts (dev, test, lint, build) + devDependencies (playwright-core, axe-core)
├── scripts/dev.cjs                # Spawns backend server.js & frontend Vite (:3000) in lockstep with SIGTERM/SIGINT teardown
├── qa/                            # Top-level automated E2E browser (browser.cjs) & API load benchmark (benchmark.cjs) runners
├── docs/                          # Engineering deliverables: ARCHITECTURE.md, BUG_FIX_REPORT.md, QA_VERIFICATION_REPORT.md, audit/, remediation/
├── uploads/resumes/               # Local development/legacy artifact storage (gitignored except untracked local sample; blocked via /uploads 403)
├── ai-resume-backend/             # Express 5 + Mongoose REST/SSE backend (Type: commonjs)
│   ├── server.js                  # Env startup validation, Mongo connection readiness gate, graceful SIGTERM/SIGINT drain
│   ├── app.js                     # Express middleware wiring, CORS allowlist, Helmet, 250kb limits, /uploads 403, router mounts, errorHandler
│   ├── config/                    # DB connector, 17-feature registry (features.js), model catalog/aliases (models.js), upload dir resolution
│   ├── middleware/                # JWT + verification gates (authMiddleware.js), Multer UUID disk storage (uploadMiddleware.js), errorHandler.js
│   ├── routes/                    # Express Router endpoints + per-feature rate limiters
│   ├── controllers/               # HTTP request validation, cache lookups, DB reads/writes, AI orchestration handoff
│   ├── services/                  # Pure AI orchestration, model routing, schema/claim validation, scoring math, retention cascade
│   ├── models/                    # Mongoose schemas, TTL policies, pre-find deletion hooks, compound indexes
│   ├── utils/                     # Pure helpers: PDF/DOCX text extractor, JWT generator, SMTP transporter, type/length validators
│   ├── scripts/                   # Operational tools: integrityCheck.js (live Gemini smoke), reconcileResumes.js (orphan/deletion cleanup)
│   ├── tests/                     # 6 Jest + Supertest suites (app, arena, fileParser, outputValidator, remediation, qaAdversarial) + binary fixtures
│   └── scratch/ & test-*.js       # Unmounted local ad-hoc dev/debug scripts (not imported by app.js or tests)
└── ai-resume-frontend/            # React 18 + Vite 7 SPA (Type: module)
    ├── vite.config.js             # Dev /api proxy -> localhost:5000, vendor-react & vendor-ui chunk splits
    ├── tests/stream.test.js       # Node native --test SSE UTF-8 chunking & react-markdown defaultUrlTransform XSS suite
    └── src/
        ├── App.jsx & main.jsx     # Provider hierarchy + React.lazy route table (Public vs ProtectedRoute) + AnimatePresence
        ├── api/                   # Axios client (interceptors/timeouts), fetch ReadableStream SSE parser, typed domain API wrappers
        ├── context/               # Global React contexts: Auth, Theme, Model selector, Arena async run state
        ├── pages/                 # Routed views (mounted workspace pages + Auth pages + 4 unmounted legacy pages)
        ├── components/            # Modular UI grouped by domain (active copilot/ui/settings/auth/resume/layout + unmounted legacy builder/jobs/interview)
        └── hooks/                 # Custom hooks (usePrefersReducedMotion, Web Speech recognition/synthesis helpers)
```

> **Important Repository Hygiene Note for Interviews:** Never claim unmounted legacy files handle live traffic. Specifically, `ai-resume-backend/routes/resumeBoostRoutes.js`, `models/InterviewPrep.js`, `models/VoiceInterviewSession.js`, `ai-resume-backend/scratch/*`, root `test-*.js`, and frontend `pages/{BuilderPage,LoginPage,RegisterPage,VersionComparePage}.jsx` and `components/{builder,jobs,interview}/*` exist in the repo for compatibility/reference, while active runtime paths go through `app.js` and `App.jsx` (`/version-compare` immediately redirects to `/resume-comparison`).

---

## 4. File-Wise Responsibilities

### Backend (`ai-resume-backend/`)

| File | Exact Responsibility |
| --- | --- |
| `server.js` | Validates required env vars (`MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`; plus `JWT_RESET_SECRET !== JWT_SECRET` and `CLIENT_URL` in production), awaits `connectDB()`, binds `app.listen()`, handles graceful shutdown with 10s force-exit timeout. |
| `app.js` | Attaches `X-Request-Id` UUIDs, optional structured request logs (`REQUEST_LOGS=true`), CORS origin callback (`403` on reject), `helmet`, `apiLimiter` (100 req/15m on `/api/`), `250kb` JSON/URL-encoded caps, `/uploads` `403` block, API router mounts, `/api/health`, `/api/readiness`, and `errorHandler`. |
| `config/db.js` | Optional `CUSTOM_DNS_SERVERS` resolver configuration and `mongoose.connect(MONGO_URI)` (exits process on standalone startup failure, rethrows in tests). |
| `config/features.js` | Central registry of all `17` `FEATURES` (`displayName`, `autoModel`, `buildPrompt(inputs)` returning strict JSON schema instructions). |
| `config/models.js` | Defines `MODELS` metadata, `DEFAULT_MODEL` (`gemini-2.5-flash`), alias targets (`gemini-flash-latest` & `gemini-pro` -> `gemini-2.5-flash`), and `DISTINCT_ARENA_MODELS` (`["gemini-2.5-flash-lite", "gemini-2.5-flash"]`). |
| `config/uploadDirectory.js` | Resolves upload root from `process.env.UPLOAD_DIRECTORY` or `../uploads/resumes` once for consistent path-containment checks across Multer, file downloads, and deletions. |
| `middleware/authMiddleware.js` | `protect`: extracts Bearer token, checks `TokenBlocklist` by SHA-256 hash or raw token, verifies `JWT_SECRET`, enforces `purpose === 'access'`, fetches user without password, verifies `tokenVersion` and `passwordChangedAt`. `requireVerified`: returns `403 VERIFICATION_REQUIRED` if `req.user.isVerified !== true`. |
| `middleware/uploadMiddleware.js` | Configures Multer `diskStorage` using `crypto.randomUUID()` filenames with MIME-derived extensions (`.pdf`/`.docx`), MIME filter (`400`), and `5 MB` `fileSize` limit. |
| `middleware/errorHandler.js` | Maps `entity.too.large`/`413`, CORS `403`, Mongo `11000` (`400`), `ValidationError` (`400`), `CastError` (`400`), `JsonWebTokenError`/`TokenExpiredError` (`401`), Multer `LIMIT_FILE_SIZE` (`400`); redacts secrets/JWTs before JSON response/logging. |
| `routes/*.js` | Maps HTTP endpoints + middleware guards + dedicated `rateLimit` instances (`otpLimiter` 15/15m, `contactLimiter` 5/15m, `generationLimiter` 30/15m, `arenaRateLimiter` 50/15m, `resumeRoutes` `apiLimiter` 50/15m). *(Note: `resumeBoostRoutes.js` is unmounted; its endpoints live in `resumeRoutes.js`.)* |
| `controllers/authController.js` | Handles registration (`registerUser`), throttled OTP dispatch (`requestEmailOtp`, `sendOtpEmail` via Brevo then Nodemailer SMTP, fail-closed in prod), atomic signup verification (`verifyEmailOtp`), login (`loginUser`), Google OAuth verification (`googleLogin`), password recovery (`requestPasswordResetOtp`, `verifyPasswordResetOtp`, `resetPassword` JTI consumption + `tokenVersion` bump), blocklist logout (`logoutUser`), profile (`/me`), and `_getLastTestOtp` test hook. |
| `controllers/userController.js` | `updateProfile` (re-sets `isVerified = false` on email change, catches `11000`), `updatePassword` (increments `tokenVersion` + returns fresh JWT so active tab stays authenticated), `updateAiSettings`, `updateNotificationSettings` (explicit field allowlisting). |
| `controllers/resumeController.js` | `validateMagicBytes` (reads first 8 bytes `%PDF` or `PK\x03\x04`), `uploadResume` (`parseFile`, minimum `50` chars, unlinks invalid uploads), `getAllResumes`, `getResume`, `getResumeFile` (ownership check + `path.dirname` check + `Cache-Control: private, no-store` + sanitized `Content-Disposition` streaming), `deleteResume` (sets `deletionPending: true` then calls `finishDeletion`). |
| `controllers/arenaController.js` | `computeCacheKey`, `resolveResumeText`, `runArena` (24h Mongo cache lookup + `ActiveRuns` coalescing + `ValidationEngine` + `ComparisonEngine` + `checkSources` retention guard), paginated `getArenaHistory`, `deleteArenaHistory`. |
| `controllers/copilotController.js` | `streamChat` (up to 50 payload messages / 200 persisted turns, atomic `$push` with `turnId` `$nin` lock, slash commands, alternating `user`/`model` builder, SSE streaming with abort handling & chunk-safety guard), `generateTitle`, `getSessions`, `getSession`, `createSession`, `updateSession` (atomic `newMessage` `$push`, `409` on bulk overwrite), `deleteSession`. |
| `controllers/analysisController.js` | Legacy/direct `runATSAnalysis`, `matchWithJob`, `createCoverLetter` (delegating AI calls to unified `geminiService` -> `ComparisonEngine`), `getHistory`, `getAnalysisById`, and `getDashboardStats` (aggregating `ArenaHistory` + `Analysis` + `Resume` into `atsScore`, `profileStrength`, `recentActivity`, `scoreTrend`). |
| `controllers/interviewPrepController.js` | `generateQuestions`, `regenerateQuestions` (verifies `sourceResume` still exists before/after AI call), paginated `getHistory`, `deleteHistory`. |
| `controllers/resumeRebuildController.js` | `rebuildResume` (`201` with `ResumeBoostHistory` + `checkSources`), paginated `getRebuildHistory`, `deleteRebuildHistory`. |
| `controllers/bulletEnhancerController.js`, `weakLanguageController.js`, `resumeBoostController.js`, `contactController.js` | Specialized input validation (`isSafeString`, `validateArrayOfStrings`, `isValidObjectId`, `isValidEmail`), upstream `statusCode` (`502`/`503`/`504`) propagation, persistence (`ResumeBoost`, `WeakLanguage`, `ContactQuery`), and sanitized `500` fallbacks. |
| `services/KeyManager.js` | Lazy-initializes comma-separated `GEMINI_API_KEY` array and hands out round-robin `GoogleGenerativeAI` clients via `getGenAIInstance()`. |
| `services/ModelRouter.js` | Maps `selectedModel === 'auto'` to `FEATURES[feature].autoModel` (or `DEFAULT_MODEL`), otherwise preserves explicit model selection. |
| `services/activeRuns.js` | Process-local `Map` coalescing concurrent calls by key (`${userId}:${cacheKey}`), max `64` concurrent keys (`503`), `90000 ms` `AbortController` timeout (`504`), late-rejection catcher, identity-safe `.delete()`. |
| `services/ValidationEngine.js` | Strips `resumeText`/`resumeId`, runs lightweight `gemini-2.5-flash-lite` gibberish/joke check on secondary fields with `8s` timeout; **fails open** on API outage so users aren't blocked. |
| `services/ComparisonEngine.js` | `runModelQuery` (temperature `0.1`, `8192` max output tokens, up to 3 attempts, swaps `404`/`429`/`503` between `gemini-2.5-flash` and `gemini-2.5-flash-lite`, abortable `sleepWithSignal`, JSON extraction, `OutputValidator` enforcement) + `executeArenaRun` (single vs parallel `Promise.all` on `DISTINCT_ARENA_MODELS`) + `evaluateArenaRun`. |
| `services/aiHelper.js` | `generateContentWithFallback` (retries 2x with 1500ms/3000ms exponential backoff across flash & flash-lite -> throws `503`), `extractAndCleanJSON` (`extractBestJsonCandidate` + `findBalancedJsonEnd` + `escapeStringControlChars`). |
| `services/featureContracts.js` & `services/OutputValidator.js` | Strict schema/range/enum/length verification across all `17` features (`inputError`, `outputError`, `validateFeatureOutput`), numeric clamping (`0..100` / `1..10`), `requiresFactReview` labeling, and `groundClaims` integration. |
| `services/groundClaims.js` | Regex + unit/scale/currency normalizer (`buildEvidenceSet`, `normalize`, `groundClaims`, `inspectClaims`) that propagates range scales/units (`5–8%`, `$100K–$150K`), shields tech strings (`OAuth2`, `HTTP/2`), and replaces ungrounded quantities with `[X%]`, `[$ metrics]`, or `[confirm quantity]`. |
| `services/ScoringEngine.js` | Computes 7 quality dimensions + weighted `overall` score (`finiteClamped`, `WeakSet` traversal, `positiveEmptyFields`) and ranks models (`evaluateArenaRun`). |
| `services/{gemini,bulletEnhancer,weakLanguage,outreach,interviewQuestions,resumeRebuild}Service.js` & `rebuildInput.js` | Thin domain adapters calling `ComparisonEngine` or `aiHelper`, bounding text via code-point slicing (`prepareBoundedText` / `prepareRebuild` at `25000` chars without splitting UTF-16 surrogates), validating outputs, and tagging errors `statusCode: 502`. |
| `services/resumeRetention.js` | `finishDeletion` (removes disk file after verifying upload dir + parallel cascade delete across 5 collections + deletes `deletionPending: true` Resume) and `checkSources` (post-write race check rolling back record with `409` if source disappeared). |
| `utils/{fileParser,generateToken,sendEmail,validationHelper}.js` | PDF/DOCX extractor (`PDFParse.getText()` + `destroy()` fallback cleanup / `mammoth.extractRawText`), JWT access signer, fail-closed SMTP helper, shared string/email/ObjectId/array validators. |
| `scripts/{integrityCheck,reconcileResumes}.js` | Live Gemini smoke check (manual) and safe dry-run/`--apply` DB consistency tool fixing interrupted `deletionPending` resumes and orphaned analyses/arena runs without touching ambiguous snapshot records. |

### Active Frontend (`ai-resume-frontend/src/`)

| File | Responsibility |
| --- | --- |
| `main.jsx` & `App.jsx` | Nests `GoogleOAuthProvider` -> `ThemeProvider` -> `BrowserRouter` -> `AuthProvider` -> `ModelProvider` -> `ArenaProvider` -> `GlobalErrorBoundary` -> `App` + `Toaster`; code-splits all public/protected routes with `React.lazy` and `ProtectedRoute`. |
| `api/axiosConfig.js` | Shared Axios client adding `Authorization: Bearer`, elevating timeout from `15s` to `90s` on `AI_ROUTES`, redirecting unverified (`VERIFICATION_REQUIRED`) users to `/verify-email`, and clearing tokens + redirecting `401`s to `/login`. |
| `api/{copilotApi,readChatStream}.js` | Uses `fetch` + `ReadableStream` for SSE `/api/copilot/chat`, handling auth errors/401s parity with Axios and framing multi-chunk UTF-8 `\r?\n\r?\n` SSE payloads. |
| `api/{auth,user,resume,analysis,arena,feature,outreach}Api.js` | Endpoint wrappers (`multipart/form-data` for uploads, `responseType: 'blob'` for private file streaming). |
| `context/{Auth,Model,Arena,Theme}Context.jsx` | Validates stored tokens against `GET /api/auth/me` before setting `isAuthenticated: true`, stores `selectedModel`/`compareMode` in `localStorage`, tracks per-feature Arena runs in `ArenaContext`, manages dark/light class toggles & OS media listeners. |
| `pages/{Dashboard,Resumes,Analyzer,JDMatch,CoverLetter,ResumeBoost,ResumeComparison,Outreach,InterviewPrep,Copilot,Settings}Page.jsx` + `pages/Auth/*` | Active mounted workspace and authentication screens. |
| `components/ui/{ArenaWorkspace,CommandPalette,ResumePDFGenerator,ScoreRing,...}` & `components/copilot/*` | Multi-model scorecard + copy/download confirmation modals, `Cmd/Ctrl+K` modal navigator, hidden print-cloned Markdown -> A4 PDF exporter (`html2pdf.js`), and accessible `StreamingMessage` Markdown card renderer. |

---

## 5. Important Functions and Their Implementations

### 1. `arenaController.computeCacheKey(feature, inputs, model, compareMode)` ([arenaController.js:34-66](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/arenaController.js#L34-L66))
- **Why written this way:** Standard `JSON.stringify(obj)` is key-order sensitive (`{a:1, b:2} !== {b:2, a:1}`), which causes false cache misses when React forms serialize properties differently. Furthermore, storing huge resume strings inside keys wastes RAM and leaks PII into key strings.
- **How it works:** Deep-sorts object keys recursively (`canonicalize`), hashes `resumeText`/`resumeTextA`/`resumeTextB` individually with SHA-256, resolves `model === 'auto'` using `FEATURES[feature].autoModel`, computes a SHA-256 hash of `buildPrompt(inputs)` (so editing prompts invalidates stale cached runs automatically), embeds `promptVersion`, `schemaVersion`, `MODELS`, and hashes everything into one 64-char hex digest.
- **Alternative / Change Impact:** If you omitted `promptHash` or `modelConfig`, editing a Gemini prompt in `features.js` would keep serving stale 24-hour cached ArenaHistory rows for old prompts!

### 2. `ActiveRuns.prototype.run(key, execute)` ([activeRuns.js:9-33](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/activeRuns.js#L9-L33))
- **Why written this way:** Double-clicks or identical simultaneous tabs firing expensive Gemini runs would waste API quota, duplicate DB rows, and leave hung sockets.
- **How it works:**
  1. Returns `{ promise: existing, joined: true }` immediately if `this.entries.has(key)`.
  2. Rejects with `503 Generation capacity reached` if `entries.size >= 64` (protects process memory/sockets).
  3. Attaches an `AbortController` + `.unref()` `90s` timer (`expiry` rejecting with `504`).
  4. Attaches `work.catch(() => {})` so if `execute()` throws *after* the `90s` timeout fired, Node doesn't crash on an `unhandledRejection` event!
  5. Uses `Promise.race([work, expiry]).finally(...)` with strict reference equality `if (this.entries.get(key) === promise) this.entries.delete(key)` so a late-settling timed-out run **never** deletes a newer retry stored under the same key!
- **Impact if changed:** Removing the `=== promise` check creates an eviction race where Run #1 finishing late deletes Run #2's active entry, breaking coalescing for Run #3.

### 3. `ComparisonEngine.runModelQuery` ([ComparisonEngine.js:31-187](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/ComparisonEngine.js#L31-L187))
- **Why written this way:** LLM calls fail transiently (`429`/`503`), suffer deprecated model names (`404`), stall indefinitely without aborts, and occasionally wrap valid JSON in Markdown prose or emit hallucinated structures.
- **How it works:**
  - Configures `temperature: 0.1` and `maxOutputTokens: 8192` inside `getGenerativeModel(...)` (preventing low output truncation).
  - Loops `attempt = 1..3` with `timeout: 25000` and `signal`:
    - On `404` / `429` / `503` / `overloaded` / `high demand`, switches immediately between `gemini-2.5-flash` and `gemini-2.5-flash-lite` and updates `actualModelUsed` so metrics stay honest.
    - On other transient errors, waits with `sleepWithSignal(delayMs, signal)` (`2000ms` -> `4000ms`) so an aborted `ActiveRuns` deadline immediately cancels pending retry waits.
  - Parses JSON via `aiHelper.extractAndCleanJSON`, validates semantics via `OutputValidator.validateFeatureOutput`, records real `usageMetadata`, and returns uniform `{ output, error, executionTime, tokenUsage }` objects so `Promise.all` partial failures don't crash comparison mode.

### 4. `aiHelper.extractAndCleanJSON(rawText)` ([aiHelper.js:85-198](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/aiHelper.js#L85-L198))
- **Why written this way:** Previously, a greedy regex `/\{[\s\S]*\}|\[[\s\S]*\]/` broke whenever Gemini prefixed prose containing `[optional]` or `{role}`, spanning across unrelated prose braces.
- **How it works:**
  1. First searches ```` ```(?:json)? ... ``` ```` fenced code blocks via `extractBestJsonCandidate`.
  2. Otherwise scans raw text for balanced top-level `{...}` / `[...]` spans (`findBalancedJsonEnd`, tracking `inString` and backslash escapes), escapes literal `\n`/`\r`/`\t` inside strings (`escapeStringControlChars`), tests `JSON.parse`, and prefers plain objects or longer valid payloads over tiny inline notes like `[1]`.
  3. On unparseable slice (e.g., stray `{` or `"` inside leading prose before the real JSON), does *not* fast-forward `i`, letting the loop find the real JSON payload right after.

### 5. `copilotController.streamChat` ([copilotController.js:170-413](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/copilotController.js#L170-L413))
- **Why written this way:** Concurrent clicks or disconnects mid-stream previously risked duplicate user messages, overwritten chat arrays, corrupted alternating Gemini history, or throwing "Cannot set headers after they are sent."
- **How it works:**
  1. Validates `messages` (1..50, <=4000 chars) and existing session (<200 persisted turns, owned by `req.user._id`).
  2. Resolves `turnId = latestMessage.id || crypto.randomUUID()` and `replyId = turnId + ':reply'`.
  3. Performs an **atomic claim** on `CopilotSession`: queries `{ _id, userId, 'messages.id': { $nin: [turnId, replyId] } }` and `$push`es both the `user` message (`complete`) and `assistant` placeholder (`pending`) together—returning `409` if that `turnId` already exists!
  4. Normalizes prior `complete` messages into strictly alternating `user`/`model` pairs ending on `model` (so failed/empty turns never break Gemini's `startChat({ history })` constraint).
  5. Writes SSE headers (`text/event-stream`), wires `res.on('close', ...)` -> `upstream.abort()` only when `!res.writableFinished`, streams chunks, and **refuses silent retries if `chunksSent > 0`** (prevents duplicate paragraphs mid-stream).

### 6. `groundClaims.groundClaims(source, draft)` ([groundClaims.js:25-70](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/groundClaims.js#L25-L70))
- **Why written this way:** LLMs routinely "enhance" weak bullets by fabricating metrics (`"saved $2M"`, `"boosted conversion by 40%"`) that aren't in the candidate's résumé.
- **How it works:** Extracts numeric claims + currencies + scales (`K`/`M`/`B`/`million`) + units (`%`, `x`, `users`, `months`, `ms`, etc.) from both `source` and `draft`, while negative lookbehinds (`(?<![A-Za-z0-9/_.]|[A-Za-z]-)`) avoid flagging tech names (`OAuth2`, `EC2`, `S3`, `HTTP/2`, `UTF-8`, `GPT-4`, `SHA-256`). Range propagation splits spans like `"5–8%"` or `"$100K–$150K"` so endpoints inherit units/scales (`5%`, `8%`, `$100K`, `$150K`). Any numeric claim in `draft` absent from the normalized `Set` becomes `[X%]`, `[$ metrics]`, or `[confirm quantity]`.

### 7. Frontend `readChatStream(body, onText)` ([readChatStream.js:1-31](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-frontend/src/api/readChatStream.js#L1-L31))
- **Why written this way:** TCP/Fetch frames can slice multi-byte UTF-8 characters (`é` in `"résumé"`) or JSON lines mid-character/mid-event. Calling `.decode()` without `{ stream: true }` produces replacement `` characters!
- **How it works:** Maintains `pending` buffer with `new TextDecoder().decode(value, { stream: true })`, extracts complete `\r?\n\r?\n` SSE blocks, parses `data:` lines, calls `onText(event.text)` *before* checking `event.done === true` (so combined `{ text: "world", done: true }` frames never drop final words!), throws if stream ends cleanly without `event.done === true` (`Connection ended before the reply was complete`), and always cancels/releases the reader lock in `finally`.

---

## 6. Frontend and Backend Communication

- **Standard JSON REST calls (`axiosConfig.js`)**: Every authenticated request runs through `api`, injecting `Authorization: Bearer <JWT>`. Short metadata routes time out at **`15,000 ms`**, whereas endpoints matching `AI_ROUTES` upgrade to **`90,000 ms`** cleanly so heavy Gemini calls don't prematurely fail client-side while fast routes stay snappy.
- **Global Auth & Verification Interceptors**:
  - `401`: Purges `localStorage` (`token`, `user`) and redirects to `/login` unless already on `/login`, `/register`, `/verify-email`, `/forgot-password`, or `/reset-password`.
  - `code === 'VERIFICATION_REQUIRED'` (`403`): Redirects unverified accounts to `/verify-email` when outside `/verify-email`.
- **Binary Upload / Private Download (`resumeApi.js`)**:
  - Uploads send `FormData` with field `'resume'` (`Content-Type: multipart/form-data`) so Multer processes streamed bytes.
  - Previews/downloads fetch `GET /api/resume/:id/file` with `responseType: 'blob'`, allowing Bearer header auth (impossible with direct `<img src>` or `<a href="/uploads/...">` links without leaking tokens in URLs!), then synthesize transient `URL.createObjectURL(blob)` links revoked via `setTimeout(..., 1000)`.
- **SSE Streaming (`copilotApi.js` + `readChatStream.js`)**: Uses `fetch()` with `AbortController` because `EventSource` cannot send `POST` JSON bodies or `Authorization` headers.
- **Dev vs Production Routing**: In development (`vite.config.js`), `/api` proxies transparently to `http://localhost:5000`; in production (`NODE_ENV=production`), `VITE_API_URL` points cross-origin requests directly to the API host, gated by `app.js`'s strict `allowedOrigins` CORS allowlist + `CLIENT_URL`.

---

## 7. API Endpoints and Contracts

*(All active mounted routes from [app.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/app.js#L84-L124) and `routes/*.js`; `(JWT + Verified)` means both `protect` and `requireVerified` run.)*

| Endpoint Group | Method & Path | Auth | Request Contract | Response / Key Status Codes | Rate Limit |
| --- | --- | --- | --- | --- | --- |
| **Probes** | `GET /` | Public | — | `200 { message }` | Global 100/15m |
| | `GET /api/health` | Public | — | `200 { status, uptime, timestamp, services: { database, ai } }` | `/api/` 100/15m |
| | `GET /api/readiness` | Public | — | `200 { ready: true }` or `503 { ready: false }` if Mongoose `readyState !== 1` | `/api/` |
| **Uploads Block** | `ALL /uploads/*` | Public | — | Always `403 Direct access to uploaded files is forbidden` | — |
| **Auth** | `POST /api/auth/register` | Public | `{ name, email, password (8–128), mobile?, place?, ... }` | `201 { requiresVerification: true, token, user }` (or fallback OTP request if email-only), `400` dup/`11000`, `502` mail fail (prod) | `/api/` |
| | `POST /api/auth/request-email-otp` | Public | `{ email }` | `200`, `400`, `429` (<60s cooldown or >=5 active/15m), `502` mail fail | `otpLimiter` 15/15m |
| | `POST /api/auth/verify-otp` \| `/verify-email-otp` | Public | `{ email, otp, password?, name?... }` | `201 { token, user }` (atomic OTP consume), `400` invalid/expired/5 attempts | `otpLimiter` 15/15m |
| | `POST /api/auth/login` | Public | `{ email, password }` | `200 { token, user }` (returns `user.isVerified` boolean; token usable to trigger OTP/verify screen), `401` | `/api/` |
| | `POST /api/auth/google` | Public | `{ credential }` (ID token `ey...` or Google access token) | `200 { token, user }`, `401` audience/issuer/email_verified/`googleId` mismatch, `503` unconfigured | `/api/` |
| | `POST /api/auth/logout` | JWT (Header) | Bearer token | `200` (writes `TokenBlocklist` SHA-256 hash + exact `exp`), `401` | `/api/` |
| | `POST /api/auth/forgot-password` \| `/request-password-reset-otp` | Public | `{ email }` | Always `200` generic message (anti-enumeration), `429` 60s cooldown | `otpLimiter` 15/15m |
| | `POST /api/auth/verify-reset-otp` \| `/verify-password-reset-otp` | Public | `{ email, otp }` | `200 { resetToken }` (`JWT_RESET_SECRET` + `purpose:'password_reset'` + hashed `jti`), `400` | `otpLimiter` 15/15m |
| | `POST /api/auth/reset-password` | Public | `{ token, password }` | `200` (atomic `resetPasswordJti` `$unset` + `tokenVersion + 1`), `400` replay/expired | `/api/` |
| | `GET /api/auth/me` | JWT (`protect` only) | — | `200 User` (stripped sensitive fields) | `/api/` |
| **User** | `PUT /api/user/profile` | JWT + Verified | `{ name?, email?, mobile?, place?, careerStage?, desiredRole?, skills?, experience? }` | `200 { success, user }`, resets `isVerified: false` on email switch, `400` `11000` | `/api/` |
| | `PUT /api/user/password` | JWT + Verified | `{ currentPassword, newPassword }` | `200 { success, token }` (new `tokenVersion` token; old JWTs invalidated `401`), `401` wrong current pw | `/api/` |
| | `PUT /api/user/settings/ai` | JWT + Verified | `{ coverTone?, atsKeywords?, autoSuggest?, showConfidence?, strictAts? }` | `200 { success, settings }` (strict allowlist) | `/api/` |
| | `PUT /api/user/settings/notifications` | JWT + Verified | `{ atsComplete?, matchAlerts?, coverReady?, weeklyDigest? }` | `200 { success, settings }` | `/api/` |
| **Resumes & Boost/Rebuild** | `POST /api/resume/upload` | JWT + Verified | `multipart/form-data` `resume` (PDF/DOCX <=5MB) | `201 { resume: { _id, originalName, fileType, createdAt, textPreview } }`, `400` spoofed/corrupt/`<50` chars/size | `/api/` |
| | `GET /api/resume/all` | JWT + Verified | — | `200 { count, resumes }` (excludes `extractedText`, `filePath`, `deletionPending`) | `/api/` |
| | `GET /api/resume/:id` | JWT + Verified | Param `id` | `200 { resume }`, `403` IDOR, `404` | `/api/` |
| | `GET /api/resume/:id/file` | JWT + Verified | Query `download=true` | `200` binary stream (`no-store`, `nosniff`, sanitized `Content-Disposition`), `403`/`404` | `/api/` |
| | `DELETE /api/resume/:id` | JWT + Verified | Param `id` | `200` (marks `deletionPending: true`, runs `finishDeletion` cascade), `403` | `/api/` |
| | `POST /api/resume/enhance` | JWT + Verified | `{ bullet (5–1000), role? (<=120) }` | `200 { enhanced, original, requiresFactReview, ... }`, `400`/`502`/`503` | `apiLimiter` 50/15m |
| | `POST /api/resume/scan` | JWT + Verified | `{ text (10–50000) }` | `200 { scoreImprovement, weakPhrases, recommendations, truncationNotice? }` | `apiLimiter` 50/15m |
| | `POST /api/resume/rebuild` | JWT + Verified | `{ resumeText? \| resumeId?, role?, jobDescription? }` (`>=50` chars) | `201 { success, historyId, improvedResume, originalATS, improvedATS, changes, scores, requiresFactReview, isTruncated }` | `apiLimiter` 50/15m |
| | `GET /api/resume/history` | JWT + Verified | Query `page`, `limit (<=50)` | `200 { count, total, page, totalPages, history }` (omits `originalResume`) | `/api/` |
| | `DELETE /api/resume/history/:id` | JWT + Verified | Param `id` | `200`, `403`, `404` | `/api/` |
| **Unified Arena** | `POST /api/arena/run` | JWT + Verified | `{ feature, inputs, model='auto', compareMode=false, forceRefresh=false }` | `201` fresh / `200 { fromCache: true }` / `200 { coalesced: true }`, `400`, `403`, `404`, `409`, `502`, `503` cap, `504` timeout | `arenaLimiter` 50/15m |
| | `GET /api/arena/history` | JWT + Verified | Query `feature?`, `page`, `limit (<=100)` | `200 { history, total, page, totalPages }` (strips large `resumeText*`, blocks `?feature[$ne]`) | `/api/` |
| | `DELETE /api/arena/history/:id` | JWT + Verified | Param `id` | `200`, `400`, `403`, `404` | `/api/` |
| **Copilot SSE & Chat** | `POST /api/copilot/chat` | JWT + Verified | `{ messages (1–50, each {role, content <=4000, id?}), sessionId?, sourceResume?, resumeText?, jobDescription?, companyName?, targetRole? }` | `200 text/event-stream` (`data: {"text":...}` ... `data: {"done":true}` / `data: {"error":...}`), `400`, `404`, `409` duplicate `turnId` | `/api/` |
| | `POST /api/copilot/title` | JWT + Verified | `{ firstMessage }` | `200 { title }` (graceful fallback to `'New Conversation'`) | `/api/` |
| | `GET /api/copilot/sessions` \| `POST /sessions` | JWT + Verified | `{ title?, messages?, sourceResume? }` | `200 [...]` (excludes `messages`) / `201 Session` | `/api/` |
| | `GET` \| `PUT` \| `DELETE /api/copilot/sessions/:id` | JWT + Verified | `PUT { title?, newMessage?, sourceResume? }` | `200 Session` (`PUT` rejects `messages` array overwrite with `409`) | `/api/` |
| **Legacy / Direct Analysis** | `POST /api/analysis/ats` (alias `/resume/:id/ats`) | JWT + Verified | `{ resumeId, forceRefresh? }` | `200` cached (24h + `resumeHash`) or `201 { analysis }` | `/api/` |
| | `POST /api/analysis/match` | JWT + Verified | `{ resumeId, jobDescription (>=50), forceRefresh? }` | `200` cached or `201 { analysis }` | `/api/` |
| | `POST /api/analysis/cover-letter` (alias `/cover`) | JWT + Verified | `{ resumeId, companyName (1–120), jobDescription (>=20), style?, forceRefresh? }` | `200` cached or `201 { analysis }` | `/api/` |
| | `GET /api/analysis/history/:resumeId` & `/:id` | JWT + Verified | Pagination query on `:resumeId` | `200` (list omits `coverLetterContent`/`jobDescription`), `403`, `404` | `/api/` |
| | `GET /api/analysis/dashboard/stats` | JWT + Verified | — | `200 { stats: { atsScore, profileStrength, totalResumes, totalCoverLetters, recentActivity, scoreTrend } }` | `/api/` |
| **Interview Prep** | `POST /api/interview/generate` & `/regenerate` | JWT + Verified | `{ resume? \| resumeId?, role?, jobDescription?, difficulty, category }` \| `{ historyId }` | `201` / `200 { historyId, matchPercentage, strongSkills, weakSkills, questions, isTruncated?, truncationNotice? }` | `genLimiter` 30/15m |
| | `GET /api/interview/history` & `DELETE /history/:id` | JWT + Verified | Pagination `limit <= 50` | `200 { history }` (omits `resume`) / `200` delete | `/api/` |
| **Bullets / Weak Lang / Outreach** | `POST /api/bullets/enhance` & `/enhance-bulk` | JWT + Verified | `{ bullet (5–1000), jobRole? (<=120) }` \| `{ bullets (1–25 strings) }` | `200 { success, data }` (`Promise.allSettled` partial statuses in bulk), `502`/`503`/`504` | `/api/` |
| | `POST /api/weak-language/text` & `GET /resume/:resumeId` | JWT + Verified | `{ text (20–50000) }` \| param `resumeId` | `200 { data: { scoreImprovement, weakPhrases, recommendations }, resumeName? }`, `502`/`503` | `/api/` |
| | `POST /api/outreach/generate` | JWT + Verified | `{ targetRole (1–150), companyName (1–150), tone, resumeId }` | `200 { success, data: { emailSubject, emailBody, linkedinMessage, requiresFactReview } }`, `409` if resume deleted mid-run | `/api/` |
| **Contact** | `POST /api/contact/submit` | Public | `{ name (2–100), email, message (10–2000) }` | `201 { data: { id, status, createdAt } }`, TTL 90 days | `contactLimiter` 5/15m |

*(Note: Legacy route file `ai-resume-backend/routes/resumeBoostRoutes.js` exists in the tree defining `POST /enhance` & `/scan`, but it is not mounted in `app.js`—its handlers are mounted directly under `/api/resume/enhance` and `/api/resume/scan`.)*

---

## 8. Complete Resume Processing Workflow

1. **Client Pre-Validation (`ResumeUploadZone.jsx`)**: Rejects wrong MIME types or sizes `> 5 MB` before making any HTTP call; accessible `<input>` + browse `<button>` + drag-and-drop.
2. **Multipart Disk Ingestion (`uploadMiddleware.js`)**: Verifies MIME type (`application/pdf` or `.docx`), assigns a UUID filename paired with the MIME-derived extension (fixing `BF-22` where a `.docx` named `cv.pdf` was parsed wrong), and enforces server-side `5 MB` cap (`LIMIT_FILE_SIZE` -> `400`).
3. **Magic-Byte Inspection (`resumeController.validateMagicBytes`)**: Opens the saved file and inspects the first 8 bytes: `%PDF` (`0x25 0x50 0x44 0x46`) for PDF, `PK\x03\x04` (`0x50 0x4B 0x03 0x04`) for DOCX ZIP container. Rejections immediately `await fs.promises.unlink(filePath)` (`400`) so poisoned payloads never remain on disk.
4. **Canonical Text Extraction (`utils/fileParser.js`)**:
   - PDFs: instantiates `new pdfParse.PDFParse(new Uint8Array(dataBuffer))`, extracts `result.text.trim()`, and calls `await parser.destroy()` inside `finally`.
   - DOCX: calls `mammoth.extractRawText({ path: filePath })`.
   - Corrupt archives/PDFs unlink the file (`400 Could not parse document`).
5. **Scanned/Image PDF Gate (`resumeController.js:79-85`)**: If `extractedText.length < 50`, deletes the file and returns `400`, preventing downstream features from burning Gemini tokens on empty/OCR-less documents.
6. **Sanitized Storage (`Resume.create`)**: Strips directory components via `path.basename(originalname)` and replaces non-whitelisted chars (`[^a-zA-Z0-9._ -]`) with `_`, saving `extractedText` in MongoDB so subsequent analyses, comparisons, copilot chats, and rebuilds never re-parse disk files.
7. **Bounded Consumption (`rebuildInput.prepareBoundedText`)**: When passed into AI prompts (`resume_rebuilder`, `interviewQuestionsService`, `outreachService`, `weakLanguageService`, `copilotController`), text is sliced cleanly at **Unicode code-point boundaries** (`Array.from(original).slice(0, maxChars)` up to `25,000` chars) so 4-byte emojis/UTF-16 surrogate pairs are never severed mid-character, returning `isTruncated` + `truncationNotice` warnings to the user.
8. **Private Authenticated Access (`getResumeFile`)**: Re-verifies DB ownership, asserts `path.dirname(resolvedPath) === uploadDir`, sets `Cache-Control: private, no-cache, no-store, must-revalidate` and `X-Content-Type-Options: nosniff`, strips `["\r\n\\]` from filenames, and streams the file with UTF-8 RFC 5987 `filename*=`.
9. **Race-Safe Deletion Cascade (`deleteResume`, `resumeRetention.js`, `reconcileResumes.js`)**:
   - Step A: Atomically sets `deletionPending: true` (`Resume.findOneAndUpdate`)—immediately hiding the resume from Mongoose `pre(/^find/)` / `countDocuments` queries while keeping it discoverable to explicit delete handlers.
   - Step B: `finishDeletion` removes the disk file via `fs.rm(..., { force: true })` (checking `path.dirname`) and runs parallel `deleteMany` across `Analysis`, `InterviewHistory`, `ResumeBoostHistory`, `CopilotSession`, and `ArenaHistory`, before deleting the `Resume` document.
   - Step C (Mid-flight writer protection): Every async AI writer (`arenaController`, `analysisController`, `interviewPrepController`, `resumeRebuildController`, `copilotController`) runs `checkSources(record, ids, userId)` after inserting its result—deleting its own newly saved document and returning `409` if the source resume went missing or `deletionPending: true` during generation!
   - Step D (Crash recovery): `node ai-resume-backend/scripts/reconcileResumes.js [--apply]` completes interrupted `deletionPending: true` deletions and clears dangling `Analysis` / `ArenaHistory` rows without touching ambiguous text-only snapshots.

---

## 9. Resume Scoring Algorithms

Resume Copilot uses two scoring layers—**AI diagnostic heuristics** generated by Gemini against structured JSON schemas (`config/features.js`) and **deterministic quantitative rubric evaluation** in `services/ScoringEngine.js` ([ScoringEngine.js:14-203](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/ScoringEngine.js#L14-L203)) + `analysisController.getDashboardStats`.

### `ScoringEngine.scoreOutput(feature, output, executionTime)`

All numeric extractions pass through `finiteClamped(val)` (`typeof val === 'number' && Number.isFinite(val)` -> rounded and clamped to `[0, 100]`, otherwise `null`), ensuring `NaN`, `Infinity`, `-50`, or `999` never propagate.

1. **Grammar (`weight = 0.15`)**:
   - If `Array.isArray(output.grammarIssues)`: $\max(20, 100 - 15 \times |\text{grammarIssues}|)$ (floor of 20 prevents complete zero-out).
   - Else uses `finiteClamped(output.grammarScore)`, defaulting to **`100`** if omitted.
2. **Readability (`weight = 0.15`)**: `finiteClamped(output.readabilityScore) ?? finiteClamped(output.readability) ?? 0`.
3. **Keyword Density (`weight = 0.15`)**:
   - Checks `finiteClamped(output.keywordCoverage) ?? finiteClamped(output.matchScore)`.
   - Else if both `matchedSkills` & `missingSkills` arrays exist: $\text{round}\big(\frac{|\text{matched}|}{|\text{matched}| + |\text{missing}|} \times 100\big)$ (or `50` if both arrays are empty).
   - Else if `missingKeywords` exists: $\max(20, 100 - 8 \times |\text{missingKeywords}|)$, otherwise `0`.
4. **ATS Score (`weight = 0.20`)**: First non-null of `atsScore`, `improvedATS`, `matchScore`, `hiringFitScore` (default `0`).
5. **Professionalism (`weight = 0.15`)**: `finiteClamped(output.professionalismScore) ?? 0`.
6. **Completeness (`weight = 0.10`)**:
   - Traverses own enumerable keys (`Object.prototype.hasOwnProperty.call`) with a `WeakSet` cycle guard.
   - Counts empty fields (`null`, `undefined`, `""`, or `[]` *unless* key is in `positiveEmptyFields = {'grammarIssues', 'missingKeywords', 'weaknesses'}` where empty means "0 defects found").
   - Recurses into nested non-array objects (and nested objects inside arrays, *not* primitive array elements after `BF-27`).
   - Formula: $\text{round}\big(\frac{\text{totalFields} - \text{emptyFields}}{\text{totalFields}} \times 100\big)$ (fallback `90` if 0 fields).
7. **Practicality (`weight = 0.10`)**: Sums item counts across `["suggestions", "recommendations", "steps", "factors", "reasons", "criticalFeedback", "weakPhrases", "changes", "keyHighlights"]` -> $\min(100, 60 + 8 \times \text{suggestionsCount})$.
8. **Overall Score**:
   - Uses `finiteClamped(output.overallScore)` when explicitly provided by the model within `[0, 100]`; otherwise computes:
     $$\text{overall} = \text{round}(0.15G + 0.15R + 0.15K + 0.20A + 0.15P_r + 0.10C + 0.10P_a)$$

### Arena Winner Selection (`evaluateArenaRun`)
- Failed runs (`res.error`) receive zeroed scorecards and are excluded from winners.
- Across `validResults`, strict `>` selects `bestOverall` (on `scores.overall`), `bestATS`, `bestGrammar`, `bestRecruiter` (`scores.professionalism`), and strict `<` selects `bestSpeed` (`executionTime`). First valid model wins ties. If zero models succeed, `winner` and `bestResults.*` return `null` (producing HTTP `502`).

### Dashboard Profile Strength (`analysisController.getDashboardStats`)
$$\text{profileStrength} = \begin{cases} 0 & \text{totalResumes} = 0 \\ \min\big(100, \text{round}(0.8 \times \text{maxAtsScore} + 5 \times \text{totalResumes})\big) & \text{totalResumes} > 0 \end{cases}$$
Here `maxAtsScore` takes the maximum ATS score across both `ArenaHistory` and legacy `Analysis` collections via parallel `.aggregate()` queries.

---

## 10. AI Integration and Prompt Engineering

- **Key Management (`KeyManager.js`)**: Splits comma-separated `GEMINI_API_KEY` secrets once on first use and rotates round-robin (`currentIndex = (currentIndex + 1) % keys.length`) across quota pools.
- **Model Registry & Aliases (`config/models.js`)**: Defines physical models (`gemini-2.5-flash-lite`, `gemini-2.5-flash`) and compatibility aliases (`gemini-pro` and `gemini-flash-latest` resolving to `gemini-2.5-flash`). Crucially, Compare Mode runs `DISTINCT_ARENA_MODELS` (`["gemini-2.5-flash-lite", "gemini-2.5-flash"]`)—never comparing an alias against its own underlying model (`A06` fix).
- **Task Routing (`ModelRouter.js`)**: When `model === 'auto'`, routes lightweight tasks (`resume_boost`, `salary_estimator`, `roadmap_generator`, `resume_chat`) to `gemini-2.5-flash-lite`, `ats_analysis` / `cover_letter` / `outreach` / `resume_rebuilder` to `gemini-pro` alias, and `jd_match` / `interview_prep` / `resume_comparison` to `gemini-2.5-flash`.
- **Two-Stage Input/Output Defenses**:
  1. *Pre-Generation (`ValidationEngine.js`)*: Strips huge `resumeText` fields and sends secondary text inputs (`targetRole`, `companyName`, `goal`, etc.) to `gemini-2.5-flash-lite` (`temperature: 0.1`, `8s` timeout) to reject joke/gibberish inputs ("Batman", "asdfgh") with `400`. Fails open if Gemini errors out.
  2. *Prompt Framing (`config/features.js`, service prompts)*: Embeds clear XML-like/triple-quote boundaries (`"""..."""`), strict JSON schema templates, score calibration instructions (most résumés score 40–60; penalize buzzwords/lack of metrics), and explicit non-fabrication rules.
  3. *Temperature & Token Controls*: `ComparisonEngine` uses `temperature: 0.1` + `maxOutputTokens: 8192` for reliable JSON structure; `weakLanguageService` passes `responseMimeType: "application/json"` (`temperature: 0.2`, `2048`); `bulletEnhancerService` uses `400`; `interviewQuestionsService` & `resumeRebuildService` use `6000`.
  4. *Post-Generation Guard (`OutputValidator.js` + `featureContracts.js` + `groundClaims.js`)*: Never trusts raw LLM output. Rejects missing required keys, invalid enums (`winner`, `decision`, `marketDemand`), inverted salary bands (`min > max` or invalid currency), non-finite scores, then scrubs numeric hallucinations across generative features (`resume_boost`, `resume_rebuilder`, `cover_letter`, `outreach`) and flags `requiresFactReview: true`.

---

## 11. Database Design

MongoDB (Mongoose `^9.6.3`) manages **11 active collections** (+ 2 legacy schemas kept for reference):

| Collection (`Model`) | Purpose & Pattern | Key Relationships & Indexes | Lifecycle / Hooks |
| --- | --- | --- | --- |
| `users` (`User`) | Auth credentials, profile, preferences | `email` (unique), `googleId` (`sparse: true, index: true`), `tokenVersion`, `passwordChangedAt`, `resetPasswordJti`, embedded `settings.{ai,notifications}` | `pre('save')` hashes `password` (`bcrypt` cost `10`) when modified; `.matchPassword()` compares hashes |
| `otps` (`OTP`) | Purpose-scoped verification codes (`signup`, `password_reset`, `email_verification`) | `{ email, purpose, consumed, expiresAt }` compound index; `userId -> User`; `otpHash` (SHA-256) | `createdAt: { expires: 3600 }` Mongo TTL backstop; single-use atomic update checks `attempts < 5` |
| `tokenblocklists` (`TokenBlocklist`) | Logged-out JWT revocation | `tokenHash` (unique SHA-256 index), legacy `token` (`sparse`), `userId -> User` | `expiresAt: { expires: 0 }` TTL deletes revoked rows immediately upon JWT expiration |
| `resumes` (`Resume`) | Parsed document store (`pdf`/`docx`) | `user -> User`, `{ user, deletionPending, createdAt: -1 }`, `deletionPending` index, `extractedText` cached | `pre(/^find/)` & `pre('countDocuments')` inject `deletionPending: { $ne: true }` unless filter explicitly specifies `deletionPending` |
| `analyses` (`Analysis`) | **Polymorphic schema** (`ats_analysis`, `jd_match`, `cover_letter`) | `resume -> Resume`, `user -> User`, `resumeHash`; indexes: `{ resume, user, createdAt: -1 }`, `{ user, type, createdAt: -1 }`, `{ user, resume }` | Cascade deleted by `resumeRetention.finishDeletion` |
| `arenahistories` (`ArenaHistory`) | Multi-model outputs, timings, tokens, rubric scores, cache keys | `userId -> User`, `sourceResumes -> [Resume]`, `cacheKey` (`sparse`), embedded `results` (`Mixed` `output`, `scores`); 7 compound indexes including `'input.resumeId*'` | Queried via 24h TTL window (`createdAt >= last24h`) on `cacheKey`; cascade deleted cleanly |
| `copilotsessions` (`CopilotSession`) | Streaming chat sessions & context bindings | `userId -> User`, `sourceResume -> Resume`, `{ userId, createdAt: -1 }`, embedded `[messageSchema]` (`id`, `role`, `status`: `pending\|complete\|failed\|interrupted`) | Atomic `$push` claims turns without concurrency overwrite; deleted when `sourceResume` deletes |
| `interviewhistories` (`InterviewHistory`) | Interview Q&A sessions (skills + 25 questions) | `userId -> User`, `sourceResume -> Resume`, `{ userId, createdAt: -1 }`, `{ userId, sourceResume }`, `{ userId, resume }` | Updated in place on `/regenerate`; cascade deleted when linked resume deletes |
| `resumeboosthistories` (`ResumeBoostHistory`) | Full AI resume rewrites, diff `changes`, `scores`, `keywordReport` | `userId -> User`, `sourceResume -> Resume`, `{ userId, createdAt: -1 }`, `{ userId, sourceResume }` | Cascade deleted on `sourceResume` deletion; ambiguous null-source legacy rows preserved by `reconcileResumes` |
| `resumeboosts` (`ResumeBoost`) | Standalone bullet rewrite logs | `userId -> User`, `originalBullet`, `enhancedBullet` | Simple audit/history log written by `resumeBoostController.enhanceSingle` |
| `weaklanguages` (`WeakLanguage`) | Detected weak/passive phrase pairs + score delta | `userId -> User`, `weakPhrase`, `improvedPhrase`, `score` | Inserted via `WeakLanguage.insertMany(docs)` on `/api/resume/scan` |
| `contactqueries` (`ContactQuery`) | Public landing-page inquiries | `{ createdAt: -1 }` | `createdAt: { expires: 7776000 }` (90-day automatic TTL purge) |
| *Legacy unmounted* | `InterviewPrep`, `VoiceInterviewSession` | — | Defined in `models/`, not wired into active Express routes |

---

## 12. Authentication and Authorization

1. **Email Signup & Verification (`isVerified` two-stage lifecycle)**:
   - `POST /api/auth/register` validates inputs, creates `User` with `isVerified: false`, generates cryptographic 6-digit OTP (`crypto.randomInt(100000, 1000000)`), stores `SHA-256("${email}:signup:${otp}")` in `OTP`, dispatches email via Brevo v3 (with SMTP fallback). Outside `NODE_ENV=test`, SMTP/Brevo failure **deletes the OTP record** and returns `502` (so the user isn't locked out by the 60s resend cooldown `BF` / `E8`).
   - `POST /api/auth/verify-otp` performs an **atomic single-use claim**: `OTP.findOneAndUpdate({ email, purpose: 'signup', otpHash, consumed: false, expiresAt: { $gt: now }, attempts: { $lt: 5 } }, { $set: { consumed: true, consumedAt } })`. Failed checks increment `attempts` (`$inc: { attempts: 1 }`), blocking OTP brute force after 5 guesses. Sets `user.isVerified = true` and returns an access JWT.
2. **Access Token & Middleware Enforcement (`authMiddleware.js`)**:
   - `protect` checks:
     1) `TokenBlocklist` (`$or: [{ tokenHash }, { token }]`) — instant logout revocation.
     2) `jwt.verify(token, process.env.JWT_SECRET)`.
     3) Purpose lock: `if (decoded.purpose && decoded.purpose !== 'access') return 401` — rejects leaked password-reset tokens.
     4) `tokenVersion` equality (`(decoded.tokenVersion ?? 0) === (user.tokenVersion ?? 0)`) and `decoded.iat >= passwordChangedAt`.
   - `requireVerified` rejects `req.user.isVerified !== true` with `403 { code: 'VERIFICATION_REQUIRED' }` on **every** workspace router (`/resume`, `/analysis`, `/bullets`, `/interview`, `/weak-language`, `/arena`, `/outreach`, `/user`, `/copilot`). Notice `GET /api/auth/me` intentionally uses `protect` *without* `requireVerified` so unverified users can hydrate `/verify-email`.
3. **Password Reset Recovery (`verifyPasswordResetOtp` -> `resetPassword`)**:
   - Signs `resetToken` with a **separate** `JWT_RESET_SECRET` (`purpose: 'password_reset'`) and embeds a random UUID `jti` whose SHA-256 hash lives in `User.resetPasswordJti` (10m expiry).
   - `resetPassword` executes one atomic `User.findOneAndUpdate` matching `_id`, `resetPasswordJti`, and `resetPasswordExpires > now`, `$set`ting the new bcrypt hash + `passwordChangedAt`, `$inc: { tokenVersion: 1 }`, and `$unset`ting `resetPasswordJti`/`resetPasswordExpires`. Concurrent replays return `400`, and all prior sessions drop on their next request (`401`).
4. **Google OAuth (`googleLogin`)**: Verifies JWT ID tokens via `OAuth2Client.verifyIdToken` (`iss` in `['accounts.google.com', 'https://accounts.google.com']`, `aud === GOOGLE_CLIENT_ID`, `email_verified === true`) or falls back to Google's `tokeninfo` + `userinfo` endpoints with `aud` & `email_verified` verification, and refuses binding if `user.googleId && sub && user.googleId !== sub` (`401`).
5. **Resource Ownership (IDOR prevention)**: Every resume, analysis, arena log, copilot session, interview history, and rebuild history query filters by or explicitly compares `resource.user(Id).toString() === req.user._id.toString()` returning `403`/`404`.

---

## 13. Security Mechanisms

| Threat Vector | Concrete Code Defense |
| --- | --- |
| **NoSQL Operator Injection (`{ $ne: "" }`, `$gt`)** | `validationHelper` (`typeof val === 'string'` on every `req.body` field), `normalizeEmail` type guards, Mongoose `ObjectId.isValid` guards, `arenaController` blocking `?feature[...]` query bracket parameters (`400`), `userController` strict field allowlisting. |
| **Mass Assignment / Privilege Escalation** | `registerUser` & `verifyEmailOtp` pick exact profile fields (never accepting `isVerified`, `tokenVersion`, `googleId`, or `resetPasswordJti` from `req.body`); `userController` validates settings enums/booleans one by one. |
| **Prototype Poisoning & Hostile JS Objects** | `ScoringEngine` uses `Object.prototype.hasOwnProperty.call` and `WeakSet`; `featureContracts` uses `Object.hasOwn`; Express body checks validate `!Array.isArray(obj) && typeof obj === 'object'`. |
| **File Upload Attacks (EXE/PNG spoofing, path traversal, CRLF, SSRF, DoS)** | `multer` UUID storage + `5 MB` cap + MIME filter; `validateMagicBytes` verifies `%PDF`/`PK\x03\x04` headers on disk and unlinks spoofs; `app.use('/uploads')` returns `403`; `getResumeFile` checks `path.dirname(resolved) === uploadDir`, sets `nosniff` + `no-store`, and strips `["\r\n\\]` from `Content-Disposition`. |
| **Cross-Origin Abuse & Clickjacking / Header Injection** | `helmet({ crossOriginResourcePolicy: false })`; explicit CORS `allowedOrigins` callback (`403` error); `250kb` `express.json`/`urlencoded` body limit (`413`). |
| **XSS / Protocol Injection in AI Outputs** | `StreamingMessage` and `ResumePDFGenerator` render Markdown via `react-markdown` (no `rehype-raw`, no `dangerouslySetInnerHTML`), whose `defaultUrlTransform` neutralizes `javascript:`, `vbscript:`, and `data:text/html` links (tested in `stream.test.js`). |
| **Prompt Injection & Metric Fabrication** | Prompt inputs delimited inside `"""..."""` with strict schema verification (`OutputValidator` + `featureContracts`) rejecting unexpected scores/fields + `groundClaims` replacing hallucinated `$`/percentage/unit claims not grounded in source text (`[$ metrics]`, `[X%]`, `[confirm quantity]`) + export confirmation dialogs (`ArenaWorkspace`, `OutreachPage`). |
| **Credential / Log Leakage** | `errorHandler.redactSensitiveData` masks `password|token|otp|secret|jwt` pairs and `Bearer ...` strings; `getProfile` strips `-password -resetPasswordJti -resetPasswordExpires -tokenVersion -googleId`; `OTP` stores only `SHA-256` digests; `sendOtpEmail` never logs OTPs in production. |

---

## 14. Error-Handling Mechanisms

- **Global Express 5 Error Funnel ([errorHandler.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/middleware/errorHandler.js#L24-L97))**: Normalizes HTTP errors into `{ success: false, message }` for: `413` (`entity.too.large`), `403` (`CORS` policy rejections), `400` (`11000` duplicate key, `ValidationError`, `CastError`, Multer `LIMIT_FILE_SIZE`), `401` (`JsonWebTokenError`, `TokenExpiredError`), suppressing stack traces outside `development` and logging compact redacted JSON events outside `test`.
- **Resilient Controller Propagation (`BF-28`, `BF-29`)**: Controllers explicitly trap `E11000` -> `400`, check `error.statusCode` (`502`/`503`/`504`) and `SyntaxError`/AI validation failures -> `502`, and avoid leaking raw internal stack/driver messages on `500`.
- **Mid-Stream SSE Protection (`copilotController.js:358-412`)**: Once SSE headers flush (`res.headersSent`), HTTP status codes can no longer change. Any subsequent error checks `!res.writableEnded`, emits a structured SSE error frame (`data: {"error": ..., "interrupted": true}\n\n`), saves partial progress cleanly (`'interrupted'` vs `'failed'`), and closes cleanly without crashing Express.
- **Unlinked Disk Safety (`resumeController.js:111-116`)**: Any throw inside `uploadResume` triggers `await fs.promises.unlink(req.file.path).catch(() => {})` inside `catch` before calling `next(error)`.
- **Explicit Fail-Open vs Fail-Closed Design**:
  - *Fail-Open*: `ValidationEngine.validateInputs` (`{ isValid: true }` on AI error) & `copilotController.generateTitle` (`'New Conversation'` on error) — ensures secondary conveniences never block core features during minor glitches.
  - *Fail-Closed*: `server.js` startup secrets, `sendOtpEmail` outside `test`, `OutputValidator` (`502` on broken AI schemas, preventing corrupted DB rows), and `groundClaims` claim masking.
- **Frontend Boundary (`GlobalErrorBoundary.jsx`)**: Catches React render exceptions cleanly with a one-click workspace reload UI instead of a blank screen.

---

## 15. Performance Optimizations

1. **Deterministic 24-Hour Caching (`ArenaHistory` & `Analysis`)**: Hashing canonical inputs + prompt + model config allows `findOne({ userId, cacheKey, createdAt: { $gte: last24h } })` over compound index `{ userId: 1, cacheKey: 1, createdAt: -1 }`, bypassing 10–25s Gemini calls on repeat runs.
2. **In-Flight Request Coalescing (`ActiveRuns`)**: Duplicate simultaneous `POST /api/arena/run` calls join the running promise instead of spawning redundant Gemini requests (cuts token cost and rate-limit pressure under rapid clicks/retries).
3. **Upload-Once Text Extraction**: Extracting text into `Resume.extractedText` once at upload avoids re-reading and re-parsing 5 MB PDFs/DOCXs on every ATS scan, JD match, cover letter, or Copilot prompt.
4. **MongoDB Projections & Indexes**: List views explicitly exclude heavy text blobs (`Resume.getAllResumes` uses `.select('-extractedText -filePath')`, `getArenaHistory` excludes `-input.resumeText*`, `getSessions` excludes `-messages`, `Analysis.getHistory` excludes `-coverLetterContent -jobDescription`), paired with selective compound indexes.
5. **Parallel Execution**: Multi-model Arena comparison runs models concurrently (`Promise.all`), `DashboardPage` & `InterviewPrepPage` fetch initial datasets concurrently, and `finishDeletion` deletes across all 5 child collections in parallel (`Promise.all`).
6. **Frontend Bundle Optimization (`App.jsx`, `vite.config.js`, `ResumePDFGenerator.jsx`)**: Route-level `React.lazy`, manual vendor chunks (`vendor-react`, `vendor-ui`), and dynamic `import('html2pdf.js')` keep the `975.75 kB` PDF export bundle out of initial page load (`index` chunks stay `96.12 kB` + `118.00 kB`).

---

## 16. Time and Space Complexity of Important Algorithms

Let $N$ = length of raw AI response string, $L$ = length of résumé/input text (chars or code points), $K$ = number of keys in nested JSON object, $F$ = total fields reachable in parsed AI output object, $S$ = source text length, $D$ = draft text length, $M$ = chat session history length, $C$ = number of SSE bytes buffered.

| Algorithm / Function | Time Complexity | Space Complexity | Notes & Nuances |
| --- | --- | --- | --- |
| **`aiHelper.extractAndCleanJSON(rawText)`** | **$O(N)$ typical; $O(N^2)$ adversarial** | **$O(N)$** (balanced slices + fixed string) | When a valid top-level JSON spans `[i..end]`, `i = end` skips scanning its interior ($O(N)$ total). Only adversarially nested *invalid* braces `{ a { b { c ...` without closing JSON retry inner `{` positions ($O(\text{openings} \times N)$). |
| **`arenaController.canonicalize` + `computeCacheKey`** | **$O(K \log K + L)$** | **$O(K + L)$** (rebuilt prompt + SHA-256) | `Object.keys().sort()` adds $O(k \log k)$ per object level; SHA-256 digests `resumeText` and `buildPrompt()` linearly in $O(L)$. |
| **`ScoringEngine.scoreOutput` (`traverse` + `WeakSet`)** | **$O(F)$** | **$O(d + F)$** ($d$ recursion depth + `WeakSet` visited refs) | Each object node visited at most once thanks to `WeakSet` cycle breaker; primitive arrays do not recurse per element. |
| **`groundClaims.groundClaims(source, draft)`** | **$O(S + D)$** | **$O(E + D)$** ($E \le S$ distinct normalized metrics in `Set`) | Single regex pass extracts evidence into a hash `Set` ($O(1)$ amortized membership lookup), plus range pass, then single regex `.replace()` over draft ($O(D)$). Alternative fuzzy/edit-distance matching per claim would be $O(E \cdot D)$. |
| **`rebuildInput.prepareBoundedText`** | **$O(L)$** | **$O(L)$** | `Array.from(original)` allocates an array of UTF-32 code points in $O(L)$ so surrogate pairs aren't torn; avoids slicing naive UTF-16 `str.slice(0, maxChars)` which would risk broken half-emojis (for 25k chars, memory overhead is ~200 KB—tiny, though unbounded strings before `250kb` cap are capped by Express!). |
| **`copilotController` History Alternation** | **$O(M)$** ($M \le 48$) | **$O(M)$** | Single linear pass bounded at the last 48 messages via `.slice(-48)` in memory, popping trailing `'user'` turns to strictly alternate `user`/`model`. |
| **`readChatStream(body, onText)`** | **$O(C)$** amortized | **$O(B_{\max})$** ($B_{\max}$ = largest single SSE event block) | Scans newly appended SSE buffer; could slice inefficiently if an adversary sent 1 single 10 MB SSE event without `\n\n`, bounded upstream by Gemini `maxOutputTokens`. |
| **`authController` OTP & Password Security** | **$O(1)$** (SHA-256 64-char digest); `bcrypt` cost $2^{10}$ fixed work factor | **$O(1)$** | `bcrypt` cost factor 10 adds ~60–100 ms intentionally per hash to defeat offline brute-force while keeping async event loop responsive via libuv threadpool. |

---

## 17. Architectural Trade-Offs

| Decision Made | Alternative | Why Current Choice Fits & What Breaks If Pushed |
| --- | --- | --- |
| **Express Modular Monolith** | Microservices (Auth service, Parser service, AI Worker service) | Eliminates network hops, distributed tracing, and multi-repo deployment overhead while keeping clean internal module boundaries (`routes` -> `controllers` -> `services`). Becomes bottleneck only if heavy PDF/AI CPU bursts starve lightweight auth/REST calls at scale. |
| **Local Disk Uploads (`/uploads/resumes`)** | Object Storage (AWS S3 / GCS) + signed URLs | Zero external bucket setup/cost during local development and single-container deployment (Render). **Trade-off:** Breaks horizontally behind multi-instance load balancers without shared filesystem/S3, and ephemeral container restarts wipe local uploads. |
| **In-Memory `ActiveRuns` & `express-rate-limit`** | Redis distributed locks & rate stores | Sub-millisecond coalescing without managing a Redis cluster. **Trade-off:** Two Node replicas won't deduplicate identical runs or share IP rate buckets across instances. |
| **`localStorage` JWT Storage** | `HttpOnly; Secure; SameSite` Cookie + Refresh Token rotation | Simplifies cross-origin SPA hosting (`Vercel` UI + `Render` API) with explicit `Authorization` headers and zero CSRF cookie setup. **Trade-off:** Any third-party JS XSS on origin can read `localStorage.getItem('token')`—mitigated strictly via React escaping, safe `react-markdown`, `defaultUrlTransform`, and short/revocable `tokenVersion` + `TokenBlocklist`. |
| **Regex/Normalized `groundClaims` Verifier** | Second LLM Fact-Checker call | Deterministic, zero latency (<1 ms), zero extra Gemini cost, caught in `remediation.test.js` & `qaAdversarial.test.js`. **Trade-off:** Checks *quantities/units/currencies* only, not semantic hallucinations (e.g., inventing an employer or tool name—addressed partly via `requiresFactReview` disclosure & confirmation modals). |
| **Synchronous 90s Request Hold + SSE** | Job Queue (BullMQ/Redis) + Polling / WebSockets | Gives instant streaming feedback (`Copilot`) and single-roundtrip JSON responses (`Arena`) with simple error states. **Trade-off:** Ties up HTTP connections on PaaS proxies (many proxies like Heroku/Nginx enforce 30–60s idle timeouts unless SSE keepalives/headers are tuned). |

---

## 18. Major Bugs Discovered and How They Were Solved

Across the three engineering audit & QA rounds (`E1`–`E15`, `BF-16`–`BF-25`, and `BF-26`–`BF-30`), major resolved defects fall into 5 architectural themes:

1. **Data Integrity & Deletion Races (`E1`, `BF-24`, `BF-28`)**:
   - *Bugs:* Deleting a resume orphaned `ArenaHistory`, `InterviewHistory`, `CopilotSession`, and `ResumeBoostHistory`; two simultaneous deletions or mid-generation deletion left dangling records; deleting/changing a session's missing resume risked erasing the whole `CopilotSession`; concurrent signups/profile email switches threw HTTP `500` on Mongo `E11000`.
   - *Solutions:* Soft-tombstone `deletionPending: true` + `pre(/^find/)` query filter -> atomic parallel `finishDeletion` + post-write `checkSources` `409` rollback + dry-run/apply `reconcileResumes.js`; explicit `E11000` -> `400` mapping.
2. **AI Hallucination, Silent Bad Schemas & Extraction (`E3`, `E4`, `E9`, `BF-16`, `BF-20`, `BF-21`, `BF-26`, `BF-27`)**:
   - *Bugs:* 9 of 17 Arena validators accepted structurally empty objects or invented hardcoded default scores (`85/80/75`); `ScoringEngine` accepted `NaN`/`Infinity`, crashed on poisoned `hasOwnProperty` or cycles, and diluted completeness with primitive array elements; `groundClaims` stripped digits inside `"OAuth2"`/`"HTTP/2"` while missing ranges (`5–8%`); `featureContracts` threw `ReferenceError: text is not defined` on `resume_chat`; `aiHelper` greedy regex broke JSON wrapped in `[bracketed]` commentary; naive `.slice(0, 25000)` tore UTF-16 emojis.
   - *Solutions:* Unified `featureContracts` + `OutputValidator` across all 17 features, `finiteClamped` + `WeakSet`, technical identifier negative-lookbehinds + range propagation in `groundClaims`, code-point-safe `prepareBoundedText`, and balanced JSON scanner in `extractAndCleanJSON`.
3. **Auth, Session & Privilege Enforcement (`E8`, `E10`, `E11`, `BF-17`, `BF-25`, `BF-29`, `BF-30`)**:
   - *Bugs:* Failed registration OTP email locked users behind a 60s cooldown cleanly; changing passwords kept old JWTs valid *or* broke the active user's own Settings session; unverified users weren't blocked on every workspace endpoint; non-string `{ $ne: null }` payloads crashed `bcrypt`/Mongoose (`500`); `bulletEnhancerController`, `weakLanguageController`, and `resumeBoostController` masked `503`/`502` failures as `500` and left `jobRole` unbounded.
   - *Solutions:* Fail-closed `sendOtpEmail` deletes failed OTPs; `tokenVersion` + `JWT_RESET_SECRET` + single-use `resetPasswordJti` + returning a refreshed JWT on `updatePassword`; `requireVerified` mounted across all workspace routers; strict `validationHelper` + Express 5 `req.body || {}` guards (`BF-23`); upstream `statusCode` propagation.
4. **Copilot Concurrency & SSE Framing (`E2`, `E6`, `BF-24`)**:
   - *Bugs:* Simultaneous chat requests overwrote `messages` arrays; client disconnect didn't abort Gemini streams; failed blank turns corrupted `user`/`model` alternation; `{ text: "world", done: true }` combined SSE chunks dropped text; `readChatStream` resolved cleanly on truncated EOF without `done: true`.
   - *Solutions:* Atomic `$nin: [turnId, replyId]` claim + `$push` (`409` on duplicate turn, `409` blocking full-array `PUT`); `AbortController` on `!res.writableFinished`; `chunksSent > 0` safe interrupt path; strict alternating history builder; `readChatStream` byte-boundary UTF-8 decoding and premature EOF rejection.
5. **Document Parsing & Frontend UX/Accessibility (`E5`, `E12`, `E14`, `BF-22`, `BF-25`)**:
   - *Bugs:* `.docx` uploaded with wrong filename parsed as `.pdf` (`uploadMiddleware` & `fileParser`); `InterviewPrep` / `Outreach` missing full mounted pages or truncation disclosures; fake Settings API keys (`sk_live_rc_*`) and hardcoded Copilot metrics; `CommandPalette` missing dialog ARIA and nested interactive SVGs failing axe-core.
   - *Solutions:* MIME-derived file extensions + explicit `fileType` precedence; real mounted `/interview-prep` and `/outreach` routes; honest metrics/settings cards; accessible dialogs & contrast verified (`0` WCAG 2.1 AA violations across viewports).

---

## 19. Scalability Limitations

1. **Single-Process In-Memory State (`ActiveRuns` & `express-rate-limit`)**: Deduplication maps and rate limiters don't share across clustered workers or multi-replica deployments.
2. **Local Disk Persistence (`/uploads/resumes`)**: Cannot scale across stateless multi-container servers (`Kubernetes`/multiple Render dynos) without losing uploaded binary files or failing `/api/resume/:id/file` downloads routed to a sibling pod.
3. **Long-Lived Synchronous AI Requests**: `POST /api/arena/run` (up to `90s`) and SSE streams tie up HTTP sockets and hit typical CDN/reverse-proxy timeouts (`30–60s` idle cutoffs) under large multi-model runs or slow upstream responses.
4. **No OCR for Image PDFs**: PDFs without embedded text streams (`< 50` chars) fail intentionally at upload instead of falling back to OCR.
5. **MongoDB Document Growth on Heavy Conversations / History**: Embedding up to 200 messages in `CopilotSession` and bulky `Mixed` JSON arrays inside `ArenaHistory.results` is safe well below MongoDB's 16 MB BSON limit (~100–500 KB max), though unarchived old logs grow disk footprint without user archival TTLs.
6. **Per-Key Quota Exhaustion without Backoff Health Map**: `KeyManager` rotates sequentially across keys without temporarily sidelining an exhausted (`429`) key (`circuit breaker` cooldown).

---

## 20. Potential Future Improvements

1. **Object Storage Migration (S3 / Cloudflare R2 / GCS)**: Store encrypted binaries outside compute nodes and stream downloads via authenticated backend proxy or short-lived signed URLs while retaining magic-byte inspection.
2. **Redis Shared Coordination Layer**: Move `ActiveRuns` coalescing leases, `express-rate-limit` counters, `TokenBlocklist`, and 24-hour Arena cache lookups to Redis for multi-instance horizontal scaling.
3. **Background Queue + Worker Pool (BullMQ)**: Offload heavy multi-model Arena comparisons and `resume_rebuilder` jobs onto async workers notifying the SPA over SSE/WebSockets (`202 Accepted` + job ID), eliminating gateway timeout risks.
4. **Hardened Token Session Architecture**: Issue short-lived (`15m`) access JWTs + rotating refresh tokens stored in `HttpOnly; Secure; SameSite=Strict/Lax` cookies alongside CSRF mitigation.
5. **Hybrid Deterministic + Semantic Evaluation**: Combine rule-based ATS keyword/section-header parsers (`compromise`/BM25 skill extraction + quantifiable-bullet ratio) and NLI factuality checks alongside Gemini outputs so scores aren't wholly dependent on LLM numeric consistency.
6. **Optional OCR Pipeline & Circuit-Breaker Key Pool**: Add an isolated OCR fallback (Tesseract / Document AI) for scanned PDFs and per-key exponential cooldown tracking inside `KeyManager`.


---

## 21. Project-Specific Technical Interview Questions (56 Questions & Answers)

### Architecture & System Design (Q1–Q10)

**Q1. Why does Resume Copilot have both `/api/arena/run` and `/api/analysis/*` endpoints (`ats`, `match`, `cover-letter`), and how do they avoid logic divergence?**  
- **Answer:** Early endpoints used `/api/analysis/{ats,match,cover-letter}` backed by direct `geminiService.js` calls, whereas newer views use the unified 17-feature `POST /api/arena/run` orchestration (`ComparisonEngine`). Rather than breaking legacy API clients or maintaining two prompt/validation implementations, `services/geminiService.js` delegates `analyzeResume`, `matchResumeWithJob`, and `generateCoverLetter` directly into `executeArenaRun(..., 'auto', false)`—guaranteeing unified prompts, `OutputValidator` checks, `groundClaims` masking, and retry behavior across both paths.

**Q2. Why are `resumeBoostRoutes.js`, `models/InterviewPrep.js`, and `Pages/{BuilderPage,VersionComparePage}` in the repository without handling live traffic?**  
- **Answer:** They are unmounted legacy artifacts retained for reference/backward history compatibility. Active bullet enhancement and scanning mount on `/api/resume/enhance` and `/api/resume/scan` in `resumeRoutes.js` (plus `/api/bullets/*`), interview prep persists in `InterviewHistory`, and `/version-compare` immediately `<Navigate>`-redirects to `/resume-comparison` in `App.jsx`. During technical audits and interviews, always cite `app.js` and `App.jsx` as the source of truth for mounted runtime surfaces.

**Q3. Why is the backend structured as a modular Express monolith instead of microservices (Auth, Parser, AI Worker)?**  
- **Answer:** Tight request flows (checking resume ownership in Mongo -> reading `extractedText` -> checking 24h cache -> calling Gemini -> verifying source survival post-write) run in-process without inter-service RPC latency, schema serialization drift, or distributed transactions. Separation happens logically (`routes` -> `controllers` -> `services` -> `models`), making microservice extraction straightforward later if PDF CPU load or heavy AI queues warrant independent scaling.

**Q4. Explain the polymorphic schema pattern in `models/Analysis.js` and why `ArenaHistory` uses `mongoose.Schema.Types.Mixed` instead.**  
- **Answer:** `Analysis.js` handles three legacy shapes (`ats_analysis`, `jd_match`, `cover_letter`) differentiated by a `type` discriminator and sparse indexes—simpler than three tiny collections for shared resume lookups. `ArenaHistory` spans 17 distinct schemas (`salaryRange`, `predictions`, `steps`, `questions`, etc.), so `results[].output` uses `Mixed` while *application-layer* contracts (`services/featureContracts.js` + `OutputValidator.js`) enforce strict per-feature validation before MongoDB persistence.

**Q5. Why does `server.js` wait for `connectDB()` before calling `app.listen()`, and how do `/api/health` and `/api/readiness` differ?**  
- **Answer:** `startServer()` awaits `connectDB()` so the app doesn't accept traffic while unready (`A36`). Once listening, `GET /api/health` always returns `200` with `{ database, ai }` telemetry (liveness probe), whereas `GET /api/readiness` returns `503` whenever `mongoose.connection.readyState !== 1` so container orchestrators pull traffic cleanly during DB disconnects.

**Q6. What happens in `server.js` if `JWT_SECRET === JWT_RESET_SECRET` in production, and why is that enforced?**  
- **Answer:** `server.js` checks `if (process.env.NODE_ENV === 'production')` and immediately throws an Error refusing startup if `JWT_SECRET === JWT_RESET_SECRET`. Sharing one secret would risk cross-purpose token confusion; enforcing independent signing keys ensures a leaked/stolen password reset token can never validate against `authMiddleware` (`jwt.verify(..., JWT_SECRET)`), and vice versa.

**Q7. Why does `config/db.js` read `CUSTOM_DNS_SERVERS` instead of unconditionally setting Cloudflare/Google DNS?**  
- **Answer:** Hardcoding `dns.setServers(['8.8.8.8'])` breaks private VPCs, Kubernetes CoreDNS (`cluster.local`), and MongoDB Atlas private endpoints where internal SRV records must resolve via host DNS (`A37`). Making it opt-in via `CUSTOM_DNS_SERVERS` respects host networking while solving broken local ISP SRV lookups when needed.

**Q8. How does `DashboardPage` compute live stats across old `Analysis` and newer `ArenaHistory` records?**  
- **Answer:** `analysisController.getDashboardStats` runs parallel Mongo `.aggregate()` `$max` queries across both `ArenaHistory` (`feature: 'ats_analysis'`) and `Analysis` (`type: 'ats_analysis'`), sums cover letter counts across both collections, computes `profileStrength = min(100, round(maxScore * 0.8 + totalResumes * 5))` (returning `0` if `totalResumes === 0`), and falls back cleanly to legacy `Analysis` scans for `scoreTrend` if `ArenaHistory` lacks scans.

**Q9. Why do `/api/resume/:id/file` and `/api/health` disable or tune HTTP caching differently?**  
- **Answer:** Private résumés contain PII (phone, address, work history). Sending `Cache-Control: private, no-cache, no-store, must-revalidate`, `Pragma: no-cache`, and `Expires: 0` stops shared proxies, CDNs, and browser back-cache snapshots from retaining confidential files after logout or deletion.

**Q10. How does Express 5 differ from Express 4 regarding empty POST bodies, and how did that affect this repo?**  
- **Answer:** In Express 5, requests missing a `Content-Type: application/json` header or carrying an empty payload leave `req.body` as `undefined` rather than `{}` (`BF-23`). Destructuring `const { resumeId } = req.body` directly threw `TypeError` -> `500`, so every controller was hardened to `req.body && typeof req.body === 'object' ? req.body : {}` or `req.body || {}`.

---

### Authentication, Sessions & Security (Q11–Q24)

**Q11. Why does `AuthContext` initialize `isAuthenticated: false` even when `localStorage.getItem('token')` is non-empty?**  
- **Answer:** Client storage can hold expired, revoked (`tokenVersion` mismatched), or forged tokens. `AuthProvider` holds `isLoading: true` and calls `GET /api/auth/me` on mount (`A35`). Only after the server validates signature, blocklist status, `tokenVersion`, and `passwordChangedAt` does it hydrate `freshUser` (including authoritative `isVerified`) and grant access.

**Q12. How does the app invalidate all prior JWTs on password change *without* breaking the user's currently open browser tab?**  
- **Answer:** `userController.updatePassword` increments `user.tokenVersion` (so every older JWT immediately fails `protect` with `401` due to `(decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)`) and updates `passwordChangedAt`, **then** calls `generateToken(user._id, user.name, user.tokenVersion)` and returns that fresh JWT in the `200` JSON response. `SettingsPage` passes it into `AuthContext.loginWithToken(...)` (`BF-25`), preserving the active browser session seamlessly.

**Q13. Why does `TokenBlocklist` hash the JWT with SHA-256 instead of storing raw tokens only, and how is collection growth bounded?**  
- **Answer:** Storing raw JWTs in MongoDB turns a DB read leak into immediate session hijacking. Hashing (`crypto.createHash('sha256').update(token)`) lets `logoutUser` and `protect` check revocation in `O(1)` over a unique index without storing usable bearer credentials, while `expiresAt` uses a MongoDB TTL index (`expires: 0`) so expired tokens purge automatically once their JWT lifetime ends anyway.

**Q14. Walk through all defenses preventing OTP brute forcing or email enumeration in `authController.js`.**  
- **Answer:**
  1. `OTP` stores `SHA-256("${email}:${purpose}:${otp}")` (never plaintext OTPs in DB or logs).
  2. Generation uses uniform `crypto.randomInt(100000, 1000000)`.
  3. `verifyEmailOtp` & `verifyPasswordResetOtp` perform atomic `findOneAndUpdate` checking `consumed: false`, `expiresAt > now`, `attempts < 5`; invalid guesses increment `attempts` (`$inc: 1`).
  4. `requestEmailOtp` enforces a 60s resend cooldown and max 5 OTPs per 15 minutes (`429`), deleting OTP docs if mail fails so users aren't falsely rate-limited (`E8`).
  5. `requestPasswordResetOtp` returns an identical `200` response whether the email exists or not (prevents account enumeration).

**Q15. Explain how `resetPassword` prevents replay attacks under concurrent HTTP requests.**  
- **Answer:** Verification issues a `resetToken` carrying a random UUID `jti` whose SHA-256 digest is stored in `user.resetPasswordJti` (10m expiry). `resetPassword` executes a single atomic `User.findOneAndUpdate` filtering on `{ _id, resetPasswordJti: jtiHash, resetPasswordExpires: { $gt: now } }` while `$unset`ting both fields and incrementing `tokenVersion`. In concurrent races (`qaAdversarial.test.js`), MongoDB locks the document per atomic write—one request returns `200`, the sibling finds `null` and fails with `400`.

**Q16. Why can an unverified user call `GET /api/auth/me` while being blocked from `/api/resume/*` and `/api/user/*`?**  
- **Answer:** `GET /api/auth/me` mounts only `protect` (no `requireVerified`), allowing `/verify-email` to check whether the user verified yet and hydrate `email`. Every workspace router (`resume`, `analysis`, `bullets`, `interview`, `weak-language`, `arena`, `outreach`, `user`, `copilot`) attaches `requireVerified` returning `403 { code: 'VERIFICATION_REQUIRED' }`, which frontend interceptors catch cleanly to route back to `/verify-email`.

**Q17. How does `googleLogin` stop account takeover across different Google identities sharing or spoofed on an email?**  
- **Answer:** First it verifies cryptographically via `OAuth2Client.verifyIdToken` (`iss` in Google issuers, `aud === GOOGLE_CLIENT_ID`, and `payload.email_verified === true`—crucial because unverified Google Workspace emails shouldn't auto-claim local accounts!). Second, on tokeninfo fallback, it re-checks `aud` and `email_verified`. Third, if an existing local user already bound a different `sub` (`user.googleId && sub && user.googleId !== sub`), login fails with `401` (`Google account mismatch`).

**Q18. How is NoSQL `$ne` / `$gt` operator injection mitigated across login, query params, and controllers?**  
- **Answer:** Express parses JSON and query strings into objects cleanly—meaning `email: { $ne: "" }` or `?feature[$ne]=ats_analysis` would behave as Mongo operators if passed raw to `.find()`. Here: (1) `validationHelper.isSafeString` / `typeof x === 'string'` checks reject non-strings (`400`) across auth/controllers; (2) `normalizeEmail` coerces non-strings to `''`; (3) `arenaController.getArenaHistory` explicitly rejects any query key starting with `feature[` (`400`, `E7`).

**Q19. Why can't users fetch uploaded PDFs via `<a href="/uploads/resumes/...">` even if they know the exact filename?**  
- **Answer:** Two layers block it: (1) filenames use unpredictable `crypto.randomUUID()`, not sequential/timestamp names; (2) `app.use('/uploads', ...)` returns `403 Direct access to uploaded files is forbidden`. All reads must pass `protect` -> `requireVerified` -> owner verification (`resume.user === req.user._id`) -> `path.dirname(resolvedPath) === uploadDir` on `GET /api/resume/:id/file`.

**Q20. How does `getResumeFile` stop HTTP response splitting / CRLF header injection and path traversal?**  
- **Answer:** Even though `originalName` is sanitized on upload (`path.basename` + whitelist regex), defense-in-depth on `getResumeFile` resolves `resume.filePath`, checks `path.dirname(resolvedPath) === uploadsDir`, strips `["\r\n\\]` into `_` (`cleanFilename`), and RFC-5987 URL-encodes `filename*=UTF-8''...` in `Content-Disposition` alongside `X-Content-Type-Options: nosniff`.

**Q21. Why does `helmet({ crossOriginResourcePolicy: false })` disable CORP (`crossOriginResourcePolicy`), and is it safe?**  
- **Answer:** By default, Helmet sets `Cross-Origin-Resource-Policy: same-origin`, which blocks cross-origin static asset or local image fetches when frontend (`localhost:5173`) and backend (`localhost:5000`) run on distinct ports/domains. Sensitive résumé files are NOT served statically at all—they require Bearer auth via CORS-whitelisted XHR/Axios blobs—so disabling default CORP permits legitimate cross-origin API/asset loads without exposing private files.

**Q22. How does `errorHandler.js` prevent secret leakage in logs and responses?**  
- **Answer:** Before logging (`NODE_ENV !== 'test'`) or sending JSON, `redactSensitiveData` regex-masks `password|token|otp|secret|jwt` key/value patterns (`[REDACTED]`) and `Bearer <token>` headers, limits log detail to 200 chars, and sends stack traces *only* when `NODE_ENV === 'development'`.

**Q23. How are Markdown/XSS injection attacks in AI Copilot replies prevented on the frontend?**  
- **Answer:** `StreamingMessage.jsx` and `ResumePDFGenerator.jsx` use `react-markdown@^10.1.0` with **no** `rehype-raw` plugin and no `dangerouslySetInnerHTML`. Any raw `<script>` tags render escaped as harmless text nodes, and `react-markdown`'s built-in `defaultUrlTransform` neutralizes `javascript:`, `vbscript:`, and `data:text/html` links to `""` (verified automatically in `ai-resume-frontend/tests/stream.test.js`).

**Q24. How do `bulletEnhancerController`, `weakLanguageController`, and `resumeBoostController` now handle `E11000`, unbounded `jobRole`, and upstream `503`/`504` errors (`BF-28`–`BF-30`)?**  
- **Answer:** `authController` and `userController` map `error?.code === 11000` (from concurrent signup/email collisions) to `400`. `bulletEnhancerController` caps `jobRole <= 120` (`400`), and all three AI feature controllers check `error.statusCode` (from `aiHelper` `503`/`504`) and map `SyntaxError`/AI validation errors to `502` instead of trapping them as `500`.

---

### AI Pipeline, Prompt Engineering & Scoring (Q25–Q40)

**Q25. Explain the purpose of `aiHelper.extractAndCleanJSON` and why naive regex `/\{[\s\S]*\}|\[[\s\S]*\]/` failed (`BF-26`).**  
- **Answer:** The greedy regex matched from the *first* `[` or `{` anywhere in the response to the *last* `]` or `}`. If Gemini started with `"Step [optional]:\n{\"atsScore\": 85}"`, `match[0]` captured `"[optional]"` or spanned across unrelated prose braces (`Use {role} ... {"atsScore": 85}`). The replacement checks fenced Markdown blocks first, then runs a balanced-bracket state machine (`findBalancedJsonEnd`) tracking JSON string quotes/escapes, escaping raw `\n`/`\r`/`\t` inside strings, and confirming `JSON.parse()` succeeds on candidates before selecting objects/longer valid JSON.

**Q26. How does `ComparisonEngine` avoid comparing two aliases of the exact same physical model?**  
- **Answer:** `config/models.js` defines `gemini-pro` and `gemini-flash-latest` as aliases resolving to `gemini-2.5-flash`. Rather than comparing `gemini-pro` vs `gemini-2.5-flash` (which wastes double tokens calling the same backend model!), Compare Mode strictly reads `DISTINCT_ARENA_MODELS = ["gemini-2.5-flash-lite", "gemini-2.5-flash"]` (`ComparisonEngine.js:225`).

**Q27. Why does `ComparisonEngine.js:53-59` note *"SPECIFIC INSTANTIATION PATTERN TO PREVENT 256 TOKEN LIMIT BUG"*?**  
- **Answer:** Passing `generationConfig` inside `getGenerativeModel({ model, generationConfig: { temperature: 0.1, maxOutputTokens: 8192 } })` explicitly overrides SDK/endpoint conservative defaults that previously truncated complex JSON schemas (such as 25-question `interview_prep` payloads or `resume_rebuilder` diffs) around tiny token counts mid-JSON.

**Q28. Explain what happens in `ComparisonEngine.runModelQuery` when a model returns HTTP `404` or `503` vs a network timeout.**  
- **Answer:** On `404` / `429` / `503` / `overloaded`, `runModelQuery` immediately flips `actualModelUsed` between `gemini-2.5-flash` and `gemini-2.5-flash-lite` (so metadata accurately logs `isAliased` and the true model that answered!) and retries up to 3 total attempts. On generic temporary failures, it sleeps via `sleepWithSignal(delayMs, signal)` (`2000ms`, `4000ms`) so an upstream `ActiveRuns` `90s` timeout abort wakes and terminates the wait cleanly without leaking timers.

**Q29. Compare `ValidationEngine` fail-open behavior with `OutputValidator` fail-closed behavior—why are their failure modes opposite?**  
- **Answer:** `ValidationEngine` is a cheap heuristic profanity/gibberish filter on short user inputs (`targetRole`, etc.). If Gemini's validator endpoint flakes, **failing open** (`{ isValid: true }`) avoids locking real users out of the entire Arena during minor validation hiccups. Conversely, `OutputValidator` inspects untrusted model JSON outputs *before persistence*: persisting malformed or schema-violating JSON (`NaN`, inverted salary bands, empty suggestions) corrupts MongoDB analytics and 24-hour caches—so it must **fail closed** (`502`).

**Q30. Why did 9 of 17 Arena features previously accept useless outputs, and how do `featureContracts.js` and `OutputValidator.js` work together?**  
- **Answer:** Previously, `OutputValidator` lacked strict `switch` validation for newer features and fell back to passing unvalidated keys or injecting hardcoded defaults (`85`/`80`/`75`/`70` scores on `resume_boost`, `E4`). Now `featureContracts.outputError(feature, output)` enforces non-empty strings, finite `[0, 100]` / `[1, 10]` scores, enums (`Hire | Strong Hire | Maybe | Reject`), valid salary intervals (`0 <= min <= median <= max`, `max > 0`, 3-letter currency), and array item shapes *both before and after* feature sanitization (`validateFeatureOutput`).

**Q31. Trace how `groundClaims.js` prevents AI metric fabrication without breaking `"OAuth2"`, `"HTTP/2"`, or `"5–8%"`.**  
- **Answer:** Regex lookbehinds `(?<![A-Za-z0-9/_.]|[A-Za-z]-)` ignore digits glued to identifiers/slashes/dots/hyphens (unless prefixed by a currency symbol like `$` or `USD`), keeping `OAuth2`, `EC2`, `HTTP/2`, `UTF-8`, and `SHA-256` intact. `rangePattern` splits intervals (`5–8%`, `$100K–$150K`) so the left bound inherits the right bound's currency, scale multiplier (`K`=1e3, `M`=1e6, `B`=1e9), and unit (`%`, `users`, `months`, etc.) in `evidence`. Every number+unit in `draft` not found in `normalize(claim)` becomes `[X%]`, `[$ metrics]`, or `[confirm quantity]`.

**Q32. What are the genuine limitations of `groundClaims.js`, and how does the UI compensate?**  
- **Answer:** `groundClaims` matches *quantities* independently (`groundClaims.js:1-2`: *"They cannot verify authorship, attribution, employers, credentials or causality"*). If a résumé says `2024` and `25%`, an LLM could still fabricate a different company name or misattribute that 25% to another project, and prompt injections echoing injected numbers literally inside source text pass the quantity check cleanly. To handle semantic hallucinations, `OutputValidator` attaches `requiresFactReview: true` and `factualityNote` across generative features, and UI components (`ArenaWorkspace`, `OutreachPage`) force an explicit confirmation prompt (`window.confirm`) before copying/downloading drafts.

**Q33. Why does `ScoringEngine.scoreOutput` treat empty `grammarIssues` differently from empty `suggestions`?**  
- **Answer:** `positiveEmptyFields = new Set(['grammarIssues', 'missingKeywords', 'weaknesses'])`. An empty `grammarIssues: []` array means "zero grammar errors found" (positive outcome -> `grammar = 100` and no completeness penalty), whereas empty `suggestions: []` means the model failed to provide actionable recommendations (penalized both in `completeness` and `OutputValidator` rejection).

**Q34. What happened in `ScoringEngine.scoreOutput` when passing objects with `Object.create(null)`, cyclic links, `NaN`, or long primitive arrays (`BF-16`, `BF-27`)?**  
- **Answer:** (1) `finiteClamped` rejects `NaN`/`Infinity` via `Number.isFinite` and clamps `[0, 100]`. (2) `Object.prototype.hasOwnProperty.call(obj, key)` prevents crashing when `obj` has no prototype (`Object.create(null)`) or an attacker field named `hasOwnProperty`. (3) A `WeakSet` avoids infinite recursion on circular references. (4) Skipping primitive array element recursion stops an array like `suggestions: [1..20]` from adding 20 fake "populated fields" that diluted empty top-level fields from `50%` completeness to `95%`.

**Q35. How does `computeCacheKey` stay fast yet accurate for paired document features like `resume_comparison`?**  
- **Answer:** `resumeTextA` and `resumeTextB` are hashed separately under explicit property names (`resumeTextAHash` vs `resumeTextBHash`), keeping key comparisons order-sensitive between Version A and Version B (`compare(A, B) !== compare(B, A)` — regression-tested in `remediation.test.js`), while nested config objects are key-sorted (`canonicalize`) and large texts never duplicate into cache key strings.

**Q36. Why does `rebuildInput.prepareBoundedText` use `Array.from(original)` instead of `original.slice(0, 25000)`?**  
- **Answer:** JavaScript `.slice()` indexes UTF-16 code units, not Unicode code points. Emojis (`😀`) and supplementary symbols occupy 2 UTF-16 code units (surrogate pair). Slicing mid-surrogate leaves a lone half-surrogate that triggers URI/JSON encoding errors (`encodeURIComponent` throws `URIError: URI malformed`) and corrupts downstream API text (`E9`). `Array.from()` splits safely on Unicode scalar code points, verified cleanly with `😀.repeat(25005)` in `remediation.test.js`.

**Q37. How does `Copilot` keep Gemini's strict `user`/`model` turn-order invariant intact when previous turns errored or timed out?**  
- **Answer:** `copilotController.streamChat` filters prior session messages to `m.content && (!m.status || m.status === 'complete')` (excluding `'pending'`, `'failed'`, or empty turns), drops leading non-`user` items, collapses consecutive identical roles (keeping the latest turn), and pops a trailing `'user'` turn so `startChat({ history })` always begins on `'user'`, alternates cleanly, and ends on `'model'` right before sending the new user prompt.

**Q38. Why does `copilotController.streamChat` block automatic retries once `chunksSent > 0` (`A15`)?**  
- **Answer:** In SSE streaming, bytes already flushed to the client cannot be retracted. If a stream fails after 4 chunks (`chunksSent > 0`), retrying the prompt from scratch on a fallback model would append duplicate paragraphs mid-response on the user's screen. Instead, `copilotController` persists `status: 'interrupted'` with partial `accumulatedResponse`, emits `{ error: 'Stream interrupted. Please retry.', interrupted: true }`, and ends cleanly.

**Q39. Why does `copilotController.generateTitle` swallow AI errors and return `'New Conversation'`?**  
- **Answer:** Conversation titles are non-critical UI metadata. Failing session startup or throwing HTTP `500` over a title-generation blip degrades UX unnecessarily—degrading gracefully to `'New Conversation'` preserves core coaching flow.

**Q40. What happens if `interviewPrepController.regenerateQuestions` runs after the user deletes the source resume?**  
- **Answer:** Before calling Gemini, `regenerateQuestions` checks `Resume.findById(history.sourceResume)`—if missing or `deletionPending`, it deletes the stale `InterviewHistory` record and returns `409 Source resume was removed`. It *also* runs `checkSources` after regeneration finishes so concurrent deletion mid-generation cleans up cleanly.

---

### Resume Processing, Files, Concurrency & Database Consistency (Q41–Q49)

**Q41. Why validate BOTH Multer `mimetype` AND disk magic bytes in `resumeController.uploadResume`?**  
- **Answer:** HTTP `Content-Type` (`mimetype`) and `.pdf`/`.docx` filename extensions are trivial for an attacker or `curl` script to spoof (`filename="exploit.pdf"`, `Content-Type: application/pdf` wrapping a PNG or PE executable). Reading bytes 0–7 directly from disk (`%PDF` / `PK\x03\x04`) stops spoofed binaries *before* handing them to `pdf-parse`/`mammoth`, immediately unlinking rejected files.

**Q42. How was the misnamed `.docx` parsing bug (`BF-22`) fixed cleanly across two layers?**  
- **Answer:** Previously, `uploadMiddleware` derived disk extension from `file.originalname` (`evil.pdf` -> `.pdf`), and `fileParser.js` let `.endsWith('.pdf')` on disk override explicit `fileType === 'docx'`, crashing `pdf-parse` on valid DOCX uploads. Now `uploadMiddleware` picks extension strictly from verified `file.mimetype`, and `fileParser.js` checks `fileType` *first* before checking filename extensions.

**Q43. Explain the two-phase `deletionPending` pattern and why a single `Resume.deleteOne()` isn't safe under concurrent AI runs.**  
- **Answer:** Imagine User deletes Resume X while a 20s AI ATS run for Resume X is halfway through Gemini:
  1. If you only ran `deleteMany` sequentially, the finishing ATS call would insert a brand new orphan `Analysis`/`ArenaHistory` doc 5 seconds *after* deletion finished!
  2. With two-phase retention: `deleteResume` atomically flips `deletionPending: true` (`findOneAndUpdate`), immediately hiding Resume X via Mongoose `pre(/^find/)` / `countDocuments` hooks, then `finishDeletion` removes the disk file + deletes across all 5 child collections + removes Resume X. Meanwhile, every AI writer calls `checkSources(record, [resumeId], userId)` *after* DB insertion: either `finishDeletion` deletes the late row, or `checkSources` sees `count !== sources.length`, deletes its own record (`record.deleteOne()`), and returns `409`!

**Q44. What does `ai-resume-backend/scripts/reconcileResumes.js` do, and why does it leave `"ambiguous"` null-source records untouched?**  
- **Answer:** If the Node process crashes between `deletionPending: true` and `Resume.deleteOne()`, `reconcileResumes` resumes pending deletions and sweeps broken `Analysis` / `ArenaHistory` foreign keys (`--apply`, default read-only dry-run). Older `ResumeBoostHistory` / plain-text `InterviewHistory` rows without an explicit `sourceResume` ObjectId cannot be safely distinguished from manual copy-paste inputs, so it reports `ambiguousIds` for human review instead of deleting user data heuristically.

**Q45. How does `copilotController.updateSession` handle concurrent edits across two browser tabs without overwriting messages?**  
- **Answer:** Passing `messages: [...]` bulk overwrite explicitly returns **`409 Use an individual message append to preserve conversation history`**. Real turns and appends use `newMessage` with `$push: { messages: ... }` guarded by `'messages.id': { $ne: newMessage.id }` inside atomic `findOneAndUpdate`—guaranteeing idempotency on retries and zero lost updates (`E2`).

**Q46. Why does `copilotController.streamChat` return `409` when two requests send the same `turnId` concurrently, yet both succeed cleanly when two requests send distinct messages?**  
- **Answer:** Same `turnId` (`latestMessage.id`) represents a duplicate retry/double-click of one turn, so the atomic `$nin: [turnId, replyId]` filter blocks the duplicate with `409 Turn already submitted`. Distinct messages generate distinct `turnId`s and atomically `$push` each `[user, assistant(pending)]` pair in sequence, then update only their matching `replyId` via `'messages.id': replyId`—preventing message interleaving (`qaAdversarial.test.js`).

**Q47. Why is `ActiveRuns` coalescing keyed by `${req.user._id}:${cacheKey}` instead of just `cacheKey`?**  
- **Answer:** Keying by `cacheKey` alone would share an in-flight promise between two distinct users uploading identical resumes—leaking User A's active-run state, timing, or DB record reference across user boundaries, or rejecting User B when User A deletes their resume mid-flight! Scoping by `userId` enforces multi-tenant isolation.

**Q48. What prevents `fileParser.js` from leaking PDFium/PDF.js worker memory over thousands of uploads?**  
- **Answer:** `pdf-parse` v2 (`new pdfParse.PDFParse(...)`) allocates internal parser worker resources. Wrapping `await parser.destroy()` inside `finally` guarantees cleanup on both successful extracts and parse failures.

**Q49. Why do `ContactQuery`, `OTP`, and `TokenBlocklist` define `expires` options on Date fields?**  
- **Answer:** MongoDB's background TTL monitor automatically purges expired documents without needing external cron scripts: `TokenBlocklist.expiresAt` (`expires: 0`) clears once JWT `exp` passes; `OTP.createdAt` (`expires: 3600`) clears unconsumed stale OTPs; `ContactQuery.createdAt` (`expires: 60*60*24*90`) enforces 90-day privacy retention (`A39`).

---

### Frontend, Streaming, Accessibility & Testing (Q50–Q56)

**Q50. Why does the frontend use `fetch` + `ReadableStream` (`copilotApi.js`) instead of `axios` or browser `EventSource` for Copilot chat?**  
- **Answer:** Browser `EventSource` only supports `GET` requests and cannot set custom `Authorization: Bearer` headers or send JSON message arrays; Axios in browser mode runs over `XMLHttpRequest` where incremental chunk streaming is awkward (`onDownloadProgress` buffers full response text in memory cleanly growing O(N^2)). `fetch()` + `res.body.getReader()` + `AbortController` supports `POST`, Bearer headers, instant user `"Stop"` aborts, and true incremental constant-memory SSE chunk decoding.

**Q51. How does `CopilotPage` prevent stale out-of-order network responses when switching chats rapidly (`epoch` ref)?**  
- **Answer:** `CopilotPage` increments an `epoch.current` counter on every session switch, stream start, or `"Stop"` action and aborts `abortControllerRef.current`. Asynchronous callbacks (`getSession`, `onChunk`, `finish`) verify `if (generation !== epoch.current) return` before calling `setState`—completely eliminating ghost messages from slow previous sessions overwriting newly opened chats.

**Q52. Why did `AnalyzerPage` / `OutreachPage` wrap operations inside `ArenaContext`, and what does `clearRun` on unmount solve?**  
- **Answer:** `ArenaContext` centralizes per-feature `{ isLoading, arenaRun }` loading state and error toasts across Arena tabs, while `useEffect` cleanup (`clearRun`) resets stale previous feature results on page exit so returning to `/analyzer` doesn't flash an outdated resume's score before new data loads.

**Q53. Why is `html2pdf.js` loaded with dynamic `import('html2pdf.js')` inside `ResumePDFGenerator.jsx` (`line 38`)?**  
- **Answer:** `html2pdf.js` (+ `jspdf`/`html2canvas`) produces a **`975.75 kB`** (`278.58 kB` gzip) client chunk! Dynamically importing it inside the click handler splits it into a separate lazy bundle (`vite build`), keeping initial route payloads small (`96.12 kB` + `118.00 kB`).

**Q54. How does `axiosConfig.js` avoid infinite redirect loops when `401` or `VERIFICATION_REQUIRED` occurs on auth pages?**  
- **Answer:** Its response interceptor explicitly excludes `['/login', '/register', '/verify-email', '/forgot-password', '/reset-password']` before calling `window.location.href = '/login'`, and checks `!window.location.pathname.startsWith('/verify-email')` before assigning `/verify-email` (`BF-25` fix). Notice `copilotApi.js`'s `parseErrorAndHandleAuth` mirrors the identical rules cleanly for `fetch` calls!

**Q55. How does `qa/browser.cjs` catch real UI concurrency, persistence, and accessibility defects without touching live paid APIs?**  
- **Answer:** It boots a real isolated Express 5 + `MongoMemoryServer` + Vite dev server, monkey-patches `KeyManager.getGenAIInstance` with deterministic fake JSON/SSE fixtures (`providerCalls` counter), runs 18 full Playwright Chromium journeys including two independent parallel tabs writing simultaneous Copilot turns (`Distinct tab A`, `Distinct tab B`), asserts zero horizontal overflow across `320px`, `390px`, and `768px`, and executes `axe-core` WCAG 2.1 AA scans across 7 workspace routes (`0` violations).

**Q56. Look at `resumeRoutes.js:24` vs `app.js:76` — notice a subtle difference in rate limiting during Jest tests. What happens if someone writes a heavy burst test against `/api/resume/rebuild`?**  
- **Answer:** `app.js` `apiLimiter` and `authRoutes` `otpLimiter` both configure `skip: () => process.env.NODE_ENV === 'test'`, whereas `resumeRoutes.js` (`max: 50` on `/enhance`, `/scan`, `/rebuild`) and `interviewPrepRoutes.js` (`max: 30` on `/generate`, `/regenerate`) omit `skip` in `test` mode. Bursting >30 interview requests or >50 rebuilds within a single Jest process triggers HTTP `429`! Understanding that exact nuance avoids false mystery failures in CI and explains why test suites stay cleanly under those per-suite request caps.

---

## 22. Code-Inspection Interview Questions (Line-Level Walkthroughs)

Imagine an interviewer opens these exact files on screen and asks about specific lines:

### 1. [`services/activeRuns.js:23-29`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/activeRuns.js#L23-L29)
```js
const work = Promise.resolve().then(() => execute(controller.signal));
work.catch(() => {});
const promise = Promise.race([work, expiry]).finally(() => {
  clearTimeout(timer);
  if (this.entries.get(key) === promise) this.entries.delete(key);
});
```
- **Question:** *Why do we need BOTH `work.catch(() => {})` AND `if (this.entries.get(key) === promise)`?*
- **Answer:** First, `Promise.race([work, expiry])` settles on whichever rejects first (`expiry` at `90s` with `504`). If the provider SDK (`work`) rejects *later* (`95s`), nothing awaits `work` anymore—without `work.catch(() => {})`, Node fires `unhandledRejection` and crashes the process (`E13`). Second, by `95s`, a new request for `key` might already have started Run #2 (`entries.set(key, promise2)`). Checking reference equality `=== promise` stops stale `.finally()` blocks from accidentally evicting Run #2 (`remediation.test.js:25-45`). Also note `timer.unref?.()` ensures an idle timeout won't keep Node alive during shutdown.

### 2. [`controllers/copilotController.js:239-247`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/copilotController.js#L239-L247)
```js
const claimed = await CopilotSession.updateOne({
  _id: existingSession._id, userId: req.user._id, 'messages.id': { $nin: [turnId, replyId] }
}, { $push: { messages: { $each: [
  { id: turnId, role: 'user', content: latestMessage.content, status: 'complete' },
  { id: replyId, role: 'assistant', content: '', status: 'pending' }
] } } });
if (!claimed.modifiedCount) return res.status(409).json(...);
```
- **Question:** *Why push an empty `'pending'` assistant reply BEFORE calling Gemini, and why check `'messages.id': { $nin }` in the query filter instead of checking in JS first?*
- **Answer:** Checking in JS (`if (session.messages.some(...))`) creates a Time-of-Check to Time-of-Use (TOCTOU) race under simultaneous double-clicks. Combining the `$nin` filter + atomic `$push` inside MongoDB's single-document write lock guarantees at most **one** request wins (`modifiedCount === 1`), while the sibling returns `409`. Pre-allocating `replyId = turnId + ':reply'` reserves the exact chronological slot right below the user message so concurrent distinct turns never cross replies!

### 3. [`controllers/copilotController.js:358-366`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/copilotController.js#L358-L366)
```js
if (chunksSent > 0) {
  await saveReply('interrupted', accumulatedResponse);
  if (!res.writableEnded) {
    res.write(`data: ${JSON.stringify({ error: 'Stream interrupted. Please retry.', interrupted: true })}\n\n`);
    res.end();
  }
  return;
}
```
- **Question:** *Why not retry the fallback model `'gemini-2.5-flash-lite'` here like the outer loop does on `429`/`503`?*
- **Answer:** Because SSE chunks already delivered (`chunksSent > 0`) are irreversible on the wire. Retrying a new model from token 0 while `chunksSent > 0` would splice half of Flash's answer together with Flash Lite's opening sentences! We only retry transient errors cleanly when `chunksSent === 0`.

### 4. [`models/Resume.js:55-61`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/models/Resume.js#L55-L61)
```js
resumeSchema.pre(/^find/, function () {
  if (!Object.hasOwn(this.getFilter(), 'deletionPending')) this.where({ deletionPending: { $ne: true } });
});
```
- **Question:** *How does `deleteResume` (`resumeController.js:231`) still manage to find a document whose `deletionPending` might already be `true`?*
- **Answer:** Notice `resumeController.js:231` explicitly passes `deletionPending: { $in: [null, false, true] }` in its filter! Because `Object.hasOwn(filter, 'deletionPending')` is `true`, the Mongoose `pre(/^find/)` hook intentionally steps aside—making `DELETE /api/resume/:id` idempotent on retries even after `deletionPending: true` was set, while normal `getAllResumes` / `getResume` queries automatically exclude half-deleted resumes.

### 5. [`controllers/resumeController.js:229-238`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/resumeController.js#L229-L238)
```js
const resume = await Resume.findOneAndUpdate(
  { _id: req.params.id, user: req.user._id, deletionPending: { $in: [null, false, true] } },
  { $set: { deletionPending: true } }, { returnDocument: 'after' }
);
if (!resume && await Resume.exists({ _id: req.params.id, deletionPending: { $in: [null, false, true] } })) {
  return res.status(403).json({ success: false, message: 'Not authorized' });
}
```
- **Question:** *Why check `Resume.exists(...)` without filtering `user` only when `findOneAndUpdate` returns `null`?*
- **Answer:** Previously, querying `findById` -> checking ownership -> updating leaked a small race or forced two queries on every authorized delete. Putting `user: req.user._id` inside `findOneAndUpdate` guarantees unauthorized attackers can never even toggle `deletionPending: true`, and only the rare miss path checks `.exists()` to return accurate `403 Forbidden` (owned by someone else) vs `200` idempotent missing delete!

### 6. [`services/resumeRetention.js:37-46`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/resumeRetention.js#L37-L46)
```js
async function checkSources(record, ids, user) {
  const sources = [...new Set(ids.filter(Boolean).map(String))];
  if (!sources.length) return record;
  const count = await Resume.countDocuments({ _id: { $in: sources }, user, deletionPending: { $ne: true } });
  if (count !== sources.length) {
    await record.deleteOne();
    throw Object.assign(new Error('Source resume was removed during generation'), { statusCode: 409 });
  }
  return record;
}
```
- **Question:** *Why run `checkSources` AFTER creating the `Analysis`/`ArenaHistory` record instead of just checking before saving?*
- **Answer:** Checking *before* `create()` leaves a window between the count check and the DB insert where `finishDeletion` might finish deleting old rows and miss the newly inserted one! Checking *after* `create()` creates an interlocking fence: if deletion won first, `checkSources` immediately rolls back (`record.deleteOne()` -> `409`); if the writer inserted right before `finishDeletion`'s `deleteMany()`, `finishDeletion` sweeps it cleanly!

### 7. [`services/ScoringEngine.js:68-97`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/ScoringEngine.js#L68-L97)
```js
const visited = new WeakSet();
const traverse = (obj) => {
  if (!obj || typeof obj !== 'object' || visited.has(obj)) return;
  visited.add(obj);
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      ...
```
- **Question:** *Why use a `WeakSet` instead of a regular `Set`, and why skip primitive elements inside `Array.isArray(value)`?*
- **Answer:** (1) `WeakSet` holds weak object references allowing GC immediately if traversed temporarily and only requires reference identity tracking (whereas `for..in` + `hasOwnProperty` safely traverses even `Object.create(null)` objects). (2) Before `BF-27`, `else if (typeof obj[key] === 'object') traverse(...)` treated arrays (`typeof [] === 'object'`) as key-value objects, adding every array string (`suggestions: ["a"..."j"]`) to `totalFields` and falsely inflating `completeness` even when major keys were empty!

### 8. [`services/aiHelper.js:153-180`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/aiHelper.js#L153-L180)
```js
try {
  const parsed = JSON.parse(cleaned);
  const isObject = parsed !== null && !Array.isArray(parsed) && typeof parsed === 'object';
  ...
  i = end;
} catch {
  // Unparseable slice (e.g. prose {role} wrapping JSON); keep scanning inside
}
```
- **Question:** *Explain why `i = end` lives INSIDE the `try` block after `JSON.parse(cleaned)` succeeds rather than before `try`.*
- **Answer:** If Gemini returns `{prefix {"atsScore": 85} suffix}`, `findBalancedJsonEnd` at `i=0` matches the outer `{` to the trailing `}`. Because that slice isn't valid JSON, `JSON.parse` throws into `catch`, skipping `i = end`! The loop therefore advances `i` by `1`, discovers the inner `{"atsScore": 85}`, parses it, and *only then* skips past `end` (`O(N)` on valid payloads, full recovery on noisy prefixes).

### 9. [`services/groundClaims.js:3-5 & 29-41`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/groundClaims.js#L3-L41)
- **Question:** *Why do both `quantity` and `rangePattern` check `(?<![A-Za-z0-9/_.]|[A-Za-z]-)`?*
- **Answer:** Lookbehinds guarantee trailing digits inside identifiers (`OAuth2`, `EC2`, `S3`, `HTTP/2`, `v2.1`, `UTF-8`, `GPT-4`) aren't misidentified as standalone ungrounded numeric metrics when the word doesn't start with a currency sign (`$5M` still matches even after text!). Meanwhile `rangePattern` parses `5–8%` or `$100K–$150K` to seed both `5%` & `8%` (or `USD 100000` & `USD 150000`) into the normalized evidence `Set`.

### 10. [`controllers/authController.js:311-333`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/authController.js#L311-L333)
- **Question:** *Why does `verifyEmailOtp` filter `{ otpHash, consumed: false, expiresAt: { $gt: now }, attempts: { $lt: 5 } }` inside `findOneAndUpdate`, instead of checking `attempts` after fetching?*
- **Answer:** Doing the check + consumption (`$set: { consumed: true, consumedAt }`) in one atomic MongoDB operation prevents two parallel requests carrying the same OTP from both reading `consumed: false` and both activating/creating users (`TOCTOU`), while bounding brute-force guesses cleanly to 5 attempts before lockout.

### 11. [`middleware/authMiddleware.js:29-49`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/middleware/authMiddleware.js#L29-L49)
- **Question:** *Why check `decoded.purpose && decoded.purpose !== 'access'` AND `(decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)` AND `decoded.iat < passwordChangedTime`?*
- **Answer:** Defense-in-depth across three failure modes: (1) `purpose` blocks non-access tokens (`password_reset`) even if `JWT_RESET_SECRET` fallback happened in misconfigured non-prod tests; (2) `tokenVersion` catches instant sub-second invalidation right after password change/reset (notice `iat` has only 1-second Unix timestamp resolution!); (3) `passwordChangedAt` protects against legacy tokens lacking `tokenVersion`. Notice `authMiddleware` avoids breaking older pre-`tokenVersion` test tokens via `?? 0` while still invalidating them if `passwordChangedAt` is newer.

### 12. [`middleware/uploadMiddleware.js:26-34`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/middleware/uploadMiddleware.js#L26-L34)
- **Question:** *Why ignore `file.originalname`'s extension when building `uniqueName`?*
- **Answer:** Attackers can upload arbitrary extensions (e.g. `resume.html` with PDF MIME or `doc.pdf` with DOCX MIME—as fixed in `BF-22`). Deriving `.docx`/`.pdf` exclusively from validated `file.mimetype` paired with `crypto.randomUUID()` eliminates directory traversal paths, collisions, filename enumeration, and mis-extension parser errors simultaneously.

### 13. [`services/ValidationEngine.js:21-30 & 58-62`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/services/ValidationEngine.js#L21-L62)
- **Question:** *Why delete `resumeText`, `resumeTextA`, `resumeTextB`, and `resumeId` before sending to the profanity/gibberish classifier?*
- **Answer:** First, if all inputs were IDs or resume text (`Object.keys(validationTargets).length === 0`), skipping the validation Gemini call cuts latency (~500ms) and token cost to zero (`ats_analysis`, `resume_rebuilder`, `resume_comparison`). Second, sending a 25,000-char résumé to an 8s classifier risks prompt-injection confusion or timeouts; short user inputs (`targetRole`, `companyName`, `goal`) validate cheaply in a few dozen tokens.

### 14. [`api/readChatStream.js:8-26`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-frontend/src/api/readChatStream.js#L8-L26)
- **Question:** *Why check `onText(event.text)` BEFORE `if (event.done === true) return;`, and why throw at line 25 (`if (done)`)?*
- **Answer:** Some proxies/servers coalesce the final chunk and termination signal into one SSE JSON payload (`data: {"text":"world","done":true}\n\n`). Returning immediately on `event.done === true` before reading `event.text` silently dropped the final words (`E6`)! Throwing at line 25 catches silent connection drops/truncated streams where the socket closed without ever receiving `{ done: true }`, surfacing an explicit error state instead of showing a half-finished reply as complete.

### 15. [`controllers/arenaController.js:20-66 & 114-166`](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/controllers/arenaController.js#L114-L166)
- **Question:** *Why resolve `resumeId` ownership BEFORE computing `cacheKey` and checking the 24h cache (`line 114`)?*
- **Answer:** Checking `ArenaHistory` cache solely from raw `{ resumeId }` before `resolveResumeText` checks ownership could let timing/error responses leak existence, OR fail to detect whether the user modified/deleted the resume! Fetching `extractedText` first enforces `403` / `404` (`deletionPending`) immediately *and* hashes actual text bytes (`resumeTextHash`), guaranteeing cache accuracy and owner isolation.
