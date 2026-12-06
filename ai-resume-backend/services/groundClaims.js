// A matching amount and unit are evidence for that quantity only. They cannot
// verify authorship, attribution, employers, credentials or causality.
const quantity = /(?:(?:[$€£₹]|\b(?:USD|EUR|GBP|INR)\s*)|(?<![A-Za-z0-9/_.]|[A-Za-z]-))\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand|[KMB])(?![a-z]))?\+?(?:\s*(?:%|percent(?:age points)?\b|x\b|users?\b|customers?\b|clients?\b|years?\b|months?\b|weeks?\b|days?\b|hours?\b|seconds?\b|ms\b|USD\b|EUR\b|GBP\b|INR\b))?(?![A-Za-z0-9])/gi;

const rangePattern = /((?:[$€£₹]|\b(?:USD|EUR|GBP|INR)\s*)?)(?<![A-Za-z0-9/_.]|[A-Za-z]-)(\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand|[KMB])(?![a-z]))?\+?)\s*(?:[-–—]|\bto\b)\s*((?:[$€£₹]|\b(?:USD|EUR|GBP|INR)\s*)?)(\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand|[KMB])(?![a-z]))?\+?(?:\s*(?:%|percent(?:age points)?\b|x\b|users?\b|customers?\b|clients?\b|years?\b|months?\b|weeks?\b|days?\b|hours?\b|seconds?\b|ms\b|USD\b|EUR\b|GBP\b|INR\b))?)(?![A-Za-z0-9])/gi;

const currencySymbolMap = { usd: '$', eur: '€', gbp: '£', inr: '₹' };
const scaleMultiplier = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };

function normalize(claim) {
  if (typeof claim !== 'string' || !claim.trim()) return '';
  let s = claim.toLowerCase().replace(/,/g, '').replace(/\s+/g, '');
  const currency = s.match(/[$€£₹]|usd|eur|gbp|inr/)?.[0] || '';
  s = s.replace(/[$€£₹]|usd|eur|gbp|inr/g, '');
  const match = /^(\d+(?:\.\d+)?)(thousand|million|billion|[kmb](?![a-z]))?(\+?)(.*)$/.exec(s);
  if (!match) return claim.trim().toLowerCase();
  const [, digits, scale, , rawUnit] = match;
  const multiplier = scaleMultiplier[scale] || 1;
  const normalizedUnit = /^percent(?:agepoints?)?$/.test(rawUnit)
    ? '%'
    : rawUnit.replace(/(user|customer|client|year|month|week|day|hour|second)s$/, '$1');
  return [currencySymbolMap[currency] || currency, Number(digits) * multiplier, normalizedUnit].join(':');
}

function buildEvidenceSet(source = '') {
  const safeSource = typeof source === 'string' ? source : '';
  const evidence = new Set((safeSource.match(quantity) || []).map(normalize).filter(Boolean));
  // Propagate shared unit/currency/scale across ranges such as "5–8%" or "$100K–$150K".
  for (const m of safeSource.matchAll(rangePattern)) {
    const [, leftCurrency, leftNum, rightCurrency, rightTail] = m;
    const rightMeta = rightTail.replace(/^\d[\d,]*(?:\.\d+)?/, '');
    const rightScaleMatch = rightMeta.match(/^\s*(thousand|million|billion|[KMB])(?![a-z])/i);
    const leftHasScale = /(?:thousand|million|billion|[KMB])$/i.test(leftNum);
    const sharedCurrency = leftCurrency || rightCurrency;
    const unitTail = rightMeta.replace(/^\s*(?:thousand|million|billion|[KMB])(?![a-z])\s*\+?/i, '').trim();
    const augmentedLeft = `${sharedCurrency}${leftNum}${!leftHasScale && rightScaleMatch ? rightScaleMatch[1] : ''}${unitTail ? ' ' + unitTail : ''}`;
    evidence.add(normalize(augmentedLeft));
    if (sharedCurrency && !rightCurrency) {
      evidence.add(normalize(`${sharedCurrency}${rightTail}`));
    }
  }
  return evidence;
}

function placeholderForClaim(claim) {
  if (/[%]|percent/i.test(claim)) return '[X%]';
  if (/[$€£₹]|usd|eur|gbp|inr/i.test(claim)) return '[$ metrics]';
  return '[confirm quantity]';
}

function groundClaims(source, draft) {
  if (typeof draft !== 'string') return '';
  const evidence = buildEvidenceSet(source);
  return draft.replace(quantity, claim => {
    if (evidence.has(normalize(claim))) return claim;
    return placeholderForClaim(claim);
  });
}

function inspectClaims(source, draft) {
  const groundedText = groundClaims(source, draft);
  const flaggedPlaceholders = groundedText.match(/\[(?:X%|\$ metrics|confirm quantity)\]/g) || [];
  return {
    groundedText,
    hasUnverifiedClaims: flaggedPlaceholders.length > 0,
    unverifiedCount: flaggedPlaceholders.length
  };
}

module.exports = { groundClaims, normalize, inspectClaims };
