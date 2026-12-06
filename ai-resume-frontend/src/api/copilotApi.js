import { readChatStream } from './readChatStream';
// src/api/copilotApi.js
// Streams AI response from the copilot endpoint using fetch + ReadableStream

const getToken = () => localStorage.getItem('token');

const API_BASE = import.meta.env.VITE_API_URL || '/api';

async function parseErrorAndHandleAuth(res, fallbackMessage) {
  const errBody = await res.json().catch(() => ({ message: fallbackMessage }));
  if (errBody?.code === 'VERIFICATION_REQUIRED' && typeof window !== 'undefined' && !window.location.pathname.startsWith('/verify-email')) {
    window.location.assign('/verify-email');
  }
  if (res.status === 401 && typeof window !== 'undefined') {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    const authPages = ['/login', '/register', '/verify-email', '/forgot-password', '/reset-password'];
    if (!authPages.some(p => window.location.pathname.includes(p))) {
      window.location.href = '/login';
    }
  }
  return errBody?.message || errBody?.error || fallbackMessage;
}

/**
 * Streams a copilot chat response.
 * @param {object} payload - { messages, sessionId, sourceResume, resumeText, jobDescription, companyName, targetRole }
 * @param {function} onChunk - called with each text chunk as it arrives
 * @param {function} onDone  - called when the stream finishes
 * @param {function} onError - called on error
 * @returns {AbortController} — call .abort() to stop the stream
 */
export const streamCopilotChat = (payload, onChunk, onDone, onError) => {
  const controller = new AbortController();

  const token = getToken();

  fetch(`${API_BASE}/copilot/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
    signal: controller.signal,
  })
    .then(async (res) => {
      if (!res.ok) {
        const message = await parseErrorAndHandleAuth(res, 'AI stream failed');
        onError(message);
        return;
      }

      await readChatStream(res.body, onChunk);
      onDone();
    })
    .catch((err) => {
      if (err.name !== 'AbortError') onError(err.message || 'Connection interrupted.');
    });

  return controller;
};

/**
 * Generates a short title for a conversation from its first message.
 */
export const generateConversationTitle = async (firstMessage) => {
  try {
    const token = getToken();
    const res = await fetch(`${API_BASE}/copilot/title`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ firstMessage }),
    });
    if (!res.ok) return 'New Conversation';
    const data = await res.json();
    return data.title || 'New Conversation';
  } catch {
    return 'New Conversation';
  }
};

// ── CRUD History API ───────────────────────────────────────

export const getSessions = async () => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/copilot/sessions`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  if (!res.ok) throw new Error(await parseErrorAndHandleAuth(res, 'Failed to fetch sessions'));
  return res.json();
};

export const getSession = async (id) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/copilot/sessions/${id}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  if (!res.ok) throw new Error(await parseErrorAndHandleAuth(res, 'Failed to fetch session'));
  return res.json();
};

export const createSession = async (title, messages = [], sourceResume = null) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/copilot/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ title, messages, sourceResume })
  });
  if (!res.ok) throw new Error(await parseErrorAndHandleAuth(res, 'Failed to create session'));
  return res.json();
};

export const updateSession = async (id, payload) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/copilot/sessions/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(await parseErrorAndHandleAuth(res, 'Failed to update session'));
  return res.json();
};

export const deleteSession = async (id) => {
  const token = getToken();
  const res = await fetch(`${API_BASE}/copilot/sessions/${id}`, {
    method: 'DELETE',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  });
  if (!res.ok) throw new Error(await parseErrorAndHandleAuth(res, 'Failed to delete session'));
  return res.json();
};
