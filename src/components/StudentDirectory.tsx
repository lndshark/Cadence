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
  Flag,
  AlertCircle,
  MailX,
  UserX,
} from 'lucide-react';
import { User, Student, Transaction, SiteSettings } from '../types/ledger';
import { formatCurrency } from '../utils/formatters';
import { PaymentQrCodeModal } from './modals/PaymentQrCodeModal';
import { AccountReviewModal } from './modals/AccountReviewModal';
import { apiToggleUserReview, apiBatchUserReview, apiToggleStudentInactive } from '../services/api';

interface StudentDirectoryProps {
  users: User[];
  transactions?: Transaction[];
  siteSettings: SiteSettings;
  initialNegativeOnly?: boolean;
  currentUser?: User | null;
  onReloadData?: () => Promise<void>;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateToSettings?: () => void;
  onOpenModal: (type: string, userId?: string | null, studentId?: string | null) => void;
  onNavigateToUser: (userId: string) => void;
  onDeleteUser: (userId: string) => void;
  onDeleteStudent?: (userId: string, studentId: string) => void;
  onBatchCredit: (targets: string[]) => void;
  onBatchDebit: (targets: string[]) => void;
  onBatchDelete: (userIds: string[]) => void;
}

interface StudentRow {
  rowKey: string;
  user: User;
  student: Student;
  studentBalance: number;
  hasMultipleStudents: boolean;
}

