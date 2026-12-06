# Resume Copilot

**Resume Copilot** is a full-stack MERN AI career workspace powered by Google Gemini. It helps candidates upload résumés (PDF/DOCX), run ATS compatibility checks, benchmark against job descriptions, tailor cover letters and cold outreach drafts, enhance bullets, rebuild résumés up to 25,000 characters, practice interviews, compare model outputs side-by-side in a 17-feature AI Arena, and chat with a streaming AI Copilot.

---

## Core Capabilities

### Document & Workspace Features
- **Private Résumé Storage & Extraction**: Upload PDF or DOCX files (validated by extension, MIME type, 5 MB cap, and magic bytes via `uploadMiddleware.js`), parsed via `pdf-parse` and `mammoth`, stored outside public routes (`GET /api/resume/:id/file` only; `/uploads` returns `403`).
- **Cascade Deletion & Recovery**: `deleteResume` marks `deletionPending: true`, removes the original file, cascades across `Analysis`, `InterviewHistory`, `ResumeBoostHistory`, `CopilotSession`, and `ArenaHistory`, and supports idempotent retries plus operator dry-run/apply reconciliation (`ai-resume-backend/scripts/reconcileResumes.js`).
- **Authentication & Verification**: JWT sessions with `tokenVersion` revocation on password change, single-use `JWT_RESET_SECRET` password-reset tokens (`JTI`), SHA-256 hashed purpose-bound OTPs (`5` attempt cap, atomic verification, fail-closed mail delivery outside `NODE_ENV=test`), and Google OAuth verification (`email_verified`, audience, issuer, and `googleId` checks).
- **Streaming AI Copilot**: Real-time Server-Sent Events (`/api/copilot/chat`) with turn-ID idempotency, atomic `$push` message updates, abort handling via `!res.writableFinished`, mid-stream fault safety (`chunksSent > 0`), and owner-scoped `sourceResume` context switching.
- **Interview Prep & Cold Outreach**: Full interactive UI workflows mounted at `/interview-prep` (difficulty/category filters, match estimate, strong/weak skills, answer details, regenerate, delete) and `/outreach` (tone selection, grounded email/LinkedIn drafts, copy confirmation).

### AI Architecture & Safeguards
- **17 Registered Features (`ai-resume-backend/config/features.js`)**: Unified `ComparisonEngine` + `OutputValidator` + `featureContracts` validate normalized outputs before scoring, caching, or persistence across all 17 features, with zero invented fallback scores (`85`/`80`/`75`).
- **Factual Claim Grounding (`groundClaims.js`)**: Compares generated claims against source text across `resume_boost`, `resume_rebuilder`, `cover_letter`, and `outreach`, normalizing currency symbols/codes, scales (`K`/`M`/`B`), units, and ranges (`5–8%`), and flagging ungrounded metrics with `[X%]`, `[$ metrics]`, or `[confirm quantity]` alongside confirmation prompts prior to export.
- **In-Flight Coalescing & Deterministic Caching**: `ActiveRuns` coalesces identical in-flight user/key runs with deadline timeouts and late-rejection guards; `computeCacheKey` hashes document text, nested options, prompt digest, and resolved `autoModel`.

---

## Technology Stack

- **Frontend (`ai-resume-frontend`)**: React `18.2.0`, Vite `7.3.8`, Tailwind CSS `3.4.0`, React Router `7.18.7`, Axios, Framer Motion, Lucide React.
- **Backend (`ai-resume-backend`)**: Node.js (`engines.node: 24.x`), Express, MongoDB & Mongoose, `@google/generative-ai`, `helmet`, `express-rate-limit`, `bcryptjs`, `jsonwebtoken`, `google-auth-library`, `pdf-parse`, `mammoth`.
- **QA & Tooling**: Jest & Supertest (with `mongodb-memory-server`), Node built-in test runner (`node --test`), ESLint `9.39.4`, Playwright (`playwright-core`), `axe-core`.

---

## Getting Started

### Prerequisites
- Node.js (`24.x` LTS configured in `.nvmrc` and `package.json`; verified locally on `v26.13.1`)
- npm `>= 10`
- MongoDB connection URI (`MONGO_URI`)
- Google Gemini API key (`GEMINI_API_KEY`)

### Installation

