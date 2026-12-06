// ============================================================
// controllers/analysisController.js — ANALYSIS LOGIC
//
// This controller is the bridge between:
//   Frontend API calls  →  Gemini AI service  →  MongoDB
//
// Every function follows the same pattern:
//   1. Validate input (resumeId, jobDescription, etc.)
//   2. Fetch the resume from MongoDB (to get extractedText)
//   3. Verify the resume belongs to the logged-in user (security)
//   4. Call the correct Gemini service function
//   5. Save the result to the Analysis collection
//   6. Return the saved analysis to the frontend
//
// ROUTES HANDLED:
//   POST GET /api/analysis/ats             → runATSAnalysis()
//   POST     /api/analysis/match           → matchWithJob()
//   POST     /api/analysis/cover-letter    → createCoverLetter()
//   GET      /api/analysis/history/:resumeId → getHistory()
//   GET      /api/analysis/:id             → getAnalysisById()
// ============================================================

const crypto    = require('crypto');
const mongoose  = require('mongoose');
const Analysis  = require('../models/Analysis');
const ArenaHistory = require('../models/ArenaHistory');
const Resume    = require('../models/Resume');
const {
  analyzeResume,
  matchResumeWithJob,
  generateCoverLetter,
} = require('../services/geminiService');

const hashText = (value = '') => crypto.createHash('sha256').update(String(value)).digest('hex');

// ── HELPER: fetch resume and verify ownership ────────────────
// Used by every controller to DRY up the "find + auth check" logic.
const getOwnedResume = async (resumeId, userId) => {
  if (typeof resumeId !== 'string' || !mongoose.Types.ObjectId.isValid(resumeId)) {
    const err = new Error('Invalid resumeId format');
    err.statusCode = 400;
    throw err;
  }
  const resume = await Resume.findById(resumeId);
  if (!resume || resume.deletionPending) {
    const err = new Error('Resume not found');
    err.statusCode = 404;
    throw err;
  }
  if (resume.user.toString() !== userId.toString()) {
    const err = new Error('Not authorized to access this resume');
    err.statusCode = 403;
    throw err;
  }
  if (!resume.extractedText || resume.extractedText.trim().length === 0) {
    const err = new Error('Resume text could not be extracted. Please re-upload your resume.');
    err.statusCode = 400;
    throw err;
  }
  return resume;
};

// ── HELPER: validate AI response shape before persisting ──────
// generateAndParse only checks that the response is parseable JSON, not that
// it matches the expected schema. This prevents undefined/wrong-typed data
// from being silently written to Mongo if Gemini omits a required field.
const assertShape = (obj, requiredKeys) => {
  const missing = requiredKeys.filter(k => obj[k] === undefined);
  if (missing.length > 0) {
    const err = new Error(`AI response missing expected fields: ${missing.join(', ')}`);
    err.statusCode = 502;
    throw err;
  }
};

const findCachedAnalysis = async (query, resumeText) => {
  const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const resumeHash = hashText(resumeText);
  return Analysis.findOne({
    ...query,
    createdAt: { $gte: last24h },
    $or: [{ resumeHash }, { resumeHash: { $exists: false } }]
  }).sort({ createdAt: -1 });
};


// ─────────────────────────────────────────────────────────────
// @desc    Run ATS analysis on a resume
// @route   POST /api/analysis/ats
// @access  Private
// body:    { resumeId }
// ─────────────────────────────────────────────────────────────
const runATSAnalysis = async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const resumeId = body.resumeId || req.params.id;

    if (!resumeId) {
      return res.status(400).json({ success: false, message: 'resumeId is required' });
    }

    // Fetch resume and check ownership
    const resume = await getOwnedResume(resumeId, req.user._id);

    const cachedAnalysis = await findCachedAnalysis({
      resume: resume._id,
      user: req.user._id,
      type: 'ats_analysis'
    }, resume.extractedText);

    if (cachedAnalysis && !body.forceRefresh) {
      return res.status(200).json({
        success: true,
        message: 'Using cached ATS analysis',
        analysis: { ...cachedAnalysis.toObject(), cached: true }
      });
    }

    // Call Gemini AI — this is the slow step (10-20 seconds)
    const aiResult = await analyzeResume(resume.extractedText);

    // Validate AI response shape before persisting
    assertShape(aiResult, ['atsScore', 'overallScore']);

    // Save analysis to MongoDB
    const analysis = await Analysis.create({
      resume:          resume._id,
      user:            req.user._id,
      type:            'ats_analysis',
      resumeHash:      hashText(resume.extractedText),
      atsScore:        aiResult.atsScore,
      overallScore:    aiResult.overallScore,
      missingKeywords: aiResult.missingKeywords || [],
      suggestions:     aiResult.suggestions     || [],
      grammarIssues:   aiResult.grammarIssues   || [],
      sectionFeedback: aiResult.sectionFeedback || {},
      strengths:       aiResult.strengths       || [],
      weaknesses:      aiResult.weaknesses      || [],
    });
    await require('../services/resumeRetention').checkSources(analysis, [resume._id], req.user._id);

    res.status(201).json({
      success:  true,
      message:  'ATS analysis complete',
      analysis,
    });

  } catch (error) {
    next(error);
  }
};


