import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  BarChart,
  Activity,
  Landmark,
  TrendingDown,
  GraduationCap,
  Users,
  Eye,
  Download,
  Printer,
  X,
  FileSpreadsheet,
  ChevronDown,
  Check,
  CheckCircle2,
  Sparkles,
  Search,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { User, Transaction } from '../types/ledger';
import {
  apiGenerateNaturalLanguageReport,
  apiGetNaturalLanguageReportStatus,
  NaturalLanguageReportResponse,
} from '../services/api';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatPhoneNumber,
  exportCSV,
  downloadRawCSV,
  exportPDF,
} from '../utils/formatters';

interface ReportsViewProps {
  users: User[];
  transactions: Transaction[];
  grandTotal: number;
  fiscalYearStart?: string;
  masterAccountEnabled?: boolean;
  masterAccountName?: string;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  users,
  transactions,
  grandTotal,
  fiscalYearStart = '07-01',
  masterAccountEnabled = true,
  masterAccountName = 'Master Account',
  showToast,
}) => {
  const getDefaultDateRange = () => {
    const today = new Date();
    const [mStr, dStr] = fiscalYearStart.split('-');
    const m = parseInt(mStr, 10) || 7;
    const d = parseInt(dStr, 10) || 1;
    let startYear = today.getFullYear();
    if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) {
      startYear--;
    }
    const start = `${startYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const end = today.toISOString().split('T')[0];
    return { start, end };
  };

  const [studentCashFlowDates, setStudentCashFlowDates] = useState(getDefaultDateRange);
  const [masterCashFlowDates, setMasterCashFlowDates] = useState(getDefaultDateRange);

  const [gradYear, setGradYear] = useState(new Date().getFullYear().toString());
  const [balanceSort, setBalanceSort] = useState<'user' | 'student' | 'gradYear'>('user');

  // Natural-language custom report state
  const [nlAvailable, setNlAvailable] = useState(false);
  const [nlQuery, setNlQuery] = useState('');
  const [nlLoading, setNlLoading] = useState(false);
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlReport, setNlReport] = useState<NaturalLanguageReportResponse | null>(null);

  useEffect(() => {
    let active = true;
    apiGetNaturalLanguageReportStatus().then(available => {
      if (active) setNlAvailable(available);
    });
    return () => {
      active = false;
    };
  }, []);

  const nlExampleQueries = [
    'Active seniors with negative balances',
    'Total spending by category this fiscal year',
    'Accounts missing an email address',
    'Top 10 largest expenses this year',
  ];

  const handleRunNlQuery = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? nlQuery).trim();
    if (!q) return;
    if (overrideQuery !== undefined) {
      setNlQuery(overrideQuery);
    }
    setNlLoading(true);
    setNlError(null);
    try {
      const report = await apiGenerateNaturalLanguageReport(q);
      setNlReport(report);
      showToast?.(`Generated report: ${report.title}`);
    } catch (err: any) {
      const msg = err?.message || 'Unable to generate report from query.';
      setNlError(msg);
      showToast?.(msg, 'error');
    } finally {
      setNlLoading(false);
    }
  };

  // Dropdown menu state for header Export to CSV button
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Master account balance
  const masterTxs = useMemo(() => {
    return transactions.filter(t => t.userId === 'system_master_account');
  }, [transactions]);

  const masterUser = useMemo(() => {
    return users.find(u => u.id === 'system_master_account');
  }, [users]);

  const masterBalance = useMemo(() => {
    const calculated = masterTxs.reduce(
      (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
      0
    );
    if (masterTxs.length > 0) return calculated;
    if (masterUser && typeof masterUser.balance === 'number') return masterUser.balance;
    return 0;
  }, [masterTxs, masterUser]);

  // Preview modal state
  const [previewData, setPreviewData] = useState<{
    title: string;
    filename?: string;
    headers: string[];
    data: (string | number)[][];
    summary?: Array<{ label: string; value: string }>;
    customCsvContent?: string;
  } | null>(null);

  const escapeCSV = (val: string | number | undefined | null): string => {
    if (val === null || val === undefined) return '""';
    const str = String(val);
    return `"${str.replace(/"/g, '""')}"`;
  };

  // Generate downloadable CSV formatted with transaction and user balance data for offline record-keeping
  const generateOfflineCSV = (
    mode: 'comprehensive' | 'unified' | 'balances' | 'transactions' = 'comprehensive'
  ): string => {
    const exportDate = new Date().toLocaleString();
    const activeUsers = users.filter(u => u.id !== 'system_master_account');
    const totalStudents = activeUsers.reduce((sum, u) => sum + (u.students?.length || 0), 0);
    const totalCredits = transactions.filter(t => t.type === 'credit').reduce((sum, t) => sum + t.amount, 0);
    const totalDebits = transactions.filter(t => t.type === 'debit').reduce((sum, t) => sum + t.amount, 0);

    if (mode === 'balances') {
      const headers = [
        'User ID',
        'Parent / User Name',
        'Email Address',
        'Phone Number',
        'Student(s)',
        'Graduation Year(s)',
        'Lifetime Inflows (Credits)',
        'Lifetime Outflows (Debits)',
        'Current Account Balance',
        'Account Standing',
      ];
      const rows = activeUsers.map(u => {
        const uTxs = transactions.filter(t => t.userId === u.id);
        const uCredits = uTxs.filter(t => t.type === 'credit').reduce((sum, t) => sum + t.amount, 0);
        const uDebits = uTxs.filter(t => t.type === 'debit').reduce((sum, t) => sum + t.amount, 0);
        const sNames = u.students?.map(s => s.name).join('; ') || 'N/A';
        const gYears = u.students?.map(s => s.graduationYear || '—').join('; ') || 'N/A';
        const standing = u.balance < 0 ? `Overdue (${formatCurrency(u.balance)})` : u.balance > 0 ? `Credit (${formatCurrency(u.balance)})` : 'Zero Balance';
        return [
          u.id,
          u.name,
          u.email || 'N/A',
          formatPhoneNumber(u.phoneNumber),
          sNames,
          gYears,
          formatCurrency(uCredits),
          formatCurrency(uDebits),
          formatCurrency(u.balance),
          standing,
        ];
      });

      const summaryRows = [
        ['Report', 'User & Family Account Balances Roster'],
        ['Export Date', exportDate],
        ['Total Registered Families', String(activeUsers.length)],
        ['Total Students', String(totalStudents)],
        ['Net Student Reserves', formatCurrency(grandTotal)],
      ];

      return (
        summaryRows.map(r => r.map(escapeCSV).join(',')).join('\n') +
        '\n\n' +
        headers.map(escapeCSV).join(',') +
        '\n' +
        rows.map(r => r.map(escapeCSV).join(',')).join('\n')
      );
    }

    if (mode === 'transactions') {
      const headers = [
        'Date & Time',
        'Transaction ID',
        'Account / Parent',
        'Account Email',
        'Student',
        'Type',
        'Category',
        'Description',
        'Entity / Vendor',
        'Amount',
      ];
      const sorted = [...transactions].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const rows = sorted.map(t => {
        const isMaster = t.userId === 'system_master_account';
        const u = users.find(user => user.id === t.userId);
        const st = u?.students?.find(s => s.id === t.studentId) || (t.studentId ? users.flatMap(usr => usr.students || []).find(s => s.id === t.studentId) : null);
        const sName = st?.name || (isMaster ? t.entity || 'General' : u?.students?.[0]?.name || 'N/A');
        const accName = isMaster ? (masterAccountName || 'Master Account') : u?.name || 'Unknown User';
        const email = isMaster ? 'master@ledger.internal' : u?.email || 'N/A';
        return [
          formatDateTime(t.date),
          t.id,
          accName,
          email,
          sName,
          t.type.toUpperCase(),
          t.category || 'General',
          t.description,
          t.entity || '—',
          formatCurrency(t.amount),
        ];
      });

      const summaryRows = [
        ['Report', 'All Historical Transactions Ledger'],
        ['Export Date', exportDate],
        ['Total Transactions', String(transactions.length)],
        ['Total Inflows (Credits)', formatCurrency(totalCredits)],
        ['Total Outflows (Debits)', formatCurrency(totalDebits)],
      ];

      return (
        summaryRows.map(r => r.map(escapeCSV).join(',')).join('\n') +
        '\n\n' +
        headers.map(escapeCSV).join(',') +
        '\n' +
        rows.map(r => r.map(escapeCSV).join(',')).join('\n')
      );
    }

    if (mode === 'unified') {
      // Single unified table where each row is a transaction with parent/user balance details
      const headers = [
        'Date & Time',
        'Transaction ID',
        'Account / Parent Name',
        'Account Email',
        'Phone Number',
        'Student Name',
        'Transaction Type',
        'Category',
        'Description',
        'Entity / Vendor',
        'Transaction Amount',
        'Account Current Balance',
        'Account Standing',
      ];

      const sorted = [...transactions].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );

      const rows = sorted.map(t => {
        const isMaster = t.userId === 'system_master_account';
        const u = users.find(user => user.id === t.userId);
        const st = u?.students?.find(s => s.id === t.studentId) || (t.studentId ? users.flatMap(usr => usr.students || []).find(s => s.id === t.studentId) : null);
        const sName = st?.name || (isMaster ? t.entity || 'General' : u?.students?.[0]?.name || 'N/A');
        const accName = isMaster ? (masterAccountName || 'Master Account') : u?.name || 'Unknown User';
        const email = isMaster ? 'master@ledger.internal' : u?.email || 'N/A';
        const phone = isMaster ? 'N/A' : formatPhoneNumber(u?.phoneNumber);
        const curBal = isMaster ? masterBalance : (u?.balance ?? 0);
        const standing = curBal < 0 ? 'Overdue / Negative' : curBal > 0 ? 'Credit / Positive' : 'Zero Balance';

        return [
          formatDateTime(t.date),
          t.id,
          accName,
          email,
          phone,
          sName,
          t.type.toUpperCase(),
          t.category || 'General',
          t.description,
          t.entity || '—',
          formatCurrency(t.amount),
          formatCurrency(curBal),
          standing,
        ];
      });

      const summaryRows = [
        ['Report', 'Unified Financial Ledger with User Balances (Offline Record)'],
        ['Export Date', exportDate],
        ['Total Transactions', String(transactions.length)],
        ['Total Accounts', String(activeUsers.length)],
        ['Net System Reserves', formatCurrency(grandTotal)],
        ['Total Credits (Inflows)', formatCurrency(totalCredits)],
        ['Total Debits (Outflows)', formatCurrency(totalDebits)],
      ];

      return (
        summaryRows.map(r => r.map(escapeCSV).join(',')).join('\n') +
        '\n\n' +
        headers.map(escapeCSV).join(',') +
        '\n' +
        rows.map(r => r.map(escapeCSV).join(',')).join('\n')
      );
    }

    // Comprehensive mode: Structured with Executive Summary, Section 1: User & Student Balances, Section 2: Complete Transaction Ledger
    const lines: string[] = [];

    // Header metadata
    lines.push(escapeCSV('=== ORGANIZATION FINANCIAL AUDIT & OFFLINE RECORD ==='));
    lines.push(`${escapeCSV('Export Generated At')},${escapeCSV(exportDate)}`);
    lines.push(`${escapeCSV('Total Registered Families / Users')},${escapeCSV(String(activeUsers.length))}`);
    lines.push(`${escapeCSV('Total Enrolled Students')},${escapeCSV(String(totalStudents))}`);
    lines.push(`${escapeCSV('Net Student Reserves')},${escapeCSV(formatCurrency(grandTotal))}`);
    if (masterAccountEnabled) {
      lines.push(`${escapeCSV(`${masterAccountName || 'Master Account'} Balance`)},${escapeCSV(formatCurrency(masterBalance))}`);
    }
    lines.push(`${escapeCSV('Total Recorded Transactions')},${escapeCSV(String(transactions.length))}`);
    lines.push(`${escapeCSV('Total Inflows (Credits)')},${escapeCSV(formatCurrency(totalCredits))}`);
    lines.push(`${escapeCSV('Total Outflows (Debits)')},${escapeCSV(formatCurrency(totalDebits))}`);
    lines.push('');

    // Section 1: User & Student Account Balances
    lines.push(escapeCSV('--- SECTION 1: USER & STUDENT ACCOUNT BALANCES ---'));
    const userHeaders = [
      'User ID',
      'Parent / User Name',
      'Email Address',
      'Phone Number',
      'Enrolled Student(s)',
      'Graduation Year(s)',
      'Lifetime Inflows (Credits)',
      'Lifetime Outflows (Debits)',
      'Current Account Balance',
      'Account Standing',
    ];
    lines.push(userHeaders.map(escapeCSV).join(','));

    const sortedUsers = [...activeUsers].sort((a, b) => a.name.localeCompare(b.name));
    for (const u of sortedUsers) {
      const uTxs = transactions.filter(t => t.userId === u.id);
      const uCredits = uTxs.filter(t => t.type === 'credit').reduce((sum, t) => sum + t.amount, 0);
      const uDebits = uTxs.filter(t => t.type === 'debit').reduce((sum, t) => sum + t.amount, 0);
      const sNames = u.students?.map(s => s.name).join('; ') || 'None';
      const gYears = u.students?.map(s => s.graduationYear || '—').join('; ') || '—';
      const standing = u.balance < 0 ? `Overdue (${formatCurrency(Math.abs(u.balance))} owed)` : u.balance > 0 ? `Credit (${formatCurrency(u.balance)})` : 'Zero Balance ($0.00)';

      lines.push([
        u.id,
        u.name,
        u.email || 'N/A',
        formatPhoneNumber(u.phoneNumber),
        sNames,
        gYears,
        formatCurrency(uCredits),
        formatCurrency(uDebits),
        formatCurrency(u.balance),
        standing,
      ].map(escapeCSV).join(','));
    }

    if (masterAccountEnabled) {
      const mCredits = masterTxs.filter(t => t.type === 'credit').reduce((sum, t) => sum + t.amount, 0);
      const mDebits = masterTxs.filter(t => t.type === 'debit').reduce((sum, t) => sum + t.amount, 0);
      lines.push([
        'system_master_account',
        masterAccountName || 'Master Account',
        'master@ledger.internal',
        'N/A',
        'System Master Account',
        '—',
        formatCurrency(mCredits),
        formatCurrency(mDebits),
        formatCurrency(masterBalance),
        masterBalance >= 0 ? 'Surplus' : 'Deficit',
      ].map(escapeCSV).join(','));
    }

    lines.push('');

    // Section 2: Complete Transaction Ledger
    lines.push(escapeCSV('--- SECTION 2: COMPLETE TRANSACTION LEDGER ---'));
    const txHeaders = [
      'Date & Time',
      'Transaction ID',
      'Account / Parent Name',
      'Account Email',
      'Student Name',
      'Transaction Type',
      'Category',
      'Description',
      'Entity / Vendor',
      'Amount',
      'Account Current Balance',
    ];
    lines.push(txHeaders.map(escapeCSV).join(','));

    const sortedTxs = [...transactions].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    for (const t of sortedTxs) {
      const isMaster = t.userId === 'system_master_account';
      const u = users.find(user => user.id === t.userId);
      const st = u?.students?.find(s => s.id === t.studentId) || (t.studentId ? users.flatMap(usr => usr.students || []).find(s => s.id === t.studentId) : null);
      const sName = st?.name || (isMaster ? t.entity || 'General' : u?.students?.[0]?.name || 'N/A');
      const accName = isMaster ? (masterAccountName || 'Master Account') : u?.name || 'Unknown User';
      const email = isMaster ? 'master@ledger.internal' : u?.email || 'N/A';
      const curBal = isMaster ? masterBalance : (u?.balance ?? 0);

      lines.push([
        formatDateTime(t.date),
        t.id,
        accName,
        email,
        sName,
        t.type.toUpperCase(),
        t.category || 'General',
        t.description,
        t.entity || '—',
        formatCurrency(t.amount),
        formatCurrency(curBal),
      ].map(escapeCSV).join(','));
    }

    return lines.join('\n');
  };

  // Primary action handler for the Export to CSV button
  const handleExportOfflineCSV = (
    mode: 'comprehensive' | 'unified' | 'balances' | 'transactions' = 'comprehensive'
  ) => {
    const csvContent = generateOfflineCSV(mode);
    const dateStr = new Date().toISOString().split('T')[0];
    const filenameMap = {
      comprehensive: `Offline_Financial_Record_Transactions_and_Balances_${dateStr}`,
      unified: `Unified_Ledger_Transactions_and_Balances_${dateStr}`,
      balances: `User_and_Student_Balances_Roster_${dateStr}`,
      transactions: `All_Historical_Transactions_Ledger_${dateStr}`,
    };
    const filename = filenameMap[mode] || `Offline_Record_${dateStr}`;
    downloadRawCSV(filename, csvContent);
    showToast?.(`Exported transaction and user balance data to ${filename}.csv`);
  };

  // Preview offline record in modal
  const handlePreviewOfflineRecord = () => {
    const activeUsers = users.filter(u => u.id !== 'system_master_account');
    const totalCredits = transactions.filter(t => t.type === 'credit').reduce((sum, t) => sum + t.amount, 0);
    const totalDebits = transactions.filter(t => t.type === 'debit').reduce((sum, t) => sum + t.amount, 0);

    const headers = [
      'Date',
      'Account / Parent',
      'Student',
      'Type',
      'Category',
      'Description',
      'Amount',
      'User Balance',
    ];

    const sorted = [...transactions].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    const data = sorted.slice(0, 100).map(t => {
      const isMaster = t.userId === 'system_master_account';
      const u = users.find(user => user.id === t.userId);
      const st = u?.students?.find(s => s.id === t.studentId) || (t.studentId ? users.flatMap(usr => usr.students || []).find(s => s.id === t.studentId) : null);
      const sName = st?.name || (isMaster ? t.entity || 'General' : u?.students?.[0]?.name || 'N/A');
      const accName = isMaster ? (masterAccountName || 'Master Account') : u?.name || 'Unknown User';
      const curBal = isMaster ? masterBalance : (u?.balance ?? 0);

      return [
        formatDate(t.date),
        accName,
        sName,
        t.type.toUpperCase(),
        t.category || 'General',
        t.description,
        formatCurrency(t.amount),
        formatCurrency(curBal),
      ];
    });

    const dateStr = new Date().toISOString().split('T')[0];
    setPreviewData({
      title: 'Complete Financial Audit & Offline Record',
      filename: `Offline_Financial_Record_Transactions_and_Balances_${dateStr}`,
      headers,
      data,
      customCsvContent: generateOfflineCSV('comprehensive'),
      summary: [
        { label: 'Registered Families', value: String(activeUsers.length) },
        { label: 'Total Transactions', value: String(transactions.length) },
        { label: 'Net System Reserves', value: formatCurrency(grandTotal) },
        { label: 'Total Inflows (Credits)', value: formatCurrency(totalCredits) },
        { label: 'Total Outflows (Debits)', value: formatCurrency(totalDebits) },
      ],
    });
  };

  // Print offline record
  const handlePrintOfflineRecord = () => {
    const activeUsers = users.filter(u => u.id !== 'system_master_account');
    const totalCredits = transactions.filter(t => t.type === 'credit').reduce((sum, t) => sum + t.amount, 0);
    const totalDebits = transactions.filter(t => t.type === 'debit').reduce((sum, t) => sum + t.amount, 0);

    const headers = [
      'Date',
      'Account / Parent',
      'Student',
      'Type',
      'Category',
      'Description',
      'Amount',
      'User Balance',
    ];

    const sorted = [...transactions].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    const data = sorted.map(t => {
      const isMaster = t.userId === 'system_master_account';
      const u = users.find(user => user.id === t.userId);
      const st = u?.students?.find(s => s.id === t.studentId) || (t.studentId ? users.flatMap(usr => usr.students || []).find(s => s.id === t.studentId) : null);
      const sName = st?.name || (isMaster ? t.entity || 'General' : u?.students?.[0]?.name || 'N/A');
      const accName = isMaster ? (masterAccountName || 'Master Account') : u?.name || 'Unknown User';
      const curBal = isMaster ? masterBalance : (u?.balance ?? 0);

      return [
        formatDate(t.date),
        accName,
        sName,
        t.type.toUpperCase(),
        t.category || 'General',
        t.description,
        formatCurrency(t.amount),
        formatCurrency(curBal),
      ];
    });

    exportPDF(
      'Complete Financial Audit & Offline Record Statement',
      headers,
      data,
      [
        { label: 'Registered Families', value: String(activeUsers.length) },
        { label: 'Total Transactions', value: String(transactions.length) },
        { label: 'Net System Reserves', value: formatCurrency(grandTotal) },
        { label: 'Total Inflows (Credits)', value: formatCurrency(totalCredits) },
        { label: 'Total Outflows (Debits)', value: formatCurrency(totalDebits) },
      ]
    );
  };

  const processReport = (
    action: 'view' | 'csv' | 'pdf',
    report: {
      title: string;
      filename: string;
      headers: string[];
      data: (string | number)[][];
      summary?: Array<{ label: string; value: string }>;
    }
  ) => {
    if (action === 'view') {
      setPreviewData(report);
    } else if (action === 'csv') {
      exportCSV(report.filename, report.headers, report.data, report.summary);
    } else {
      exportPDF(report.title, report.headers, report.data, report.summary);
    }
  };

  // 1. Student Cash Flow Audit (ONLY Student Transactions)
  const handleStudentCashFlow = (action: 'view' | 'csv' | 'pdf') => {
    const start = new Date(studentCashFlowDates.start + 'T00:00:00');
    const end = new Date(studentCashFlowDates.end + 'T23:59:59');

    // Only include student transactions (exclude master account)
    const filtered = transactions.filter(t => {
      if (t.userId === 'system_master_account') return false;
      const d = new Date(t.date);
      return d >= start && d <= end;
    });

    let totalIn = 0;
    let totalOut = 0;
    const headers = ['Date', 'Student', 'Parent (User)', 'Description', 'Category', 'Type', 'Amount'];
    const data = filtered.map(t => {
      if (t.type === 'credit') totalIn += t.amount;
      else totalOut += t.amount;
      const u = users.find(user => user.id === t.userId);
      const st = u?.students?.find(s => s.id === t.studentId) || u?.students?.[0];
      return [
        formatDateTime(t.date),
        st?.name || 'Student Account',
        u?.name || 'Unknown',
        t.description,
        t.category || 'General',
        t.type.toUpperCase(),
        formatCurrency(t.amount),
      ];
    });

    processReport(action, {
      title: `Student Cash Flow Statement (${formatDate(studentCashFlowDates.start)} - ${formatDate(
        studentCashFlowDates.end
      )})`,
      filename: `Student_Cash_Flow_${studentCashFlowDates.start}_to_${studentCashFlowDates.end}`,
      headers,
      data,
      summary: [
        { label: 'Total Student Inflows (Credits)', value: formatCurrency(totalIn) },
        { label: 'Total Student Outflows (Debits)', value: formatCurrency(totalOut) },
        { label: 'Net Student Cash Flow', value: formatCurrency(totalIn - totalOut) },
        { label: 'Student Transactions', value: String(filtered.length) },
      ],
    });
  };

  // 2. Master Account Cash Flow (ONLY Master Account Transactions)
  const handleMasterCashFlow = (action: 'view' | 'csv' | 'pdf') => {
    const start = new Date(masterCashFlowDates.start + 'T00:00:00');
    const end = new Date(masterCashFlowDates.end + 'T23:59:59');

    // Only include Master Account transactions
    const filtered = transactions.filter(t => {
      if (t.userId !== 'system_master_account') return false;
      const d = new Date(t.date);
      return d >= start && d <= end;
    });

    let totalIn = 0;
    let totalOut = 0;
    const headers = ['Date', 'Description', 'Category', 'Entity / Student', 'Type', 'Amount'];

    const getMasterEntityName = (t: Transaction): string => {
      if (t.studentId) {
        for (const u of users) {
          const s = u.students?.find(st => st.id === t.studentId);
          if (s) return s.name;
        }
      }
      if (t.originalTxId) {
        const orig = transactions.find(o => o.id === t.originalTxId);
        if (orig) {
          const origUser = users.find(u => u.id === orig.userId);
          const s = origUser?.students?.find(st => st.id === orig.studentId) || origUser?.students?.[0];
          if (s) return s.name;
        }
      }
      if (t.entity) return t.entity;
      return 'Master Account';
    };

    const data = filtered.map(t => {
      if (t.type === 'credit') totalIn += t.amount;
      else totalOut += t.amount;
      return [
        formatDateTime(t.date),
        t.description,
        t.category || 'General',
        getMasterEntityName(t),
        t.type.toUpperCase(),
        formatCurrency(t.amount),
      ];
    });

    const displayName = masterAccountName || 'Master Account';

    processReport(action, {
      title: `${displayName} Cash Flow Statement (${formatDate(masterCashFlowDates.start)} - ${formatDate(
        masterCashFlowDates.end
      )})`,
      filename: `${displayName.replace(/\s+/g, '_')}_Cash_Flow_${masterCashFlowDates.start}_to_${masterCashFlowDates.end}`,
      headers,
      data,
      summary: [
        { label: 'Total Inflows (Deposits)', value: formatCurrency(totalIn) },
        { label: 'Total Outflows (Disbursements)', value: formatCurrency(totalOut) },
        { label: 'Net Cash Flow', value: formatCurrency(totalIn - totalOut) },
        { label: 'Master Transactions', value: String(filtered.length) },
      ],
    });
  };

  // 3. Negative Balances
  const handleNegativeBalances = (action: 'view' | 'csv' | 'pdf') => {
    const negUsers = users
      .filter(u => u.balance < 0 && u.id !== 'system_master_account')
      .sort((a, b) => a.balance - b.balance);

    const totalOwed = negUsers.reduce((sum, u) => sum + Math.abs(u.balance), 0);

    const headers = ['Student(s)', 'Parent (User)', 'Email', 'Phone', 'Outstanding Balance'];
    const data = negUsers.map(u => [
      u.students?.map(s => s.name).join(', ') || 'N/A',
      u.name,
      u.email || 'N/A',
      formatPhoneNumber(u.phoneNumber),
      formatCurrency(u.balance),
    ]);

    processReport(action, {
      title: 'Outstanding Account Balances (Red Flag Audit)',
      filename: 'Negative_Balances_Report',
      headers,
      data,
      summary: [
        { label: 'Accounts in Red', value: String(negUsers.length) },
        { label: 'Total Overdue Balance', value: formatCurrency(-totalOwed) },
      ],
    });
  };

  // 3. Grad Class
  const handleGradClass = (action: 'view' | 'csv' | 'pdf') => {
    const gradUsers = users
      .filter(u => u.students?.some(s => String(s.graduationYear) === String(gradYear)))
      .sort((a, b) => a.name.localeCompare(b.name));

    const headers = [
      'Graduating Student(s)',
      'Parent (User)',
      'Email',
      'Section(s)',
      'Account Balance',
    ];
    const data = gradUsers.map(u => {
      const matched = u.students.filter(s => String(s.graduationYear) === String(gradYear));
      return [
        matched.map(s => s.name).join(', '),
        u.name,
        u.email || 'N/A',
        matched.map(s => s.section || '—').join(', '),
        formatCurrency(u.balance),
      ];
    });

    processReport(action, {
      title: `Graduation Class of ${gradYear} Report`,
      filename: `Grad_Class_${gradYear}_Report`,
      headers,
      data,
      summary: [{ label: 'Registered Families', value: String(gradUsers.length) }],
    });
  };

  // 4. All Balances
  const handleAllBalances = (action: 'view' | 'csv' | 'pdf') => {
    const sorted = [...users]
      .filter(u => u.id !== 'system_master_account')
      .sort((a, b) => {
        if (balanceSort === 'student') {
          return (a.students?.[0]?.name || '').localeCompare(b.students?.[0]?.name || '');
        }
        if (balanceSort === 'gradYear') {
          return (
            Number(a.students?.[0]?.graduationYear || 0) -
            Number(b.students?.[0]?.graduationYear || 0)
          );
        }
        return a.name.localeCompare(b.name);
      });

    const headers = ['Student(s)', 'Parent (User)', 'Grad Year(s)', 'Current Balance'];
    const data = sorted.map(u => [
      u.students?.map(s => s.name).join(', ') || 'N/A',
      u.name,
      u.students?.map(s => s.graduationYear || '—').join(', ') || 'N/A',
      formatCurrency(u.balance),
    ]);

    processReport(action, {
      title: `All Account Balances (Sorted by ${balanceSort.toUpperCase()})`,
      filename: `All_Balances_Report_${balanceSort}`,
      headers,
      data,
      summary: [
        { label: 'Total Accounts', value: String(sorted.length) },
        { label: 'Net Student Reserves', value: formatCurrency(grandTotal) },
      ],
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
        <div>
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <BarChart className="w-6 h-6 text-slate-600" />
            <span>Financial Reports & Audits</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Generate, preview, export to CSV, and print formatted official statements
          </p>
        </div>

        {/* Header Action: Export to CSV for Offline Record-Keeping */}
        <div className="flex items-center gap-2" ref={exportMenuRef}>
          <div className="relative inline-flex rounded-xl shadow-xs">
            <button
              onClick={() => handleExportOfflineCSV('comprehensive')}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-l-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer group"
              title="Export all transactions and user balance data into a downloadable CSV file for offline record-keeping"
            >
              <Download className="w-4 h-4 transition-transform group-hover:-translate-y-0.5" />
              <span>Export to CSV</span>
            </button>
            <button
              onClick={() => setShowExportMenu(prev => !prev)}
              className="px-2.5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-r-xl border-l border-emerald-500 text-xs transition-colors cursor-pointer"
              title="Select CSV format options"
              aria-label="Export options"
            >
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showExportMenu ? 'rotate-180' : ''}`} />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-white rounded-xl shadow-xl border border-slate-200/80 py-1.5 z-40 animate-in fade-in zoom-in-95">
                <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 mb-1">
                  Offline Record CSV Formats
                </div>
                <button
                  onClick={() => {
                    handleExportOfflineCSV('comprehensive');
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50/60 text-xs flex flex-col gap-0.5 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-slate-800 flex items-center justify-between">
                    Comprehensive Offline Archive
                    <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">Default</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    User Balances + Itemized Transactions in structured sections
                  </span>
                </button>
                <button
                  onClick={() => {
                    handleExportOfflineCSV('unified');
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 text-xs flex flex-col gap-0.5 transition-colors border-t border-slate-100 cursor-pointer"
                >
                  <span className="font-semibold text-slate-800">
                    Unified Transaction Ledger
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Single table with parent balance column on every transaction row
                  </span>
                </button>
                <button
                  onClick={() => {
                    handleExportOfflineCSV('balances');
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 text-xs flex flex-col gap-0.5 transition-colors border-t border-slate-100 cursor-pointer"
                >
                  <span className="font-semibold text-slate-800">
                    User & Student Balances Roster
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Account list, contact info, and current balances
                  </span>
                </button>
                <button
                  onClick={() => {
                    handleExportOfflineCSV('transactions');
                    setShowExportMenu(false);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 text-xs flex flex-col gap-0.5 transition-colors border-t border-slate-100 cursor-pointer"
                >
                  <span className="font-semibold text-slate-800">
                    Complete Transactions Ledger
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Full history of credits and debits without balance breakdown
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Natural-Language Custom Report Generator (shown only when server GEMINI_API_KEY is configured) */}
      {nlAvailable && (
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span>Custom Report Query</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Describe the report you want in plain English — filters, totals, groupings, and balances are computed directly from your live ledger.
            </p>
          </div>
          {nlReport && (
            <button
              type="button"
              onClick={() => {
                setNlReport(null);
                setNlError(null);
              }}
              className="text-xs text-slate-500 hover:text-slate-700 font-medium self-start sm:self-auto cursor-pointer"
            >
              Clear Result
            </button>
          )}
        </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            handleRunNlQuery();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={nlQuery}
              onChange={e => setNlQuery(e.target.value)}
              maxLength={500}
              disabled={nlLoading}
              placeholder='e.g. "Show all active percussion students owing more than $50" or "Monthly credits vs debits this fiscal year"'
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 disabled:bg-slate-50"
            />
          </div>
          <button
            type="submit"
            disabled={nlLoading || !nlQuery.trim()}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors shrink-0 cursor-pointer"
          >
            {nlLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate Report</span>
              </>
            )}
          </button>
        </form>

        {/* Subtle clickable example queries */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-400 mr-1">Try:</span>
          {nlExampleQueries.map(example => (
            <button
              key={example}
              type="button"
              disabled={nlLoading}
              onClick={() => handleRunNlQuery(example)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-800 text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
            >
              {example}
            </button>
          ))}
        </div>

        {/* Error state */}
        {nlError && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{nlError}</span>
          </div>
        )}

        {/* Inline Generated Report Result */}
        {nlReport && (
          <div className="mt-2 pt-4 border-t border-slate-100 space-y-4 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-800">{nlReport.title}</h4>
                {nlReport.interpretation && (
                  <p className="text-xs text-slate-500 mt-0.5">{nlReport.interpretation}</p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setPreviewData({
                      title: nlReport.title,
                      filename: nlReport.filename,
                      headers: nlReport.headers,
                      data: nlReport.rows,
                      summary: nlReport.summary,
                    })
                  }
                  className="px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Full Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportCSV(nlReport.filename, nlReport.headers, nlReport.rows, nlReport.summary);
                    showToast?.(`Exported "${nlReport.title}" to CSV.`);
                  }}
                  className="px-3 py-1.5 bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportPDF(nlReport.title, nlReport.headers, nlReport.rows, nlReport.summary)
                  }
                  className="px-3 py-1.5 bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {nlReport.summary.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {nlReport.summary.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-50/80 px-3.5 py-2.5 rounded-xl border border-slate-200/80"
                  >
                    <div className="text-[11px] font-medium text-slate-500">{item.label}</div>
                    <div className="text-base font-bold text-slate-800 mt-0.5 tabular-nums">
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="overflow-x-auto max-h-80 rounded-xl border border-slate-200/80">
              {nlReport.rows.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No records matched this query.
                </div>
              ) : (
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 text-slate-600 font-semibold uppercase text-[11px] border-b border-slate-200">
                    <tr>
                      {nlReport.headers.map((h, i) => (
                        <th key={i} className="px-3.5 py-2.5 whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {nlReport.rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="hover:bg-slate-50/70">
                        {row.map((cell, cellIdx) => (
                          <td
                            key={cellIdx}
                            className="px-3.5 py-2 text-slate-700 whitespace-nowrap tabular-nums"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {nlReport.totalMatchedRows > nlReport.displayedRows && (
              <p className="text-[11px] text-slate-400">
                Showing {nlReport.displayedRows} of {nlReport.totalMatchedRows} matching rows.
              </p>
            )}
          </div>
        )}
      </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* Offline Record-Keeping Full Audit Card */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-emerald-200/80 bg-gradient-to-br from-white via-white to-emerald-50/40 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-100/30 rounded-bl-full pointer-events-none" />
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-sm">Offline Record-Keeping</h3>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase tracking-wider">
                Full Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mb-3.5">
              Formats transaction and user balance data into a downloadable file, facilitating offline record-keeping.
            </p>
            <div className="bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-[11px] text-slate-600 space-y-1 mb-4">
              <div className="flex justify-between items-center">
                <span>Registered Families:</span>
                <span className="font-semibold text-slate-800">
                  {users.filter(u => u.id !== 'system_master_account').length} accounts
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span>Total Transactions:</span>
                <span className="font-semibold text-slate-800">{transactions.length} entries</span>
              </div>
              <div className="flex justify-between items-center">
                <span>Net System Reserves:</span>
                <span className="font-bold text-emerald-700">{formatCurrency(grandTotal)}</span>
              </div>
            </div>
          </div>
          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              onClick={handlePreviewOfflineRecord}
              className="flex-1 py-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              onClick={() => handleExportOfflineCSV('comprehensive')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
              title="Download formatted CSV file for offline record-keeping"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={handlePrintOfflineRecord}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>

        {/* Student Cash Flow Audit */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Activity className="w-5 h-5 text-indigo-600" />
              <h3 className="font-bold text-slate-800 text-sm">Student Cash Flow Audit</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Audit credits, debits, payments, and net liquidity strictly across all student accounts.
            </p>
            <div className="grid grid-cols-2 gap-2 mb-4">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={studentCashFlowDates.start}
                  onChange={e => setStudentCashFlowDates({ ...studentCashFlowDates, start: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  value={studentCashFlowDates.end}
                  onChange={e => setStudentCashFlowDates({ ...studentCashFlowDates, end: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none"
                />
              </div>
            </div>
          </div>
          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              onClick={() => handleStudentCashFlow('view')}
              className="flex-1 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              onClick={() => handleStudentCashFlow('csv')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => handleStudentCashFlow('pdf')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>

        {/* Master Account Cash Flow Audit */}
        {masterAccountEnabled !== false && (
          <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <Landmark className="w-5 h-5 text-emerald-600" />
                <h3 className="font-bold text-slate-800 text-sm">
                  {masterAccountName || 'Master Account'} Cash Flow
                </h3>
              </div>
              <p className="text-xs text-slate-500 mb-4">
                Audit deposits, disbursements, transfers, and net liquidity on the Master Account.
              </p>
              <div className="grid grid-cols-2 gap-2 mb-4">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={masterCashFlowDates.start}
                    onChange={e => setMasterCashFlowDates({ ...masterCashFlowDates, start: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={masterCashFlowDates.end}
                    onChange={e => setMasterCashFlowDates({ ...masterCashFlowDates, end: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => handleMasterCashFlow('view')}
                className="flex-1 py-2 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" /> Preview
              </button>
              <button
                onClick={() => handleMasterCashFlow('csv')}
                className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                onClick={() => handleMasterCashFlow('pdf')}
                className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
            </div>
          </div>
        )}

        {/* Negative Balances */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <TrendingDown className="w-5 h-5 text-rose-600" />
              <h3 className="font-bold text-slate-800 text-sm">Negative Balances</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Itemized report of all accounts holding an overdue negative balance.
            </p>
          </div>
          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              onClick={() => handleNegativeBalances('view')}
              className="flex-1 py-2 bg-rose-50 text-rose-700 hover:bg-rose-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              onClick={() => handleNegativeBalances('csv')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => handleNegativeBalances('pdf')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>

        {/* Grad Class */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <GraduationCap className="w-5 h-5 text-amber-600" />
              <h3 className="font-bold text-slate-800 text-sm">Graduation Class</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Filter balances and roster for a targeted graduation year cohort.
            </p>
            <input
              type="number"
              value={gradYear}
              onChange={e => setGradYear(e.target.value)}
              placeholder="e.g. 2026"
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none mb-4"
            />
          </div>
          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              onClick={() => handleGradClass('view')}
              className="flex-1 py-2 bg-amber-50 text-amber-800 hover:bg-amber-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              onClick={() => handleGradClass('csv')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => handleGradClass('pdf')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>

        {/* All Balances */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Users className="w-5 h-5 text-purple-600" />
              <h3 className="font-bold text-slate-800 text-sm">All Balances Roster</h3>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Complete snapshot of every account with customized sort ordering.
            </p>
            <select
              value={balanceSort}
              onChange={e => setBalanceSort(e.target.value as any)}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs outline-none mb-4 bg-white"
            >
              <option value="user">Sort by Parent Name</option>
              <option value="student">Sort by Student Name</option>
              <option value="gradYear">Sort by Grad Year</option>
            </select>
          </div>
          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              onClick={() => handleAllBalances('view')}
              className="flex-1 py-2 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              onClick={() => handleAllBalances('csv')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => handleAllBalances('pdf')}
              className="flex-1 py-2 bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>
      </div>

      {/* Preview Modal */}
      {previewData && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={() => setPreviewData(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/70">
              <h3 className="text-base font-bold text-slate-800 truncate pr-4">{previewData.title}</h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    if (previewData.customCsvContent) {
                      const dateStr = new Date().toISOString().split('T')[0];
                      downloadRawCSV(
                        previewData.filename || `Report_${dateStr}`,
                        previewData.customCsvContent
                      );
                    } else {
                      exportCSV(
                        previewData.filename || 'Report',
                        previewData.headers,
                        previewData.data,
                        previewData.summary
                      );
                    }
                    showToast?.(`Exported "${previewData.title}" to CSV.`);
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  title="Export this report to CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export to CSV</span>
                </button>
                <button
                  onClick={() => setPreviewData(null)}
                  className="text-slate-400 hover:text-slate-600 p-1.5 rounded-full hover:bg-slate-200/60 transition-colors cursor-pointer"
                  title="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {previewData.summary && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                  {previewData.summary.map((s, idx) => (
                    <div
                      key={idx}
                      className="bg-slate-50 p-3.5 rounded-xl border border-slate-200"
                    >
                      <div className="text-xs font-medium text-slate-500 mb-0.5">{s.label}</div>
                      <div className="text-lg font-bold text-slate-800">{s.value}</div>
                    </div>
                  ))}
                </div>
              )}

              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 font-semibold uppercase">
                    {previewData.headers.map((h, i) => (
                      <th key={i} className="px-3.5 py-2.5 border-b border-slate-200">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewData.data.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      {row.map((cell, j) => (
                        <td key={j} className="px-3.5 py-2.5 text-slate-700">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
