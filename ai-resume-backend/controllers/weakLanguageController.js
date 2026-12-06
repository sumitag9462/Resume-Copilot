// ─────────────────────────────────────────────────
// controllers/weakLanguageController.js
// Drop into your existing controllers/ folder
// Assumes your Resume model has a field: extractedText
// ─────────────────────────────────────────────────

const { analyzeWeakLanguage } = require("../services/weakLanguageService");
const Resume = require("../models/Resume"); // adjust path if your model name differs
const { isSafeString, isValidObjectId } = require("../utils/validationHelper");

// POST /api/weak-language/text
// Body: { text: "..." }  ← user pastes resume text directly
const analyzeText = async (req, res) => {
  try {
    const { text } = req.body || {};

    if (!isSafeString(text, 20, 50000)) {
      return res.status(400).json({
        success: false,
        message: "Please provide between 20 and 50,000 characters of resume text.",
      });
    }

    const result = await analyzeWeakLanguage(text);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.error("Weak language analysis error:", error.message);
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : (error instanceof SyntaxError || /json|parse|invalid ai/i.test(error?.message || ''))
        ? 502
        : 500;
    const message = status === 500
      ? "Weak language analysis failed."
      : (error.message || "AI service unavailable.");
    return res.status(status).json({ success: false, message });
  }
};

// GET /api/weak-language/resume/:resumeId
// Analyzes an already-uploaded resume from MongoDB
const analyzeByResumeId = async (req, res) => {
  try {
    const { resumeId } = req.params;
    if (!isValidObjectId(resumeId)) {
      return res.status(400).json({ success: false, message: "Invalid resumeId parameter." });
    }

    const resume = await Resume.findOne({ _id: resumeId, user: req.user._id });
    if (!resume) {
      return res.status(404).json({ success: false, message: "Resume not found." });
    }

    if (!resume.extractedText) {
      return res.status(400).json({ success: false, message: "No text found for this resume." });
    }

    const result = await analyzeWeakLanguage(resume.extractedText);

    return res.status(200).json({
      success: true,
      data: result,
      resumeName: resume.fileName || resume.originalName,
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.error("Weak language analysis error:", error.message);
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : (error instanceof SyntaxError || /json|parse|invalid ai/i.test(error?.message || ''))
        ? 502
        : 500;
    const message = status === 500
      ? "Weak language analysis failed."
      : (error.message || "AI service unavailable.");
    return res.status(status).json({ success: false, message });
  }
};

module.exports = { analyzeText, analyzeByResumeId };