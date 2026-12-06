# Codebase Audit Checklist — Resume Copilot (`resume-analyzer`)

This checklist inventories every first-party file and configuration directory in the repository (`node_modules/`, `.git/`, generated `ai-resume-frontend/dist/`, and `ai-resume-backend/coverage/` excluded) and records its exact audit classification, active runtime role, and verification outcome.

---

## 1. Root Workspace, Configuration & QA Harnesses

| File / Path | Role | Audit Status | Notes |
| --- | --- | --- | --- |
| `.gitignore` | Git ignore rules | **Audited & Verified** | Ignores `.env`, `node_modules/`, `dist/`, `coverage/`, `ai-resume-backend/scratch/`, `*.mp4`, `/uploads/`, `/ai-resume-backend/uploads/`. Note: legacy `ai-resume-backend/test-403.js`, `ai-resume-backend/test-db.js`, and `ai-resume-backend/testStream.js` remain git-tracked. |
| `.nvmrc` | Node runtime pin (`24`) | **Audited** | Used by GitHub Actions QA workflow (`actions/setup-node`). |
| `.vscode/settings.json` | Editor CSS lint setting | **Audited** | Ignores unknown Tailwind `@` rules cleanly. |
| `.github/workflows/qa.yml` | CI QA pipeline | **Audited** | Runs `npm ci`, backend tests, frontend tests/lint/build, Playwright headless E2E, and tracks runtime uploads guard. |
| `package.json` | Root workspace scripts | **Audited** | Coordinates `dev`, `test`, `test:backend`, `test:frontend`, `lint`, `build`, `qa`, `qa:benchmark`. |
| `package-lock.json` | Root workspace lockfile | **Audited** | Audited clean (`playwright-core`, `axe-core`, root tooling). |
| `scripts/dev.cjs` | Local dual-server launcher | **Audited** | Spawns backend (`server.js`) and Vite dev server (`127.0.0.1:3000`). |
| `qa/browser.cjs` | Playwright + axe-core E2E suite | **Audited & Enhanced** | Runs isolated full-stack journeys with synthetic Gemini mocks, isolated `MongoMemoryServer`, responsive overflow checks (`320px`, `390px`, `768px`, `1500px`), and WCAG 2.1 AA axe scans. |
| `qa/benchmark.cjs` | Dashboard API load benchmark | **Audited** | Concurrent HTTP load test (`100` samples, concurrency `5`, `250` seeded rows) against `GET /api/analysis/dashboard/stats`. |
| `AI-resume.mp4` | Root demo recording (`146M`) | **Audited** | Git-ignored (`*.mp4`), unreferenced in application source (`NO_REFS_TO_MP4`). Preserved on disk per policy. |
| `README.md` | Project documentation | **Audited** | Documents architecture, quickstart, env contracts, testing, and security boundaries. |

---

## 2. Backend (`ai-resume-backend/`)

### 2.1 Entry Points & Config

| File | Audit Status | Findings & Action |
| --- | --- | --- |
| `ai-resume-backend/package.json` | **Audited** | Node `24.x`, Express 5, Mongoose 9, Multer 2, pdf-parse 2, Jest 30, zero production `npm audit` vulnerabilities. |
| `ai-resume-backend/jest.config.cjs` | **Audited** | Configures isolated `tests/setup.cjs`, Node environment, `30000ms` timeout. |
| `ai-resume-backend/app.js` | **Audited** | Enforces CORS allowlist, `helmet`, `express.json({ limit: '250kb' })`, `/api/` rate limiting, `/uploads` 403 block, `/api/health` & `/api/readiness`, `X-Request-Id`. |
| `ai-resume-backend/server.js` | **Audited** | Validates required production secrets (`JWT_SECRET`, `JWT_RESET_SECRET`), connects DB, registers fatal signal/process handlers, and drains connections cleanly on shutdown. |
| `ai-resume-backend/config/db.js` | **Audited** | Mongoose connection manager and error handling. |
| `ai-resume-backend/config/features.js` | **Audited** | Registry of 17 AI Arena features, prompt builders, and model assignments. |
| `ai-resume-backend/config/models.js` | **Audited** | Gemini model metadata, alias mapping (`gemini-flash-latest`, `gemini-pro` -> `gemini-2.5-flash`), `DISTINCT_ARENA_MODELS`. |
| `ai-resume-backend/config/uploadDirectory.js` | **Audited** | Canonical upload root resolution (`UPLOAD_DIRECTORY` override supported). |
| `ai-resume-backend/.env.example` | **Audited** | Safe template without hardcoded secrets. |
| `ai-resume-backend/.env` | **Audited (Local Secret File)** | Untracked by Git; ignored in `.gitignore`. Not inspected verbatim or exposed in docs. |

