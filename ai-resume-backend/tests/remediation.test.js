const { FEATURES } = require('../config/features');
const { validateFeatureOutput } = require('../services/OutputValidator');
const { prepareRebuild } = require('../services/rebuildInput');
const { groundClaims } = require('../services/groundClaims');

test.each(Object.keys(FEATURES))('%s rejects unrelated-only results', key => {
  expect(validateFeatureOutput(key,{ unrelated:true }).valid).toBe(false);
});
test.each([24999,25000,25001,1000000])('discloses truncation for %i characters', n => {
  const result = prepareRebuild('a'.repeat(n));
  expect(result.text.length).toBe(Math.min(n,25000));
  expect(result.isTruncated).toBe(n>25000);
});
test('blank rebuild input fails', () => expect(()=>prepareRebuild('  ')).toThrow());
test('ground quantities independently even when the source contains a year', () => {
  expect(groundClaims('In 2024 reduced time by 20 percent.', 'In 2024 saved 20% for 500 users and USD 450.'))
    .toBe('In 2024 saved 20% for [confirm quantity] and [$ metrics].');
});
test('paired cache keys track order and both documents', () => {
  const {computeCacheKey} = require('../controllers/arenaController');
  const key = (a,b) => computeCacheKey('resume_comparison',{resumeTextA:a,resumeTextB:b});
  expect(key('a','b')).toBe(key('a','b'));
  expect(new Set([key('a','b'),key('b','a'),key('a','c'),key('d','b')]).size).toBe(4);
});
test('long runs share until actual deadline, late resolution cannot evict another run', async () => {
  jest.useFakeTimers();
  try {
    const ActiveRuns = require('../services/activeRuns');
    const runs = new ActiveRuns();
    let finish, signal;
    const execute = jest.fn(s => { signal=s;return new Promise(r=>{finish=r;}); });
    const first=runs.run('user-a:key',execute);
    await jest.advanceTimersByTimeAsync(61000);
    expect(runs.run('user-a:key',execute).promise).toBe(first.promise);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await runs.run('user-b:key',async()=>42).promise).toBe(42);
    const rejected=expect(first.promise).rejects.toMatchObject({statusCode:504});
    await jest.advanceTimersByTimeAsync(30000);await rejected;expect(signal.aborted).toBe(true);
    let release;
    const second=runs.run('user-a:key',()=>new Promise(r=>{release=r;}));
    finish('late');await Promise.resolve();
    expect(runs.run('user-a:key',execute).promise).toBe(second.promise);
    release('ok');expect(await second.promise).toBe('ok');
  }finally{jest.useRealTimers();}
});
test.each([
  ['$2 million', 'USD 2,000,000', 'USD 2,000,000'],
  ['Gained 20 users', 'Gained 20 customers','Gained [confirm quantity]'],
  ['2 years', '24 customers', '[confirm quantity]'],
  ['2 weeks', '2 days', '[confirm quantity]'],
  ['Cost fell 5–8%', 'Cost fell 5–18%', 'Cost fell 5–[X%]']
])('matches amount and unit for %s', (source,draft,expected) => expect(groundClaims(source,draft)).toBe(expected));
test('invalid nested claims and salary boundaries are rejected',()=>{
  for(const [key,out] of [
    ['salary_estimator',{salaryRange:{min:90,max:50,currency:'USD'}}],
    ['ats_analysis',{atsScore:80,overallScore:80,suggestions:[{}]}],
    ['interview_prep',{questions:[{question:'Why?'}]}],
    ['roadmap_generator',{steps:[null]}],
    ['resume_rebuilder',{improvedResume:'a'.repeat(100),changes:[{section:'Work',improved:{}}]}]
  ]) expect(validateFeatureOutput(key,out).valid).toBe(false);
});
const validResults = {
  ats_analysis:{atsScore:75,overallScore:80,suggestions:['Name the technologies used.']},
  jd_match:{matchScore:70,summary:'Good technical overlap.'},
  resume_boost:{enhanced:'Built a service.'},resume_rebuilder:{improvedResume:'Designed a fixture service for demonstrating structured and grounded proposals.'},
  interview_prep:{questions:[{question:'What did you build?',expectedAnswer:'Explain the service.'}]},
  cover_letter:{coverLetter:'I would like to apply my engineering experience to the advertised role.'},
  resume_chat:{response:'Consider this example.',suggestedFollowUps:[],contextUsed:'Experience'},
  resume_comparison:{winner:'Tie',atsComparison:'Similar coverage',readabilityComparison:'Clear',keywordComparison:'Similar',detailedFeedback:'Both cover the requirements.',recommendation:'Tailor to the role.'},
  version_compare:{atsScore:78,readability:75,length:70,recruiterScore:70,keywordDensity:60,explanation:'Comparable.'},
  career_mentor:{careerAdvice:'Practise system design.',skillsToLearn:['Design'],recommendedRoles:[],industryTrends:[],mentorOpinion:'Build a prototype.'},
  roadmap_generator:{title:'Practice',duration:'One month',difficulty:'Beginner',steps:[{phase:'First',title:'Build',description:'Create a project.',resources:[],estimatedTime:'One week'}]},
  project_analyzer:{architectureFeedback:'Modular',complexityRating:4,resumeWorthiness:7,scalabilityTips:'Index queries.',recruiterImpression:'Relevant.',suggestions:[]},
  portfolio_analyzer:{seoScore:75,performanceScore:70,designRating:80,accessibilityScore:75,responsivenessRating:80,detailedCritique:'Add examples.'},
  recruiter_simulator:{decision:'Maybe',reasons:['Relevant work'],criticalFeedback:'Provide evidence.',hiringFitScore:65},
  placement_predictor:{predictions:[{company:'Fixture Co',probability:50,confidence:60,explanation:'Illustrative estimate.'}]},
  salary_estimator:{salaryRange:{min:50,median:60,max:70,currency:'USD'}},
  outreach:{emailSubject:'Introduction',emailBody:'Interested in the engineering role.',linkedinMessage:'May we connect?'}
};
test.each(Object.keys(FEATURES))('%s accepts a usable feature-specific response',key=>{
  expect(validateFeatureOutput(key,validResults[key])).toMatchObject({valid:true});
});

