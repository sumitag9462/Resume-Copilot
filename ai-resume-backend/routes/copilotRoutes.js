// routes/copilotRoutes.js
const express = require('express');
const router = express.Router();
const { 
  streamChat, 
  generateTitle,
  getSessions,
  getSession,
  createSession,
  updateSession,
  deleteSession
} = require('../controllers/copilotController');
const { protect, requireVerified } = require('../middleware/authMiddleware');

// POST /api/copilot/chat   — streams Gemini response as SSE
router.post('/chat', protect, requireVerified, streamChat);

// POST /api/copilot/title  — generates a conversation title
router.post('/title', protect, requireVerified, generateTitle);

// CRUD for Chat History
router.route('/sessions')
  .get(protect, requireVerified, getSessions)
  .post(protect, requireVerified, createSession);

router.route('/sessions/:id')
  .get(protect, requireVerified, getSession)
  .put(protect, requireVerified, updateSession)
  .delete(protect, requireVerified, deleteSession);

module.exports = router;
