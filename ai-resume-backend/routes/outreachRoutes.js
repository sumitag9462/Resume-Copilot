const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const outreachService = require('../services/outreachService');
const Resume = require('../models/Resume');
const { protect, requireVerified } = require('../middleware/authMiddleware');
const { isSafeString } = require('../utils/validationHelper');

// @route   POST /api/outreach/generate
// @desc    Generate cold email and LinkedIn connection request
// @access  Private
router.post('/generate', protect, requireVerified, async (req, res) => {
  try {
    const { targetRole, companyName, tone = 'professional', resumeId } = req.body || {};

    if (!isSafeString(targetRole, 1, 150) || !isSafeString(companyName, 1, 150) ||
        typeof resumeId !== 'string' || !mongoose.isObjectIdOrHexString(resumeId)) {
      return res.status(400).json({ success: false, message: 'Please provide valid targetRole, companyName, and resumeId' });
    }

    if (typeof tone !== 'string' || !['professional', 'enthusiastic', 'casual', 'formal'].includes(tone)) {
      return res.status(400).json({ success: false, message: 'Invalid tone option.' });
    }

    const resume = await Resume.findOne({ _id: resumeId, user: req.user._id, deletionPending: { $ne: true } });
    if (!resume) {
      return res.status(404).json({ success: false, message: 'Resume not found or access denied' });
    }

    const data = await outreachService.generateOutreachContent(req.user, {
      targetRole: targetRole.trim(),
      companyName: companyName.trim(),
      tone,
      resumeText: resume.extractedText
    });

    const stillExists = await Resume.exists({ _id: resumeId, user: req.user._id, deletionPending: { $ne: true } });
    if (!stillExists) {
      return res.status(409).json({ success: false, message: 'Source resume was removed during generation' });
    }

    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Outreach Route Error:', error.message);
    }
    const status = error.statusCode || 502;
    res.status(status).json({ success: false, message: error.message || 'Server error while generating outreach content' });
  }
});

module.exports = router;
