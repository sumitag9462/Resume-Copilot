# System Architecture — Resume Copilot (`resume-analyzer`)

## 1. High-Level Architecture

Resume Copilot is a full-stack career intelligence web application with an **Express 5 / Node 24** REST + Server-Sent Events (SSE) API backend, a **MongoDB (Mongoose 9)** persistence layer, an authenticated file-upload store on disk, a **Google Gemini** AI integration layer supporting 17 validated Arena features plus streaming Copilot conversations, and a **React / Vite / Tailwind CSS** SPA frontend.

```mermaid
flowchart LR
    U["Browser SPA (React + Vite)"] -->|"HTTPS / JSON + Bearer JWT"| GW["Express 5 API (ai-resume-backend/app.js)"]
    U -->|"POST /api/copilot/chat (SSE Fetch)"| GW
    GW -->|"helmet, cors, rateLimit, json 250kb"| MW["Auth & Upload Middleware"]
    MW -->|"protect + requireVerified"| CTRL["Controllers (12 Modules)"]
    MW -->|"multer 5MB UUID PDF/DOCX"| FS[("UPLOAD_DIRECTORY (Private Disk)")]
    CTRL -->|"Mongoose 9"| DB[("MongoDB")]
    CTRL -->|"fileParser (pdf-parse v2 / mammoth)"| FS
    CTRL -->|"ModelRouter + KeyManager"| AI["AI Services & OutputValidator"]
    AI -->|"Google Gemini API"| GEMINI["Google Gemini Models"]
    CTRL -.->|"Optional Delivery"| MAIL["Brevo HTTP API / SMTP"]
```

---

## 2. Backend Module Layout (`ai-resume-backend/`)

| Layer | Modules & Responsibilities |
| --- | --- |
| **Entry & Config** | `server.js` (env checks, `connectDB()`, graceful `SIGTERM`/`SIGINT` drain), `app.js` (CORS allowlist, `helmet`, `X-Request-Id`, `rateLimit`, `/uploads` 403 block, `/api/health`, `/api/readiness`), `config/models.js` (4 model keys resolving to `gemini-2.5-flash` and `gemini-2.5-flash-lite`), `config/features.js` (`FEATURE_COUNT === 17`), `config/uploadDirectory.js`. |
| **Middleware** | `middleware/authMiddleware.js` (`protect` checking JWT signature, `purpose === 'access'`, SHA-256 `TokenBlocklist`, `tokenVersion`, `passwordChangedAt`; `requireVerified` enforcing `isVerified === true`), `middleware/uploadMiddleware.js` (5 MB Multer limit, `.pdf`/`.docx`, UUID filenames, `400` on invalid type), `middleware/errorHandler.js` (normalized JSON error codes + `redactSensitiveData`). |
| **Routers (`routes/`)** | `/api/auth`, `/api/resume`, `/api/analysis`, `/api/arena`, `/api/copilot`, `/api/interview`, `/api/outreach`, `/api/bullets`, `/api/weak-language`, `/api/user`, `/api/contact`. (`resumeBoostRoutes.js` functionality is mounted under `/api/resume/enhance` and `/api/resume/scan`). |
| **AI Pipeline (`services/`)** | `ValidationEngine.js` -> `ModelRouter.js` -> `activeRuns.js` (max `64` entries, `90000ms` timeout, late-rejection safe) -> `ComparisonEngine.js` (parallel runs + retry/fallback) -> `OutputValidator.js` + `featureContracts.js` + `groundClaims.js` -> `ScoringEngine.js`. |
| **Data Retention & Parsing** | `utils/fileParser.js` (`pdf-parse` v2 with `parser.destroy()`, `mammoth` DOCX text extraction), `services/rebuildInput.js` (code-point safe `25000` char cap + `isTruncated`), `services/resumeRetention.js` & `scripts/reconcileResumes.js`. |

---

## 3. Data Model & Entity Relationships (`models/`)

```mermaid
erDiagram
    User ||--o{ Resume : "owns (user)"
    User ||--o{ Analysis : "owns (user)"
    User ||--o{ ArenaHistory : "runs (userId)"
    User ||--o{ CopilotSession : "chats (userId)"
    User ||--o{ InterviewHistory : "practices (userId)"
    User ||--o{ ResumeBoostHistory : "rebuilds (userId)"
    User ||--o{ TokenBlocklist : "revokes (userId)"
    User ||--o{ OTP : "verifies (userId)"
    Resume ||--o{ Analysis : "referenced by"
    Resume ||--o{ ArenaHistory : "sourceResumes[]"
    Resume ||--o{ CopilotSession : "sourceResume"
    Resume ||--o{ InterviewHistory : "sourceResume"
    Resume ||--o{ ResumeBoostHistory : "sourceResume"
```

- **Auth & Revocation**: `User` (`tokenVersion`, `passwordChangedAt`, `resetPasswordJti`), `OTP` (`otpHash`, `purpose`, `attempts`, `consumed`, `expiresAt` with `createdAt` TTL `3600s`), `TokenBlocklist` (`tokenHash`, `expiresAt` TTL `expires: 0`).
- **Resume & Cascaded Records**: `Resume` (`deletionPending` flag) -> cascade cleanup in `resumeRetention.finishDeletion()` clears disk file inside `UPLOAD_DIRECTORY` plus linked `Analysis`, `ArenaHistory`, `InterviewHistory`, `CopilotSession`, and `ResumeBoostHistory`.
- **Legacy / Auxiliary Collections**: `InterviewPrep`, `ResumeBoost`, `WeakLanguage`, `VoiceInterviewSession` (schema only, no active HTTP routes), `ContactQuery` (`90`-day TTL).