### 2.2 Middleware & Utilities

| File | Audit Status | Findings & Action |
| --- | --- | --- |
| `ai-resume-backend/middleware/authMiddleware.js` | **Audited** | Verifies JWT signature, purpose claim (`access`), SHA-256 `TokenBlocklist`, `tokenVersion`, `passwordChangedAt`, and `requireVerified` guard. |
| `ai-resume-backend/middleware/errorHandler.js` | **Audited** | Maps 413, CORS, Mongoose 11000/ValidationError/CastError, JWT, and Multer errors cleanly; redacts sensitive fields from logs/responses. |
| `ai-resume-backend/middleware/uploadMiddleware.js` | **Audited & Fixed** | Enforces UUID filenames derived from verified MIME type (fixing DOCX saved with `.pdf` extension when filename lacked `.docx`), 5 MB limit, and PDF/DOCX MIME filter paired with magic-byte checks. |
| `ai-resume-backend/utils/fileParser.js` | **Audited & Fixed** | Extracts text via `pdf-parse` v2 (`finally` `parser.destroy()`) and `mammoth`, prioritizes explicit `fileType` before falling back to path extension, and throws on corrupt/empty (`<10` bytes) PDFs or unsupported types. |
| `ai-resume-backend/utils/generateToken.js` | **Audited** | Signs short-lived access JWT with `purpose: 'access'` and `tokenVersion`. |
| `ai-resume-backend/utils/sendEmail.js` | **Audited (Unused Helper)** | Fail-closed SMTP delivery utility; note OTP delivery currently uses `sendOtpEmail` in `controllers/authController.js`. |
| `ai-resume-backend/utils/validationHelper.js` | **Audited** | Type-safe string bounds, email validation, ObjectId checks, and bounded string array validation. |

### 2.3 Controllers

| File | Audit Status | Findings & Action |
| --- | --- | --- |
| `ai-resume-backend/controllers/authController.js` | **Audited & Fixed** | Timing-safe OTP hashing, atomic OTP consumption (`attempts < 5`), purpose-bound JTI password reset, SHA-256 logout revocation, Google OAuth verification (`iss`, `aud`, `email_verified`, `sub`), no plaintext OTP logs, Express 5 `req.body \|\| {}` guards across all 8 POST handlers. |
| `ai-resume-backend/controllers/userController.js` | **Audited & Fixed** | Fixed `req.body \|\| {}` fallback, email trim check, sanitized `error.message` logging, `typeof === 'string'` guard on `updatePassword`, and fresh `token` issuance on password change so active tabs remain signed in while prior tokens revoke (`401`). |
| `ai-resume-backend/controllers/resumeController.js` | **Audited** | Validates magic bytes (`%PDF`, `PK\x03\x04`), enforces `>= 50` extracted chars, owner-only `getResumeFile` streaming with path containment & `nosniff`, two-phase cascade delete (`deletionPending`). |
| `ai-resume-backend/controllers/analysisController.js` | **Audited & Fixed** | ATS analysis, JD match, cover letter generation, dashboard stats (`targetRole \|\| role` fallback in `recentActivity`), ownership checks, `502` on invalid AI output. |
| `ai-resume-backend/controllers/arenaController.js` | **Audited** | 17-feature Arena dispatcher, order/content-sensitive canonical cache keys, active-run coalescing, skips persisting invalid provider responses (returns 502). |
| `ai-resume-backend/controllers/copilotController.js` | **Audited & Fixed** | SSE streaming chat, single-flight turn claims, `deletionPending: { $ne: true }` filtering, non-destructive `updateSession` resume checks, code-point safe `prepareBoundedText`, strict alternating `user`/`model` Gemini history normalization, `!res.writableEnded` error guard, and empty-update `400` check. |
| `ai-resume-backend/controllers/interviewPrepController.js` | **Audited & Fixed** | Interview generation/regeneration, `sourceResume` persistence, validates non-empty questions, propagates `isTruncated`/`truncationNotice`, Express 5 `req.body \|\| {}` guards, `NODE_ENV !== 'test'` logging guard. |
| `ai-resume-backend/controllers/resumeRebuildController.js` | **Audited** | Rebuilds resumes with `MAX_REBUILD_INPUT_CHARS` (25,000) truncation disclosure and `groundClaims` fact grounding. |
| `ai-resume-backend/controllers/bulletEnhancerController.js` | **Audited** | Validates `isSafeString(bullet, 5, 1000)` and bounded batch `validateArrayOfStrings(..., 1, 25)`. |
| `ai-resume-backend/controllers/contactController.js` | **Audited** | Strict string/email bounds and 90-day TTL contact inquiry persistence. |
| `ai-resume-backend/controllers/resumeBoostController.js` | **Audited & Fixed** | Added `isSafeString` upper bounds (`bullet` 5–1000, `text` 10–50000), `role` string validation, and `NODE_ENV !== 'test'` error log gating. |
| `ai-resume-backend/controllers/weakLanguageController.js` | **Audited & Fixed** | Added `isSafeString(text, 20, 50000)` upper bound, `isValidObjectId(resumeId)` check (400 instead of 500 `CastError`), and `NODE_ENV !== 'test'` error log gating. |