```bash
npm install
npm install --prefix ai-resume-backend
npm install --prefix ai-resume-frontend
```

### Environment Configuration

#### Backend (`ai-resume-backend/.env.example`)
Copy `ai-resume-backend/.env.example` to `ai-resume-backend/.env` and set real values (do not commit `.env`):
- **Required**: `MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY` (and in production: `JWT_RESET_SECRET` distinct from `JWT_SECRET`, plus `CLIENT_URL`).
- **Email OTP Delivery**: `BREVO_API_KEY` + `EMAIL_FROM`, or SMTP `EMAIL_USER` + `EMAIL_PASS`. Delivery fails closed outside `NODE_ENV=test` if unconfigured.
- **Optional**: `GOOGLE_CLIENT_ID`, `UPLOAD_DIRECTORY` (defaults to `ai-resume-backend/uploads/resumes`), `CUSTOM_DNS_SERVERS`, `PORT` (default `5000`).

#### Frontend (`ai-resume-frontend/.env.example`)
Copy `ai-resume-frontend/.env.example` to `ai-resume-frontend/.env`:
- `VITE_API_URL` (defaults to `/api` via Vite proxy -> `http://localhost:5000`)
- `VITE_GOOGLE_CLIENT_ID`

### Local Development

```bash
npm run dev           # Starts backend + Vite dev server (127.0.0.1:3000)
npm run dev:backend   # Starts backend API only
npm run dev:frontend  # Starts Vite dev server only
```

---

## Verification & Quality Gates

All automated checks use isolated `mongodb-memory-server` instances, synthetic fixtures, and deterministic mocked provider responses (requiring no external credentials or live database):

```bash
npm run lint                       # ESLint across ai-resume-frontend (0 errors, 0 warnings)
npm test                           # Backend Jest (6 suites, 202 tests) + Frontend stream tests (9 tests)
npm run build                      # Production Vite bundle into ai-resume-frontend/dist/
node qa/browser.cjs                # Isolated Playwright E2E + concurrency + WCAG 2.1 AA axe-core scan
node qa/benchmark.cjs              # Ephemeral dashboard stats throughput & p50/p95/p99 latency benchmark
```

### Operations & Database Maintenance
- **Legacy / Pending Deletion Reconciliation**:
  ```bash
  node ai-resume-backend/scripts/reconcileResumes.js          # Dry-run report (never modifies DB)
  node ai-resume-backend/scripts/reconcileResumes.js --apply  # Completes pending deletes & clear orphans; preserves ambiguous records
  ```

---

## Engineering & Acceptance Documentation

- [`PROJECT_EXPLANATION.md`](PROJECT_EXPLANATION.md) — Architecture deep dive, API contracts, algorithms, and code walkthroughs
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — System topology, schema map, and mounted frontend route graph (`67` active modules)
- [`docs/FINAL_ACCEPTANCE_REPORT.md`](docs/FINAL_ACCEPTANCE_REPORT.md) — Independent principal acceptance audit verdict (`CONDITIONAL PASS`) & release gate
- [`docs/PRODUCTION_READINESS_REPORT.md`](docs/PRODUCTION_READINESS_REPORT.md) — Isolated `NODE_ENV=production` simulation, SRE probes, and cost model
- [`docs/QA_VERIFICATION_REPORT.md`](docs/QA_VERIFICATION_REPORT.md) — Adversarial QA test scenarios and mathematical scoring oracle checks
- [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) — Current Jest, frontend stream, Playwright E2E, accessibility, and benchmark results
- [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md) — OWASP threat controls, secret hygiene, and historical git upload forensics
- [`docs/remediation/`](docs/remediation/) — Detailed E1–E15 remediation deliverables: [`BASELINE_REPORT.md`](docs/remediation/BASELINE_REPORT.md), [`ISSUE_RESOLUTION_REPORT.md`](docs/remediation/ISSUE_RESOLUTION_REPORT.md), [`FEATURE_VERIFICATION_MATRIX.md`](docs/remediation/FEATURE_VERIFICATION_MATRIX.md), [`PERFORMANCE_REPORT.md`](docs/remediation/PERFORMANCE_REPORT.md), [`FINAL_ENGINEERING_REPORT.md`](docs/remediation/FINAL_ENGINEERING_REPORT.md)
