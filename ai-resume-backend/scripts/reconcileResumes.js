// Default is read-only. Only resume IDs recorded by the application are used.
require('dotenv').config();
const mongoose = require('mongoose');
const Resume = require('../models/Resume');
const Interview = require('../models/InterviewHistory');
const { finishDeletion } = require('../services/resumeRetention');
async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  try {
    let pending = 0, linked = 0, ambiguous = 0;
    const apply = process.argv.includes('--apply');
    for await (const row of Interview.find({ sourceResume: null }).cursor()) {
      if (mongoose.isObjectIdOrHexString(row.resume) && await Resume.exists({ _id: row.resume, user: row.userId })) {
        linked++;
        if (apply) await Interview.updateOne({ _id: row._id, sourceResume: null }, { sourceResume: row.resume });
      } else ambiguous++;
    }
    for await (const row of Resume.find({ deletionPending: true }).cursor()) {
      pending++;
      if (apply) await finishDeletion(row);
    }
    console.log({ apply, pending, linked, ambiguous });
  } finally { await mongoose.disconnect(); }
}
run().catch(() => { console.error('Reconciliation failed'); process.exitCode = 1; });
