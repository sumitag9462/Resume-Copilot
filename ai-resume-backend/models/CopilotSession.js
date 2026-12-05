const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  role: {
    type: String,
    enum: ['user', 'assistant'],
    required: true
  },
  status: { type: String, enum: ['pending', 'complete', 'failed', 'interrupted'], default: 'complete' },
  content: {
    type: String, default: ''
  },
  id: {
    type: String,
    required: true // used by frontend for React keys
  }
}, { timestamps: true });

const copilotSessionSchema = new mongoose.Schema({
  sourceResume: { type: mongoose.Schema.Types.ObjectId, ref: 'Resume', index: true, default: null },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  title: {
    type: String,
    default: 'New Conversation'
  },
  messages: [messageSchema]
}, { timestamps: true });

copilotSessionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('CopilotSession', copilotSessionSchema);
