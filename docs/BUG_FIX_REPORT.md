# Bug Fix & Engineering Remediation Report

This report documents confirmed functional, reliability, data-integrity, AI-validation, and UI/accessibility defects resolved across the December remediation (`E1`–`E15`) and the exhaustive file-by-file codebase audit sweep.

---

## 1. Summary Overview

- **Remediation baseline (`E1`–`E15`)**: Resolved across backend services, Mongoose schemas, controllers, middleware, SSE parser, and React UI routes on branch `remediation/december-review`.
- **Deep codebase audit fixes (`BF-16` – `BF-19`)**: Identified and fixed 4 additional backend validation/scoring boundary defects during the complete line-by-line controller/service sweep, plus expanded PDF empty-file and responsive mobile viewport (`320 px` / `768 px`) verification.

---

## 2. Newly Discovered Defects Fixed During Exhaustive Audit (`BF-16` – `BF-19`)

### `BF-16` (High) — `ScoringEngine.scoreOutput` accepted `NaN`, `Infinity`, and un-clamped `overallScore`
- **File**: `ai-resume-backend/services/ScoringEngine.js` (`L14–L139`)
- **Root Cause**: Checking `typeof val === 'number'` returns `true` for `NaN` and `Infinity` in JavaScript; `overallScore` bypassed `[0, 100]` clamping entirely, allowing malformed numeric provider values to poison weighted `overall` scores and Arena winner selection.
- **Fix**: Introduced a shared `finiteClamped(val)` guard requiring `typeof val === 'number' && Number.isFinite(val)` and clamping to `0..100` across `grammarScore`, `readabilityScore`, `keywordCoverage`, `matchScore`, `atsScore`, `improvedATS`, `hiringFitScore`, `professionalismScore`, `overallScore`, and `modelReportedScore`.
- **Verification**: Regression test in `ai-resume-backend/tests/remediation.test.js` verifies `NaN`, `Infinity`, `-25`, and `140` clamp cleanly and never emit `NaN` or `Infinity`.

### `BF-17` (High) — `userController.updatePassword` crashed (`500`) on non-string password payloads; `updateProfile` crashed on empty body & logged raw error objects
- **File**: `ai-resume-backend/controllers/userController.js` (`L7–L101`)
- **Root Cause**: `updatePassword` passed non-string objects (e.g., `{ $ne: null }`) into `user.matchPassword(currentPassword)` (`bcryptjs` threw `500`), `updateProfile` accessed `req.body.name` without `req.body || {}` and checked `email.length` before `.trim()`, and error catches passed raw Mongoose/Error objects to `console.error`.
- **Fix**: Added `req.body || {}` guards, `typeof currentPassword !== 'string' || typeof newPassword !== 'string'` check returning HTTP `400`, trimmed `email` length validation, and sanitized `error.message` logging skipped in `test` mode.
- **Verification**: Unit regression test in `ai-resume-backend/tests/remediation.test.js` asserts HTTP `400` (not `500`) for object `currentPassword`.

### `BF-18` (Medium) — `weakLanguageController.analyzeByResumeId` returned `500` on invalid `ObjectId` & accepted unbounded text payloads
- **File**: `ai-resume-backend/controllers/weakLanguageController.js` (`L1–L64`)
- **Root Cause**: `analyzeByResumeId` called `Resume.findOne({ _id: resumeId })` without validating `isValidObjectId(resumeId)` (causing a caught Mongoose `CastError` -> HTTP `500`), and `analyzeText` had no upper string bound (`max 50,000` chars).
- **Fix**: Imported `isSafeString` and `isValidObjectId` from `utils/validationHelper.js`, rejecting invalid IDs with HTTP `400` and capping raw text between `20` and `50,000` characters.
- **Verification**: Unit regression test in `ai-resume-backend/tests/remediation.test.js` verifies HTTP `400` on invalid `resumeId` (`'not-an-object-id'`) and `50,001`-char payloads.

### `BF-19` (Medium) — `resumeBoostController` lacked payload length/type caps on `bullet`, `role`, and `text`
- **File**: `ai-resume-backend/controllers/resumeBoostController.js` (`L1–L62`)
- **Root Cause**: `enhanceSingle` and `scanWeakLanguage` lacked `role` string-type checking and upper character bounds (`bullet` 5–1000, `text` 10–50000), allowing object injection into service prompts or oversized inputs up to the 250 KB JSON limit.
- **Fix**: Applied `isSafeString(bullet, 5, 1000)`, `role` string check (`<= 120` chars), `isSafeString(text, 10, 50000)`, and `NODE_ENV !== 'test'` error log gating.
- **Verification**: Unit regression test in `ai-resume-backend/tests/remediation.test.js` asserts HTTP `400` when `role` is an object.

