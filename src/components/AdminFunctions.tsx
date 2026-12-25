import React, { useState, useMemo, useEffect } from 'react';
import {
  Wrench,
  Send,
  MessageSquare,
  Database,
  Upload,
  Download,
  Archive,
  Trash2,
  Plus,
  X,
  GraduationCap,
  CheckSquare,
  Square,
  Users,
  AlertTriangle,
  ExternalLink,
  DollarSign,
  Search,
  CheckCircle2,
  FileText,
  AlertCircle,
  Mail,
  Phone,
  Shield,
  Key,
  Copy,
  Check,
  Lock,
  Edit,
  RefreshCw,
  UserCheck,
  UserPlus,
  FileSpreadsheet,
  Calendar,
  UserX,
  Scale,
  Package,
} from 'lucide-react';
import { User, AdminRole, AccountLogin, Student, Transaction, SiteSettings, ReminderChannel } from '../types/ledger';
import { formatCurrency, exportCSV, parseCSV } from '../utils/formatters';
import { MultiSearchableSelect } from './SearchableSelect';
import {
  apiCreateUser,
  apiUpdateUser,
  apiUpdateUserRoles,
  apiDeleteUser,
  apiUpdateAccountLogin,
  apiUpdateAccountLoginRoles,
  apiDeleteAccountLogin,
  apiToggleStudentInactive,
  apiDispatchReminders,
  apiGetEmailQueueStatus,
  apiCancelPendingEmails,
  apiUpdateSettings,
  EmailQueueStatusResponse,
} from '../services/api';
import { BackupRestoreManager } from './BackupRestoreManager';
import { BalanceReconciliation } from './BalanceReconciliation';
import { TransactionCsvImportModal } from './modals/TransactionCsvImportModal';
import { AdminRoleSelector, AdminRoleBadges } from './AdminRoleSelector';
import { ReminderChannelSelector, getDefaultReminderChannel } from './ReminderChannelSelector';
import { getAccountEmailRecipients } from '../utils/parentEmails';
import {
  canManageRoles,
  canManageSettings,
  canManageAssets,
  getAdminRoles,
  isFullAdmin,
  getPrimaryRoleLabel,
} from '../utils/permissions';
import { getSchoolYearInfo, getCohortGradYears, getStudentSchoolLevel } from '../utils/schoolYear';
import {
  ASSET_REMINDER_VARIABLES,
  DEFAULT_ASSET_REMINDER_SUBJECT,
  DEFAULT_ASSET_REMINDER_TEMPLATE,
} from '../utils/assetReminders';

export interface SeniorRecord {
  id: string;
  studentId: string;
  studentName: string;
  parentName: string;
  userId: string;
  user: User;
  email: string;
  phone?: string;
  graduationYear: string | number;
  schoolLevel: string;
  studentBalance: number;
  userBalance: number;
  isUnpaid: boolean;
  unpaidDebt: number;
}

type AdminAccountEntry =
  | {
      kind: 'primary';
      key: string;
      user: User;
      name: string;
      email: string;
      phoneNumber?: string;
      isAdmin: boolean;
      adminRoles: AdminRole[];
      requiresPasswordChange?: boolean;
      createdAt?: string;
    }
  | {
      kind: 'parentLogin';
      key: string;
      user: User;
      login: AccountLogin;
      name: string;
      email: string;
      phoneNumber?: string;
      isAdmin: boolean;
      adminRoles: AdminRole[];
      requiresPasswordChange?: boolean;
      createdAt?: string;
    };

