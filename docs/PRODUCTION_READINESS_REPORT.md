# Production Readiness & SRE Assessment Report

**Project:** Resume Copilot (`resume-analyzer`)  
**Branch:** `remediation/december-review`  
**Assessed Environment:** Isolated production simulation (`NODE_ENV=production` child process on `server.js` + built `ai-resume-frontend/dist` served via `vite preview`, `mongodb-memory-server`, temporary `UPLOAD_DIRECTORY`, synthetic `pdfkit` documents, and controlled Gemini/Nodemailer mocks). No production infrastructure was altered and zero paid live API charges were incurred.

---

## 1. Executive Production Verdict

**Status:** **Conditioned Production-Ready (for single-instance PaaS + Managed MongoDB deployment)**

After resolving 8 concrete production-readiness gaps uncovered during fresh-checkout CI simulation, built SPA probing, and live `NODE_ENV=production` stress runs, all unit, integration, adversarial QA, browser E2E, accessibility, clean-checkout install, startup/shutdown, concurrent upload, concurrent AI, and dependency security checks pass. Horizontal multi-replica scaling remains intentionally outside scope for this single-node architecture until `UPLOAD_DIRECTORY` moves to object storage (S3/R2) and `ActiveRuns`/rate limits move to Redis.

---

## 2. Verification & Benchmark Metrics (Measured Post-Final-Edit)

| Check / Benchmark | Command / Method | Measured Result | Conditions & Notes |
| --- | --- | --- | --- |
| **Clean Checkout Reproducibility** | Temp-dir copy of root, backend, frontend -> `npm ci` | **Passed** (`ROOT_REAL_CI_OK`, `BACKEND_REAL_CI_OK`, `FRONTEND_REAL_CI_OK`, `11 s`) | Validated lockfile v3 sync across all 3 packages. Note: local host runs Node `v26.13.1` / npm `11.20.0` (emits `EBADENGINE` notice vs `.nvmrc` `24`); `.github/workflows/qa.yml` pins Node `24`. |
| **Backend Jest Suite + Coverage** | `npm --prefix ai-resume-backend test -- --coverage --coverageReporters=text-summary` | **6/6 suites, 202/202 passed** (`12.446 s`) | Statements `77.81%` (`2220/2853`), Branches `64.41%` (`1510/2344`), Functions `80.00%` (`200/250`), Lines `79.48%` (`2127/2676`). Includes new prod env, URI redaction & CORS tests. |
| **Frontend Tests, Lint & Build** | `npm run test:frontend && npm run lint && npm run build` | **9/9 passed** (`82.44 ms`), **0 lint issues**, **Vite build `2.46 s`** | Entry chunks `96.12 kB` + `118.00 kB`; lazy `html2pdf` `975.75 kB`; zero missing `/noise.png` warnings. |
| **Playwright E2E + Accessibility** | `node qa/browser.cjs` | **18/18 journeys passed** (`43 s`, `0` browser errors) | Chromium E2E across all features + responsive (`320`/`390`/`768`/`1500px`) + `0` WCAG 2.1 AA axe violations across 7 routes. |
| **API Benchmark (`qa/benchmark.cjs`)** | `node qa/benchmark.cjs` | **`774.13 req/s`**, **`0` errors** (`100` reqs, conc. `5`, `250` rows) | `p50: 4.98 ms`, `p95: 9.12 ms`, `p99: 25.43 ms`; process RSS `125.66 MB` -> `168.28 MB`. |
| **Prod Boot, SPA & CORS Probe** | Live `NODE_ENV=production` `server.js` + `vite preview` | **`/` `200`, `/logo.svg` `200`, `/dashboard` `200`, dev/evil origins `403`** | Verified trailing-slash normalization on `CLIENT_URL`, Helmet `nosniff`/`SAMEORIGIN`, and `X-Request-Id`. |
| **Concurrent Upload Storm (Prod)** | 12 valid 2-page PDFs + 3 spoofed PNG-PDFs simultaneously | **`12/12` `201`, `3/3` `400`**, **`106 ms` wall**, **`0` orphan disk files** | `p50: 66.86 ms`, `p95: 105.72 ms`; `diskFilesAfterUpload: 12`. |
| **Concurrent AI & Cache (Prod)** | 20 concurrent Arena calls + 20 cached calls + 65 burst calls | **`20/20` OK (`12` coalesced)** in **`39 ms`**, cache **`p50: 1.50 ms`** | API burst triggered `20` `429` responses on `/api/resume/all` while `/api/health` stayed `200` (`0` false probe failures). |
| **Prod RSS Footprint (Measured)** | `ps` RSS on live `server.js` child process | **`145.3 MB` start -> `189.2 MB` peak** | Observed across concurrent PDF uploads, Arena runs, and rate-limit bursts. |
| **Graceful Shutdown & DB Outage** | Live `SIGTERM` with active keep-alive socket; stopped Mongo | **`exitCode: 0` in `11 ms`**, `/api/readiness` -> **`503`** | Zero forced timeout exits; `/api/health` truthfully reported `"disconnected"`. |
| **Dependency & Secret Audits** | `npm audit --omit=dev` + `git ls-files` | **`0` prod vulnerabilities**, only `.env.example` tracked | Checked backend and frontend production trees. |

