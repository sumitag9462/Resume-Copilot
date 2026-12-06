# Feature Verification Matrix

**Date:** 6 December 2026

> [!IMPORTANT]
> Status distinguishes between **automated tests with mocked/synthetic provider responses**, **live browser workflows using isolated synthetic backend/DB**, and **untested live external Gemini/Brevo API calls**.

---

## 1. All 17 Registered AI Features (`ai-resume-backend/config/features.js`)

| # | Feature Key | Route / Entrypoint | Schema & Normalization (`OutputValidator`) | Claim Grounding / Calibration | Automated Verification |
|:---|:---|:---|:---|:---|:---|
| 1 | `ats_analysis` | `/api/arena/run`, `/api/analysis/ats` | Clamped `[0..100]` scores, non-empty `suggestions`, sanitized `sectionFeedback` & lists | Honest linear-text extraction note | `app.test.js`, `remediation.test.js`, `outputValidator.test.js`, `qa/browser.cjs` |
| 2 | `jd_match` | `/api/arena/run`, `/api/analysis/match` | Clamped `matchScore` & optional coverages, normalized 4-level `verdict`, `summary` | — | `app.test.js`, `remediation.test.js`, `outputValidator.test.js`, `qa/browser.cjs` |
| 3 | `resume_boost` | `/api/arena/run`, `/api/resume/enhance`, `/api/bullets/enhance*` | Non-empty `enhanced`, optional clamped scores (no fake defaults) | `groundClaims` + `requiresFactReview` + UI confirmation | `app.test.js`, `remediation.test.js`, `outputValidator.test.js`, `qa/browser.cjs` |
| 4 | `resume_rebuilder` | `/api/arena/run`, `/api/resume/rebuild` | `improvedResume` (>50 chars), validated `changes`, optional scores | `groundClaims` + `25,000`-char Unicode code-point truncation disclosure | `app.test.js`, `remediation.test.js`, `qa/browser.cjs` |
| 5 | `interview_prep` | `/api/arena/run`, `/api/interview/generate`, `/api/interview/regenerate` | Non-empty typed `questions` (`question`, `expectedAnswer`), preserves `followup`/`followUpQuestion`, `tips`, `keywords`, optional `matchPercentage` | Optional clamped estimate (no fake `75`) | `app.test.js`, `remediation.test.js`, `qa/browser.cjs` (incl. regenerate & reload) |
| 6 | `cover_letter` | `/api/arena/run`, `/api/analysis/cover-letter` | Substantial `coverLetter` (>50 chars), recomputed `wordCount` | `groundClaims` + `requiresFactReview` + copy confirmation | `app.test.js`, `remediation.test.js`, `qa/browser.cjs` |
| 7 | `outreach` | `/api/arena/run`, `/api/outreach/generate` | Non-empty `emailSubject`, `emailBody`, bounded `linkedinMessage` (`<=500`), UI at `/outreach` | `groundClaims` on subject/body/LinkedIn + `requiresFactReview` + copy confirmation | `app.test.js`, `remediation.test.js`, `qa/browser.cjs` |
| 8 | `resume_chat` | `/api/arena/run` | `response`, `contextUsed`, `suggestedFollowUps` | — | `remediation.test.js` (`OutputValidator` contract pass & reject) |
| 9 | `resume_comparison` | `/api/arena/run`, `/resume-comparison` | Enum `winner`, 5 structured comparison strings | Ordered A/B hash cache key | `remediation.test.js`, `qa/browser.cjs` |
| 10 | `version_compare` | `/api/arena/run` | Clamped 5 `[0..100]` scores + `explanation` (backend `/resume-comparison` UI) | — | `remediation.test.js` (`OutputValidator` contract) |
| 11 | `career_mentor` | `/api/arena/run` | `careerAdvice`, `mentorOpinion`, 3 validated lists | — | `remediation.test.js` (`OutputValidator` contract) |
| 12 | `roadmap_generator` | `/api/arena/run` | `title`, `duration`, `difficulty` enum, nested `steps` | — | `remediation.test.js` (`OutputValidator` contract) |
| 13 | `project_analyzer` | `/api/arena/run` | 3 critique fields, `[1..10]` integer ratings, `suggestions` | — | `remediation.test.js` (`OutputValidator` bounds & valid case) |
| 14 | `portfolio_analyzer` | `/api/arena/run` | 5 clamped `[0..100]` ratings + `detailedCritique` | — | `remediation.test.js` (`OutputValidator` contract) |
| 15 | `recruiter_simulator` | `/api/arena/run` | `decision` enum (`Hire`/`Strong Hire`/`Maybe`/`Reject`), `reasons`, `criticalFeedback`, `[0..100]` `hiringFitScore` | — | `remediation.test.js` (`OutputValidator` enum & valid case) |
| 16 | `placement_predictor` | `/api/arena/run` | Non-empty `predictions` (`company`, `probability`, `confidence`, `explanation`) | Injects `isIllustrativeGuidance: true` + disclaimer | `remediation.test.js`, `outputValidator.test.js` |
| 17 | `salary_estimator` | `/api/arena/run` | Bounded `salaryRange` (`0 <= min <= median <= max`, 3-letter `currency`), `marketDemand` enum, `factors` | Injects `isIllustrativeGuidance: true` + disclaimer | `remediation.test.js`, `outputValidator.test.js` |

---

## 2. Core Platform & Security Workflows

| Workflow | Status | Verification Method | Limitations / Environment Notes |
|:---|:---|:---|:---|
| Registration & OTP Verification | Implemented & Verified | `app.test.js`, `qa/browser.cjs` | Real SMTP/Brevo email delivery requires runtime `BREVO_API_KEY` or `EMAIL_USER`/`EMAIL_PASS` |
| Google OAuth Login | Implemented & Partial Test | `app.test.js` (mocked `OAuth2Client`) | Live Google OAuth popup requires real `GOOGLE_CLIENT_ID` & `VITE_GOOGLE_CLIENT_ID` |
| Password Reset & Revocation | Implemented & Verified | `app.test.js`, `qa/browser.cjs` | Full flow tested end-to-end with synthetic OTP capture |
| Resume Upload / Parse / Download | Implemented & Verified | `fileParser.test.js`, `app.test.js`, `qa/browser.cjs` | Unmocked `pdf-parse` + `mammoth` binary parsing verified on `.pdf` & `.docx` fixtures |
| Cascade Deletion & Reconcile | Implemented & Verified | `app.test.js`, `qa/browser.cjs` | Tested simulated `deleteMany` failure, retry recovery, dry-run/apply `reconcile`, and `403` cross-user guard |
| Streaming AI Copilot & Concurrent Tabs | Implemented & Verified | `stream.test.js`, `app.test.js`, `qa/browser.cjs` | Multi-tab concurrent appends verified end-to-end with synthetic Gemini streams |
| Workspace Accessibility (`WCAG 2.1 AA`) | Implemented & Verified | `qa/browser.cjs` (`axe-core`) | `0` violations across `/dashboard`, `/resumes`, `/copilot`, `/analyzer`, `/interview-prep`, `/outreach`, `/settings` |
| Legacy Unmounted Pages (`BuilderPage`, `VersionComparePage`) | Retained on Disk (Redirected / Unmounted) | ESLint clean (`npm run lint`) | `/version-compare` redirects to `/resume-comparison`; `OutreachPage` mounted at `/outreach` |
