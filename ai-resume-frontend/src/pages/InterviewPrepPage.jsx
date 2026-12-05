import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DashboardLayout from '../components/layout/DashboardLayout';
import { getAllResumes } from '../api/resumeApi';
import { generateInterviewQuestions, getInterviewHistory } from '../api/featureApi';

export default function InterviewPrepPage() {
  const [resumes, setResumes] = useState([]);
  const [history, setHistory] = useState([]);
  const [current, setCurrent] = useState(null);
  const [form, setForm] = useState({ resumeId: '', role: '', jobDescription: '', difficulty: 'Mixed', category: 'Mixed' });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    Promise.all([getAllResumes(), getInterviewHistory()]).then(([library, previous]) => {
      if (!active) return;
      setResumes(library.resumes); setHistory(previous.history);
      setForm(prev => ({ ...prev, resumeId: prev.resumeId || library.resumes[0]?._id || '' }));
    }).catch(() => { if (active) setError('Could not load your interview workspace.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  const change = event => setForm(prev => ({ ...prev, [event.target.name]: event.target.value }));
  async function generate(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setError('');
    try {
      const data = await generateInterviewQuestions(form);
      const item = { ...data, _id: data.historyId, role: form.role || 'Job description practice' };
      setCurrent(item); setHistory(prev => [item, ...prev]);
    } catch (err) { setError(err.response?.data?.message || 'Could not generate questions. Please retry.'); }
    finally { setPending(false); }
  }
  return <DashboardLayout><section className="mx-auto max-w-3xl space-y-6 p-5 text-text-primary">
    <h1 className="text-3xl font-bold">Interview practice</h1>
    <p>Generate questions from your résumé and target role. Open each answer after you practise.</p>
    {error && <p role="alert">{error} <button type="button" onClick={() => setReload(n => n + 1)}>Reload workspace</button></p>}
    {loading ? <p role="status">Loading interviews…</p> : resumes.length === 0 ? <Link to="/resumes">Upload a résumé to begin</Link> :
      <form className="grid gap-4" onSubmit={generate}>
        <label>Résumé <select name="resumeId" value={form.resumeId} onChange={change}>{resumes.map(r => <option key={r._id} value={r._id}>{r.originalName}</option>)}</select></label>
        <label>Target role <input name="role" maxLength={120} required={!form.jobDescription.trim()} value={form.role} onChange={change}/></label>
        <label>Job description <textarea name="jobDescription" maxLength={15000} required={!form.role.trim()} value={form.jobDescription} onChange={change}/></label>
        <label>Difficulty <select name="difficulty" value={form.difficulty} onChange={change}>{['Mixed','Easy','Medium','Hard'].map(x => <option key={x}>{x}</option>)}</select></label>
        <label>Question category <select name="category" value={form.category} onChange={change}>{['Mixed','Technical','Behavioral','Project'].map(x => <option key={x}>{x}</option>)}</select></label>
        <button className="btn-primary" disabled={pending}>{pending ? 'Generating…' : 'Generate questions'}</button>
      </form>}
    {current && <section aria-label="Practice questions"><h2 className="text-xl font-bold">{current.role}</h2>{current.questions.map((q,i) => <article className="my-4" key={i}><h3>{q.question}</h3><details><summary>Suggested answer</summary>{q.expectedAnswer}</details></article>)}</section>}
    <section><h2 className="text-xl font-bold">Saved interviews</h2>{history.length ? <ul>{history.map(item => <li key={item._id}><button className="underline" onClick={() => setCurrent(item)}>{item.role}</button></li>)}</ul> : <p>Your generated questions will appear here.</p>}</section>
  </section></DashboardLayout>;
}