### 2.4 Models (All 14 Mongoose Schemas)

| File | Audit Status | Notes |
| --- | --- | --- |
| `ai-resume-backend/models/User.js` | **Audited** | Unique lowercase email, bcrypt pre-save hash, `tokenVersion`, `passwordChangedAt`, `resetPasswordJti`, settings defaults. |
| `ai-resume-backend/models/OTP.js` | **Audited** | Stores `otpHash` only, purpose enum (`signup`, `password_reset`, `email_verification`), `attempts`, `consumed`, TTL cleanup index (`3600s`). |
| `ai-resume-backend/models/TokenBlocklist.js` | **Audited** | Stores `tokenHash` + legacy `token` with `expiresAt` (`expires: 0`) automatic TTL index. |
| `ai-resume-backend/models/Resume.js` | **Audited** | Stores extracted text, storage path, `deletionPending` flag for two-phase reconciliation. |
| `ai-resume-backend/models/Analysis.js` | **Audited** | ATS/Match/CoverLetter analysis records indexed by user and resume. |
| `ai-resume-backend/models/ArenaHistory.js` | **Audited** | Stores 17-feature Arena run outputs, `sourceResumes`, `cacheKey`, scores, winners, and `bestResults`. |
| `ai-resume-backend/models/CopilotSession.js` | **Audited** | Multi-turn messages with explicit `status` enum (`pending`, `complete`, `failed`, `interrupted`) and `sourceResume`. |
| `ai-resume-backend/models/InterviewHistory.js` | **Audited** | Persistent interview practice Q&A linked to `userId` and `sourceResume`. |
| `ai-resume-backend/models/ResumeBoostHistory.js` | **Audited** | Persistent full-resume boost/rebuild results linked to `sourceResume`. |
| `ai-resume-backend/models/ContactQuery.js` | **Audited** | Public contact inquiries with field caps and 90-day TTL index. |
| `ai-resume-backend/models/InterviewPrep.js` | **Audited (Legacy Model)** | Legacy schema kept for backwards compatibility; active workflow uses `InterviewHistory`. |
| `ai-resume-backend/models/ResumeBoost.js` | **Audited (Legacy Model)** | Used only by optional `resumeBoostController` bullet history. |
| `ai-resume-backend/models/VoiceInterviewSession.js` | **Audited (Legacy/Dormant)** | Defined schema without active HTTP routes mounted in `app.js`. |
| `ai-resume-backend/models/WeakLanguage.js` | **Audited (Legacy Model)** | Used only by optional `resumeBoostController` weak phrase persistence. |

### 2.5 Routes (12 Route Files: 11 Mounted + 1 Unmounted)