### `BF-20` (Critical) — `featureContracts.inputError` crashed (`ReferenceError`) on `resume_chat` `chatHistory`
- **File**: `ai-resume-backend/services/featureContracts.js` (`L65`)
- **Root Cause**: Line 65 referenced an undefined identifier `text` (`fields({role:text,content:text})`), throwing `ReferenceError: text is not defined` (`500`) whenever `chatHistory` was supplied to `/api/arena/run`.
- **Fix**: Replaced with `fields({role:oneOf('user','assistant','model'),content:isNonEmptyText})`.
- **Verification**: Regression test in `ai-resume-backend/tests/remediation.test.js`.

### `BF-21` (High) — `groundClaims.js` corrupted technical terms and version strings (`OAuth2`, `EC2`, `S3`, `HTTP/2`, `UTF-8`, `GPT-4`)
- **File**: `ai-resume-backend/services/groundClaims.js` (`L3–L5`)
- **Root Cause**: Numeric claim matching lacked a negative lookbehind for alphanumeric/slash/dot/hyphenated identifiers when no currency prefix was present.
- **Fix**: Scoped bare quantity & range patterns with `(?<![A-Za-z0-9/_.]|[A-Za-z]-)` and `(?![A-Za-z0-9])` while preserving currency, range (`5–8%`), unit (`500 users`), and multiplier (`5x`) checks.
- **Verification**: Regression test in `ai-resume-backend/tests/remediation.test.js`.

### `BF-22` (High) — DOCX uploads without `.docx` filenames were saved/parsed as corrupted `.pdf`
- **Files**: `ai-resume-backend/middleware/uploadMiddleware.js` (`L26–L30`), `ai-resume-backend/utils/fileParser.js` (`L16–L26`)
- **Root Cause**: `uploadMiddleware` chose `.pdf`/`.docx` from `file.originalname` rather than verified `file.mimetype`, and `fileParser` allowed `.endsWith('.pdf')` on disk paths to override an explicit `fileType === 'docx'`.
- **Fix**: Derived disk extension from `file.mimetype`, and prioritized explicit `fileType` before falling back to path extensions.
- **Verification**: Unit regression test in `ai-resume-backend/tests/fileParser.test.js` (`misnamed-docx.pdf`).

### `BF-23` (High) — Express 5 empty/non-JSON POST bodies crashed controllers with `500` `TypeError`
- **Files**: `controllers/{analysisController,arenaController,authController,bulletEnhancerController,contactController,copilotController,interviewPrepController,resumeRebuildController}.js`, `routes/outreachRoutes.js`
- **Root Cause**: Direct destructuring of `req.body` throws when `req.body === undefined` in Express 5.
- **Fix**: Defaulted to `req.body || {}` consistently across endpoints and validated `typeof resumeId === 'string'` inside `analysisController.getOwnedResume`.
- **Verification**: Regression loop in `ai-resume-backend/tests/remediation.test.js` asserts `400` (never `500`).

### `BF-24` (High) — Copilot `deletionPending`, history alternation, deleted-resume send mismatch, and `updateSession` destruction bugs
- **Files**: `ai-resume-backend/controllers/copilotController.js`, `ai-resume-frontend/src/pages/CopilotPage.jsx`
- **Root Cause**:
  1. `streamChat` and `createSession`/`updateSession` did not check `deletionPending: { $ne: true }`; `updateSession` called `checkSources` -> `record.deleteOne()` after mutating `sourceResume`, risking deletion of the entire chat session if a newly selected resume disappeared mid-request.
  2. Interrupted/failed assistant replies with empty `content` left orphaned `user` messages in Gemini `startChat({ history })`, breaking strict `user`/`model` alternation.
  3. Frontend `CopilotPage` displayed `"Generic career guidance"` when `sourceResumeDeleted` was true while still transmitting the deleted `sourceResume` ID (`404`), didn't roll back optimistic `sourceResume` switches on failure, and kept unsent user messages on `createSession` failure.
- **Fix**: Enforced `deletionPending: { $ne: true }`, replaced `checkSources` wipe in `updateSession` with `sourceResume: null` rollback + `409`, normalized strictly alternating `user`/`model` history, used code-point-safe `prepareBoundedText`, guarded `!res.writableEnded`, and aligned frontend `effectiveSourceResume` and rollback behavior.
- **Verification**: Regression tests in `ai-resume-backend/tests/app.test.js`.