---

## 3. Production Defects Identified & Fixes Implemented

| # | Area | Problem Found | Resolution Implemented |
| --- | --- | --- | --- |
| **1** | **Frontend Static Assets** | `index.html` requested missing `/logo.svg`; 4 components requested missing `/noise.png` emitting Vite build warnings and runtime 404s. | Added [public/logo.svg](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-frontend/public/logo.svg) favicon; replaced `/noise.png` background references in `LandingFeatures.jsx`, `AuthComponents.jsx`, `SettingsPage.jsx`, and `ResumesPage.jsx` with pure CSS subtle dot textures (zero build warnings). |
| **2** | **Static SPA Routing** | `ai-resume-frontend` uses `BrowserRouter` without a static-host rewrite file, causing 404s on direct refresh of `/dashboard`, `/copilot`, `/verify-email`, or `/reset-password/:token`. | Added [vercel.json](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-frontend/vercel.json) with `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }` and immutable asset caching on `/assets/*`. |
| **3** | **CORS Origin Normalization & Isolation** | `CLIENT_URL` trailing slashes (`https://app.vercel.app/`) broke exact origin checks; localhost dev ports remained allowed in `production`; multiple preview origins couldn't be configured easily. | Updated [app.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/app.js#L48-L80) to normalize origins (`.trim().replace(/\/+$/, '')`), parse comma-separated `CLIENT_URL` and `CORS_ORIGINS`, and scope `localhost` dev origins strictly to `NODE_ENV !== 'production'`. |
| **4** | **Health/Readiness Probe Protection** | `app.use('/api/', apiLimiter)` counted `/api/health` and `/api/readiness` inside the 100 req/15m IP quota—tripping `429` during load bursts (causing orchestrators to restart healthy pods). | Updated `apiLimiter.skip` in [app.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/app.js#L91) to exempt `/health` and `/readiness`. |
| **5** | **Observability & CLI JSON Safety** | Structured JSON logs didn't run automatically on `5xx`/slow endpoints in prod and logged without path; `dotenv@17` printed banners to `stdout`, corrupting JSON output from CLI tools (`reconcileResumes.js`); `errorHandler` didn't redact Mongo URI passwords. | Added auto-logging on `status >= 500 \|\| durationMs >= 2000` (with query strings stripped) in [app.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/app.js#L29-L41), `{ quiet: true }` + `!JEST_WORKER_ID` guard on `dotenv.config()`, and `mongodb://[REDACTED]@` sanitization in [errorHandler.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/middleware/errorHandler.js#L20). |
| **6** | **Startup Guards & Shutdown Draining** | Production startup allowed weak `<16`-char JWT secrets, warned only on `BREVO_API_KEY` (ignoring SMTP), lacked `unhandledRejection`/`uncaughtException` handlers, and didn't call `closeIdleConnections()`/`closeAllConnections()`. | Hardened [server.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/server.js#L25-L92) with `>= 16`-char distinct secret checks, dual Brevo/SMTP warning, idempotent shutdown (`exitCode 0` in `11 ms`), idle/forced socket drain, and fatal process listeners. |
| **7** | **Database Timeouts & Pool Config** | `config/db.js` relied on Mongoose 30s default server selection timeout and lacked connection event telemetry. | Configured explicit `serverSelectionTimeoutMS: 5000`, `socketTimeoutMS: 45000`, `maxPoolSize: 20` and `error`/`disconnected`/`reconnected` handlers in [config/db.js](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/config/db.js#L25-L45). |
| **8** | **CI Lockfile Install & Config Docs** | `npm --prefix /abs/path ci` exhibited npm 11 metadata resolution quirk when run outside package dirs; `qa.yml` omitted `npm audit --omit=dev`; `.env.example` omitted SMTP/CORS/logging vars. | Updated [.github/workflows/qa.yml](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/.github/workflows/qa.yml#L14-L17) to use `(cd ... && npm ci)` + production dependency audit; updated [ai-resume-backend/.env.example](file:///Users/sumitagrawal/PROJECTS/resume-analyzer/ai-resume-backend/.env.example). |

---

## 4. Detailed Production Readiness Checklist Coverage (All 25 Areas)

### 1–5. Installation, Reproducibility, Builds, Env & Config
- **Clean Checkout & Reproducibility**: Verified in isolated temp exports matching `.github/workflows/qa.yml`. Root `.nvmrc` pins Node `24`; `package-lock.json` lockfile v3 exists cleanly in `.`, `ai-resume-backend`, and `ai-resume-frontend`. Running on Node `v26.13.1` produces harmless `EBADENGINE` warnings while running all tests cleanly; production hosts should target Node `24` via `.nvmrc`.
- **Builds**: Backend runs pure CommonJS Node directly. Frontend builds via Vite `7.3.8` (`dist/`, entry `96.12 kB` + `118.00 kB`, CSS `127.90 kB`, dynamic `html2pdf` `975.75 kB`, total build `2.46 s`).
- **Env Validation & Parity**: Development relies on Vite `/api` proxy (`localhost:5173` -> `localhost:5000`); production uses `VITE_API_URL` targeting deployed HTTPS API host with `trust proxy: 1` enabled in Express for `express-rate-limit`.

### 6–9. Connectivity, Security Headers, Startup/Shutdown & DB Reliability
- **CORS & Security**: `helmet` applies `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, HSTS headers; CORS strictly enforces normalized origins; `/uploads` is blocked (`403`); body parser capped at `250kb` (`413`).
- **Startup/Shutdown & DB**: `connectDB()` runs *before* `app.listen()`. `SIGTERM` closes idle sockets and exits cleanly (`11 ms`). When MongoDB disconnects, `/api/readiness` switches immediately to `503` while `/api/health` stays `200` (`database: "disconnected"`).

### 10–19. Concurrency, Memory/CPU, Quotas, Interruptions, Timeouts, Load, Logs & Storage
- **Concurrency**: 12 simultaneous PDF uploads + 3 spoofed payloads parsed cleanly (`106 ms` wall, `0` leaked disk files); 20 simultaneous Arena requests coalesced 12 redundant calls (`39 ms`).
- **Memory & Cleanup**: Real production RSS rose safely from `145.3 MB` to `189.2 MB` under concurrent PDF parsing + API stress; `pdf-parse` `.destroy()`, `AbortController`, `readChatStream` reader locks, and MongoDB TTL indexes prevent unbounded leaks.
- **Rate Limits, Retries & Timeouts**: Multi-layered rate limiting (`100/15m` API global, `15/15m` OTP, `5/15m` contact, `50/15m` Arena/boost, `30/15m` Interview) excludes `/api/health` and `/api/readiness`. Gemini retries (`ComparisonEngine` 25s/attempt x3, `aiHelper` 25s/attempt x2) swap models (`flash` <-> `flash-lite`) on `404/429/503` cleanly and respect `ActiveRuns` `90s` (`504`) abort signals. SSE interruptions stop retrying once `chunksSent > 0` to preserve partial output integrity.
- **Logs & Storage**: Structured JSON logs emit on request errors, slow requests (`>= 2000 ms`), or `REQUEST_LOGS=true` with secrets and Mongo credentials redacted; `reconcileResumes.js --apply` finishes interrupted disk/DB deletions safely.

### 20–24. CI/CD, Deployment, Recovery, Data Privacy & Bottlenecks
- **Deployment Instructions**:
  - **Backend (Render / Node Web Service)**: Root dir `ai-resume-backend`, Build `npm ci`, Start `node server.js`, Health Check Path `/api/readiness`, Node `24` (via `.nvmrc`), required env vars: `NODE_ENV=production`, `MONGO_URI`, `JWT_SECRET` (`>=32` random bytes), `JWT_RESET_SECRET` (distinct `>=32` random bytes), `GEMINI_API_KEY`, `CLIENT_URL` (e.g. `https://resume-copilot-beta.vercel.app`), `BREVO_API_KEY` + `EMAIL_FROM` (or `EMAIL_HOST` + `EMAIL_PORT` + `EMAIL_USER` + `EMAIL_PASS`), optional `UPLOAD_DIRECTORY` (mount a persistent disk at `/var/data/uploads` on Render so container restarts don't lose uploaded PDFs!).
  - **Frontend (Vercel / Static CDN)**: Root dir `ai-resume-frontend`, Build `npm ci && npm run build`, Output `dist`, env vars: `VITE_API_URL=https://<backend-host>/api`, `VITE_GOOGLE_CLIENT_ID=<oauth-client-id>`. Included `vercel.json` ensures client-side routing works on direct page refreshes.
- **Failure Recovery & Rollback**: Redeploy previous Git commit or platform release image (no destructive Mongoose migrations exist). If orphaned records occur after an abrupt host kill during deletion, run `node ai-resume-backend/scripts/reconcileResumes.js` (inspect report) followed by `--apply`.

### 25. Infrastructure & AI API Cost Estimation

*(Modeled estimate combining verified Google Gemini paid-tier standard pricing with prompt/output lengths bounded in `config/features.js` & `rebuildInput.js`.)*

- **Gemini Token Pricing Basis (Google AI Studio Standard Tier)**:
  - `gemini-2.5-flash-lite`: **\$0.10 / 1M input tokens**, **\$0.40 / 1M output tokens**
  - `gemini-2.5-flash`: **\$0.30 / 1M input tokens**, **\$2.50 / 1M output tokens**
- **Estimated Unit Costs per Uncached Action**:
  - **ATS / JD Match (`gemini-2.5-flash`)**: ~1,200 input tokens + ~600 output tokens -> **`~$0.00186` / call** (`$0` on 24h `ArenaHistory` cache hits and `ActiveRuns` coalescing).
  - **Bullet Boost / Salary Estimate (`gemini-2.5-flash-lite`)**: ~500 input tokens + ~200 output tokens -> **`~$0.00013` / call**.
  - **Full Resume Rebuild / Interview 25-Q (`gemini-2.5-flash`)**: ~3,500 input tokens + ~2,000 output tokens -> **`~$0.00605` / call**.
  - **Monthly Operating Profile (1,000 uncached Flash + 500 heavy Rebuilds + 1,000 Flash-Lite calls)**: Total Gemini usage **`~$5.02 / month`** (or **\$0/mo** within Google AI Studio Free Tier limits).
- **Starter Infrastructure Profile**:
  - Vercel Hobby Frontend: **\$0 / month**
  - MongoDB Atlas M0 (512 MB): **\$0 / month** (M2 shared ~$9/mo for larger datasets)
  - Render Backend: **\$0 / month** Free tier (512 MB RAM, sleeps on idle with ~30–50s cold start) or **\$7 / month** Starter + optional persistent disk (~$0.25/GB/mo) for always-on readiness & durable `/uploads` storage
  - Brevo Transactional Email: **\$0 / month** (300 emails/day free tier)

---

## 5. Unresolved Limitations (Explicit Boundaries)

1. **Single-Node Disk Storage (`/uploads/resumes`)**: Ephemeral container restarts without an attached persistent volume (or external S3/R2 bucket) lose raw PDF/DOCX binaries on disk while MongoDB retains `extractedText`. Horizontal multi-replica scaling requires moving files to object storage.
2. **In-Memory Locks & Rate Limiters**: `ActiveRuns` coalescing and `express-rate-limit` counters reside in single-process memory; multi-instance deployments need a shared Redis store.
3. **Ephemeral Client JWT Persistence**: Tokens stay in browser `localStorage` rather than `HttpOnly` cookies (mitigated by strict JSX escaping, `react-markdown` without `rehype-raw`, `defaultUrlTransform`, and instant server revocation via `TokenBlocklist` + `tokenVersion`).
4. **Live Provider Quotas & Deliverability**: Automated verification ran with deterministic Gemini/SMTP mocks to avoid external network flakiness and charges; pre-deploy operators must run a manual smoke verification with live credentials (`node ai-resume-backend/scripts/integrityCheck.js`).
5. **No OCR for Image-Only PDFs**: Scanned PDFs with fewer than `50` characters of embedded text are intentionally rejected (`400`) to avoid garbage AI analyses.
6. **Client Chunk Size Warning (`html2pdf.js`)**: Dynamic import isolates `html2pdf.js` (`975.75 kB` raw / `278.58 kB` gzip) away from initial route loads, though clicking PDF export downloads that lazy chunk and emits Vite's `> 800 kB` informational warning during build.
