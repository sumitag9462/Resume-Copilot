// src/components/copilot/RightPanel.jsx
import { motion, AnimatePresence } from 'framer-motion';
import { Target, FileText, BrainCircuit, Zap, MessageSquare, AlertTriangle, ChevronRight } from 'lucide-react';

const QuickAction = ({ icon: Icon, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg border border-white/[0.04] bg-white/[0.02]
               hover:bg-[#181C24] hover:border-white/[0.08] transition-all duration-200 group"
  >
    <div className="flex items-center gap-2.5">
      <div className="p-1.5 rounded-md bg-accent-violet/10 text-accent-violet group-hover:bg-accent-violet/20 transition-colors">
        <Icon className="w-3.5 h-3.5" />
      </div>
      <span className="text-xs font-medium text-text-secondary group-hover:text-text-primary transition-colors">{label}</span>
    </div>
    <ChevronRight className="w-3.5 h-3.5 text-text-muted group-hover:text-accent-violet-light transition-colors" />
  </button>
);

export default function RightPanel({ isOpen, activeContext = {}, onAction }) {
  const { resume, sourceResumeDeleted, sessionTitle, messageCount = 0 } = activeContext;
  const resumeLabel = resume?.originalName || resume?.fileName;
  const uploadedDate = resume?.createdAt ? new Date(resume.createdAt).toLocaleDateString() : null;

  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div
          className="w-80 h-full border-l border-white/[0.06] bg-[#0A0B0F]/90 flex flex-col flex-shrink-0"
          initial={{ width: 0, opacity: 0 }}
          animate={{ width: 320, opacity: 1 }}
          exit={{ width: 0, opacity: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          style={{ backdropFilter: 'blur(16px)' }}
        >
          {/* Header */}
          <div className="p-4 border-b border-white/[0.06]">
            <h2 className="text-sm font-semibold text-text-primary flex items-center gap-2">
              <Zap className="w-4 h-4 text-accent-violet" />
              Workspace Context
            </h2>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-6" style={{ scrollbarWidth: 'none' }}>
            {/* Active Context Status */}
            <div>
              <h3 className="text-[10px] uppercase tracking-widest text-text-muted font-bold mb-3">Attached Résumé</h3>
              {sourceResumeDeleted ? (
                <div className="flex items-start gap-3 p-3 rounded-xl border border-amber-500/30 bg-amber-500/10">
                  <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium text-amber-200 leading-tight mb-0.5">Linked résumé removed</p>
                    <p className="text-[11px] text-amber-300/80">Select another résumé above or continue with generic career guidance.</p>
                  </div>
                </div>
              ) : resumeLabel ? (
                <div className="flex items-start gap-3 p-3 rounded-xl border border-white/[0.06] bg-[#111318]">
                  <FileText className="w-4 h-4 text-accent-teal mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text-primary leading-tight mb-0.5 truncate">{resumeLabel}</p>
                    <p className="text-[11px] text-text-muted">
                      {(resume?.fileType || 'document').toUpperCase()} {uploadedDate ? `· Uploaded ${uploadedDate}` : ''}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 p-3 rounded-xl border border-white/[0.06] bg-[#111318]">
                  <MessageSquare className="w-4 h-4 text-accent-violet mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-medium text-text-primary leading-tight mb-0.5">Generic Career Guidance</p>
                    <p className="text-[11px] text-text-muted">No résumé attached to this conversation.</p>
                  </div>
                </div>
              )}
            </div>

            {/* Session Info */}
            <div>
              <h3 className="text-[10px] uppercase tracking-widest text-text-muted font-bold mb-3">Conversation State</h3>
              <div className="p-3 rounded-xl border border-white/[0.06] bg-[#111318] space-y-1.5">
                <p className="text-xs font-medium text-text-primary truncate">{sessionTitle || 'New conversation'}</p>
                <p className="text-[11px] text-text-muted">{messageCount} {messageCount === 1 ? 'message' : 'messages'} saved</p>
              </div>
            </div>

            {/* Quick Actions */}
            <div>
              <h3 className="text-[10px] uppercase tracking-widest text-text-muted font-bold mb-3">Workspace Tools</h3>
              <div className="space-y-2">
                <QuickAction icon={Target} label="Open ATS Analyzer" onClick={() => onAction('/analyzer')} />
                <QuickAction icon={FileText} label="Enhance Resume Bullets" onClick={() => onAction('/resume-boost')} />
                <QuickAction icon={BrainCircuit} label="Practice Interview Questions" onClick={() => onAction('/interview-prep')} />
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
