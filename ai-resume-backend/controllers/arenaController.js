// controllers/arenaController.js — UNIFIED ARENA CONTROLLER
//
// Manages the pipeline of fetching resume text, caching checks, model execution,
// scoring engine ratings, and DB logging for all 16 AI features.

const crypto = require("crypto");
const mongoose = require("mongoose");
const ArenaHistory = require("../models/ArenaHistory");
const Resume = require("../models/Resume");
const { FEATURES } = require("../config/features");
const { MODELS } = require("../config/models");
const { executeArenaRun } = require("../services/ComparisonEngine");
const { validateInputs } = require("../services/ValidationEngine");
const { isSafeString } = require("../utils/validationHelper");

// Active in-flight execution promises for request coalescing / deduplication (A20)
const ActiveRuns = require('../services/activeRuns');
const inFlightRuns = new ActiveRuns();

const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((acc, k) => {
      acc[k] = canonicalize(value[k]);
      return acc;
    }, {});
  }
  return value;
};

/**
 * Deterministic cache key generator (A27)
 */
const computeCacheKey = (feature, inputs = {}, model = "auto", compareMode = false) => {
  const normalizedInputs = {};
  const keys = Object.keys(inputs || {}).sort();
  for (const k of keys) {
    if (k !== 'resumeText' && k !== 'resumeTextA' && k !== 'resumeTextB') {
      normalizedInputs[k] = canonicalize(inputs[k]);
    }
  }
  for (const key of ['resumeText', 'resumeTextA', 'resumeTextB']) {
    if (typeof inputs[key] === 'string') {
      normalizedInputs[key + 'Hash'] = crypto.createHash('sha256').update(inputs[key]).digest('hex');
    }
  }
  const featConfig = FEATURES[feature];
  const resolvedModel = model === 'auto' ? (featConfig?.autoModel || model) : model;
  const promptHash = typeof featConfig?.buildPrompt === 'function'
    ? crypto.createHash('sha256').update(featConfig.buildPrompt(inputs || {})).digest('hex')
    : null;

  const payload = JSON.stringify({
    promptVersion: 4,
    schemaVersion: 4,
    modelConfig: MODELS,
    feature,
    model,
    resolvedModel,
    promptHash,
    compareMode: Boolean(compareMode),
    inputs: normalizedInputs
  });

  return crypto.createHash("sha256").update(payload).digest("hex");
};

/**
 * Helper to retrieve a resume and assert user ownership.
 */
const resolveResumeText = async (resumeId, userId) => {
  if (!mongoose.Types.ObjectId.isValid(resumeId)) {
    const error = new Error("Invalid resumeId format");
    error.statusCode = 400;
    throw error;
  }
  const resume = await Resume.findById(resumeId);
  if (!resume || resume.deletionPending) {
    const error = new Error("Selected resume not found");
    error.statusCode = 404;
    throw error;
  }
  if (resume.user.toString() !== userId.toString()) {
    const error = new Error("Access denied: you do not own this resume");
    error.statusCode = 403;
    throw error;
  }
  return resume.extractedText;
};

/**
 * Handles running an Arena task (single model or multi-model comparison).
 * @route POST /api/arena/run
 */
