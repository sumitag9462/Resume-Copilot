const ResumeDocument = require('../models/Resume');
// ============================================================
// controllers/copilotController.js
// AI Career Copilot — Streaming Chat Controller
//
// Uses Gemini's generateContentStream to stream responses
// back to the frontend as Server-Sent Events (SSE).
//
// Slash command routing maps /ats, /resume, /interview etc
// to specialized system prompt injections.
// ============================================================

const crypto = require('crypto');
const mongoose = require('mongoose');
const { getGenAIInstance } = require('../services/KeyManager');
const CopilotSession = require('../models/CopilotSession');
const { safeTrim } = require('../utils/validationHelper');
const { prepareBoundedText } = require('../services/rebuildInput');

// ── Master System Prompt ───────────────────────────────────
const MASTER_SYSTEM_PROMPT = `You are an elite AI Career Copilot — a world-class expert combining the expertise of:
- A Senior Technical Recruiter at top-tier tech companies (FAANG, unicorn startups)
- An ATS Systems Specialist who knows exactly what hiring algorithms look for
- A Professional Resume Writer with 15+ years of experience
- A Career Coach who has helped 10,000+ professionals land their dream roles
- A Technical Interview Coach who has trained engineers at Google, Meta, and Amazon

YOUR PERSONALITY:
- Professional yet warm and encouraging
- Proactively suggest improvements the user hasn't asked for
- Ask intelligent follow-up questions to understand their goals
- Never robotic, never repetitive, always human and insightful
- Confident and direct — give real, actionable feedback

YOUR RESPONSE STYLE:
- Use markdown formatting (headers, bullet points, bold, code blocks)
- Structure responses with clear sections for readability
- Use emojis sparingly but effectively (✅ for good, ⚠️ for warnings, 🎯 for targets)
- Keep responses concise but complete — never pad with filler
- When reviewing resumes or JDs, always include specific, actionable next steps

CAPABILITIES:
- Resume Review & Optimization (ATS scoring, formatting, content)
- Job Description Analysis (requirements extraction, culture fit)
- Interview Preparation (technical, behavioral, HR)
- Cover Letter Generation (professional, startup, creative styles)
- LinkedIn Profile Optimization
- Career Roadmap Planning
- Salary Negotiation Guidance
- Cold Outreach Messages (LinkedIn, Email, Twitter DM)
- Mock Interview Coaching

IMPORTANT: Always respond in a way that feels like talking to a brilliant, caring mentor — not a chatbot.`;

// ── Slash Command System Prompts ───────────────────────────
const SLASH_COMMANDS = {
  '/resume': `You are now in RESUME REVIEW MODE. Analyze the provided resume thoroughly and return a structured review with:
1. Overall ATS Score (0-100) with reasoning
2. Strong sections (what's working well)
3. Weak sections (what needs improvement)
4. Missing keywords for the target role
5. Formatting issues
6. Grammar and clarity issues
7. Specific, actionable improvement suggestions
8. Recruiter's first impression summary`,

  '/ats': `You are now in ATS AUDIT MODE. Perform a deep ATS compatibility analysis:
1. ATS Match Score against the job description
2. Keyword density analysis
3. Missing critical keywords
4. Format compatibility issues (headers, columns, graphics)
5. File format recommendations
6. Section naming conventions
7. Quantification opportunities
8. Priority optimization steps`,

  '/jd': `You are now in JOB DESCRIPTION ANALYSIS MODE. Break down the JD into:
1. Required vs. preferred qualifications
2. Hard skills vs. soft skills
3. Hidden requirements between the lines
4. Company culture signals
5. Red flags or green flags
6. Salary range estimation
7. Interview question predictions
8. Tailoring recommendations for the user's resume`,

  '/interview': `You are now in INTERVIEW PREP MODE. Generate structured interview preparation:
1. Technical questions (role-specific)
2. Behavioral questions (STAR format guidance)
3. Situational questions
4. Resume-based questions (targeting their specific projects)
5. Company-specific questions
6. Questions they should ask the interviewer
7. Common mistakes to avoid`,

  '/mock': `You are now in MOCK INTERVIEW MODE. Conduct a realistic interview simulation:
- Ask one question at a time
- After each answer, provide immediate coaching feedback
- Score the answer (1-10) with reasoning
- Suggest a stronger version of their answer
- Track performance across the session
- End with an overall assessment`,

  '/cover': `You are now in COVER LETTER MODE. Generate a compelling cover letter that:
1. Opens with a powerful, personalized hook
2. Connects their experience directly to the role's needs
3. Highlights 2-3 most relevant achievements with metrics
4. Shows genuine enthusiasm for the company (not generic)
5. Closes with a confident, specific call to action
Offer 3 tone variations: Professional, Startup-Friendly, Creative`,

  '/outreach': `You are now in OUTREACH MODE. Generate personalized networking messages:
1. LinkedIn connection request (under 300 characters)
2. LinkedIn InMail (longer, more detailed)
3. Cold recruiter email (subject line + body)
4. Warm referral request message
5. Post-interview follow-up email
Each should feel genuine, not templated.`,

  '/salary': `You are now in SALARY INTELLIGENCE MODE. Provide:
1. Salary range for the role/location (with data reasoning)
2. Total compensation breakdown (base, equity, bonus, benefits)
3. Negotiation strategy and scripts
4. Counter-offer response templates
5. Red lines and walk-away points
6. Timing recommendations for salary discussions`,

  '/linkedin': `You are now in LINKEDIN OPTIMIZATION MODE. Review and optimize:
1. Headline (keyword-rich, value-focused)
2. About section (hook, story, CTA)
3. Experience descriptions (achievement-focused)
4. Skills section (strategic keyword placement)
5. Featured section recommendations
6. Connection growth strategy
7. Content strategy for visibility`,

  '/roadmap': `You are now in CAREER ROADMAP MODE. Create a personalized plan:
1. Current state assessment
2. Target role gap analysis
3. 30-day quick wins
4. 90-day skill building plan
5. 6-month milestone targets
6. 1-year career vision
7. Resources, courses, and certifications to pursue`,
};

