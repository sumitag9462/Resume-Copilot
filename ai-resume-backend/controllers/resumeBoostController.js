const { enhanceBullet } = require("../services/bulletEnhancerService");
const { analyzeWeakLanguage } = require("../services/weakLanguageService");
const ResumeBoost = require("../models/ResumeBoost");
const WeakLanguage = require("../models/WeakLanguage");
const { isSafeString } = require("../utils/validationHelper");

const enhanceSingle = async (req, res) => {
  try {
    const { bullet, role } = req.body || {};

    if (!isSafeString(bullet, 5, 1000)) {
      return res.status(400).json({ success: false, message: "Please provide a valid bullet point between 5 and 1000 characters." });
    }

    if (role !== undefined && (typeof role !== 'string' || role.length > 120)) {
      return res.status(400).json({ success: false, message: "Role must be a valid string under 120 characters." });
    }

    const data = await enhanceBullet(bullet, role);

    // Save to DB
    await ResumeBoost.create({
      userId: req.user._id,
      originalBullet: data.original,
      enhancedBullet: data.enhanced
    });

    return res.status(200).json(data);
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.error("Bullet enhance error:", error.message);
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : (error instanceof SyntaxError || /json|parse|invalid ai/i.test(error?.message || ''))
        ? 502
        : 500;
    const message = status === 500 ? "Failed to enhance bullet." : (error.message || "AI service unavailable.");
    return res.status(status).json({ success: false, message });
  }
};

const scanWeakLanguage = async (req, res) => {
  try {
    const { text } = req.body || {};

    if (!isSafeString(text, 10, 50000)) {
      return res.status(400).json({ success: false, message: "Please provide valid resume text between 10 and 50,000 characters." });
    }

    const data = await analyzeWeakLanguage(text);

    // Save weak phrases to DB
    if (data.weakPhrases && data.weakPhrases.length > 0) {
      const docs = data.weakPhrases.map(phrase => ({
        userId: req.user._id,
        weakPhrase: phrase.original,
        improvedPhrase: phrase.improved,
        score: data.scoreImprovement
      }));
      await WeakLanguage.insertMany(docs);
    }

    return res.status(200).json(data);
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') console.error("Weak language scan error:", error.message);
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400
      ? error.statusCode
      : (error instanceof SyntaxError || /json|parse|invalid ai/i.test(error?.message || ''))
        ? 502
        : 500;
    const message = status === 500 ? "Failed to scan weak language." : (error.message || "AI service unavailable.");
    return res.status(status).json({ success: false, message });
  }
};

module.exports = { enhanceSingle, scanWeakLanguage };
