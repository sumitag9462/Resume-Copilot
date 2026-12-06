# Performance Report

**Date:** 6 December 2026

---

## 1. API Benchmark (`node qa/benchmark.cjs`)

Measured against an isolated `mongodb-memory-server` instance seeded with `250` `ArenaHistory` rows (`2 KB` payload per row), querying `GET /api/analysis/dashboard/stats`:

- **Samples:** `100` requests (`20` rounds × concurrency `5`, plus `5` warmup calls)
- **Errors:** `0`
- **p50 Latency:** `5.04 ms`
- **p95 Latency:** `7.36 ms`
- **p99 Latency:** `8.77 ms`
- **Throughput:** `896.04 req/s`
- **Process RSS:** `123,778,944` bytes start -> `161,794,528` bytes end (`~36.26 MiB` delta under full Mongoose +Express load)

---

## 2. Database Indexing & Query Optimization

Compound indexes declared across Mongoose schemas to avoid collection scans during history, cache lookup, dashboard stats, and cascading deletes:

- **`Resume` (`models/Resume.js`)**: `{ user: 1, deletionPending: 1, createdAt: -1 }`, plus query middleware scoping `find*` and `countDocuments` to `deletionPending: { $ne: true }`.
- **`Analysis` (`models/Analysis.js`)**: `{ user: 1, type: 1, createdAt: -1 }`, `{ user: 1, resume: 1 }`.
- **`ArenaHistory` (`models/ArenaHistory.js`)**: `{ userId: 1, cacheKey: 1, createdAt: -1 }`, `{ userId: 1, createdAt: -1 }`, `{ userId: 1, sourceResumes: 1 }`, `{ userId: 1, 'input.resumeId': 1 }`, `{ userId: 1, 'input.resumeIdA': 1 }`, `{ userId: 1, 'input.resumeIdB': 1 }`.
- **`InterviewHistory` (`models/InterviewHistory.js`)**: `{ userId: 1, createdAt: -1 }`, `{ userId: 1, sourceResume: 1 }`, `{ userId: 1, resume: 1 }`.
- **`ResumeBoostHistory` (`models/ResumeBoostHistory.js`)**: `{ userId: 1, createdAt: -1 }`, `{ userId: 1, sourceResume: 1 }`.
- **`TokenBlocklist` & `ContactQuery`**: Automated MongoDB TTL indexes expiring obsolete records.
- **Field Projections**: History endpoints project out large extracted resume texts (`-input.resumeText -input.resumeTextA -input.resumeTextB`, `-resume`, `-originalResume`, `-coverLetterContent -jobDescription`), and `getDashboardStats` projects minimal trend/activity fields (`feature`, `winner`, `results.model`, `results.scores.ats`, `results.output.matchScore`, `input.companyName`, `input.role`, `input.targetRole`, `createdAt`).

---

## 3. Caching, Coalescing & Payload Bounds

- **In-Flight Request Coalescing (`ActiveRuns`)**: Concurrent identical Arena runs per `userId:cacheKey` share a single provider promise (`maxEntries = 64`, `90000 ms` deadline, `AbortController` propagation, and `sleepWithSignal` abortable retries).
- **Deterministic SHA-256 Caching (`arenaController.js`, `analysisController.js`)**: `computeCacheKey` hashes document text, recursively sorted nested inputs, resolved `autoModel`, and prompt digest across a 24h TTL (`Analysis` additionally tracks `resumeHash` + 24h TTL); partial error runs are excluded from Arena cache hits.
- **Unicode-Safe Truncation (`rebuildInput.js`)**: Caps inputs cleanly at `25000` Unicode scalar code points (with explicit `isTruncated` + `truncationNotice`), replacing inconsistent silent `3000`/`4500`-char slices.

---

## 4. Production Frontend Bundle Breakdown (`npm run build`)

Built in `3.10 s` using route-level `React.lazy` splitting and Vite `manualChunks`:

| Chunk | Uncompressed Size | Gzip Size | Notes |
|:---|:---|:---|:---|
| `index.html` | `1.67 kB` | `0.75 kB` | Shell HTML |
| `index-*.css` | `127.62 kB` | `19.45 kB` | Tailwind utility stylesheet |
| Entry `index-*.js` (2 chunks) | `96.10 kB` + `118.00 kB` | `35.31 kB` + `36.22 kB` | Core app bootstrap & router |
| `vendor-react-*.js` | `180.94 kB` | `59.67 kB` | `react`, `react-dom`, `react-router-dom` |
| `vendor-ui-*.js` | `197.41 kB` | `70.32 kB` | `framer-motion`, `lucide-react`, `recharts`, `gsap` |
| Route Lazy Chunks | `3.05 kB` – `37.70 kB` | `1.34 kB` – `11.09 kB` | Per-page bundles loaded on navigation (`CopilotPage`: `37.70 kB`, `SettingsPage`: `22.79 kB`, `DashboardPage`: `16.41 kB`) |
| `html2pdf-*.js` (lazy export) | `975.75 kB` | `278.58 kB` | Loaded dynamically only on PDF resume export (`> 800 kB` Vite size notice expected) |