---

## 4. Key Runtime Flows

### 4.1 Resume Upload & Private Streaming Flow

```mermaid
sequenceDiagram
    actor User
    participant UI as "ResumesPage / Dropzone"
    participant API as "resumeController"
    participant Parse as "fileParser"
    participant Disk as "UPLOAD_DIRECTORY"
    participant DB as "MongoDB"

    User->>UI: Select/drop PDF or DOCX (<= 5 MB)
    UI->>API: POST /api/resume/upload (multipart + JWT)
    API->>Disk: Multer writes UUID file
    API->>Disk: validateMagicBytes (%PDF or PK\x03\x04)
    alt Invalid signature
        API->>Disk: unlink temp file
        API-->>UI: 400 Invalid file content
    end
    API->>Parse: parseFile(filePath, fileType)
    alt Corrupt or < 50 extracted chars
        API->>Disk: unlink temp file
        API-->>UI: 400 Unreadable or scanned document
    end
    API->>DB: Resume.create(...)
    API-->>UI: 201 Created (_id, originalName, preview)
    Note over UI,API: Direct GET /uploads/* always returns 403
    User->>UI: Preview / Download Resume
    UI->>API: GET /api/resume/:id/file?download=true (Bearer JWT)
    API->>DB: Verify resume.user === req.user._id
    API->>Disk: path.dirname(resolved) === UPLOAD_DIRECTORY
    API-->>UI: 200 Stream bytes (Cache-Control: no-store, X-Content-Type-Options: nosniff)
```

### 4.2 AI Arena Execution, Validation & Grounding Flow

```mermaid
sequenceDiagram
    actor User
    participant UI as "Feature Page + ArenaWorkspace"
    participant Ctrl as "arenaController"
    participant Runs as "ActiveRuns (limit 64, 90s)"
    participant Engine as "ComparisonEngine + Gemini"
    participant Guard as "OutputValidator + groundClaims"

    User->>UI: Submit feature task
    UI->>Ctrl: POST /api/arena/run (feature, inputs, model, compareMode)
    Ctrl->>DB: Check canonical cacheKey (skipped if forceRefresh)
    Ctrl->>Runs: Coalesce duplicate in-flight requests
    Runs->>Engine: ValidationEngine -> Gemini model(s)
    Engine->>Guard: validateFeatureOutput(feature, output, inputs)
    alt Missing required fields or unrelated JSON
        Guard-->>Ctrl: valid = false (no partial DB persistence)
        Ctrl-->>UI: 502 Provider validation failure
    else Valid structured payload
        Guard->>Guard: groundClaims (mask ungrounded %, $, counts)
        Guard->>DB: ArenaHistory.create + checkSources
        Ctrl-->>UI: 200 arenaRun (scores, winner, sanitized output)
    end
```

### 4.3 Copilot Streaming Session Turn Integrity (`readChatStream.js`)

1. Client fetches `GET /api/copilot/sessions/:id` before permitting follow-up sends (`loadingDetail` / `detailError` retry state).
2. `POST /api/copilot/chat` appends a user turn + placeholder assistant turn (`status: 'pending'`, unique `id`) and acquires an active turn lock per session.
3. Gemini streams SSE `data: { text }` chunks; frontend `readChatStream.js` decodes split UTF-8 frames via `TextDecoder` and processes both `{ text }` and combined `{ text, done: true }` payloads before completing cleanly.
4. On stream completion, aborted disconnect (`!res.writableFinished`), or provider error, `copilotController` persists final turn status (`complete`, `interrupted`, or `failed`) without losing user turns across concurrent browser tabs.

---

## 5. Frontend Route & Component Graph (`ai-resume-frontend/`)

Tracing imports from `src/main.jsx` -> `src/App.jsx` identifies **68 active mounted modules** (and **60 unmounted legacy modules** retained without unsafe DOM patterns):

- **Public Routes**: `/` (`LandingPage`), `/login` (`Login`), `/register` (`Register`), `/verify-email` (`VerifyEmailPage`), `/forgot-password` (`ForgotPassword`), `/reset-password/:token` (`ResetPasswordPage`).
- **Protected Workspace Routes (`ProtectedRoute` -> `DashboardLayout`)**:
  - `/dashboard` (`DashboardPage`)
  - `/resumes` (`ResumesPage` + `ResumeUploadZone`)
  - `/copilot` (`CopilotPage` + `CopilotLayout`, `LeftPanel`, `MessageList`, `InputComposer`, `RightPanel`, `StreamingMessage`)
  - `/analyzer` (`AnalyzerPage`), `/jd-match` (`JDMatchPage`), `/cover-letter` (`CoverLetterPage`), `/resume-boost` (`ResumeBoostPage`), `/resume-comparison` (`ResumeComparisonPage`; `/version-compare` redirects here), `/outreach` (`OutreachPage`), `/interview-prep` (`InterviewPrepPage`), `/settings` (`SettingsPage` + `ProfileOverview`, `SecurityCenter`, `AIPreferences`, `PrivacyCenter`).
