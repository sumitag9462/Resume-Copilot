const mongoose = require("mongoose");
const { generateInterviewQuestions } = require("../services/interviewQuestionsService");
const InterviewHistory = require("../models/InterviewHistory");
const Resume = require("../models/Resume");

// @desc    Generate interview questions
// @route   POST /api/interview/generate
// @access  Private
const generateQuestions = async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { resume, resumeId, jobDescription, difficulty = 'Mixed', category = 'Mixed' } = body;
    if ((jobDescription !== undefined && typeof jobDescription !== 'string') ||
        (resume !== undefined && typeof resume !== 'string') ||
        !['Mixed','Easy','Medium','Hard'].includes(difficulty) ||
        !['Mixed','Technical','Behavioral','Project'].includes(category)) {
      return res.status(400).json({ success: false, message: 'Invalid interview options.' });
    }
    if (body.role !== undefined && typeof body.role !== 'string') {
      return res.status(400).json({ success: false, message: 'Invalid role format.' });
    }
    const role = body.role || (jobDescription?.trim() ? 'Job description practice' : '');

    let resumeText = resume;

    // Resolve resumeId if provided
    if (resumeId !== undefined && resumeId !== null && resumeId !== '') {
      if (typeof resumeId !== 'string' || !mongoose.Types.ObjectId.isValid(resumeId)) {
        return res.status(400).json({ success: false, message: "Invalid resumeId format." });
      }
      const foundResume = await Resume.findById(resumeId);
      if (!foundResume || foundResume.deletionPending) {
        return res.status(404).json({ success: false, message: "Selected resume not found." });
      }
      if (foundResume.user.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, message: "You are not authorized to use this resume." });
      }
      resumeText = foundResume.extractedText;
    }

    if (!resumeText || typeof resumeText !== 'string' || resumeText.trim().length < 50) {
      return res.status(400).json({ success: false, message: "Please provide valid resume text or select an uploaded resume." });
    }

    if (!role || typeof role !== 'string' || role.trim() === "") {
      return res.status(400).json({ success: false, message: "Target role is required." });
    }

    // Call AI Generation Service
    const aiResponse = await generateInterviewQuestions(resumeText, role, jobDescription, { difficulty, category });

    // Save to Database
    const history = await InterviewHistory.create({
      difficulty, category,
      sourceResume: resumeId || null,
      userId: req.user._id,
      resume: resumeText,
      role: role.trim(),
      jobDescription: jobDescription || "",
      matchPercentage: aiResponse.matchPercentage || 0,
      strongSkills: aiResponse.strongSkills || [],
      weakSkills: aiResponse.weakSkills || [],
      questions: aiResponse.questions || []
    });

    await require('../services/resumeRetention').checkSources(history, [resumeId], req.user._id);

    return res.status(201).json({
      success: true,
      message: "Interview questions generated successfully.",
      historyId: history._id,
      matchPercentage: history.matchPercentage,
      strongSkills: history.strongSkills,
      weakSkills: history.weakSkills,
      questions: history.questions,
      ...(aiResponse.isTruncated ? { isTruncated: true, truncationNotice: aiResponse.truncationNotice } : {})
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.error("Generate interview questions error:", error.message);
    const status = error.statusCode || (error.name === 'CastError' ? 400 : 500);
    return res.status(status).json({
      success: false,
      message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Failed to generate questions.' : (error.message || "Failed to generate questions.")
    });
  }
};

// @desc    Regenerate questions for an existing session
// @route   POST /api/interview/regenerate
// @access  Private
const regenerateQuestions = async (req, res) => {
  try {
    const { historyId } = req.body || {};

    if (!historyId || typeof historyId !== 'string' || !mongoose.Types.ObjectId.isValid(historyId)) {
      return res.status(400).json({ success: false, message: "Valid historyId is required for regeneration." });
    }

    const history = await InterviewHistory.findById(historyId);
    if (!history) {
      return res.status(404).json({ success: false, message: "Interview history not found." });
    }

    if (history.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Unauthorized." });
    }

    if (history.sourceResume) {
      const source = await Resume.findById(history.sourceResume);
      if (!source || source.deletionPending) {
        await history.deleteOne();
        return res.status(409).json({ success: false, message: "Source resume was removed." });
      }
    }

    // Call AI Generation Service with original details
    const aiResponse = await generateInterviewQuestions(history.resume, history.role, history.jobDescription, history);

    if (history.sourceResume) {
      await require('../services/resumeRetention').checkSources(history, [history.sourceResume], req.user._id);
    }

    // Update existing record
    history.questions = aiResponse.questions || [];
    history.matchPercentage = aiResponse.matchPercentage || 0;
    history.strongSkills = aiResponse.strongSkills || [];
    history.weakSkills = aiResponse.weakSkills || [];
    await history.save();

    return res.status(200).json({
      success: true,
      message: "Interview questions regenerated successfully.",
      historyId: history._id,
      matchPercentage: history.matchPercentage,
      strongSkills: history.strongSkills,
      weakSkills: history.weakSkills,
      questions: history.questions,
      ...(aiResponse.isTruncated ? { isTruncated: true, truncationNotice: aiResponse.truncationNotice } : {})
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.error("Regenerate interview questions error:", error.message);
    const status = error.statusCode || (error.name === 'CastError' ? 400 : 500);
    return res.status(status).json({
      success: false,
      message: status >= 500 && process.env.NODE_ENV === 'production' ? 'Failed to regenerate questions.' : (error.message || "Failed to regenerate questions.")
    });
  }
};

// @desc    Get interview history
// @route   GET /api/interview/history
// @access  Private
const getHistory = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const total = await InterviewHistory.countDocuments({ userId: req.user._id });
    const historyList = await InterviewHistory.find({ userId: req.user._id })
      .select("-resume")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    return res.status(200).json({
      success: true,
      count: historyList.length,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      history: historyList
    });
  } catch (error) {
    console.error("Get history error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to retrieve history." });
  }
};

// @desc    Delete interview history record
// @route   DELETE /api/interview/history/:id
// @access  Private
const deleteHistory = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid history record ID." });
    }
    const history = await InterviewHistory.findById(req.params.id);
    if (!history) {
      return res.status(404).json({ success: false, message: "Interview history record not found." });
    }

    if (history.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "You are not authorized to delete this history." });
    }

    await history.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Interview history record deleted successfully."
    });
  } catch (error) {
    console.error("Delete history error:", error.message);
    const status = error.statusCode || (error.name === 'CastError' ? 400 : 500);
    return res.status(status).json({ success: false, message: "Failed to delete history record." });
  }
};

module.exports = {
  generateQuestions,
  regenerateQuestions,
  getHistory,
  deleteHistory
};