| File | Mount Path | Auth Middleware | Audit Status |
| --- | --- | --- | --- |
| `ai-resume-backend/routes/authRoutes.js` | `/api/auth` | Mixed public + `protect` (`/me`, `/logout`) | **Audited** |
| `ai-resume-backend/routes/resumeRoutes.js` | `/api/resume` | `protect` + `requireVerified` + `apiLimiter` (on AI actions) | **Audited** |
| `ai-resume-backend/routes/analysisRoutes.js` | `/api/analysis` | `protect` + `requireVerified` | **Audited** |
| `ai-resume-backend/routes/arenaRoutes.js` | `/api/arena` | `protect` + `requireVerified` + `arenaRateLimiter` | **Audited** |
| `ai-resume-backend/routes/copilotRoutes.js` | `/api/copilot` | `protect` + `requireVerified` | **Audited** |
| `ai-resume-backend/routes/interviewPrepRoutes.js` | `/api/interview` | `protect` + `requireVerified` + `generationLimiter` | **Audited** |
| `ai-resume-backend/routes/outreachRoutes.js` | `/api/outreach` | `protect` + `requireVerified` | **Audited** |
| `ai-resume-backend/routes/bulletEnhancerRoutes.js` | `/api/bullets` | `protect` + `requireVerified` | **Audited** |
| `ai-resume-backend/routes/weakLanguageRoutes.js` | `/api/weak-language` | `protect` + `requireVerified` | **Audited** |
| `ai-resume-backend/routes/resumeBoostRoutes.js` | *Unmounted (`app.js`)* | `protect` + `requireVerified` | **Audited (Routes proxied via `resumeRoutes.js`)** |
| `ai-resume-backend/routes/userRoutes.js` | `/api/user` | `protect` + `requireVerified` | **Audited** |
| `ai-resume-backend/routes/contactRoutes.js` | `/api/contact` | Public + `contactLimiter` (5 req / 15 min) | **Audited** |

### 2.6 Services, Scripts, Diagnostics & Tests

| File | Audit Status | Findings & Action |
| --- | --- | --- |
| `ai-resume-backend/services/ComparisonEngine.js` | **Audited** | Executes parallel distinct models (`DISTINCT_ARENA_MODELS`), JSON parsing, retries/fallback, output validation. |
| `ai-resume-backend/services/OutputValidator.js` | **Audited** | Per-feature structural validation across all 17 features plus grounding & salary/range sanity rules. |
| `ai-resume-backend/services/ScoringEngine.js` | **Audited & Fixed** | Added `finiteClamped` helper so `NaN`, `Infinity`, and out-of-range metric values are sanitized/clamped `[0, 100]`. |
| `ai-resume-backend/services/ValidationEngine.js` | **Audited** | Fast Gemini Lite input validation with timeout & graceful fail-open on provider outage. |
| `ai-resume-backend/services/ModelRouter.js` | **Audited** | Maps `'auto'` to `FEATURES[feature].autoModel` or explicit user selection. |
| `ai-resume-backend/services/KeyManager.js` | **Audited** | Comma-separated `GEMINI_API_KEY` round-robin rotation. |
| `ai-resume-backend/services/activeRuns.js` | **Audited** | Bounded (`64`) single-flight coalescer with `90000ms` timeout and late-rejection handler safety. |
| `ai-resume-backend/services/aiHelper.js` | **Audited** | Retry/fallback helper + string-aware newline escaping JSON extractor. |
| `ai-resume-backend/services/featureContracts.js` | **Audited & Fixed** | Fixed `ReferenceError: text is not defined` on `resume_chat` `chatHistory` validation; enforces non-empty assertions and nested schemas across all 17 features. |
| `ai-resume-backend/services/groundClaims.js` | **Audited & Fixed** | Verifies currency/quantity/percentage claims against source text without corrupting technical identifiers (`OAuth2`, `EC2`, `S3`, `HTTP/2`, `v2.1`, `UTF-8`, `GPT-4`, `SHA-256`, `B2B`, `3D`). |
| `ai-resume-backend/services/rebuildInput.js` | **Audited** | UTF-8 code-point-safe slicing at `25000` chars with truncation metadata (`isTruncated`). |
| `ai-resume-backend/services/resumeRetention.js` | **Audited** | Transactional/ordered two-phase deletion across dependent collections (`Analysis`, `ArenaHistory`, `InterviewHistory`, `CopilotSession`, `ResumeBoostHistory`) and file unlink. |
| `ai-resume-backend/services/geminiService.js` | **Audited** | ATS, JD Match, Cover Letter prompt construction & structured JSON extraction. |
| `ai-resume-backend/services/bulletEnhancerService.js` | **Audited** | Single & bulk bullet improvement Gemini integration. |
| `ai-resume-backend/services/interviewQuestionsService.js` | **Audited** | Role/resume-based interview Q&A generation + validation. |
| `ai-resume-backend/services/outreachService.js` | **Audited** | Recruiter email & LinkedIn message generation. |
| `ai-resume-backend/services/resumeRebuildService.js` | **Audited** | Sectioned resume enhancement & change-log extraction. |
| `ai-resume-backend/services/weakLanguageService.js` | **Audited** | Weak phrase scanning & stronger replacement suggestions. |
| `ai-resume-backend/scripts/reconcileResumes.js` | **Audited** | Manual CLI dry-run/`--apply` script reconciling interrupted `deletionPending` resume records and orphaned refs without modifying ambiguous rows. |
| `ai-resume-backend/scripts/integrityCheck.js` | **Audited** | Manual live Gemini CLI check script (not executed without live key/approval). |
| `ai-resume-backend/test-403.js`, `test-db.js`, `testStream.js` | **Audited** | Legacy CLI diagnostic scripts (`test-db.js` read-only ping, no credential leaks; `ai-resume-backend/scratch/*` git-ignored developer scripts). |
| `ai-resume-backend/tests/*.js`, `tests/setup.cjs`, `tests/fixtures/*` | **Audited & Expanded** | 6 Jest suites (`app.test.js`, `arena.test.js`, `fileParser.test.js`, `outputValidator.test.js`, `remediation.test.js`, `qaAdversarial.test.js`), 202 passing tests. |

