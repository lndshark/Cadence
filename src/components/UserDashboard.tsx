import React, { useState, useMemo } from 'react';
import {
  ArrowLeft,
  Shield,
  Edit,
  Wallet,
  Plus,
  Minus,
  Mail,
  CreditCard,
  Trash2,
  Activity,
  Download,
  Printer,
  X,
  Paperclip,
  User as UserIcon,
  AlertTriangle,
  Filter,
  Pin,
  QrCode,
  MessageSquare,
  Calendar,
  GraduationCap,
  ChevronDown,
  ChevronRight,
  Layers,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Flag,
  Package,
  ArrowDownLeft,
  MapPin,
  Tag,
  KeyRound,
  Lock,
  Bell,
  BellRing,
  Loader2,
} from 'lucide-react';
import {
  apiToggleUserReview,
  apiToggleStudentInactive,
  apiCheckinAsset,
  apiChangePassword,
} from '../services/api';
import { User, Student, Transaction, SiteSettings, Asset, CalendarEvent, UserNotification } from '../types/ledger';
import { UpcomingEventsCard } from './UpcomingEventsCard';
import { NotificationsCard } from './NotificationsCard';
import { BrowserPushPermission } from '../utils/pushClient';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatPhoneNumber,
  exportCSV,
  exportPDF,
} from '../utils/formatters';
import { QuickNotesModal } from './modals/QuickNotesModal';
import { PaymentQrCodeModal } from './modals/PaymentQrCodeModal';
import { SquarePaymentModal } from './modals/SquarePaymentModal';
import { FamilyLoginsModal } from './modals/FamilyLoginsModal';
import { generateQrCodeDataUrl, resolvePaymentUrl } from '../utils/qrcode';
import {
  getSchoolYearInfo,
  getSchoolYearForDate,
  getSchoolYearRangeFromKey,
  SchoolYearGroup,
} from '../utils/schoolYear';
import {
  canManageFinances,
  canManageAssets,
  canManageRoles,
  getAdminRoles,
} from '../utils/permissions';
import { AdminRoleBadges } from './AdminRoleSelector';
import { isMusicAsset, formatMusicCredits } from '../utils/musicCatalog';

interface UserDashboardProps {
  user: User;
  transactions: Transaction[];
  assets?: Asset[];
  activeUser: User;
  siteSettings: SiteSettings;
  onBackToAdmin?: () => void;
  onNavigateToSettings?: () => void;
  onOpenAssetManagement?: () => void;
  onOpenModal: (type: string, userId?: string | null, studentId?: string | null, txId?: string | null) => void;
  onDeleteUser: (userId: string) => void;
  onDeleteStudent?: (userId: string, studentId: string) => void;
  onEmailBalance: (user: User) => void;
  onEditTransaction: (txId: string) => void;
  onDeleteTransaction: (txId: string) => void;
  onViewTransaction: (txId: string) => void;
  onReloadData?: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  calendarEvents?: CalendarEvent[];
  onOpenCalendar?: () => void;
  onOpenCalendarEvent?: (eventId: string) => void;
  onOpenMyVolunteerSignups?: () => void;
  totalFullAdmins?: number;
  notifications?: UserNotification[];
  unreadNotificationsCount?: number;
  isPushSupported?: boolean;
  isPushSubscribed?: boolean;
  pushPermission?: BrowserPushPermission;
  isTogglingPush?: boolean;
  onEnablePush?: () => Promise<void>;
  onMarkNotificationRead?: (id: string, isRead: boolean) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onOpenNotifications?: () => void;
  onNavigateView?: (view: string) => void;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({
  user,
  transactions,
  assets = [],
  activeUser,
  siteSettings,
  onBackToAdmin,
  onOpenModal,
  onDeleteUser,
  onDeleteStudent,
  onEmailBalance,
  onEditTransaction,
  onDeleteTransaction,
  onViewTransaction,
  onReloadData,
  showToast,
  onNavigateToSettings,
  onOpenAssetManagement,
  calendarEvents = [],
  onOpenCalendar,
  onOpenCalendarEvent,
  onOpenMyVolunteerSignups,
  totalFullAdmins,
  notifications = [],
  unreadNotificationsCount = 0,
  isPushSupported = false,
  isPushSubscribed = false,
  pushPermission = 'default',
  isTogglingPush = false,
  onEnablePush,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onOpenNotifications,
  onNavigateView,
}) => {
  const isAdmin = canManageFinances(activeUser);
  const isAssetAdmin = canManageAssets(activeUser);
  const isFullAdminUser = canManageRoles(activeUser);
  const isStudentLogin = activeUser.activeLoginType === 'student';
  const isSecondaryParentLogin = activeUser.activeLoginType === 'parent';
  const showFinancials = !isStudentLogin || Boolean(siteSettings.studentShowFinancials);
  const isOwnProfile = activeUser.id === user.id;
  const targetRoles = getAdminRoles(user);
  const targetHasElevatedParentLogin = (user.logins || []).some(
    l => l.loginType === 'parent' && getAdminRoles(l).length > 0
  );
  const targetIsAdmin = targetRoles.length > 0;
  const canEditTargetAccount =
    (!isStudentLogin && !isSecondaryParentLogin && isOwnProfile) ||
    (isAdmin && !targetIsAdmin) ||
    isFullAdminUser;
  const canDeleteTargetAccount =
    !isStudentLogin &&
    !isOwnProfile &&
    ((isAdmin && !targetIsAdmin && !targetHasElevatedParentLogin) || isFullAdminUser);
  const canManageLogins =
    !isStudentLogin && (isOwnProfile || (isAdmin && !targetIsAdmin) || isFullAdminUser);
  const totalLoginsCount = (user.email ? 1 : 0) + (user.logins?.length || 0);
  const headerRoles = isSecondaryParentLogin && isOwnProfile ? getAdminRoles(activeUser) : targetRoles;

  const [dateFilter, setDateFilter] = useState({ start: '', end: '' });
  const [selectedStudentFilter, setSelectedStudentFilter] = useState<string>('all');
  const [selectedSchoolYearFilter, setSelectedSchoolYearFilter] = useState<string>('all');
  const [groupBySchoolYear, setGroupBySchoolYear] = useState<boolean>(true);
  const [collapsedYears, setCollapsedYears] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);

  // Student Payment QR Code modal state
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [qrModalStudentId, setQrModalStudentId] = useState<string | null>(null);

  // Square Payment Modal state
  const [isSquareModalOpen, setIsSquareModalOpen] = useState(false);
  const [squareStudentId, setSquareStudentId] = useState<string | null>(null);

  // Quick Notes Modal state
  const [isNotesModalOpen, setIsNotesModalOpen] = useState(false);
  const notesCount = user.notes?.length || 0;

  // Family Logins Modal state (parents & admins)
  const [isLoginsModalOpen, setIsLoginsModalOpen] = useState(false);

  // Notifications widget visibility (hidden by default; revealed via Notifications badge)
  const [showNotificationsWidget, setShowNotificationsWidget] = useState(false);

  const canShowNotifications =
    isOwnProfile &&
    siteSettings.pushNotificationsEnabled !== false &&
    Boolean(onMarkNotificationRead && onMarkAllNotificationsRead && onOpenNotifications);

  const handleNotificationsBadgeClick = () => {
    const nextOpen = !showNotificationsWidget;
    setShowNotificationsWidget(nextOpen);
    if (
      nextOpen &&
      isPushSupported &&
      !isPushSubscribed &&
      !isTogglingPush &&
      onEnablePush &&
      pushPermission !== 'denied'
    ) {
      void onEnablePush();
    }
  };

  // Student Change Password Modal state
  const [isStudentPasswordModalOpen, setIsStudentPasswordModalOpen] = useState(false);
  const [studentNewPassword, setStudentNewPassword] = useState('');
  const [studentConfirmPassword, setStudentConfirmPassword] = useState('');
  const [studentPasswordError, setStudentPasswordError] = useState('');
  const [isUpdatingStudentPassword, setIsUpdatingStudentPassword] = useState(false);

  // Quick Asset Check-In Modal state (admin-only)
  const [quickCheckinAsset, setQuickCheckinAsset] = useState<Asset | null>(null);
  const [quickCheckinCondition, setQuickCheckinCondition] = useState('Good');
  const [quickCheckinNotes, setQuickCheckinNotes] = useState('');
  const [quickCheckinStatus, setQuickCheckinStatus] = useState<'available' | 'maintenance'>('available');
  const [isCheckingInAsset, setIsCheckingInAsset] = useState(false);

  const assetManagementEnabled = siteSettings.assetManagementEnabled !== false;

  const checkedOutAssets = useMemo(() => {
    if (!assetManagementEnabled) return [];
    if (isStudentLogin) {
      if (!activeUser.activeStudentId) return [];
      return assets.filter(
        a => a.status === 'checked_out' && a.checkedOutStudentId === activeUser.activeStudentId
      );
    }
    const studentIdSet = new Set((user.students || []).map(s => s.id));
    return assets.filter(
      a =>
        a.status === 'checked_out' &&
        (a.checkedOutUserId === user.id ||
          (a.checkedOutStudentId && studentIdSet.has(a.checkedOutStudentId)))
    );
  }, [assets, user.id, user.students, assetManagementEnabled, isStudentLogin, activeUser.activeStudentId]);

