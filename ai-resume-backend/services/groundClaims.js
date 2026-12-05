// This checks quantities and units against supplied evidence. The candidate
// still reviews semantic claims before exporting a draft.
const quantity = /(?:[$€£₹]|\b(?:USD|EUR|GBP|INR)\s*)?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|billion|thousand|[KMB])\b)?(?:\s*(?:%|percent(?:age points)?\b|users?\b|customers?\b|clients?\b|years?\b|months?\b|weeks?\b|days?\b|hours?\b|seconds?\b|ms\b))?/gi;
function normalize(s) {
  return s.toLowerCase().replace(/,/g,'').replace(/usd\s*/,'$').replace(/eur\s*/,'€').replace(/gbp\s*/,'£').replace(/inr\s*/,'₹')
    .replace(/percent$/,'%').replace(/million/,'m').replace(/billion/,'b').replace(/thousand/,'k').replace(/\s/g,'');
}
function groundClaims(source, draft) {
  const evidence = new Set((source.match(quantity) || []).map(normalize));
  return draft.replace(quantity, claim => {
    if (evidence.has(normalize(claim))) return claim;
    if (/[%]|percent/i.test(claim)) return '[X%]';
    if (/[$€£₹]|usd|eur|gbp|inr/i.test(claim)) return '[$ metrics]';
    return '[confirm quantity]';
  });
}
module.exports = { groundClaims };
