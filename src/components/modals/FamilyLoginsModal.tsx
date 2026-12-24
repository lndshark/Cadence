import React, { useState } from 'react';
import {
  X,
  KeyRound,
  UserPlus,
  Users,
  GraduationCap,
  Mail,
  Phone,
  Lock,
  Edit3,
  Trash2,
  Copy,
  Check,
  AlertCircle,
  ShieldCheck,
  Shield,
} from 'lucide-react';
import { User, AccountLogin, AccountLoginType, AdminRole } from '../../types/ledger';
import {
  apiCreateAccountLogin,
  apiUpdateAccountLogin,
  apiUpdateAccountLoginRoles,
  apiDeleteAccountLogin,
} from '../../services/api';
import { canManageRoles, getAdminRoles, getPrimaryRoleLabel } from '../../utils/permissions';
import { AdminRoleSelector, AdminRoleBadges } from '../AdminRoleSelector';

interface FamilyLoginsModalProps {
  isOpen: boolean;
  user: User;
  activeUser: User;
  studentShowFinancials?: boolean;
  totalFullAdmins?: number;
  onClose: () => void;
  onChanged: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const FamilyLoginsModal: React.FC<FamilyLoginsModalProps> = ({
  isOpen,
  user,
  activeUser,
  studentShowFinancials = false,
  totalFullAdmins,
  onClose,
  onChanged,
  showToast,
}) => {
  const isFullAdminActor = canManageRoles(activeUser);
  const primaryRoles = getAdminRoles(user);
  const logins = user.logins || [];
  const parentLogins = logins.filter(l => l.loginType === 'parent');
  const studentLogins = logins.filter(l => l.loginType === 'student');
  const studentsWithoutLogin = (user.students || []).filter(
    s => !studentLogins.some(l => l.studentId === s.id)
  );

  // Add/Edit/Roles Form state
  const [mode, setMode] = useState<'list' | 'create' | 'edit' | 'roles'>('list');
  const [editingLogin, setEditingLogin] = useState<AccountLogin | null>(null);
  const [loginType, setLoginType] = useState<AccountLoginType>('parent');
  const [studentId, setStudentId] = useState<string>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [requireChange, setRequireChange] = useState(true);
  const [selectedAdminRoles, setSelectedAdminRoles] = useState<AdminRole[]>([]);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Newly created credentials banner
  const [createdCreds, setCreatedCreds] = useState<{
    name: string;
    email: string;
    password: string;
    loginType: AccountLoginType;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  if (!isOpen) return null;

  const openCreateForm = (type: AccountLoginType, presetStudentId?: string) => {
    setErrorMsg('');
    setEditingLogin(null);
    setLoginType(type);
    if (type === 'student') {
      const targetStudent =
        (presetStudentId
          ? (user.students || []).find(s => s.id === presetStudentId)
          : studentsWithoutLogin[0]) || null;
      setStudentId(targetStudent?.id || '');
      setName(targetStudent?.name || '');
    } else {
      setStudentId('');
      setName('');
    }
    setEmail('');
    setPhoneNumber('');
    setPassword('');
    setRequireChange(true);
    setSelectedAdminRoles([]);
    setMode('create');
  };

  const openEditForm = (login: AccountLogin) => {
    setErrorMsg('');
    setEditingLogin(login);
    setLoginType(login.loginType);
    setStudentId(login.studentId || '');
    setName(login.name);
    setEmail(login.email);
    setPhoneNumber(login.phoneNumber || '');
    setPassword('');
    setRequireChange(Boolean(login.requiresPasswordChange));
    setSelectedAdminRoles(login.loginType === 'parent' ? getAdminRoles(login) : []);
    setMode('edit');
  };

  const openRolesForm = (login: AccountLogin) => {
    if (!isFullAdminActor || login.loginType !== 'parent') return;
    setErrorMsg('');
    setEditingLogin(login);
    setSelectedAdminRoles(getAdminRoles(login));
    setMode('roles');
  };

  const handleStudentChange = (nextStudentId: string) => {
    setStudentId(nextStudentId);
    const st = (user.students || []).find(s => s.id === nextStudentId);
    if (st) {
      setName(st.name);
    }
  };

  const handleSaveRolesOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLogin || !isFullAdminActor || editingLogin.loginType !== 'parent') return;
    setErrorMsg('');
    setSaving(true);
    try {
      await apiUpdateAccountLoginRoles(user.id, editingLogin.id, selectedAdminRoles);
      await onChanged();
      const summary =
        selectedAdminRoles.length > 0
          ? getPrimaryRoleLabel({ isAdmin: true, adminRoles: selectedAdminRoles })
          : 'Standard Parent Login';
      showToast?.(`Updated admin roles for ${editingLogin.name} (${summary}).`, 'success');
      setMode('list');
      setEditingLogin(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update admin roles');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!name.trim()) {
      setErrorMsg('Please enter a name.');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (password.trim() && password.trim().length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (mode === 'create' && loginType === 'student' && !studentId) {
      setErrorMsg('Please select a student for this login.');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'create') {
        const res = await apiCreateAccountLogin(user.id, {
          loginType,
          studentId: loginType === 'student' ? studentId : null,
          name: name.trim(),
          email: email.trim(),
          phoneNumber: loginType === 'parent' ? phoneNumber.trim() || undefined : undefined,
          initialPassword: password.trim() || undefined,
          requiresPasswordChange: requireChange,
          adminRoles:
            isFullAdminActor && loginType === 'parent' && selectedAdminRoles.length > 0
              ? selectedAdminRoles
              : undefined,
        });
        setCreatedCreds({
          name: res.login.name,
          email: res.login.email,
          password: res.tempPassword,
          loginType: res.login.loginType,
        });
        setCopiedCreds(false);
        await onChanged();
        showToast?.(
          `${loginType === 'student' ? 'Student' : 'Parent'} login created for ${res.login.name}.`,
          'success'
        );
        setMode('list');
      } else if (mode === 'edit' && editingLogin) {
        await apiUpdateAccountLogin(user.id, editingLogin.id, {
          name: name.trim(),
          email: email.trim(),
          phoneNumber: editingLogin.loginType === 'parent' ? phoneNumber.trim() || null : null,
          newPassword: password.trim() || undefined,
          requiresPasswordChange: requireChange,
          adminRoles:
            isFullAdminActor && editingLogin.loginType === 'parent'
              ? selectedAdminRoles
              : undefined,
        });
        await onChanged();
        showToast?.(`Updated login for ${name.trim()}.`, 'success');
        setMode('list');
        setEditingLogin(null);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save login');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (login: AccountLogin) => {
    setDeletingId(login.id);
    setErrorMsg('');
    try {
      await apiDeleteAccountLogin(user.id, login.id);
      setConfirmDeleteId(null);
      await onChanged();
      showToast?.(`Removed login for ${login.name}.`, 'info');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to remove login');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyCreds = async () => {
    if (!createdCreds) return;
    const text = `Email: ${createdCreds.email}\nTemporary Password: ${createdCreds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const getStudentName = (sid?: string | null) => {
    if (!sid) return 'Student';
    return (user.students || []).find(s => s.id === sid)?.name || 'Student';
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95 flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-blue-100 text-blue-700 shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-slate-800 text-base truncate">
                Family &amp; Student Logins
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {user.name} &bull; Manage individual parent and student access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-full p-1.5 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Newly created credentials notice */}
          {createdCreds && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-bold">
                    {createdCreds.loginType === 'student' ? 'Student' : 'Parent'} Login Ready for {createdCreds.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedCreds(null)}
                  className="text-emerald-700 hover:text-emerald-900 p-1 cursor-pointer"
                  aria-label="Dismiss credentials"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-white/80 rounded-xl p-3 border border-emerald-200/80">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">Login Email</span>
                  <span className="font-mono font-semibold text-slate-800 select-all break-all">{createdCreds.email}</span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">Temporary Password</span>
                  <span className="font-mono font-bold text-emerald-700 select-all">{createdCreds.password}</span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-emerald-800">
                  Share these details securely—this temporary password is shown only once.
                </span>
                <button
                  type="button"
                  onClick={handleCopyCreds}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCreds ? 'Copied!' : 'Copy Credentials'}</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'list' ? (
            <>
              {/* Quick Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openCreateForm('parent')}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add Parent Login</span>
                  </button>
                  {studentsWithoutLogin.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openCreateForm('student')}
                      className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>Add Student Login</span>
                    </button>
                  )}
                </div>
                <span className="text-[11px] text-slate-500">
                  All parent logins receive balance &amp; asset reminder emails.
                </span>
              </div>

              {/* Parent Logins Section */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-blue-600" />
                  <span>Parent / Guardian Logins ({(user.email ? 1 : 0) + parentLogins.length})</span>
                </h4>

                <div className="space-y-2">
                  {/* Primary account row */}
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-800 truncate">{user.name}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-200">
                          Primary Parent
                        </span>
                        {primaryRoles.length > 0 && <AdminRoleBadges roles={primaryRoles} />}
                        {!activeUser.activeLoginId && activeUser.id === user.id && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-3 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 text-slate-400" />
                          {user.email || <em className="text-amber-700">No email assigned</em>}
                        </span>
                        {user.phoneNumber && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {user.phoneNumber}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Additional parent logins */}
                  {parentLogins.map(login => {
                    const isCurrentSession = activeUser.activeLoginId === login.id;
                    const loginRoles = getAdminRoles(login);
                    const isElevated = loginRoles.length > 0;
                    const canEditThisLogin = isFullAdminActor || !isElevated || isCurrentSession;
                    const canDeleteThisLogin = !isCurrentSession && (isFullAdminActor || !isElevated);
                    return (
                      <div
                        key={login.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-800 truncate">{login.name}</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                              Parent Login
                            </span>
                            {isElevated && <AdminRoleBadges roles={loginRoles} />}
                            {isCurrentSession && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                                You
                              </span>
                            )}
                            {login.requiresPasswordChange && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                Pending first sign-in
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-3 flex-wrap">
                            <span className="inline-flex items-center gap-1">
                              <Mail className="w-3 h-3 text-slate-400" />
                              {login.email}
                            </span>
                            {login.phoneNumber && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-3 h-3 text-slate-400" />
                                {login.phoneNumber}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                          {isFullAdminActor && (
                            <button
                              type="button"
                              onClick={() => openRolesForm(login)}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                isElevated
                                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-200'
                              }`}
                              title={isElevated ? 'Edit admin roles' : 'Elevate parent login to Admin'}
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span>{isElevated ? 'Roles' : 'Make Admin'}</span>
                            </button>
                          )}
                          {canEditThisLogin ? (
                            <button
                              type="button"
                              onClick={() => openEditForm(login)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Edit or reset password"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400 px-2 py-1">
                              Managed by Full Admin
                            </span>
                          )}
                          {canDeleteThisLogin && (
                            confirmDeleteId === login.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingId === login.id}
                                  onClick={() => handleDelete(login)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  {deletingId === login.id ? '...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(login.id)}
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Remove parent login"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Student Logins Section */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Student Logins ({studentLogins.length} of {(user.students || []).length})</span>
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    {studentShowFinancials
                      ? 'Financial view: Read-only (own balance)'
                      : 'Financial view: Hidden from students'}
                  </span>
                </div>

                {(user.students || []).length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                    No students are linked to this family account yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {(user.students || []).map(student => {
                      const sLogin = studentLogins.find(l => l.studentId === student.id);
                      return (
                        <div
                          key={student.id}
                          className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-slate-800 truncate">{student.name}</span>
                              {student.section && (
                                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                  {student.section}
                                </span>
                              )}
                              {sLogin ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 border border-indigo-200">
                                  Login Active
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                  No Login
                                </span>
                              )}
                              {sLogin?.requiresPasswordChange && (
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                  Pending first sign-in
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {sLogin ? (
                                <span className="inline-flex items-center gap-1">
                                  <Mail className="w-3 h-3 text-slate-400" />
                                  {sLogin.email}
                                </span>
                              ) : (
                                <span>Create a login so {student.name.split(' ')[0]} can view their checked-out items, Calendar, and Music Library.</span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {sLogin ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(sLogin)}
                                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </button>
                                {confirmDeleteId === sLogin.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={deletingId === sLogin.id}
                                      onClick={() => handleDelete(sLogin)}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      {deletingId === sLogin.id ? '...' : 'Confirm'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(sLogin.id)}
                                    className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Remove student login"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openCreateForm('student', student.id)}
                                className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                <span>Create Login</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : mode === 'roles' && editingLogin ? (
            /* Quick Assign Admin Roles Form (Full Admin only, Parent logins only) */
            <form onSubmit={handleSaveRolesOnly} className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                    <Shield className="w-4 h-4 text-amber-600" />
                    <span>Assign Admin Roles</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {editingLogin.name} ({editingLogin.email}) &bull; Parent Login on {user.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMode('list');
                    setEditingLogin(null);
                    setErrorMsg('');
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Back to list
                </button>
              </div>

              <AdminRoleSelector
                roles={selectedAdminRoles}
                onChange={setSelectedAdminRoles}
                disableFullUncheck={
                  getAdminRoles(editingLogin).includes('full') && (totalFullAdmins ?? 2) <= 1
                }
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setMode('list');
                    setEditingLogin(null);
                    setErrorMsg('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving Roles...' : 'Save Admin Roles'}</span>
                </button>
              </div>
            </form>
          ) : (
            /* Create / Edit Login Form */
            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h4 className="text-sm font-bold text-slate-800">
                  {mode === 'create'
                    ? loginType === 'student'
                      ? 'Create Student Login'
                      : 'Add Additional Parent Login'
                    : `Edit ${editingLogin?.loginType === 'student' ? 'Student' : 'Parent'} Login`}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setMode('list');
                    setEditingLogin(null);
                    setErrorMsg('');
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Back to list
                </button>
              </div>

              {mode === 'create' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginType('parent');
                      setStudentId('');
                      setName('');
                    }}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      loginType === 'parent'
                        ? 'bg-blue-50 border-blue-300 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                    <span>Parent / Guardian</span>
                  </button>
                  <button
                    type="button"
                    disabled={studentsWithoutLogin.length === 0}
                    onClick={() => {
                      setLoginType('student');
                      setSelectedAdminRoles([]);
                      const first = studentsWithoutLogin[0];
                      setStudentId(first?.id || '');
                      setName(first?.name || '');
                    }}
                    className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                      loginType === 'student'
                        ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" />
                    <span>Student</span>
                  </button>
                </div>
              )}

              {loginType === 'student' && mode === 'create' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Student Profile *
                  </label>
                  <select
                    value={studentId}
                    onChange={e => handleStudentChange(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  >
                    {studentsWithoutLogin.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.name} {s.section ? `(${s.section})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {loginType === 'student' && mode === 'edit' && (
                <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-900">
                  Linked student: <strong>{getStudentName(editingLogin?.studentId)}</strong>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder={loginType === 'student' ? 'Student Name' : 'e.g. Jane Smith'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Login Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {loginType === 'parent' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone Number (Optional)
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={e => setPhoneNumber(e.target.value)}
                    placeholder="(555) 123-4567"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {mode === 'create' ? 'Initial Password (Optional)' : 'Reset Password (Optional)'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder={
                      mode === 'create'
                        ? 'Leave blank to auto-generate a secure password'
                        : 'Leave blank to keep current password'
                    }
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Minimum 6 characters if entered manually.
                </p>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireChange}
                  onChange={e => setRequireChange(e.target.checked)}
                  className="w-4 h-4 mt-0.5 text-blue-600 rounded border-slate-300"
                />
                <div>
                  <span className="text-xs font-semibold text-slate-800 block">
                    Require password change on next sign-in
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Recommended when issuing a temporary password so they choose their own private password.
                  </span>
                </div>
              </label>

              {isFullAdminActor && loginType === 'parent' && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-amber-600" />
                    <span>Administrator Roles (Optional)</span>
                  </label>
                  <AdminRoleSelector
                    roles={selectedAdminRoles}
                    onChange={setSelectedAdminRoles}
                    disableFullUncheck={
                      mode === 'edit' &&
                      Boolean(
                        editingLogin &&
                          getAdminRoles(editingLogin).includes('full') &&
                          (totalFullAdmins ?? 2) <= 1
                      )
                    }
                    compact
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode('list');
                    setEditingLogin(null);
                    setErrorMsg('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : mode === 'create' ? 'Create Login' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