  const handleOpenQuickCheckin = (asset: Asset) => {
    setQuickCheckinAsset(asset);
    setQuickCheckinCondition(asset.condition || 'Good');
    setQuickCheckinNotes('');
    setQuickCheckinStatus('available');
  };

  const handleConfirmQuickCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCheckinAsset) return;
    setIsCheckingInAsset(true);
    try {
      await apiCheckinAsset(quickCheckinAsset.id, {
        condition: quickCheckinCondition,
        notes: quickCheckinNotes.trim() || undefined,
        returnStatus: quickCheckinStatus,
        authorName: activeUser.name,
      });
      setQuickCheckinAsset(null);
      if (onReloadData) await onReloadData();
      if (showToast) {
        showToast(`Checked in ${quickCheckinAsset.assetTag} (${quickCheckinAsset.name}).`);
      }
    } catch (err: any) {
      if (showToast) {
        showToast(err.message || 'Failed to check in asset', 'error');
      }
    } finally {
      setIsCheckingInAsset(false);
    }
  };

  // Auto-open Square Payment Modal if ?pay=square is in URL (not for student logins)
  React.useEffect(() => {
    if (isStudentLogin) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('pay') === 'square') {
      const studentIdParam = params.get('studentId');
      setSquareStudentId(studentIdParam || user.students?.[0]?.id || null);
      setIsSquareModalOpen(true);
    }
  }, [user, isStudentLogin]);

  const handleStudentChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentPasswordError('');
    if (studentNewPassword.length < 6) {
      setStudentPasswordError('Password must be at least 6 characters.');
      return;
    }
    if (studentNewPassword !== studentConfirmPassword) {
      setStudentPasswordError('Passwords do not match.');
      return;
    }
    setIsUpdatingStudentPassword(true);
    try {
      await apiChangePassword(activeUser.id, studentNewPassword, activeUser.activeLoginId);
      setIsStudentPasswordModalOpen(false);
      setStudentNewPassword('');
      setStudentConfirmPassword('');
      showToast?.('Your password has been updated.', 'success');
    } catch (err: any) {
      setStudentPasswordError(err.message || 'Failed to update password.');
    } finally {
      setIsUpdatingStudentPassword(false);
    }
  };

  const userTxs = useMemo(() => {
    return transactions.filter(t => t.userId === user.id && t.userId !== 'system_master_account');
  }, [transactions, user.id]);

  // Active School Year info based on siteSettings.schoolYearStart
  const currentSchoolYearInfo = useMemo(() => {
    return getSchoolYearInfo(siteSettings.schoolYearStart || '08-01');
  }, [siteSettings.schoolYearStart]);

  // Determine all available school years sorted descending
  const availableSchoolYears = useMemo(() => {
    const set = new Set<string>();
    // Always include current academic year
    set.add(`${currentSchoolYearInfo.startYear}-${currentSchoolYearInfo.endYear}`);

    // Add school years from all user transactions
    userTxs.forEach(t => {
      const sy = getSchoolYearForDate(t.date, siteSettings.schoolYearStart || '08-01');
      set.add(sy.key);
    });

    // Add school years from student graduation cohorts
    user.students?.forEach(s => {
      const grad = typeof s.graduationYear === 'number' ? s.graduationYear : parseInt(String(s.graduationYear), 10);
      if (grad && !isNaN(grad)) {
        for (let y = grad - 4; y < grad; y++) {
          set.add(`${y}-${y + 1}`);
        }
      }
    });

    const sorted = Array.from(set).sort((a, b) => {
      const yA = parseInt(a.split('-')[0], 10) || 0;
      const yB = parseInt(b.split('-')[0], 10) || 0;
      return yB - yA;
    });

    return sorted.map(key => {
      const range = getSchoolYearRangeFromKey(key, siteSettings.schoolYearStart || '08-01')!;
      return {
        ...range,
        isCurrent: key === `${currentSchoolYearInfo.startYear}-${currentSchoolYearInfo.endYear}`,
      };
    });
  }, [userTxs, user.students, currentSchoolYearInfo, siteSettings.schoolYearStart]);

  const filteredTxs = useMemo(() => {
    return userTxs.filter(t => {
      const txDate = new Date(t.date);
      const afterStart =
        !dateFilter.start || txDate >= new Date(dateFilter.start + 'T00:00:00');
      const beforeEnd =
        !dateFilter.end || txDate <= new Date(dateFilter.end + 'T23:59:59');
      const matchesStudent =
        selectedStudentFilter === 'all' || t.studentId === selectedStudentFilter;

      let matchesSchoolYear = true;
      if (selectedSchoolYearFilter !== 'all') {
        const sy = getSchoolYearForDate(t.date, siteSettings.schoolYearStart || '08-01');
        matchesSchoolYear = sy.key === selectedSchoolYearFilter;
      }

      return afterStart && beforeEnd && matchesStudent && matchesSchoolYear;
    });
  }, [userTxs, dateFilter, selectedStudentFilter, selectedSchoolYearFilter, siteSettings.schoolYearStart]);

  // Student-scoped transactions (unaffected by school year filter) for carried-forward balance computation
  const studentScopedTxs = useMemo(() => {
    return userTxs.filter(t => {
      return selectedStudentFilter === 'all' || t.studentId === selectedStudentFilter;
    });
  }, [userTxs, selectedStudentFilter]);

  // School Year Groups with accurate starting balance, credits, debits, net change, and ending balance
  const schoolYearGroups = useMemo<SchoolYearGroup[]>(() => {
    const targetYears = selectedSchoolYearFilter !== 'all'
      ? availableSchoolYears.filter(sy => sy.key === selectedSchoolYearFilter)
      : availableSchoolYears;

    return targetYears
      .map(sy => {
        const txsInYear = filteredTxs.filter(t => {
          const tSy = getSchoolYearForDate(t.date, siteSettings.schoolYearStart || '08-01');
          return tSy.key === sy.key;
        });

        const priorTxs = studentScopedTxs.filter(t => {
          const tDate = new Date(t.date);
          const syStartDate = new Date(sy.startDateStr + 'T00:00:00');
          return tDate < syStartDate;
        });

        const startingBalance = priorTxs.reduce(
          (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
          0
        );

        const totalCredits = txsInYear
          .filter(t => t.type === 'credit')
          .reduce((sum, t) => sum + t.amount, 0);

        const totalDebits = txsInYear
          .filter(t => t.type === 'debit')
          .reduce((sum, t) => sum + t.amount, 0);

        const netChange = totalCredits - totalDebits;
        const endingBalance = startingBalance + netChange;

        return {
          key: sy.key,
          label: sy.label,
          startYear: sy.startYear,
          endYear: sy.endYear,
          startDateStr: sy.startDateStr,
          endDateStr: sy.endDateStr,
          isCurrent: sy.isCurrent,
          transactions: txsInYear,
          totalCredits,
          totalDebits,
          netChange,
          startingBalance,
          endingBalance,
        };
      })
      .filter(group => group.transactions.length > 0 || group.isCurrent || selectedSchoolYearFilter !== 'all');
  }, [availableSchoolYears, selectedSchoolYearFilter, filteredTxs, studentScopedTxs, siteSettings.schoolYearStart]);

  const handleToggleYearCollapse = (key: string) => {
    setCollapsedYears(prev => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const hasStudents = user.students && user.students.length > 0;

  const handleDeleteStudentClick = (student: Student) => {
    if (selectedStudentFilter === student.id) {
      setSelectedStudentFilter('all');
    }
    if (onDeleteStudent) {
      onDeleteStudent(user.id, student.id);
    }
  };

  const handleToggleStudentInactive = async (student: Student) => {
    const actionName = student.isInactive ? 'reactivate' : 'mark as inactive';
    const confirmMsg = student.isInactive
      ? `Reactivate ${student.name}? They will resume participating in active fee assessments, student directory, and roster tools.`
      : `Mark ${student.name} as Inactive? They will be excluded from all global fee assessments, batch transactions, and batch emails, and will be archived from the active student directory.`;

    if (!window.confirm(confirmMsg)) return;

    try {
      await apiToggleStudentInactive(student.id, !student.isInactive, activeUser?.name);
      showToast?.(
        `${student.name} has been ${student.isInactive ? 'reactivated in the program' : 'marked inactive (archived)'}.`,
        'success'
      );
      if (onReloadData) {
        await onReloadData();
      }
    } catch (err: any) {
      showToast?.(err.message || `Failed to ${actionName} student.`, 'error');
    }
  };

  const handleExportStatement = async (type: 'csv' | 'pdf') => {
    const selectedStudent = user.students?.find(s => s.id === selectedStudentFilter);
    const activeSy = selectedSchoolYearFilter !== 'all'
      ? availableSchoolYears.find(sy => sy.key === selectedSchoolYearFilter)
      : null;

    const includeSyColumn = groupBySchoolYear || selectedSchoolYearFilter === 'all';
    const headers = includeSyColumn
      ? ['School Year', 'Date', 'Student Applied', 'Description', 'Type', 'Amount']
      : ['Date', 'Student Applied', 'Description', 'Type', 'Amount'];

    const data = filteredTxs.map(t => {
      const st = user.students?.find(s => s.id === t.studentId);
      const sy = getSchoolYearForDate(t.date, siteSettings.schoolYearStart || '08-01');
      const baseRow = [
        formatDateTime(t.date),
        st?.name || 'Specific Student',
        t.description,
        t.type.toUpperCase(),
        formatCurrency(t.amount),
      ];
      return includeSyColumn ? [sy.label, ...baseRow] : baseRow;
    });

    const studentTxsForStatement = selectedStudent
      ? userTxs.filter(
          t => t.studentId === selectedStudent.id || (user.students.length === 1 && !t.studentId)
        )
      : userTxs;
    const currentBal = selectedStudent
      ? studentTxsForStatement.reduce(
          (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
          0
        )
      : user.balance;

    const totalFilteredCredits = filteredTxs
      .filter(t => t.type === 'credit')
      .reduce((sum, t) => sum + t.amount, 0);
    const totalFilteredDebits = filteredTxs
      .filter(t => t.type === 'debit')
      .reduce((sum, t) => sum + t.amount, 0);

    const summary: Array<{ label: string; value: string }> = [
      { label: 'Account Holder', value: user.name },
      {
        label: 'Student Scope',
        value: selectedStudent ? selectedStudent.name : 'All Registered Students',
      },
      {
        label: 'School Year Scope',
        value: activeSy
          ? `${activeSy.label} School Year (${formatDate(activeSy.startDateStr)} – ${formatDate(activeSy.endDateStr)})`
          : (groupBySchoolYear ? 'All School Years (Grouped by School Year)' : 'All School Years'),
      },
    ];

    if (activeSy) {
      const group = schoolYearGroups.find(g => g.key === activeSy.key);
      if (group) {
        summary.push(
          { label: 'School Year Starting Balance', value: formatCurrency(group.startingBalance) },
          { label: 'School Year Total Credits', value: `+${formatCurrency(group.totalCredits)}` },
          { label: 'School Year Total Dues', value: `-${formatCurrency(group.totalDebits)}` },
          { label: 'School Year Net Change', value: formatCurrency(group.netChange) },
          { label: 'School Year Ending Balance', value: formatCurrency(group.endingBalance) }
        );
      }
    } else {
      summary.push(
        { label: 'Period Total Credits', value: `+${formatCurrency(totalFilteredCredits)}` },
        { label: 'Period Total Dues', value: `-${formatCurrency(totalFilteredDebits)}` },
        { label: 'Current Account Balance', value: formatCurrency(currentBal) }
      );
    }

    summary.push({
      label: 'Statement Date Range',
      value:
        dateFilter.start || dateFilter.end
          ? `${dateFilter.start || 'Start'} to ${dateFilter.end || 'End'}`
          : activeSy ? `${formatDate(activeSy.startDateStr)} to ${formatDate(activeSy.endDateStr)}` : 'All Recorded Time',
    });

    const studentSuffix = selectedStudent ? `_${selectedStudent.name.replace(/\s+/g, '_')}` : '';
    const sySuffix = activeSy ? `_${activeSy.key}` : '';
    const filename = `${user.name.replace(/\s+/g, '_')}${studentSuffix}${sySuffix}_Statement`;

    if (type === 'csv') {
      exportCSV(filename, headers, data, summary);
    } else {
      let qrCodeDataUrl: string | undefined = undefined;
      let targetPaymentUrl: string | undefined = undefined;
      if (siteSettings.paymentUrl) {
        try {
          targetPaymentUrl = resolvePaymentUrl(
            siteSettings.paymentUrl,
            selectedStudent ? { id: selectedStudent.id, name: selectedStudent.name } : null,
            currentBal,
            { id: user.id, name: user.name }
          );
          qrCodeDataUrl = await generateQrCodeDataUrl(targetPaymentUrl, {
            width: 240,
            margin: 1,
            errorCorrectionLevel: 'M',
          });
        } catch (e) {
          console.warn('Could not generate QR code for PDF statement:', e);
        }
      }

      exportPDF(
        `${user.name} - Official Student Account Statement ${selectedStudent ? `(${selectedStudent.name})` : ''} ${activeSy ? `[${activeSy.label} School Year]` : ''}`,
        headers,
        data,
        summary,
        {
          qrCodeDataUrl,
          paymentUrl: targetPaymentUrl,
          studentName: selectedStudent ? selectedStudent.name : user.name,
        }
      );
    }
  };

  const handleToggleReview = async () => {
    try {
      const nextStatus = !user.needsReview;
      await apiToggleUserReview(user.id, {
        needsReview: nextStatus,
        reason: nextStatus ? 'Flagged for further review' : undefined,
        authorName: activeUser?.name || 'Admin',
      });
      await onReloadData?.();
      showToast?.(
        nextStatus ? `Tagged ${user.name} for review` : `Cleared review tag from ${user.name}`,
        'success'
      );
    } catch (err: any) {
      showToast?.(err.message || 'Failed to update review status', 'error');
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
      {/* Header bar */}
      <div className="flex items-center gap-3">
        {isAdmin && onBackToAdmin && (
          <button
            onClick={onBackToAdmin}
            className="p-2 -ml-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors"
            title="Back to Admin"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}
        <div className="flex-1 flex flex-wrap justify-between items-start gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2 flex-wrap">
              <span>
                {isStudentLogin
                  ? activeUser.activeLoginName || user.students?.[0]?.name || 'My Student Account'
                  : isOwnProfile
                  ? 'My Account Dashboard'
                  : `${user.name}'s Account`}
              </span>
              {isStudentLogin && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 bg-indigo-50 text-indigo-700 rounded-full border border-indigo-200 inline-flex items-center gap-1">
                  <GraduationCap className="w-3 h-3" />
                  <span>Student Login</span>
                </span>
              )}
              {isSecondaryParentLogin && isOwnProfile && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 bg-blue-50 text-blue-700 rounded-full border border-blue-200">
                  Parent Login
                </span>
              )}
              {headerRoles.length > 0 && <AdminRoleBadges roles={headerRoles} />}
              {user.needsReview && !isStudentLogin && (
                <span
                  className="text-[11px] font-bold px-2.5 py-0.5 bg-amber-100 text-amber-900 rounded-full border border-amber-300 flex items-center gap-1 shadow-2xs"
                  title={user.reviewReason || 'Account flagged for further review'}
                >
                  <Flag className="w-3 h-3 fill-amber-500 text-amber-700" />
                  <span>Under Review</span>
                </span>
              )}
            </h2>
            {isStudentLogin ? (
              <p className="text-xs text-slate-500 mt-0.5">
                {activeUser.activeLoginEmail ? `${activeUser.activeLoginEmail} · ` : ''}
                Family account: {user.name}
              </p>
            ) : isSecondaryParentLogin && isOwnProfile ? (
              <p className="text-xs text-slate-500 mt-0.5">
                Signed in as {activeUser.activeLoginName} ({activeUser.activeLoginEmail}) · Family account: {user.name}
              </p>
            ) : user.email ? (
              <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
            ) : (
              <p className="mt-0.5">
                <span className="inline-flex items-center gap-1 text-2xs text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium">
                  No email address (Login inactive)
                </span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canShowNotifications && (
              <button
                type="button"
                onClick={handleNotificationsBadgeClick}
                aria-expanded={showNotificationsWidget}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-all border cursor-pointer ${
                  showNotificationsWidget
                    ? 'bg-blue-50 text-blue-700 border-blue-300 shadow-2xs'
                    : unreadNotificationsCount > 0
                    ? 'bg-rose-50/70 hover:bg-rose-100/70 text-rose-900 border-rose-200 shadow-2xs'
                    : 'bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 border-slate-200'
                }`}
                title={
                  isPushSupported && !isPushSubscribed && pushPermission !== 'denied'
                    ? 'Click to view messages and enable push notifications'
                    : showNotificationsWidget
                    ? 'Hide messages & notifications'
                    : 'View messages & notifications'
                }
              >
                {isTogglingPush ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                ) : unreadNotificationsCount > 0 ? (
                  <BellRing
                    className={`w-3.5 h-3.5 ${
                      showNotificationsWidget ? 'text-blue-600' : 'text-rose-600'
                    }`}
                  />
                ) : (
                  <Bell
                    className={`w-3.5 h-3.5 ${
                      showNotificationsWidget ? 'text-blue-600' : 'text-slate-400'
                    }`}
                  />
                )}
                <span>Notifications</span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums ${
                    unreadNotificationsCount > 0
                      ? 'bg-rose-500 text-white'
                      : 'bg-slate-100 text-slate-500 border border-slate-200'
                  }`}
                >
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={handleToggleReview}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-all border cursor-pointer ${
                  user.needsReview
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300 shadow-2xs'
                    : 'bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-800 border-slate-200'
                }`}
                title={user.needsReview ? (user.reviewReason || 'Account flagged for review. Click to clear.') : 'Flag account for review'}
              >
                <Flag className={`w-3.5 h-3.5 ${user.needsReview ? 'fill-amber-500 text-amber-700' : 'text-slate-400'}`} />
                <span>{user.needsReview ? 'Under Review' : 'Flag Review'}</span>
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => setIsNotesModalOpen(true)}
                className={`user-action-btn user-btn-notes flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-all border ${
                  notesCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 shadow-2xs'
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
                title="Manage internal account notes"
              >
                <MessageSquare className={`w-3.5 h-3.5 ${notesCount > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
                <span>Quick Notes</span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full border ${
                    notesCount > 0
                      ? 'bg-amber-200 text-amber-900 border-amber-300'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                  }`}
                >
                  {notesCount}
                </span>
              </button>
            )}

            {canManageLogins && (
              <button
                type="button"
                onClick={() => setIsLoginsModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-indigo-700 hover:bg-indigo-50 bg-white rounded-xl transition-colors border border-slate-200 cursor-pointer"
                title="Manage individual parent and student logins for this family account"
              >
                <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                <span>Family Logins</span>
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {totalLoginsCount}
                </span>
              </button>
            )}

            {isStudentLogin && (
              <button
                type="button"
                onClick={() => {
                  setStudentNewPassword('');
                  setStudentConfirmPassword('');
                  setStudentPasswordError('');
                  setIsStudentPasswordModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-indigo-700 hover:bg-indigo-50 bg-white rounded-xl transition-colors border border-slate-200 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                <span>Change Password</span>
              </button>
            )}

            {canEditTargetAccount && (
              <button
                onClick={() => onOpenModal(isOwnProfile ? 'editProfile' : 'editUser', user.id)}
                className="user-action-btn user-btn-edit flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors border border-slate-200"
              >
                <Edit className="w-3.5 h-3.5" />
                <span>{isOwnProfile ? 'Edit Profile' : 'Edit Account'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Review Alert Banner */}
      {user.needsReview && (
        <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200 text-xs text-amber-900 flex items-start justify-between gap-3 shadow-2xs animate-in fade-in">
          <div className="flex items-start gap-2.5">
            <Flag className="w-4 h-4 fill-amber-500 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold text-slate-900 block">Account Flagged for Staff Review</span>
              <p className="text-2xs text-amber-800 mt-0.5 font-medium">
                {user.reviewReason || 'This account has been flagged for further review.'}
              </p>
              {user.reviewTaggedAt && (
                <span className="text-[10px] text-amber-700/70 block mt-1">
                  Tagged on {new Date(user.reviewTaggedAt).toLocaleDateString()}
                  {user.reviewTaggedBy ? ` by ${user.reviewTaggedBy}` : ''}
                </span>
              )}
            </div>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={handleToggleReview}
              className="px-2.5 py-1 text-2xs font-bold bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              Clear Review Tag
            </button>
          )}
        </div>
      )}

      {notice && (
        <div className="p-3 bg-amber-50 text-amber-800 rounded-xl border border-amber-200 text-xs flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            onClick={() => setNotice(null)}
            className="text-amber-600 hover:text-amber-800 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Admin Pinned Account Status Banner */}
      {isAdmin && user.notes && user.notes.some(n => n.isPinned) && (
        <div className="p-4 bg-gradient-to-r from-amber-50 via-amber-50/70 to-orange-50 border border-amber-300/80 rounded-2xl shadow-xs animate-in fade-in duration-200">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
              <Pin className="w-4 h-4 fill-white" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-amber-950 uppercase tracking-wider">
                    Pinned Internal Account Notes
                  </span>
                  <span className="text-[10px] font-semibold bg-amber-200 text-amber-800 px-2 py-0.5 rounded-full border border-amber-300">
                    Staff Internal
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsNotesModalOpen(true)}
                  className="text-[11px] font-semibold text-amber-900 hover:text-amber-950 underline flex items-center gap-1 shrink-0"
                >
                  <MessageSquare className="w-3 h-3 text-amber-700" />
                  <span>View All Notes ({notesCount})</span>
                </button>
              </div>
              <div className="mt-2 space-y-1.5">
                {user.notes.filter(n => n.isPinned).map(pn => (
                  <div key={pn.id} className="text-xs text-amber-950 flex flex-wrap items-baseline gap-2 bg-white/70 p-2 rounded-lg border border-amber-200/60">
                    <span className="font-bold text-amber-800 bg-amber-100/90 px-1.5 py-0.5 rounded text-[10px] border border-amber-200">
                      {pn.statusTag}
                    </span>
                    {pn.studentId && (
                      <span className="text-[11px] font-semibold text-slate-600">
                        ({user.students?.find(s => s.id === pn.studentId)?.name || 'Specific Student'}):
                      </span>
                    )}
                    <span className="font-normal text-slate-800">{pn.content}</span>
                    <span className="text-[10px] text-amber-700/80 ml-auto shrink-0 font-medium">
                      — {pn.authorName} ({formatDateTime(pn.createdAt)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Messages & Notifications History + Unread Count (revealed when Notifications badge is clicked) */}
      {showNotificationsWidget &&
        canShowNotifications &&
        onMarkNotificationRead &&
        onMarkAllNotificationsRead &&
        onOpenNotifications && (
          <div className="animate-in fade-in duration-200">
            <NotificationsCard
              notifications={notifications}
              unreadCount={unreadNotificationsCount}
              isPushSupported={isPushSupported}
              isPushSubscribed={isPushSubscribed}
              isSubscribingPush={isTogglingPush}
              onEnablePush={onEnablePush}
              onMarkRead={onMarkNotificationRead}
              onMarkAllRead={onMarkAllNotificationsRead}
              onOpenAllNotifications={onOpenNotifications}
              onNavigateActionView={onNavigateView}
              onClose={() => setShowNotificationsWidget(false)}
            />
          </div>
        )}

      {/* Upcoming Events (Next 7 Days, max 3) with Volunteer status & My Signups link */}
      {isOwnProfile &&
        siteSettings.calendarEnabled !== false &&
        onOpenCalendar &&
        onOpenCalendarEvent && (
          <UpcomingEventsCard
            events={calendarEvents}
            siteSettings={siteSettings}
            onOpenCalendar={onOpenCalendar}
            onSelectEvent={onOpenCalendarEvent}
            onOpenMyVolunteerSignups={onOpenMyVolunteerSignups}
          />
        )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Balance & Quick Actions (or Student Profile when financials hidden) */}
        <div className="space-y-5 lg:col-span-1">
          {showFinancials ? (
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                {isStudentLogin ? 'My Student Balance' : 'Total Family Account Balance'}
              </p>
              <h3
                className={`text-4xl font-extrabold tracking-tight mb-5 ${
                  user.balance > 0
                    ? 'text-emerald-600'
                    : user.balance < 0
                    ? 'text-rose-600'
                    : 'text-slate-800'
                }`}
              >
                {formatCurrency(user.balance)}
              </h3>

              {isStudentLogin ? (
                <p className="text-xs text-slate-500 leading-relaxed bg-slate-50 border border-slate-200/70 rounded-xl p-3">
                  This is a read-only view of your personal ledger balance. Please contact a parent or guardian to make payments.
                </p>
              ) : (
                <div className="user-action-bar space-y-2.5">
                  {siteSettings.paymentMethod === 'square' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSquareStudentId(user.students?.[0]?.id || null);
                        setIsSquareModalOpen(true);
                      }}
                      className="user-action-btn user-btn-pay w-full flex items-center justify-center gap-2 py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm shadow-sm transition-all"
                    >
                      <Wallet className="w-4 h-4" />
                      <span>Make an Online Payment</span>
                    </button>
                  ) : siteSettings.paymentUrl ? (
                    <a
                      href={siteSettings.paymentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="user-action-btn user-btn-pay w-full flex items-center justify-center gap-2 py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm shadow-sm transition-all"
                    >
                      <Wallet className="w-4 h-4" />
                      <span>Make an Online Payment</span>
                    </a>
                  ) : (
                    <button
                      onClick={() =>
                        setNotice('Online payment URL is not configured yet. Please contact the treasurer.')
                      }
                      className="user-action-btn user-btn-pay w-full flex items-center justify-center gap-2 py-3 px-4 bg-indigo-600/90 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm shadow-sm transition-all"
                    >
                      <Wallet className="w-4 h-4" />
                      <span>Make an Online Payment</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setQrModalStudentId(user.students?.[0]?.id || null);
                      setIsQrModalOpen(true);
                    }}
                    className="user-action-btn user-btn-qr w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs shadow-xs transition-all"
                    title="Generate QR code linking directly to configured payment URL for phone scanning"
                  >
                    <QrCode className="w-4 h-4 text-indigo-400" />
                    <span>Payment QR Code (Scan to Pay)</span>
                  </button>

                  {isAdmin && (
                    <>
                      <button
                        onClick={() => {
                          if (!hasStudents) {
                            setNotice(
                              'This account has no registered students. Transactions must be applied to a Student. Please click "Edit Account" to add a student first.'
                            );
                            return;
                          }
                          onOpenModal('credit', user.id);
                        }}
                        className="user-action-btn user-btn-credit w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold rounded-xl text-xs border border-emerald-200 transition-all"
                      >
                        <Plus className="w-4 h-4" /> Add Credit (Payment)
                      </button>
                      <button
                        onClick={() => {
                          if (!hasStudents) {
                            setNotice(
                              'This account has no registered students. Transactions must be applied to a Student. Please click "Edit Account" to add a student first.'
                            );
                            return;
                          }
                          onOpenModal('debit', user.id);
                        }}
                        className="user-action-btn user-btn-debit w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold rounded-xl text-xs border border-rose-200 transition-all"
                      >
                        <Minus className="w-4 h-4" /> Add Debit (Charge)
                      </button>
                      <button
                        onClick={() => onEmailBalance(user)}
                        className="user-action-btn user-btn-email w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold rounded-xl text-xs border border-blue-200 transition-all"
                      >
                        <Mail className="w-4 h-4" /> Email Balance Statement
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsNotesModalOpen(true)}
                        className={`user-action-btn user-btn-notes-card w-full flex items-center justify-between py-2.5 px-4 font-semibold rounded-xl text-xs border transition-all ${
                          notesCount > 0
                            ? 'bg-amber-50/70 hover:bg-amber-100 text-amber-900 border-amber-200'
                            : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <MessageSquare className={`w-4 h-4 ${notesCount > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
                          <span>Quick Notes</span>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            notesCount > 0
                              ? 'bg-amber-200 text-amber-900 border-amber-300'
                              : 'bg-slate-200/60 text-slate-500 border-slate-300/60'
                          }`}
                        >
                          {notesCount > 0 ? `${notesCount} Available` : '0 Available'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <GraduationCap className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-indigo-600 uppercase tracking-wider">
                    Student Profile
                  </p>
                  <h3 className="text-lg font-bold text-slate-900 truncate">
                    {user.students?.[0]?.name || activeUser.activeLoginName || 'Student'}
                  </h3>
                </div>
              </div>
              {user.students?.[0] && (
                <div className="space-y-2.5 text-xs pt-2 border-t border-slate-100">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Class</span>
                    <span className="text-slate-800 font-semibold">
                      Class of {user.students[0].graduationYear || '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Level</span>
                    <span className="text-slate-800 font-medium">
                      {user.students[0].schoolLevel || '—'}
                    </span>
                  </div>
                  {user.students[0].section && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Section</span>
                      <span className="text-slate-800 font-medium">{user.students[0].section}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-slate-100">
                    <span className="text-slate-500">Family Account</span>
                    <span className="text-slate-800 font-medium">{user.name}</span>
                  </div>
                </div>
              )}
              <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 border border-slate-200/70 rounded-xl p-3">
                Use the navigation menu to view upcoming calendar events, browse the Music Library, and track items checked out to you.
              </p>
            </div>
          )}

          {/* Family Profile & Registered Students Breakdown (hidden for student logins when financials are off) */}
          {(!isStudentLogin || showFinancials) && (
          <div className="bg-slate-50/80 rounded-2xl p-6 border border-slate-200">
            <h4 className="font-bold text-slate-700 text-sm mb-4 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-slate-500" />
              <span>{isStudentLogin ? 'My Student Details' : 'Family Profile & Students'}</span>
            </h4>
            <div className="space-y-3 text-xs">
              {!isStudentLogin && (
                <div className="flex justify-between border-b border-slate-200/60 pb-2">
                  <span className="text-slate-500">Phone</span>
                  <span className="text-slate-800 font-medium">
                    {formatPhoneNumber(user.phoneNumber)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="text-slate-500">Total Entries</span>
                <span className="text-slate-800 font-medium">{userTxs.length} transactions</span>
              </div>
              {!isStudentLogin && (
                <div className="flex justify-between border-b border-slate-200/60 pb-2">
                  <span className="text-slate-500">Last Reminder</span>
                  <span className="text-slate-800 font-medium">
                    {user.lastEmailed ? formatDateTime(user.lastEmailed) : 'Never sent'}
                  </span>
                </div>
              )}

              {/* Individual Student Cards with Per-Student Balances and Quick Entry */}
              <div className="pt-2">
                <div className="flex justify-between items-center mb-2.5">
                  <span className="text-slate-700 font-bold">
                    Registered Students ({user.students?.length || 0})
                  </span>
                  <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                    Individual Balances
                  </span>
                </div>

                <div className="space-y-2.5">
                  {hasStudents ? (
                    user.students.map((s, idx) => {
                      // Calculate balance reflecting strictly only Student/User transactions, excluding Master Account
                      const studentTxs = userTxs.filter(
                        t => t.studentId === s.id || (user.students.length === 1 && !t.studentId)
                      );
                      const calculatedBalance = studentTxs.reduce(
                        (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
                        0
                      );
                      const studentBalance = studentTxs.length > 0
                        ? calculatedBalance
                        : (s.balance !== undefined ? s.balance : 0);
                      const studentPinnedNotes = isAdmin
                        ? user.notes?.filter(n => n.isPinned && n.studentId === s.id) || []
                        : [];
                      return (
                        <div
                          key={s.id || idx}
                          className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-2.5"
                        >
                          <div className="flex justify-between items-start gap-2">
                            <div className="flex items-start gap-2">
                              <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
                                <UserIcon className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="font-bold text-slate-800 text-xs flex items-center gap-1.5 flex-wrap">
                                  <span>{s.name}</span>
                                  {s.isInactive && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                      Inactive
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400 font-normal">
                                    ({studentTxs.length} txs)
                                  </span>
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  {s.schoolLevel} {s.section && `• ${s.section}`}
                                </div>
                              </div>
                            </div>

                            <div className="text-right flex items-start gap-1.5">
                              <div>
                                <div
                                  className={`text-xs font-extrabold ${
                                    studentBalance > 0
                                      ? 'text-emerald-600'
                                      : studentBalance < 0
                                      ? 'text-rose-600'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {formatCurrency(studentBalance)}
                                </div>
                                <span className="text-[10px] font-semibold text-slate-400">
                                  Class of {s.graduationYear || '—'}
                                </span>
                              </div>

                              {isAdmin && (
                                <div className="flex items-center gap-1 -mr-1">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStudentInactive(s)}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-all cursor-pointer ${
                                      s.isInactive
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                    }`}
                                    title={s.isInactive ? 'Reactivate student in active program' : 'Mark student inactive (left program)'}
                                  >
                                    {s.isInactive ? 'Reactivate' : 'Mark Inactive'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteStudentClick(s)}
                                    className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                                    title={`Delete student ${s.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Student-specific Pinned Notes indicator */}
                          {studentPinnedNotes.length > 0 && (
                            <div className="bg-amber-50/90 border border-amber-200 rounded-lg p-2 text-xs space-y-1">
                              {studentPinnedNotes.map(pn => (
                                <div key={pn.id} className="flex items-start gap-1.5 text-[11px] text-amber-950 leading-tight">
                                  <Pin className="w-3 h-3 text-amber-600 fill-amber-500 shrink-0 mt-0.5" />
                                  <div className="flex-1 min-w-0">
                                    <span className="font-bold text-amber-800">[{pn.statusTag}] </span>
                                    <span>{pn.content}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Student actions: Payment QR Code for parents/admins, Pay with Square, and quick credit/debit/delete for admins */}
                          {!isStudentLogin && (
                          <div className="student-action-bar flex items-center gap-1.5 pt-1.5 border-t border-slate-100 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setQrModalStudentId(s.id);
                                setIsQrModalOpen(true);
                              }}
                              className="student-action-btn student-btn-qr flex-1 min-w-[90px] py-1 px-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all border border-indigo-200/60"
                              title={`Generate Payment QR Code for ${s.name}`}
                            >
                              <QrCode className="w-3.5 h-3.5 text-indigo-600" /> Payment QR
                            </button>
                            {siteSettings.paymentMethod === 'square' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSquareStudentId(s.id);
                                  setIsSquareModalOpen(true);
                                }}
                                className="student-action-btn student-btn-square flex-1 min-w-[90px] py-1 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all shadow-2xs"
                                title={`Pay online via Square for ${s.name}`}
                              >
                                <CreditCard className="w-3.5 h-3.5" /> Pay Square
                              </button>
                            )}
                            {isAdmin && (
                              <>
                                <button
                                  onClick={() => onOpenModal('credit', user.id, s.id)}
                                  className="student-action-btn student-btn-credit flex-1 py-1 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all border border-emerald-200/60"
                                  title={`Add credit directly to ${s.name}`}
                                >
                                  <Plus className="w-3 h-3" /> Credit {s.name.split(' ')[0]}
                                </button>
                                <button
                                  onClick={() => onOpenModal('debit', user.id, s.id)}
                                  className="student-action-btn student-btn-debit flex-1 py-1 px-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all border border-rose-200/60"
                                  title={`Add debit directly to ${s.name}`}
                                >
                                  <Minus className="w-3 h-3" /> Debit {s.name.split(' ')[0]}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStudentClick(s)}
                                  className="student-action-btn student-btn-delete py-1 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-all border border-rose-200/60"
                                  title={`Delete student ${s.name}`}
                                >
                                  <Trash2 className="w-3 h-3 text-rose-600" /> Delete
                                </button>
                              </>
                            )}
                          </div>
                          )}
                        </div>
                      );
                    })
                  ) : user.isAdmin ? (
                    <div className="p-4 bg-gradient-to-r from-blue-50 to-indigo-50/60 rounded-xl border border-blue-200/80 text-blue-900 text-xs space-y-2">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-blue-600 text-white rounded-lg shadow-2xs">
                          <Shield className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <span className="font-bold text-xs text-blue-950 block">Personnel / Admin Account</span>
                          <span className="text-[10px] text-blue-700">No linked students required</span>
                        </div>
                      </div>
                      <p className="text-slate-600 text-[11px] leading-relaxed">
                        This administrative account is not linked to any student profile. System administration, reporting, and settings management do not incur personal student ledger balances.
                      </p>
                      {isAdmin && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => onOpenModal('editUser', user.id)}
                            className="user-action-btn user-btn-link-student px-2.5 py-1 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-2xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                          >
                            <Plus className="w-3 h-3" /> Link Student Profile (Optional)
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold block">Staff / No Students Registered:</span>
                        <p className="text-[11px] text-amber-700 mt-0.5 leading-relaxed">
                          This account does not currently have any student profiles linked. Financial dues and student transactions do not apply.
                        </p>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => onOpenModal('editUser', user.id)}
                            className="user-action-btn user-btn-add-student mt-2 px-2.5 py-1 bg-white hover:bg-amber-100/60 text-amber-900 border border-amber-300 rounded-lg text-2xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3 h-3" /> Add Student
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {canDeleteTargetAccount && (
                <button
                  onClick={() => onDeleteUser(user.id)}
                  className="user-action-btn user-btn-delete-account w-full mt-4 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Account</span>
                </button>
              )}
            </div>
          </div>
          )}
        </div>

        {/* Right Column: Checked Out Assets & Transaction History */}
        <div className="lg:col-span-2 space-y-5">

          {/* Checked Out Assets & Equipment Panel */}
          {assetManagementEnabled && (checkedOutAssets.length > 0 || isStudentLogin) && (
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <Package className="w-4 h-4 text-indigo-600" />
                    <span>{isStudentLogin ? 'My Checked Out Assets' : 'Checked Out Assets'}</span>
                    {checkedOutAssets.length > 0 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {checkedOutAssets.length}
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isStudentLogin
                      ? 'Instruments, equipment, music, and gear currently checked out to you'
                      : 'Instruments, equipment, music, and gear currently assigned to this account'}
                  </p>
                </div>

                {isAssetAdmin && onOpenAssetManagement && (
                  <button
                    type="button"
                    onClick={onOpenAssetManagement}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Manage Assets</span>
                  </button>
                )}
              </div>

              {checkedOutAssets.length === 0 ? (
                <div className="text-xs text-slate-500 py-3 flex items-center justify-between gap-3">
                  <span>
                    {isStudentLogin
                      ? 'No instruments, music, or equipment are currently checked out to you.'
                      : 'No assets are currently checked out to students on this account.'}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {checkedOutAssets.map(asset => {
                    const todayStr = new Date().toISOString().slice(0, 10);
                    const isOverdue = Boolean(asset.dueDate && asset.dueDate < todayStr);
                    const matchedStudent =
                      asset.checkedOutStudentName ||
                      user.students?.find(s => s.id === asset.checkedOutStudentId)?.name;

                    return (
                      <div
                        key={asset.id}
                        className={`p-3.5 rounded-xl border transition-colors ${
                          isOverdue
                            ? 'bg-rose-50/40 border-rose-200'
                            : 'bg-slate-50/70 border-slate-200/80'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-800">
                                {asset.assetTag}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700">
                                <Tag className="w-2.5 h-2.5" />
                                {asset.category}
                              </span>
                              {isOverdue && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                  Overdue
                                </span>
                              )}
                            </div>
                            <div className="font-bold text-sm text-slate-900 mt-1.5 leading-snug">
                              {asset.name}
                            </div>
                            {isMusicAsset(asset) && (() => {
                              const credits = formatMusicCredits(asset);
                              const meta = [
                                credits,
                                asset.musicGenre,
                                asset.musicDifficulty,
                                asset.musicEnsembleType,
                              ].filter(Boolean);
                              if (meta.length === 0 && !asset.musicInstrumentation) return null;
                              return (
                                <div className="mt-0.5 space-y-0.5">
                                  {meta.length > 0 && (
                                    <div className="text-[11px] text-slate-600 leading-snug">
                                      {meta.join(' · ')}
                                    </div>
                                  )}
                                  {asset.musicInstrumentation && (
                                    <div className="text-[10px] text-slate-500 leading-snug">
                                      Instruments: {asset.musicInstrumentation}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>

                          {isAssetAdmin && (
                            <button
                              type="button"
                              onClick={() => handleOpenQuickCheckin(asset)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                              title="Check this asset back in"
                            >
                              <ArrowDownLeft className="w-3 h-3" />
                              <span>Check In</span>
                            </button>
                          )}
                        </div>

                        {asset.description && (
                          <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                            {asset.description}
                          </p>
                        )}

                        <div className="mt-2.5 pt-2 border-t border-slate-200/70 space-y-1 text-[11px] text-slate-600">
                          {matchedStudent && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-400">Student</span>
                              <span className="font-semibold text-slate-800">{matchedStudent}</span>
                            </div>
                          )}
                          {asset.checkedOutAt && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-400">Checked Out</span>
                              <span>{formatDate(asset.checkedOutAt)}</span>
                            </div>
                          )}
                          {asset.dueDate && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-400">Due Back</span>
                              <span
                                className={
                                  isOverdue ? 'font-bold text-rose-600' : 'font-medium text-slate-700'
                                }
                              >
                                {formatDate(asset.dueDate)}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Condition</span>
                            <span>{asset.condition || 'Good'}</span>
                          </div>
                          {asset.location && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-400 flex items-center gap-1">
                                <MapPin className="w-3 h-3" /> Home Location
                              </span>
                              <span>{asset.location}</span>
                            </div>
                          )}
                          {asset.checkoutNotes && (
                            <div className="text-[11px] text-slate-500 italic pt-1">
                              Note: {asset.checkoutNotes}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {showFinancials && (
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-5 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-blue-600" />
                  <span>{isStudentLogin ? 'My Ledger Statement' : 'Student Ledger Statement'}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isStudentLogin
                    ? 'Read-only itemized credits, dues, and payment records for your student profile'
                    : 'Itemized credits, dues, and payment records applied to students'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {/* Student Filter Dropdown */}
                {user.students && user.students.length > 1 && (
                  <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                    <Filter className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={selectedStudentFilter}
                      onChange={e => setSelectedStudentFilter(e.target.value)}
                      className="bg-transparent text-xs outline-none font-medium text-slate-700 cursor-pointer"
                    >
                      <option value="all">All Students ({user.students.length})</option>
                      {user.students.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* School Year Filter Dropdown */}
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                  <GraduationCap className="w-3.5 h-3.5 text-indigo-600" />
                  <select
                    value={selectedSchoolYearFilter}
                    onChange={e => setSelectedSchoolYearFilter(e.target.value)}
                    className="bg-transparent text-xs outline-none font-medium text-slate-700 cursor-pointer"
                    title="Filter statement transactions by School Year"
                  >
                    <option value="all">All School Years</option>
                    {availableSchoolYears.map(sy => (
                      <option key={sy.key} value={sy.key}>
                        {sy.label} School Year {sy.isCurrent ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Group by School Year Toggle Button */}
                <button
                  type="button"
                  onClick={() => setGroupBySchoolYear(prev => !prev)}
                  className={`user-action-btn user-btn-sy-toggle px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-all cursor-pointer ${
                    groupBySchoolYear
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-700 shadow-2xs ring-1 ring-indigo-200'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                  title={groupBySchoolYear ? 'Switch to flat chronological list' : 'Group transactions and display totals by school year'}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>By School Year</span>
                </button>

                <input
                  type="date"
                  value={dateFilter.start}
                  onChange={e => setDateFilter(prev => ({ ...prev, start: e.target.value }))}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none"
                  title="Custom start date"
                />
                <span className="text-slate-400">-</span>
                <input
                  type="date"
                  value={dateFilter.end}
                  onChange={e => setDateFilter(prev => ({ ...prev, end: e.target.value }))}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none"
                  title="Custom end date"
                />
                {(dateFilter.start || dateFilter.end || selectedStudentFilter !== 'all' || selectedSchoolYearFilter !== 'all') && (
                  <button
                    onClick={() => {
                      setDateFilter({ start: '', end: '' });
                      setSelectedStudentFilter('all');
                      setSelectedSchoolYearFilter('all');
                    }}
                    className="user-icon-btn text-slate-400 hover:text-rose-500 p-1"
                    title="Reset all filters"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                <div className="flex gap-1 ml-2 border-l border-slate-200 pl-2">
                  <button
                    onClick={() => handleExportStatement('csv')}
                    className="user-icon-btn p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 transition-colors"
                    title="Export CSV Statement"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleExportStatement('pdf')}
                    className="user-icon-btn p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 transition-colors"
                    title="Print Statement"
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* School Year Statement Totals Summary Banner */}
            {selectedSchoolYearFilter !== 'all' ? (
              (() => {
                const group = schoolYearGroups.find(g => g.key === selectedSchoolYearFilter);
                const syRange = availableSchoolYears.find(sy => sy.key === selectedSchoolYearFilter);
                return (
                  <div className="mb-5 p-4 rounded-xl bg-gradient-to-r from-indigo-50/80 via-blue-50/60 to-slate-50 border border-indigo-100">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-indigo-600 text-white shrink-0 shadow-2xs">
                          <GraduationCap className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-xs font-bold text-slate-900">
                              {syRange?.label || selectedSchoolYearFilter} School Year Summary
                            </h4>
                            {syRange?.isCurrent && (
                              <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded-full border border-indigo-200">
                                Current Academic Year
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Academic Period: {formatDate(syRange?.startDateStr)} – {formatDate(syRange?.endDateStr)}
                          </p>
                        </div>
                      </div>
                      <div className="text-xs text-slate-500">
                        <span>{group?.transactions.length || 0} transaction{group?.transactions.length === 1 ? '' : 's'} recorded</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                      <div className="bg-white/90 p-2.5 rounded-xl border border-indigo-100/80 shadow-2xs">
                        <span className="text-[10px] font-semibold text-slate-400 block uppercase tracking-wider">
                          Starting Balance
                        </span>
                        <span className="text-sm font-bold text-slate-800 block mt-0.5">
                          {formatCurrency(group?.startingBalance || 0)}
                        </span>
                        <span className="text-[10px] text-slate-400">Prior to school year</span>
                      </div>

                      <div className="bg-white/90 p-2.5 rounded-xl border border-emerald-100/80 shadow-2xs">
                        <span className="text-[10px] font-semibold text-emerald-600 block uppercase tracking-wider">
                          Credits in Year
                        </span>
                        <span className="text-sm font-bold text-emerald-700 block mt-0.5">
                          +{formatCurrency(group?.totalCredits || 0)}
                        </span>
                        <span className="text-[10px] text-slate-400">Payments & credits</span>
                      </div>

                      <div className="bg-white/90 p-2.5 rounded-xl border border-rose-100/80 shadow-2xs">
                        <span className="text-[10px] font-semibold text-rose-600 block uppercase tracking-wider">
                          Dues & Charges
                        </span>
                        <span className="text-sm font-bold text-rose-700 block mt-0.5">
                          -{formatCurrency(group?.totalDebits || 0)}
                        </span>
                        <span className="text-[10px] text-slate-400">Fees & billed dues</span>
                      </div>

                      <div className="bg-white/90 p-2.5 rounded-xl border border-indigo-200 shadow-2xs">
                        <span className="text-[10px] font-semibold text-indigo-700 block uppercase tracking-wider">
                          Ending Balance
                        </span>
                        <span
                          className={`text-sm font-extrabold block mt-0.5 ${
                            (group?.endingBalance || 0) > 0
                              ? 'text-emerald-700'
                              : (group?.endingBalance || 0) < 0
                              ? 'text-rose-700'
                              : 'text-slate-800'
                          }`}
                        >
                          {formatCurrency(group?.endingBalance || 0)}
                        </span>
                        <span className="text-[10px] text-slate-500">Net change: {formatCurrency(group?.netChange || 0)}</span>
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="mb-5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100">
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-slate-800 block text-xs">
                      School Year Ledger Statement
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {schoolYearGroups.length} academic year{schoolYearGroups.length === 1 ? '' : 's'} recorded • Starts {siteSettings.schoolYearStart || '08-01'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold text-2xs">
                    <span className="text-slate-400 font-normal">Total Credits:</span> <span className="text-emerald-600">+{formatCurrency(filteredTxs.filter(t => t.type === 'credit').reduce((s, t) => s + t.amount, 0))}</span>
                  </div>
                  <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-slate-700 font-semibold text-2xs">
                    <span className="text-slate-400 font-normal">Total Dues:</span> <span className="text-rose-600">-{formatCurrency(filteredTxs.filter(t => t.type === 'debit').reduce((s, t) => s + t.amount, 0))}</span>
                  </div>
                  <div className="px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-indigo-900 font-bold text-2xs">
                    <span className="text-slate-400 font-normal">Current Balance:</span>{' '}
                    <span className={user.balance < 0 ? 'text-rose-600' : 'text-slate-800'}>
                      {formatCurrency(user.balance)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Statement Transaction Tables */}
            {groupBySchoolYear ? (
              <div className="space-y-4 flex-1">
                {schoolYearGroups.length === 0 ? (
                  <div className="px-4 py-10 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    No transactions found matching your criteria.
                  </div>
                ) : (
                  schoolYearGroups.map(group => {
                    const isCollapsed = collapsedYears[group.key];
                    return (
                      <div
                        key={group.key}
                        className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs"
                      >
                        {/* Group Header */}
                        <div
                          onClick={() => handleToggleYearCollapse(group.key)}
                          className="flex flex-wrap items-center justify-between p-3.5 bg-slate-50/90 hover:bg-slate-100/80 cursor-pointer transition-colors border-b border-slate-200 gap-3 select-none"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors">
                              {isCollapsed ? (
                                <ChevronRight className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </span>
                            <div className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0">
                              <GraduationCap className="w-4 h-4" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-slate-900 text-xs sm:text-sm">
                                  {group.label} School Year
                                </span>
                                {group.isCurrent && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded-full border border-indigo-200">
                                    Active Year
                                  </span>
                                )}
                                <span className="text-2xs text-slate-400 font-medium">
                                  ({group.transactions.length} {group.transactions.length === 1 ? 'transaction' : 'transactions'})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatDate(group.startDateStr)} – {formatDate(group.endDateStr)}
                              </div>
                            </div>
                          </div>

                          {/* Group Sub-totals Badges */}
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-slate-600 text-2xs"
                              title="Starting Balance prior to this school year"
                            >
                              <span className="text-slate-400">Start:</span>{' '}
                              <strong className="text-slate-700">{formatCurrency(group.startingBalance)}</strong>
                            </span>
                            <span
                              className="px-2 py-0.5 bg-emerald-50 border border-emerald-100 rounded-md text-emerald-700 text-2xs font-semibold"
                              title="Total credits in this school year"
                            >
                              <span>+{formatCurrency(group.totalCredits)}</span>
                            </span>
                            <span
                              className="px-2 py-0.5 bg-rose-50 border border-rose-100 rounded-md text-rose-700 text-2xs font-semibold"
                              title="Total charges/dues in this school year"
                            >
                              <span>-{formatCurrency(group.totalDebits)}</span>
                            </span>
                            <span
                              className="px-2 py-0.5 bg-indigo-50 border border-indigo-100 rounded-md text-indigo-900 text-2xs font-bold"
                              title="Balance after this school year"
                            >
                              <span className="text-indigo-400 font-normal">End:</span>{' '}
                              {formatCurrency(group.endingBalance)}
                            </span>
                          </div>
                        </div>

                        {/* Group Itemized Transactions */}
                        {!isCollapsed && (
                          <div>
                            {group.transactions.length === 0 ? (
                              <div className="p-6 text-center text-xs text-slate-400 italic">
                                No transactions recorded for the {group.label} school year.
                              </div>
                            ) : (
                              <div className="overflow-x-auto">
                                <table className="w-full text-left">
                                  <thead>
                                    <tr className="bg-slate-50/60 text-slate-500 uppercase text-[10px] font-semibold border-b border-slate-100">
                                      <th className="px-4 py-2.5">Date</th>
                                      <th className="px-4 py-2.5">Applied Student</th>
                                      <th className="px-4 py-2.5">Description</th>
                                      <th className="px-4 py-2.5 text-right">Amount</th>
                                      {isAdmin && <th className="px-4 py-2.5 text-right">Actions</th>}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 text-xs">
                                    {group.transactions.map(t => {
                                      const student = user.students?.find(s => s.id === t.studentId);
                                      return (
                                        <tr
                                          key={t.id}
                                          onClick={() => onViewTransaction(t.id)}
                                          className="hover:bg-slate-50 cursor-pointer group transition-colors"
                                        >
                                          <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                                            {formatDateTime(t.date)}
                                          </td>
                                          <td className="px-4 py-2.5 font-semibold text-slate-800">
                                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md border border-blue-100 font-medium">
                                              <UserIcon className="w-3 h-3 text-blue-500" />
                                              <span>{student?.name || 'Specific Student'}</span>
                                            </span>
                                          </td>
                                          <td className="px-4 py-2.5 text-slate-700">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span>{t.description}</span>
                                              {t.type === 'credit' && t.paymentType && (
                                                <span
                                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${
                                                    t.paymentType === 'Cash'
                                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                      : t.paymentType === 'Check'
                                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                      : 'bg-blue-50 text-blue-700 border-blue-200'
                                                  }`}
                                                >
                                                  {t.paymentType}
                                                </span>
                                              )}
                                              {t.receiptFile && (
                                                <Paperclip className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                              )}
                                            </div>
                                          </td>
                                          <td
                                            className={`px-4 py-2.5 font-bold text-right whitespace-nowrap ${
                                              t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                                            }`}
                                          >
                                            {t.type === 'credit' ? '+' : '-'}
                                            {formatCurrency(t.amount)}
                                          </td>
                                          {isAdmin && (
                                            <td
                                              className="px-4 py-2.5 text-right whitespace-nowrap"
                                              onClick={e => e.stopPropagation()}
                                            >
                                              <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100">
                                                <button
                                                  onClick={() => onEditTransaction(t.id)}
                                                  className="p-1 text-slate-400 hover:text-blue-600 rounded transition-colors"
                                                  title="Edit Transaction"
                                                >
                                                  <Edit className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                  onClick={() => onDeleteTransaction(t.id)}
                                                  className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                                                  title="Delete Transaction"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              </div>
                                            </td>
                                          )}
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                  <tfoot>
                                    <tr className="bg-slate-50/80 border-t border-slate-200 text-2xs font-semibold text-slate-600">
                                      <td colSpan={isAdmin ? 5 : 4} className="px-4 py-2 text-right">
                                        <span className="text-slate-500">{group.label} School Year Subtotals:</span>{' '}
                                        <span className="text-emerald-700 font-bold ml-2">Credits: +{formatCurrency(group.totalCredits)}</span>
                                        <span className="text-slate-300 mx-1.5">|</span>
                                        <span className="text-rose-700 font-bold">Dues: -{formatCurrency(group.totalDebits)}</span>
                                        <span className="text-slate-300 mx-1.5">|</span>
                                        <span className="text-slate-900 font-extrabold">Net Change: {formatCurrency(group.netChange)}</span>
                                        <span className="text-slate-300 mx-1.5">|</span>
                                        <span className="text-indigo-950 font-extrabold">Ending Balance: {formatCurrency(group.endingBalance)}</span>
                                      </td>
                                    </tr>
                                  </tfoot>
                                </table>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">School Year</th>
                      <th className="px-4 py-3">Applied Student</th>
                      <th className="px-4 py-3">Description</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredTxs.length === 0 ? (
                      <tr>
                        <td colSpan={isAdmin ? 6 : 5} className="px-4 py-10 text-center text-slate-400">
                          No transactions found matching your criteria.
                        </td>
                      </tr>
                    ) : (
                      filteredTxs.map(t => {
                        const student = user.students?.find(s => s.id === t.studentId);
                        const sy = getSchoolYearForDate(t.date, siteSettings.schoolYearStart || '08-01');
                        return (
                          <tr
                            key={t.id}
                            onClick={() => onViewTransaction(t.id)}
                            className="hover:bg-slate-50 cursor-pointer group transition-colors"
                          >
                            <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                              {formatDateTime(t.date)}
                            </td>
                            <td className="px-4 py-3 text-xs whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md font-medium text-2xs border border-indigo-100">
                                <GraduationCap className="w-3 h-3 text-indigo-500" />
                                <span>{sy.label}</span>
                              </span>
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-800 text-xs">
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md border border-blue-100 font-medium">
                                <UserIcon className="w-3 h-3 text-blue-500" />
                                <span>{student?.name || 'Specific Student'}</span>
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-700 text-xs">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{t.description}</span>
                                {t.type === 'credit' && t.paymentType && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${
                                      t.paymentType === 'Cash'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : t.paymentType === 'Check'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-blue-50 text-blue-700 border-blue-200'
                                    }`}
                                  >
                                    {t.paymentType}
                                  </span>
                                )}
                                {t.receiptFile && (
                                  <Paperclip className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                )}
                              </div>
                            </td>
                            <td
                              className={`px-4 py-3 font-bold text-right text-xs whitespace-nowrap ${
                                t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              {t.type === 'credit' ? '+' : '-'}
                              {formatCurrency(t.amount)}
                            </td>
                            {isAdmin && (
                              <td
                                className="px-4 py-3 text-right whitespace-nowrap"
                                onClick={e => e.stopPropagation()}
                              >
                                <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100">
                                  <button
                                    onClick={() => onEditTransaction(t.id)}
                                    className="p-1 text-slate-400 hover:text-blue-600 rounded transition-colors"
                                    title="Edit Transaction"
                                  >
                                    <Edit className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => onDeleteTransaction(t.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                                    title="Delete Transaction"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          )}
        </div>
      </div>

      {/* Family Logins Management Modal (Parents & Admins) */}
      {canManageLogins && isLoginsModalOpen && (
        <FamilyLoginsModal
          isOpen={isLoginsModalOpen}
          user={user}
          activeUser={activeUser}
          studentShowFinancials={Boolean(siteSettings.studentShowFinancials)}
          totalFullAdmins={totalFullAdmins}
          onClose={() => setIsLoginsModalOpen(false)}
          onChanged={async () => {
            if (onReloadData) await onReloadData();
          }}
          showToast={showToast}
        />
      )}

      {/* Student Change Password Modal */}
      {isStudentLogin && isStudentPasswordModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-indigo-600" />
                <h2 className="text-base font-bold text-slate-900">Change Password</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsStudentPasswordModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleStudentChangePassword} className="p-5 space-y-4">
              {studentPasswordError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {studentPasswordError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password (min 6 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={studentNewPassword}
                  onChange={e => setStudentNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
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
                  value={studentConfirmPassword}
                  onChange={e => setStudentConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsStudentPasswordModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingStudentPassword}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {isUpdatingStudentPassword ? 'Updating...' : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Payment QR Code Modal */}
      {isQrModalOpen && (
        <PaymentQrCodeModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
          user={user}
          initialStudentId={qrModalStudentId}
          siteSettings={siteSettings}
          isAdmin={isAdmin}
          onNavigateToSettings={onNavigateToSettings}
          onPaySquare={(stuId) => {
            setSquareStudentId(stuId || null);
            setIsSquareModalOpen(true);
          }}
        />
      )}

      {/* Square Online Payment Modal */}
      {isSquareModalOpen && (
        <SquarePaymentModal
          isOpen={isSquareModalOpen}
          onClose={() => setIsSquareModalOpen(false)}
          user={user}
          initialStudentId={squareStudentId}
          siteSettings={siteSettings}
          onPaymentSuccess={async () => {
            if (onReloadData) {
              await onReloadData();
            }
            if (showToast) {
              showToast('Square online payment processed and credited successfully!', 'success');
            }
          }}
        />
      )}

      {/* Quick Notes Management Modal */}
      {isAdmin && isNotesModalOpen && (
        <QuickNotesModal
          isOpen={isNotesModalOpen}
          onClose={() => setIsNotesModalOpen(false)}
          user={user}
          activeUser={activeUser}
          students={user.students}
          onReloadData={onReloadData}
          showToast={showToast}
        />
      )}

      {/* Quick Asset Check-In Modal (Asset Admin / Full Admin) */}
      {isAssetAdmin && quickCheckinAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">Check In Asset</h2>
              </div>
              <button
                type="button"
                onClick={() => setQuickCheckinAsset(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmQuickCheckin} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-emerald-200 text-slate-800">
                    {quickCheckinAsset.assetTag}
                  </span>
                  <span className="font-bold text-slate-900">{quickCheckinAsset.name}</span>
                </div>
                {quickCheckinAsset.checkedOutStudentName && (
                  <div className="text-[11px] text-emerald-900 mt-1">
                    Returning from <strong>{quickCheckinAsset.checkedOutStudentName}</strong>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Condition
                  </label>
                  <select
                    value={quickCheckinCondition}
                    onChange={e => setQuickCheckinCondition(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white"
                  >
                    <option value="Excellent">Excellent</option>
                    <option value="Good">Good</option>
                    <option value="Fair">Fair</option>
                    <option value="Needs Repair">Needs Repair</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status After Return
                  </label>
                  <select
                    value={quickCheckinStatus}
                    onChange={e =>
                      setQuickCheckinStatus(e.target.value as 'available' | 'maintenance')
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white"
                  >
                    <option value="available">Available</option>
                    <option value="maintenance">Needs Maintenance</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Return Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={quickCheckinNotes}
                  onChange={e => setQuickCheckinNotes(e.target.value)}
                  placeholder="Optional inspection notes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setQuickCheckinAsset(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCheckingInAsset}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  {isCheckingInAsset ? 'Checking In...' : 'Confirm Check In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