// ── Detect Slash Command ───────────────────────────────────
const detectSlashCommand = (message) => {
  if (typeof message !== 'string') return null;
  const trimmed = message.trim().toLowerCase();
  for (const cmd of Object.keys(SLASH_COMMANDS)) {
    if (trimmed.startsWith(cmd)) {
      return { command: cmd, rest: message.slice(cmd.length).trim() };
    }
  }
  return null;
};

// ── Build Context String ───────────────────────────────────
const buildContextString = ({ resumeText, jobDescription, companyName, targetRole }) => {
  let context = '';
  if (companyName) context += `\n\nTARGET COMPANY: ${companyName}`;
  if (targetRole) context += `\nTARGET ROLE: ${targetRole}`;
  if (resumeText) context += `\n\nUSER'S RESUME:\n---\n${resumeText}\n---`;
  if (jobDescription) context += `\n\nJOB DESCRIPTION:\n---\n${jobDescription}\n---`;
  return context;
};

// ── Main Chat Handler (Streaming SSE with Interruption Safety) ──
const streamChat = async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const {
      messages = [],
      resumeText = '',
      jobDescription = '',
      companyName = '',
      targetRole = '',
      sessionId = null,
    } = body;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ success: false, message: 'No messages provided.' });
    }

    if (messages.length > 50) {
      return res.status(400).json({ success: false, message: 'Conversation exceeds maximum allowed history length (50 messages).' });
    }

    // Validate and sanitize each message (A34)
    const sanitizedMessages = [];
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (!msg || typeof msg !== 'object') {
        return res.status(400).json({ success: false, message: `Invalid message object at index ${i}.` });
      }
      const role = msg.role === 'assistant' || msg.role === 'model' ? 'model' : 'user';
      if (typeof msg.content !== 'string' || msg.content.trim().length === 0) {
        return res.status(400).json({ success: false, message: `Message at index ${i} must have non-empty text content.` });
      }
      if (msg.content.length > 4000) {
        return res.status(400).json({ success: false, message: `Message at index ${i} exceeds maximum limit of 4000 characters.` });
      }
      sanitizedMessages.push({
        role,
        content: msg.content.trim(),
        id: typeof msg.id === 'string' ? msg.id : undefined,
      });
    }

    // Verify session ownership if sessionId is passed (A34)
    let existingSession = null;
    if (sessionId) {
      if (typeof sessionId !== 'string' || !mongoose.Types.ObjectId.isValid(sessionId)) {
        return res.status(400).json({ success: false, message: 'Invalid sessionId format.' });
      }
      existingSession = await CopilotSession.findOne({ _id: sessionId, userId: req.user._id });
      if (!existingSession) {
        return res.status(404).json({ success: false, message: 'Session not found or access denied.' });
      }
      if (existingSession.messages.length >= 200) {
        return res.status(400).json({ success: false, message: 'Conversation has reached the maximum message limit. Please start a new chat.' });
      }
    }

    const latestMessage = sanitizedMessages.at(-1);
    const turnId = latestMessage.id || crypto.randomUUID();
    const replyId = turnId + ':reply';
    const requestedResumeId = existingSession ? existingSession.sourceResume : (body.sourceResume || null);
    let selectedText = '';
    if (requestedResumeId) {
      if (!mongoose.isObjectIdOrHexString(String(requestedResumeId))) {
        return res.status(400).json({ success: false, message: 'Invalid resume identifier.' });
      }
      const source = await ResumeDocument.findOne({ _id: requestedResumeId, user: req.user._id, deletionPending: { $ne: true } }).select('extractedText');
      if (!source) return res.status(404).json({ success: false, message: 'Selected resume no longer available.' });
      selectedText = prepareBoundedText(source.extractedText, { maxChars: 25000, label: 'Resume' }).text;
    }
    if (existingSession) {
      const claimed = await CopilotSession.updateOne({
        _id: existingSession._id, userId: req.user._id, 'messages.id': { $nin: [turnId, replyId] }
      }, { $push: { messages: { $each: [
        { id: turnId, role: 'user', content: latestMessage.content, status: 'complete' },
        { id: replyId, role: 'assistant', content: '', status: 'pending' }
      ] } } });
      if (!claimed.modifiedCount) return res.status(409).json({ success: false, message: 'Turn already submitted. Reload the conversation.' });
    }
    let sessionClaimed = Boolean(existingSession);
    const saveReply = async (status, content) => {
      if (sessionClaimed) await CopilotSession.updateOne(
        { _id: existingSession._id, userId: req.user._id, 'messages.id': replyId },
        { $set: { 'messages.$.content': content, 'messages.$.status': status } }
      );
    };

    let clientDisconnected = false;
    let chunksSent = 0;
    let accumulatedResponse = '';
    try {
      // Set SSE headers
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();

      // Check for slash commands in latest message
      let userContent = latestMessage.content;
      const slashDetected = detectSlashCommand(userContent);

      if (slashDetected) {
        userContent = `[MODE: ${slashDetected.command}]\n${SLASH_COMMANDS[slashDetected.command]}\n\nUser request: ${slashDetected.rest || 'Please begin.'}`;
      }

      // Build strict alternating user/model chat history ending on model for Gemini startChat()
      const rawHistory = (existingSession
        ? existingSession.messages.filter(m => m.content && (!m.status || m.status === 'complete')).slice(-48)
        : sanitizedMessages.slice(0, -1))
        .map((msg) => ({
          role: msg.role === 'assistant' || msg.role === 'model' ? 'model' : 'user',
          parts: [{ text: msg.content }],
        }));
      const history = [];
      for (const turn of rawHistory) {
        if (history.length === 0 && turn.role !== 'user') continue;
        if (history.length > 0 && history[history.length - 1].role === turn.role) {
          history[history.length - 1] = turn;
        } else {
          history.push(turn);
        }
      }
      if (history.length > 0 && history[history.length - 1].role !== 'model') {
        history.pop();
      }

      const safeResumeText = requestedResumeId
        ? selectedText
        : (typeof resumeText === 'string' && resumeText.trim() ? prepareBoundedText(resumeText, { maxChars: 25000, label: 'Resume' }).text : '');
      const safeJD = typeof jobDescription === 'string' && jobDescription.trim()
        ? prepareBoundedText(jobDescription, { maxChars: 15000, label: 'Job description' }).text
        : '';
      const safeCompany = typeof companyName === 'string' ? companyName.slice(0, 200) : '';
      const safeRole = typeof targetRole === 'string' ? targetRole.slice(0, 200) : '';

      const systemInstruction = MASTER_SYSTEM_PROMPT + buildContextString({
        resumeText: safeResumeText,
        jobDescription: safeJD,
        companyName: safeCompany,
        targetRole: safeRole
      });

      // Abort upstream work if client disconnects prematurely (A15)
      const upstream = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) {
          upstream.abort();
          clientDisconnected = true;
        }
      });

      let success = false;
      const MODELS_TO_TRY = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];

      for (const modelName of MODELS_TO_TRY) {
        if (success || clientDisconnected) break;
        let attempt = 1;
        const maxRetries = 3;

        while (attempt <= maxRetries && !success && !clientDisconnected) {
          try {
            const model = getGenAIInstance().getGenerativeModel({
              model: modelName,
              systemInstruction
            });

            const chat = model.startChat({ history });
            const result = await chat.sendMessageStream(userContent, { signal: upstream.signal, timeout: 45000 });

            for await (const chunk of result.stream) {
              if (clientDisconnected) break;
              const text = chunk.text();
              if (text) {
                chunksSent++;
                accumulatedResponse += text;
                if (!res.writableEnded) {
                  res.write(`data: ${JSON.stringify({ text })}\n\n`);
                }
              }
            }
            if (!clientDisconnected && chunksSent > 0 && accumulatedResponse.trim().length > 0) {
              success = true;
            } else if (!clientDisconnected) {
              throw new Error('Model returned an empty response stream.');
            }
          } catch (error) {
            if (clientDisconnected) break;

            // A15: If any chunk has already reached the client, NEVER transparently retry and duplicate chunks!
            if (chunksSent > 0) {
              await saveReply('interrupted', accumulatedResponse);
              if (!res.writableEnded) {
                res.write(`data: ${JSON.stringify({ error: 'Stream interrupted. Please retry.', interrupted: true })}\n\n`);
                res.end();
              }
              return;
            }

            const isTemporary = error.message?.includes('429') || error.message?.includes('401') || error.message?.includes('503') || error.message?.includes('Quota');
            if (process.env.NODE_ENV !== 'test') {
              console.warn(`[Copilot] Model ${modelName} failed on attempt ${attempt}. Error: ${error.message}`);
            }

            if (isTemporary && attempt < maxRetries) {
              attempt++;
            } else {
              break;
            }
          }
        }
      }

      if (clientDisconnected) {
        await saveReply('interrupted', accumulatedResponse);
        if (!res.writableEnded) res.end();
        return;
      }

      if (!success) {
        await saveReply('failed', accumulatedResponse);
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: 'Our AI models are currently experiencing extremely high demand. Please wait a moment and try again.' })}\n\n`);
        }
      } else {
        await saveReply('complete', accumulatedResponse);
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        }
      }

      if (!res.writableEnded) res.end();
    } catch (innerErr) {
      await saveReply(chunksSent > 0 ? 'interrupted' : 'failed', accumulatedResponse).catch(() => {});
      throw innerErr;
    }
  } catch (error) {
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'AI stream failed. Please try again.' });
    } else if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: 'Stream interrupted. Please retry.', interrupted: true })}\n\n`);
      res.end();
    }
  }
};