export const StudentDirectory: React.FC<StudentDirectoryProps> = ({
  users,
  transactions = [],
  siteSettings,
  initialNegativeOnly = false,
  currentUser,
  onReloadData,
  onShowToast,
  onNavigateToSettings,
  onOpenModal,
  onNavigateToUser,
  onDeleteUser,
  onDeleteStudent,
  onBatchCredit,
  onBatchDebit,
  onBatchDelete,
}) => {
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [qrModal, setQrModal] = useState<{ isOpen: boolean; user: User | null; studentId?: string | null }>({
    isOpen: false,
    user: null,
    studentId: null,
  });

  const [reviewModal, setReviewModal] = useState<{
    isOpen: boolean;
    user?: User | null;
    targetUserIds?: string[];
    targetUserNames?: string[];
  }>({
    isOpen: false,
    user: null,
    targetUserIds: [],
    targetUserNames: [],
  });

  const [togglingReviewId, setTogglingReviewId] = useState<string | null>(null);
  const [togglingInactiveId, setTogglingInactiveId] = useState<string | null>(null);

  const [filters, setFilters] = useState({
    user: '',
    student: '',
    section: '',
    graduation: '',
    schoolLevel: '',
    negativeOnly: initialNegativeOnly,
    reviewOnly: false,
    noEmailOnly: false,
    inactiveOnly: false,
  });

  const [sortConfig, setSortConfig] = useState<{
    key: 'studentName' | 'name' | 'section' | 'schoolLevel' | 'graduationYear' | 'balance' | 'needsReview';
    direction: 'asc' | 'desc';
  }>({ key: 'studentName', direction: 'asc' });

  // Precompute per-student balances from transactions
  const studentBalanceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of transactions) {
      if (!t.studentId || t.userId === 'system_master_account') continue;
      const key = `${t.userId}|${t.studentId}`;
      const prev = map.get(key) || 0;
      map.set(key, prev + (t.type === 'credit' ? t.amount : -t.amount));
    }
    return map;
  }, [transactions]);

  // Flatten all students across non-master users into individual student rows
  const allStudentRows = useMemo<StudentRow[]>(() => {
    const rows: StudentRow[] = [];
    for (const u of users) {
      if (u.id === 'system_master_account') continue;
      const students = u.students || [];
      if (students.length === 0) continue;
      const hasMultipleStudents = students.length > 1;
      for (const s of students) {
        const rowKey = `${u.id}|${s.id}`;
        const studentBalance = hasMultipleStudents
          ? studentBalanceMap.get(rowKey) ?? 0
          : u.balance;
        rows.push({
          rowKey,
          user: u,
          student: s,
          studentBalance,
          hasMultipleStudents,
        });
      }
    }
    return rows;
  }, [users, studentBalanceMap]);

  // Active student rows (default directory scope)
  const activeStudentRows = useMemo(() => {
    return allStudentRows.filter(row => !row.student.isInactive);
  }, [allStudentRows]);

  // Total count of inactive students across all non-master accounts
  const inactiveCount = useMemo(() => {
    return allStudentRows.filter(row => Boolean(row.student.isInactive)).length;
  }, [allStudentRows]);

  // Total count of active students whose account is tagged for further review
  const reviewCount = useMemo(() => {
    return activeStudentRows.filter(row => row.user.needsReview).length;
  }, [activeStudentRows]);

  // Total count of active students whose account has no email address (login inactive)
  const noEmailCount = useMemo(() => {
    return activeStudentRows.filter(row => !row.user.email || !row.user.email.trim()).length;
  }, [activeStudentRows]);

  // Build visible student rows:
  // - Each student is listed individually, even when sharing a Parent account
  // - Default listings exclude inactive students
  // - Inactive students appear ONLY when `filters.inactiveOnly` is toggled ON or in a directed search for their name (`filters.student`)
  const filteredRows = useMemo(() => {
    const studentQuery = filters.student.trim().toLowerCase();
    const userQuery = filters.user.trim().toLowerCase();
    const sectionQuery = filters.section.trim().toLowerCase();
    const gradQuery = filters.graduation.trim();

    return allStudentRows.filter(row => {
      const { user, student, studentBalance } = row;
      const isStudentInactive = Boolean(student.isInactive);

      // Inactive visibility rules
      if (filters.inactiveOnly) {
        if (!isStudentInactive) return false;
      } else if (studentQuery.length > 0) {
        // Directed search for student name: include matching inactive students
        if (isStudentInactive && !student.name.toLowerCase().includes(studentQuery)) {
          return false;
        }
      } else {
        if (isStudentInactive) return false;
      }

      if (filters.negativeOnly && studentBalance >= 0) return false;
      if (filters.reviewOnly && !user.needsReview) return false;
      if (filters.noEmailOnly && user.email && user.email.trim().length > 0) return false;

      const matchesUser =
        !userQuery ||
        user.name.toLowerCase().includes(userQuery) ||
        (user.email ? user.email.toLowerCase().includes(userQuery) : false);

      const matchesStudent =
        !studentQuery || student.name.toLowerCase().includes(studentQuery);

      const matchesSection =
        !sectionQuery || (student.section || '').toLowerCase().includes(sectionQuery);

      const matchesGrad =
        !gradQuery || String(student.graduationYear || '').includes(gradQuery);

      const matchesLevel =
        !filters.schoolLevel || student.schoolLevel === filters.schoolLevel;

      return matchesUser && matchesStudent && matchesSection && matchesGrad && matchesLevel;
    });
  }, [allStudentRows, filters]);

  const sortedRows = useMemo(() => {
    const list = [...filteredRows];
    list.sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';

      if (sortConfig.key === 'needsReview') {
        aVal = a.user.needsReview ? 1 : 0;
        bVal = b.user.needsReview ? 1 : 0;
      } else if (sortConfig.key === 'balance') {
        aVal = a.studentBalance;
        bVal = b.studentBalance;
      } else if (sortConfig.key === 'name') {
        aVal = a.user.name.toLowerCase();
        bVal = b.user.name.toLowerCase();
      } else if (sortConfig.key === 'studentName') {
        aVal = a.student.name.toLowerCase();
        bVal = b.student.name.toLowerCase();
      } else if (sortConfig.key === 'section') {
        aVal = (a.student.section || '').toLowerCase();
        bVal = (b.student.section || '').toLowerCase();
      } else if (sortConfig.key === 'graduationYear') {
        aVal = Number(a.student.graduationYear || 0);
        bVal = Number(b.student.graduationYear || 0);
      } else if (sortConfig.key === 'schoolLevel') {
        aVal = (a.student.schoolLevel || '').toLowerCase();
        bVal = (b.student.schoolLevel || '').toLowerCase();
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return a.student.name.toLowerCase().localeCompare(b.student.name.toLowerCase());
    });
    return list;
  }, [filteredRows, sortConfig]);

  const handleSort = (key: typeof sortConfig.key) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const toggleSelectRow = (rowKey: string) => {
    setSelectedRowKeys(prev =>
      prev.includes(rowKey) ? prev.filter(x => x !== rowKey) : [...prev, rowKey]
    );
  };

  const toggleSelectAll = () => {
    const visibleKeys = sortedRows.map(r => r.rowKey);
    const allVisibleSelected =
      visibleKeys.length > 0 && visibleKeys.every(k => selectedRowKeys.includes(k));
    if (allVisibleSelected) {
      setSelectedRowKeys([]);
    } else {
      setSelectedRowKeys(visibleKeys);
    }
  };

  // Deduplicated User IDs from selected student rows (for account-level batch actions)
  const selectedUniqueUserIds = useMemo(() => {
    return Array.from(new Set(selectedRowKeys.map(k => k.split('|')[0])));
  }, [selectedRowKeys]);

  // Quick 1-click review toggle directly on a row
  const handleQuickToggleReview = async (user: User) => {
    setTogglingReviewId(user.id);
    const nextStatus = !user.needsReview;
    try {
      await apiToggleUserReview(user.id, {
        needsReview: nextStatus,
        reason: nextStatus ? (user.reviewReason || 'Flagged for further review') : undefined,
        authorName: currentUser?.name || 'Admin',
      });
      await onReloadData?.();
      if (onShowToast) {
        onShowToast(
          nextStatus
            ? `Flagged ${user.name} for further review`
            : `Cleared review tag from ${user.name}`,
          'success'
        );
      }
    } catch (err: any) {
      if (onShowToast) {
        onShowToast(err.message || 'Failed to update review status', 'error');
      }
    } finally {
      setTogglingReviewId(null);
    }
  };

  // Quick 1-click inactive toggle directly for a student
  const handleQuickToggleInactive = async (student: Student) => {
    setTogglingInactiveId(student.id);
    const nextInactive = !student.isInactive;
    try {
      await apiToggleStudentInactive(
        student.id,
        nextInactive,
        currentUser?.name || 'Admin'
      );
      await onReloadData?.();
      if (onShowToast) {
        onShowToast(
          nextInactive
            ? `Marked ${student.name} as inactive`
            : `Reactivated ${student.name}`,
          'success'
        );
      }
    } catch (err: any) {
      if (onShowToast) {
        onShowToast(err.message || 'Failed to update student status', 'error');
      }
    } finally {
      setTogglingInactiveId(null);
    }
  };

  // Open modal for detailed review reason or note
  const handleOpenReviewModal = (user: User) => {
    setReviewModal({
      isOpen: true,
      user,
      targetUserIds: [user.id],
      targetUserNames: [user.name],
    });
  };

  // Batch tag or clear review
  const handleBatchTagReview = (needsReview: boolean) => {
    if (selectedUniqueUserIds.length === 0) return;
    const selectedNames = users
      .filter(u => selectedUniqueUserIds.includes(u.id))
      .map(u => u.name);

    if (needsReview) {
      setReviewModal({
        isOpen: true,
        user: null,
        targetUserIds: selectedUniqueUserIds,
        targetUserNames: selectedNames,
      });
    } else {
      handleClearBatchReview(selectedUniqueUserIds);
    }
  };

  const handleClearBatchReview = async (userIds: string[]) => {
    try {
      await apiBatchUserReview({
        userIds,
        needsReview: false,
        authorName: currentUser?.name || 'Admin',
      });
      await onReloadData?.();
      setSelectedRowKeys([]);
      if (onShowToast) {
        onShowToast(`Cleared review tags on ${userIds.length} account(s)`, 'success');
      }
    } catch (err: any) {
      if (onShowToast) {
        onShowToast(err.message || 'Failed to clear review tags', 'error');
      }
    }
  };

  const handleReviewModalSubmit = async (data: {
    userIds: string[];
    needsReview: boolean;
    reason?: string;
  }) => {
    if (data.userIds.length === 1) {
      await apiToggleUserReview(data.userIds[0], {
        needsReview: data.needsReview,
        reason: data.reason,
        authorName: currentUser?.name || 'Admin',
      });
    } else {
      await apiBatchUserReview({
        userIds: data.userIds,
        needsReview: data.needsReview,
        reason: data.reason,
        authorName: currentUser?.name || 'Admin',
      });
    }
    await onReloadData?.();
    if (data.userIds.length > 1) {
      setSelectedRowKeys([]);
    }
    if (onShowToast) {
      onShowToast(
        data.needsReview
          ? `Tagged ${data.userIds.length === 1 ? 'account' : `${data.userIds.length} accounts`} for review`
          : `Cleared review tag`,
        'success'
      );
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden relative">
        {/* Floating Batch Action Banner */}
        {selectedRowKeys.length > 0 && (
          <div className="absolute top-0 left-0 right-0 bg-purple-600 text-white px-6 py-3 flex items-center justify-between z-10 animate-in slide-in-from-top-4 shadow-lg">
            <div className="flex items-center gap-3">
              <span className="bg-purple-800 text-purple-100 text-xs px-2.5 py-1 rounded-full font-bold">
                {selectedRowKeys.length} Selected
              </span>
              <span className="text-sm font-medium">Batch Operations</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => handleBatchTagReview(true)}
                className="px-3 py-1.5 bg-purple-500 hover:bg-purple-400 text-white transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
                title="Tag selected accounts for further review"
              >
                <Flag className="w-3.5 h-3.5" /> Flag for Review
              </button>
              <button
                onClick={() => handleBatchTagReview(false)}
                className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 text-purple-100 cursor-pointer"
                title="Clear review tags on selected accounts"
              >
                Clear Tag
              </button>
              <button
                onClick={() => {
                  const [firstUid, firstSid] = selectedRowKeys[0].split('|');
                  const targetUser = users.find(u => u.id === firstUid);
                  if (targetUser) {
                    setQrModal({
                      isOpen: true,
                      user: targetUser,
                      studentId: firstSid || targetUser.students?.[0]?.id || null,
                    });
                  }
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 shadow-xs text-white cursor-pointer"
                title="Generate Payment QR Code for selected student"
              >
                <QrCode className="w-3.5 h-3.5" /> Payment QR
              </button>
              <button
                onClick={() => onBatchCredit(selectedRowKeys)}
                className="px-3 py-1.5 bg-purple-500 hover:bg-purple-400 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Credit
              </button>
              <button
                onClick={() => onBatchDebit(selectedRowKeys)}
                className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" /> Debit
              </button>
              <button
                onClick={() => onBatchDelete(selectedUniqueUserIds)}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
              <button
                onClick={() => setSelectedRowKeys([])}
                className="hover:bg-purple-500 p-1 rounded-lg transition-colors ml-1 cursor-pointer"
                title="Cancel selection"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap justify-between items-center gap-3 bg-slate-50/50">
          <div>
            <h2 className="text-lg font-bold text-slate-800">Student & Parent Directory</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {filters.inactiveOnly ? (
                <span className="text-slate-600 font-medium flex items-center gap-1.5 flex-wrap">
                  <span>
                    Showing {sortedRows.length} of {inactiveCount} inactive student{inactiveCount === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFilters(prev => ({ ...prev, inactiveOnly: false }))}
                    className="text-blue-600 hover:underline font-normal cursor-pointer"
                  >
                    Show active
                  </button>
                </span>
              ) : filters.noEmailOnly ? (
                <span className="text-slate-600 font-medium flex items-center gap-1.5 flex-wrap">
                  <span>
                    Showing {sortedRows.length} of {noEmailCount} student{noEmailCount === 1 ? '' : 's'} without email address (login inactive)
                  </span>
                  <button
                    type="button"
                    onClick={() => setFilters(prev => ({ ...prev, noEmailOnly: false }))}
                    className="text-blue-600 hover:underline font-normal cursor-pointer"
                  >
                    Show all
                  </button>
                </span>
              ) : filters.reviewOnly ? (
                <span className="text-slate-600 font-medium flex items-center gap-1.5 flex-wrap">
                  <span>
                    Showing {sortedRows.length} of {reviewCount} flagged student{reviewCount === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFilters(prev => ({ ...prev, reviewOnly: false }))}
                    className="text-blue-600 hover:underline font-normal cursor-pointer"
                  >
                    Show all
                  </button>
                </span>
              ) : (
                <span>
                  {sortedRows.length} student{sortedRows.length === 1 ? '' : 's'} matching current filters
                </span>
              )}
            </p>
          </div>
          <button
            onClick={() => onOpenModal('newUser')}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none pr-1">
                <input
                  type="checkbox"
                  checked={filters.negativeOnly}
                  onChange={e => setFilters(prev => ({ ...prev, negativeOnly: e.target.checked }))}
                  className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                />
                <span>Negative balances only</span>
              </label>

              <span className="h-4 w-px bg-slate-200 hidden sm:inline-block" aria-hidden="true" />

              {/* Subtle Theme-Consistent Filter Toggles */}
              <button
                type="button"
                onClick={() => setFilters(prev => ({ ...prev, reviewOnly: !prev.reviewOnly }))}
                aria-pressed={filters.reviewOnly}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer select-none ${
                  filters.reviewOnly
                    ? 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800 font-medium'
                }`}
                title={filters.reviewOnly ? 'Show all accounts' : 'Filter to accounts flagged for review'}
              >
                <Flag
                  className={`w-3.5 h-3.5 ${
                    filters.reviewOnly ? 'text-blue-600 fill-current' : 'text-slate-400'
                  }`}
                />
                <span>Flagged for review</span>
                <span
                  className={`text-[11px] tabular-nums ${
                    filters.reviewOnly ? 'text-blue-600' : 'text-slate-400'
                  }`}
                >
                  ({reviewCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilters(prev => ({ ...prev, noEmailOnly: !prev.noEmailOnly }))}
                aria-pressed={filters.noEmailOnly}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer select-none ${
                  filters.noEmailOnly
                    ? 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800 font-medium'
                }`}
                title={filters.noEmailOnly ? 'Show all accounts' : 'Filter to accounts missing an email address'}
              >
                <MailX
                  className={`w-3.5 h-3.5 ${
                    filters.noEmailOnly ? 'text-blue-600' : 'text-slate-400'
                  }`}
                />
                <span>Missing email</span>
                <span
                  className={`text-[11px] tabular-nums ${
                    filters.noEmailOnly ? 'text-blue-600' : 'text-slate-400'
                  }`}
                >
                  ({noEmailCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilters(prev => ({ ...prev, inactiveOnly: !prev.inactiveOnly }))}
                aria-pressed={filters.inactiveOnly}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer select-none ${
                  filters.inactiveOnly
                    ? 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800 font-medium'
                }`}
                title={filters.inactiveOnly ? 'Show active students' : 'Filter to inactive students'}
              >
                <UserX
                  className={`w-3.5 h-3.5 ${
                    filters.inactiveOnly ? 'text-blue-600' : 'text-slate-400'
                  }`}
                />
                <span>Inactive</span>
                <span
                  className={`text-[11px] tabular-nums ${
                    filters.inactiveOnly ? 'text-blue-600' : 'text-slate-400'
                  }`}
                >
                  ({inactiveCount})
                </span>
              </button>
            </div>

            {(filters.reviewOnly || filters.noEmailOnly || filters.inactiveOnly) && (
              <button
                type="button"
                onClick={() =>
                  setFilters(prev => ({
                    ...prev,
                    reviewOnly: false,
                    noEmailOnly: false,
                    inactiveOnly: false,
                  }))
                }
                className="text-xs text-slate-500 hover:text-blue-600 font-medium cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th className="px-5 py-3.5 w-10">
                  <button onClick={toggleSelectAll} className="p-0.5 cursor-pointer">
                    {sortedRows.length > 0 && sortedRows.every(r => selectedRowKeys.includes(r.rowKey)) ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th
                  onClick={() => handleSort('needsReview')}
                  className="px-2 py-3.5 cursor-pointer hover:bg-slate-100 text-center w-10"
                  title="Sort by flagged status"
                >
                  <div className="flex items-center justify-center gap-0.5">
                    <Flag className={`w-3.5 h-3.5 ${sortConfig.key === 'needsReview' ? 'text-blue-600' : 'text-slate-400'}`} />
                    {sortConfig.key === 'needsReview' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('studentName')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Student{' '}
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
              {sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-slate-400">
                    <div className="max-w-sm mx-auto space-y-2">
                      {filters.inactiveOnly ? (
                        <UserX className="w-8 h-8 text-slate-300 mx-auto" />
                      ) : (
                        <Flag className="w-8 h-8 text-slate-300 mx-auto" />
                      )}
                      <p className="font-semibold text-slate-700">No students matched your filters.</p>
                      {filters.inactiveOnly && (
                        <p className="text-xs text-slate-500">
                          There are currently no inactive students matching your filters. You can mark any student inactive using the icon beside their name.
                        </p>
                      )}
                      {filters.noEmailOnly && !filters.inactiveOnly && (
                        <p className="text-xs text-slate-500">
                          There are currently no students missing an email address. All accounts in this directory have an active email address.
                        </p>
                      )}
                      {filters.reviewOnly && !filters.noEmailOnly && !filters.inactiveOnly && (
                        <p className="text-xs text-slate-500">
                          There are currently no accounts tagged for further review. You can quickly flag any account by clicking the flag icon on its row.
                        </p>
                      )}
                      {(filters.reviewOnly || filters.noEmailOnly || filters.inactiveOnly) && (
                        <button
                          type="button"
                          onClick={() =>
                            setFilters(prev => ({
                              ...prev,
                              reviewOnly: false,
                              noEmailOnly: false,
                              inactiveOnly: false,
                            }))
                          }
                          className="mt-2 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Show Active Students
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                sortedRows.map(row => {
                  const { rowKey, user, student, studentBalance, hasMultipleStudents } = row;
                  const isSelected = selectedRowKeys.includes(rowKey);
                  const isUnderReview = Boolean(user.needsReview);
                  const isStudentInactive = Boolean(student.isInactive);

                  return (
                    <tr
                      key={rowKey}
                      className={`group hover:bg-slate-50/80 transition-colors ${
                        isSelected
                          ? 'bg-blue-50/50'
                          : isUnderReview
                          ? 'bg-blue-50/20'
                          : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="px-5 py-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(rowKey)}
                          className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                        />
                      </td>

                      {/* Review Flag Quick-Toggle (icon-only, no text) */}
                      <td className="px-2 py-3.5 text-center whitespace-nowrap">
                        <button
                          type="button"
                          disabled={togglingReviewId === user.id}
                          onClick={() => handleQuickToggleReview(user)}
                          title={
                            isUnderReview
                              ? user.reviewReason
                                ? `Flagged: "${user.reviewReason}" — Click to clear`
                                : 'Flagged for review — Click to clear'
                              : 'Flag account for review'
                          }
                          aria-label={isUnderReview ? 'Clear review flag' : 'Flag account for review'}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                            isUnderReview
                              ? 'text-blue-600 bg-blue-50 hover:bg-blue-100'
                              : 'text-slate-300 hover:text-blue-600 hover:bg-blue-50 opacity-50 group-hover:opacity-100'
                          }`}
                        >
                          <Flag className={`w-3.5 h-3.5 ${isUnderReview ? 'fill-current' : ''}`} />
                        </button>
                      </td>

                      {/* Individual Student Name with minimalistic Inactive flag */}
                      <td className="px-5 py-3.5 font-bold text-slate-800">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={togglingInactiveId === student.id}
                              onClick={() => handleQuickToggleInactive(student)}
                              title={
                                isStudentInactive
                                  ? `${student.name} is inactive — Click to reactivate`
                                  : `Mark ${student.name} as inactive`
                              }
                              aria-label={
                                isStudentInactive
                                  ? `Reactivate ${student.name}`
                                  : `Mark ${student.name} as inactive`
                              }
                              className={`p-1 rounded-md transition-colors cursor-pointer shrink-0 disabled:opacity-50 ${
                                isStudentInactive
                                  ? 'text-blue-600 bg-blue-50 hover:bg-blue-100'
                                  : 'text-slate-300 hover:text-blue-600 hover:bg-blue-50 opacity-50 group-hover:opacity-100'
                              }`}
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigateToUser(user.id)}
                              className={`hover:text-blue-600 hover:underline text-left font-semibold cursor-pointer ${
                                isStudentInactive ? 'text-slate-400' : 'text-slate-800'
                              }`}
                            >
                              {student.name}
                            </button>
                            {isStudentInactive && (
                              <span className="text-[10px] font-medium text-slate-400">
                                Inactive
                              </span>
                            )}
                          </div>

                          {/* Subtle clickable review note if flagged */}
                          {isUnderReview && (
                            <button
                              type="button"
                              onClick={() => handleOpenReviewModal(user)}
                              className="text-[11px] text-slate-500 hover:text-blue-600 font-normal flex items-center gap-1 mt-0.5 max-w-xs truncate text-left cursor-pointer"
                              title="Click to edit review note"
                            >
                              <AlertCircle className="w-3 h-3 text-blue-500 shrink-0" />
                              <span className="truncate">{user.reviewReason || 'Flagged for review'}</span>
                            </button>
                          )}

                          {user.notes && user.notes.some(n => n.isPinned) && (
                            <span
                              className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800 border border-amber-200 font-semibold w-fit"
                              title={`Pinned Note: ${user.notes.find(n => n.isPinned)?.content}`}
                            >
                              <Pin className="w-2.5 h-2.5 fill-amber-700 text-amber-700" />
                              <span>{user.notes.find(n => n.isPinned)?.statusTag}</span>
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Parent / Account Holder */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        <div className="font-medium text-slate-800 flex items-center gap-1.5 flex-wrap">
                          <span>{user.name}</span>
                          {user.isAdmin && (
                            <span className="text-[10px] font-semibold bg-purple-50 text-purple-700 border border-purple-200 px-1.5 py-0.2 rounded">
                              Admin
                            </span>
                          )}
                        </div>
                        {user.email ? (
                          <div className="text-slate-400">{user.email}</div>
                        ) : (
                          <div
                            className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-slate-400"
                            title="No email address associated. User cannot log in until an email is linked, but spending and transactions are fully tracked."
                          >
                            <MailX className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>No email (login inactive)</span>
                          </div>
                        )}
                      </td>

                      {/* Section */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {student.section || '—'}
                      </td>

                      {/* School Level */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {student.schoolLevel || '—'}
                      </td>

                      {/* Graduation Year */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {student.graduationYear || '—'}
                      </td>

                      {/* Balance */}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div
                          className={`font-bold text-sm ${
                            studentBalance < 0 ? 'text-rose-600' : 'text-slate-800'
                          }`}
                        >
                          {formatCurrency(studentBalance)}
                        </div>
                        {hasMultipleStudents && Math.abs(user.balance - studentBalance) > 0.005 && (
                          <div
                            className="text-[10px] text-slate-400 font-normal"
                            title="Combined family account balance across all linked students"
                          >
                            Acct: {formatCurrency(user.balance)}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100">
                          <button
                            onClick={() => onOpenModal('credit', user.id, student.id)}
                            title={`Add Credit for ${student.name}`}
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onOpenModal('debit', user.id, student.id)}
                            title={`Add Debit for ${student.name}`}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onOpenModal('editUser', user.id)}
                            title="Edit Parent / Account"
                            className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              hasMultipleStudents && onDeleteStudent
                                ? onDeleteStudent(user.id, student.id)
                                : onDeleteUser(user.id)
                            }
                            title={
                              hasMultipleStudents && onDeleteStudent
                                ? `Delete Student (${student.name})`
                                : 'Delete Account'
                            }
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              setQrModal({
                                isOpen: true,
                                user,
                                studentId: student.id,
                              })
                            }
                            title={`Generate Payment QR Code for ${student.name}`}
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onNavigateToUser(user.id)}
                            title="View Account Statement"
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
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

      {/* Account Review Modal */}
      {reviewModal.isOpen && (
        <AccountReviewModal
          isOpen={reviewModal.isOpen}
          onClose={() =>
            setReviewModal({
              isOpen: false,
              user: null,
              targetUserIds: [],
              targetUserNames: [],
            })
          }
          user={reviewModal.user}
          targetUserIds={reviewModal.targetUserIds}
          targetUserNames={reviewModal.targetUserNames}
          onSubmit={handleReviewModalSubmit}
        />
      )}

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
