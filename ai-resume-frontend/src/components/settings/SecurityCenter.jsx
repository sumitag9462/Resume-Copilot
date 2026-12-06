import GlassCard from '../ui/GlassCard';
import GradientButton from '../ui/GradientButton';
import { ShieldCheck, Eye, EyeOff, Lock } from 'lucide-react';

export default function SecurityCenter({
  currentPwd, setCurrentPwd,
  newPwd, setNewPwd,
  confirmPwd, setConfirmPwd,
  showCurrent, setShowCurrent,
  showNew, setShowNew,
  savingPwd, handleChangePassword
}) {
  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-white/[0.05]">
        <h2 className="text-xl font-bold text-white">Security Center</h2>
        <p className="text-[13px] text-slate-400 mt-1">Manage your account password and active session policy.</p>
      </div>

      <div className="grid lg:grid-cols-[1fr_300px] gap-6">
        <GlassCard className="p-6">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400 mb-6">Password Management</h3>

          <form onSubmit={handleChangePassword} className="space-y-6 max-w-lg">
            <div>
              <label htmlFor="security-current-pwd" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Current Password</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 group-focus-within:text-accent-violet" />
                <input
                  id="security-current-pwd"
                  type={showCurrent ? 'text' : 'password'}
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  required
                  className="w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-10 text-sm text-white outline-none transition-all focus:border-accent-violet/50 focus:ring-1 focus:ring-accent-violet/50"
                  placeholder="Enter current password"
                />
                <button
                  type="button"
                  aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                  onClick={() => setShowCurrent(!showCurrent)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="security-new-pwd" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">New Password</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 group-focus-within:text-accent-violet" />
                <input
                  id="security-new-pwd"
                  type={showNew ? 'text' : 'password'}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  required
                  minLength={8}
                  className="w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-10 text-sm text-white outline-none transition-all focus:border-accent-violet/50 focus:ring-1 focus:ring-accent-violet/50"
                  placeholder="Min 8 characters"
                />
                <button
                  type="button"
                  aria-label={showNew ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowNew(!showNew)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {newPwd.length > 0 && (
                <div className="mt-3 flex gap-1.5">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`h-1.5 flex-1 rounded-full transition-colors ${
                        newPwd.length >= i * 3
                          ? newPwd.length >= 12 ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]'
                            : newPwd.length >= 8 ? 'bg-amber-400'
                            : 'bg-rose-400'
                          : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="security-confirm-pwd" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">Confirm New Password</label>
              <div className="relative group">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 group-focus-within:text-accent-violet" />
                <input
                  id="security-confirm-pwd"
                  type="password"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  required
                  className={`w-full h-11 rounded-xl border border-white/10 bg-white/5 pl-10 pr-4 text-sm text-white outline-none transition-all focus:border-accent-violet/50 focus:ring-1 focus:ring-accent-violet/50 ${confirmPwd && confirmPwd !== newPwd ? 'border-rose-500/50 focus:border-rose-500' : ''}`}
                  placeholder="Re-enter new password"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-white/[0.05]">
              <GradientButton type="submit" disabled={savingPwd} className="px-6 h-10">
                {savingPwd ? 'Updating...' : 'Update Password'}
              </GradientButton>
            </div>
          </form>
        </GlassCard>

        <GlassCard className="p-6 space-y-4">
          <ShieldCheck className="w-7 h-7 text-emerald-400" />
          <h3 className="text-sm font-bold text-white">Session Invalidation</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Changing your password immediately increments your session version and invalidates previously issued authentication tokens across other tabs and devices.
          </p>
        </GlassCard>
      </div>
    </div>
  );
}
