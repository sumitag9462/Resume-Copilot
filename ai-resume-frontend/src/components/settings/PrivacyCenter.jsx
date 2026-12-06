import { useState } from 'react';
import { Link } from 'react-router-dom';
import GlassCard from '../ui/GlassCard';
import { Shield, DownloadCloud, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { authApi } from '../../api/authApi';
import { getAllResumes } from '../../api/resumeApi';

export default function PrivacyCenter({ user }) {
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const [profile, resumeData] = await Promise.all([
        authApi.getProfile().catch(() => user),
        getAllResumes().catch(() => ({ resumes: [] }))
      ]);
      const payload = {
        exportedAt: new Date().toISOString(),
        profile: {
          name: profile?.name,
          email: profile?.email,
          place: profile?.place,
          desiredRole: profile?.desiredRole,
          isVerified: profile?.isVerified === true
        },
        resumes: (resumeData.resumes || []).map((r) => ({
          id: r._id,
          originalName: r.originalName,
          fileType: r.fileType,
          createdAt: r.createdAt
        }))
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = 'resume-copilot-data-export.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(href);
      toast.success('Workspace data exported.');
    } catch {
      toast.error('Failed to export data.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-white/[0.05]">
        <h2 className="text-xl font-bold text-white">Privacy &amp; Data Controls</h2>
        <p className="text-[13px] text-slate-400 mt-1">Review private storage guarantees and export your workspace metadata.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <GlassCard className="p-6 space-y-4">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400 flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" /> Workspace Privacy Policy
          </h3>
          <ul className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <li>• Uploaded résumé files are stored privately outside public static routes and served only to their verified owner.</li>
            <li>• Deleting a résumé in <Link to="/resumes" className="text-accent-teal underline">My Resumes</Link> removes the source file and cascades across analyses, Arena history, rebuilds, interview history, and linked Copilot sessions.</li>
            <li>• Your account and résumés are never published or shared with third-party recruiters.</li>
          </ul>
        </GlassCard>

        <GlassCard className="p-6 space-y-4">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400 flex items-center gap-2">
            <DownloadCloud className="w-4 h-4 text-[#8FB3FF]" /> Export Account Metadata
          </h3>
          <p className="text-sm text-slate-400 leading-relaxed">
            Download your profile details and résumé inventory as a local JSON file.
          </p>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="h-11 px-6 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-white text-sm font-bold transition-all w-full flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <DownloadCloud className="w-4 h-4" />
            {exporting ? 'Preparing Export...' : 'Download JSON Export'}
          </button>

          <Link
            to="/resumes"
            className="h-10 px-4 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-200 text-xs font-semibold transition-all w-full flex items-center justify-center gap-2"
          >
            <Trash2 className="w-3.5 h-3.5" /> Manage or Delete Individual Résumés
          </Link>
        </GlassCard>
      </div>
    </div>
  );
}