interface AdminFunctionsProps {
  users: User[];
  transactions: Transaction[];
  siteSettings: SiteSettings;
  creditCategories: string[];
  debitCategories: string[];
  onSaveTemplate: (template: string) => void;
  onSendEmail: (payload: { to: string; toName?: string; subject: string; message: string }) => Promise<void>;
  onImportUsers: (users: any[]) => Promise<void>;
  onImportTransactions: (txs: any[]) => Promise<void>;
  onAddCategory: (name: string, type: 'credit' | 'debit') => Promise<void>;
  onDeleteCategory: (name: string) => Promise<void>;
  onCloseoutSeniorClass: (onlyPaid: boolean, targetGradYear?: string) => Promise<void>;
  onNavigateToUser?: (userId: string) => void;
  onWriteOffSenior?: (payload: { userId: string; studentId?: string | null; amount: number; description: string }) => Promise<void>;
  onBatchWriteOffSeniors?: (items: Array<{ userId: string; studentId?: string | null; amount: number; description?: string }>) => Promise<void>;
  activeUser?: User | null;
  onDeleteUser?: (userId: string) => void;
  onReloadData?: () => Promise<void>;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminFunctions: React.FC<AdminFunctionsProps> = ({
  users,
  transactions,
  siteSettings,
  creditCategories,
  debitCategories,
  onSaveTemplate,
  onSendEmail,
  onImportUsers,
  onImportTransactions,
  onAddCategory,
  onDeleteCategory,
  onCloseoutSeniorClass,
  onNavigateToUser,
  onWriteOffSenior,
  onBatchWriteOffSeniors,
  activeUser,
  onDeleteUser,
  onReloadData,
  onShowToast,
}) => {
  const userCanManageRoles = canManageRoles(activeUser);
  const userCanManageSettings = canManageSettings(activeUser);
  const userCanManageAssets = canManageAssets(activeUser);

  type AdminToolsTab = 'email' | 'data' | 'reconcile' | 'categories' | 'admins' | 'inactiveStudents';
  const [activeTab, setActiveTabState] = useState<AdminToolsTab>(() => {
    try {
      const saved = sessionStorage.getItem('ledger_admin_tools_tab');
      if (
        saved === 'email' ||
        saved === 'data' ||
        saved === 'reconcile' ||
        saved === 'categories' ||
        (saved === 'admins' && userCanManageRoles) ||
        saved === 'inactiveStudents'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'email';
  });
  const setActiveTab = (tab: AdminToolsTab) => {
    if (tab === 'admins' && !userCanManageRoles) return;
    setActiveTabState(tab);
    try {
      sessionStorage.setItem('ledger_admin_tools_tab', tab);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (activeTab === 'admins' && !userCanManageRoles) {
      setActiveTabState('email');
    }
  }, [activeTab, userCanManageRoles]);
  const [showTxImportModal, setShowTxImportModal] = useState(false);
  const [txImportInitialFile, setTxImportInitialFile] = useState<File | null>(null);

  // Email / Push notice form state
  const [emailTarget, setEmailTarget] = useState<'negative' | 'gradYear' | 'custom' | 'all'>('negative');
  const [emailGradYear, setEmailGradYear] = useState('');
  const [selectedCustomUserIds, setSelectedCustomUserIds] = useState<string[]>([]);
  const [includeStudentLogins, setIncludeStudentLogins] = useState(true);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const pushNoticesAvailable = siteSettings.pushNotificationsEnabled !== false;
  const smtpNoticesConfigured = siteSettings.smtpConfigured !== false;
  const [noticeChannel, setNoticeChannel] = useState<ReminderChannel>(() =>
    getDefaultReminderChannel({
      emailAvailable: true,
      pushAvailable: pushNoticesAvailable,
      smtpConfigured: smtpNoticesConfigured,
    })
  );
  const [isSending, setIsSending] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [emailQueueStatus, setEmailQueueStatus] = useState<EmailQueueStatusResponse | null>(null);
  const [isCancellingQueue, setIsCancellingQueue] = useState(false);
  const [queuePollVersion, setQueuePollVersion] = useState(0);

  // Poll email queue status ONLY while on Email tab and items are actively queued/sending
  useEffect(() => {
    if (activeTab !== 'email') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const poll = async () => {
      try {
        const st = await apiGetEmailQueueStatus();
        if (cancelled) return;
        setEmailQueueStatus(st);
        if (st.queuedCount > 0 || st.sendingCount > 0) {
          timer = setTimeout(poll, 3000);
        }
      } catch {
        // ignore transient polling errors
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeTab, queuePollVersion]);

  // Template state
  const [template, setTemplate] = useState(siteSettings.reminderTemplate);
  const [assetReminderSubject, setAssetReminderSubject] = useState(
    siteSettings.assetReminderSubject || DEFAULT_ASSET_REMINDER_SUBJECT
  );
  const [assetReminderTemplate, setAssetReminderTemplate] = useState(
    siteSettings.assetReminderTemplate || DEFAULT_ASSET_REMINDER_TEMPLATE
  );
  const [isSavingAssetTemplate, setIsSavingAssetTemplate] = useState(false);

  useEffect(() => {
    setAssetReminderSubject(
      siteSettings.assetReminderSubject || DEFAULT_ASSET_REMINDER_SUBJECT
    );
    setAssetReminderTemplate(
      siteSettings.assetReminderTemplate || DEFAULT_ASSET_REMINDER_TEMPLATE
    );
  }, [siteSettings.assetReminderSubject, siteSettings.assetReminderTemplate]);

  const handleSaveAssetReminderTemplate = async () => {
    setIsSavingAssetTemplate(true);
    try {
      await apiUpdateSettings({
        assetReminderSubject:
          assetReminderSubject.trim() || DEFAULT_ASSET_REMINDER_SUBJECT,
        assetReminderTemplate:
          assetReminderTemplate.trim() || DEFAULT_ASSET_REMINDER_TEMPLATE,
      });
      if (onReloadData) await onReloadData();
      if (onShowToast) onShowToast('Asset reminder template saved.');
    } catch (err: any) {
      if (onShowToast) onShowToast(err.message || 'Failed to save asset reminder template', 'error');
    } finally {
      setIsSavingAssetTemplate(false);
    }
  };

  // Categories form
  const [newCreditCat, setNewCreditCat] = useState('');
  const [newDebitCat, setNewDebitCat] = useState('');

  // Academic School Year & Cohorts
  const schoolYearInfo = useMemo(
    () => getSchoolYearInfo(siteSettings.schoolYearStart || '08-01'),
    [siteSettings.schoolYearStart]
  );

  const [selectedSeniorGradYear, setSelectedSeniorGradYear] = useState<string>(
    schoolYearInfo.seniorGradYear
  );

  // Sync cohort graduation years if schoolYearStart changes in siteSettings
  useEffect(() => {
    setSelectedSeniorGradYear(schoolYearInfo.seniorGradYear);
  }, [schoolYearInfo.seniorGradYear]);

  const currentYear = selectedSeniorGradYear;

  const seniorCohortOptions = useMemo(
    () => getCohortGradYears(schoolYearInfo.seniorGradYear, 3, 5),
    [schoolYearInfo.seniorGradYear]
  );

  const graduatingUsers = useMemo(() => {
    return users
      .filter(u => u.id !== 'system_master_account' && u.students?.some(s => !s.isInactive && String(s.graduationYear) === currentYear))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [users, currentYear]);

  // Comprehensive Senior Records for Audit & Unpaid Collections
  const seniorRecords = useMemo<SeniorRecord[]>(() => {
    const list: SeniorRecord[] = [];
    users
      .filter(u => u.id !== 'system_master_account')
      .forEach(u => {
        const seniors = (u.students || []).filter(s => !s.isInactive && String(s.graduationYear).trim() === currentYear);
        seniors.forEach(s => {
          const sBal = s.balance !== undefined ? s.balance : u.balance;
          // An account has unpaid senior debt if either individual student balance is negative or family balance is negative
          const hasDebt = sBal < 0 || u.balance < 0;
          const debtAmount = sBal < 0 ? Math.abs(sBal) : (u.balance < 0 ? Math.abs(u.balance) : 0);

          list.push({
            id: s.id,
            studentId: s.id,
            studentName: s.name,
            parentName: u.name,
            userId: u.id,
            user: u,
            email: u.email || '',
            phone: u.phoneNumber,
            graduationYear: s.graduationYear,
            schoolLevel: getStudentSchoolLevel(s.graduationYear, undefined, siteSettings?.schoolYearStart),
            studentBalance: sBal,
            userBalance: u.balance,
            isUnpaid: hasDebt && debtAmount > 0,
            unpaidDebt: debtAmount,
          });
        });
      });

    return list.sort((a, b) => a.studentName.localeCompare(b.studentName));
  }, [users, currentYear]);

  const unpaidSeniorRecords = useMemo(() => {
    return seniorRecords.filter(r => r.isUnpaid);
  }, [seniorRecords]);

  const settledSeniorRecords = useMemo(() => {
    return seniorRecords.filter(r => !r.isUnpaid);
  }, [seniorRecords]);

  const totalUnpaidSeniorDebt = useMemo(() => {
    return unpaidSeniorRecords.reduce((sum, r) => sum + r.unpaidDebt, 0);
  }, [unpaidSeniorRecords]);

  // Senior Closeout UI State
  const [seniorViewFilter, setSeniorViewFilter] = useState<'unpaid' | 'all'>('unpaid');
  const [seniorSearchQuery, setSeniorSearchQuery] = useState('');
  const [selectedSeniorWriteOffIds, setSelectedSeniorWriteOffIds] = useState<string[]>([]);
  const [writeOffModal, setWriteOffModal] = useState<{
    isOpen: boolean;
    record: SeniorRecord;
    amount: number;
    description: string;
  } | null>(null);
  const [batchWriteOffModalOpen, setBatchWriteOffModalOpen] = useState(false);
  const [batchWriteOffDesc, setBatchWriteOffDesc] = useState(
    `Senior Cohort Closeout - Batch Debt Write-Off (Class of ${currentYear})`
  );
  const [isProcessingWriteOff, setIsProcessingWriteOff] = useState(false);

  useEffect(() => {
    setBatchWriteOffDesc(`Senior Cohort Closeout - Batch Debt Write-Off (Class of ${currentYear})`);
  }, [currentYear]);

  // If unpaid records are found on first load, prefer showing unpaid view
  useEffect(() => {
    if (unpaidSeniorRecords.length > 0) {
      setSeniorViewFilter('unpaid');
    }
  }, [unpaidSeniorRecords.length]);

  const displayedSeniorRecords = useMemo(() => {
    const base = seniorViewFilter === 'unpaid' ? unpaidSeniorRecords : seniorRecords;
    if (!seniorSearchQuery.trim()) return base;
    const q = seniorSearchQuery.toLowerCase();
    return base.filter(
      r =>
        r.studentName.toLowerCase().includes(q) ||
        r.parentName.toLowerCase().includes(q) ||
        (r.email ? r.email.toLowerCase().includes(q) : false) ||
        (r.phone && r.phone.toLowerCase().includes(q))
    );
  }, [seniorViewFilter, unpaidSeniorRecords, seniorRecords, seniorSearchQuery]);

  const handleSelectAllSeniors = () => {
    setSelectedSeniorWriteOffIds(unpaidSeniorRecords.map(r => r.studentId));
  };

  const handleDeselectAllSeniors = () => {
    setSelectedSeniorWriteOffIds([]);
  };

  const handleToggleSeniorSelect = (id: string) => {
    setSelectedSeniorWriteOffIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleOpenWriteOffModal = (record: SeniorRecord) => {
    setWriteOffModal({
      isOpen: true,
      record,
      amount: record.unpaidDebt,
      description: `Senior Cohort Closeout - Debt Write-Off for ${record.studentName} (Class of ${currentYear})`,
    });
  };

  const handleConfirmWriteOff = async () => {
    if (!writeOffModal || !onWriteOffSenior) return;
    setIsProcessingWriteOff(true);
    setStatusNotice(null);
    try {
      await onWriteOffSenior({
        userId: writeOffModal.record.userId,
        studentId: writeOffModal.record.studentId,
        amount: Number(writeOffModal.amount),
        description: writeOffModal.description,
      });
      setStatusNotice({
        type: 'success',
        text: `Successfully wrote off $${Number(writeOffModal.amount).toFixed(2)} for ${writeOffModal.record.studentName}. Account settled.`,
      });
      setSelectedSeniorWriteOffIds(prev => prev.filter(id => id !== writeOffModal.record.studentId));
      setWriteOffModal(null);
    } catch (err: any) {
      setStatusNotice({
        type: 'error',
        text: err.message || 'Failed to write off balance.',
      });
    } finally {
      setIsProcessingWriteOff(false);
    }
  };

  const handleConfirmBatchWriteOff = async () => {
    if (selectedSeniorWriteOffIds.length === 0 || !onBatchWriteOffSeniors) return;
    setIsProcessingWriteOff(true);
    setStatusNotice(null);
    try {
      const itemsToBatch = unpaidSeniorRecords
        .filter(r => selectedSeniorWriteOffIds.includes(r.studentId))
        .map(r => ({
          userId: r.userId,
          studentId: r.studentId,
          amount: r.unpaidDebt,
          description: `${batchWriteOffDesc} - ${r.studentName}`,
        }));

      await onBatchWriteOffSeniors(itemsToBatch);
      setStatusNotice({
        type: 'success',
        text: `Successfully wrote off unpaid balances for ${itemsToBatch.length} senior accounts.`,
      });
      setSelectedSeniorWriteOffIds([]);
      setBatchWriteOffModalOpen(false);
    } catch (err: any) {
      setStatusNotice({
        type: 'error',
        text: err.message || 'Failed to batch write off balances.',
      });
    } finally {
      setIsProcessingWriteOff(false);
    }
  };

  // ==========================================
  // INACTIVE / ARCHIVED STUDENTS MANAGEMENT
  // ==========================================

  const inactiveStudents = useMemo(() => {
    const list: Array<{
      id: string;
      studentId: string;
      studentName: string;
      graduationYear: string | number;
      section: string;
      schoolLevel: string;
      isInactive: boolean;
      userId: string;
      parentName: string;
      email: string;
      phone?: string;
      studentBalance: number;
      userBalance: number;
    }> = [];

    users
      .filter(u => u.id !== 'system_master_account')
      .forEach(u => {
        const inactives = (u.students || []).filter(s => Boolean(s.isInactive));
        inactives.forEach(s => {
          const studentTxs = transactions.filter(
            t => t.studentId === s.id || ((u.students || []).length === 1 && t.userId === u.id)
          );
          const calculatedBalance = studentTxs.length > 0
            ? studentTxs.reduce((sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount), 0)
            : (s.balance !== undefined ? s.balance : u.balance);

          list.push({
            id: s.id,
            studentId: s.id,
            studentName: s.name,
            graduationYear: s.graduationYear,
            section: s.section || '',
            schoolLevel: getStudentSchoolLevel(s.graduationYear, undefined, siteSettings?.schoolYearStart),
            isInactive: true,
            userId: u.id,
            parentName: u.name,
            email: u.email || '',
            phone: u.phoneNumber,
            studentBalance: calculatedBalance,
            userBalance: u.balance,
          });
        });
      });

    return list.sort((a, b) => a.studentName.localeCompare(b.studentName));
  }, [users, transactions, siteSettings?.schoolYearStart]);

  const allActiveStudents = useMemo(() => {
    const list: Array<{
      student: Student;
      user: User;
      schoolLevel: string;
      balance: number;
    }> = [];
    users
      .filter(u => u.id !== 'system_master_account')
      .forEach(u => {
        (u.students || [])
          .filter(s => !s.isInactive)
          .forEach(s => {
            const studentTxs = transactions.filter(
              t => t.studentId === s.id || ((u.students || []).length === 1 && t.userId === u.id)
            );
            const calculatedBalance = studentTxs.length > 0
              ? studentTxs.reduce((sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount), 0)
              : (s.balance !== undefined ? s.balance : u.balance);

            list.push({
              student: s,
              user: u,
              schoolLevel: getStudentSchoolLevel(s.graduationYear, undefined, siteSettings?.schoolYearStart),
              balance: calculatedBalance,
            });
          });
      });
    return list.sort((a, b) => a.student.name.localeCompare(b.student.name));
  }, [users, transactions, siteSettings?.schoolYearStart]);

  const totalInactiveUnpaidDebt = useMemo(() => {
    return inactiveStudents
      .filter(r => r.studentBalance < 0)
      .reduce((sum, r) => sum + Math.abs(r.studentBalance), 0);
  }, [inactiveStudents]);

  const totalInactiveCredit = useMemo(() => {
    return inactiveStudents
      .filter(r => r.studentBalance > 0)
      .reduce((sum, r) => sum + r.studentBalance, 0);
  }, [inactiveStudents]);

  const [inactiveSearchQuery, setInactiveSearchQuery] = useState('');
  const [inactiveBalanceFilter, setInactiveBalanceFilter] = useState<'all' | 'unpaid' | 'zero' | 'credit'>('all');
  const [markInactiveModalOpen, setMarkInactiveModalOpen] = useState(false);
  const [selectedStudentToInactivate, setSelectedStudentToInactivate] = useState<string>('');
  const [isProcessingInactiveToggle, setIsProcessingInactiveToggle] = useState(false);

  const displayedInactiveStudents = useMemo(() => {
    return inactiveStudents.filter(r => {
      if (inactiveBalanceFilter === 'unpaid' && r.studentBalance >= 0) return false;
      if (inactiveBalanceFilter === 'zero' && r.studentBalance !== 0) return false;
      if (inactiveBalanceFilter === 'credit' && r.studentBalance <= 0) return false;

      if (!inactiveSearchQuery.trim()) return true;
      const q = inactiveSearchQuery.toLowerCase();
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.parentName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.phone && r.phone.toLowerCase().includes(q)) ||
        r.section.toLowerCase().includes(q) ||
        String(r.graduationYear).toLowerCase().includes(q) ||
        r.schoolLevel.toLowerCase().includes(q)
      );
    });
  }, [inactiveStudents, inactiveBalanceFilter, inactiveSearchQuery]);

  const handleToggleStudentActiveStatus = async (studentId: string, reactivate: boolean, studentName?: string) => {
    const actionName = reactivate ? 'reactivate' : 'mark inactive';
    const confirmMsg = reactivate
      ? `Reactivate ${studentName || 'this student'}? They will resume participating in active fee assessments and student directory.`
      : `Mark ${studentName || 'this student'} as Inactive? They will be excluded from all global fee assessments, batch transactions, and batch emails, and will be archived from the active student directory.`;

    if (!window.confirm(confirmMsg)) return;

    setIsProcessingInactiveToggle(true);
    setStatusNotice(null);
    try {
      await apiToggleStudentInactive(studentId, !reactivate, activeUser?.name);
      onShowToast?.(
        `${studentName || 'Student'} has been ${reactivate ? 'reactivated in the active program' : 'marked inactive (archived)'}.`,
        'success'
      );
      if (onReloadData) {
        await onReloadData();
      }
    } catch (err: any) {
      onShowToast?.(err.message || `Failed to ${actionName} student.`, 'error');
    } finally {
      setIsProcessingInactiveToggle(false);
    }
  };

  const handleMarkStudentInactiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentToInactivate) return;
    const targetStudent = allActiveStudents.find(s => s.student.id === selectedStudentToInactivate);
    if (!targetStudent) return;

    await handleToggleStudentActiveStatus(targetStudent.student.id, false, targetStudent.student.name);
    setSelectedStudentToInactivate('');
    setMarkInactiveModalOpen(false);
  };

  const handleExportInactiveStudentsCSV = () => {
    exportCSV(
      `inactive_students_${new Date().toISOString().split('T')[0]}`,
      ['Student Name', 'Parent Name', 'Email', 'Phone', 'Grad Year', 'School Level', 'Section', 'Ledger Balance'],
      displayedInactiveStudents.map(r => [
        r.studentName,
        r.parentName,
        r.email || 'N/A',
        r.phone || 'N/A',
        String(r.graduationYear),
        r.schoolLevel,
        r.section || 'N/A',
        r.studentBalance.toFixed(2),
      ])
    );
  };

  // ==========================================
  // MANAGE ADMIN ACCOUNTS & ELEVATED PARENT LOGINS
  // ==========================================

  const allManageableUsers = useMemo<AdminAccountEntry[]>(() => {
    const entries: AdminAccountEntry[] = [];
    for (const u of users) {
      if (u.id === 'system_master_account') continue;
      const primaryRoles = getAdminRoles(u);
      entries.push({
        kind: 'primary',
        key: u.id,
        user: u,
        name: u.name,
        email: u.email || '',
        phoneNumber: u.phoneNumber,
        isAdmin: primaryRoles.length > 0,
        adminRoles: primaryRoles,
        requiresPasswordChange: u.requiresPasswordChange,
        createdAt: u.createdAt,
      });
      for (const l of u.logins || []) {
        if (l.loginType !== 'parent') continue;
        const loginRoles = getAdminRoles(l);
        entries.push({
          kind: 'parentLogin',
          key: `login_${l.id}`,
          user: u,
          login: l,
          name: l.name,
          email: l.email,
          phoneNumber: l.phoneNumber || undefined,
          isAdmin: loginRoles.length > 0,
          adminRoles: loginRoles,
          requiresPasswordChange: l.requiresPasswordChange,
          createdAt: l.createdAt,
        });
      }
    }
    return entries.sort((a, b) => a.name.localeCompare(b.name));
  }, [users]);

  const noStudentAccounts = useMemo(() => {
    return allManageableUsers.filter(
      e => e.kind === 'primary' && (!e.user.students || e.user.students.length === 0)
    );
  }, [allManageableUsers]);

  const allAdminAccounts = useMemo(() => {
    return allManageableUsers.filter(e => e.adminRoles.length > 0);
  }, [allManageableUsers]);

  const fullAdminCount = useMemo(
    () => allManageableUsers.filter(e => e.adminRoles.includes('full')).length,
    [allManageableUsers]
  );

  const financialAdminCount = useMemo(
    () =>
      allManageableUsers.filter(
        e => e.adminRoles.includes('full') || e.adminRoles.includes('financial')
      ).length,
    [allManageableUsers]
  );

  const assetAdminCount = useMemo(
    () =>
      allManageableUsers.filter(
        e => e.adminRoles.includes('full') || e.adminRoles.includes('asset')
      ).length,
    [allManageableUsers]
  );

  const eventAdminCount = useMemo(
    () =>
      allManageableUsers.filter(
        e => e.adminRoles.includes('full') || e.adminRoles.includes('event')
      ).length,
    [allManageableUsers]
  );

  const volunteerAdminCount = useMemo(
    () =>
      allManageableUsers.filter(
        e =>
          e.adminRoles.includes('full') ||
          e.adminRoles.includes('event') ||
          e.adminRoles.includes('volunteer')
      ).length,
    [allManageableUsers]
  );

  const fundraisingAdminCount = useMemo(
    () =>
      allManageableUsers.filter(
        e => e.adminRoles.includes('full') || e.adminRoles.includes('fundraising')
      ).length,
    [allManageableUsers]
  );

  const documentAdminCount = useMemo(
    () =>
      allManageableUsers.filter(
        e => e.adminRoles.includes('full') || e.adminRoles.includes('document')
      ).length,
    [allManageableUsers]
  );

  // Admin Accounts UI State
  const [adminScopeFilter, setAdminScopeFilter] = useState<'allAdmins' | 'noStudents' | 'allUsers'>('allAdmins');
  const [adminSearchQuery, setAdminSearchQuery] = useState('');
  const [adminRoleFilter, setAdminRoleFilter] = useState<
    | 'all'
    | 'anyAdmin'
    | 'full'
    | 'financial'
    | 'asset'
    | 'event'
    | 'volunteer'
    | 'fundraising'
    | 'document'
    | 'standard'
  >('all');
  const [createAdminModalOpen, setCreateAdminModalOpen] = useState(false);
  const [editAdminModal, setEditAdminModal] = useState<AdminAccountEntry | null>(null);
  const [roleAssignModal, setRoleAssignModal] = useState<AdminAccountEntry | null>(null);
  const [roleAssignSelection, setRoleAssignSelection] = useState<AdminRole[]>([]);
  const [resetPasswordModal, setResetPasswordModal] = useState<AdminAccountEntry | null>(null);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<AdminAccountEntry | null>(null);
  const [credentialsNotice, setCredentialsNotice] = useState<{
    name: string;
    email: string;
    tempPassword?: string;
    message: string;
  } | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);
  const [isSavingAdmin, setIsSavingAdmin] = useState(false);

  // New admin form state
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPhone, setNewAdminPhone] = useState('');
  const [newAdminRoles, setNewAdminRoles] = useState<AdminRole[]>(['financial']);
  const [newAdminPasswordType, setNewAdminPasswordType] = useState<'auto' | 'custom'>('auto');
  const [newAdminCustomPassword, setNewAdminCustomPassword] = useState('');
  const [newAdminMustChange, setNewAdminMustChange] = useState(true);

  // Edit admin form state
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRoles, setEditRoles] = useState<AdminRole[]>([]);