// ─────────────────────────────────────────────────────────────
// @desc    Match resume against a job description
// @route   POST /api/analysis/match
// @access  Private
// body:    { resumeId, jobDescription }
// ─────────────────────────────────────────────────────────────
const matchWithJob = async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { resumeId, jobDescription } = body;

    if (!resumeId || !jobDescription || typeof jobDescription !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'resumeId and a valid string jobDescription are required',
      });
    }

    if (jobDescription.trim().length < 50) {
      return res.status(400).json({
        success: false,
        message: 'Job description is too short. Please paste the full JD.',
      });
    }

    const resume = await getOwnedResume(resumeId, req.user._id);
    const normalizedJD = jobDescription.trim();

    const cachedAnalysis = await findCachedAnalysis({
      resume: resume._id,
      user: req.user._id,
      type: 'jd_match',
      jobDescription: normalizedJD,  // query with trimmed text
    }, resume.extractedText);

    if (cachedAnalysis && !body.forceRefresh) {
      return res.status(200).json({
        success: true,
        message: 'Using cached JD match analysis',
        analysis: { ...cachedAnalysis.toObject(), cached: true }
      });
    }

    // Call Gemini AI
    const aiResult = await matchResumeWithJob(resume.extractedText, normalizedJD);

    // Validate AI response shape before persisting
    assertShape(aiResult, ['matchScore', 'skillCoverage', 'keywordCoverage', 'verdict']);

    // Save to MongoDB — persist all AI fields directly (including verdict/summary)
    // so cached and fresh responses return the identical shape.
    const analysis = await Analysis.create({
      resume:          resume._id,
      user:            req.user._id,
      type:            'jd_match',
      resumeHash:      hashText(resume.extractedText),
      jobDescription:  normalizedJD,   // save trimmed text to match cache key
      matchScore:      aiResult.matchScore,
      skillCoverage:   aiResult.skillCoverage,
      keywordCoverage: aiResult.keywordCoverage,
      matchedSkills:   aiResult.matchedSkills   || [],
      missingSkills:   aiResult.missingSkills   || [],
      recommendations: aiResult.recommendations || [],
      verdict:         aiResult.verdict,
      summary:         aiResult.summary,
    });
    await require('../services/resumeRetention').checkSources(analysis, [resume._id], req.user._id);

    res.status(201).json({
      success:  true,
      message:  'JD match analysis complete',
      analysis: analysis.toObject(),
    });

  } catch (error) {
    next(error);
  }
};


