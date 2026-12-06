const fs = require('node:fs/promises');
const path = require('node:path');
const Resume = require('../models/Resume');
const InterviewHistory = require('../models/InterviewHistory');
const ResumeBoostHistory = require('../models/ResumeBoostHistory');
const CopilotSession = require('../models/CopilotSession');
const ArenaHistory = require('../models/ArenaHistory');
const Analysis = require('../models/Analysis');

async function finishDeletion(resume) {
  const { _id, user: userId } = resume;
  const id = String(_id);
  if (resume.filePath) {
    const root = require('../config/uploadDirectory');
    const file = path.resolve(resume.filePath);
    if (path.dirname(file) !== root) throw new Error('Invalid upload storage location');
    await fs.rm(file, { force: true });
  }
  await Promise.all([
    Analysis.deleteMany({ user: userId, resume: _id }),
    InterviewHistory.deleteMany({ userId, $or: [{ sourceResume: _id }, { resume: id }] }),
    ResumeBoostHistory.deleteMany({ userId, sourceResume: _id }),
    CopilotSession.deleteMany({ userId, sourceResume: _id }),
    ArenaHistory.deleteMany({
      userId,
      $or: [
        { sourceResumes: _id },
        ...['resumeId', 'resumeIdA', 'resumeIdB'].map(key => ({ ['input.' + key]: { $in: [id, _id] } }))
      ]
    })
  ]);
  await Resume.deleteOne({ _id, user: userId, deletionPending: true });
}

// A deletion may start while a provider is generating. Check after insertion so
// either its cascade or this writer removes the late result.
async function checkSources(record, ids, user) {
  const sources = [...new Set(ids.filter(Boolean).map(String))];
  if (!sources.length) return record;
  const count = await Resume.countDocuments({ _id: { $in: sources }, user, deletionPending: { $ne: true } });
  if (count !== sources.length) {
    await record.deleteOne();
    throw Object.assign(new Error('Source resume was removed during generation'), { statusCode: 409 });
  }
  return record;
}

module.exports = { finishDeletion, checkSources };
