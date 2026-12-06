// controllers/bulletEnhancerController.js
// Resume Bullet Enhancement Controller

const { enhanceBullet, enhanceBulkBullets } = require("../services/bulletEnhancerService");
const { isSafeString, validateArrayOfStrings } = require("../utils/validationHelper");

// POST /api/bullets/enhance
// Body: { bullet: "helped with login page", jobRole: "Frontend Developer" }
const enhanceSingle = async (req, res) => {
  try {
    const { bullet, jobRole } = req.body || {};

    if (!isSafeString(bullet, 5, 1000)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid bullet point string between 5 and 1000 characters."
      });
    }

    if (jobRole !== undefined && (typeof jobRole !== 'string' || jobRole.length > 120)) {
      return res.status(400).json({ success: false, message: "jobRole must be a string under 120 characters." });
    }

    const data = await enhanceBullet(bullet, jobRole);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error("Bullet enhance error:", error.message);
    }
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : (error instanceof SyntaxError || /json|parse|invalid ai/i.test(error?.message || ''))
        ? 502
        : 500;
    const message = status === 500
      ? "Failed to enhance bullet."
      : (error.message || "AI service unavailable.");
    return res.status(status).json({ success: false, message });
  }
};

// POST /api/bullets/enhance-bulk
// Body: { bullets: ["bullet1", "bullet2"], jobRole: "..." }
const enhanceBulk = async (req, res) => {
  try {
    const { bullets, jobRole } = req.body || {};

    // Strict batch validation (A22): Bounds bullet count to max 25 and checks length
    const validation = validateArrayOfStrings(bullets, 1, 25, 5, 1000);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.message });
    }

    if (jobRole !== undefined && (typeof jobRole !== 'string' || jobRole.length > 120)) {
      return res.status(400).json({ success: false, message: "jobRole must be a string under 120 characters." });
    }

    const data = await enhanceBulkBullets(bullets, jobRole);
    return res.status(200).json({
      success: true,
      data,
      count: data.length
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error("Bulk bullet enhance error:", error.message);
    }
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : (error instanceof SyntaxError || /json|parse|invalid ai/i.test(error?.message || ''))
        ? 502
        : 500;
    const message = status === 500
      ? "Failed to enhance bulk bullets."
      : (error.message || "AI service unavailable.");
    return res.status(status).json({ success: false, message });
  }
};

module.exports = { enhanceSingle, enhanceBulk };
