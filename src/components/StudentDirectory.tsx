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
  Flag,
  AlertCircle,
  MailX,
} from 'lucide-react';
import { User, SiteSettings } from '../types/ledger';
import { formatCurrency } from '../utils/formatters';
import { PaymentQrCodeModal } from './modals/PaymentQrCodeModal';
import { AccountReviewModal } from './modals/AccountReviewModal';
import { apiToggleUserReview, apiBatchUserReview } from '../services/api';

interface StudentDirectoryProps {
  users: User[];
  siteSettings: SiteSettings;
  initialNegativeOnly?: boolean;
  currentUser?: User | null;
  onReloadData?: () => Promise<void>;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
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
  currentUser,
  onReloadData,
  onShowToast,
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

  const [filters, setFilters] = useState({
    user: '',
    student: '',
    section: '',
    graduation: '',
    schoolLevel: '',
    negativeOnly: initialNegativeOnly,
    reviewOnly: false,
    noEmailOnly: false,
  });

  const [sortConfig, setSortConfig] = useState<{
    key: 'studentName' | 'name' | 'section' | 'schoolLevel' | 'graduationYear' | 'balance' | 'needsReview';
    direction: 'asc' | 'desc';
  }>({ key: 'studentName', direction: 'asc' });

  // Student accounts only: exclude Personnel/Admin accounts with no active linked students, and exclude inactive students
  const studentAccounts = useMemo(() => {
    return users
      .filter(u => u.id !== 'system_master_account')
      .map(u => ({
        ...u,
        students: (u.students || []).filter(s => !s.isInactive),
      }))
      .filter(u => u.students.length > 0);
  }, [users]);

  // Total count of student accounts tagged for further review
  const reviewCount = useMemo(() => {
    return studentAccounts.filter(u => u.needsReview).length;
  }, [studentAccounts]);

  // Total count of student accounts without an email address (login inactive)
  const noEmailCount = useMemo(() => {
    return studentAccounts.filter(u => !u.email || !u.email.trim()).length;
  }, [studentAccounts]);