test('E3/E4: range propagation, time-unit parsing, outreach grounding, and zero fabricated default scores', () => {
  expect(groundClaims('Cost fell 5–8% over 10 months.', 'Cost fell 5% to 8% across 10 months and gained 5x throughput.'))
    .toBe('Cost fell 5% to 8% across 10 months and gained [confirm quantity] throughput.');
  const { inspectClaims } = require('../services/groundClaims');
  const report = inspectClaims('Built internal dashboard', 'Saved $2M and 40% cost.');
  expect(report.hasUnverifiedClaims).toBe(true);
  expect(report.unverifiedCount).toBe(2);

  const boostRes = validateFeatureOutput('resume_boost', { enhanced: 'Built a backend API.' }, { bulletText: 'Built an API' });
  expect(boostRes.valid).toBe(true);
  expect(boostRes.sanitizedOutput.requiresFactReview).toBe(true);
  expect(boostRes.sanitizedOutput.grammarScore).toBeUndefined();
  expect(boostRes.sanitizedOutput.readabilityScore).toBeUndefined();

  const outreachRes = validateFeatureOutput('outreach', {
    emailSubject: 'Interest in Backend Role - 50% growth',
    emailBody: 'Hello, I managed teams saving $900K.',
    linkedinMessage: 'Hi, connecting about Backend role.'
  }, { resumeText: 'Built Node.js APIs' });
  expect(outreachRes.valid).toBe(true);
  expect(outreachRes.sanitizedOutput.requiresFactReview).toBe(true);
  expect(outreachRes.sanitizedOutput.emailSubject).toContain('[X%]');
  expect(outreachRes.sanitizedOutput.emailBody).toContain('[$ metrics]');

  expect(validateFeatureOutput('unknown_feature', { ok: true }).valid).toBe(false);
  expect(validateFeatureOutput('project_analyzer', { ...validResults.project_analyzer, complexityRating: 11 }).valid).toBe(false);
  expect(validateFeatureOutput('recruiter_simulator', { ...validResults.recruiter_simulator, decision: 'MaybeLater' }).valid).toBe(false);
});

test('E7/E9/E13: cache canonicalization, Unicode code-point slicing, and activeRuns late rejection safety', async () => {
  const { computeCacheKey } = require('../controllers/arenaController');
  expect(computeCacheKey('jd_match', { resumeText: 'a', jobDescription: 'b', nested: { z: 1, a: 2 } }))
    .toBe(computeCacheKey('jd_match', { resumeText: 'a', jobDescription: 'b', nested: { a: 2, z: 1 } }));
  expect(computeCacheKey('jd_match', { resumeText: 'a', jobDescription: 'b' }, 'auto'))
    .not.toBe(computeCacheKey('jd_match', { resumeText: 'a', jobDescription: 'b' }, 'gemini-pro'));

  const emojiResume = '😀'.repeat(25005);
  const prepared = prepareRebuild(emojiResume);
  expect(prepared.isTruncated).toBe(true);
  expect(() => encodeURIComponent(prepared.text)).not.toThrow();

  const ActiveRuns = require('../services/activeRuns');
  let unhandled = false;
  const onUnhandled = () => { unhandled = true; };
  process.on('unhandledRejection', onUnhandled);
  jest.useFakeTimers();
  try {
    const runs = new ActiveRuns({ timeoutMs: 25 });
    let rejectLate;
    const { promise } = runs.run('timeout:key', () => new Promise((_, reject) => { rejectLate = reject; }));
    const rejectionAssertion = expect(promise).rejects.toMatchObject({ statusCode: 504 });
    await jest.advanceTimersByTimeAsync(30);
    await rejectionAssertion;
    rejectLate(new Error('late provider boom'));
    await Promise.resolve();
    await Promise.resolve();
    expect(unhandled).toBe(false);
  } finally {
    jest.useRealTimers();
    process.off('unhandledRejection', onUnhandled);
  }
});

