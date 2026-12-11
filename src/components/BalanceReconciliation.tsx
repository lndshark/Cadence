import React, { useState, useMemo, useRef } from 'react';
import {
  Scale,
  Upload,
  Download,
  Flag,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Search,
  X,
  FileSpreadsheet,
  CheckSquare,
  Square,
  RefreshCw,
} from 'lucide-react';
import { User, Transaction } from '../types/ledger';
import { formatCurrency, exportCSV, parseCSV } from '../utils/formatters';
import { apiToggleUserReview } from '../services/api';
import {
  detectReconciliationColumns,
  reconcileStudentBalances,
  ReconciliationRow,
} from '../utils/balanceReconciliation';

interface UploadedCsvSession {
  fileName: string;
  uploadedAt: string;
  headers: string[];
  rows: string[][];
  studentNameIndex: number;
  firstNameIndex: number;
  lastNameIndex: number;
  balanceIndex: number;
}

const SESSION_STORAGE_KEY = 'ledger_balance_reconciliation_session_v1';

function loadSavedSession(): UploadedCsvSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.fileName === 'string' &&
      Array.isArray(parsed.headers) &&
      Array.isArray(parsed.rows)
    ) {
      return parsed as UploadedCsvSession;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveSession(session: UploadedCsvSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage quota errors
  }
}