  const filteredUsers = useMemo(() => {
    return studentAccounts.filter(u => {
      if (filters.negativeOnly && u.balance >= 0) return false;
      if (filters.reviewOnly && !u.needsReview) return false;
      if (filters.noEmailOnly && (u.email && u.email.trim().length > 0)) return false;

      const matchesUser =
        !filters.user ||
        u.name.toLowerCase().includes(filters.user.toLowerCase()) ||
        (u.email ? u.email.toLowerCase().includes(filters.user.toLowerCase()) : false);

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
  }, [studentAccounts, filters]);

  const sortedUsers = useMemo(() => {
    const list = [...filteredUsers];
    list.sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';

      if (sortConfig.key === 'needsReview') {
        aVal = a.needsReview ? 1 : 0;
        bVal = b.needsReview ? 1 : 0;
      } else if (sortConfig.key === 'balance') {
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
    if (selectedUserIds.length === 0) return;
    const selectedNames = users
      .filter(u => selectedUserIds.includes(u.id))
      .map(u => u.name);

    if (needsReview) {
      setReviewModal({
        isOpen: true,
        user: null,
        targetUserIds: selectedUserIds,
        targetUserNames: selectedNames,
      });
    } else {
      handleClearBatchReview(selectedUserIds);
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
      setSelectedUserIds([]);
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
      setSelectedUserIds([]);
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
        {selectedUserIds.length > 0 && (
          <div className="absolute top-0 left-0 right-0 bg-purple-600 text-white px-6 py-3 flex items-center justify-between z-10 animate-in slide-in-from-top-4 shadow-lg">
            <div className="flex items-center gap-3">
              <span className="bg-purple-800 text-purple-100 text-xs px-2.5 py-1 rounded-full font-bold">
                {selectedUserIds.length} Selected
              </span>
              <span className="text-sm font-medium">Batch Operations</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => handleBatchTagReview(true)}
                className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-900 transition-colors rounded-xl text-xs font-bold flex items-center gap-1 shadow-xs cursor-pointer"
                title="Tag selected accounts for further review"
              >
                <Flag className="w-3.5 h-3.5 fill-slate-900 text-slate-900" /> Tag for Review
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
                  const targetUser = users.find(u => u.id === selectedUserIds[0]);
                  if (targetUser) {
                    setQrModal({
                      isOpen: true,
                      user: targetUser,
                      studentId: targetUser.students?.[0]?.id || null,
                    });
                  }
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 shadow-xs text-white cursor-pointer"
                title="Generate Payment QR Code for selected account"
              >
                <QrCode className="w-3.5 h-3.5" /> Payment QR
              </button>
              <button
                onClick={() => onBatchCredit(selectedUserIds)}
                className="px-3 py-1.5 bg-purple-500 hover:bg-purple-400 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Credit
              </button>
              <button
                onClick={() => onBatchDebit(selectedUserIds)}
                className="px-3 py-1.5 bg-purple-700 hover:bg-purple-800 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" /> Debit
              </button>
              <button
                onClick={() => onBatchDelete(selectedUserIds)}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </button>
              <button
                onClick={() => setSelectedUserIds([])}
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
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-lg font-bold text-slate-800">Student & Parent Directory</h2>
              {reviewCount > 0 && (
                <button
                  type="button"
                  onClick={() => setFilters(prev => ({ ...prev, reviewOnly: !prev.reviewOnly }))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer shadow-2xs ${
                    filters.reviewOnly
                      ? 'bg-amber-500 text-white ring-2 ring-amber-300'
                      : 'bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200'
                  }`}
                  title={filters.reviewOnly ? 'Click to show all accounts' : 'Click to list only accounts tagged for review'}
                >
                  <Flag className={`w-3.5 h-3.5 ${filters.reviewOnly ? 'fill-white text-white' : 'fill-amber-500 text-amber-700'}`} />
                  <span>{reviewCount} Tagged for Review</span>
                </button>
              )}
              {noEmailCount > 0 && (
                <button
                  type="button"
                  onClick={() => setFilters(prev => ({ ...prev, noEmailOnly: !prev.noEmailOnly }))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer shadow-2xs ${
                    filters.noEmailOnly
                      ? 'bg-amber-600 text-white ring-2 ring-amber-300'
                      : 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100'
                  }`}
                  title={filters.noEmailOnly ? 'Click to show all accounts' : 'Click to list only accounts with missing email'}
                >
                  <MailX className={`w-3.5 h-3.5 ${filters.noEmailOnly ? 'text-white' : 'text-amber-700'}`} />
                  <span>{noEmailCount} Missing Email</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {filters.noEmailOnly ? (
                <span className="text-amber-800 font-semibold flex items-center gap-1">
                  <span>Filtered: Showing {sortedUsers.length} of {noEmailCount} account{noEmailCount === 1 ? '' : 's'} without email address (login inactive)</span>
                  <button
                    type="button"
                    onClick={() => setFilters(prev => ({ ...prev, noEmailOnly: false }))}
                    className="ml-2 text-blue-600 hover:underline font-normal cursor-pointer"
                  >
                    (Show all accounts)
                  </button>
                </span>
              ) : filters.reviewOnly ? (
                <span className="text-amber-800 font-semibold flex items-center gap-1">
                  <span>Filtered: Showing {sortedUsers.length} of {reviewCount} account{reviewCount === 1 ? '' : 's'} tagged for review</span>
                  <button
                    type="button"
                    onClick={() => setFilters(prev => ({ ...prev, reviewOnly: false }))}
                    className="ml-2 text-blue-600 hover:underline font-normal cursor-pointer"
                  >
                    (Show all accounts)
                  </button>
                </span>
              ) : (
                <span>{sortedUsers.length} accounts matching current filters</span>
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
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={filters.negativeOnly}
                  onChange={e => setFilters(prev => ({ ...prev, negativeOnly: e.target.checked }))}
                  className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                />
                <span>Show only students with negative balances (owed)</span>
              </label>

              {/* Tagged for Review Filter Option */}
              <label
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all select-none ${
                  filters.reviewOnly
                    ? 'bg-amber-500 text-white border-amber-600 shadow-2xs ring-2 ring-amber-300/60'
                    : 'bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100/80'
                }`}
              >
                <input
                  type="checkbox"
                  checked={filters.reviewOnly}
                  onChange={e => setFilters(prev => ({ ...prev, reviewOnly: e.target.checked }))}
                  className="sr-only"
                />
                <Flag className={`w-3.5 h-3.5 ${filters.reviewOnly ? 'fill-white text-white' : 'fill-amber-500 text-amber-700'}`} />
                <span>Show only accounts tagged for review</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    filters.reviewOnly ? 'bg-white text-amber-900' : 'bg-amber-200 text-amber-900'
                  }`}
                >
                  {reviewCount}
                </span>
              </label>

              {/* Missing Email Filter Option */}
              <label
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-all select-none ${
                  filters.noEmailOnly
                    ? 'bg-amber-600 text-white border-amber-700 shadow-2xs ring-2 ring-amber-300/60'
                    : 'bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100/80'
                }`}
                title="Filter accounts that do not have an email address associated"
              >
                <input
                  type="checkbox"
                  checked={filters.noEmailOnly}
                  onChange={e => setFilters(prev => ({ ...prev, noEmailOnly: e.target.checked }))}
                  className="sr-only"
                />
                <MailX className={`w-3.5 h-3.5 ${filters.noEmailOnly ? 'text-white' : 'text-amber-700'}`} />
                <span>Show accounts missing email</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    filters.noEmailOnly ? 'bg-white text-amber-900' : 'bg-amber-200 text-amber-900'
                  }`}
                >
                  {noEmailCount}
                </span>
              </label>
            </div>

            <div className="flex items-center gap-3">
              {filters.noEmailOnly && (
                <button
                  type="button"
                  onClick={() => setFilters(prev => ({ ...prev, noEmailOnly: false }))}
                  className="text-xs text-amber-800 hover:text-amber-950 font-semibold underline cursor-pointer"
                >
                  Clear missing email filter
                </button>
              )}
              {filters.reviewOnly && (
                <button
                  type="button"
                  onClick={() => setFilters(prev => ({ ...prev, reviewOnly: false }))}
                  className="text-xs text-amber-800 hover:text-amber-950 font-semibold underline cursor-pointer"
                >
                  Clear review filter (show all {studentAccounts.length} student accounts)
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th className="px-5 py-3.5 w-10">
                  <button onClick={toggleSelectAll} className="p-0.5 cursor-pointer">
                    {selectedUserIds.length === sortedUsers.length && sortedUsers.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th
                  onClick={() => handleSort('needsReview')}
                  className="px-3 py-3.5 cursor-pointer hover:bg-slate-100 text-center w-28"
                  title="Sort by review status"
                >
                  <div className="flex items-center justify-center gap-1">
                    <Flag className="w-3.5 h-3.5 text-amber-500" />
                    <span>Review</span>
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
                  <td colSpan={9} className="px-6 py-12 text-center text-slate-400">
                    <div className="max-w-sm mx-auto space-y-2">
                      <Flag className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="font-semibold text-slate-700">No accounts matched your filters.</p>
                      {filters.noEmailOnly && (
                        <p className="text-xs text-slate-500">
                          There are currently no accounts missing an email address. All accounts in this directory have an active email address.
                        </p>
                      )}
                      {filters.reviewOnly && !filters.noEmailOnly && (
                        <p className="text-xs text-slate-500">
                          There are currently no accounts tagged for further review. You can quickly flag any account by clicking the flag icon on its row.
                        </p>
                      )}
                      {(filters.reviewOnly || filters.noEmailOnly) && (
                        <button
                          type="button"
                          onClick={() => setFilters(prev => ({ ...prev, reviewOnly: false, noEmailOnly: false }))}
                          className="mt-2 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Show All Accounts
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                sortedUsers.map(user => {
                  const isSelected = selectedUserIds.includes(user.id);
                  const isUnderReview = Boolean(user.needsReview);

                  return (
                    <tr
                      key={user.id}
                      className={`group hover:bg-slate-50/80 transition-colors ${
                        isSelected
                          ? 'bg-blue-50/50'
                          : isUnderReview
                          ? 'bg-amber-50/25 border-l-4 border-l-amber-500'
                          : ''
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="px-5 py-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectUser(user.id)}
                          className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                        />
                      </td>

                      {/* Review Tag Quick-Action Column */}
                      <td className="px-3 py-3.5 text-center whitespace-nowrap">
                        {isUnderReview ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={togglingReviewId === user.id}
                              onClick={() => handleQuickToggleReview(user)}
                              title={
                                user.reviewReason
                                  ? `Review Note: "${user.reviewReason}"\n(Click to clear tag)`
                                  : 'Account tagged for further review (Click to clear tag)'
                              }
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-2xs font-bold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 transition-all cursor-pointer shadow-2xs group/btn"
                            >
                              <Flag className="w-3.5 h-3.5 fill-amber-500 text-amber-700 shrink-0" />
                              <span>Review</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenReviewModal(user)}
                              title="Edit review note / reason"
                              className="p-1 text-amber-600 hover:text-amber-800 hover:bg-amber-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Edit className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={togglingReviewId === user.id}
                            onClick={() => handleQuickToggleReview(user)}
                            title="Click to flag this account for further review"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-2xs font-medium text-slate-400 hover:text-amber-800 hover:bg-amber-50 hover:border-amber-200 border border-transparent transition-all cursor-pointer opacity-40 hover:opacity-100 group-hover:opacity-80"
                          >
                            <Flag className="w-3.5 h-3.5 hover:fill-amber-400" />
                            <span className="hidden xl:inline">Tag</span>
                          </button>
                        )}
                      </td>

                      {/* Student Name */}
                      <td className="px-5 py-3.5 font-bold text-slate-800">
                        <div className="flex flex-col">
                          <button
                            onClick={() => onNavigateToUser(user.id)}
                            className="hover:text-blue-600 hover:underline text-left font-semibold cursor-pointer"
                          >
                            {user.students.map(s => s.name).join(', ')}
                          </button>

                          {/* Review Reason sub-badge if present */}
                          {isUnderReview && user.reviewReason && (
                            <div
                              className="text-2xs text-amber-800 font-medium flex items-center gap-1 mt-0.5 max-w-xs truncate"
                              title={user.reviewReason}
                            >
                              <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="truncate">{user.reviewReason}</span>
                            </div>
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
                          <div className="mt-1">
                            <span
                              className="inline-flex items-center gap-1 text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 font-medium"
                              title="No email address associated. User cannot log in until an email is linked, but spending and transactions are fully tracked."
                            >
                              <MailX className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>No email (login inactive)</span>
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Section */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {user.students?.map(s => s.section || '—').join(', ') || '—'}
                      </td>

                      {/* School Level */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {user.students?.map(s => s.schoolLevel).join(', ') || '—'}
                      </td>

                      {/* Graduation Year */}
                      <td className="px-5 py-3.5 text-slate-600 text-xs">
                        {user.students?.map(s => s.graduationYear || '—').join(', ') || '—'}
                      </td>

                      {/* Balance */}
                      <td
                        className={`px-5 py-3.5 font-bold text-right text-sm whitespace-nowrap ${
                          user.balance < 0 ? 'text-rose-600' : 'text-slate-800'
                        }`}
                      >
                        {formatCurrency(user.balance)}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100">
                          {/* Review Tag Action Button */}
                          <button
                            onClick={() => handleOpenReviewModal(user)}
                            title={isUnderReview ? 'Edit review note / status' : 'Tag account for review'}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              isUnderReview
                                ? 'text-amber-600 hover:bg-amber-100 bg-amber-50'
                                : 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'
                            }`}
                          >
                            <Flag className={`w-4 h-4 ${isUnderReview ? 'fill-amber-500' : ''}`} />
                          </button>

                          <button
                            onClick={() =>
                              onOpenModal(
                                'credit',
                                user.id,
                                user.students?.length === 1 ? user.students[0].id : null
                              )
                            }
                            title="Add Credit"
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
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
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onOpenModal('editUser', user.id)}
                            title="Edit User"
                            className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onDeleteUser(user.id)}
                            title="Delete Account"
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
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