// ─────────────────────────────────────────────────────────────
// @desc    Generate a cover letter
// @route   POST /api/analysis/cover-letter
// @access  Private
// body:    { resumeId, companyName, jobDescription, style }
// ─────────────────────────────────────────────────────────────
const createCoverLetter = async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const {
      resumeId,
      companyName,
      jobDescription,
      style = 'professional',
    } = body;

    if (!resumeId || typeof companyName !== 'string' || typeof jobDescription !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'resumeId, companyName, and jobDescription are required',
      });
    }

    const validStyles = ['professional', 'formal', 'startup', 'creative'];
    if (!validStyles.includes(style)) {
      return res.status(400).json({
        success: false,
        message: `style must be one of: ${validStyles.join(', ')}`,
      });
    }

    const normalizedJD = jobDescription.trim();
    const normalizedCompany = companyName.trim();

    if (!normalizedCompany || normalizedCompany.length > 120) {
      return res.status(400).json({
        success: false,
        message: 'companyName must be between 1 and 120 characters',
      });
    }

    if (normalizedJD.length < 20) {
      return res.status(400).json({
        success: false,
        message: 'Job description is too short. Please provide at least 20 characters.',
      });
    }

    const resume = await getOwnedResume(resumeId, req.user._id);

    const cachedAnalysis = await findCachedAnalysis({
      resume: resume._id,
      user: req.user._id,
      type: 'cover_letter',
      companyName: normalizedCompany,  // use trimmed value as cache key
      jobDescription: normalizedJD,
      style,
    }, resume.extractedText);

    if (cachedAnalysis && !body.forceRefresh) {
      return res.status(200).json({
        success: true,
        message: 'Using cached cover letter',
        analysis: { ...cachedAnalysis.toObject(), cached: true }
      });
    }

    // Call Gemini AI
    const aiResult = await generateCoverLetter(
      resume.extractedText,
      normalizedCompany,
      normalizedJD,
      style
    );

    // Validate AI response shape before persisting
    assertShape(aiResult, ['coverLetter']);

    // Save to MongoDB — persist all AI fields directly so cached and fresh
    // responses return the identical shape.
    const analysis = await Analysis.create({
      resume:             resume._id,
      user:               req.user._id,
      type:               'cover_letter',
      resumeHash:         hashText(resume.extractedText),
      companyName:        normalizedCompany,  // save trimmed value to match cache key
      jobDescription:     normalizedJD,       // save trimmed value to match cache key
      style:              style,
      coverLetterContent: aiResult.coverLetter,
      wordCount:          aiResult.wordCount,
      keyHighlights:      aiResult.keyHighlights || [],
    });
    await require('../services/resumeRetention').checkSources(analysis, [resume._id], req.user._id);

    res.status(201).json({
      success:  true,
      message:  'Cover letter generated successfully',
      analysis: analysis.toObject(),
    });

  } catch (error) {
    next(error);
  }
};


// ─────────────────────────────────────────────────────────────
// @desc    Get all analysis history for a resume
// @route   GET /api/analysis/history/:resumeId
// @access  Private
// ─────────────────────────────────────────────────────────────
const getHistory = async (req, res, next) => {
  try {
    const { resumeId } = req.params;

    // Confirm the resume belongs to this user before returning history
    await getOwnedResume(resumeId, req.user._id);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const total = await Analysis.countDocuments({ resume: resumeId, user: req.user._id });
    const analyses = await Analysis.find({
      resume: resumeId,
      user:   req.user._id,
    })
      // Exclude the large coverLetterContent and jobDescription from list view (A28)
      .select('-coverLetterContent -jobDescription')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      success:  true,
      count:    analyses.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      analyses,
    });

  } catch (error) {
    next(error);
  }
};


// ─────────────────────────────────────────────────────────────
// @desc    Get a single analysis by ID
// @route   GET /api/analysis/:id
// @access  Private
// ─────────────────────────────────────────────────────────────
const getAnalysisById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid analysis ID' });
    }
    const analysis = await Analysis.findById(req.params.id);

    if (!analysis) {
      return res.status(404).json({ success: false, message: 'Analysis not found' });
    }

    // Security check
    if (analysis.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    res.status(200).json({ success: true, analysis });

  } catch (error) {
    next(error);
  }
};


