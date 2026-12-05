const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 50000;
const score = v => Number.isFinite(v) && v >= 0 && v <= 100;
const rating = v => Number.isFinite(v) && v >= 1 && v <= 10;
const list = (v, predicate) => Array.isArray(v) && v.length <= 100 && v.every(predicate);
const nonempty = predicate => v => list(v, predicate) && v.length > 0;
const strings = v => list(v, text);
const oneOf = (...choices) => v => choices.includes(v);
const fields = schema => obj => !!obj && typeof obj === 'object' &&
  Object.entries(schema).every(([key, check]) => check(obj[key]));
const range = v => v && [v.min, v.max].every(Number.isFinite) &&
  0 <= v.min && v.min <= v.max && (v.median === undefined || (Number.isFinite(v.median) && v.min <= v.median && v.median <= v.max)) && v.max > 0 && /^[A-Z]{3}$/.test(v.currency);

const contracts = {
  ats_analysis: { atsScore: score, overallScore: score, suggestions: nonempty(text) },
  jd_match: { matchScore: score },
  resume_boost: { enhanced: text },
  resume_rebuilder: { improvedResume: text },
  interview_prep: { questions: nonempty(fields({ question: text, expectedAnswer: text })) },
  cover_letter: { coverLetter: text },
  resume_chat: { response: text, suggestedFollowUps: strings, contextUsed: text },
  resume_comparison: { winner: oneOf('Resume A','Resume B','Tie'), atsComparison: text, readabilityComparison: text, keywordComparison: text, detailedFeedback: text, recommendation: text },
  version_compare: { atsScore: score, readability: score, length: score, recruiterScore: score, keywordDensity: score, explanation: text },
  career_mentor: { careerAdvice: text, skillsToLearn: strings, recommendedRoles: strings, industryTrends: strings, mentorOpinion: text },
  roadmap_generator: { title: text, duration: text, difficulty: oneOf('Beginner','Intermediate','Advanced'), steps: nonempty(fields({ phase: text, title: text, description: text, resources: strings, estimatedTime: text })) },
  project_analyzer: { architectureFeedback: text, complexityRating: rating, resumeWorthiness: rating, scalabilityTips: text, recruiterImpression: text, suggestions: strings },
  portfolio_analyzer: { seoScore: score, performanceScore: score, designRating: score, accessibilityScore: score, responsivenessRating: score, detailedCritique: text },
  recruiter_simulator: { decision: oneOf('Hire','Strong Hire','Maybe','Reject'), reasons: nonempty(text), criticalFeedback: text, hiringFitScore: score },
  placement_predictor: { predictions: nonempty(fields({ company: text, probability: score, confidence: score, explanation: text })) },
  salary_estimator: { salaryRange: range },
  outreach: { emailSubject: text, emailBody: text, linkedinMessage: text }
};
function outputError(feature, output) {
  if (!Object.hasOwn(contracts, feature)) return 'Unknown feature';
  for (const [key, valid] of Object.entries(contracts[feature])) {
    if (!valid(output[key])) return 'Missing or invalid ' + key;
  }
  for (const key of ['suggestions','matchedSkills','missingSkills','keyHighlights','recommendations','strengths','weaknesses','actionVerbsUsed','missingKeywords','grammarIssues','keywordGap','atsKeywordsAdded','strongSkills','weakSkills','factors']) {
    if (output[key] !== undefined && !strings(output[key])) return 'Invalid list ' + key;
  }
  if (output.sectionFeedback && !Object.values(output.sectionFeedback).every(text)) return 'Invalid sectionFeedback';
  if (output.changes !== undefined && !list(output.changes, fields({ section: text }))) return 'Invalid changes';
  return null;
}
const requiredInputs = {
  ats_analysis:['resumeText'], jd_match:['resumeText','jobDescription'], resume_boost:['bulletText'],
  resume_rebuilder:['resumeText'], interview_prep:['resumeText'], cover_letter:['resumeText','jobDescription'],
  resume_chat:['message'], resume_comparison:['resumeTextA','resumeTextB'], version_compare:['resumeText'],
  career_mentor:['query'], roadmap_generator:['goal'], project_analyzer:['projectDescription'],
  portfolio_analyzer:['portfolioDescription'], recruiter_simulator:['resumeText','jobDescription'],
  placement_predictor:['resumeText'], salary_estimator:['resumeText'], outreach:['resumeText','companyName']
};
function inputError(feature, inputs) {
  if (!Object.hasOwn(requiredInputs, feature)) return 'Unsupported feature';
  for (const key of requiredInputs[feature]) {
    if (typeof inputs[key] !== 'string' || !inputs[key].trim()) return 'Missing or invalid ' + key;
  }
  for (const [key,value] of Object.entries(inputs)) {
    if (key === 'questionCount' && Number.isInteger(value) && value >= 1 && value <= 25) continue;
    if (key === 'chatHistory' && list(value, fields({role:text,content:text}))) continue;
    if (typeof value !== 'string' || value.length > (key.startsWith('resumeText') ? 4000000 : 25000)) return 'Invalid ' + key;
  }
  return null;
}
module.exports = { outputError, inputError };
