// Default is read-only. Only explicit resume IDs recorded by the application are used;
// records with ambiguous provenance (e.g. text-only snapshots without a source ID)
// are reported for operator review and never blindly deleted.
const mongoose = require('mongoose');
const Resume = require('../models/Resume');
const InterviewHistory = require('../models/InterviewHistory');
const ResumeBoostHistory = require('../models/ResumeBoostHistory');
const Analysis = require('../models/Analysis');
const ArenaHistory = require('../models/ArenaHistory');
const { finishDeletion } = require('../services/resumeRetention');

async function reconcile({ apply = false } = {}) {
  const report = {
    apply,
    pendingResumes: 0,
    interviewLinked: 0,
    interviewOrphaned: 0,
    interviewAmbiguous: 0,
    rebuildAmbiguous: 0,
    orphanedAnalyses: 0,
    orphanedArenaRuns: 0,
    ambiguousIds: []
  };

  for await (const row of InterviewHistory.find({ sourceResume: null }).cursor()) {
    if (mongoose.isObjectIdOrHexString(row.resume)) {
      const exists = await Resume.exists({ _id: row.resume, user: row.userId, deletionPending: { $in: [false, null] } });
      if (exists) {
        report.interviewLinked++;
        if (apply) await InterviewHistory.updateOne({ _id: row._id, sourceResume: null }, { sourceResume: row.resume });
      } else {
        report.interviewOrphaned++;
        if (apply) await InterviewHistory.deleteOne({ _id: row._id });
      }
    } else {
      report.interviewAmbiguous++;
      if (report.ambiguousIds.length < 50) report.ambiguousIds.push({ collection: 'InterviewHistory', id: String(row._id) });
    }
  }

  for await (const row of ResumeBoostHistory.find({ sourceResume: null }).cursor()) {
    report.rebuildAmbiguous++;
    if (report.ambiguousIds.length < 50) report.ambiguousIds.push({ collection: 'ResumeBoostHistory', id: String(row._id) });
  }

  for await (const row of Analysis.find({}).select('_id user resume').cursor()) {
    const exists = await Resume.exists({ _id: row.resume, user: row.user, deletionPending: { $in: [false, null] } });
    if (!exists) {
      report.orphanedAnalyses++;
      if (apply) await Analysis.deleteOne({ _id: row._id });
    }
  }

  for await (const row of ArenaHistory.find({
    $or: ['resumeId', 'resumeIdA', 'resumeIdB'].map(k => ({ [`input.${k}`]: { $exists: true, $ne: null } }))
  }).select('_id userId input.resumeId input.resumeIdA input.resumeIdB').cursor()) {
    const ids = [row.input?.resumeId, row.input?.resumeIdA, row.input?.resumeIdB]
      .filter(v => mongoose.isObjectIdOrHexString(v));
    if (ids.length === 0) continue;
    const found = await Resume.countDocuments({ _id: { $in: ids }, user: row.userId, deletionPending: { $in: [false, null] } });
    if (found < new Set(ids.map(String)).size) {
      report.orphanedArenaRuns++;
      if (apply) await ArenaHistory.deleteOne({ _id: row._id });
    }
  }

  for await (const row of Resume.find({ deletionPending: true }).cursor()) {
    report.pendingResumes++;
    if (apply) await finishDeletion(row);
  }

  return report;
}

if (require.main === module) {
  require('dotenv').config({ quiet: true });
  (async () => {
    await mongoose.connect(process.env.MONGO_URI);
    try {
      const report = await reconcile({ apply: process.argv.includes('--apply') });
      console.log(JSON.stringify(report));
    } finally {
      await mongoose.disconnect();
    }
  })().catch(() => { console.error('Reconciliation failed'); process.exitCode = 1; });
}

module.exports = { reconcile };
