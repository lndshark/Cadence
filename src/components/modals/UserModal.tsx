import React, { useState } from 'react';
import { UserPlus, Edit, Plus, X } from 'lucide-react';
import { User } from '../../types/ledger';

interface UserModalProps {
  isOpen: boolean;
  type: 'newUser' | 'editUser' | 'editProfile';
  user?: User | null;
  onClose: () => void;
  onSubmit: (data: any) => Promise<void>;
}

export const UserModal: React.FC<UserModalProps> = ({
  isOpen,
  type,
  user,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [password, setPassword] = useState('');
  const [isAdmin, setIsAdmin] = useState(user?.isAdmin || false);
  const [students, setStudents] = useState<
    Array<{ id: string; name: string; graduationYear: string; section: string; schoolLevel: string }>
  >(() => {
    if (user?.students && user.students.length > 0) {
      return user.students.map(s => ({
        id: s.id,
        name: s.name,
        graduationYear: String(s.graduationYear || ''),
        section: s.section || '',
        schoolLevel: s.schoolLevel || 'High School',
      }));
    }
    return [
      {
        id: `st_${Date.now()}`,
        name: '',
        graduationYear: '',
        section: '',
        schoolLevel: 'High School',
      },
    ];
  });

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const addStudentRow = () => {
    setStudents(prev => [
      ...prev,
      {
        id: `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: '',
        graduationYear: '',
        section: '',
        schoolLevel: 'High School',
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
    if (!isAdmin && validStudents.length === 0) {
      setErrorMessage('Please add at least one student name. Financial transactions must be applied to a student, not a general family account.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        name,
        email,
        phoneNumber,
        isAdmin,
        newPassword: password.trim() ? password.trim() : undefined,
        students: validStudents,
      });
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save account.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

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
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Account Holder Full Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
            <input
              type="tel"
              value={phoneNumber}
              onChange={e => setPhoneNumber(e.target.value)}
              placeholder="(555) 000-0000"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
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
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
              />
            </div>
          )}

          {/* Associated Students */}
          {type !== 'editProfile' && (
            <div className="pt-3 border-t border-slate-100">
              <div className="flex justify-between items-center mb-3">
                <span className="text-xs font-bold text-slate-800">Associated Students</span>
                <button
                  type="button"
                  onClick={addStudentRow}
                  className="px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Student
                </button>
              </div>

              <div className="space-y-3">
                {students.map((student, i) => (
                  <div
                    key={student.id}
                    className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl relative space-y-2.5"
                  >
                    {students.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeStudentRow(i)}
                        className="absolute top-2.5 right-2.5 text-slate-400 hover:text-rose-500 p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Student Name
                      </label>
                      <input
                        type="text"
                        required
                        value={student.name}
                        onChange={e => {
                          const n = e.target.value;
                          setStudents(prev =>
                            prev.map((s, idx) => (idx === i ? { ...s, name: n } : s))
                          );
                        }}
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white"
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
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white"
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
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                          School Level
                        </label>
                        <select
                          value={student.schoolLevel}
                          onChange={e => {
                            const lvl = e.target.value;
                            setStudents(prev =>
                              prev.map((s, idx) => (idx === i ? { ...s, schoolLevel: lvl } : s))
                            );
                          }}
                          className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs outline-none bg-white"
                        >
                          <option value="High School">High School</option>
                          <option value="Middle School">Middle School</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Admin Toggle */}
          {type !== 'editProfile' && (
            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="isAdminCheckbox"
                checked={isAdmin}
                onChange={e => setIsAdmin(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded border-slate-300"
              />
              <label htmlFor="isAdminCheckbox" className="text-xs font-semibold text-slate-700">
                Grant Administrator Privileges
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-4"
          >
            {submitting ? 'Saving...' : type === 'newUser' ? 'Create Account' : 'Save Changes'}
          </button>
        </form>
      </div>
    </div>
  );
};
