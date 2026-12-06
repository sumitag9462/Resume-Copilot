const { generateContentWithFallback, extractAndCleanJSON } = require("./aiHelper");
const { prepareRebuild } = require("./rebuildInput");

const analyzeWeakLanguage = async (resumeText) => {
  if (!resumeText || typeof resumeText !== "string") {
    throw new Error("Resume text is required");
  }

  const prepared = prepareRebuild(resumeText);

  const prompt = `Analyze this resume text.

Find:
* weak verbs
* vague language
* passive statements
* low impact bullets

Resume Text:
"${prepared.text}"

Return ONLY a valid JSON object with this exact structure (no markdown, no explanation):
{
  "scoreImprovement": <number between 1 and 20>,
  "weakPhrases": [
    {
      "original": "<the exact weak phrase found in the text>",
      "reason": "<short reason, e.g. 'Weak action verb'>",
      "improved": "<suggested improved phrase>"
    }
  ],
  "recommendations": [
    "<general recommendation 1>",
    "<general recommendation 2>"
  ]
}`;

  const result = await generateContentWithFallback(prompt, {
    temperature: 0.2,
    maxOutputTokens: 2048,
    responseMimeType: "application/json"
  });

  const raw = result.response.text().trim();
  const cleaned = extractAndCleanJSON(raw);

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("AI returned invalid JSON. Try again.");
  }

  if (!parsed || !Array.isArray(parsed.weakPhrases)) {
    throw Object.assign(new Error("AI response missing required fields."), { statusCode: 502 });
  }

  const validPhrases = parsed.weakPhrases
    .filter(p => p && typeof p.original === 'string' && p.original.trim() && typeof p.reason === 'string' && p.reason.trim() && typeof p.improved === 'string' && p.improved.trim())
    .map(p => ({ original: p.original.trim(), reason: p.reason.trim(), improved: p.improved.trim() }));

  if (parsed.weakPhrases.length > 0 && validPhrases.length !== parsed.weakPhrases.length) {
    throw Object.assign(new Error("AI returned malformed weak phrase entries."), { statusCode: 502 });
  }

  const scoreImprovement = typeof parsed.scoreImprovement === 'number' && Number.isFinite(parsed.scoreImprovement)
    ? Math.min(100, Math.max(0, Math.round(parsed.scoreImprovement)))
    : 0;

  return {
    scoreImprovement,
    weakPhrases: validPhrases,
    recommendations: Array.isArray(parsed.recommendations)
      ? parsed.recommendations.filter(r => typeof r === 'string' && r.trim()).map(r => r.trim())
      : [],
    ...(prepared.isTruncated ? { isTruncated: true, truncationNotice: prepared.truncationNotice } : {})
  };
};

module.exports = { analyzeWeakLanguage };