---

## 3. Frontend (`ai-resume-frontend/`)

### 3.1 Tooling, Entry, API Layer & Contexts

| File | Role | Audit Status | Notes |
| --- | --- | --- | --- |
| `ai-resume-frontend/package.json`, `vite.config.js`, `tailwind.config.js`, `eslint.config.js`, `postcss.config.js`, `index.html`, `src/index.css`, `src/App.css`, `.env.example` | Build/Style/Config | **Audited** | ESLint v9 flat config enforces zero errors/warnings (`npm run lint`); Vite chunks React/UI/html2pdf cleanly. |
| `ai-resume-frontend/src/main.jsx`, `src/App.jsx` | App root & router | **Audited** | Mounts 67 active `.js`/`.jsx` modules (`17` pages, plus API/context/components) across public, auth, and `ProtectedRoute` dashboard routes; zero unguarded private routes. |
| `ai-resume-frontend/src/api/{axiosConfig,authApi,analysisApi,arenaApi,copilotApi,featureApi,readChatStream,resumeApi,userApi}.js` | HTTP & SSE clients | **Audited** | Authenticated requests inject JWT token, clear token cleanly on 401, handle UTF-8 split SSE chunks safely (`tests/stream.test.js`). |
| `ai-resume-frontend/src/api/outreachApi.js` | Legacy API wrapper | **Audited (Unmounted)** | `OutreachPage.jsx` routes outreach via `featureApi` (`/arena/run`), leaving `outreachApi.js` unused cleanly. |
| `ai-resume-frontend/src/context/{AuthContext,ArenaContext,ModelContext,ThemeContext}.jsx` | React state providers | **Audited** | Hydrates `/auth/me` token verification, per-feature Arena state, model preference persistence, accessible theme switching. |
| `ai-resume-frontend/tests/stream.test.js` | Frontend unit suite | **Audited** | 9 passing `node:test` assertions covering split UTF-8 byte streams, combined `{ text, done: true }` frames, and `react-markdown` `defaultUrlTransform` XSS filtering. |

### 3.2 Active Mounted Pages & Components (Remaining 53 Active Modules)

- **Public & Auth (`pages/LandingPage.jsx`, `pages/Auth/{Login,Register,VerifyEmailPage,ForgotPassword,ResetPasswordPage}.jsx`, `components/public/{PublicNavbar,PublicFooter}.jsx`, `components/auth/{AuthInput,AuthLayout,ErrorMessage,GoogleAuthButton,PasswordField,ProtectedRoute}.jsx`)**:
  - **Audited**: Full OTP verification, password reset flow, accessible focus rings/labels, responsive zero-overflow layout, strict email verification gate (`ProtectedRoute`).
- **Layout & Navigation (`components/layout/{DashboardLayout,Sidebar,Topbar,GlobalErrorBoundary,PageWrapper}.jsx`, `components/ui/{CommandPalette,ThemeToggle,ScrollProgress,SkeletonLoader}.jsx`)**:
  - **Audited**: Keyboard `Cmd+K`/`Ctrl+K` Command Palette (`role="dialog"`), WCAG 2.1 AA compliant navigation contrast, responsive drawer menu on mobile viewports (`>= 320px`).
