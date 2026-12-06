import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrainCircuit, RefreshCw, Trash2, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import DashboardLayout from '../components/layout/DashboardLayout';
import GlassCard from '../components/ui/GlassCard';
import { getAllResumes } from '../api/resumeApi';
import {
  generateInterviewQuestions,
  regenerateInterviewQuestions,
  getInterviewHistory,
  deleteInterviewHistory
} from '../api/featureApi';

export default function InterviewPrepPage() {
  const [resumes, setResumes] = useState([]);
  const [history, setHistory] = useState([]);
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState({ resumeId: '', role: '', jobDescription: '', difficulty: 'Mixed', category: 'Mixed' });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([getAllResumes(), getInterviewHistory()])
      .then(([library, previous]) => {
        if (!active) return;
        const list = library.resumes || [];
        setResumes(list);
        setHistory(previous.history || []);
        setForm(prev => ({ ...prev, resumeId: prev.resumeId || list[0]?._id || '' }));
      })
      .catch(() => {
        if (active) setError('Could not load your interview workspace.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reload]);

  const change = event => setForm(prev => ({ ...prev, [event.target.name]: event.target.value }));

  async function generate(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const data = await generateInterviewQuestions(form);
      const item = {
        ...data,
        _id: data.historyId,
        role: form.role.trim() || 'Job description practice',
        difficulty: form.difficulty,
        category: form.category
      };
      setCurrent(item);
      setHistory(prev => [item, ...prev]);
      toast.success('Interview questions generated.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not generate questions. Please retry.');
    } finally {
      setPending(false);
    }
  }

  async function handleRegenerate() {
    if (!current?._id || regenerating) return;
    setRegenerating(true);
    setError('');
    try {
      const data = await regenerateInterviewQuestions({ historyId: current._id });
      const updated = { ...current, ...data, _id: data.historyId || current._id };
      setCurrent(updated);
      setHistory(prev => prev.map(item => (item._id === updated._id ? updated : item)));
      toast.success('Fresh interview questions generated.');
    } catch (err) {
      const msg = err.response?.data?.message || 'Could not regenerate questions.';
      setError(msg);
      toast.error(msg);
    } finally {
      setRegenerating(false);
    }
  }

  async function handleDelete(id) {
    if (!id || deletingId) return;
    setDeletingId(id);
    try {
      await deleteInterviewHistory(id);
      setHistory(prev => prev.filter(item => item._id !== id));
      if (current?._id === id) setCurrent(null);
      toast.success('Interview session removed.');
    } catch {
      toast.error('Failed to delete interview session.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <DashboardLayout title="Interview Prep">
      <section className="mx-auto max-w-5xl space-y-6 p-2 sm:p-5 text-white">
        <GlassCard className="p-6 sm:p-8">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-violet/15 text-accent-violet-light border border-accent-violet/30">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold font-display">Interview practice</h1>
              <p className="text-sm text-slate-400 mt-1">
                Generate tailored technical, behavioral, and project questions grounded in your résumé and target role. Open each answer after you practise.
              </p>
            </div>
          </div>
        </GlassCard>

        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => setReload(n => n + 1)}
              className="rounded-lg border border-rose-400/30 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500/20"
            >
              Reload workspace
            </button>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[400px_1fr] items-start">
          <div className="space-y-6">
            <GlassCard className="p-6">
              {loading ? (
                <p role="status" className="text-sm text-slate-400">Loading interviews…</p>
              ) : resumes.length === 0 ? (
                <div className="space-y-3 text-sm text-amber-200">
                  <p>Upload a résumé first so interview questions can be personalized to your background.</p>
                  <Link to="/resumes" className="inline-block font-semibold underline text-accent-teal">
                    Upload a résumé to begin
                  </Link>
                </div>
              ) : (
                <form className="grid gap-4" onSubmit={generate}>
                  <div>
                    <label htmlFor="interview-resume" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Résumé
                    </label>
                    <select
                      id="interview-resume"
                      name="resumeId"
                      value={form.resumeId}
                      onChange={change}
                      className="w-full rounded-xl border border-white/10 bg-[#111318] px-3.5 py-2.5 text-sm text-white outline-none focus:border-accent-violet"
                    >
                      {resumes.map(r => (
                        <option key={r._id} value={r._id} className="bg-[#111318] text-white">
                          {r.originalName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="interview-role" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Target role
                    </label>
                    <input
                      id="interview-role"
                      name="role"
                      maxLength={120}
                      required={!form.jobDescription.trim()}
                      placeholder="e.g. Backend Engineer"
                      value={form.role}
                      onChange={change}
                      className="w-full rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-accent-violet"
                    />
                  </div>

                  <div>
                    <label htmlFor="interview-jd" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Job description
                    </label>
                    <textarea
                      id="interview-jd"
                      name="jobDescription"
                      rows={4}
                      maxLength={15000}
                      required={!form.role.trim()}
                      placeholder="Optional when target role is filled, or paste the job description..."
                      value={form.jobDescription}
                      onChange={change}
                      className="w-full rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-white placeholder-slate-500 outline-none focus:border-accent-violet resize-y"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="interview-difficulty" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Difficulty
                      </label>
                      <select
                        id="interview-difficulty"
                        name="difficulty"
                        value={form.difficulty}
                        onChange={change}
                        className="w-full rounded-xl border border-white/10 bg-[#111318] px-3 py-2.5 text-sm text-white outline-none focus:border-accent-violet"
                      >
                        {['Mixed', 'Easy', 'Medium', 'Hard'].map(x => (
                          <option key={x} value={x} className="bg-[#111318] text-white">{x}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="interview-category" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Question category
                      </label>
                      <select
                        id="interview-category"
                        name="category"
                        value={form.category}
                        onChange={change}
                        className="w-full rounded-xl border border-white/10 bg-[#111318] px-3 py-2.5 text-sm text-white outline-none focus:border-accent-violet"
                      >
                        {['Mixed', 'Technical', 'Behavioral', 'Project'].map(x => (
                          <option key={x} value={x} className="bg-[#111318] text-white">{x}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={pending}
                    className="btn-primary w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-50"
                  >
                    {pending ? 'Generating…' : 'Generate questions'}
                  </button>
                </form>
              )}
            </GlassCard>

            <GlassCard className="p-6">
              <h2 className="text-base font-bold text-white mb-3">Saved interviews</h2>
              {history.length ? (
                <ul className="space-y-2">
                  {history.map(item => (
                    <li key={item._id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setCurrent(item)}
                        className={`text-left text-sm font-medium truncate flex-1 hover:text-accent-violet-light ${current?._id === item._id ? 'text-accent-teal' : 'text-slate-200'}`}
                      >
                        {item.role}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.role} session`}
                        onClick={() => handleDelete(item._id)}
                        disabled={deletingId === item._id}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">Your generated questions will appear here.</p>
              )}
            </GlassCard>
          </div>

          <div className="space-y-4">
            {current ? (
              <GlassCard className="p-6" aria-label="Practice questions">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.06]">
                  <div>
                    <h2 className="text-xl font-bold text-white">{current.role}</h2>
                    {typeof current.matchPercentage === 'number' && (
                      <p className="text-xs text-accent-teal font-semibold mt-1">
                        Role Alignment Estimate: {current.matchPercentage}%
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleRegenerate}
                    disabled={regenerating}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                    {regenerating ? 'Regenerating…' : 'Regenerate set'}
                  </button>
                </div>

                {current.truncationNotice && (
                  <p role="status" className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                    {current.truncationNotice}
                  </p>
                )}

                {(current.strongSkills?.length > 0 || current.weakSkills?.length > 0) && (
                  <div className="grid sm:grid-cols-2 gap-3 my-4">
                    {current.strongSkills?.length > 0 && (
                      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 mb-2 flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Strong Skills
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {current.strongSkills.map((s, i) => (
                            <span key={i} className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-200">{s}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {current.weakSkills?.length > 0 && (
                      <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400 mb-2 flex items-center gap-1">
                          <Sparkles className="h-3.5 w-3.5" /> Focus Areas
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {current.weakSkills.map((s, i) => (
                            <span key={i} className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs text-amber-200">{s}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-4 mt-4">
                  {(current.questions || []).map((q, i) => (
                    <article key={i} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-2">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
                        {q.type && <span className="rounded bg-accent-violet/15 px-2 py-0.5 text-accent-violet-light">{q.type}</span>}
                        {q.difficulty && <span className="rounded bg-white/5 px-2 py-0.5 text-slate-300">{q.difficulty}</span>}
                      </div>
                      <h3 className="text-base font-semibold text-white">{q.question}</h3>
                      <details className="pt-1 text-sm text-slate-300">
                        <summary className="cursor-pointer font-medium text-accent-teal hover:underline">
                          Suggested answer
                        </summary>
                        <div className="mt-2 space-y-2 rounded-lg bg-[#0A0B0F] p-3 border border-white/[0.05]">
                          <p className="leading-relaxed">{q.expectedAnswer}</p>
                          {(q.followUpQuestion || q.followup) && (
                            <p className="text-xs text-slate-400">
                              <strong className="text-slate-200">Follow-up:</strong> {q.followUpQuestion || q.followup}
                            </p>
                          )}
                          {q.tips && (
                            <p className="text-xs text-slate-400">
                              <strong className="text-slate-200">Tip:</strong> {q.tips}
                            </p>
                          )}
                        </div>
                      </details>
                    </article>
                  ))}
                </div>
              </GlassCard>
            ) : (
              <GlassCard className="p-8 text-center text-slate-400">
                Select a saved session on the left or generate a new interview question set.
              </GlassCard>
            )}
          </div>
        </div>
      </section>
    </DashboardLayout>
  );
}
