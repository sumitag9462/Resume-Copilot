# Security Report

**Date:** 6 December 2026

---

## Summary of Controls Verified

| Control Area | Implementation | Verification |
|:---|:---|:---|
| **Authentication & Session Revocation** | `protect` verifies signed access JWT (`JWT_SECRET`), rejects `purpose: 'password_reset'` on workspace routes, verifies SHA-256 hashed `TokenBlocklist`, and enforces `(decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)`. Password changes & resets bump `tokenVersion` atomically. | `app.test.js` (`Password changes follow same policy`, `tokenVersion mismatch`) |
| **Reset Token Separation & Single-Use JTI** | Forgot-password flow uses separate `JWT_RESET_SECRET` in production (`server.js` fails startup if equal to `JWT_SECRET`), `purpose: 'password_reset'`, and single-use atomic JTI consumption. | `app.test.js` (`Ordinary login JWT submitted to reset endpoint is rejected`) |
| **Email Verification Gate (`requireVerified`)** | Direct signup with unverified email returns `isVerified: false`; workspace routes (resumes, analyses, Arena, Copilot sessions, Outreach) block unverified accounts with `403 VERIFICATION_REQUIRED`. | `app.test.js` (`verified workspace policy`) |
| **OTP Cryptographic Hygiene & Fail-Closed Mail** | 6-digit OTPs hashed via SHA-256 (`email:purpose:otp`), `purpose`-bound, 5-attempt lockout, atomic consumption (`findOneAndDelete`), rate-limited (`otpLimiter`: 15/15m). `sendEmail.js` fails closed if unconfigured outside `NODE_ENV=test`; failed register delivery deletes newly inserted OTP so retry isn't blocked by cooldown. | `app.test.js` (`Email-send failure`, `concurrent correct OTP verifications`, `Expired/wrong-purpose code`) |
| **Private File Upload & Storage Isolation** | Uploads validated by MIME, extension, 5 MB limit, and PDF/DOCX magic bytes (`fileFilter` returns `400`), saved with UUID filenames under `UPLOAD_DIRECTORY` (`path.resolve` containment check). Static `/uploads` responds `403`. Files stream exclusively via `GET /api/resume/:id/file` with ownership check & `deletionPending: { $ne: true }` filter. | `app.test.js` (`A02`, `A09`, `A13`, `.txt` `400`), `qa/browser.cjs` (`private download matches fixture bytes`) |
| **Cascading Deletion & Pending-Delete Access Control** | `deleteResume` checks ownership including `deletionPending` states so cross-user deletion returns `403`, clears disk files within `UPLOAD_DIRECTORY`, cascades across all 5 dependent collections (`Analysis`, `InterviewHistory`, `ResumeBoostHistory`, `CopilotSession`, `ArenaHistory`), and supports idempotent retries + dry-run/apply reconciliation. | `app.test.js` (`real upload and interview writer`, `ownership during pending delete`) |
| **Input & Query Injection Defense** | 250 KB JSON/URL-encoded body limit (`413`), explicit `mongoose.Types.ObjectId.isValid` guards preventing CastError 500s, `isSafeString` checks rejecting object `.trim()` crashes, whitelist validation in `userController` AI/notification settings, and explicit rejection of operator/array params (`?feature[$ne]=...`) in `arenaController.getArenaHistory`. | `app.test.js` (`A29/A38`, `badFilter`/`arrayFilter` `400`) |
| **HTTP Security Headers, CORS & Redaction** | `helmet` configured; CORS allows explicit allowlisted origins only; `errorHandler.js` applies `redactSensitiveData` across error logs and responses to prevent token/credential leaks. | `app.test.js` (`A14`, `A16`) |
| **Frontend Credential Hygiene** | Removed mock hardcoded `sk_live_rc_9x8f7d6e5c4b3a2` key & fake Visa `4242` / Billing / Integrations components; synced `isVerified === true` in `AuthContext.jsx`. | Verified via source inspection and ESLint build |
| **Dependency Vulnerabilities** | `npm audit --prefix ai-resume-backend --omit=dev` and `--prefix ai-resume-frontend --omit=dev` both report `0 vulnerabilities`. | Verified post-final-edit (`found 0 vulnerabilities`) |

---

## Historical Git Artifact Disclosure (E10)

- An uploaded PDF (`uploads/resumes/6a2e91632e07f851a8b627b4-1781436773421.pdf`) was committed in historical commit `84c4e61` and removed from HEAD in `bdb71be`.
- Forensic binary comparison against `ai-resume-backend/tests/fixtures/sample.pdf` proved both files are `2,041` bytes with an identical compressed PDF page stream and identical extracted text (`798` chars — the synthetic `Jane Doe` / `jane.doe@example.com` fixture), differing only in PDF `/CreationDate` metadata and trailer `/ID` (zero real PII).
- `.gitignore` excludes `/uploads/` and `/ai-resume-backend/uploads/`, and CI (`.github/workflows/qa.yml`) fails if any runtime file under `uploads/**` or `.env` is tracked (`git ls-files` confirms only `.env.example` templates are tracked).
- **Important Notice**: Historical Git commits before `bdb71be` were **not rewritten** (`git filter-repo` / force-push was skipped intentionally per non-destructive repository rules). Before publishing or mirroring git history to untrusted remotes, operators should run `git filter-repo --invert-paths --path uploads --path ai-resume-backend/uploads` after explicit team sign-off and purge any local untracked dev artifacts if unused.