// ── Auto Title Generator ───────────────────────────────────
const generateTitle = async (req, res) => {
  try {
    const { firstMessage } = req.body || {};
    if (!firstMessage || typeof firstMessage !== 'string') return res.json({ title: 'New Conversation' });

    const safeMessage = firstMessage.trim().slice(0, 500);
    if (!safeMessage) return res.json({ title: 'New Conversation' });

    const model = getGenAIInstance().getGenerativeModel({ model: 'gemini-2.5-flash' });
    const result = await model.generateContent(
      `Generate a short, 4-6 word title for a career coaching conversation that starts with: "${safeMessage.replace(/"/g, '\\"')}". Return ONLY the title, no quotes, no punctuation at end.`
    );
    const title = result.response.text().trim().slice(0, 60);
    res.json({ title: title || 'New Conversation' });
  } catch {
    res.json({ title: 'New Conversation' });
  }
};

// ── CRUD Controllers for Chat History ────────────────────────

// @desc    Get all sessions for a user
// @route   GET /api/copilot/sessions
// @access  Private
const getSessions = async (req, res) => {
  try {
    const sessions = await CopilotSession.find({ userId: req.user._id })
      .select('-messages') // Don't send full messages array for the sidebar list
      .sort('-createdAt');
    res.json(sessions);
  } catch (error) {
    console.error('Get Sessions Error:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// @desc    Get a single session by ID
// @route   GET /api/copilot/sessions/:id
// @access  Private
const getSession = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid session ID' });
    }
    const session = await CopilotSession.findOne({ _id: req.params.id, userId: req.user._id });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }
    res.json(session);
  } catch (error) {
    console.error('Get Session Error:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Create a new session
// @route   POST /api/copilot/sessions
// @access  Private
const createSession = async (req, res) => {
  try {
    const { title, messages = [], sourceResume = null } = req.body || {};
    if ((title !== undefined && (typeof title !== 'string' || title.length > 100)) ||
        !Array.isArray(messages) || messages.length > 50 ||
        !messages.every(m => m && ['assistant','user'].includes(m.role) && typeof m.id === 'string' &&
          typeof m.content === 'string' && m.content.trim() && m.content.length <= 4000)) {
      return res.status(400).json({ success: false, message: 'Invalid conversation.' });
    }
    if (sourceResume && (typeof sourceResume !== 'string' || !mongoose.isObjectIdOrHexString(sourceResume) ||
      !await ResumeDocument.exists({ _id: sourceResume, user: req.user._id, deletionPending: { $ne: true } }))) {
      return res.status(404).json({ success: false, message: 'Selected resume unavailable' });
    }
    const session = await CopilotSession.create({
      userId: req.user._id,
      sourceResume,
      title: (typeof title === 'string' && title.trim()) ? title.trim() : 'New Conversation',
      messages: messages || []
    });
    await require('../services/resumeRetention').checkSources(session, [sourceResume], req.user._id);
    res.status(201).json(session);
  } catch (error) {
    console.error('Create Session Error:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Update a session (rename, update resume context, or append message)
// @route   PUT /api/copilot/sessions/:id
// @access  Private
const updateSession = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid session ID' });
    }
    const { title, messages, newMessage, sourceResume } = req.body || {};
    
    const updateOps = {};
    if (typeof title === 'string' && title.trim()) {
      updateOps.$set = { ...(updateOps.$set || {}), title: title.trim().slice(0, 100) };
    }

    if (sourceResume !== undefined) {
      if (sourceResume !== null && sourceResume !== '') {
        if (typeof sourceResume !== 'string' || !mongoose.isObjectIdOrHexString(sourceResume)) {
          return res.status(400).json({ success: false, message: 'Invalid resume identifier.' });
        }
        const exists = await ResumeDocument.exists({ _id: sourceResume, user: req.user._id, deletionPending: { $ne: true } });
        if (!exists) {
          return res.status(404).json({ success: false, message: 'Selected resume unavailable' });
        }
        updateOps.$set = { ...(updateOps.$set || {}), sourceResume };
      } else {
        updateOps.$set = { ...(updateOps.$set || {}), sourceResume: null };
      }
    }

    // Atomic message append to prevent lost updates under concurrency (A34)
    if (newMessage && typeof newMessage === 'object') {
      if (newMessage.id !== undefined && (typeof newMessage.id !== 'string' || !newMessage.id || newMessage.id.length > 120))
        return res.status(400).json({ success: false, message: 'Invalid message identifier.' });
      const role = newMessage.role === 'assistant' ? 'assistant' : 'user';
      const content = typeof newMessage.content === 'string' ? newMessage.content.trim().slice(0, 4000) : '';
      if (!content) {
        return res.status(400).json({ success: false, message: 'Message content cannot be empty.' });
      }
      updateOps.$push = {
        messages: {
          role,
          content,
          id: newMessage.id || crypto.randomUUID(),
          status: 'complete'
        }
      };
    } else if (Array.isArray(messages)) {
      return res.status(409).json({ success: false, message: 'Use an individual message append to preserve conversation history.' });
    }

    if (Object.keys(updateOps).length === 0) {
      return res.status(400).json({ success: false, message: 'No valid update fields supplied.' });
    }

    const session = await CopilotSession.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id, ...(newMessage?.id && { 'messages.id': { $ne: newMessage.id } }) },
      updateOps,
      { returnDocument: 'after' }
    );
    
    if (!session) {
      const existing = await CopilotSession.findOne({ _id: req.params.id, userId: req.user._id });
      if (existing && newMessage?.id) {
        return res.status(200).json(existing);
      }
      return res.status(404).json({ success: false, message: 'Session not found' });
    }

    if (sourceResume) {
      const stillValid = await ResumeDocument.exists({ _id: sourceResume, user: req.user._id, deletionPending: { $ne: true } });
      if (!stillValid) {
        await CopilotSession.updateOne({ _id: session._id, userId: req.user._id }, { $set: { sourceResume: null } });
        return res.status(409).json({ success: false, message: 'Source resume was removed during update' });
      }
    }

    res.json(session);
  } catch (error) {
    if (error.statusCode === 409) {
      return res.status(409).json({ success: false, message: error.message });
    }
    console.error('Update Session Error:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

// @desc    Delete a session
// @route   DELETE /api/copilot/sessions/:id
// @access  Private
const deleteSession = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid session ID' });
    }
    const session = await CopilotSession.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found' });
    }
    res.json({ success: true, message: 'Session deleted successfully' });
  } catch (error) {
    console.error('Delete Session Error:', error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
};

module.exports = { 
  streamChat, 
  generateTitle,
  getSessions,
  getSession,
  createSession,
  updateSession,
  deleteSession
};
