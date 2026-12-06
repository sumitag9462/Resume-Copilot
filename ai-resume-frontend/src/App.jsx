import { lazy, Suspense } from 'react'
// =============================================================
// src/App.jsx — ROUTER CONFIGURATION
//
// Defines every URL → component mapping.
//
// Route types:
//   Public    → Anyone can visit (landing, login, register)
//   Protected → Must be logged in. ProtectedRoute redirects
//               to /login if no token exists.
//
// URL structure:
//   /               → Landing page
//   /login          → Login
//   /register       → Register
//   /dashboard      → Dashboard home      [protected]
//   /resumes        → My Resumes          [protected]
//   /analyzer       → ATS Analyzer        [protected]
//   /jd-match       → JD Match            [protected]
//   /cover-letter   → Cover Letter        [protected]
//   *               → 404 redirect to /
// =============================================================

import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import ProtectedRoute from './components/auth/ProtectedRoute'
import ScrollProgress from './components/ui/ScrollProgress'
import CommandPalette from './components/ui/CommandPalette'
import PageWrapper from './components/layout/PageWrapper'

// Public pages
const LandingPage = lazy(() => import('./pages/LandingPage'))
const LoginPage = lazy(() => import('./pages/Auth/Login'))
const RegisterPage = lazy(() => import('./pages/Auth/Register'))
const ForgotPasswordPage = lazy(() => import('./pages/Auth/ForgotPassword'))
const ResetPasswordPage = lazy(() => import('./pages/Auth/ResetPasswordPage'))
const VerifyEmailPage = lazy(() => import('./pages/Auth/VerifyEmailPage'))

// Protected pages
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const ResumesPage = lazy(() => import('./pages/ResumesPage'))
const ResumeBoostPage = lazy(() => import('./pages/ResumeBoostPage'))
const InterviewPrepPage = lazy(() => import('./pages/InterviewPrepPage'))
const AnalyzerPage = lazy(() => import('./pages/AnalyzerPage'))
const JDMatchPage = lazy(() => import('./pages/JDMatchPage'))
const CoverLetterPage = lazy(() => import('./pages/CoverLetterPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const ResumeComparisonPage = lazy(() => import('./pages/ResumeComparisonPage'))
const OutreachPage = lazy(() => import('./pages/OutreachPage'))
const CopilotPage = lazy(() => import('./pages/CopilotPage'))

const App = () => {
  const location = useLocation();
  return (
    <>
      <ScrollProgress />
      <CommandPalette />
      <Suspense fallback={<p role="status">Loading page…</p>}>
      <AnimatePresence mode="wait">
        <Routes location={location} key={location.pathname}>
          {/* ── PUBLIC ROUTES ─────────────────────────────────── */}
          <Route path="/"                 element={<PageWrapper><LandingPage /></PageWrapper>} />
          <Route path="/login"            element={<PageWrapper><LoginPage /></PageWrapper>} />
          <Route path="/register"         element={<PageWrapper><RegisterPage /></PageWrapper>} />
          <Route path="/verify-email"     element={<PageWrapper><VerifyEmailPage /></PageWrapper>} />
          <Route path="/forgot-password"  element={<PageWrapper><ForgotPasswordPage /></PageWrapper>} />
          <Route path="/reset-password/:token" element={<PageWrapper><ResetPasswordPage /></PageWrapper>} />

          {/* ── PROTECTED ROUTES ──────────────────────────────── */}
          <Route
            path="/copilot"
            element={<ProtectedRoute><PageWrapper><CopilotPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/dashboard"
            element={<ProtectedRoute><PageWrapper><DashboardPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/resumes"
            element={<ProtectedRoute><PageWrapper><ResumesPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/resume-boost"
            element={<ProtectedRoute><PageWrapper><ResumeBoostPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/interview-prep"
            element={<ProtectedRoute><PageWrapper><InterviewPrepPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/analyzer"
            element={<ProtectedRoute><PageWrapper><AnalyzerPage /></PageWrapper></ProtectedRoute>}
          />
          
          <Route
            path="/jd-match"
            element={<ProtectedRoute><PageWrapper><JDMatchPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/cover-letter"
            element={<ProtectedRoute><PageWrapper><CoverLetterPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/outreach"
            element={<ProtectedRoute><PageWrapper><OutreachPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/resume-comparison"
            element={<ProtectedRoute><PageWrapper><ResumeComparisonPage /></PageWrapper></ProtectedRoute>}
          />
          <Route
            path="/version-compare"
            element={<Navigate to="/resume-comparison" replace />}
          />
          <Route
            path="/settings"
            element={<ProtectedRoute><PageWrapper><SettingsPage /></PageWrapper></ProtectedRoute>}
          />

          {/* ── 404 FALLBACK ──────────────────────────────────── */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AnimatePresence>
      </Suspense>
    </>
  )
}

export default App