interface BalanceReconciliationProps {
  users: User[];
  transactions: Transaction[];
  activeUser?: User | null;
  onNavigateToUser?: (userId: string) => void;
  onReloadData?: () => Promise<void>;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const BalanceReconciliation: React.FC<BalanceReconciliationProps> = ({
  users,
  transactions,
  activeUser,
  onNavigateToUser,
  onReloadData,
  onShowToast,
}) => {
  const [session, setSession] = useState<UploadedCsvSession | null>(() => loadSavedSession());
  const [filterTab, setFilterTab] = useState<'discrepancies' | 'matched' | 'issues' | 'all'>(
    'discrepancies'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [flaggingIds, setFlaggingIds] = useState<Record<string, boolean>>({});
  const [isBatchFlagging, setIsBatchFlagging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const updateSession = (next: UploadedCsvSession | null) => {
    setSession(next);
    saveSession(next);
    setSelectedRowIds([]);
  };

  // Live comparison against latest ledger users & transactions
  const reconciliation = useMemo(() => {
    if (!session) return null;
    return reconcileStudentBalances({
      csvRows: session.rows,
      studentNameIndex: session.studentNameIndex,
      firstNameIndex: session.firstNameIndex,
      lastNameIndex: session.lastNameIndex,
      balanceIndex: session.balanceIndex,
      users,
      transactions,
    });
  }, [session, users, transactions]);

  const handleFileSelected = (file: File) => {
    setParseError(null);
    const reader = new FileReader();
    reader.onload = event => {
      try {
        const text = String(event.target?.result || '');
        const { headers, rows } = parseCSV(text);
        if (headers.length === 0 || rows.length === 0) {
          throw new Error('CSV file is empty or missing a header row and data rows.');
        }

        const detected = detectReconciliationColumns(headers);
        let studentNameIndex = detected.studentNameIndex;
        let firstNameIndex = detected.firstNameIndex;
        let lastNameIndex = detected.lastNameIndex;
        let balanceIndex = detected.balanceIndex;

        // Fallback if headers don't match standard names (e.g. a 2-column CSV)
        if (studentNameIndex === -1 && (firstNameIndex === -1 || lastNameIndex === -1)) {
          studentNameIndex = 0;
        }
        if (balanceIndex === -1 && headers.length >= 2) {
          balanceIndex = studentNameIndex === 0 ? 1 : 0;
        }

        const nextSession: UploadedCsvSession = {
          fileName: file.name,
          uploadedAt: new Date().toISOString(),
          headers,
          rows,
          studentNameIndex,
          firstNameIndex,
          lastNameIndex,
          balanceIndex,
        };

        updateSession(nextSession);
        setFilterTab('discrepancies');
        setSearchQuery('');
        onShowToast?.(`Loaded ${rows.length} row(s) from ${file.name} for reconciliation.`, 'info');
      } catch (err: any) {
        setParseError(err?.message || 'Failed to parse CSV file.');
      }
    };
    reader.readAsText(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
  };

  const handleDownloadSampleCsv = () => {
    const sampleRows: string[][] = [];
    const activeStudents: Array<{ name: string; balance: number }> = [];

    for (const u of users) {
      if (u.id === 'system_master_account') continue;
      for (const s of u.students || []) {
        if (!s.isInactive) {
          const bal = (u.students || []).length > 1 && s.balance !== undefined ? s.balance : u.balance;
          activeStudents.push({ name: s.name, balance: bal });
        }
      }
    }

    if (activeStudents.length > 0) {
      activeStudents.slice(0, 4).forEach((st, idx) => {
        // Slightly offset the second example so admin can see how discrepancies appear if testing
        const bal = idx === 1 ? st.balance + 25 : st.balance;
        sampleRows.push([st.name, bal.toFixed(2)]);
      });
    } else {
      sampleRows.push(
        ['Emily Smith', '125.00'],
        ['Marcus Jenkins', '-45.50'],
        ['Sofia Rodriguez', '0.00']
      );
    }

    exportCSV('balance_reconciliation_template', ['Student Name', 'Current Balance'], sampleRows);
    onShowToast?.('Downloaded sample balance reconciliation CSV template.', 'success');
  };

  const buildDiscrepancyReason = (rowsForUser: ReconciliationRow[]): string => {
    const parts = rowsForUser.map(r => {
      const diff = r.difference ?? 0;
      const diffStr = `${diff >= 0 ? '+' : ''}${formatCurrency(diff)}`;
      return `${r.studentName || r.csvStudentName} (CSV ${formatCurrency(r.uploadedBalance ?? 0)} vs Ledger ${formatCurrency(r.ledgerBalance ?? 0)}, diff ${diffStr})`;
    });
    return `Balance reconciliation discrepancy: ${parts.join('; ')}`;
  };

  const handleToggleFlagSingle = async (row: ReconciliationRow) => {
    if (!row.userId) return;
    const targetUserId = row.userId;
    const nextNeedsReview = !row.needsReview;

    setFlaggingIds(prev => ({ ...prev, [targetUserId]: true }));
    try {
      await apiToggleUserReview(targetUserId, {
        needsReview: nextNeedsReview,
        reason: nextNeedsReview ? buildDiscrepancyReason([row]) : undefined,
        authorName: activeUser?.name || 'System Admin',
      });
      await onReloadData?.();
      onShowToast?.(
        nextNeedsReview
          ? `Flagged ${row.parentName || row.studentName}'s account for review.`
          : `Cleared review flag from ${row.parentName || row.studentName}'s account.`,
        'success'
      );
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to update account review flag.', 'error');
    } finally {
      setFlaggingIds(prev => ({ ...prev, [targetUserId]: false }));
    }
  };

  const handleFlagRowsForReview = async (targetRows: ReconciliationRow[]) => {
    const flaggable = targetRows.filter(r => r.userId && r.status === 'discrepancy');
    if (flaggable.length === 0) return;

    // Group by parent userId so sibling discrepancies combine into a single detailed review note
    const byUserId = new Map<string, ReconciliationRow[]>();
    for (const r of flaggable) {
      if (!r.userId) continue;
      const list = byUserId.get(r.userId) || [];
      list.push(r);
      byUserId.set(r.userId, list);
    }

    setIsBatchFlagging(true);
    try {
      let flaggedCount = 0;
      for (const [userId, userRows] of byUserId.entries()) {
        await apiToggleUserReview(userId, {
          needsReview: true,
          reason: buildDiscrepancyReason(userRows),
          authorName: activeUser?.name || 'System Admin',
        });
        flaggedCount++;
      }
      await onReloadData?.();
      setSelectedRowIds([]);
      onShowToast?.(
        `Flagged ${flaggedCount} account${flaggedCount === 1 ? '' : 's'} with balance discrepancies for further review.`,
        'success'
      );
    } catch (err: any) {
      onShowToast?.(err?.message || 'Failed to flag accounts for review.', 'error');
    } finally {
      setIsBatchFlagging(false);
    }
  };

  const displayedRows = useMemo(() => {
    if (!reconciliation) return [];
    let base: ReconciliationRow[] = [];
    if (filterTab === 'discrepancies') base = reconciliation.discrepancies;
    else if (filterTab === 'matched') base = reconciliation.matched;
    else if (filterTab === 'issues') base = reconciliation.unmatchedOrInvalid;
    else base = reconciliation.rows;

    if (!searchQuery.trim()) return base;
    const q = searchQuery.toLowerCase();
    return base.filter(
      r =>
        r.csvStudentName.toLowerCase().includes(q) ||
        (r.studentName && r.studentName.toLowerCase().includes(q)) ||
        (r.parentName && r.parentName.toLowerCase().includes(q)) ||
        (r.email && r.email.toLowerCase().includes(q))
    );
  }, [reconciliation, filterTab, searchQuery]);

  const selectableDisplayedDiscrepancies = useMemo(
    () => displayedRows.filter(r => r.status === 'discrepancy' && r.userId),
    [displayedRows]
  );

  const allSelectableChecked =
    selectableDisplayedDiscrepancies.length > 0 &&
    selectableDisplayedDiscrepancies.every(r => selectedRowIds.includes(r.id));

  const handleToggleSelectAll = () => {
    if (allSelectableChecked) {
      setSelectedRowIds([]);
    } else {
      setSelectedRowIds(selectableDisplayedDiscrepancies.map(r => r.id));
    }
  };

  const handleToggleSelectRow = (rowId: string) => {
    setSelectedRowIds(prev =>
      prev.includes(rowId) ? prev.filter(id => id !== rowId) : [...prev, rowId]
    );
  };

  const handleExportDiscrepancies = () => {
    if (!reconciliation) return;
    const rowsToExport =
      filterTab === 'discrepancies' ? reconciliation.discrepancies : displayedRows;

    const headers = [
      'CSV Row',
      'CSV Student Name',
      'Matched Student',
      'Parent Account',
      'Status',
      'Uploaded Balance',
      'Ledger Balance',
      'Difference (Ledger - CSV)',
      'Flagged for Review',
      'Notes',
    ];

    const data = rowsToExport.map(r => [
      r.rowNumber,
      r.csvStudentName,
      r.studentName || '—',
      r.parentName || '—',
      r.status === 'discrepancy'
        ? 'Discrepancy'
        : r.status === 'matched'
        ? 'Matched'
        : r.status === 'unmatched'
        ? 'Not Found'
        : r.status === 'ambiguous'
        ? 'Ambiguous Match'
        : 'Invalid Row',
      r.uploadedBalance !== null ? r.uploadedBalance.toFixed(2) : r.rawBalanceText,
      r.ledgerBalance !== undefined ? r.ledgerBalance.toFixed(2) : '—',
      r.difference !== undefined ? r.difference.toFixed(2) : '—',
      r.userId ? (r.needsReview ? 'Yes' : 'No') : '—',
      r.errorMessage || (r.isInactive ? 'Inactive student' : ''),
    ]);

    exportCSV(
      `Balance_Reconciliation_${new Date().toISOString().slice(0, 10)}`,
      headers,
      data,
      [
        { label: 'Source File', value: session?.fileName || 'Uploaded CSV' },
        { label: 'Discrepancies Found', value: String(reconciliation.discrepancies.length) },
        { label: 'Matched Balances', value: String(reconciliation.matched.length) },
        { label: 'Unmatched / Issues', value: String(reconciliation.unmatchedOrInvalid.length) },
        {
          label: 'Total Absolute Variance',
          value: formatCurrency(reconciliation.totalAbsoluteVariance),
        },
      ]
    );
  };

  const unflaggedDiscrepanciesCount = useMemo(
    () => (reconciliation?.discrepancies || []).filter(r => r.userId && !r.needsReview).length,
    [reconciliation]
  );

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* Upload / Column Mapping Card */}
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Scale className="w-5 h-5 text-blue-600" />
              <span>Balance Reconciliation</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a CSV containing student names and current balances to compare against live
              ledger balances and flag discrepancies for review.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Sample CSV</span>
            </button>
            {session && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload New CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateSession(null);
                    setParseError(null);
                  }}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </>
            )}
          </div>
        </div>