### `BF-25` (Medium) — Settings password change invalidated user's own active tab & `InterviewPrep` / `ResumeBoost` / `CoverLetter` / `JDMatch` / `Outreach` UI bugs
- **Files**: `controllers/userController.js`, `controllers/interviewPrepController.js`, `services/{aiHelper,interviewQuestionsService,resumeRebuildService}.js`, `pages/{Settings,ResumeBoost,CoverLetter,JDMatch,Outreach,InterviewPrep}Page.jsx`, `api/{axiosConfig,copilotApi}.js`
- **Fix**:
  - `userController.updatePassword` now returns a newly signed JWT `token` (while prior tokens remain revoked via `tokenVersion`), consumed via `loginWithToken` in `SettingsPage.jsx`.
  - `interviewPrepController` propagates `isTruncated`/`truncationNotice` and `InterviewPrepPage` renders it; `aiHelper`/`interviewQuestionsService`/`resumeRebuildService` tag provider failures with `statusCode` `502`/`503`.
  - `ResumeBoostPage` hides `readabilityScore`/`grammarScore` when omitted instead of showing `0`, and makes history log rows keyboard `<button>` elements.
  - `CoverLetterPage` and `JDMatchPage` display trimmed character counts consistently; `OutreachPage` renders the fact-review disclosure banner & `truncationNotice`; `/verify-email` added to auth redirect exclusions.
- **Verification**: `tests/app.test.js` (`PUT /api/user/password` + `interview/generate` truncation) and `qa/browser.cjs` (`settings profile update and password change`).

### `BF-26` (High) — `aiHelper.extractAndCleanJSON` failed on bracketed/braced LLM commentary around valid JSON
- **File**: `ai-resume-backend/services/aiHelper.js`
- **Root Cause**: Greedy regex `/\{[\s\S]*\}|\[[\s\S]*\]/` matched earlier `[optional]` annotations or spanned across outer `{role}` braces in prose instead of locating the valid JSON payload.
- **Fix**: Implemented markdown code-fence extraction (` ```json ... ``` `) + balanced JSON boundary scanner (`findBalancedJsonEnd`, `extractBestJsonCandidate`) that parses candidate spans while escaping raw control characters inside JSON strings.
- **Verification**: Regression test in `ai-resume-backend/tests/qaAdversarial.test.js`.

### `BF-27` (High) — `ScoringEngine.scoreOutput` crashed on null-prototype/polluted objects, lacked cycle checks, and diluted completeness with primitive arrays
- **File**: `ai-resume-backend/services/ScoringEngine.js`
- **Root Cause**: Direct `obj.hasOwnProperty(key)` fails if `hasOwnProperty` is missing or overridden; recursive traversal lacked a cycle `WeakSet` and counted primitive array indices in `totalFields`.
- **Fix**: Switched to `Object.prototype.hasOwnProperty.call`, added `WeakSet` cycle detection, and restricted array recursion to nested non-array object items.
- **Verification**: Independent mathematical oracle and hostile-object tests in `ai-resume-backend/tests/qaAdversarial.test.js`.

### `BF-28` (High) — Concurrent duplicate email `E11000` errors returned HTTP `500` in Auth & User profile updates
- **Files**: `ai-resume-backend/controllers/authController.js` (`registerUser`, `verifyEmailOtp`), `ai-resume-backend/controllers/userController.js` (`updateProfile`)
- **Root Cause**: Under simultaneous registration or profile email updates bypassing initial `User.findOne` checks, MongoDB `E11000` duplicate-key exceptions fell into generic `500` handlers.
- **Fix**: Mapped `error?.code === 11000` to HTTP `400` and gated test error logging with `NODE_ENV !== 'test'`.
- **Verification**: Concurrent signup & email collision tests in `ai-resume-backend/tests/qaAdversarial.test.js`.

### `BF-29` (High) — `bulletEnhancerController`, `weakLanguageController`, and `resumeBoostController` masked `502`/`503`/`504` AI errors as `500`
- **Files**: `ai-resume-backend/controllers/{bulletEnhancerController,weakLanguageController,resumeBoostController}.js`
- **Root Cause**: Catch blocks hardcoded `res.status(500)` instead of respecting `error.statusCode` (`503`/`504`) or JSON `SyntaxError` (`502`), exposing raw `error.message`.
- **Fix**: Propagated upstream `statusCode` (mapping `SyntaxError`/parse errors to `502`) and returned safe generic messages on `500`.
- **Verification**: Malformed JSON and simulated `503` provider failure tests in `ai-resume-backend/tests/qaAdversarial.test.js`.

### `BF-30` (Medium) — `bulletEnhancerController` lacked an upper length bound on `jobRole`
- **File**: `ai-resume-backend/controllers/bulletEnhancerController.js`
- **Root Cause**: `enhanceSingle` and `enhanceBulk` validated `typeof jobRole === 'string'` without bounding length, allowing oversized `jobRole` strings into Gemini prompts.
- **Fix**: Enforced `jobRole.length <= 120` returning HTTP `400`, aligned with `resumeBoostController.js`.
- **Verification**: Input fuzzing test in `ai-resume-backend/tests/qaAdversarial.test.js`.

