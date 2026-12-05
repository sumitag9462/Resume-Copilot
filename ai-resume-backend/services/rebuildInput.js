const MAX_REBUILD_INPUT_CHARS = 25000;
function prepareRebuild(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Resume text is required');
  const original = value.trim();
  const text = original.slice(0, MAX_REBUILD_INPUT_CHARS);
  const isTruncated = text.length < original.length;
  return { text, isTruncated, truncationNotice: isTruncated ? 'Resume exceeds maximum limit of 25000 characters. Review the omitted tail before export.' : null };
}
module.exports = { prepareRebuild, MAX_REBUILD_INPUT_CHARS };