test('ScoringEngine rejects NaN/Infinity and clamps out-of-range metric values cleanly', () => {
  const { scoreOutput } = require('../services/ScoringEngine');
  const res = scoreOutput('ats_analysis', {
    atsScore: Number.NaN,
    overallScore: Number.POSITIVE_INFINITY,
    grammarScore: -25,
    readabilityScore: 140,
    suggestions: ['Use concrete metrics.']
  }, 120);

  expect(Number.isFinite(res.ats)).toBe(true);
  expect(res.ats).toBe(0);
  expect(res.grammar).toBe(0);
  expect(res.readability).toBe(100);
  expect(Number.isFinite(res.overall)).toBe(true);
  expect(res.overall).toBeGreaterThanOrEqual(0);
  expect(res.overall).toBeLessThanOrEqual(100);
  expect(res.modelReportedScore).toBeNull();
});

test('User & weakLanguage & resumeBoost controllers reject malformed inputs with 400 (never 500)', async () => {
  const { updatePassword } = require('../controllers/userController');
  const { analyzeByResumeId, analyzeText } = require('../controllers/weakLanguageController');
  const { enhanceSingle } = require('../controllers/resumeBoostController');

  const mockRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (data) => { res.body = data; return res; };
    return res;
  };

  const passRes = mockRes();
  await updatePassword({ body: { currentPassword: { $ne: null }, newPassword: 'ValidPassword123' }, user: { _id: '1' } }, passRes);
  expect(passRes.statusCode).toBe(400);

  const weakIdRes = mockRes();
  await analyzeByResumeId({ params: { resumeId: 'not-an-object-id' }, user: { _id: '1' } }, weakIdRes);
  expect(weakIdRes.statusCode).toBe(400);

  const weakTextRes = mockRes();
  await analyzeText({ body: { text: 'a'.repeat(50001) } }, weakTextRes);
  expect(weakTextRes.statusCode).toBe(400);

  const boostRes = mockRes();
  await enhanceSingle({ body: { bullet: 'Built API service cleanly', role: { bad: true } }, user: { _id: '1' } }, boostRes);
  expect(boostRes.statusCode).toBe(400);
});

test('Independent audit fixes: featureContracts chatHistory, groundClaims tech IDs, and missing req.body safety', async () => {
  const { inputError } = require('../services/featureContracts');
  expect(inputError('resume_chat', {
    resumeText: 'Software engineer',
    message: 'How can I improve?',
    chatHistory: [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi there!' }]
  })).toBeNull();
  expect(inputError('resume_chat', {
    resumeText: 'Software engineer',
    message: 'How can I improve?',
    chatHistory: [{ role: 'invalid-role', content: 'Hello' }]
  })).toBe('Invalid chatHistory');

  const grounded = groundClaims(
    'AWS backend',
    'Deployed OAuth2, EC2, S3, HTTP/2, v2.1, UTF-8, GPT-4, SHA-256, B2B, 3D saving 40% and $5M.'
  );
  expect(grounded).toBe(
    'Deployed OAuth2, EC2, S3, HTTP/2, v2.1, UTF-8, GPT-4, SHA-256, B2B, 3D saving [X%] and [$ metrics].'
  );

  const mockRes = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (data) => { res.body = data; return res; };
    return res;
  };
  const { runATSAnalysis } = require('../controllers/analysisController');
  const { runArena } = require('../controllers/arenaController');
  const { streamChat } = require('../controllers/copilotController');
  const { generateQuestions } = require('../controllers/interviewPrepController');
  const { loginUser } = require('../controllers/authController');

  for (const fn of [runATSAnalysis, runArena, streamChat, generateQuestions, loginUser]) {
    const r = mockRes();
    await fn({ params: {}, user: { _id: '1' } }, r, () => { r.statusCode = 500; });
    expect(r.statusCode).toBe(400);
  }
});
