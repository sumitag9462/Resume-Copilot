# Final Engineering Report

**Project:** Resume Copilot (`resume-analyzer`)  
**Branch:** `remediation/december-review`  
**Date:** 6 December 2026

---

## 1. Executive Summary

Resume Copilot has undergone comprehensive remediation across authentication, privacy and cascading data deletion, factual claim grounding, 17-feature schema contracts, concurrency safety, streaming reliability, frontend accessibility, and automated QA gates.

- **All `15` baseline audit findings (`E1`–`E15`)** were independently inspected, fixed across remaining edge cases, and paired with automated regressions.
- **Verification Summary (Updated Through Final Acceptance Audit):**
  - Backend Jest + Supertest suite: **6/6 suites, 202/202 tests passed**.
  - Frontend SSE & XSS test suite (`node --test`): **9/9 tests passed**.
  - Frontend ESLint (`--max-warnings 0` with `no-unused-vars` active): **0 errors, 0 warnings**.
  - Frontend production Vite build: **Succeeded cleanly** (`html2pdf` lazy chunk `975.75 kB` >800 kB notice).
  - Playwright E2E + multi-tab concurrency + WCAG 2.1 AA `axe-core` audit: **18/18 journeys passed** (`0` violations across all 7 tested workspace routes; `0` violations across 9 additional public/auth/feature routes in independent probe).
  - Ephemeral benchmark (`qa/benchmark.cjs` on `GET /api/analysis/dashboard/stats`): **0 errors across 100 samples @ concurrency 5 over 250 rows (`889.91 req/s`, `p50: 4.87 ms`, `p95: 7.16 ms`)**.
  - `npm audit --omit=dev` (backend & frontend): **`0 vulnerabilities`**.

---

## 2. Verification Scope & Honest Boundaries

1. **Deterministic AI Provider Mocking in CI/Local QA**: All automated backend/E2E runs mock Google Gemini responses via deterministic fixtures (`tests/app.test.js`, `qa/browser.cjs`) so tests run offline without external credentials or cost. Live Gemini output quality still depends on external Google API availability and latency.
2. **Factual Validation vs. Factual Verification**: `groundClaims.js` deterministically catches and replaces ungrounded numerical metrics (`%`, currencies, scales, time units, counts, multipliers) using the provided source document, and prompts confirm attribution with the user before export. No regex/deterministic post-check can verify unstated qualitative truth against external reality.
3. **Single-Process In-Flight Coalescing (`ActiveRuns`)**: Request deduplication operates in-memory per Node process. Scaling horizontally behind a multi-instance load balancer would require migrating `ActiveRuns` coalescing to a shared store (e.g. Redis lease).
4. **Historical Git Commit `84c4e61`**: Removed from HEAD in `bdb71be` and guarded by `.gitignore` + CI upload tracking check. Forensic comparison proved `84c4e61`'s PDF (`uploads/resumes/6a2e91632e07f851a8b627b4-1781436773421.pdf`) has an identical compressed content stream and extracted text (`798` chars, synthetic `Jane Doe` / `jane.doe@example.com` fixture) to `ai-resume-backend/tests/fixtures/sample.pdf`, differing only in `/CreationDate` and trailer `/ID` — containing no personal PII. Git history rewrite (`git filter-repo`) was not executed without explicit authorization.

---

## 3. Operational Runbooks

### Retention & Cascade Deletion Policy
- Active résumés are stored under `UPLOAD_DIRECTORY` (default `ai-resume-backend/uploads/resumes`) and indexed by owner `user`.
- `DELETE /api/resume/:id` marks `deletionPending: true` first (blocking concurrent/late reads and allowing ownership checks via `{ _id, user }` even while pending), deletes the disk file within `UPLOAD_DIRECTORY`, cascades deletions across `Analysis`, `InterviewHistory`, `ResumeBoostHistory`, `CopilotSession`, and `ArenaHistory`, and then deletes the `Resume` document.
- Late asynchronous writers (`arenaController`, `analysisController`, `interviewPrepController`, `resumeRebuildController`) run `resumeRetention.checkSources(...)` post-insert and roll back with `409 Conflict` if source résumés disappeared mid-generation.

### Database Migration & Reconciliation (`reconcileResumes.js`)
1. **Inspect Safely (Dry-Run):**
   ```bash
   node ai-resume-backend/scripts/reconcileResumes.js
   ```
   Outputs JSON counts (`pendingResumes`, `interviewLinked`, `interviewOrphaned`, `interviewAmbiguous`, `rebuildAmbiguous`, `orphanedAnalyses`, `orphanedArenaRuns`, `ambiguousIds`). Read-only.
2. **Apply Idempotent Cleanup:**
   ```bash
   node ai-resume-backend/scripts/reconcileResumes.js --apply
   ```
   Links legacy `InterviewHistory` rows whose text field holds a valid owned `Resume` ObjectId, cleans confirmed orphans and stuck `deletionPending: true` deletions, and **preserves** ambiguous legacy records (reporting their IDs for manual operator review).
3. **Rollback Strategy:** Back up MongoDB collections (`mongodump`) before running `--apply`; schema additions (`sourceResumes`, `resumeHash`, `deletionPending`, `tokenVersion`) are strictly additive and backwards-compatible with existing documents.

### Deployment & Health Monitoring Checklist
- Set `NODE_ENV=production`, distinct `JWT_SECRET` and `JWT_RESET_SECRET`, production `MONGO_URI`, `CLIENT_URL`, `GEMINI_API_KEY`, and mail delivery credentials (`BREVO_API_KEY` + `EMAIL_FROM`, or SMTP `EMAIL_USER` + `EMAIL_PASS`).
- Verify startup order (`server.js` awaits `connectDB()` before binding HTTP port) and configure graceful shutdown drain on `SIGTERM`/`SIGINT`.
- Monitor `/api/health` (database connection & AI key presence) and `/api/readiness` (`200` only when MongoDB `readyState === 1`, else `503`).

### Troubleshooting Quick Reference
- **Verification emails failing (`502`)**: Confirm `BREVO_API_KEY`/`EMAIL_FROM` or `EMAIL_USER`/`EMAIL_PASS`; outside `NODE_ENV=test`, delivery fails closed rather than printing OTPs. Failed registration email sends delete the fresh OTP so users can immediately visit `/verify-email` to resend.
- **`409 Conflict` during generation**: The source résumé was deleted while generation was in flight; select an active résumé and retry.
- **Session invalidated (`401`)**: Expected when password was updated (`tokenVersion` mismatch) or token expired; user must re-authenticate.
