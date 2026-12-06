// services/OutputValidator.js — STRICT SCHEMA & FACTUALITY VALIDATOR
//
// Validates parsed model outputs against named schemas for all 17 features.
// Rejects incomplete, malformed, out-of-bounds, or hallucinated responses.

const { outputError } = require('./featureContracts');
const { groundClaims } = require('./groundClaims');

const clampScore = (val) => {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < 0 || val > 100) return null;
  return Math.round(val);
};

const clampRating = (val) => {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  if (val < 1 || val > 10) return null;
  return Math.round(val);
};

const isNonEmptyString = (str) => typeof str === 'string' && str.trim().length > 0;

const sanitizeStringArray = (arr, maxLen = 20) => {
  if (!Array.isArray(arr)) return [];
  return arr
    .filter(isNonEmptyString)
    .map(item => item.trim())
    .slice(0, maxLen);
};

/**
 * Validates feature output and returns { valid: boolean, error?: string, sanitizedOutput?: object }
 */
const validateFeatureOutput = (feature, output, inputs = {}) => {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return { valid: false, error: 'Model output must be a valid non-empty JSON object' };
  }

  const preError = outputError(feature, output);
  if (preError) return { valid: false, error: preError };

  let sanitized = { ...output };
  if (['resume_boost', 'resume_rebuilder', 'cover_letter', 'outreach'].includes(feature)) {
    sanitized.requiresFactReview = true;
    sanitized.factualityNote = 'Check factual claims against your experience before exporting.';
  }

  switch (feature) {
    case 'ats_analysis': {
      const atsScore = clampScore(output.atsScore);
      const overallScore = clampScore(output.overallScore);
      if (atsScore === null) {
        return { valid: false, error: "Missing or invalid 'atsScore' (must be a number between 0 and 100)" };
      }
      if (overallScore === null) {
        return { valid: false, error: "Missing or invalid 'overallScore' (must be a number between 0 and 100)" };
      }
      sanitized.atsScore = atsScore;
      sanitized.overallScore = overallScore;
      if (output.professionalismScore !== undefined) {
        sanitized.professionalismScore = clampScore(output.professionalismScore);
      }
      if (output.readabilityScore !== undefined) {
        sanitized.readabilityScore = clampScore(output.readabilityScore);
      }

      sanitized.suggestions = sanitizeStringArray(output.suggestions, 10);
      if (sanitized.suggestions.length === 0) {
        return { valid: false, error: "Field 'suggestions' must be a non-empty array of actionable tips" };
      }
      sanitized.missingKeywords = sanitizeStringArray(output.missingKeywords, 20);
      sanitized.grammarIssues = sanitizeStringArray(output.grammarIssues, 15);
      sanitized.strengths = sanitizeStringArray(output.strengths, 10);
      sanitized.weaknesses = sanitizeStringArray(output.weaknesses, 10);
      sanitized.formattingAnalysis = isNonEmptyString(output.formattingAnalysis)
        ? output.formattingAnalysis.trim()
        : 'Formatting evaluated based on extracted plain text structure.';
      if (output.sectionFeedback && typeof output.sectionFeedback === 'object' && !Array.isArray(output.sectionFeedback)) {
        const cleanFeedback = {};
        for (const [k, v] of Object.entries(output.sectionFeedback)) {
          if (isNonEmptyString(v)) cleanFeedback[k] = v.trim();
        }
        sanitized.sectionFeedback = cleanFeedback;
      } else {
        sanitized.sectionFeedback = {};
      }
      break;
    }

    case 'jd_match': {
      const matchScore = clampScore(output.matchScore);
      if (matchScore === null) {
        return { valid: false, error: "Missing or invalid 'matchScore' (must be a number between 0 and 100)" };
      }
      sanitized.matchScore = matchScore;
      if (output.skillCoverage !== undefined) sanitized.skillCoverage = clampScore(output.skillCoverage);
      if (output.keywordCoverage !== undefined) sanitized.keywordCoverage = clampScore(output.keywordCoverage);

      const validVerdicts = ['Strong Match', 'Good Match', 'Moderate Match', 'Weak Match'];
      let verdict = typeof output.verdict === 'string' ? output.verdict.trim() : '';
      if (!validVerdicts.includes(verdict)) {
        if (matchScore >= 80) verdict = 'Strong Match';
        else if (matchScore >= 65) verdict = 'Good Match';
        else if (matchScore >= 45) verdict = 'Moderate Match';
        else verdict = 'Weak Match';
      }
      sanitized.verdict = verdict;

      sanitized.matchedSkills = sanitizeStringArray(output.matchedSkills, 30);
      sanitized.missingSkills = sanitizeStringArray(output.missingSkills, 30);
      sanitized.keywordGap = sanitizeStringArray(output.keywordGap, 30);
      sanitized.recommendations = sanitizeStringArray(output.recommendations, 20);
      sanitized.summary = isNonEmptyString(output.summary) ? output.summary.trim() : 'Job match evaluation completed.';
      break;
    }

    case 'resume_boost': {
      if (!isNonEmptyString(output.enhanced)) {
        return { valid: false, error: "Missing or empty 'enhanced' bullet point in response" };
      }
      const originalText = inputs.bulletText || '';
      sanitized.enhanced = groundClaims(originalText, output.enhanced.trim());
      sanitized.original = isNonEmptyString(output.original) ? output.original.trim() : originalText;
      sanitized.actionVerbsUsed = sanitizeStringArray(output.actionVerbsUsed, 15);
      sanitized.atsKeywordsAdded = sanitizeStringArray(output.atsKeywordsAdded, 20);
      if (output.grammarScore !== undefined) sanitized.grammarScore = clampScore(output.grammarScore);
      if (output.readabilityScore !== undefined) sanitized.readabilityScore = clampScore(output.readabilityScore);
      break;
    }

    case 'resume_rebuilder': {
      if (!isNonEmptyString(output.improvedResume) || output.improvedResume.trim().length < 50) {
        return { valid: false, error: "Field 'improvedResume' must be a comprehensive markdown string (>50 chars)" };
      }
      const sourceText = inputs.resumeText || '';
      sanitized.improvedResume = groundClaims(sourceText, output.improvedResume.trim());
      if (inputs.truncationNotice) {
        sanitized.truncationNotice = inputs.truncationNotice;
      }
      sanitized.changes = (output.changes || []).map(change => ({
        ...change,
        section: change.section.trim(),
        ...(typeof change.improved === 'string'
          ? { improved: groundClaims(sourceText, change.improved.trim()) }
          : {}),
        ...(typeof change.original === 'string' ? { original: change.original.trim() } : {}),
        ...(typeof change.description === 'string' ? { description: change.description.trim() } : {})
      }));
      sanitized.recruiterFeedback = isNonEmptyString(output.recruiterFeedback) ? output.recruiterFeedback.trim() : '';
      sanitized.suggestions = sanitizeStringArray(output.suggestions, 20);
      if (output.originalATS !== undefined) sanitized.originalATS = clampScore(output.originalATS);
      if (output.improvedATS !== undefined) sanitized.improvedATS = clampScore(output.improvedATS);
      if (output.scores && typeof output.scores === 'object' && !Array.isArray(output.scores)) {
        sanitized.scores = Object.fromEntries(
          Object.entries(output.scores).map(([k, v]) => [k, clampScore(v) ?? 0])
        );
      }
      break;
    }

    case 'interview_prep': {
      if (!Array.isArray(output.questions) || output.questions.length === 0) {
        return { valid: false, error: "Field 'questions' must be a non-empty array of interview questions" };
      }
      if (output.matchPercentage !== undefined) {
        sanitized.matchPercentage = clampScore(output.matchPercentage);
      }
      sanitized.strongSkills = sanitizeStringArray(output.strongSkills, 15);
      sanitized.weakSkills = sanitizeStringArray(output.weakSkills, 15);
      sanitized.questions = output.questions.map(q => ({
        type: isNonEmptyString(q.type) ? q.type.trim() : 'Technical',
        difficulty: isNonEmptyString(q.difficulty) ? q.difficulty.trim() : 'Medium',
        question: q.question.trim(),
        expectedAnswer: q.expectedAnswer.trim(),
        followUpQuestion: isNonEmptyString(q.followUpQuestion)
          ? q.followUpQuestion.trim()
          : (isNonEmptyString(q.followup) ? q.followup.trim() : ''),
        followup: isNonEmptyString(q.followup)
          ? q.followup.trim()
          : (isNonEmptyString(q.followUpQuestion) ? q.followUpQuestion.trim() : ''),
        tips: isNonEmptyString(q.tips) ? q.tips.trim() : '',
        keywords: sanitizeStringArray(q.keywords, 15),
        resumeRelevance: isNonEmptyString(q.resumeRelevance) ? q.resumeRelevance.trim() : 'High',
        ...(isNonEmptyString(q.projectDepth) ? { projectDepth: q.projectDepth.trim() } : {}),
        ...(isNonEmptyString(q.relevanceExplanation) ? { relevanceExplanation: q.relevanceExplanation.trim() } : {})
      }));
      break;
    }

    case 'cover_letter': {
      if (!isNonEmptyString(output.coverLetter) || output.coverLetter.trim().length < 50) {
        return { valid: false, error: "Field 'coverLetter' must contain substantial letter text (>50 chars)" };
      }
      sanitized.coverLetter = groundClaims(inputs.resumeText || '', output.coverLetter.trim());
      sanitized.wordCount = sanitized.coverLetter.split(/\s+/).filter(Boolean).length;
      sanitized.keyHighlights = sanitizeStringArray(output.keyHighlights, 15);
      if (output.professionalismScore !== undefined) sanitized.professionalismScore = clampScore(output.professionalismScore);
      if (output.grammarScore !== undefined) sanitized.grammarScore = clampScore(output.grammarScore);
      if (output.customizationLevel !== undefined) sanitized.customizationLevel = clampScore(output.customizationLevel);
      break;
    }

    case 'resume_chat': {
      sanitized.response = output.response.trim();
      sanitized.suggestedFollowUps = sanitizeStringArray(output.suggestedFollowUps, 10);
      sanitized.contextUsed = output.contextUsed.trim();
      break;
    }

    case 'resume_comparison': {
      sanitized.winner = output.winner;
      sanitized.atsComparison = output.atsComparison.trim();
      sanitized.readabilityComparison = output.readabilityComparison.trim();
      sanitized.keywordComparison = output.keywordComparison.trim();
      sanitized.detailedFeedback = output.detailedFeedback.trim();
      sanitized.recommendation = output.recommendation.trim();
      break;
    }

    case 'version_compare': {
      sanitized.atsScore = clampScore(output.atsScore);
      sanitized.readability = clampScore(output.readability);
      sanitized.length = clampScore(output.length);
      sanitized.recruiterScore = clampScore(output.recruiterScore);
      sanitized.keywordDensity = clampScore(output.keywordDensity);
      sanitized.explanation = output.explanation.trim();
      break;
    }

    case 'career_mentor': {
      sanitized.careerAdvice = output.careerAdvice.trim();
      sanitized.skillsToLearn = sanitizeStringArray(output.skillsToLearn, 20);
      sanitized.recommendedRoles = sanitizeStringArray(output.recommendedRoles, 15);
      sanitized.industryTrends = sanitizeStringArray(output.industryTrends, 15);
      sanitized.mentorOpinion = output.mentorOpinion.trim();
      break;
    }

    case 'roadmap_generator': {
      sanitized.title = output.title.trim();
      sanitized.duration = output.duration.trim();
      sanitized.difficulty = output.difficulty;
      sanitized.steps = output.steps.map(step => ({
        phase: step.phase.trim(),
        title: step.title.trim(),
        description: step.description.trim(),
        resources: sanitizeStringArray(step.resources, 20),
        estimatedTime: step.estimatedTime.trim()
      }));
      break;
    }

    case 'project_analyzer': {
      sanitized.architectureFeedback = output.architectureFeedback.trim();
      sanitized.complexityRating = clampRating(output.complexityRating);
      sanitized.resumeWorthiness = clampRating(output.resumeWorthiness);
      sanitized.scalabilityTips = output.scalabilityTips.trim();
      sanitized.recruiterImpression = output.recruiterImpression.trim();
      sanitized.suggestions = sanitizeStringArray(output.suggestions, 20);
      break;
    }

    case 'portfolio_analyzer': {
      sanitized.seoScore = clampScore(output.seoScore);
      sanitized.performanceScore = clampScore(output.performanceScore);
      sanitized.designRating = clampScore(output.designRating);
      sanitized.accessibilityScore = clampScore(output.accessibilityScore);
      sanitized.responsivenessRating = clampScore(output.responsivenessRating);
      sanitized.detailedCritique = output.detailedCritique.trim();
      break;
    }

    case 'recruiter_simulator': {
      sanitized.decision = output.decision;
      sanitized.reasons = sanitizeStringArray(output.reasons, 20);
      sanitized.criticalFeedback = output.criticalFeedback.trim();
      sanitized.hiringFitScore = clampScore(output.hiringFitScore);
      break;
    }

    case 'placement_predictor': {
      if (!Array.isArray(output.predictions) || output.predictions.length === 0) {
        return { valid: false, error: "Field 'predictions' must be a non-empty array of company predictions" };
      }
      sanitized.isIllustrativeGuidance = true;
      sanitized.disclaimer = "Illustrative estimate based on heuristic AI modeling; not a statistically calibrated or guaranteed placement prediction.";
      sanitized.predictions = output.predictions.map(p => ({
        company: p.company.trim(),
        probability: clampScore(p.probability),
        confidence: clampScore(p.confidence),
        explanation: p.explanation.trim()
      }));
      break;
    }

    case 'salary_estimator': {
      sanitized.isIllustrativeGuidance = true;
      sanitized.disclaimer = "Illustrative market estimate generated by AI; not verified compensation or financial advice.";
      const range = output.salaryRange || {};
      sanitized.salaryRange = {
        min: Math.round(range.min),
        ...(range.median === undefined ? {} : { median: Math.round(range.median) }),
        max: Math.round(range.max),
        currency: range.currency.trim().toUpperCase()
      };
      if (output.marketDemand !== undefined) {
        sanitized.marketDemand = output.marketDemand;
      }
      sanitized.factors = sanitizeStringArray(output.factors, 20);
      break;
    }

    case 'outreach': {
      const sourceText = inputs.resumeText || '';
      sanitized.emailSubject = groundClaims(sourceText, output.emailSubject.trim());
      sanitized.emailBody = groundClaims(sourceText, output.emailBody.trim());
      sanitized.linkedinMessage = groundClaims(sourceText, output.linkedinMessage.trim()).slice(0, 500);
      break;
    }

    default:
      return { valid: false, error: `Unsupported feature '${feature}'` };
  }

  const postError = outputError(feature, sanitized);
  if (postError) {
    return { valid: false, error: postError };
  }

  return { valid: true, sanitizedOutput: sanitized };
};

module.exports = {
  validateFeatureOutput,
  clampScore
};
