const MAX_REBUILD_INPUT_CHARS = 25000;

function prepareBoundedText(value, { maxChars = MAX_REBUILD_INPUT_CHARS, label = 'Resume' } = {}) {
  if (typeof value !== 'string' || !value.trim()) {
    throw Object.assign(new Error(`${label} text is required`), { statusCode: 400 });
  }
  const original = value.trim();
  // Slice by Unicode scalar code points so UTF-16 surrogate pairs are never split.
  const codePoints = Array.from(original);
  const isTruncated = codePoints.length > maxChars;
  const text = isTruncated ? codePoints.slice(0, maxChars).join('') : original;
  return {
    text,
    originalLength: codePoints.length,
    isTruncated,
    truncationNotice: isTruncated
      ? `${label} exceeds maximum limit of ${maxChars} characters. Review the omitted tail before export.`
      : null
  };
}

function prepareRebuild(value, maxChars = MAX_REBUILD_INPUT_CHARS) {
  return prepareBoundedText(value, { maxChars, label: 'Resume' });
}

module.exports = { prepareRebuild, prepareBoundedText, MAX_REBUILD_INPUT_CHARS };
