// src/pages/CopilotPage.jsx
import { useState, useRef, useEffect } from 'react';
import { getAllResumes } from '../api/resumeApi';
import CopilotLayout from '../components/copilot/CopilotLayout';
import MessageList from '../components/copilot/MessageList';
import InputComposer from '../components/copilot/InputComposer';
import { streamCopilotChat, getSession, getSessions, createSession, updateSession, deleteSession } from '../api/copilotApi';
import DashboardLayout from '../components/layout/DashboardLayout';
import toast from 'react-hot-toast';

export default function CopilotPage() {
  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  
  // Chat History State
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  
  const abortControllerRef = useRef(null);

  const [resumes, setResumes] = useState([]);
  const [sourceResume, setSourceResume] = useState('');
  const [loadingDetail, setLoadingDetail] = useState(false);
  const epoch = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    const sessionEpoch = epoch;
    let mounted = true;
    Promise.all([getSessions(), getAllResumes()]).then(([history, library]) => {
      if (mounted) { setSessions(history); setResumes(library.resumes || []); }
    }).catch(() => { if (mounted) toast.error('Could not load workspace'); });
    return () => { mounted = false; sessionEpoch.current++; abortControllerRef.current?.abort(); };
  }, []);

  const handleSelectSession = async (session) => {
    const generation = ++epoch.current;
    abortControllerRef.current?.abort();
    busy.current = false;
    setIsStreaming(false);
    setStreamingContent('');
    setMessages([]);
    setActiveSessionId(session._id);
    setLoadingDetail(true);
    try {
      const detail = await getSession(session._id);
      if (generation !== epoch.current) return;
      setMessages(detail.messages);
      setSourceResume(detail.sourceResume || '');
      setLoadingDetail(false);
    } catch { if (generation === epoch.current) toast.error('Could not load conversation. Select it to retry.'); }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    epoch.current++;
    busy.current = false;
    setIsStreaming(false);
    setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'assistant', content: streamingContent, status: 'interrupted' }]);
    setStreamingContent('');
  };

  const handleSend = async content => {
    if (busy.current || loadingDetail || !content.trim()) return;
    busy.current = true;
    const generation = ++epoch.current;
    setIsStreaming(true);
    setStreamingContent('');
    const message = { id: crypto.randomUUID(), role: 'user', content };
    setMessages(prev => [...prev, message]);
    try {
      let id = activeSessionId;
      if (!id) {
        const session = await createSession(content.slice(0, 60), [], sourceResume || null);
        if (generation !== epoch.current) return;
        id = session._id;
        setActiveSessionId(id);
        setSessions(prev => [session, ...prev]);
      }
      const finish = async error => {
        if (generation !== epoch.current) return;
        if (error) toast.error(error);
        await handleSelectSession({ _id: id });
      };
      abortControllerRef.current = streamCopilotChat({ messages: [message], sessionId: id },
        text => { if (generation === epoch.current) setStreamingContent(prev => prev + text); },
        () => finish(), finish);
    } catch {
      if (generation !== epoch.current) return;
      busy.current = false; setIsStreaming(false);
      toast.error('Could not start conversation. Please retry.');
    }
  };
  const handleRegenerate = index => {
    const question = messages[index - 1];
    if (question?.role === 'user') handleSend(question.content);
  };
  const handleAction = handleSend;
  const handleNewChat = () => {
    epoch.current++; abortControllerRef.current?.abort(); busy.current = false;
    setActiveSessionId(null); setLoadingDetail(false); setMessages([]); setStreamingContent('');
    setIsStreaming(false); setSourceResume('');
  };

  const handleDeleteSession = async (id) => {
    try {
      await deleteSession(id);
      setSessions(prev => prev.filter(s => s._id !== id));
      if (activeSessionId === id) {
        handleNewChat();
      }
      toast.success('Chat deleted');
    } catch (err) {
      toast.error('Failed to delete chat');
    }
  };

  const handleRenameSession = async (id, newTitle) => {
    try {
      await updateSession(id, { title: newTitle });
      setSessions(prev => prev.map(s => s._id === id ? { ...s, title: newTitle } : s));
    } catch (err) {
      toast.error('Failed to rename chat');
    }
  };

  return (
    <DashboardLayout fullScreen={true}>
      <CopilotLayout 
        onNewChat={handleNewChat} 
        activeContext={{}} 
        onQuickAction={handleAction}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onRenameSession={handleRenameSession}
      >
        <div className="flex-1 flex flex-col h-full bg-[#0A0B0F] relative">
          <div className="absolute top-0 left-0 right-0 h-24 bg-gradient-to-b from-[#111318] to-transparent pointer-events-none z-10" />
          <label className="relative z-10 p-2 text-sm text-text-primary">Résumé context
            <select value={sourceResume} disabled={!!activeSessionId || isStreaming || loadingDetail} onChange={e => setSourceResume(e.target.value)}>
              <option value="">Generic career guidance</option>
              {resumes.map(r => <option key={r._id} value={r._id}>{r.originalName}</option>)}
            </select>
          </label>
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
                disabled={loadingDetail}
              />
            </div>
          </div>
        </div>
      </CopilotLayout>
    </DashboardLayout>
  );
}