        {parseError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {parseError}
            </span>
            <button onClick={() => setParseError(null)} className="p-1 hover:opacity-70">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!session ? (
          <div
            onDragOver={e => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-blue-500 bg-blue-50/70'
                : 'border-slate-200 hover:border-blue-400 hover:bg-slate-50/70'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              Drop a student balances CSV here, or click to browse
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Supports columns such as <code className="bg-slate-100 px-1.5 py-0.5 rounded">Student Name</code>{' '}
              (or <code className="bg-slate-100 px-1.5 py-0.5 rounded">First Name</code> +{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">Last Name</code>) and{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">Current Balance</code>. Handles
              <code className="bg-slate-100 px-1.5 py-0.5 rounded ml-1">$</code>, commas, negatives, and{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">($12.50)</code> formats.
            </p>
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-lg bg-blue-100 text-blue-700 shrink-0">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 truncate">{session.fileName}</p>
                <p className="text-[11px] text-slate-500">
                  {session.rows.length} row{session.rows.length === 1 ? '' : 's'} compared live against
                  current ledger balances
                </p>
              </div>
            </div>

            {/* Inline Column Mapping Controls */}
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5">
                <label className="text-slate-500 font-medium whitespace-nowrap">Student Column:</label>
                <select
                  value={
                    session.studentNameIndex >= 0
                      ? String(session.studentNameIndex)
                      : session.firstNameIndex >= 0 && session.lastNameIndex >= 0
                      ? '__split__'
                      : '-1'
                  }
                  onChange={e => {
                    const val = e.target.value;
                    if (val === '__split__') {
                      updateSession({ ...session, studentNameIndex: -1 });
                    } else {
                      updateSession({ ...session, studentNameIndex: Number(val) });
                    }
                  }}
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {session.firstNameIndex >= 0 && session.lastNameIndex >= 0 && (
                    <option value="__split__">
                      {session.headers[session.firstNameIndex]} + {session.headers[session.lastNameIndex]}
                    </option>
                  )}
                  {session.headers.map((h, idx) => (
                    <option key={`name-${idx}`} value={idx}>
                      {h || `Column ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="text-slate-500 font-medium whitespace-nowrap">Balance Column:</label>
                <select
                  value={session.balanceIndex}
                  onChange={e =>
                    updateSession({ ...session, balanceIndex: Number(e.target.value) })
                  }
                  className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {session.headers.map((h, idx) => (
                    <option key={`bal-${idx}`} value={idx}>
                      {h || `Column ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Results Section */}
      {session && reconciliation && (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl p-4 border border-rose-200/80 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-700">
                  Discrepancies
                </span>
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-rose-700">
                  {reconciliation.discrepancies.length}
                </span>
                <span className="text-xs text-slate-500">
                  variance {formatCurrency(reconciliation.totalAbsoluteVariance)}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-emerald-200/80 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                  Matched
                </span>
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-emerald-700">
                  {reconciliation.matched.length}
                </span>
                <span className="text-xs text-slate-500">exact to the cent</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-amber-200/80 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
                  Unmatched / Issues
                </span>
                <AlertCircle className="w-4 h-4 text-amber-500" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-amber-700">
                  {reconciliation.unmatchedOrInvalid.length}
                </span>
                <span className="text-xs text-slate-500">not found or invalid</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Rows Checked
                </span>
                <RefreshCw className="w-4 h-4 text-blue-500" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-800">
                  {reconciliation.rows.length}
                </span>
                <span className="text-xs text-slate-500">live ledger sync</span>
              </div>
            </div>
          </div>

          {/* Table Card */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
            {/* Filter Bar & Batch Flag Actions */}
            <div className="p-4 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/50">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      id: 'discrepancies',
                      label: 'Discrepancies',
                      count: reconciliation.discrepancies.length,
                      activeClass: 'bg-rose-600 text-white',
                    },
                    {
                      id: 'matched',
                      label: 'Matched',
                      count: reconciliation.matched.length,
                      activeClass: 'bg-emerald-600 text-white',
                    },
                    {
                      id: 'issues',
                      label: 'Unmatched / Issues',
                      count: reconciliation.unmatchedOrInvalid.length,
                      activeClass: 'bg-amber-600 text-white',
                    },
                    {
                      id: 'all',
                      label: 'All Rows',
                      count: reconciliation.rows.length,
                      activeClass: 'bg-slate-800 text-white',
                    },
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setFilterTab(tab.id);
                      setSelectedRowIds([]);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                      filterTab === tab.id
                        ? tab.activeClass
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        filterTab === tab.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filter student or parent..."
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-blue-500 w-48"
                  />
                </div>

                {selectedRowIds.length > 0 && (
                  <button
                    type="button"
                    disabled={isBatchFlagging}
                    onClick={() =>
                      handleFlagRowsForReview(
                        reconciliation.discrepancies.filter(r => selectedRowIds.includes(r.id))
                      )
                    }
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Flag Selected ({selectedRowIds.length})</span>
                  </button>
                )}

                {reconciliation.discrepancies.length > 0 && (
                  <button
                    type="button"
                    disabled={isBatchFlagging}
                    onClick={() => handleFlagRowsForReview(reconciliation.discrepancies)}
                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-800 border border-amber-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Flag all discrepant accounts for further review with balance variance notes"
                  >
                    <Flag className="w-3.5 h-3.5 fill-amber-500 text-amber-700" />
                    <span>
                      {isBatchFlagging
                        ? 'Flagging...'
                        : unflaggedDiscrepanciesCount > 0
                        ? `Flag All Discrepancies (${reconciliation.discrepancies.length})`
                        : `Update All Discrepancy Flags (${reconciliation.discrepancies.length})`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExportDiscrepancies}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Results Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                    <th className="px-4 py-3 w-10">
                      {selectableDisplayedDiscrepancies.length > 0 && (
                        <button
                          type="button"
                          onClick={handleToggleSelectAll}
                          className="p-0.5 cursor-pointer"
                          title={allSelectableChecked ? 'Deselect all' : 'Select all discrepancies'}
                        >
                          {allSelectableChecked ? (
                            <CheckSquare className="w-4 h-4 text-blue-600" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      )}
                    </th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Parent / Account</th>
                    <th className="px-4 py-3 text-right">Uploaded Balance</th>
                    <th className="px-4 py-3 text-right">Ledger Balance</th>
                    <th className="px-4 py-3 text-right">Difference</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {displayedRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-10 text-center">
                        {filterTab === 'discrepancies' && reconciliation.discrepancies.length === 0 ? (
                          <div className="flex flex-col items-center gap-2 text-emerald-700">
                            <CheckCircle2 className="w-7 h-7 text-emerald-500" />
                            <p className="font-semibold text-sm">
                              All matched student balances are reconciled!
                            </p>
                            <p className="text-xs text-slate-500">
                              Zero discrepancies found across {reconciliation.matched.length} matched
                              student{reconciliation.matched.length === 1 ? '' : 's'}.
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No rows match the current filter.</span>
                        )}
                      </td>
                    </tr>
                  ) : (
                    displayedRows.map(row => {
                      const isDiscrepancy = row.status === 'discrepancy';
                      const isMatched = row.status === 'matched';
                      const isSelected = selectedRowIds.includes(row.id);
                      const isFlaggingRow = row.userId ? Boolean(flaggingIds[row.userId]) : false;

                      return (
                        <tr
                          key={row.id}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            isSelected ? 'bg-amber-50/40' : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            {isDiscrepancy && row.userId ? (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleToggleSelectRow(row.id)}
                                className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                              />
                            ) : (
                              <span className="text-[10px] text-slate-400">#{row.rowNumber}</span>
                            )}
                          </td>

                          {/* Student cell with dashboard hyperlink */}
                          <td className="px-4 py-3">
                            {row.userId && onNavigateToUser ? (
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToUser(row.userId!)}
                                    className="font-semibold text-blue-600 hover:text-blue-800 hover:underline inline-flex items-center gap-1 text-left cursor-pointer"
                                    title={`Open ${row.studentName || row.csvStudentName}'s account dashboard`}
                                  >
                                    <span>{row.studentName || row.csvStudentName}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                                  </button>
                                  {row.isInactive && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-medium">
                                      Inactive
                                    </span>
                                  )}
                                  {row.isDuplicateInCsv && (
                                    <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-medium">
                                      Duplicate CSV Row
                                    </span>
                                  )}
                                </div>
                                {row.needsReview && (
                                  <span
                                    className="inline-flex items-center gap-1 text-[10px] text-amber-800 font-medium"
                                    title={row.reviewReason || 'Flagged for further review'}
                                  >
                                    <Flag className="w-2.5 h-2.5 fill-amber-500 text-amber-700 shrink-0" />
                                    <span className="truncate max-w-[260px]">
                                      {row.reviewReason || 'Flagged for review'}
                                    </span>
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-col gap-0.5">
                                <span className="font-semibold text-slate-700">
                                  {row.csvStudentName || '(Blank Name)'}
                                </span>
                                <span className="text-[11px] text-amber-700">{row.errorMessage}</span>
                                {row.status === 'ambiguous' && row.ambiguousCandidates && onNavigateToUser && (
                                  <div className="flex flex-wrap gap-1.5 mt-1">
                                    {row.ambiguousCandidates.map(cand => (
                                      <button
                                        key={cand.studentId}
                                        type="button"
                                        onClick={() => onNavigateToUser(cand.userId)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-semibold cursor-pointer"
                                      >
                                        <span>
                                          {cand.studentName} ({cand.parentName}: {formatCurrency(cand.ledgerBalance)})
                                        </span>
                                        <ExternalLink className="w-2.5 h-2.5" />
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Parent / Account */}
                          <td className="px-4 py-3 text-slate-600">
                            {row.userId ? (
                              <div>
                                <div className="font-medium text-slate-700">{row.parentName}</div>
                                {row.email && (
                                  <div className="text-[11px] text-slate-400">{row.email}</div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          {/* Uploaded Balance */}
                          <td className="px-4 py-3 text-right font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {row.uploadedBalance !== null ? (
                              formatCurrency(row.uploadedBalance)
                            ) : (
                              <span className="text-rose-600 font-sans">
                                {row.rawBalanceText || 'Missing'}
                              </span>
                            )}
                          </td>

                          {/* Ledger Balance */}
                          <td className="px-4 py-3 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {row.ledgerBalance !== undefined ? formatCurrency(row.ledgerBalance) : '—'}
                          </td>

                          {/* Difference */}
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {isDiscrepancy && row.difference !== undefined ? (
                              <div>
                                <span
                                  className={`font-mono font-bold ${
                                    row.difference > 0 ? 'text-blue-700' : 'text-rose-600'
                                  }`}
                                >
                                  {row.difference > 0 ? '+' : ''}
                                  {formatCurrency(row.difference)}
                                </span>
                                <div className="text-[10px] text-slate-400">
                                  {row.difference > 0 ? 'Ledger higher' : 'Ledger lower'}
                                </div>
                              </div>
                            ) : isMatched ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                Matched
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-semibold">
                                {row.status === 'unmatched'
                                  ? 'Not Found'
                                  : row.status === 'ambiguous'
                                  ? 'Ambiguous'
                                  : 'Invalid'}
                              </span>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {row.userId ? (
                              <div className="inline-flex items-center gap-1.5">
                                {isDiscrepancy && (
                                  <button
                                    type="button"
                                    disabled={isFlaggingRow}
                                    onClick={() => handleToggleFlagSingle(row)}
                                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 ${
                                      row.needsReview
                                        ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300'
                                        : 'bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-800 border-slate-200 hover:border-amber-300'
                                    }`}
                                    title={
                                      row.needsReview
                                        ? 'Account flagged for review — click to clear flag'
                                        : 'Flag this account for further review'
                                    }
                                  >
                                    <Flag
                                      className={`w-3 h-3 ${
                                        row.needsReview
                                          ? 'fill-amber-500 text-amber-700'
                                          : 'text-slate-400'
                                      }`}
                                    />
                                    <span>{row.needsReview ? 'Flagged' : 'Flag Review'}</span>
                                  </button>
                                )}
                                {onNavigateToUser && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToUser(row.userId!)}
                                    className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                                    title={`Go to ${row.studentName || row.parentName}'s dashboard to reconcile`}
                                  >
                                    <span>Dashboard</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