  // Reset password form state
  const [resetPassValue, setResetPassValue] = useState('');
  const [resetMustChange, setResetMustChange] = useState(true);

  const displayedAdminAccounts = useMemo(() => {
    const baseList =
      adminScopeFilter === 'noStudents'
        ? noStudentAccounts
        : adminScopeFilter === 'allUsers'
        ? allManageableUsers
        : allAdminAccounts;

    return baseList.filter(entry => {
      const roles = entry.adminRoles;
      // Role filter
      if (adminRoleFilter === 'anyAdmin' && roles.length === 0) return false;
      if (adminRoleFilter === 'full' && !roles.includes('full')) return false;
      if (adminRoleFilter === 'financial' && !roles.includes('financial') && !roles.includes('full')) return false;
      if (adminRoleFilter === 'asset' && !roles.includes('asset') && !roles.includes('full')) return false;
      if (adminRoleFilter === 'event' && !roles.includes('event') && !roles.includes('full')) return false;
      if (adminRoleFilter === 'volunteer' && !roles.includes('volunteer') && !roles.includes('full')) return false;
      if (adminRoleFilter === 'fundraising' && !roles.includes('fundraising') && !roles.includes('full')) return false;
      if (adminRoleFilter === 'document' && !roles.includes('document') && !roles.includes('full')) return false;
      if (adminRoleFilter === 'standard' && roles.length > 0) return false;
      // Search query
      if (adminSearchQuery.trim()) {
        const q = adminSearchQuery.toLowerCase();
        const matchesName = entry.name.toLowerCase().includes(q);
        const matchesEmail = entry.email ? entry.email.toLowerCase().includes(q) : false;
        const matchesPhone = entry.phoneNumber ? entry.phoneNumber.toLowerCase().includes(q) : false;
        const matchesRole = getPrimaryRoleLabel(entry).toLowerCase().includes(q);
        const matchesFamily =
          entry.kind === 'parentLogin' && entry.user.name.toLowerCase().includes(q);
        if (!matchesName && !matchesEmail && !matchesPhone && !matchesRole && !matchesFamily) return false;
      }
      return true;
    });
  }, [adminScopeFilter, noStudentAccounts, allAdminAccounts, allManageableUsers, adminRoleFilter, adminSearchQuery]);