const runArena = async (req, res, next) => {
  try {
    const { feature, inputs = {}, model = "auto", compareMode = false, forceRefresh = false } = req.body || {};

    if (!isSafeString(feature, 2, 60)) {
      return res.status(400).json({ success: false, message: "Parameter 'feature' must be a valid non-empty string." });
    }

    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) {
      return res.status(400).json({ success: false, message: "Parameter 'inputs' must be an object." });
    }

    if (typeof compareMode !== 'boolean' || typeof forceRefresh !== 'boolean' ||
        (model !== 'auto' && !Object.hasOwn(require('../config/models').MODELS, model))) {
      return res.status(400).json({ message: 'Invalid generation settings.' });
    }
    // Clone inputs for execution so we don't mutate the version saved to DB
    const executionInputs = { ...inputs };

    // Resolve resume references dynamically and verify ownership BEFORE cache check (A08)
    if (executionInputs.resumeId) {
      if (typeof executionInputs.resumeId !== 'string') {
        return res.status(400).json({ success: false, message: "Invalid resumeId format." });
      }
      try {
        executionInputs.resumeText = await resolveResumeText(executionInputs.resumeId, req.user._id);
      } catch (err) {
        return res.status(err.statusCode || 400).json({ success: false, message: err.message });
      }
    }

    if (executionInputs.resumeIdA) {
      if (typeof executionInputs.resumeIdA !== 'string') {
        return res.status(400).json({ success: false, message: "Invalid resumeIdA format." });
      }
      try {
        executionInputs.resumeTextA = await resolveResumeText(executionInputs.resumeIdA, req.user._id);
      } catch (err) {
        return res.status(err.statusCode || 400).json({ success: false, message: err.message });
      }
    }

    if (executionInputs.resumeIdB) {
      if (typeof executionInputs.resumeIdB !== 'string') {
        return res.status(400).json({ success: false, message: "Invalid resumeIdB format." });
      }
      try {
        executionInputs.resumeTextB = await resolveResumeText(executionInputs.resumeIdB, req.user._id);
      } catch (err) {
        return res.status(err.statusCode || 400).json({ success: false, message: err.message });
      }
    }

    // ── CACHE CHECK (A27: Fast indexed lookup via deterministic cacheKey) ──
    const cacheKey = computeCacheKey(feature, executionInputs, model, compareMode);

    if (!forceRefresh) {
      const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const match = await ArenaHistory.findOne({
        userId: req.user._id,
        cacheKey,
        createdAt: { $gte: last24h }
      }).sort({ createdAt: -1 });

      if (match && !match.results.some(r => r.error)) {
        return res.status(200).json({
          success: true,
          fromCache: true,
          arenaRun: match
        });
      }
    }

    const inputError = require('../services/featureContracts').inputError(feature, executionInputs);
    if (inputError) return res.status(400).json({ success: false, message: inputError });

    // ── IN-FLIGHT REQUEST COALESCING (A20: Atomic coalescing for simultaneous requests) ──
    const inFlightKey = `${req.user._id}:${cacheKey}`;
    const { promise: runPromise, joined } = inFlightRuns.run(inFlightKey, async deadline => {
      const validation = await validateInputs(executionInputs, deadline);
      if (!validation.isValid) throw Object.assign(new Error(validation.reason || 'Invalid input'), { statusCode: 400 });
      deadline.throwIfAborted();
      const runResult = await executeArenaRun(feature, executionInputs, model, compareMode, deadline);
      deadline.throwIfAborted();
      const hasSuccessfulResult = runResult.results.some(r => !r.error);

      if (!hasSuccessfulResult) {
        const errorMsg = runResult.results.map(r => r.error).filter(Boolean).join("; ") || "All models failed to generate valid results";
        const err = new Error(errorMsg);
        err.statusCode = 502;
        err.results = runResult.results;
        throw err;
      }

      const sourceResumes = [...new Set([inputs.resumeId, inputs.resumeIdA, inputs.resumeIdB].filter(Boolean))];
      const historyRecord = await ArenaHistory.create({
        userId: req.user._id,
        feature,
        input: inputs, // Save pristine inputs
        sourceResumes,
        cacheKey,
        selectedModel: model,
        compareMode,
        results: runResult.results,
        winner: runResult.winner,
        bestResults: runResult.bestResults
      });

      await require('../services/resumeRetention').checkSources(historyRecord,
        [inputs.resumeId, inputs.resumeIdA, inputs.resumeIdB], req.user._id);
      const isPartial = compareMode && runResult.results.some(r => r.error);
      return { historyRecord, isPartial };
    });

    try {
      const { historyRecord, isPartial } = await runPromise;
      return res.status(joined ? 200 : 201).json({
        coalesced: joined,
        success: true,
        fromCache: false,
        partial: isPartial,
        arenaRun: historyRecord
      });
    } catch (runErr) {
      if (runErr.statusCode === 502) {
        return res.status(502).json({
          success: false,
          message: runErr.message,
          arenaRun: {
            feature,
            selectedModel: model,
            compareMode,
            results: runErr.results || [],
            winner: null,
            bestResults: {}
          }
        });
      }
      throw runErr;
    }

  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error("[Arena Controller] Run error:", error.message);
    }
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    next(error);
  }
};

/**
 * Fetches user's past Arena comparison run history with bounded pagination & projection (A28).
 * @route GET /api/arena/history
 */
const getArenaHistory = async (req, res, next) => {
  try {
    const { feature } = req.query;
    const filter = { userId: req.user._id };

    if (Object.keys(req.query).some(k => k.startsWith('feature['))) {
      return res.status(400).json({ success: false, message: "Invalid 'feature' query parameter." });
    }

    if (feature !== undefined) {
      if (typeof feature !== 'string' || !feature.trim()) {
        return res.status(400).json({ success: false, message: "Invalid 'feature' query parameter." });
      }
      filter.feature = feature.trim();
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const total = await ArenaHistory.countDocuments(filter);
    const history = await ArenaHistory.find(filter)
      .select('-input.resumeText -input.resumeTextA -input.resumeTextB')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    return res.status(200).json({
      success: true,
      count: history.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      history
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Deletes a specific Arena history record.
 * @route DELETE /api/arena/history/:id
 */
const deleteArenaHistory = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid record ID" });
    }
    const record = await ArenaHistory.findById(req.params.id);
    if (!record) {
      return res.status(404).json({ success: false, message: "Arena record not found" });
    }

    if (record.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Unauthorized deletion attempt" });
    }

    await record.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Arena record deleted successfully"
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  computeCacheKey,
  runArena,
  getArenaHistory,
  deleteArenaHistory
};
