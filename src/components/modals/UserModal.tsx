import React, { useState } from 'react';
import { UserPlus, Edit, Plus, X, Shield, Users, Info } from 'lucide-react';
import { User, AdminRole } from '../../types/ledger';
import { getStudentSchoolLevel } from '../../utils/schoolYear';
import { getAdminRoles } from '../../utils/permissions';
import { AdminRoleSelector } from '../AdminRoleSelector';

interface UserModalProps {
  isOpen: boolean;
  type: 'newUser' | 'editUser' | 'editProfile';
  user?: User | null;
  schoolYearStart?: string;
  canAssignRoles?: boolean;
  isLastFullAdmin?: boolean;
  onClose: () => void;
  onSubmit: (data: any) => Promise<void>;
}

export const UserModal: React.FC<UserModalProps> = ({
  isOpen,
  type,
  user,
  schoolYearStart,
  canAssignRoles = false,
  isLastFullAdmin = false,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [password, setPassword] = useState('');
  const [adminRoles, setAdminRoles] = useState<AdminRole[]>(() => getAdminRoles(user));
  const isAdmin = adminRoles.length > 0;
  const [accountType, setAccountType] = useState<'family' | 'personnel'>(() => {
    if (getAdminRoles(user).length > 0 || (user && (!user.students || user.students.length === 0))) {
      return 'personnel';
    }
    return 'family';
  });

  const [students, setStudents] = useState<
    Array<{ id: string; name: string; graduationYear: string; section: string; schoolLevel: string; isInactive?: boolean }>
  >(() => {
    if (user?.students && user.students.length > 0) {
      return user.students.map(s => ({
        id: s.id,
        name: s.name,
        graduationYear: String(s.graduationYear || ''),
        section: s.section || '',
        schoolLevel: s.schoolLevel || 'High School',
        isInactive: Boolean(s.isInactive),
      }));
    }
    if (user && (!user.students || user.students.length === 0)) {
      return [];
    }
    return [
      {
        id: `st_${Date.now()}`,
        name: '',
        graduationYear: '',
        section: '',
        schoolLevel: 'High School',
        isInactive: false,
      },
    ];
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSelectPersonnel = () => {
    setAccountType('personnel');
    if (canAssignRoles && adminRoles.length === 0) {
      setAdminRoles(['financial']);
    }
    // If existing student row is empty, clear it down to 0
    if (students.every(s => !s.name.trim())) {
      setStudents([]);
    }
  };

  const handleSelectFamily = () => {
    setAccountType('family');
    if (students.length === 0) {
      setStudents([
        {
          id: `st_${Date.now()}`,
          name: '',
          graduationYear: '',
          section: '',
          schoolLevel: 'High School',
          isInactive: false,
        },
      ]);
    }
  };

  const addStudentRow = () => {
    setStudents(prev => [
      ...prev,
      {
        id: `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: '',
        graduationYear: '',
        section: '',
        schoolLevel: 'High School',
        isInactive: false,
      },
    ]);
  };

  const removeStudentRow = (index: number) => {
    setStudents(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const validStudents = students.filter(s => s.name.trim().length > 0);
    const isPersonnelOrAdmin = isAdmin || accountType === 'personnel';

    // Validate that if details were typed, a name is present
    const partiallyFilled = students.some(
      s => !s.name.trim() && (s.section.trim() || s.graduationYear.trim())
    );
    if (partiallyFilled) {
      setErrorMessage('Please provide a name for each added student or remove the empty student row.');
      return;
    }

    if (!isPersonnelOrAdmin && validStudents.length === 0) {
      setErrorMessage(
        'Please add at least one student name for family accounts, or switch Account Type to "Personnel / Admin" if this account has no linked students.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const enrichedStudents = validStudents.map(s => ({
        ...s,
        isInactive: Boolean(s.isInactive),
        schoolLevel: getStudentSchoolLevel(s.graduationYear, undefined, schoolYearStart),
      }));

      const payload: Record<string, any> = {
        name: name.trim(),
        email: email.trim() || undefined,
        phoneNumber: phoneNumber.trim() || undefined,
        newPassword: password.trim() ? password.trim() : undefined,
        students: enrichedStudents,
      };
      if (canAssignRoles && type !== 'editProfile') {
        payload.isAdmin = adminRoles.length > 0;
        payload.adminRoles = adminRoles;
      } else if (type === 'newUser') {
        payload.isAdmin = false;
        payload.adminRoles = [];
      }

      await onSubmit(payload);
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save account.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const isPersonnelOrAdmin = isAdmin || accountType === 'personnel';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
          <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
            {type === 'newUser' ? (
              <UserPlus className="w-5 h-5 text-blue-600" />
            ) : (
              <Edit className="w-5 h-5 text-amber-600" />
            )}
            <span>
              {type === 'newUser'
                ? 'Create New Account'
                : type === 'editProfile'
                ? 'Update Profile'
                : 'Edit Account'}
            </span>
          </h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-full p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {errorMessage && (
            <div className="p-3 bg-rose-50 text-rose-700 text-xs rounded-xl border border-rose-200">
              {errorMessage}
            </div>
          )}

          {/* Account Type Selector for New User or Admin Edit (Full Admin can create Personnel/Admin) */}
          {type !== 'editProfile' && canAssignRoles && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Account Type & Role
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleSelectFamily}
                  className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                    accountType === 'family'
                      ? 'border-blue-600 bg-blue-50/70 text-blue-900 shadow-2xs ring-1 ring-blue-600'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      accountType === 'family' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-xs">Family / Student</div>
                    <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                      Parent/family account with linked students
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleSelectPersonnel}
                  className={`p-3 rounded-xl border text-left flex items-start gap-2.5 transition-all cursor-pointer ${
                    accountType === 'personnel'
                      ? 'border-purple-600 bg-purple-50/70 text-purple-900 shadow-2xs ring-1 ring-purple-600'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      accountType === 'personnel' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Shield className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-xs">Personnel / Admin</div>
                    <div className="text-[10px] text-slate-500 leading-tight mt-0.5">
                      Staff or admins with no student required
                    </div>
                  </div>
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Account Holder Full Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Jane Doe"
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <span className="text-[11px] text-slate-400 font-normal">Optional</span>
            </div>
            <input
              type="email"
              placeholder="jane.doe@example.com (or leave blank)"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-[11px] text-slate-500 mt-1.5 flex items-start gap-1.5 leading-relaxed bg-slate-50 p-2 rounded-lg border border-slate-200/70">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span>
                Optional. Accounts without an email address cannot log in to the portal until an email is associated, but administrators can assess fees, post transactions, and track spending.
              </span>
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
            <input
              type="tel"
              value={phoneNumber}
              onChange={e => setPhoneNumber(e.target.value)}
              placeholder="(555) 000-0000"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {type !== 'newUser' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password (Leave blank to keep existing)
              </label>
              <input
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Associated Students */}
          {type !== 'editProfile' && (
            <div className="pt-3 border-t border-slate-100">
              <div className="flex justify-between items-center mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">Associated Students</span>
                  {isPersonnelOrAdmin && (
                    <span className="text-[10px] font-semibold bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full border border-purple-200">
                      Optional for Personnel/Admin
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={addStudentRow}
                  className="px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Student
                </button>
              </div>

              {students.length === 0 ? (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-center space-y-2">
                  <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center mx-auto">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-xs text-slate-800 block">No Linked Students</span>
                    <p className="text-[11px] text-slate-500 max-w-sm mx-auto mt-0.5">
                      {isPersonnelOrAdmin
                        ? 'Personnel and administrator accounts do not require linked students. Financial dues and student transactions do not apply.'
                        : 'Family accounts typically require a student profile for ledger tracking. Click below to add one.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={addStudentRow}
                    className="mt-1 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium inline-flex items-center gap-1 shadow-2xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-blue-600" /> Link a Student (Optional)
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {students.map((student, i) => (
                    <div
                      key={student.id}
                      className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl relative space-y-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => removeStudentRow(i)}
                        className="absolute top-2.5 right-2.5 text-slate-400 hover:text-rose-500 p-1 rounded-md transition-colors cursor-pointer"
                        title="Remove student"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Student Name
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Jane Doe"
                          value={student.name}
                          onChange={e => {
                            const n = e.target.value;
                            setStudents(prev =>
                              prev.map((s, idx) => (idx === i ? { ...s, name: n } : s))
                            );
                          }}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Grad Year
                          </label>
                          <input
                            type="number"
                            placeholder="2027"
                            value={student.graduationYear}
                            onChange={e => {
                              const y = e.target.value;
                              setStudents(prev =>
                                prev.map((s, idx) => (idx === i ? { ...s, graduationYear: y } : s))
                              );
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Section
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. Band"
                            value={student.section}
                            onChange={e => {
                              const sec = e.target.value;
                              setStudents(prev =>
                                prev.map((s, idx) => (idx === i ? { ...s, section: sec } : s))
                              );
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            School Level
                          </label>
                          <div
                            className="h-[34px] px-2.5 rounded-lg border border-slate-200 bg-slate-100/70 flex items-center justify-between"
                            title="Determined dynamically from Graduation Year and School Year"
                          >
                            <span className="text-xs font-semibold text-slate-700">
                              {getStudentSchoolLevel(student.graduationYear, undefined, schoolYearStart)}
                            </span>
                            <span className="text-[10px] font-medium text-slate-400 bg-white px-1.5 py-0.5 rounded border border-slate-200/60">
                              Auto
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Student Program Active / Inactive Status */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 mt-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-slate-500">Program Status:</span>
                          <button
                            type="button"
                            onClick={() => {
                              setStudents(prev =>
                                prev.map((s, idx) => (idx === i ? { ...s, isInactive: !s.isInactive } : s))
                              );
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                              student.isInactive
                                ? 'bg-rose-100 text-rose-700 hover:bg-rose-200 border border-rose-200'
                                : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-200'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${student.isInactive ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                            {student.isInactive ? 'Inactive (Left Program)' : 'Active in Program'}
                          </button>
                        </div>
                        {student.isInactive && (
                          <span className="text-[10px] text-rose-500 italic font-medium">
                            Excluded from dues & batch tools
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Granular Admin Roles (Full Admin Exclusive) */}
          {type !== 'editProfile' && canAssignRoles && (
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-amber-600" />
                  Administrator Roles
                </span>
                <span className="text-[10px] text-slate-500">Full Admin exclusive</span>
              </div>
              <AdminRoleSelector
                roles={adminRoles}
                onChange={next => {
                  setAdminRoles(next);
                  if (next.length > 0 && accountType === 'family' && students.every(s => !s.name.trim())) {
                    setAccountType('personnel');
                    setStudents([]);
                  }
                }}
                disableFullUncheck={isLastFullAdmin}
                compact
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-4 cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Saving...' : type === 'newUser' ? 'Create Account' : 'Save Changes'}
          </button>
        </form>
      </div>
    </div>
  );
};
