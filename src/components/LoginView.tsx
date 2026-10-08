import React, { useState, useEffect } from 'react';
import { Lock, Mail, Eye, EyeOff, Key, AlertCircle, DollarSign } from 'lucide-react';
import { SiteSettings } from '../types/ledger';

interface LoginViewProps {
  siteSettings: SiteSettings;
  onLogin: (email: string, pass: string) => Promise<void>;
  mustChangePasswordUser?: { id: string } | null;
  onForcePasswordChange: (userId: string, newPass: string) => Promise<void>;
  hasOtherAdmin?: boolean;
}

export const LoginView: React.FC<LoginViewProps> = ({
  siteSettings,
  onLogin,
  mustChangePasswordUser,
  onForcePasswordChange,
  hasOtherAdmin = false,
}) => {
  const [email, setEmail] = useState(!hasOtherAdmin ? 'admin@example.com' : '');
  const [password, setPassword] = useState(!hasOtherAdmin ? '123admin!' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (hasOtherAdmin) {
      setEmail(prev => (prev === 'admin@example.com' ? '' : prev));
      setPassword(prev => (prev === '123admin!' ? '' : prev));
    }
  }, [hasOtherAdmin]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await onLogin(email.trim(), password);
    } catch (err: any) {
      setError(err.message || 'Invalid credentials');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if (!mustChangePasswordUser) return;

    setLoading(true);
    try {
      await onForcePasswordChange(mustChangePasswordUser.id, newPassword);
    } catch (err: any) {
      setError(err.message || 'Failed to update password');
    } finally {
      setLoading(false);
    }
  };

  // Must change password modal
  if (mustChangePasswordUser) {
    return (
      <div className="min-h-screen bg-slate-900/10 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8 border border-slate-100 animate-in fade-in zoom-in-95">
          <div className="flex flex-col items-center mb-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center mb-3">
              <Key className="w-6 h-6 text-amber-600" />
            </div>
            <h2 className="text-xl font-bold text-slate-800">Security Update Required</h2>
            <p className="text-xs text-slate-500 mt-1">
              For account security, you must update your temporary initial password before continuing.
            </p>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-rose-50 text-rose-700 text-xs rounded-xl border border-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handlePasswordChangeSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Password (Min 6 characters)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2"
            >
              {loading ? 'Updating Password...' : 'Update Password & Access Ledger'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8 border border-slate-100 animate-in fade-in zoom-in-95">
        <div className="flex flex-col items-center mb-6 text-center">
          {siteSettings.logo ? (
            <img
              src={siteSettings.logo}
              alt="Logo"
              className="w-14 h-14 rounded-2xl object-cover mb-3 shadow-md bg-white"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-blue-600 flex items-center justify-center mb-3 shadow-md text-white">
              <DollarSign className="w-8 h-8" />
            </div>
          )}
          <h1
            className="text-2xl font-bold text-slate-800"
            style={{ fontFamily: siteSettings.titleFont || 'Inter' }}
          >
            {siteSettings.title || 'LedgerSystem'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">Sign in to your account</p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-rose-50 text-rose-700 text-xs rounded-xl border border-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder={hasOtherAdmin ? "name@example.com" : "admin@example.com"}
                className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {!hasOtherAdmin && (
            <div className="p-3 bg-blue-50 rounded-xl border border-blue-100 text-xs text-blue-800 leading-relaxed">
              <span className="font-bold">Initial Administrator Credentials:</span>
              <div className="font-mono text-[11px] mt-0.5">
                admin@example.com / 123admin!
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2"
          >
            {loading ? 'Authenticating...' : 'Sign In to Ledger'}
          </button>
        </form>
      </div>
    </div>
  );
};
