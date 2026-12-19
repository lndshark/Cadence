import React, { useState, useEffect } from 'react';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  Key,
  AlertCircle,
  CheckCircle,
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { SiteSettings } from '../types/ledger';
import { DEFAULT_LOGO_URL, handleLogoImageError } from '../constants/logo';
import { apiForgotPassword, apiResetPassword } from '../services/api';
import { GenericPaymentQrCard } from './GenericPaymentQrCard';

interface LoginViewProps {
  siteSettings: SiteSettings;
  onLogin: (email: string, pass: string) => Promise<void>;
  mustChangePasswordUser?: { id: string } | null;
  onForcePasswordChange: (userId: string, newPass: string) => Promise<void>;
  hasOtherAdmin?: boolean;
  onOpenPublicPayment?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  siteSettings,
  onLogin,
  mustChangePasswordUser,
  onForcePasswordChange,
  hasOtherAdmin = false,
  onOpenPublicPayment,
}) => {
  // Modes: 'login' | 'forgot' | 'reset'
  const [viewMode, setViewMode] = useState<'login' | 'forgot' | 'reset'>('login');

  const [email, setEmail] = useState(!hasOtherAdmin ? 'admin@example.com' : '');
  const [password, setPassword] = useState(!hasOtherAdmin ? '123admin!' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Forgot password & reset state
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [simulatedCode, setSimulatedCode] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  useEffect(() => {
    if (hasOtherAdmin) {
      setEmail(prev => (prev === 'admin@example.com' ? '' : prev));
      setPassword(prev => (prev === '123admin!' ? '' : prev));
    }
  }, [hasOtherAdmin]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessNotice(null);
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

  // Submit request for password reset code
  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessNotice(null);

    const targetEmail = resetEmail.trim() || email.trim();
    if (!targetEmail) {
      setError('Please enter your email address');
      return;
    }

    setLoading(true);
    try {
      const res = await apiForgotPassword(targetEmail);
      if (res.simulated && res.resetCode) {
        setSimulatedCode(res.resetCode);
        setResetCode(res.resetCode);
      } else {
        setSimulatedCode(null);
      }
      setSuccessNotice(res.message);
      setViewMode('reset');
    } catch (err: any) {
      setError(err.message || 'Failed to request password reset');
    } finally {
      setLoading(false);
    }
  };

  // Submit reset verification code with new password
  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessNotice(null);

    if (!resetCode.trim()) {
      setError('Please enter the 6-digit verification code');
      return;
    }
    if (resetNewPassword.length < 6) {
      setError('New password must be at least 6 characters');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      const res = await apiResetPassword({
        email: resetEmail.trim() || email.trim(),
        code: resetCode.trim(),
        newPassword: resetNewPassword.trim(),
      });

      setSuccessNotice(res.message || 'Password successfully updated! You can now sign in.');
      setEmail(resetEmail.trim() || email.trim());
      setPassword('');
      setResetCode('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setSimulatedCode(null);
      setViewMode('login');
    } catch (err: any) {
      setError(err.message || 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  // ----------------------------------------------------
  // Must change password modal (forced on first login)
  // ----------------------------------------------------
  if (mustChangePasswordUser) {
    return (
      <div className="min-h-screen bg-slate-900/10 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-8 border border-slate-100 animate-in fade-in zoom-in-95">
          <div className="flex flex-col items-center mb-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center mb-3 shadow-xs">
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

  // ----------------------------------------------------
  // Main Authentication Views (Login / Forgot / Reset)
  // ----------------------------------------------------
  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
      <div
        className={`bg-white rounded-2xl shadow-xl w-full ${
          viewMode === 'login' && onOpenPublicPayment ? 'max-w-4xl' : 'max-w-md'
        } p-6 sm:p-8 border border-slate-100 animate-in fade-in zoom-in-95`}
      >
        <div
          className={
            viewMode === 'login' && onOpenPublicPayment
              ? 'grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch'
              : ''
          }
        >
          <div>
            {/* Brand / Logo Header */}
        <div className="flex flex-col items-center mb-6 text-center">
          <img
            src={siteSettings.logo || DEFAULT_LOGO_URL}
            alt="Logo"
            onError={handleLogoImageError}
            className="w-14 h-14 rounded-2xl object-cover mb-3 shadow-md bg-white border border-slate-100"
          />
          <h1
            className="text-2xl font-bold text-slate-800"
            style={{ fontFamily: siteSettings.titleFont || 'Inter' }}
          >
            {siteSettings.title || 'LedgerSystem'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {viewMode === 'login' && 'Sign in to your account'}
            {viewMode === 'forgot' && 'Reset your account password'}
            {viewMode === 'reset' && 'Enter verification code & set new password'}
          </p>
        </div>

        {/* Global Notifications / Alert Banner */}
        {error && (
          <div className="mb-4 p-3 bg-rose-50 text-rose-700 text-xs rounded-xl border border-rose-200 flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successNotice && (
          <div className="mb-4 p-3 bg-emerald-50 text-emerald-800 text-xs rounded-xl border border-emerald-200 flex items-center gap-2 animate-in fade-in">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successNotice}</span>
          </div>
        )}

        {/* ========================================================= */}
        {/* VIEW 1: FORGOT PASSWORD - STEP 1 (ENTER EMAIL) */}
        {/* ========================================================= */}
        {viewMode === 'forgot' && (
          <form onSubmit={handleForgotPasswordSubmit} className="space-y-4 animate-in fade-in duration-200">
            <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-blue-900 leading-relaxed">
              Enter the email address registered with your student or staff ledger account. We will dispatch a 6-digit verification code to reset your password.
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Registered Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoFocus
                  value={resetEmail || email}
                  onChange={e => {
                    setResetEmail(e.target.value);
                    setError('');
                  }}
                  placeholder="parent@example.com"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Sending Verification Code...</span>
                </>
              ) : (
                <span>Send Reset Verification Code</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setSuccessNotice(null);
                setViewMode('login');
              }}
              className="w-full py-2.5 text-xs text-slate-600 hover:text-slate-800 font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          </form>
        )}

        {/* ========================================================= */}
        {/* VIEW 2: FORGOT PASSWORD - STEP 2 (ENTER CODE & NEW PASS) */}
        {/* ========================================================= */}
        {viewMode === 'reset' && (
          <form onSubmit={handleResetPasswordSubmit} className="space-y-4 animate-in fade-in duration-200">
            {/* Demo / Sandbox Notice if SMTP is not configured */}
            {simulatedCode && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold text-amber-950">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>Preview Environment Verification Code</span>
                </div>
                <p className="text-[11px] text-amber-800">
                  SMTP email credentials are not configured yet. Your verification code is:
                </p>
                <div className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-amber-200 font-mono text-sm font-bold text-amber-900">
                  <span>{simulatedCode}</span>
                  <button
                    type="button"
                    onClick={() => setResetCode(simulatedCode)}
                    className="text-[10px] text-blue-600 hover:underline uppercase font-sans font-bold"
                  >
                    Auto-fill
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  6-Digit Verification Code
                </label>
                <button
                  type="button"
                  onClick={handleForgotPasswordSubmit}
                  disabled={loading}
                  className="text-2xs font-semibold text-blue-600 hover:underline disabled:opacity-50"
                >
                  Resend Code
                </button>
              </div>
              <div className="relative">
                <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={resetCode}
                  onChange={e => {
                    setResetCode(e.target.value.replace(/\D/g, ''));
                    setError('');
                  }}
                  placeholder="123456"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 font-mono tracking-widest text-sm text-center outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                New Password (Min 6 characters)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={resetNewPassword}
                  onChange={e => {
                    setResetNewPassword(e.target.value);
                    setError('');
                  }}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-9 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword(!showResetPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={resetConfirmPassword}
                  onChange={e => {
                    setResetConfirmPassword(e.target.value);
                    setError('');
                  }}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <span>Reset Password & Sign In</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setError('');
                setSuccessNotice(null);
                setViewMode('login');
              }}
              className="w-full py-2.5 text-xs text-slate-600 hover:text-slate-800 font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          </form>
        )}

        {/* ========================================================= */}
        {/* VIEW 3: STANDARD LOGIN */}
        {/* ========================================================= */}
        {viewMode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4 animate-in fade-in duration-200">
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
                  onChange={e => {
                    setEmail(e.target.value);
                    setError('');
                  }}
                  placeholder={hasOtherAdmin ? 'name@example.com' : 'admin@example.com'}
                  className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Password</label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email.trim());
                    setError('');
                    setSuccessNotice(null);
                    setViewMode('forgot');
                  }}
                  className="text-2xs font-semibold text-blue-600 hover:text-blue-700 hover:underline transition-colors"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={e => {
                    setPassword(e.target.value);
                    setError('');
                  }}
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
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Authenticating...</span>
                </>
              ) : (
                <span>Sign In to Ledger</span>
              )}
            </button>
          </form>
        )}
          </div>

          {viewMode === 'login' && onOpenPublicPayment && (
            <GenericPaymentQrCard
              siteSettings={siteSettings}
              variant="login"
              onOpenPublicPayment={onOpenPublicPayment}
            />
          )}
        </div>
      </div>
    </div>
  );
};