  const handleCreateAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminName.trim() || !newAdminEmail.trim()) {
      setStatusNotice({ type: 'error', text: 'Name and email are required.' });
      return;
    }
    if (newAdminPasswordType === 'custom' && newAdminCustomPassword.trim().length < 6) {
      setStatusNotice({ type: 'error', text: 'Custom password must be at least 6 characters.' });
      return;
    }

    setIsSavingAdmin(true);
    setStatusNotice(null);
    try {
      const res = await apiCreateUser({
        name: newAdminName.trim(),
        email: newAdminEmail.trim(),
        phoneNumber: newAdminPhone.trim() || undefined,
        students: [], // Explicitly no linked students
        isAdmin: newAdminRoles.length > 0,
        adminRoles: newAdminRoles,
        initialPassword: newAdminPasswordType === 'custom' ? newAdminCustomPassword.trim() : undefined,
        requiresPasswordChange: newAdminMustChange,
      });

      await onReloadData?.();
      setCreateAdminModalOpen(false);
      setCredentialsNotice({
        name: newAdminName.trim(),
        email: newAdminEmail.trim(),
        tempPassword: res.tempPassword,
        message: `Account created (${getPrimaryRoleLabel({ isAdmin: newAdminRoles.length > 0, adminRoles: newAdminRoles })}).`,
      });
      setStatusNotice({
        type: 'success',
        text: `Created account for ${newAdminName.trim()}. Initial password: ${res.tempPassword}`,
      });
      // Reset form
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPhone('');
      setNewAdminRoles(['financial']);
      setNewAdminPasswordType('auto');
      setNewAdminCustomPassword('');
      setNewAdminMustChange(true);
    } catch (err: any) {
      setStatusNotice({ type: 'error', text: err.message || 'Failed to create admin account.' });
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleOpenEditAdmin = (entry: AdminAccountEntry) => {
    setEditAdminModal(entry);
    setEditName(entry.name);
    setEditEmail(entry.email || '');
    setEditPhone(entry.phoneNumber || '');
    setEditRoles(entry.adminRoles);
  };

  const handleOpenAssignRoles = (entry: AdminAccountEntry) => {
    setRoleAssignModal(entry);
    setRoleAssignSelection(entry.adminRoles);
  };

  const handleSaveAssignedRoles = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleAssignModal) return;

    const currentRoles = roleAssignModal.adminRoles;
    if (currentRoles.includes('full') && !roleAssignSelection.includes('full') && fullAdminCount <= 1) {
      setStatusNotice({
        type: 'error',
        text: 'Action denied: At least one Full Admin must remain in the system.',
      });
      return;
    }

    setIsSavingAdmin(true);
    setStatusNotice(null);
    try {
      if (roleAssignModal.kind === 'parentLogin') {
        await apiUpdateAccountLoginRoles(
          roleAssignModal.user.id,
          roleAssignModal.login.id,
          roleAssignSelection
        );
      } else {
        await apiUpdateUserRoles(roleAssignModal.user.id, roleAssignSelection);
      }
      await onReloadData?.();
      const summary =
        roleAssignSelection.length > 0
          ? getPrimaryRoleLabel({
              isAdmin: true,
              adminRoles: roleAssignSelection,
            })
          : roleAssignModal.kind === 'parentLogin'
          ? 'Standard Parent Login'
          : 'Student Account';
      setRoleAssignModal(null);
      setStatusNotice({
        type: 'success',
        text: `Updated roles for ${roleAssignModal.name} → ${summary}.`,
      });
      onShowToast?.(`Updated roles for ${roleAssignModal.name} to ${summary}.`, 'success');
    } catch (err: any) {
      setStatusNotice({ type: 'error', text: err.message || 'Failed to update roles.' });
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleUpdateAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAdminModal) return;
    if (!editName.trim() || !editEmail.trim()) {
      setStatusNotice({ type: 'error', text: 'Name and email are required.' });
      return;
    }

    // Safety: Protect the last remaining Full Admin from losing Full Admin status
    const currentRoles = editAdminModal.adminRoles;
    if (currentRoles.includes('full') && !editRoles.includes('full') && fullAdminCount <= 1) {
      setStatusNotice({
        type: 'error',
        text: 'Action denied: At least one Full Admin must remain in the system.',
      });
      return;
    }

    setIsSavingAdmin(true);
    setStatusNotice(null);
    try {
      if (editAdminModal.kind === 'parentLogin') {
        await apiUpdateAccountLogin(editAdminModal.user.id, editAdminModal.login.id, {
          name: editName.trim(),
          email: editEmail.trim(),
          phoneNumber: editPhone.trim() || null,
          adminRoles: editRoles,
        });
      } else {
        await apiUpdateUser(editAdminModal.user.id, {
          name: editName.trim(),
          email: editEmail.trim(),
          phoneNumber: editPhone.trim() || undefined,
          isAdmin: editRoles.length > 0,
          adminRoles: editRoles,
          students: editAdminModal.user.students || [],
        });
      }
      await onReloadData?.();
      setEditAdminModal(null);
      setStatusNotice({ type: 'success', text: `Updated account details for ${editName.trim()}.` });
    } catch (err: any) {
      setStatusNotice({ type: 'error', text: err.message || 'Failed to update account.' });
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleOpenResetPassword = (entry: AdminAccountEntry) => {
    setResetPasswordModal(entry);
    const randomPass =
      Math.random().toString(36).substring(2, 6) +
      Math.random().toString(36).substring(2, 6).toUpperCase() +
      '!';
    setResetPassValue(randomPass);
    setResetMustChange(true);
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordModal) return;
    if (!resetPassValue.trim() || resetPassValue.trim().length < 6) {
      setStatusNotice({ type: 'error', text: 'Password must be at least 6 characters.' });
      return;
    }

    setIsSavingAdmin(true);
    setStatusNotice(null);
    try {
      if (resetPasswordModal.kind === 'parentLogin') {
        await apiUpdateAccountLogin(resetPasswordModal.user.id, resetPasswordModal.login.id, {
          newPassword: resetPassValue.trim(),
          requiresPasswordChange: resetMustChange,
        });
      } else {
        await apiUpdateUser(resetPasswordModal.user.id, {
          name: resetPasswordModal.user.name,
          email: resetPasswordModal.user.email,
          newPassword: resetPassValue.trim(),
          requiresPasswordChange: resetMustChange,
          students: resetPasswordModal.user.students || [],
        });
      }
      await onReloadData?.();
      setResetPasswordModal(null);
      setCredentialsNotice({
        name: resetPasswordModal.name,
        email: resetPasswordModal.email || '',
        tempPassword: resetPassValue.trim(),
        message: 'Password successfully updated.',
      });
      setStatusNotice({
        type: 'success',
        text: `Password updated for ${resetPasswordModal.name}.`,
      });
    } catch (err: any) {
      setStatusNotice({ type: 'error', text: err.message || 'Failed to reset password.' });
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const isCurrentSessionEntry = (entry: AdminAccountEntry) => {
    if (!activeUser) return false;
    if (entry.kind === 'parentLogin') {
      return activeUser.activeLoginId === entry.login.id;
    }
    return activeUser.id === entry.user.id && !activeUser.activeLoginId;
  };

  const handleDeleteAdminSubmit = async () => {
    if (!deleteConfirmUser) return;
    if (isCurrentSessionEntry(deleteConfirmUser)) {
      setStatusNotice({ type: 'error', text: 'Cannot delete your own currently signed-in account.' });
      setDeleteConfirmUser(null);
      return;
    }
    if (deleteConfirmUser.kind === 'primary' && activeUser?.id === deleteConfirmUser.user.id) {
      setStatusNotice({ type: 'error', text: 'Cannot delete the family account you are currently signed in with.' });
      setDeleteConfirmUser(null);
      return;
    }

    const removedFullAdmins =
      deleteConfirmUser.kind === 'parentLogin'
        ? deleteConfirmUser.adminRoles.includes('full')
          ? 1
          : 0
        : (deleteConfirmUser.adminRoles.includes('full') ? 1 : 0) +
          (deleteConfirmUser.user.logins || []).filter(
            l => l.loginType === 'parent' && isFullAdmin(l)
          ).length;

    if (removedFullAdmins > 0 && fullAdminCount - removedFullAdmins < 1) {
      setStatusNotice({
        type: 'error',
        text: 'Action denied: Cannot delete the last remaining Full Admin account.',
      });
      setDeleteConfirmUser(null);
      return;
    }

    setIsSavingAdmin(true);
    setStatusNotice(null);
    try {
      if (deleteConfirmUser.kind === 'parentLogin') {
        await apiDeleteAccountLogin(deleteConfirmUser.user.id, deleteConfirmUser.login.id);
      } else {
        await apiDeleteUser(deleteConfirmUser.user.id);
      }
      await onReloadData?.();
      setStatusNotice({
        type: 'success',
        text:
          deleteConfirmUser.kind === 'parentLogin'
            ? `Successfully removed parent login for ${deleteConfirmUser.name}.`
            : `Successfully deleted account for ${deleteConfirmUser.name}.`,
      });
      setDeleteConfirmUser(null);
    } catch (err: any) {
      setStatusNotice({ type: 'error', text: err.message || 'Failed to delete account.' });
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleExportAdminAccountsCsv = () => {
    exportCSV(
      `Admin_Roles_Accounts_${new Date().toISOString().slice(0, 10)}`,
      ['Name', 'Account Type', 'Email', 'Phone', 'Assigned Roles', 'Linked Students', 'Requires Password Change', 'Account Balance', 'Created Date'],
      displayedAdminAccounts.map(entry => [
        entry.name,
        entry.kind === 'parentLogin' ? `Parent Login (${entry.user.name})` : 'Primary Account',
        entry.email || 'N/A',
        entry.phoneNumber || 'N/A',
        getPrimaryRoleLabel(entry),
        String(entry.user.students?.length || 0),
        entry.requiresPasswordChange ? 'Yes' : 'No',
        formatCurrency(entry.user.balance),
        entry.createdAt ? new Date(entry.createdAt).toLocaleDateString() : 'N/A',
      ])
    );
  };

  const noticeTargetStats = useMemo(() => {
    let targets: User[] = [];
    if (emailTarget === 'negative') {
      targets = users.filter(
        u =>
          u.balance < 0 &&
          u.id !== 'system_master_account' &&
          (u.students || []).some(s => !s.isInactive)
      );
    } else if (emailTarget === 'gradYear') {
      targets = users.filter(u =>
        (u.students || []).some(s => !s.isInactive && String(s.graduationYear) === emailGradYear)
      );
    } else if (emailTarget === 'custom') {
      targets = users.filter(u => selectedCustomUserIds.includes(u.id));
    } else {
      targets = users.filter(
        u => u.id !== 'system_master_account' && (u.isAdmin || (u.students || []).some(s => !s.isInactive))
      );
    }

    let totalEmails = 0;
    let accountsWithEmail = 0;
    for (const u of targets) {
      const recipients = !includeStudentLogins
        ? getAccountEmailRecipients(u, { includeStudents: false })
        : emailTarget === 'gradYear'
        ? getAccountEmailRecipients(u, {
            includeStudents: true,
            studentIds: (u.students || [])
              .filter(s => !s.isInactive && String(s.graduationYear) === emailGradYear)
              .map(s => s.id),
          })
        : emailTarget === 'custom'
        ? getAccountEmailRecipients(u, { includeStudents: true })
        : getAccountEmailRecipients(u, { includeStudents: true, activeStudentsOnly: true });
      if (recipients.length > 0) {
        accountsWithEmail++;
        totalEmails += recipients.length;
      }
    }

    return {
      targets,
      totalAccounts: targets.length,
      accountsWithEmail,
      totalEmails,
    };
  }, [users, emailTarget, emailGradYear, selectedCustomUserIds, includeStudentLogins]);

  const noticeEmailAvailable = noticeTargetStats.totalEmails > 0;

  useEffect(() => {
    if (noticeChannel === 'both' && (!noticeEmailAvailable || !pushNoticesAvailable)) {
      if (pushNoticesAvailable) setNoticeChannel('push');
      else if (noticeEmailAvailable) setNoticeChannel('email');
    } else if (noticeChannel === 'email' && !noticeEmailAvailable && pushNoticesAvailable) {
      setNoticeChannel('push');
    } else if (noticeChannel === 'push' && !pushNoticesAvailable && noticeEmailAvailable) {
      setNoticeChannel('email');
    }
  }, [noticeChannel, noticeEmailAvailable, pushNoticesAvailable]);

  const handleSendEmailBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusNotice(null);
    if (!emailSubject.trim() || !emailBody.trim()) return;

    const { targets } = noticeTargetStats;
    if (targets.length === 0) {
      setStatusNotice({ type: 'error', text: 'No accounts match the selected criteria.' });
      return;
    }

    if (noticeChannel === 'email' && !noticeEmailAvailable) {
      setStatusNotice({
        type: 'error',
        text: 'No recipients with a valid email address match the selected criteria.',
      });
      return;
    }
    if (noticeChannel === 'push' && !pushNoticesAvailable) {
      setStatusNotice({
        type: 'error',
        text: 'Push notifications are currently disabled in Settings.',
      });
      return;
    }

    setIsSending(true);
    try {
      const items = targets.map(u => {
        const personalized = emailBody
          .replace(/\{balance\}/g, formatCurrency(u.balance))
          .replace(/\{treasurerName\}/g, siteSettings.treasurerName || 'Treasurer');
        const studentIds =
          includeStudentLogins && emailTarget === 'gradYear'
            ? (u.students || [])
                .filter(s => !s.isInactive && String(s.graduationYear) === emailGradYear)
                .map(s => s.id)
            : undefined;
        return {
          userId: u.id,
          subject: emailSubject.trim(),
          message: personalized,
          includeStudents: includeStudentLogins,
          studentIds,
        };
      });

      const res = await apiDispatchReminders({
        channel: noticeChannel,
        category: emailTarget === 'negative' ? 'financial' : 'general',
        actionView: emailTarget === 'negative' ? 'user' : 'notifications',
        items,
      });

      const isSimulatedOnly =
        res.channelUsed === 'email' && res.email.simulatedMode && res.push.recipientCount === 0;
      setStatusNotice({
        type: isSimulatedOnly ? 'info' : 'success',
        text: res.message,
      });
      onShowToast?.(res.message, isSimulatedOnly ? 'info' : 'success');

      if (res.email.queued > 0) {
        setQueuePollVersion(v => v + 1);
      }

      setEmailSubject('');
      setEmailBody('');
      setSelectedCustomUserIds([]);
    } catch (err: any) {
      setStatusNotice({ type: 'error', text: err.message || 'Failed to send notices.' });
      onShowToast?.(err.message || 'Failed to send notices.', 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleCancelQueuedEmails = async () => {
    setIsCancellingQueue(true);
    try {
      const res = await apiCancelPendingEmails();
      const st = await apiGetEmailQueueStatus();
      setEmailQueueStatus(st);
      setStatusNotice({ type: 'info', text: res.message });
      onShowToast?.(res.message, 'info');
    } catch (err: any) {
      onShowToast?.(err.message || 'Failed to cancel pending emails', 'error');
    } finally {
      setIsCancellingQueue(false);
    }
  };

  const handleExportAllTxs = () => {
    const headers = ['Tx ID', 'Date', 'User Name', 'Applied Student', 'Type', 'Amount', 'Description'];
    const data = transactions.map(t => {
      const u = users.find(user => user.id === t.userId);
      const st = u?.students?.find(s => s.id === t.studentId);
      return [
        t.id,
        t.date,
        u?.name || 'Unknown',
        st?.name || (t.userId === 'system_master_account' ? 'Master Account' : 'Specific Student'),
        t.type.toUpperCase(),
        formatCurrency(t.amount),
        t.description,
      ];
    });
    exportCSV('Complete_Transaction_History', headers, data);
  };

  const handleExportCloseout = (onlyNegative: boolean) => {
    const targets = onlyNegative ? unpaidSeniorRecords : seniorRecords;
    exportCSV(
      `Closeout_Class_${currentYear}_${onlyNegative ? 'Unpaid_Collections' : 'All_Seniors'}`,
      ['Student Name', 'Parent Name', 'Email', 'Phone', 'Graduation Year', 'Account Balance', 'Status'],
      targets.map(r => [
        r.studentName,
        r.parentName,
        r.email,
        r.phone || 'N/A',
        String(r.graduationYear),
        r.isUnpaid ? `-$${r.unpaidDebt.toFixed(2)}` : formatCurrency(r.studentBalance),
        r.isUnpaid ? 'Unpaid (Action Required)' : 'Settled',
      ])
    );
  };

  const handleDownloadSampleTransactionCsv = () => {
    const headers = [
      'Date',
      'Account',
      'Student',
      'Type',
      'Amount',
      'Category',
      'Description',
      'Entity',
    ];

    const nonMasterUsers = users.filter(u => u.id !== 'system_master_account');
    const userWithStudent = nonMasterUsers.find(u => u.students && u.students.length > 0) || nonMasterUsers[0];
    const secondUser = nonMasterUsers.find(u => u.id !== userWithStudent?.id) || userWithStudent;

    const todayStr = new Date().toISOString().slice(0, 10);
    const datePast3 = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const datePast7 = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);

    const email1 = userWithStudent?.email || 'parent@example.com';
    const student1 = userWithStudent?.students?.[0]?.name || 'Alex Moody';

    const email2 = secondUser?.email || 'family@example.com';
    const student2 = secondUser?.students?.[0]?.name || 'Jordan Smith';

    const sampleRows = [
      [
        todayStr,
        email1,
        student1,
        'Credit',
        '150.00',
        creditCategories[0] || 'Payment',
        'Fall Season Band Registration',
        userWithStudent?.name || siteSettings?.title || 'Band Booster Club',
      ],
      [
        datePast3,
        email1,
        student1,
        'Debit',
        '45.00',
        debitCategories[0] || 'Equipment',
        'Marching Shoes & Gloves',
        'Music Supply Co.',
      ],
      [
        datePast7,
        email2,
        student2,
        'Credit',
        '75.00',
        creditCategories[1] || 'Fundraising',
        'Cookie Dough Sales Credit',
        'Fundraiser Sponsor',
      ],
    ];

    exportCSV('sample_transactions_template', headers, sampleRows);
    setStatusNotice({
      type: 'success',
      text: 'Sample transaction CSV template downloaded successfully.',
    });
    if (onShowToast) {
      onShowToast('Downloaded sample transaction CSV template', 'success');
    }
  };

  const handleDownloadSampleAccountsCsv = () => {
    const headers = ['name', 'email', 'phone', 'studentName', 'graduationYear', 'schoolLevel'];
    const sampleRows = [
      ['John Smith', 'john.smith@example.com', '(555) 234-5678', 'Emily Smith', String(new Date().getFullYear() + 2), 'High School'],
      ['Sarah Jenkins', 'sarah.j@example.com', '(555) 876-5432', 'Marcus Jenkins', String(new Date().getFullYear() + 1), 'High School'],
      ['Carlos Rodriguez', '', '(555) 345-6789', 'Sofia Rodriguez', String(new Date().getFullYear() + 3), 'High School'],
    ];
    exportCSV('sample_accounts_template', headers, sampleRows);
    setStatusNotice({
      type: 'success',
      text: 'Sample accounts CSV template downloaded successfully (email is optional).',
    });
    if (onShowToast) {
      onShowToast('Downloaded sample accounts CSV template', 'success');
    }
  };

  const handleCsvUsersUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async event => {
      try {
        const text = event.target?.result as string;
        const { headers, rows } = parseCSV(text);
        if (headers.length === 0 || rows.length === 0) {
          throw new Error('CSV file is empty or missing headers');
        }

        const lowerHeaders = headers.map(h => h.toLowerCase().trim());
        const getIdx = (patterns: RegExp[]) => {
          for (const p of patterns) {
            const idx = lowerHeaders.findIndex(h => p.test(h));
            if (idx !== -1) return idx;
          }
          return -1;
        };

        const nameIdx = getIdx([/^name$/i, /^parent$/i, /parent.*name/i, /account.*name/i, /^guardian/i, /^family/i]);
        const emailIdx = getIdx([/^email$/i, /parent.*email/i, /account.*email/i, /email.*address/i]);
        const phoneIdx = getIdx([/^phone$/i, /phone.*number/i, /^cell/i, /^mobile/i]);
        const studentIdx = getIdx([/^student$/i, /student.*name/i, /^child$/i, /^pupil/i]);
        const gradIdx = getIdx([/grad.*year/i, /^class$/i, /graduation/i]);
        const sectionIdx = getIdx([/^section$/i, /^instrument/i, /^part/i]);
        const levelIdx = getIdx([/^level$/i, /school.*level/i]);

        const usersMap: Record<string, any> = {};
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const rawName = nameIdx !== -1 ? row[nameIdx] : '';
          const rawEmail = emailIdx !== -1 ? row[emailIdx] : '';
          const rawPhone = phoneIdx !== -1 ? row[phoneIdx] : '';
          const rawStudent = studentIdx !== -1 ? row[studentIdx] : '';
          const rawGrad = gradIdx !== -1 ? row[gradIdx] : '';
          const rawSection = sectionIdx !== -1 ? row[sectionIdx] : '';
          const rawLevel = levelIdx !== -1 ? row[levelIdx] : '';

          const email = (rawEmail || '').toLowerCase().trim();
          const name = (rawName || (rawStudent ? `${rawStudent} Family` : '')).trim();

          if (name) {
            // Group by email if present; if no email, group by family name or unique key
            const groupKey = email ? `email_${email}` : `name_${name.toLowerCase()}`;
            if (!usersMap[groupKey]) {
              usersMap[groupKey] = {
                name,
                email: email || undefined,
                phoneNumber: rawPhone || '',
                isAdmin: false,
                students: [],
              };
            }
            if (rawStudent && rawStudent.trim()) {
              usersMap[groupKey].students.push({
                name: rawStudent.trim(),
                graduationYear: parseInt(rawGrad) || null,
                section: rawSection || '',
                schoolLevel: getStudentSchoolLevel(rawGrad, undefined, siteSettings?.schoolYearStart),
              });
            }
          }
        }

        const accounts = Object.values(usersMap);
        if (accounts.length === 0) {
          throw new Error('No valid accounts found in CSV. Please ensure columns include account name or student name.');
        }

        await onImportUsers(accounts);
        setStatusNotice({ type: 'success', text: `Successfully parsed and processed ${accounts.length} accounts from CSV.` });
      } catch (err: any) {
        setStatusNotice({ type: 'error', text: 'Failed to parse CSV: ' + err.message });
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {statusNotice && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between animate-in fade-in ${
            statusNotice.type === 'error'
              ? 'bg-rose-50 text-rose-700 border-rose-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button
            onClick={() => setStatusNotice(null)}
            className="p-1 hover:opacity-70 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Wrench className="w-6 h-6 text-slate-600" />
            <span>Administrative Tools & Operations</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Bulk messaging, data import/export, cohort closeouts, and category management
          </p>
        </div>

        <div className="bg-slate-200/60 p-1 rounded-xl flex flex-wrap gap-1">
          <button
            onClick={() => setActiveTab('email')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'email'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Communication
          </button>
          <button
            onClick={() => setActiveTab('data')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'data'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Data & Closeout
          </button>
          <button
            onClick={() => setActiveTab('reconcile')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'reconcile'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <Scale className="w-3.5 h-3.5 text-blue-600" />
            <span>Reconcile Balances</span>
          </button>
          <button
            onClick={() => setActiveTab('categories')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === 'categories'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            Categories
          </button>
          {userCanManageRoles && (
            <button
              onClick={() => setActiveTab('admins')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'admins'
                  ? 'bg-white text-slate-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              <Shield className="w-3.5 h-3.5 text-amber-600" />
              <span>Admin Roles</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-2xs font-bold ${
                  activeTab === 'admins' ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {allAdminAccounts.length}
              </span>
            </button>
          )}
          <button
            onClick={() => setActiveTab('inactiveStudents')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'inactiveStudents'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-800'
            }`}
          >
            <UserX className="w-3.5 h-3.5 text-rose-600" />
            <span>Inactive Students</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-2xs font-bold ${
                activeTab === 'inactiveStudents' ? 'bg-rose-100 text-rose-800' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {inactiveStudents.length}
            </span>
          </button>
        </div>
      </div>

      {/* Tab: Reconcile Balances */}
      {activeTab === 'reconcile' && (
        <BalanceReconciliation
          users={users}
          transactions={transactions}
          activeUser={activeUser}
          onNavigateToUser={onNavigateToUser}
          onReloadData={onReloadData}
          onShowToast={onShowToast}
        />
      )}

      {/* Tab: Email */}
      {activeTab === 'email' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in">
          {/* Send Email Form */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Send className="w-5 h-5 text-blue-600" />
                <h3 className="text-base font-bold text-slate-800">Dispatch Notices & Reminders</h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Send targeted announcements or customized balance reminders by email, push notification, or both.
              </p>

              <form onSubmit={handleSendEmailBatch} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Target Recipients
                  </label>
                  <select
                    value={emailTarget}
                    onChange={e => setEmailTarget(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white mb-2"
                  >
                    <option value="negative">Accounts with Negative Balances (Owed)</option>
                    <option value="gradYear">By Graduation Year Cohort</option>
                    <option value="custom">Select Specific Families</option>
                    <option value="all">All Enrolled Accounts</option>
                  </select>

                  {emailTarget === 'gradYear' && (
                    <input
                      type="number"
                      placeholder="Graduation Year (e.g. 2026)"
                      value={emailGradYear}
                      onChange={e => setEmailGradYear(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                    />
                  )}

                  {emailTarget === 'custom' && (
                    <MultiSearchableSelect
                      options={users
                        .filter(u => u.id !== 'system_master_account')
                        .map(u => ({
                          value: u.id,
                          label: u.name,
                          dropdownLabel: u.email ? `${u.name} (${u.email})` : `${u.name} (No email)`,
                        }))}
                      values={selectedCustomUserIds}
                      onChange={setSelectedCustomUserIds}
                      placeholder="Search accounts..."
                    />
                  )}

                  <label className="mt-2.5 flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeStudentLogins}
                      onChange={e => setIncludeStudentLogins(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span>
                      Include student logins (sends to all parents and student logins on matching accounts)
                    </span>
                  </label>
                </div>

                <ReminderChannelSelector
                  value={noticeChannel}
                  onChange={setNoticeChannel}
                  emailAvailable={noticeEmailAvailable}
                  pushAvailable={pushNoticesAvailable}
                  smtpConfigured={smtpNoticesConfigured}
                  emailSummary={
                    noticeEmailAvailable
                      ? `${noticeTargetStats.totalEmails} email${noticeTargetStats.totalEmails === 1 ? '' : 's'}`
                      : undefined
                  }
                  pushSummary={
                    pushNoticesAvailable
                      ? `${noticeTargetStats.totalAccounts} account${noticeTargetStats.totalAccounts === 1 ? '' : 's'}`
                      : undefined
                  }
                />

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject / Notification Title
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={emailSubject}
                    onChange={e => setEmailSubject(e.target.value)}
                    placeholder="e.g. Important Ledger Balance Notice"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Message</label>
                  <textarea
                    required
                    rows={6}
                    value={emailBody}
                    onChange={e => setEmailBody(e.target.value)}
                    placeholder="Enter message body... Supports {name}, {balance}, {treasurerName}"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none font-sans"
                  ></textarea>
                </div>

                <button
                  type="submit"
                  disabled={
                    isSending ||
                    noticeTargetStats.totalAccounts === 0 ||
                    (!noticeEmailAvailable && !pushNoticesAvailable)
                  }
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSending ? 'Sending Notices...' : 'Send Notices'}</span>
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  {noticeChannel === 'push'
                    ? 'Push alerts are delivered immediately and saved to each recipient’s inbox.'
                    : 'Emails are automatically queued and paced below 25 emails/minute.'}
                </p>

                {emailQueueStatus && (emailQueueStatus.queuedCount > 0 || emailQueueStatus.sendingCount > 0) && (
                  <div className="mt-2 p-3 rounded-xl bg-blue-50/70 border border-blue-100 flex items-center justify-between gap-3 text-xs">
                    <div className="text-blue-800">
                      <span className="font-semibold">
                        Sending queued emails: {emailQueueStatus.queuedCount + emailQueueStatus.sendingCount} remaining
                      </span>
                      {emailQueueStatus.estimatedSecondsRemaining > 0 && (
                        <span className="text-blue-600 ml-1.5">
                          (est.{' '}
                          {emailQueueStatus.estimatedSecondsRemaining >= 60
                            ? `${Math.ceil(emailQueueStatus.estimatedSecondsRemaining / 60)} min`
                            : `${emailQueueStatus.estimatedSecondsRemaining}s`}
                          )
                        </span>
                      )}
                    </div>
                    {emailQueueStatus.queuedCount > 0 && (
                      <button
                        type="button"
                        disabled={isCancellingQueue}
                        onClick={handleCancelQueuedEmails}
                        className="px-2.5 py-1 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-700 font-medium text-[11px] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {isCancellingQueue ? 'Cancelling...' : 'Cancel Pending'}
                      </button>
                    )}
                  </div>
                )}
              </form>
            </div>
          </div>

          {/* Template Configuration */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <MessageSquare className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-bold text-slate-800">Default Reminder Template</h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                The standard message populated when clicking "Email Balance" or reminding individual accounts.
              </p>

              <div className="space-y-3">
                <textarea
                  rows={8}
                  value={template}
                  onChange={e => setTemplate(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-200 text-xs outline-none font-mono bg-slate-50/70"
                ></textarea>

                <div className="p-3 bg-indigo-50/70 rounded-xl border border-indigo-100 text-xs text-indigo-900 leading-relaxed">
                  <span className="font-bold">Available Dynamic Variables:</span>
                  <ul className="list-disc list-inside mt-1 space-y-0.5 text-[11px] text-indigo-700">
                    <li><code className="bg-white px-1 py-0.5 rounded font-bold">{"{name}"}</code>: Parent / Account Name</li>
                    <li><code className="bg-white px-1 py-0.5 rounded font-bold">{"{balance}"}</code>: Current formatted balance (e.g. -$45.00)</li>
                    <li><code className="bg-white px-1 py-0.5 rounded font-bold">{"{treasurerName}"}</code>: System Treasurer Name</li>
                  </ul>
                </div>
              </div>
            </div>

            <button
              onClick={() => onSaveTemplate(template)}
              className="w-full mt-4 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition-colors shadow-sm"
            >
              Save Template Changes
            </button>
          </div>

          {/* Asset Reminder Template Configuration */}
          {userCanManageAssets && siteSettings.assetManagementEnabled !== false && (
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between lg:col-span-2">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Package className="w-5 h-5 text-amber-600" />
                  <h3 className="text-base font-bold text-slate-800">Asset Return Reminder Template</h3>
                </div>
                <p className="text-xs text-slate-500 mb-4">
                  The default email populated when sending individual or bulk asset return reminders from Asset Management.
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Default Subject Line
                    </label>
                    <input
                      type="text"
                      value={assetReminderSubject}
                      onChange={e => setAssetReminderSubject(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Default Message Body
                    </label>
                    <textarea
                      rows={7}
                      value={assetReminderTemplate}
                      onChange={e => setAssetReminderTemplate(e.target.value)}
                      className="w-full px-3.5 py-3 rounded-xl border border-slate-200 text-xs outline-none font-mono bg-slate-50/70 focus:border-amber-500"
                    ></textarea>
                  </div>

                  <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-100 text-xs text-amber-950 leading-relaxed">
                    <span className="font-bold">Available Dynamic Variables:</span>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {ASSET_REMINDER_VARIABLES.map(v => (
                        <button
                          key={v.token}
                          type="button"
                          onClick={() =>
                            setAssetReminderTemplate(prev => `${prev}${v.token}`)
                          }
                          title={v.label}
                          className="bg-white px-1.5 py-0.5 rounded border border-amber-200 hover:bg-amber-100 font-mono text-[11px] font-bold text-amber-900 cursor-pointer"
                        >
                          {v.token}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={isSavingAssetTemplate}
                onClick={handleSaveAssetReminderTemplate}
                className="w-full mt-4 py-2.5 px-4 bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white rounded-xl text-xs font-semibold transition-colors shadow-sm cursor-pointer"
              >
                {isSavingAssetTemplate ? 'Saving...' : 'Save Asset Reminder Template'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab: Data & Closeout */}
      {activeTab === 'data' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Top Cards: Exports, Imports & Management */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {/* 1. Import Transactions CSV Card */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                  <h3 className="text-base font-bold text-slate-800">Import from CSV</h3>
                </div>
                <p className="text-xs text-slate-500 mb-4">
                  Parse an uploaded CSV file, map columns to the Transaction structure, and batch process into student accounts.
                </p>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowTxImportModal(true)}
                  className="w-full py-2.5 px-4 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Import from CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSampleTransactionCsv}
                  className="w-full py-2 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                  title="Download a properly formatted template with header rows matching the expected transaction schema"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Download Sample CSV</span>
                </button>
              </div>
            </div>

            {/* 2. Export Full DB */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Database className="w-5 h-5 text-indigo-600" />
                  <h3 className="text-base font-bold text-slate-800">Export All Data</h3>
                </div>
                <p className="text-xs text-slate-500 mb-4">
                  Download complete, unfiltered transaction records for external Excel audits.
                </p>
              </div>
              <button
                onClick={handleExportAllTxs}
                className="w-full py-2.5 px-4 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Export Transaction CSV</span>
              </button>
            </div>

            {/* 3. Import Users CSV */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Upload className="w-5 h-5 text-blue-600" />
                  <h3 className="text-base font-bold text-slate-800">Import Accounts CSV</h3>
                </div>
                <p className="text-xs text-slate-500 mb-4">
                  Bulk register families and students. Requires columns: <code>name</code>, <code>email</code>, <code>studentName</code>.
                </p>
              </div>
              <div className="space-y-2">
                <label className="w-full py-2.5 px-4 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Upload Accounts CSV</span>
                  <input type="file" accept=".csv" onChange={handleCsvUsersUpload} className="hidden" />
                </label>
                <button
                  type="button"
                  onClick={handleDownloadSampleAccountsCsv}
                  className="w-full py-2 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                  title="Download a formatted template CSV for importing accounts"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Sample Accounts Template</span>
                </button>
              </div>
            </div>

            {/* 4. Manage Admin Accounts Quick Access Card */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Shield className="w-5 h-5 text-amber-600" />
                  <h3 className="text-base font-bold text-slate-800">Manage Admin Accounts</h3>
                </div>
                <p className="text-xs text-slate-500 mb-4">
                  Management interface for administrative personnel and accounts with no linked students ({noStudentAccounts.length} account{noStudentAccounts.length === 1 ? '' : 's'}).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('admins')}
                className="w-full py-2.5 px-4 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                <span>Manage Admins ({noStudentAccounts.length})</span>
              </button>
            </div>

            {/* 5. Inactive Students Quick Access Card */}
            <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <UserX className="w-5 h-5 text-rose-600" />
                  <h3 className="text-base font-bold text-slate-800">Inactive Students</h3>
                </div>
                <p className="text-xs text-slate-500 mb-4">
                  Archive of students who have left the program ({inactiveStudents.length} student{inactiveStudents.length === 1 ? '' : 's'}). Excluded from dues & batch tools.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('inactiveStudents')}
                className="w-full py-2.5 px-4 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <UserX className="w-4 h-4" />
                <span>View Inactive Students ({inactiveStudents.length})</span>
              </button>
            </div>
          </div>

          {/* Senior Cohort Closeout (Full Width) */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex flex-col justify-between lg:col-span-3">
            <div>
              {/* Header and Badges */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-100">
                    <Archive className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                        <span>Senior Cohort Closeout (Class of {currentYear})</span>
                      </h3>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 bg-rose-100 text-rose-800 rounded-full border border-rose-200">
                        {schoolYearInfo.schoolYearLabel} School Year
                      </span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Audit graduating seniors, pursue collections on unpaid accounts, write off uncollectible debt, and archive settled accounts.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-xs">
                    <span className="font-semibold text-slate-600">Cohort:</span>
                    <select
                      value={selectedSeniorGradYear}
                      onChange={e => setSelectedSeniorGradYear(e.target.value)}
                      className="bg-transparent font-bold text-rose-700 outline-none cursor-pointer"
                    >
                      {seniorCohortOptions.map(yr => (
                        <option key={yr} value={yr}>
                          Class of {yr} {yr === schoolYearInfo.seniorGradYear ? `(Active ${schoolYearInfo.schoolYearLabel})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <span className="text-xs font-semibold px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg">
                    Total: {seniorRecords.length} Senior{seniorRecords.length === 1 ? '' : 's'}
                  </span>
                  <span className="text-xs font-semibold px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg border border-emerald-100 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Settled: {settledSeniorRecords.length}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-lg border flex items-center gap-1 ${
                      unpaidSeniorRecords.length > 0
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    Unpaid: {unpaidSeniorRecords.length} account{unpaidSeniorRecords.length === 1 ? '' : 's'} (
                    {formatCurrency(totalUnpaidSeniorDebt)} owed)
                  </span>
                </div>
              </div>

              {/* View Switcher, Search, and Batch Selection Toolbar */}
              <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 p-3 rounded-xl border border-slate-200/80">
                {/* View Switcher Tabs */}
                <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setSeniorViewFilter('unpaid')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                      seniorViewFilter === 'unpaid'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span>Unpaid Accounts</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-2xs font-bold ${
                        seniorViewFilter === 'unpaid' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {unpaidSeniorRecords.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSeniorViewFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                      seniorViewFilter === 'all'
                        ? 'bg-slate-800 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span>All Seniors</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-2xs font-bold ${
                        seniorViewFilter === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {seniorRecords.length}
                    </span>
                  </button>
                </div>

                {/* Batch Selection (when in unpaid tab with unpaid records) */}
                {seniorViewFilter === 'unpaid' && unpaidSeniorRecords.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAllSeniors}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-blue-600" /> Select All ({unpaidSeniorRecords.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllSeniors}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 text-slate-400" /> Deselect
                    </button>
                    {selectedSeniorWriteOffIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setBatchWriteOffModalOpen(true)}
                        className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        Write-Off Selected ({selectedSeniorWriteOffIds.length})
                      </button>
                    )}
                  </div>
                )}

                {/* Search Bar */}
                <div className="w-full sm:w-64">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Filter student or parent..."
                      value={seniorSearchQuery}
                      onChange={e => setSeniorSearchQuery(e.target.value)}
                      className="w-full text-xs pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-rose-500"
                    />
                  </div>
                </div>
              </div>

              {/* Explanatory Collections Callout in Unpaid Mode */}
              {seniorViewFilter === 'unpaid' && unpaidSeniorRecords.length > 0 && (
                <div className="mb-3 p-3 bg-amber-50/80 border border-amber-200/90 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Collections & Closeout Workflow:</span> Click any{' '}
                    <span className="font-bold text-blue-700 underline">Student Name</span> or the{' '}
                    <span className="font-semibold text-blue-700">Dashboard</span> button to open their account dashboard to pursue collections (dispatch email statements, view phone/contact details, or record collected payments). If a debt cannot be collected, click{' '}
                    <span className="font-bold text-amber-800">Write-Off</span> to forgive the balance and settle the account before year-end archival.
                  </div>
                </div>
              )}

              {/* Records List / Table */}
              {displayedSeniorRecords.length === 0 ? (
                seniorViewFilter === 'unpaid' ? (
                  <div className="p-8 text-center bg-emerald-50/50 border border-emerald-100 rounded-xl my-3">
                    <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto mb-2" />
                    <p className="text-sm font-bold text-emerald-800">All Senior Accounts Are Settled!</p>
                    <p className="text-xs text-emerald-600 max-w-md mx-auto mt-1">
                      There are currently zero unpaid graduating accounts in the Class of {currentYear}. All accounts hold a $0.00 or credit balance and are ready for closeout archiving.
                    </p>
                  </div>
                ) : (
                  <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl my-3">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">No Seniors Found</p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                      {seniorSearchQuery
                        ? 'No graduating seniors matched your search filter.'
                        : `No student accounts are currently registered with graduation year ${currentYear}.`}
                    </p>
                  </div>
                )
              ) : (
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl bg-white shadow-inner divide-y divide-slate-100 mb-4">
                  <div className="bg-slate-50/90 px-4 py-2 sticky top-0 z-10 flex items-center justify-between text-2xs font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <div className="flex items-center gap-3">
                      {seniorViewFilter === 'unpaid' && <span className="w-5 text-center">✓</span>}
                      <span>Student (Click for Collections)</span>
                    </div>
                    <div className="flex items-center gap-6">
                      <span className="hidden sm:inline">Parent / Account</span>
                      <span>Balance</span>
                      <span className="text-right w-44">Actions</span>
                    </div>
                  </div>

                  {displayedSeniorRecords.map(record => {
                    const isChecked = selectedSeniorWriteOffIds.includes(record.studentId);
                    return (
                      <div
                        key={record.id}
                        className={`flex items-center justify-between px-4 py-2.5 text-xs transition-colors ${
                          record.isUnpaid ? 'hover:bg-rose-50/30' : 'hover:bg-slate-50'
                        } ${isChecked ? 'bg-amber-50/40' : ''}`}
                      >
                        {/* Left: Checkbox (if unpaid) & Student Link */}
                        <div className="flex items-center gap-3 min-w-0 pr-3">
                          {seniorViewFilter === 'unpaid' && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleSeniorSelect(record.studentId)}
                              className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer shrink-0"
                            />
                          )}

                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onNavigateToUser?.(record.userId)}
                              className="group flex items-center gap-1.5 text-left cursor-pointer"
                              title={`Go to ${record.studentName}'s dashboard to pursue collections`}
                            >
                              <span className="font-bold text-slate-800 group-hover:text-blue-600 group-hover:underline truncate">
                                {record.studentName}
                              </span>
                              <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 shrink-0" />
                            </button>
                            <div className="flex items-center gap-2 mt-0.5 text-2xs text-slate-400">
                              <span className="sm:hidden font-medium text-slate-600">
                                {record.parentName}
                              </span>
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded text-2xs font-medium bg-slate-100 text-slate-600">
                                Class of {record.graduationYear}
                              </span>
                              {record.phone && (
                                <span className="hidden md:inline font-mono text-slate-500">
                                  {record.phone}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Middle & Right: Parent, Balance, Action Buttons */}
                        <div className="flex items-center gap-4 shrink-0 text-right">
                          <div className="hidden sm:block text-left">
                            <span className="font-medium text-slate-700 block truncate max-w-44">
                              {record.parentName}
                            </span>
                            <span className="text-2xs text-slate-400 block truncate max-w-44">
                              {record.email}
                            </span>
                          </div>

                          <div className="text-right min-w-24">
                            <span
                              className={`font-bold block ${
                                record.isUnpaid ? 'text-rose-600 text-sm' : 'text-emerald-600'
                              }`}
                            >
                              {record.isUnpaid
                                ? `-${formatCurrency(record.unpaidDebt)}`
                                : formatCurrency(record.studentBalance)}
                            </span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.2 rounded text-2xs font-semibold ${
                                record.isUnpaid
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              }`}
                            >
                              {record.isUnpaid ? 'Unpaid Debt' : 'Settled'}
                            </span>
                          </div>

                          {/* Quick Actions */}
                          <div className="flex items-center gap-1.5 w-44 justify-end">
                            {/* Student Dashboard (Pursue Collections) */}
                            <button
                              type="button"
                              onClick={() => onNavigateToUser?.(record.userId)}
                              className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-2xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                              title="Go to Student Dashboard to pursue collections"
                            >
                              <Users className="w-3 h-3" />
                              <span>Dashboard</span>
                            </button>

                            {/* Write-Off Option */}
                            {record.isUnpaid ? (
                              <button
                                type="button"
                                onClick={() => handleOpenWriteOffModal(record)}
                                className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-2xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                                title="Write-off balance to settle account"
                              >
                                <DollarSign className="w-3 h-3" />
                                <span>Write-Off</span>
                              </button>
                            ) : (
                              <span className="text-2xs text-emerald-600 font-semibold px-2 py-1 bg-emerald-50 rounded-lg border border-emerald-100">
                                Settled
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Actions Toolbar */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportCloseout(false)}
                  className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> CSV All Seniors
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCloseout(true)}
                  className="py-2 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 border border-amber-200 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> CSV Unpaid Collections ({unpaidSeniorRecords.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {seniorViewFilter === 'unpaid' && selectedSeniorWriteOffIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBatchWriteOffModalOpen(true)}
                    className="py-2 px-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors shadow-2xs cursor-pointer"
                  >
                    <DollarSign className="w-3.5 h-3.5" /> Batch Write-Off ({selectedSeniorWriteOffIds.length})
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onCloseoutSeniorClass(true, currentYear)}
                  className="py-2 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border border-rose-200 transition-colors cursor-pointer"
                  title={`Archive Class of ${currentYear} senior accounts that have $0.00 or positive balances`}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Archive Settled Accounts ({settledSeniorRecords.length})
                </button>
              </div>
            </div>
          </div>

          {/* Database Backup & Recovery (Full Admin Only) */}
          {userCanManageSettings && (
            <div className="lg:col-span-3">
              <BackupRestoreManager
                onReloadData={onReloadData}
                onShowToast={onShowToast}
                activeUser={activeUser}
              />
            </div>
          )}
        </div>
      )}

      {/* Tab: Categories */}
      {activeTab === 'categories' && (
        <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 animate-in fade-in">
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-800">
              {siteSettings.masterAccountName || 'Master Ledger'} Category Management
            </h3>
            <p className="text-xs text-slate-500">
              Customize allowable credit and debit categories. Deleted categories cleanly reassign associated entries to "Uncategorized".
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Credit Categories */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100 inline-block">
                Credit Categories (Revenue & Inflows)
              </h4>
              <ul className="space-y-1.5 max-h-56 overflow-y-auto border border-slate-100 rounded-xl p-2.5 bg-slate-50/50">
                {creditCategories.map(c => (
                  <li
                    key={c}
                    className="flex justify-between items-center bg-white px-3.5 py-2 rounded-lg border border-slate-200 text-xs shadow-sm"
                  >
                    <span className="font-medium text-slate-800">{c}</span>
                    {c !== 'Fees' && (
                      <button
                        onClick={() => onDeleteCategory(c)}
                        className="text-slate-400 hover:text-rose-600 p-1"
                        title="Delete category"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (newCreditCat.trim()) {
                    onAddCategory(newCreditCat.trim(), 'credit');
                    setNewCreditCat('');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  placeholder="New Credit Category"
                  value={newCreditCat}
                  onChange={e => setNewCreditCat(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700"
                >
                  <Plus className="w-4 h-4 inline" /> Add
                </button>
              </form>
            </div>

            {/* Debit Categories */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-rose-700 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-100 inline-block">
                Debit Categories (Expenses & Outflows)
              </h4>
              <ul className="space-y-1.5 max-h-56 overflow-y-auto border border-slate-100 rounded-xl p-2.5 bg-slate-50/50">
                {debitCategories.map(c => (
                  <li
                    key={c}
                    className="flex justify-between items-center bg-white px-3.5 py-2 rounded-lg border border-slate-200 text-xs shadow-sm"
                  >
                    <span className="font-medium text-slate-800">{c}</span>
                    <button
                      onClick={() => onDeleteCategory(c)}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      title="Delete category"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (newDebitCat.trim()) {
                    onAddCategory(newDebitCat.trim(), 'debit');
                    setNewDebitCat('');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  placeholder="New Debit Category"
                  value={newDebitCat}
                  onChange={e => setNewDebitCat(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-semibold hover:bg-rose-700"
                >
                  <Plus className="w-4 h-4 inline" /> Add
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Admin Roles & Accounts Management (Full Admin Exclusive) */}
      {activeTab === 'admins' && userCanManageRoles && (
        <div className="space-y-6 animate-in fade-in">
          {/* Header Card with Metrics and Actions */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-amber-50 text-amber-700 rounded-2xl border border-amber-100">
                  <Shield className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                    <span>Admin Roles & Access Control</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Assign or revoke Full Admin, Financial Admin, and Asset Admin roles for staff or parent accounts.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleExportAdminAccountsCsv}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCreateAdminModalOpen(true)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Admin Account</span>
                </button>
              </div>
            </div>

            {/* Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-3 border-t border-slate-100">
              <div className="bg-amber-50/70 p-3 rounded-xl border border-amber-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-amber-600 block mb-0.5">
                  Full Admins
                </span>
                <span className="text-xl font-extrabold text-amber-800 tabular-nums">{fullAdminCount}</span>
                <span className="text-2xs text-amber-700 block">All Access</span>
              </div>
              <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-emerald-600 block mb-0.5">
                  Financial
                </span>
                <span className="text-xl font-extrabold text-emerald-800 tabular-nums">{financialAdminCount}</span>
                <span className="text-2xs text-emerald-700 block">Ledgers & Reports</span>
              </div>
              <div className="bg-indigo-50/70 p-3 rounded-xl border border-indigo-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-indigo-600 block mb-0.5">
                  Assets
                </span>
                <span className="text-xl font-extrabold text-indigo-800 tabular-nums">{assetAdminCount}</span>
                <span className="text-2xs text-indigo-700 block">Inventory</span>
              </div>
              <div className="bg-violet-50/70 p-3 rounded-xl border border-violet-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-violet-600 block mb-0.5">
                  Events
                </span>
                <span className="text-xl font-extrabold text-violet-800 tabular-nums">{eventAdminCount}</span>
                <span className="text-2xs text-violet-700 block">Calendar</span>
              </div>
              <div className="bg-teal-50/70 p-3 rounded-xl border border-teal-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-teal-600 block mb-0.5">
                  Volunteers
                </span>
                <span className="text-xl font-extrabold text-teal-800 tabular-nums">{volunteerAdminCount}</span>
                <span className="text-2xs text-teal-700 block">Shifts & Rosters</span>
              </div>
              <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-rose-600 block mb-0.5">
                  Fundraising
                </span>
                <span className="text-xl font-extrabold text-rose-800 tabular-nums">{fundraisingAdminCount}</span>
                <span className="text-2xs text-rose-700 block">Campaigns</span>
              </div>
              <div className="bg-sky-50/70 p-3 rounded-xl border border-sky-100">
                <span className="text-2xs font-bold uppercase tracking-wider text-sky-600 block mb-0.5">
                  Documents
                </span>
                <span className="text-xl font-extrabold text-sky-800 tabular-nums">{documentAdminCount}</span>
                <span className="text-2xs text-sky-700 block">Files & Links</span>
              </div>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {/* Scope Switcher */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl flex-wrap">
                <button
                  type="button"
                  onClick={() => setAdminScopeFilter('allAdmins')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    adminScopeFilter === 'allAdmins'
                      ? 'bg-white text-slate-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Admins ({allAdminAccounts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAdminScopeFilter('noStudents')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    adminScopeFilter === 'noStudents'
                      ? 'bg-white text-slate-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  No Linked Students ({noStudentAccounts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAdminScopeFilter('allUsers')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    adminScopeFilter === 'allUsers'
                      ? 'bg-white text-slate-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Users ({allManageableUsers.length})
                </button>
              </div>

              {/* Role filter */}
              <select
                value={adminRoleFilter}
                onChange={e => setAdminRoleFilter(e.target.value as any)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">All Roles</option>
                <option value="anyAdmin">Any Admin Role</option>
                <option value="full">Full Admin</option>
                <option value="financial">Financial Admin</option>
                <option value="asset">Asset Admin</option>
                <option value="event">Event Manager</option>
                <option value="volunteer">Volunteer Manager</option>
                <option value="fundraising">Fundraising Manager</option>
                <option value="document">Document Manager</option>
                <option value="standard">Standard User</option>
              </select>
            </div>

            {/* Search */}
            <div className="w-full sm:w-64">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter by name, email, or role..."
                  value={adminSearchQuery}
                  onChange={e => setAdminSearchQuery(e.target.value)}
                  className="w-full text-xs pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Accounts List Table */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
            {displayedAdminAccounts.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
                  <Shield className="w-6 h-6" />
                </div>
                <h4 className="text-base font-bold text-slate-700">No Matching Accounts Found</h4>
                <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                  {adminSearchQuery || adminRoleFilter !== 'all'
                    ? 'No accounts matched your current search or role filter.'
                    : 'No accounts in this view yet. Switch to "All Users" to grant roles to an existing account, or create a new admin account.'}
                </p>
                <button
                  type="button"
                  onClick={() => setCreateAdminModalOpen(true)}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add New Admin Account
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-2xs uppercase tracking-wider text-slate-500 font-bold">
                      <th className="py-3 px-4">Account / Personnel</th>
                      <th className="py-3 px-4">Assigned Admin Roles</th>
                      <th className="py-3 px-4">Linked Students</th>
                      <th className="py-3 px-4">Security Status</th>
                      <th className="py-3 px-4">Contact</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedAdminAccounts.map(entry => {
                      const isCurrentUser =
                        isCurrentSessionEntry(entry) ||
                        (entry.kind === 'primary' && activeUser?.id === entry.user.id);
                      const studentCount = entry.user.students?.length || 0;
                      const userRoles = entry.adminRoles;
                      return (
                        <tr key={entry.key} className="hover:bg-slate-50/60 transition-colors">
                          {/* Name & Email */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 font-bold flex items-center justify-center shrink-0 border border-slate-200 uppercase">
                                {entry.name ? entry.name.slice(0, 2) : 'AD'}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-slate-800">{entry.name}</span>
                                  {entry.kind === 'parentLogin' && (
                                    <span className="px-1.5 py-0.2 rounded text-2xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                      Parent Login
                                    </span>
                                  )}
                                  {isCurrentSessionEntry(entry) && (
                                    <span className="px-1.5 py-0.2 rounded text-2xs font-bold bg-blue-100 text-blue-700 border border-blue-200">
                                      You
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-slate-400 text-2xs font-mono">
                                    {entry.email || 'No email (login inactive)'}
                                  </span>
                                  {entry.kind === 'parentLogin' && (
                                    <span className="text-slate-400 text-2xs">
                                      &bull; Family: {entry.user.name}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Granular Role Badges & Assign Roles Trigger */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <AdminRoleBadges roles={userRoles} />
                              <button
                                type="button"
                                onClick={() => handleOpenAssignRoles(entry)}
                                className="text-2xs font-semibold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                                title="Assign or revoke admin roles"
                              >
                                {userRoles.length > 0 ? 'Edit Roles' : 'Assign Role'}
                              </button>
                            </div>
                          </td>

                          {/* Linked Students */}
                          <td className="py-3.5 px-4">
                            {studentCount === 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-2xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                0 Students (Staff Account)
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-2xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                {studentCount} Student{studentCount === 1 ? '' : 's'} Linked
                              </span>
                            )}
                          </td>

                          {/* Security Status */}
                          <td className="py-3.5 px-4">
                            {entry.requiresPasswordChange ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-2xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                <Key className="w-3 h-3" /> Password Change Required
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-2xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" /> Active & Verified
                              </span>
                            )}
                          </td>

                          {/* Contact */}
                          <td className="py-3.5 px-4">
                            <span className="text-slate-600 text-xs">
                              {entry.phoneNumber || <span className="text-slate-300">None</span>}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Edit Profile */}
                              <button
                                type="button"
                                onClick={() => handleOpenEditAdmin(entry)}
                                className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                title={
                                  entry.kind === 'parentLogin'
                                    ? 'Edit parent login details & roles'
                                    : 'Edit account details'
                                }
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>

                              {/* Reset Password */}
                              <button
                                type="button"
                                onClick={() => handleOpenResetPassword(entry)}
                                className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                                title="Reset login password"
                              >
                                <Key className="w-3.5 h-3.5" />
                              </button>

                              {/* Dashboard Link */}
                              <button
                                type="button"
                                onClick={() => onNavigateToUser?.(entry.user.id)}
                                className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                title="View family account statement"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>

                              {/* Delete Account / Parent Login */}
                              <button
                                type="button"
                                disabled={isCurrentUser}
                                onClick={() => setDeleteConfirmUser(entry)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                title={
                                  isCurrentUser
                                    ? 'Cannot delete your own active account'
                                    : entry.kind === 'parentLogin'
                                    ? 'Remove parent login'
                                    : 'Delete user account'
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab: Inactive Students Management */}
      {activeTab === 'inactiveStudents' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Header Card with Metrics and Actions */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-rose-50 text-rose-600 rounded-xl border border-rose-100 shadow-2xs">
                  <UserX className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                    <span>Inactive & Archived Students</span>
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700">
                      {inactiveStudents.length} Archived
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Students no longer in the program. Excluded from all global fee assessments, batch transactions, batch emails, and active directory views.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleExportInactiveStudentsCSV}
                  disabled={inactiveStudents.length === 0}
                  className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                  title="Export inactive students roster to CSV"
                >
                  <Download className="w-4 h-4 text-slate-500" />
                  <span>Export Roster (CSV)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMarkInactiveModalOpen(true)}
                  disabled={allActiveStudents.length === 0}
                  className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Mark Student Inactive</span>
                </button>
              </div>
            </div>

            {/* Metrics Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                <span className="text-2xs font-semibold text-slate-500 block uppercase tracking-wider">
                  Total Inactive
                </span>
                <span className="text-xl font-extrabold text-slate-800">{inactiveStudents.length}</span>
                <span className="text-2xs text-slate-400 block mt-0.5">Archived students</span>
              </div>
              <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-200/60">
                <span className="text-2xs font-semibold text-rose-700 block uppercase tracking-wider">
                  Unpaid Dues / Debt
                </span>
                <span className="text-xl font-extrabold text-rose-700">
                  {formatCurrency(totalInactiveUnpaidDebt)}
                </span>
                <span className="text-2xs text-rose-600/80 block mt-0.5">
                  {inactiveStudents.filter(r => r.studentBalance < 0).length} student(s) with debt
                </span>
              </div>
              <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200/60">
                <span className="text-2xs font-semibold text-emerald-700 block uppercase tracking-wider">
                  Carried Credit
                </span>
                <span className="text-xl font-extrabold text-emerald-700">
                  {formatCurrency(totalInactiveCredit)}
                </span>
                <span className="text-2xs text-emerald-600/80 block mt-0.5">
                  {inactiveStudents.filter(r => r.studentBalance > 0).length} student(s) with credit
                </span>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/60">
                <span className="text-2xs font-semibold text-slate-500 block uppercase tracking-wider">
                  Parent Accounts
                </span>
                <span className="text-xl font-extrabold text-slate-800">
                  {new Set(inactiveStudents.map(r => r.userId)).size}
                </span>
                <span className="text-2xs text-slate-400 block mt-0.5">Affected families</span>
              </div>
            </div>
          </div>

          {/* Search, Filter and Table Card */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
            {/* Filter controls */}
            <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search inactive students by name, parent, email, section, grad year..."
                  value={inactiveSearchQuery}
                  onChange={e => setInactiveSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                />
                {inactiveSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setInactiveSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Balance Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-2xs font-semibold text-slate-400 uppercase tracking-wider mr-1">
                  Balance:
                </span>
                <button
                  type="button"
                  onClick={() => setInactiveBalanceFilter('all')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    inactiveBalanceFilter === 'all'
                      ? 'bg-slate-800 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  All ({inactiveStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setInactiveBalanceFilter('unpaid')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    inactiveBalanceFilter === 'unpaid'
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'bg-white text-rose-700 hover:bg-rose-50 border border-rose-200'
                  }`}
                >
                  Unpaid ({inactiveStudents.filter(r => r.studentBalance < 0).length})
                </button>
                <button
                  type="button"
                  onClick={() => setInactiveBalanceFilter('zero')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    inactiveBalanceFilter === 'zero'
                      ? 'bg-slate-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Settled $0 ({inactiveStudents.filter(r => r.studentBalance === 0).length})
                </button>
                <button
                  type="button"
                  onClick={() => setInactiveBalanceFilter('credit')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    inactiveBalanceFilter === 'credit'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-white text-emerald-700 hover:bg-emerald-50 border border-emerald-200'
                  }`}
                >
                  Credit ({inactiveStudents.filter(r => r.studentBalance > 0).length})
                </button>
              </div>
            </div>

            {/* Inactive Students Table */}
            {displayedInactiveStudents.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                  <UserX className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-slate-700">No Inactive Students Found</h4>
                <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                  {inactiveSearchQuery || inactiveBalanceFilter !== 'all'
                    ? 'No inactive students match the active search criteria or filters.'
                    : 'There are currently no students marked as inactive. All enrolled students are active in the program.'}
                </p>
                {(inactiveSearchQuery || inactiveBalanceFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setInactiveSearchQuery('');
                      setInactiveBalanceFilter('all');
                    }}
                    className="mt-3 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-4">Parent / Family Account</th>
                      <th className="py-3 px-4">Section</th>
                      <th className="py-3 px-4">Grad Year / Level</th>
                      <th className="py-3 px-4 text-right">Carried Ledger Balance</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {displayedInactiveStudents.map(record => {
                      return (
                        <tr key={record.studentId} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4 font-semibold text-slate-800">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                              <span className="text-slate-900 font-bold">{record.studentName}</span>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                                Inactive
                              </span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-slate-600">
                            <div className="space-y-0.5">
                              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                                <span>{record.parentName}</span>
                              </div>
                              <div className="text-slate-400 text-2xs flex items-center gap-2">
                                {record.email ? (
                                  <span className="flex items-center gap-1">
                                    <Mail className="w-3 h-3 text-slate-400" />
                                    <span>{record.email}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400 italic">No email</span>
                                )}
                                {record.phone && (
                                  <span className="flex items-center gap-1">
                                    <Phone className="w-3 h-3 text-slate-400" />
                                    <span>{record.phone}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-slate-600">
                            <span className="px-2 py-0.5 bg-slate-100 rounded text-2xs font-medium text-slate-700">
                              {record.section || 'General'}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-slate-600">
                            <div className="space-y-0.5">
                              <span className="font-semibold text-slate-800">Class of {record.graduationYear || '—'}</span>
                              <span className="block text-2xs text-slate-400">{record.schoolLevel}</span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-right">
                            <div
                              className={`font-bold ${
                                record.studentBalance < 0
                                  ? 'text-rose-600'
                                  : record.studentBalance > 0
                                  ? 'text-emerald-600'
                                  : 'text-slate-600'
                              }`}
                            >
                              {formatCurrency(record.studentBalance)}
                            </div>
                            <span className="text-2xs text-slate-400 block">
                              {record.studentBalance < 0
                                ? 'Unpaid balance'
                                : record.studentBalance > 0
                                ? 'Credit balance'
                                : 'Settled'}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Reactivate Button */}
                              <button
                                type="button"
                                disabled={isProcessingInactiveToggle}
                                onClick={() =>
                                  handleToggleStudentActiveStatus(record.studentId, true, record.studentName)
                                }
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                                title={`Reactivate ${record.studentName} in active program roster`}
                              >
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Reactivate</span>
                              </button>

                              {/* View Account */}
                              {onNavigateToUser && (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToUser(record.userId)}
                                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                                  title={`View parent account ${record.parentName}`}
                                >
                                  <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                                  <span>Account</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Individual Write-Off Modal */}
      {writeOffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Write-Off Senior Account</h3>
                  <p className="text-2xs text-slate-400">Class of {currentYear} Closeout Adjustment</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWriteOffModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Account Details */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Student:</span>
                <span className="font-bold text-slate-800">{writeOffModal.record.studentName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Parent / Account:</span>
                <span className="font-medium text-slate-700">{writeOffModal.record.parentName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Contact:</span>
                <span className="font-mono text-slate-600 text-2xs">{writeOffModal.record.email}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200/60 pt-2">
                <span className="text-slate-700 font-bold">Outstanding Debt:</span>
                <span className="font-bold text-rose-600 text-sm">
                  -${formatCurrency(writeOffModal.record.unpaidDebt)}
                </span>
              </div>
            </div>

            {/* Write-off Form */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Write-Off Amount ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={writeOffModal.amount}
                  onChange={e =>
                    setWriteOffModal(prev => (prev ? { ...prev, amount: parseFloat(e.target.value) || 0 } : null))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                <p className="text-2xs text-slate-400 mt-1">
                  Posting this credit will bring the balance to $0.00 and mark the account as settled.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ledger Description & Note
                </label>
                <input
                  type="text"
                  value={writeOffModal.description}
                  onChange={e =>
                    setWriteOffModal(prev => (prev ? { ...prev, description: e.target.value } : null))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 text-2xs text-amber-900 leading-relaxed">
                <span className="font-semibold">Accounting Note:</span> Write-off transactions are classified under Category: <span className="font-bold">Write-Off</span>. They do not mirror as cash received in the Master Account and will be recorded in the system audit log.
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setWriteOffModal(null)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingWriteOff || writeOffModal.amount <= 0}
                onClick={handleConfirmWriteOff}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                <DollarSign className="w-4 h-4" />
                <span>
                  {isProcessingWriteOff
                    ? 'Posting Write-Off...'
                    : `Confirm Write-Off ($${Number(writeOffModal.amount).toFixed(2)})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Write-Off Modal */}
      {batchWriteOffModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    Batch Write-Off ({selectedSeniorWriteOffIds.length} Accounts)
                  </h3>
                  <p className="text-2xs text-slate-400">Class of {currentYear} Bulk Debt Forgiveness</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchWriteOffModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-slate-50/50 text-xs p-2">
              {unpaidSeniorRecords
                .filter(r => selectedSeniorWriteOffIds.includes(r.studentId))
                .map(r => (
                  <div key={r.id} className="flex justify-between py-1.5 px-2">
                    <div>
                      <span className="font-semibold text-slate-800">{r.studentName}</span>
                      <span className="text-slate-400 text-2xs block">{r.parentName}</span>
                    </div>
                    <span className="font-bold text-rose-600">-${formatCurrency(r.unpaidDebt)}</span>
                  </div>
                ))}
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex justify-between items-center text-xs">
              <span className="font-semibold text-slate-700">Total Debt to Write Off:</span>
              <span className="text-base font-extrabold text-rose-600">
                -${formatCurrency(
                  unpaidSeniorRecords
                    .filter(r => selectedSeniorWriteOffIds.includes(r.studentId))
                    .reduce((sum, r) => sum + r.unpaidDebt, 0)
                )}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Batch Description Note
              </label>
              <input
                type="text"
                value={batchWriteOffDesc}
                onChange={e => setBatchWriteOffDesc(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setBatchWriteOffModalOpen(false)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isProcessingWriteOff || selectedSeniorWriteOffIds.length === 0}
                onClick={handleConfirmBatchWriteOff}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                <DollarSign className="w-4 h-4" />
                <span>
                  {isProcessingWriteOff
                    ? 'Processing Batch Write-Off...'
                    : `Confirm Batch Write-Off (${selectedSeniorWriteOffIds.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transaction CSV Batch Import Modal */}
      <TransactionCsvImportModal
        isOpen={showTxImportModal}
        users={users}
        creditCategories={creditCategories}
        debitCategories={debitCategories}
        siteSettings={siteSettings}
        activeUser={activeUser}
        initialFile={txImportInitialFile}
        onClose={() => {
          setShowTxImportModal(false);
          setTxImportInitialFile(null);
        }}
        onImportTransactions={onImportTransactions}
        showToast={onShowToast}
      />

      {/* Create Admin / Personnel Modal */}
      {createAdminModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl border border-blue-100">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Add Admin / Personnel Account</h3>
                  <p className="text-2xs text-slate-400">Creates an account with no linked students</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateAdminModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAdminSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. John Miller"
                  value={newAdminName}
                  onChange={e => setNewAdminName(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="john.miller@example.com"
                  value={newAdminEmail}
                  onChange={e => setNewAdminEmail(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number (Optional)</label>
                <input
                  type="tel"
                  placeholder="(555) 000-0000"
                  value={newAdminPhone}
                  onChange={e => setNewAdminPhone(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Password Options */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">Initial Password</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewAdminPasswordType('auto')}
                    className={`py-1.5 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                      newAdminPasswordType === 'auto'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Auto-Generate Secure
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewAdminPasswordType('custom')}
                    className={`py-1.5 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                      newAdminPasswordType === 'custom'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    Set Custom Password
                  </button>
                </div>

                {newAdminPasswordType === 'custom' && (
                  <input
                    type="password"
                    placeholder="Minimum 6 characters"
                    value={newAdminCustomPassword}
                    onChange={e => setNewAdminCustomPassword(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="newAdminMustChangeCheck"
                    checked={newAdminMustChange}
                    onChange={e => setNewAdminMustChange(e.target.checked)}
                    className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300 cursor-pointer"
                  />
                  <label htmlFor="newAdminMustChangeCheck" className="text-2xs text-slate-600 cursor-pointer">
                    Require password change on first login
                  </label>
                </div>
              </div>

              {/* Granular Admin Roles */}
              <div className="space-y-1.5 pt-1">
                <label className="block text-xs font-bold text-slate-700">Administrator Roles</label>
                <AdminRoleSelector
                  roles={newAdminRoles}
                  onChange={setNewAdminRoles}
                  compact
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateAdminModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAdmin}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{isSavingAdmin ? 'Creating Account...' : 'Create Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Admin Account Modal */}
      {editAdminModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl border border-blue-100">
                  <Edit className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    {editAdminModal.kind === 'parentLogin' ? 'Edit Parent Login' : 'Edit Account Details'}
                  </h3>
                  <p className="text-2xs text-slate-400">
                    {editAdminModal.name}
                    {editAdminModal.kind === 'parentLogin' ? ` • Family: ${editAdminModal.user.name}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditAdminModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateAdminSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={e => setEditEmail(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={e => setEditPhone(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="block text-xs font-bold text-slate-700">Assigned Admin Roles</label>
                <AdminRoleSelector
                  roles={editRoles}
                  onChange={setEditRoles}
                  disableFullUncheck={editAdminModal.adminRoles.includes('full') && fullAdminCount <= 1}
                  compact
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditAdminModal(null)}
                  className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAdmin}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>{isSavingAdmin ? 'Saving Changes...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Assign / Unassign Admin Roles Modal */}
      {roleAssignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Assign Admin Roles</h3>
                  <p className="text-2xs text-slate-500">
                    {roleAssignModal.name} {roleAssignModal.email ? `(${roleAssignModal.email})` : ''}
                    {roleAssignModal.kind === 'parentLogin' ? ` • Parent Login on ${roleAssignModal.user.name}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRoleAssignModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAssignedRoles} className="space-y-4">
              <AdminRoleSelector
                roles={roleAssignSelection}
                onChange={setRoleAssignSelection}
                disableFullUncheck={roleAssignModal.adminRoles.includes('full') && fullAdminCount <= 1}
              />

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRoleAssignModal(null)}
                  className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAdmin}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>{isSavingAdmin ? 'Saving Roles...' : 'Save Roles'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-50 text-amber-700 rounded-xl border border-amber-100">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    {resetPasswordModal.kind === 'parentLogin'
                      ? 'Reset Parent Login Password'
                      : 'Reset Account Password'}
                  </h3>
                  <p className="text-2xs text-slate-400">
                    {resetPasswordModal.name} ({resetPasswordModal.email})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetPasswordModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmResetPassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">New Temporary Password</label>
                <input
                  type="text"
                  required
                  value={resetPassValue}
                  onChange={e => setResetPassValue(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="resetMustChangeCheck"
                  checked={resetMustChange}
                  onChange={e => setResetMustChange(e.target.checked)}
                  className="w-3.5 h-3.5 text-amber-600 rounded border-slate-300 cursor-pointer"
                />
                <label htmlFor="resetMustChangeCheck" className="text-2xs text-slate-600 cursor-pointer">
                  Require password change on next login
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResetPasswordModal(null)}
                  className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingAdmin}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  <Key className="w-4 h-4" />
                  <span>{isSavingAdmin ? 'Resetting Password...' : 'Reset Password'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Admin Account / Parent Login Confirmation Modal */}
      {deleteConfirmUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-rose-50 text-rose-600 rounded-xl border border-rose-100">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    {deleteConfirmUser.kind === 'parentLogin' ? 'Remove Parent Login' : 'Delete Account'}
                  </h3>
                  <p className="text-2xs text-slate-400">
                    {deleteConfirmUser.name}
                    {deleteConfirmUser.kind === 'parentLogin'
                      ? ` • Family: ${deleteConfirmUser.user.name}`
                      : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmUser(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {deleteConfirmUser.kind === 'parentLogin' ? (
                <>
                  Are you sure you want to remove the additional parent login for{' '}
                  <strong className="text-slate-800">{deleteConfirmUser.name}</strong> ({deleteConfirmUser.email})?
                  The family account (<strong className="text-slate-800">{deleteConfirmUser.user.name}</strong>), students, and transaction history will remain intact.
                </>
              ) : (
                <>
                  Are you sure you want to permanently delete the account for{' '}
                  <strong className="text-slate-800">{deleteConfirmUser.name}</strong>{' '}
                  {deleteConfirmUser.email ? `(${deleteConfirmUser.email})` : '(No email)'}?
                  {siteSettings?.masterAccountEnabled && siteSettings?.masterAccountMirroring !== false && (
                    <> Mirrored transactions in the Master Account will remain intact as organizational revenue.</>
                  )}
                </>
              )}
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirmUser(null)}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingAdmin}
                onClick={handleDeleteAdminSubmit}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {isSavingAdmin
                    ? 'Removing...'
                    : deleteConfirmUser.kind === 'parentLogin'
                    ? 'Remove Login'
                    : 'Delete Account'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Credentials Notice Modal with 1-Click Copy */}
      {credentialsNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Account Credentials Ready</h3>
                  <p className="text-2xs text-slate-400">{credentialsNotice.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCredentialsNotice(null);
                  setCopiedCredentials(false);
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Name:</span>
                <span className="font-semibold text-slate-800">{credentialsNotice.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Email:</span>
                <span className="font-mono text-slate-800 text-2xs">{credentialsNotice.email || 'None (Login inactive)'}</span>
              </div>
              {credentialsNotice.tempPassword && (
                <div className="flex justify-between items-center border-t border-slate-200 pt-2">
                  <span className="text-slate-700 font-semibold">Initial Password:</span>
                  <span className="font-mono font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded text-xs select-all">
                    {credentialsNotice.tempPassword}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              {credentialsNotice.tempPassword && (
                <button
                  type="button"
                  onClick={() => {
                    const text = `Account Name: ${credentialsNotice.name}\nEmail: ${credentialsNotice.email || 'None'}\nTemporary Password: ${credentialsNotice.tempPassword}`;
                    navigator.clipboard.writeText(text);
                    setCopiedCredentials(true);
                    setTimeout(() => setCopiedCredentials(false), 2500);
                  }}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedCredentials ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCredentials ? 'Copied!' : 'Copy Credentials'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCredentialsNotice(null);
                  setCopiedCredentials(false);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mark Student Inactive Modal */}
      {markInactiveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-rose-50 text-rose-700 rounded-xl border border-rose-100">
                  <UserX className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Mark Student Inactive</h3>
                  <p className="text-2xs text-slate-400">Archive a student who is no longer in the program</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMarkInactiveModalOpen(false);
                  setSelectedStudentToInactivate('');
                }}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleMarkStudentInactiveSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Active Student <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={selectedStudentToInactivate}
                  onChange={e => setSelectedStudentToInactivate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 cursor-pointer"
                >
                  <option value="">-- Choose an active student ({allActiveStudents.length} enrolled) --</option>
                  {allActiveStudents.map(item => (
                    <option key={item.student.id} value={item.student.id}>
                      {item.student.name} — Parent: {item.user.name} (Class of {item.student.graduationYear || '—'}, {item.schoolLevel})
                    </option>
                  ))}
                </select>
              </div>

              {selectedStudentToInactivate && (() => {
                const sel = allActiveStudents.find(s => s.student.id === selectedStudentToInactivate);
                if (!sel) return null;
                return (
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">Student:</span>
                      <span className="font-bold text-slate-800">{sel.student.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">Parent / Family Account:</span>
                      <span className="font-semibold text-slate-700">{sel.user.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 font-medium">School Level & Section:</span>
                      <span className="text-slate-700">{sel.schoolLevel} {sel.student.section ? `• ${sel.student.section}` : ''}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-slate-200/60 pt-1.5">
                      <span className="text-slate-500 font-medium">Current Ledger Balance:</span>
                      <span
                        className={`font-extrabold ${
                          sel.balance < 0
                            ? 'text-rose-600'
                            : sel.balance > 0
                            ? 'text-emerald-600'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatCurrency(sel.balance)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-2xs text-rose-900 space-y-1">
                <div className="font-bold flex items-center gap-1 text-rose-800">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Important Effects of Marking Inactive:</span>
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-rose-700/90 leading-relaxed">
                  <li>Student will be excluded from all future automated or global Fee Assessments.</li>
                  <li>Student will be skipped in batch transactions and mass email statements.</li>
                  <li>Student will not appear by default in the active Student Directory.</li>
                  <li>Past ledger records, receipts, and historical transactions remain completely safe and viewable in Admin Tools.</li>
                  <li>You can reactivate this student at any time with one click from this screen.</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setMarkInactiveModalOpen(false);
                    setSelectedStudentToInactivate('');
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedStudentToInactivate || isProcessingInactiveToggle}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5"
                >
                  <UserX className="w-4 h-4" />
                  <span>{isProcessingInactiveToggle ? 'Archiving...' : 'Confirm Mark Inactive'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