- **Workspace Pages & Components**:
  - `pages/DashboardPage.jsx`, `pages/ResumesPage.jsx`, `components/resume/ResumeUploadZone.jsx` -> **Audited** (keyboard-accessible Dropzone, private blob download, delete cascade).
  - `pages/AnalyzerPage.jsx`, `pages/JDMatchPage.jsx`, `pages/CoverLetterPage.jsx`, `pages/ResumeBoostPage.jsx`, `pages/ResumeComparisonPage.jsx`, `pages/OutreachPage.jsx`, `pages/InterviewPrepPage.jsx`, `pages/CopilotPage.jsx`, `pages/SettingsPage.jsx` -> **Audited** (structured state recovery on reload, concurrent tab preservation in Copilot, `502` error surfacing without writing bad history, fact-check disclosure banners).
  - `components/copilot/{CopilotLayout,EmptyState,InputComposer,LeftPanel,MessageList,RightPanel,StreamingMessage}.jsx` -> **Audited** (SSE abort/single-flight lock, `ReactMarkdown` safe rendering without raw HTML parsing).
  - `components/settings/{AIPreferences,PrivacyCenter,ProfileOverview,SecurityCenter}.jsx` -> **Audited** (real API profile, password change with current password validation, AI/notification preference toggles).
  - `components/ui/{ArenaWorkspace,GlassCard,GradientButton,ResumePDFGenerator,ScoreRing}.jsx`, `components/landing/MagneticButton.jsx` -> **Audited** (ReactMarkdown PDF export without raw HTML execution).

### 3.3 Legacy / Unmounted Frontend Files (60 Modules)

Verified by import-graph trace (`src/main.jsx` -> `src/App.jsx`) and DOM XSS grep scan (`NO_UNSAFE_DOM_PATTERNS`), and linted cleanly (`eslint src --ext js,jsx --max-warnings 0`):

- `pages/{BuilderPage,LoginPage,RegisterPage,VersionComparePage}.jsx`, `pages/Auth/AuthComponents.jsx` -> **Audited (Unmounted Legacy)**
- `components/analyzer/*` (`7` files), `components/builder/*` (`5` files), `components/dashboard/*` (`6` files), `components/interview/*` (`4` files), `components/jobs/*` (`6` files), `components/landing/*` (`12` of `13` files excluding mounted `MagneticButton.jsx`) -> **Audited (Unmounted Legacy)**
- `components/layout/{Navbar,WorkspaceLayout}.jsx`, `components/ui/{AIStreamingOutput,ATSScoreCircle,Badge,EmptyState,EmptyStates,LoadingSpinner,ProgressBar,Skeletons,StatCard}.jsx` -> **Audited (Unmounted Legacy UI Primitives)**
- `hooks/{usePrefersReducedMotion,useSpeechRecognition,useSpeechSynthesis}.js` -> **Audited (Unmounted Legacy Hooks)**
- *Removed prior in remediation*: Unbacked mock components (`BillingDashboard.jsx`, `IntegrationsPanel.jsx`) and duplicate legacy `.eslintrc.cjs`.

---

## 4. Documentation Inventory (`docs/`)

| Document | Role | Audit Status |
| --- | --- | --- |
| `docs/CODEBASE_AUDIT_CHECKLIST.md` | Complete repository file audit ledger | **Current** |
| `docs/ARCHITECTURE.md` | System architecture, ER/schema links & Mermaid data-flow diagrams | **Current** |
| `docs/BUG_FIX_REPORT.md` | Consolidated root-cause defects & fixes report | **Current** |
| `docs/SECURITY_AUDIT.md` | OWASP security review, forensics (`84c4e61`), & verified boundaries | **Current** |
| `docs/TEST_REPORT.md` | Executed verification ledger (`202` backend + `9` frontend tests) | **Current** |
| `docs/QA_VERIFICATION_REPORT.md` | Adversarial QA & defensive security verification report | **Current** |
| `docs/PRODUCTION_READINESS_REPORT.md` | Isolated `NODE_ENV=production` readiness, SRE, and cost report | **Current** |
| `docs/FINAL_ACCEPTANCE_REPORT.md` | Principal independent final acceptance verdict (`CONDITIONAL PASS`) | **Current** |
| `PROJECT_EXPLANATION.md` | Architecture deep dive, workflows, complexity & interview walkthrough | **Current** |
| `docs/remediation/*.md` (`8` files) | December E1–E15 detailed remediation evidence reports | **Audited** |
| `docs/audit/*`, `docs/ENGINEERING_TEST_REPORT.md`, `docs/baseline-test-results.md`, `docs/feature-architecture.md`, `docs/phase-plan.md`, `docs/remediation-status.md` | Earlier baseline/November/December audit checkpoints | **Preserved** |
