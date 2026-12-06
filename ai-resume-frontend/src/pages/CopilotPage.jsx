// src/pages/CopilotPage.jsx
import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllResumes } from '../api/resumeApi';
import CopilotLayout from '../components/copilot/CopilotLayout';
import MessageList from '../components/copilot/MessageList';
import InputComposer from '../components/copilot/InputComposer';
import { streamCopilotChat, getSession, getSessions, createSession, updateSession, deleteSession } from '../api/copilotApi';
import DashboardLayout from '../components/layout/DashboardLayout';
import toast from 'react-hot-toast';

export default function CopilotPage() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');

  // Chat History State
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);

  const abortControllerRef = useRef(null);

  const [resumes, setResumes] = useState([]);
  const [resumesLoaded, setResumesLoaded] = useState(false);
  const [sourceResume, setSourceResume] = useState('');
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [workspaceError, setWorkspaceError] = useState('');
  const epoch = useRef(0);
  const busy = useRef(false);

  const loadWorkspace = async (isActiveCheck = () => true) => {
    setWorkspaceError('');
    try {
      const [history, library] = await Promise.all([getSessions(), getAllResumes()]);
      if (!isActiveCheck()) return;
      setSessions(Array.isArray(history) ? history : []);
      setResumes(library.resumes || []);
      setResumesLoaded(true);
    } catch {
      if (!isActiveCheck()) return;
      setWorkspaceError('Could not load saved conversations or resumes.');
      toast.error('Could not load workspace');
    }
  };

  useEffect(() => {
    const sessionEpoch = epoch;
    let mounted = true;
    loadWorkspace(() => mounted);
    return () => {
      mounted = false;
      sessionEpoch.current++;
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSelectSession = async (session) => {
    const generation = ++epoch.current;
    abortControllerRef.current?.abort();
    busy.current = false;
    setIsStreaming(false);
    setStreamingContent('');
    setMessages([]);
    setDetailError('');
    setActiveSessionId(session._id);
    setLoadingDetail(true);
    try {
      const detail = await getSession(session._id);
      if (generation !== epoch.current) return;
      setMessages(detail.messages || []);
      setSourceResume(detail.sourceResume || '');
      setDetailError('');
      setLoadingDetail(false);
    } catch {
      if (generation === epoch.current) {
        setLoadingDetail(false);
        setDetailError('Could not load this conversation. Please retry before sending messages.');
        toast.error('Could not load conversation. Select Retry to try again.');
      }
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    epoch.current++;
    busy.current = false;
    setIsStreaming(false);
    setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'assistant', content: streamingContent, status: 'interrupted' }]);
    setStreamingContent('');
  };

  const handleSourceResumeChange = async (nextId) => {
    const previousId = sourceResume;
    setSourceResume(nextId);
    if (!activeSessionId) return;
    try {
      const updated = await updateSession(activeSessionId, { sourceResume: nextId || null });
      setSessions(prev => prev.map(s => (s._id === activeSessionId ? { ...s, sourceResume: updated.sourceResume ?? (nextId || null) } : s)));
      toast.success(nextId ? 'Conversation resume context updated' : 'Switched to generic career guidance');
    } catch {
      setSourceResume(previousId);
      toast.error('Could not update session resume context');
    }
  };

  const handleSend = async content => {
    if (busy.current || loadingDetail || detailError || !content.trim()) return;
    busy.current = true;
    const generation = ++epoch.current;
    setIsStreaming(true);
    setStreamingContent('');
    const effectiveSourceResume = sourceResumeDeleted ? null : (sourceResume || null);
    const message = { id: crypto.randomUUID(), role: 'user', content };
    try {
      let id = activeSessionId;
      if (!id) {
        const session = await createSession(content.slice(0, 60), [], effectiveSourceResume);
        if (generation !== epoch.current) return;
        id = session._id;
        setActiveSessionId(id);
        setSessions(prev => [session, ...prev]);
        if (sourceResumeDeleted) setSourceResume('');
      }
      setMessages(prev => [...prev, message]);
      const finish = async error => {
        if (generation !== epoch.current) return;
        if (error) toast.error(error);
        await handleSelectSession({ _id: id });
      };
      abortControllerRef.current = streamCopilotChat(
        { messages: [message], sessionId: id, sourceResume: effectiveSourceResume },
        text => { if (generation === epoch.current) setStreamingContent(prev => prev + text); },
        () => finish(),
        finish
      );
    } catch {
      if (generation !== epoch.current) return;
      busy.current = false;
      setIsStreaming(false);
      toast.error('Could not start conversation. Please retry.');
    }
  };

  const handleRegenerate = index => {
    const question = messages[index - 1];
    if (question?.role === 'user') handleSend(question.content);
  };

  const handleAction = (action) => {
    if (typeof action === 'string') {
      if (action.startsWith('/')) {
        navigate(action);
      } else {
        handleSend(action);
      }
    }
  };

  const handleNewChat = () => {
    epoch.current++;
    abortControllerRef.current?.abort();
    busy.current = false;
    setActiveSessionId(null);
    setLoadingDetail(false);
    setDetailError('');
    setMessages([]);
    setStreamingContent('');
    setIsStreaming(false);
    setSourceResume('');
  };

  const handleDeleteSession = async (id) => {
    try {
      await deleteSession(id);
      setSessions(prev => prev.filter(s => s._id !== id));
      if (activeSessionId === id) {
        handleNewChat();
      }
      toast.success('Chat deleted');
    } catch {
      toast.error('Failed to delete chat');
    }
  };

  const handleRenameSession = async (id, newTitle) => {
    try {
      await updateSession(id, { title: newTitle });
      setSessions(prev => prev.map(s => s._id === id ? { ...s, title: newTitle } : s));
    } catch {
      toast.error('Failed to rename chat');
    }
  };

  const activeSession = sessions.find(s => s._id === activeSessionId);
  const selectedResumeObj = resumes.find(r => r._id === sourceResume) || null;
  const sourceResumeDeleted = Boolean(sourceResume && resumesLoaded && !selectedResumeObj);

  return (
    <DashboardLayout fullScreen={true}>
      <CopilotLayout
        onNewChat={handleNewChat}
        activeContext={{
          resume: selectedResumeObj,
          sourceResumeId: sourceResume,
          sourceResumeDeleted,
          sessionTitle: activeSession?.title || '',
          messageCount: messages.length,
        }}
        onQuickAction={handleAction}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onRenameSession={handleRenameSession}
      >
        <div className="flex-1 flex flex-col h-full bg-[#0A0B0F] relative">
          <div className="absolute top-0 left-0 right-0 h-24 bg-gradient-to-b from-[#111318] to-transparent pointer-events-none z-10" />
          <div className="relative z-10 px-4 py-2.5 border-b border-white/[0.06] bg-[#0A0B0F]/80 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="copilot-resume-context" className="text-xs font-medium text-text-secondary flex items-center gap-2">
              <span>Résumé context</span>
              <select
                id="copilot-resume-context"
                value={selectedResumeObj ? sourceResume : ''}
                disabled={isStreaming || loadingDetail}
                onChange={e => handleSourceResumeChange(e.target.value)}
                className="bg-[#111318] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-accent-violet"
              >
                <option value="">Generic career guidance</option>
                {resumes.map(r => <option key={r._id} value={r._id}>{r.originalName}</option>)}
              </select>
            </label>
            {sourceResumeDeleted && (
              <span className="text-xs text-amber-400">
                Linked résumé was removed — using generic career guidance unless you attach another.
              </span>
            )}
          </div>

          {(workspaceError || detailError) && (
            <div role="alert" className="mx-4 mt-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center justify-between gap-3">
              <span>{detailError || workspaceError}</span>
              <button
                type="button"
                onClick={() => (detailError && activeSessionId ? handleSelectSession({ _id: activeSessionId }) : loadWorkspace())}
                className="px-3 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-white font-medium shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          <MessageList
            messages={messages}
            isStreaming={isStreaming}
            streamingContent={streamingContent}
            onPrompt={handleAction}
            onRegenerate={handleRegenerate}
          />
          <div className="shrink-0 bg-gradient-to-t from-[#0A0B0F] via-[#0A0B0F] to-transparent pt-6 z-20">
            <div className="max-w-3xl mx-auto w-full">
              <InputComposer
                onSend={handleSend}
                onStop={handleStop}
                isStreaming={isStreaming}
                disabled={loadingDetail || Boolean(detailError)}
              />
            </div>
          </div>
        </div>
      </CopilotLayout>
    </DashboardLayout>
  );
}
