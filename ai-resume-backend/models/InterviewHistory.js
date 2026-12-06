const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema({
  type: {
    type: String,
    required: true
  },
  difficulty: {
    type: String,
    required: true
  },
  question: {
    type: String,
    required: true
  },
  expectedAnswer: {
    type: String,
    required: true
  },
  keywords: {
    type: [String],
    default: []
  },
  followup: {
    type: String,
    default: ""
  },
  tips: {
    type: String,
    default: ""
  }
});

const interviewHistorySchema = new mongoose.Schema({
  difficulty: { type: String, default: 'Mixed' },
  category: { type: String, default: 'Mixed' },
  sourceResume: { type: mongoose.Schema.Types.ObjectId, ref: 'Resume', index: true, default: null },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  resume: {
    type: String,
    required: true
  },
  role: {
    type: String,
    required: true
  },
  jobDescription: {
    type: String,
    default: ""
  },
  matchPercentage: {
    type: Number,
    default: 0
  },
  strongSkills: {
    type: [String],
    default: []
  },
  weakSkills: {
    type: [String],
    default: []
  },
  questions: [questionSchema],
  createdAt: {
    type: Date,
    default: Date.now
  }
});

interviewHistorySchema.index({ userId: 1, createdAt: -1 });
interviewHistorySchema.index({ userId: 1, sourceResume: 1 });
interviewHistorySchema.index({ userId: 1, resume: 1 });

module.exports = mongoose.model('InterviewHistory', interviewHistorySchema);
