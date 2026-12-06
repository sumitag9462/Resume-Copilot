// services/ScoringEngine.js — EVALUATION & RANKING ENGINE
//
// Calculates metrics (grammar, readability, keywords, ATS compatibility, etc.)
// from model outputs and ranks models to select category winners.

/**
 * Calculates quality scores for a model's parsed JSON output.
 * 
 * @param {string} feature The feature key (e.g. 'ats_analysis')
 * @param {object} output The parsed JSON output from the Gemini model
 * @param {number} executionTime The execution time in ms
 * @returns {object} The scores object
 */
const finiteClamped = (val) => {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  return Math.min(100, Math.max(0, Math.round(val)));
};

const scoreOutput = (feature, output, executionTime) => {
  if (!output || typeof output !== "object") {
    return {
      grammar: 0,
      readability: 0,
      keywordDensity: 0,
      ats: 0,
      professionalism: 0,
      completeness: 0,
      practicality: 0,
      overall: 0,
      modelReportedScore: null
    };
  }

  // 1. Grammar Score
  let grammar = 100;
  if (Array.isArray(output.grammarIssues)) {
    grammar = Math.max(20, 100 - (output.grammarIssues.length * 15));
  } else if (finiteClamped(output.grammarScore) !== null) {
    grammar = finiteClamped(output.grammarScore);
  }

  // 2. Readability Score
  let readability = finiteClamped(output.readabilityScore) ?? finiteClamped(output.readability);

  // 3. Keyword Density / Match
  let keywordDensity = finiteClamped(output.keywordCoverage) ?? finiteClamped(output.matchScore);
  if (keywordDensity === null) {
    if (Array.isArray(output.matchedSkills) && Array.isArray(output.missingSkills)) {
      const total = output.matchedSkills.length + output.missingSkills.length;
      keywordDensity = total > 0 ? Math.round((output.matchedSkills.length / total) * 100) : 50;
    } else if (Array.isArray(output.missingKeywords)) {
      keywordDensity = Math.max(20, 100 - (output.missingKeywords.length * 8));
    }
  }

  // 4. ATS Optimization
  const ats = finiteClamped(output.atsScore)
    ?? finiteClamped(output.improvedATS)
    ?? finiteClamped(output.matchScore)
    ?? finiteClamped(output.hiringFitScore);

  // 5. Professional Tone & Recruiter Score
  const professionalism = finiteClamped(output.professionalismScore);

  // 6. Completeness
  // Fields where an empty array means "good" (no issues found), not "data missing".
  const positiveEmptyFields = new Set(['grammarIssues', 'missingKeywords', 'weaknesses']);
  let emptyFields = 0;
  let totalFields = 0;
  const visited = new WeakSet();
  const traverse = (obj) => {
    if (!obj || typeof obj !== 'object' || visited.has(obj)) return;
    visited.add(obj);
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        const value = obj[key];
        totalFields++;
        if (value === null || value === undefined || value === "") {
          emptyFields++;
        } else if (Array.isArray(value)) {
          if (value.length === 0) {
            // Only count as empty if this isn't a "positive when empty" field
            if (!positiveEmptyFields.has(key)) {
              emptyFields++;
            }
          } else {
            // Inspect nested objects inside arrays without inflating field totals with primitive array items
            for (const item of value) {
              if (item && typeof item === 'object' && !Array.isArray(item)) {
                traverse(item);
              }
            }
          }
        } else if (typeof value === "object") {
          traverse(value);
        }
      }
    }
  };
  traverse(output);
  const completeness = totalFields > 0 ? Math.round(((totalFields - emptyFields) / totalFields) * 100) : 90;

  // 7. Practicality (Specific Actionable suggestions)
  let suggestionsCount = 0;
  const listKeys = ["suggestions", "recommendations", "steps", "factors", "reasons", "criticalFeedback", "weakPhrases", "changes", "keyHighlights"];
  listKeys.forEach(key => {
    if (Array.isArray(output[key])) {
      suggestionsCount += output[key].length;
    }
  });
  const practicality = Math.min(100, 60 + (suggestionsCount * 8));

  const scoreAts = ats ?? 0;
  const scoreReadability = readability ?? 0;
  const scoreKeywords = keywordDensity ?? 0;
  const scoreProfessionalism = professionalism ?? 0;

  // Overall Score (Prefer valid model explicit score clamped to 0..100; otherwise weighted average)
  const overall = finiteClamped(output.overallScore)
    ?? Math.round(
        (grammar * 0.15) +
        (scoreReadability * 0.15) +
        (scoreKeywords * 0.15) +
        (scoreAts * 0.20) +
        (scoreProfessionalism * 0.15) +
        (completeness * 0.10) +
        (practicality * 0.10)
      );

  return {
    grammar,
    readability: scoreReadability,
    keywordDensity: scoreKeywords,
    ats: scoreAts,
    professionalism: scoreProfessionalism,
    completeness,
    practicality,
    overall,
    modelReportedScore: finiteClamped(output.atsScore) ?? finiteClamped(output.matchScore) ?? finiteClamped(output.overallScore) ?? null
  };
};

/**
 * Rates multiple parallel model results and selects the category winners.
 * 
 * @param {string} feature The feature key
 * @param {array} results Array of model result runs
 * @returns {object} { resultsWithScores, bestOverall, bestATS, bestGrammar, bestRecruiter, bestSpeed }
 */
const evaluateArenaRun = (feature, results) => {
  const scoredResults = results.map(res => {
    if (res.error) {
      return {
        ...res,
        scores: { grammar: 0, readability: 0, keywordDensity: 0, ats: 0, professionalism: 0, completeness: 0, practicality: 0, overall: 0 }
      };
    }
    const scores = scoreOutput(feature, res.output, res.executionTime);
    return {
      ...res,
      scores
    };
  });

  // Exclude error logs from winner calculations
  const validResults = scoredResults.filter(r => !r.error);

  if (validResults.length === 0) {
    return {
      results: scoredResults,
      winner: null,
      bestResults: { bestOverall: null, bestATS: null, bestGrammar: null, bestRecruiter: null, bestSpeed: null }
    };
  }

  // Calculate Winners
  let bestOverall = validResults[0];
  let bestATS = validResults[0];
  let bestGrammar = validResults[0];
  let bestRecruiter = validResults[0];
  let bestSpeed = validResults[0];

  validResults.forEach(r => {
    if (r.scores.overall > bestOverall.scores.overall) bestOverall = r;
    if (r.scores.ats > bestATS.scores.ats) bestATS = r;
    if (r.scores.grammar > bestGrammar.scores.grammar) bestGrammar = r;
    if (r.scores.professionalism > bestRecruiter.scores.professionalism) bestRecruiter = r;
    if (r.executionTime < bestSpeed.executionTime) bestSpeed = r;
  });

  return {
    results: scoredResults,
    winner: bestOverall.model,
    bestResults: {
      bestOverall: bestOverall.model,
      bestATS: bestATS.model,
      bestGrammar: bestGrammar.model,
      bestRecruiter: bestRecruiter.model,
      bestSpeed: bestSpeed.model
    }
  };
};

module.exports = {
  scoreOutput,
  evaluateArenaRun
};