---

## 3. Baseline Audit Remediation Catalog (`E1`–`E15`)

| ID | Severity | Defect / Gap Resolved | Primary Files Updated |
| --- | --- | --- | --- |
| **E1** | Critical | Incomplete cascade delete & startup reconciliation; cross-user `DELETE` race during `deletionPending` | `models/{Resume,Analysis,ArenaHistory,InterviewHistory,ResumeBoostHistory}.js`, `controllers/{resume,arena}Controller.js`, `services/resumeRetention.js`, `scripts/reconcileResumes.js`, `routes/outreachRoutes.js` |
| **E2** | Critical | Copilot multi-turn overwrite race & incomplete disconnect recovery | `controllers/copilotController.js`, `pages/CopilotPage.jsx`, `api/copilotApi.js` |
| **E3** | High | AI metric fabrication (`groundClaims` gaps on ranges/time-units/multipliers/outreach) & missing export disclosure | `services/{groundClaims,OutputValidator,outreachService,resumeRebuildService,bulletEnhancerService}.js`, `config/features.js`, `pages/{CoverLetterPage,OutreachPage}.jsx` |
| **E4** | High | 9 of 17 Arena validators accepted empty/unrelated JSON; fabricated default scores (`85/80/75/70`) | `services/{OutputValidator,featureContracts,interviewQuestionsService,weakLanguageService,outreachService,bulletEnhancerService,resumeRebuildService}.js` |
| **E5** | Medium | Placeholder `'Soon'` badges; incomplete Interview Prep & unmounted Outreach route | `pages/{InterviewPrepPage,DashboardPage}.jsx`, `App.jsx`, `components/layout/Sidebar.jsx`, `components/ui/CommandPalette.jsx` |
| **E6** | High | SSE parser dropped `{ text, done: true }` combined payloads & silently succeeded on premature EOF | `api/{readChatStream,copilotApi}.js`, `tests/stream.test.js` |
| **E7** | High | Order-insensitive paired cache keys, caching partial-error runs, query operator/array injection (`?feature[$ne]`) | `controllers/{arenaController,analysisController}.js`, `models/Analysis.js` |
| **E8** | High | Verification mail failure leaving 60s resend lockout; stale `isVerified` hydration; missing fail-closed SMTP behavior | `utils/sendEmail.js`, `controllers/authController.js`, `context/AuthContext.jsx`, `api/userApi.js`, `pages/Auth/{VerifyEmailPage,Login,Register}.jsx` |
| **E9** | High | Silent 3000/4500-char slicing & mid-surrogate UTF-16 truncation at `25000` chars | `services/{rebuildInput,resumeRebuildService,interviewQuestionsService,weakLanguageService}.js` |
| **E10** | Critical | Guarding uploads & `.env` out of Git HEAD and CI tracking | `.gitignore`, `.github/workflows/qa.yml` |
| **E11** | High | Stale JWTs after password change (`tokenVersion`), mass-assignment settings/profile updates, fake Settings cards | `middleware/authMiddleware.js`, `controllers/{authController,userController}.js`, `context/AuthContext.jsx`, `pages/SettingsPage.jsx`, `components/settings/*` |
| **E12** | Medium | Nested SVG interactive elements, hover-only action buttons, Command Palette dialog ARIA, low slate-500 contrast | `components/copilot/*`, `components/ui/CommandPalette.jsx`, `components/resume/ResumeUploadZone.jsx`, workspace pages |
| **E13** | High | `ActiveRuns` post-timeout unhandled promise rejections, non-abortable retry delays, Multer `500` on `.txt`, unredacted errors | `services/{activeRuns,ComparisonEngine}.js`, `middleware/{uploadMiddleware,errorHandler}.js`, `controllers/{interviewPrepController,resumeRebuildController}.js` |
| **E14** | Medium | Hardcoded `RightPanel` metrics & mock Settings API keys (`sk_live_rc_*`), broken ESLint unused-vars enforcement | `eslint.config.js`, `package.json`, `components/copilot/RightPanel.jsx`, `pages/{DashboardPage,SettingsPage}.jsx` |
| **E15** | High | Missing `sourceResume` persistence/switching across active Copilot sessions & deleted-resume handling | `pages/CopilotPage.jsx`, `controllers/copilotController.js`, `components/copilot/RightPanel.jsx` |

*(Detailed line-by-line E1–E15 notes remain available in `docs/remediation/ISSUE_RESOLUTION_REPORT.md`.)*