// ─────────────────────────────────────────────────────────────
// @desc    Get dashboard statistics for user
// @route   GET /api/analysis/dashboard/stats
// @access  Private
// ─────────────────────────────────────────────────────────────
const getDashboardStats = async (req, res, next) => {
  try {
    const userId = req.user._id;

    const totalResumes = await Resume.countDocuments({ user: userId, deletionPending: { $ne: true } });

    // Find highest ATS score from ArenaHistory AND legacy Analysis records (A30)
    const [arenaMax, legacyMax] = await Promise.all([
      ArenaHistory.aggregate([{ $match: { userId, feature: 'ats_analysis' } }, { $unwind: '$results' },
        { $group: { _id: null, best: { $max: '$results.scores.ats' } } }]),
      Analysis.aggregate([{ $match: { user: userId, type: 'ats_analysis' } },
        { $group: { _id: null, best: { $max: { $ifNull: ['$atsScore', '$overallScore'] } } } }])
    ]);
    const maxScore = Math.max(arenaMax[0]?.best || 0, legacyMax[0]?.best || 0);

    // Calculate a dynamic Profile Strength based on max ATS score + resume count
    const profileStrength = totalResumes > 0 
      ? Math.min(100, Math.round((maxScore * 0.8) + (totalResumes * 5)))
      : 0;

    const arenaCoverLetters = await ArenaHistory.countDocuments({ userId, feature: 'cover_letter' });
    const legacyCoverLetters = await Analysis.countDocuments({ user: userId, type: 'cover_letter' });
    const totalCoverLetters = arenaCoverLetters + legacyCoverLetters;

    // Fetch the 5 most recent activities from ArenaHistory
    const recentActivityRaw = await ArenaHistory.find({ userId }).select('feature winner results.model results.scores.ats results.output.matchScore input.companyName input.role input.targetRole createdAt')
      .sort({ createdAt: -1 })
      .limit(5);

    // Format activity for the frontend
    const recentActivity = recentActivityRaw.map(activity => {
      let title = 'Activity';
      let desc = '';
      let icon = 'ScanText';
      let color = 'text-accent-teal';
      
      const winnerModel = activity.winner || activity.results[0]?.model;
      const winnerResult = activity.results.find(r => r.model === winnerModel) || activity.results[0];

      if (activity.feature === 'ats_analysis') {
        title = 'ATS Analysis Complete';
        desc = `Resume scored ${winnerResult?.scores?.ats || 0}%`;
        icon = 'ScanText';
        color = 'text-accent-teal';
      } else if (activity.feature === 'jd_match') {
        title = 'JD Match Complete';
        desc = `Matched with score ${winnerResult?.output?.matchScore || 0}%`;
        icon = 'Briefcase';
        color = 'text-warning';
      } else if (activity.feature === 'cover_letter') {
        title = 'Cover Letter Generated';
        desc = `Tailored for ${activity.input?.targetRole || activity.input?.role || 'role'} at ${activity.input?.companyName || 'company'}`;
        icon = 'FileText';
        color = 'text-accent-violet';
      } else if (activity.feature === 'outreach') {
        title = 'Cold Outreach Drafted';
        desc = `Message for ${activity.input?.targetRole || activity.input?.role || 'role'} at ${activity.input?.companyName || 'company'}`;
        icon = 'Send';
        color = 'text-blue-400';
      } else if (activity.feature === 'interview_prep') {
        title = 'Interview Prep Session';
        desc = `Prepared for ${activity.input?.targetRole || 'role'} role`;
        icon = 'BrainCircuit';
        color = 'text-accent-violet';
      }

      return {
        id: activity._id,
        type: activity.feature,
        title,
        desc,
        time: activity.createdAt,
        icon,
        color
      };
    });

    // Score Trend Graph: Fetch the newest 5 scores and reverse for chronological display (A30)
    const recentScoresRaw = await ArenaHistory.find({ userId, feature: 'ats_analysis' })
      .sort({ createdAt: -1 })
      .select('results.scores.ats results.model winner createdAt').limit(5).lean();

    let chronologicalScores = recentScoresRaw.reverse();

    // Fallback to legacy Analysis records if ArenaHistory has fewer records
    if (!chronologicalScores.length) {
      const legacyRecent = (await Analysis.find({ user: userId, type: 'ats_analysis' })
        .select('atsScore overallScore').sort({ createdAt: -1 }).limit(5).lean()).reverse();
      chronologicalScores = legacyRecent.map(r => ({
        results: [{ scores: { ats: r.atsScore || r.overallScore || 0 } }]
      }));
    }

    const scoreTrend = chronologicalScores.map((run, index) => {
      const winnerModel = run.winner || run.results[0]?.model;
      const winnerResult = run.results?.find(r => r.model === winnerModel) || run.results?.[0];
      return {
        label: `Scan ${index + 1}`,
        score: winnerResult?.scores?.ats || 0
      };
    });

    res.status(200).json({
      success: true,
      stats: {
        atsScore: maxScore,
        profileStrength,
        totalResumes,
        totalCoverLetters,
        recentActivity,
        scoreTrend
      }
    });

  } catch (error) {
    next(error);
  }
};


module.exports = {
  runATSAnalysis,
  matchWithJob,
  createCoverLetter,
  getHistory,
  getAnalysisById,
  getDashboardStats,
};