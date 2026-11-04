import React, { useState, useMemo } from 'react';
import {
  UserPlus,
  Plus,
  Minus,
  Edit,
  Trash2,
  Activity,
  CheckSquare,
  Square,
  ChevronUp,
  ChevronDown,
  X,
  Pin,
  QrCode,
  Shield,
} from 'lucide-react';
import { User, SiteSettings } from '../types/ledger';
import { formatCurrency } from '../utils/formatters';
import { PaymentQrCodeModal } from './modals/PaymentQrCodeModal';

interface StudentDirectoryProps {
  users: User[];
  siteSettings: SiteSettings;
  initialNegativeOnly?: boolean;
  onNavigateToSettings?: () => void;
  onOpenModal: (type: string, userId?: string | null, studentId?: string | null) => void;
  onNavigateToUser: (userId: string) => void;
  onDeleteUser: (userId: string) => void;
  onBatchCredit: (userIds: string[]) => void;
  onBatchDebit: (userIds: string[]) => void;
  onBatchDelete: (userIds: string[]) => void;
}

export const StudentDirectory: React.FC<StudentDirectoryProps> = ({
  users,
  siteSettings,
  initialNegativeOnly = false,
  onNavigateToSettings,
  onOpenModal,
  onNavigateToUser,
  onDeleteUser,
  onBatchCredit,
  onBatchDebit,
  onBatchDelete,
}) => {
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [qrModal, setQrModal] = useState<{ isOpen: boolean; user: User | null; studentId?: string | null }>({
    isOpen: false,
    user: null,
    studentId: null,
  });
  const [filters, setFilters] = useState({
    user: '',
    student: '',
    section: '',
    graduation: '',
    schoolLevel: '',
    negativeOnly: initialNegativeOnly,
  });

  const [sortConfig, setSortConfig] = useState<{
    key: 'studentName' | 'name' | 'section' | 'schoolLevel' | 'graduationYear' | 'balance';
    direction: 'asc' | 'desc';
  }>({ key: 'studentName', direction: 'asc' });

  const filteredUsers = useMemo(() => {
    return users.filter(u => {
      if (u.id === 'system_master_account') return false;
      if (filters.negativeOnly && u.balance >= 0) return false;

      const matchesUser =
        !filters.user ||
        u.name.toLowerCase().includes(filters.user.toLowerCase()) ||
        u.email.toLowerCase().includes(filters.user.toLowerCase());

      const matchesStudent =
        !filters.student ||
        u.students?.some(s => s.name.toLowerCase().includes(filters.student.toLowerCase()));

      const matchesSection =
        !filters.section ||
        u.students?.some(s => (s.section || '').toLowerCase().includes(filters.section.toLowerCase()));

      const matchesGrad =
        !filters.graduation ||
        u.students?.some(s => String(s.graduationYear || '').includes(filters.graduation));

      const matchesLevel =
        !filters.schoolLevel ||
        u.students?.some(s => s.schoolLevel === filters.schoolLevel);

      return matchesUser && matchesStudent && matchesSection && matchesGrad && matchesLevel;
    });
  }, [users, filters]);

  const sortedUsers = useMemo(() => {
    const list = [...filteredUsers];
    list.sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';

      if (sortConfig.key === 'balance') {
        aVal = a.balance;
        bVal = b.balance;
      } else if (sortConfig.key === 'name') {
        aVal = a.name.toLowerCase();
        bVal = b.name.toLowerCase();
      } else if (sortConfig.key === 'studentName') {
        aVal = a.students?.[0]?.name?.toLowerCase() || '';
        bVal = b.students?.[0]?.name?.toLowerCase() || '';
      } else if (sortConfig.key === 'section') {
        aVal = a.students?.[0]?.section?.toLowerCase() || '';
        bVal = b.students?.[0]?.section?.toLowerCase() || '';
      } else if (sortConfig.key === 'graduationYear') {
        aVal = Number(a.students?.[0]?.graduationYear || 0);
        bVal = Number(b.students?.[0]?.graduationYear || 0);
      } else if (sortConfig.key === 'schoolLevel') {
        aVal = a.students?.[0]?.schoolLevel?.toLowerCase() || '';
        bVal = b.students?.[0]?.schoolLevel?.toLowerCase() || '';
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [filteredUsers, sortConfig]);

  const handleSort = (key: typeof sortConfig.key) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const toggleSelectUser = (id: string) => {
    setSelectedUserIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedUserIds.length === sortedUsers.length && sortedUsers.length > 0) {
      setSelectedUserIds([]);
    } else {
      setSelectedUserIds(sortedUsers.map(u => u.id));
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden relative">
        {/* Floating Batch Action Banner */}
        {selectedUserIds.length > 0 && (
          <div className="absolute top-0 left-0 right-0 bg-purple-600 text-white px-6 py-3 flex items-center justify-between z-10 animate-in slide-in-from-top-4 shadow-lg">
            <div className="flex items-center gap-3">
              <span className="bg-purple-800 text-purple-100 text-xs px-2.5 py-1 rounded-full font-bold">
                {selectedUserIds.length} Selected
              </span>
              <span className="text-sm font-medium">Batch Operations</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  const targetUser = users.find(u => u.id === selectedUserIds[0]);
                  if (targetUser) {
                    setQrModal({
                      isOpen: true,
                      user: targetUser,
                      studentId: targetUser.students?.[0]?.id || null,
                    });
                  }
                }}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 shadow-xs text-white"
                title="Generate Payment QR Code for selected account"
              >
                <QrCode className="w-3.5 h-3.5" /> Payment QR
              </button>
              <button
                onClick={() => onBatchCredit(selectedUserIds)}
                className="px-3.5 py-1.5 bg-purple-500 hover:bg-purple-400 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Credit
              </button>
              <button
                onClick={() => onBatchDebit(selectedUserIds)}
                className="px-3.5 py-1.5 bg-purple-700 hover:bg-purple-800 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <Minus className="w-3.5 h-3.5" /> Debit
              </button>
              <button
                onClick={() => onBatchDelete(selectedUserIds)}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
              <button
                onClick={() => setSelectedUserIds([])}
                className="hover:bg-purple-500 p-1 rounded-lg transition-colors ml-2"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
          <div>
            <h2 className="text-lg font-bold text-slate-800">Student & Parent Directory</h2>
            <p className="text-xs text-slate-500">
              {sortedUsers.length} accounts matching current filters
            </p>
          </div>
          <button
            onClick={() => onOpenModal('newUser')}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>New Account</span>
          </button>
        </div>

        {/* Filters */}
        <div className="p-5 bg-white border-b border-slate-100 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
            <input
              type="text"
              placeholder="Search Parent / Email..."
              value={filters.user}
              onChange={e => setFilters(prev => ({ ...prev, user: e.target.value }))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="text"
              placeholder="Search Student..."
              value={filters.student}
              onChange={e => setFilters(prev => ({ ...prev, student: e.target.value }))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="text"
              placeholder="Section (e.g. Band)..."
              value={filters.section}
              onChange={e => setFilters(prev => ({ ...prev, section: e.target.value }))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="text"
              placeholder="Grad Year..."
              value={filters.graduation}
              onChange={e => setFilters(prev => ({ ...prev, graduation: e.target.value }))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
            <select
              value={filters.schoolLevel}
              onChange={e => setFilters(prev => ({ ...prev, schoolLevel: e.target.value }))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              <option value="">All School Levels</option>
              <option value="High School">High School</option>
              <option value="Middle School">Middle School</option>
            </select>
          </div>
          <div className="flex items-center pt-1">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.negativeOnly}
                onChange={e => setFilters(prev => ({ ...prev, negativeOnly: e.target.checked }))}
                className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500"
              />
              <span>Show only students with negative balances (owed)</span>
            </label>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th className="px-5 py-3.5 w-10">
                  <button onClick={toggleSelectAll} className="p-0.5">
                    {selectedUserIds.length === sortedUsers.length && sortedUsers.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th
                  onClick={() => handleSort('studentName')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Student(s){' '}
                    {sortConfig.key === 'studentName' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('name')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Parent (User){' '}
                    {sortConfig.key === 'name' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('section')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Section{' '}
                    {sortConfig.key === 'section' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('schoolLevel')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Level{' '}
                    {sortConfig.key === 'schoolLevel' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('graduationYear')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Grad Year{' '}
                    {sortConfig.key === 'graduationYear' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('balance')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100 text-right"
                >
                  <div className="flex items-center justify-end gap-1">
                    Balance{' '}
                    {sortConfig.key === 'balance' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-8 text-center text-slate-400">
                    No accounts found matching your filters.
                  </td>
                </tr>
              ) : (
                sortedUsers.map(user => {
                  const isSelected = selectedUserIds.includes(user.id);
                  return (
                    <tr
                      key={user.id}
                      className={`group hover:bg-slate-50 transition-colors ${
                        isSelected ? 'bg-blue-50/50' : ''
                      }`}
                    >
                      <td className="px-5 py-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectUser(user.id)}
                          className="w-4 h-4 text-blue-600 rounded"
                        />
                      </td>
                      <td className="px-5 py-3.5 font-bold text-slate-800">
                        <button
                          onClick={() => onNavigateToUser(user.id)}
                          className="hover:text-blue-600 hover:underline text-left font-semibold"
                        >
                          {user.students && user.students.length > 0 ? (
                            user.students.map(s => s.name).join(', ')
                          ) : user.isAdmin ? (
                            <span className="inline-flex items-center gap-1 text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded text-xs font-semibold">
                              <Shield className="w-3 h-3 text-purple-600" /> Personnel / Admin
                            </span>
                          ) : (
                            <span className="text-slate-500 text-xs italic font-normal flex items-center gap-1">
                              Staff / No students
                            </span>
                          )}
                        </button>
                        {user.notes && user.notes.some(n => n.isPinned) && (
                          <span
                            className="inline-flex items-center gap-1 ml-2 px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800 border border-amber-200 font-semibold"
                            title={`Pinned Note: ${user.notes.find(n => n.isPinned)?.content}`}
                          >
                            <Pin className="w-2.5 h-2.5 fill-amber-700 text-amber-700" />
                            <span>{user.notes.find(n => n.isPinned)?.statusTag}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        <div className="font-medium text-slate-800">{user.name}</div>
                        <div className="text-slate-400">{user.email}</div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {user.students?.map(s => s.section || '—').join(', ') || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {user.students?.map(s => s.schoolLevel).join(', ') || '—'}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {user.students?.map(s => s.graduationYear || '—').join(', ') || '—'}
                      </td>
                      <td
                        className={`px-5 py-3.5 font-bold text-right text-sm whitespace-nowrap ${
                          user.balance < 0 ? 'text-rose-600' : 'text-slate-800'
                        }`}
                      >
                        {formatCurrency(user.balance)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100">
                          <button
                            onClick={() =>
                              onOpenModal(
                                'credit',
                                user.id,
                                user.students?.length === 1 ? user.students[0].id : null
                              )
                            }
                            title="Add Credit"
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              onOpenModal(
                                'debit',
                                user.id,
                                user.students?.length === 1 ? user.students[0].id : null
                              )
                            }
                            title="Add Debit"
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onOpenModal('editUser', user.id)}
                            title="Edit User"
                            className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onDeleteUser(user.id)}
                            title="Delete Account"
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              setQrModal({
                                isOpen: true,
                                user,
                                studentId: user.students?.[0]?.id || null,
                              })
                            }
                            title="Generate Student Payment QR Code"
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onNavigateToUser(user.id)}
                            title="View Account Statement"
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          >
                            <Activity className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Student Payment QR Code Modal */}
      {qrModal.isOpen && qrModal.user && (
        <PaymentQrCodeModal
          isOpen={qrModal.isOpen}
          onClose={() => setQrModal({ isOpen: false, user: null, studentId: null })}
          user={qrModal.user}
          initialStudentId={qrModal.studentId}
          siteSettings={siteSettings}
          isAdmin={true}
          onNavigateToSettings={onNavigateToSettings}
        />
      )}
    </div>
  );
};
