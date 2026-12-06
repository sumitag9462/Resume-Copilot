import GlassCard from '../ui/GlassCard';
import GradientButton from '../ui/GradientButton';
import { User, Mail, MapPin, Briefcase, CheckCircle2 } from 'lucide-react';

export default function ProfileOverview({
  user,
  name,
  setName,
  place,
  setPlace,
  desiredRole,
  setDesiredRole,
  saving,
  handleSave
}) {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-white/[0.05]">
        <h2 className="text-xl font-bold text-white">Profile Overview</h2>
        <p className="text-[13px] text-slate-400 mt-1">Manage your account identity and target career details.</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <GlassCard className="lg:col-span-2 p-6">
          <form onSubmit={handleSave} className="space-y-6">
            <div className="flex items-center gap-5 mb-6">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-accent-violet to-accent-teal text-2xl font-black text-white shadow-lg ring-4 ring-[#0A0B0F]">
                {name?.charAt(0)?.toUpperCase() || 'U'}
              </div>
              <div>
                <p className="text-sm font-semibold text-white">{user?.name || 'Workspace Member'}</p>
                <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  {user?.isVerified ? 'Email verified' : 'Pending email verification'}
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-6">
              <div>
                <label htmlFor="profile-name" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Display Name</label>
                <div className="relative group">
                  <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 group-focus-within:text-accent-violet" />
                  <input
                    id="profile-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm text-white outline-none transition-all focus:border-accent-violet/50 focus:ring-1 focus:ring-accent-violet/50"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="profile-email" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Email Address</label>
                <div className="relative group">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    id="profile-email"
                    type="email"
                    value={user?.email || ''}
                    disabled
                    className="w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm text-slate-400 opacity-60 cursor-not-allowed outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-6">
              <div>
                <label htmlFor="profile-place" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Location</label>
                <div className="relative group">
                  <MapPin className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 group-focus-within:text-accent-violet" />
                  <input
                    id="profile-place"
                    type="text"
                    value={place}
                    onChange={(e) => setPlace(e.target.value)}
                    placeholder="e.g. Bengaluru, India"
                    className="w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm text-white outline-none transition-all focus:border-accent-violet/50 focus:ring-1 focus:ring-accent-violet/50"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="profile-role" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Target Role</label>
                <div className="relative group">
                  <Briefcase className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 group-focus-within:text-accent-violet" />
                  <input
                    id="profile-role"
                    type="text"
                    value={desiredRole}
                    onChange={(e) => setDesiredRole(e.target.value)}
                    placeholder="e.g. Senior Backend Engineer"
                    className="w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm text-white outline-none transition-all focus:border-accent-violet/50 focus:ring-1 focus:ring-accent-violet/50"
                  />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.05]">
              <GradientButton type="submit" disabled={saving} className="px-6 h-10">
                {saving ? 'Saving...' : 'Save Profile'}
              </GradientButton>
            </div>
          </form>
        </GlassCard>

        <GlassCard className="p-6 space-y-4">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Saved Career Context</h3>
          <div className="space-y-3 text-xs">
            <div className="bg-white/[0.02] border border-white/5 rounded-lg p-3">
              <p className="text-slate-400">Location</p>
              <p className="text-white font-semibold mt-0.5">{place || 'Not specified'}</p>
            </div>
            <div className="bg-white/[0.02] border border-white/5 rounded-lg p-3">
              <p className="text-slate-400">Target Role</p>
              <p className="text-white font-semibold mt-0.5">{desiredRole || 'Not specified'}</p>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
