import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Calendar,
  Layers,
  BarChart3,
  ChevronDown,
  Filter,
  FileSpreadsheet,
  CalendarRange,
} from 'lucide-react';
import { Transaction, SiteSettings, User } from '../types/ledger';
import { formatCurrency, exportCSV, formatDate } from '../utils/formatters';
import {
  getEffectiveFiscalYear,
  formatFiscalYearLabel,
  parseFiscalYearStart,
} from '../utils/fiscalYear';

export interface DashboardWidgetProps {
  transactions: Transaction[];
  siteSettings: SiteSettings;
  users?: User[];
  className?: string;
  onNavigateToLedger?: () => void;
}

interface MonthlyDataPoint {
  key: string;
  year: number;
  monthIndex: number;
  monthName: string;
  shortName: string;
  credits: number;
  debits: number;
  net: number;
  creditCount: number;
  debitCount: number;
  totalCount: number;
}

export const DashboardWidget: React.FC<DashboardWidgetProps> = ({
  transactions,
  siteSettings,
  users = [],
  className = '',
  onNavigateToLedger,
}) => {
  const [chartType, setChartType] = useState<'bar' | 'stacked' | 'area'>('bar');
  // Default to master account for organizational cash flow when master account is enabled
  const [accountScope, setAccountScope] = useState<'master' | 'students'>(
    siteSettings?.masterAccountEnabled === false ? 'students' : 'master'
  );
  const [showTable, setShowTable] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(true);
  const [rangePreset, setRangePreset] = useState<'full' | 'ytd' | 'q1' | 'q2' | 'q3' | 'q4' | 'custom'>('full');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');

  const fiscalYearStart = siteSettings?.fiscalYearStart || '07-01';

  // Lookup structures for identifying transactions tied to inactive students/accounts
  const { inactiveStudentIds, allInactiveUserIds, txById } = useMemo(() => {
    const inactiveSids = new Set<string>();
    const allInactiveUids = new Set<string>();

    for (const u of users) {
      if (u.id === 'system_master_account') continue;
      const students = u.students || [];
      for (const s of students) {
        if (s.isInactive) {
          inactiveSids.add(s.id);
        }
      }
      if (students.length > 0 && students.every(s => Boolean(s.isInactive))) {
        allInactiveUids.add(u.id);
      }
    }

    const txMap = new Map<string, Transaction>();
    for (const t of transactions) {
      txMap.set(t.id, t);
    }

    return {
      inactiveStudentIds: inactiveSids,
      allInactiveUserIds: allInactiveUids,
      txById: txMap,
    };
  }, [users, transactions]);

  const scopedTransactions = useMemo(() => {
    if (includeInactive) return transactions;
    return transactions.filter(t => {
      if (t.studentId && inactiveStudentIds.has(t.studentId)) {
        return false;
      }
      if (t.userId === 'system_master_account') {
        if (t.originalTxId) {
          const orig = txById.get(t.originalTxId);
          if (orig) {
            if (orig.studentId && inactiveStudentIds.has(orig.studentId)) return false;
            if (!orig.studentId && allInactiveUserIds.has(orig.userId)) return false;
          }
        }
        return true;
      }
      if (!t.studentId && allInactiveUserIds.has(t.userId)) {
        return false;
      }
      return true;
    });
  }, [transactions, includeInactive, inactiveStudentIds, allInactiveUserIds, txById]);

  // Compute fiscal year boundaries
  const fiscalYearsList = useMemo(() => {
    const { startMonth: m, startDay: d } = parseFiscalYearStart(fiscalYearStart);

    // Scan all transactions to find span of years (honoring manual fiscal year overrides)
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const currentDay = now.getDate();

    let currentFyStartYear = currentYear;
    if (currentMonth < m || (currentMonth === m && currentDay < d)) {
      currentFyStartYear--;
    }

    const yearsSet = new Set<number>();
    yearsSet.add(currentFyStartYear + 1); // Next FY
    yearsSet.add(currentFyStartYear);     // Current FY
    yearsSet.add(currentFyStartYear - 1); // Previous FY
    yearsSet.add(currentFyStartYear - 2);

    transactions.forEach(tx => {
      if (!tx.date && tx.fiscalYear == null) return;
      const fyY = getEffectiveFiscalYear(tx, fiscalYearStart);
      if (Number.isInteger(fyY)) {
        yearsSet.add(fyY);
      }
    });

    const sortedYears = Array.from(yearsSet).sort((a, b) => b - a);
    return {
      currentFyStartYear,
      sortedYears,
      startMonth: m,
      startDay: d,
    };
  }, [fiscalYearStart, transactions]);

  const [selectedFyStartYear, setSelectedFyStartYear] = useState<number>(
    fiscalYearsList.currentFyStartYear
  );

  // Sync if current fiscal year changes
  React.useEffect(() => {
    setSelectedFyStartYear(fiscalYearsList.currentFyStartYear);
  }, [fiscalYearsList.currentFyStartYear]);

  // Compute defined date range and FY bounds
  const { definedRangeStart, definedRangeEnd, rangeLabel, fyStart, fyEnd } = useMemo(() => {
    const { startMonth, startDay } = fiscalYearsList;
    const fyStartDate = new Date(selectedFyStartYear, startMonth - 1, startDay, 0, 0, 0, 0);
    const fyEndDate = new Date(selectedFyStartYear + 1, startMonth - 1, startDay, 0, 0, 0, 0);
    fyEndDate.setMilliseconds(fyEndDate.getMilliseconds() - 1);

    if (rangePreset === 'ytd') {
      const now = new Date();
      const effectiveEnd =
        now.getTime() > fyEndDate.getTime()
          ? fyEndDate
          : now.getTime() < fyStartDate.getTime()
          ? fyStartDate
          : now;
      return {
        definedRangeStart: fyStartDate,
        definedRangeEnd: effectiveEnd,
        rangeLabel: 'Year to Date (YTD)',
        fyStart: fyStartDate,
        fyEnd: fyEndDate,
      };
    }

    if (rangePreset === 'q1') {
      const q1End = new Date(selectedFyStartYear, startMonth - 1 + 3, startDay, 0, 0, 0, 0);
      q1End.setMilliseconds(q1End.getMilliseconds() - 1);
      return {
        definedRangeStart: fyStartDate,
        definedRangeEnd: q1End,
        rangeLabel: 'Q1',
        fyStart: fyStartDate,
        fyEnd: fyEndDate,
      };
    }

    if (rangePreset === 'q2') {
      const q2Start = new Date(selectedFyStartYear, startMonth - 1 + 3, startDay, 0, 0, 0, 0);
      const q2End = new Date(selectedFyStartYear, startMonth - 1 + 6, startDay, 0, 0, 0, 0);
      q2End.setMilliseconds(q2End.getMilliseconds() - 1);
      return {
        definedRangeStart: q2Start,
        definedRangeEnd: q2End,
        rangeLabel: 'Q2',
        fyStart: fyStartDate,
        fyEnd: fyEndDate,
      };
    }

    if (rangePreset === 'q3') {
      const q3Start = new Date(selectedFyStartYear, startMonth - 1 + 6, startDay, 0, 0, 0, 0);
      const q3End = new Date(selectedFyStartYear, startMonth - 1 + 9, startDay, 0, 0, 0, 0);
      q3End.setMilliseconds(q3End.getMilliseconds() - 1);
      return {
        definedRangeStart: q3Start,
        definedRangeEnd: q3End,
        rangeLabel: 'Q3',
        fyStart: fyStartDate,
        fyEnd: fyEndDate,
      };
    }

    if (rangePreset === 'q4') {
      const q4Start = new Date(selectedFyStartYear, startMonth - 1 + 9, startDay, 0, 0, 0, 0);
      return {
        definedRangeStart: q4Start,
        definedRangeEnd: fyEndDate,
        rangeLabel: 'Q4',
        fyStart: fyStartDate,
        fyEnd: fyEndDate,
      };
    }

    if (rangePreset === 'custom') {
      const cStart = customStartDate ? new Date(customStartDate + 'T00:00:00') : fyStartDate;
      const cEnd = customEndDate ? new Date(customEndDate + 'T23:59:59.999') : fyEndDate;
      return {
        definedRangeStart: isNaN(cStart.getTime()) ? fyStartDate : cStart,
        definedRangeEnd: isNaN(cEnd.getTime()) ? fyEndDate : cEnd,
        rangeLabel: 'Custom Range',
        fyStart: fyStartDate,
        fyEnd: fyEndDate,
      };
    }

    return {
      definedRangeStart: fyStartDate,
      definedRangeEnd: fyEndDate,
      rangeLabel: 'Full Fiscal Year',
      fyStart: fyStartDate,
      fyEnd: fyEndDate,
    };
  }, [fiscalYearsList, selectedFyStartYear, rangePreset, customStartDate, customEndDate]);

  // Helper: determine whether a transaction belongs in the active Fiscal Year / Range filter.
  // For FY-scoped presets (Full FY, YTD, Q1-Q4), manual tx.fiscalYear overrides take precedence over tx.date:
  //   - Transactions assigned to another FY are excluded even if their calendar date falls in this FY.
  //   - Transactions assigned to this FY whose calendar date precedes/follows the FY boundaries
  //     are clamped to Month 1 (Q1) or Month 12 (Q4) so monthly bars always reconcile 100% with totals.
  // For 'custom' date range, filtering is strictly by calendar transaction date.
  const isTxInSelectedRange = React.useCallback(
    (t: Transaction): boolean => {
      if (!t.date) return false;
      const txDate = new Date(t.date);
      if (isNaN(txDate.getTime())) return false;
      const txTime = txDate.getTime();

      if (rangePreset === 'custom') {
        return txTime >= definedRangeStart.getTime() && txTime <= definedRangeEnd.getTime();
      }

      const effectiveFy = getEffectiveFiscalYear(t, fiscalYearStart);
      if (effectiveFy !== selectedFyStartYear) {
        return false;
      }

      if (rangePreset === 'full') {
        return true;
      }

      const clampedTime =
        txTime < fyStart.getTime()
          ? fyStart.getTime()
          : txTime > fyEnd.getTime()
          ? fyEnd.getTime()
          : txTime;

      return clampedTime >= definedRangeStart.getTime() && clampedTime <= definedRangeEnd.getTime();
    },
    [rangePreset, definedRangeStart, definedRangeEnd, fiscalYearStart, selectedFyStartYear, fyStart, fyEnd]
  );

  // Master Account Credits within defined range
  const masterCreditsInRange = useMemo(() => {
    return scopedTransactions.filter(
      t => t.userId === 'system_master_account' && t.type === 'credit' && isTxInSelectedRange(t)
    );
  }, [scopedTransactions, isTxInSelectedRange]);

  const masterCreditsTotal = useMemo(() => {
    return masterCreditsInRange.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [masterCreditsInRange]);
  const masterCreditsCount = masterCreditsInRange.length;

  // Master Account Debits within defined range
  const masterDebitsInRange = useMemo(() => {
    return scopedTransactions.filter(
      t => t.userId === 'system_master_account' && t.type === 'debit' && isTxInSelectedRange(t)
    );
  }, [scopedTransactions, isTxInSelectedRange]);

  const masterDebitsTotal = useMemo(() => {
    return masterDebitsInRange.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [masterDebitsInRange]);
  const masterDebitsCount = masterDebitsInRange.length;

  // Student Account Credits within defined range
  const studentCreditsInRange = useMemo(() => {
    return scopedTransactions.filter(
      t => t.userId !== 'system_master_account' && t.type === 'credit' && isTxInSelectedRange(t)
    );
  }, [scopedTransactions, isTxInSelectedRange]);

  const studentCreditsTotal = useMemo(() => {
    return studentCreditsInRange.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [studentCreditsInRange]);
  const studentCreditsCount = studentCreditsInRange.length;

  // Student Account Debits within defined range
  const studentDebitsInRange = useMemo(() => {
    return scopedTransactions.filter(
      t => t.userId !== 'system_master_account' && t.type === 'debit' && isTxInSelectedRange(t)
    );
  }, [scopedTransactions, isTxInSelectedRange]);

  const studentDebitsTotal = useMemo(() => {
    return studentDebitsInRange.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
  }, [studentDebitsInRange]);
  const studentDebitsCount = studentDebitsInRange.length;

  // Filter transactions based on scope and defined date range
  const filteredTxs = useMemo(() => {
    return scopedTransactions.filter(t => {
      if (accountScope === 'students' && t.userId === 'system_master_account') {
        return false;
      }
      if (accountScope === 'master' && t.userId !== 'system_master_account') {
        return false;
      }
      return isTxInSelectedRange(t);
    });
  }, [scopedTransactions, accountScope, isTxInSelectedRange]);

  // Compute the 12 months data points for the selected fiscal year
  const chartData = useMemo(() => {
    const { startMonth } = fiscalYearsList;
    const monthNames = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const monthShort = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    const points: MonthlyDataPoint[] = [];

    // 12 months sequence
    for (let i = 0; i < 12; i++) {
      const monthIdx = (startMonth - 1 + i) % 12; // 0..11
      const calYear = selectedFyStartYear + Math.floor((startMonth - 1 + i) / 12);
      const key = `${calYear}-${String(monthIdx + 1).padStart(2, '0')}`;

      points.push({
        key,
        year: calYear,
        monthIndex: monthIdx,
        monthName: `${monthNames[monthIdx]} ${calYear}`,
        shortName: `${monthShort[monthIdx]} '${String(calYear).slice(-2)}`,
        credits: 0,
        debits: 0,
        net: 0,
        creditCount: 0,
        debitCount: 0,
        totalCount: 0,
      });
    }

    const pointMap = new Map<string, MonthlyDataPoint>();
    points.forEach(p => pointMap.set(p.key, p));

    // Aggregate transactions (clamping manual FY overrides outside calendar bounds to first/last month)
    filteredTxs.forEach(tx => {
      if (!tx.date) return;
      const d = new Date(tx.date);
      if (isNaN(d.getTime())) return;

      let point: MonthlyDataPoint | undefined;
      if (rangePreset !== 'custom' && d.getTime() < fyStart.getTime()) {
        point = points[0];
      } else if (rangePreset !== 'custom' && d.getTime() > fyEnd.getTime()) {
        point = points[points.length - 1];
      } else {
        const txYear = d.getFullYear();
        const txMonth = d.getMonth() + 1;
        const key = `${txYear}-${String(txMonth).padStart(2, '0')}`;
        point = pointMap.get(key);
      }

      if (point) {
        const amt = Number(tx.amount) || 0;
        if (tx.type === 'credit') {
          point.credits += amt;
          point.creditCount += 1;
        } else if (tx.type === 'debit') {
          point.debits += amt;
          point.debitCount += 1;
        }
        point.totalCount += 1;
        point.net = point.credits - point.debits;
      }
    });

    // Round values
    return points.map(p => ({
      ...p,
      credits: Math.round(p.credits * 100) / 100,
      debits: Math.round(p.debits * 100) / 100,
      net: Math.round(p.net * 100) / 100,
    }));
  }, [filteredTxs, selectedFyStartYear, fiscalYearsList, rangePreset, fyStart, fyEnd]);

  // Overall FY summary stats: Total Credits reflects Master Account credits when mirroring is active or scope is 'master', otherwise Student credits
  const summaryTotals = useMemo(() => {
    const isMasterEnabled = siteSettings?.masterAccountEnabled !== false;
    const isMirroringEnabled = siteSettings?.masterAccountMirroring !== false;
    const useMasterCredits = isMasterEnabled && (accountScope === 'master' || isMirroringEnabled);

    const totalCredits = useMasterCredits ? masterCreditsTotal : studentCreditsTotal;
    const totalCreditsCount = useMasterCredits ? masterCreditsCount : studentCreditsCount;

    // Total Debits matches active scope (master expenses vs student fees)
    const totalDebits = accountScope === 'master' ? masterDebitsTotal : studentDebitsTotal;
    const totalDebitsCount = accountScope === 'master' ? masterDebitsCount : studentDebitsCount;

    const net = totalCredits - totalDebits;

    return {
      totalCredits,
      totalDebits,
      net,
      totalCreditsCount,
      totalDebitsCount,
      totalTransactions: totalCreditsCount + totalDebitsCount,
      useMasterCredits,
      masterCreditsTotal,
      masterCreditsCount,
      masterDebitsTotal,
      masterDebitsCount,
      studentCreditsTotal,
      studentCreditsCount,
      studentDebitsTotal,
      studentDebitsCount,
    };
  }, [
    siteSettings?.masterAccountEnabled,
    siteSettings?.masterAccountMirroring,
    masterCreditsTotal,
    masterCreditsCount,
    masterDebitsTotal,
    masterDebitsCount,
    studentCreditsTotal,
    studentCreditsCount,
    studentDebitsTotal,
    studentDebitsCount,
    accountScope,
  ]);

  // Export CSV of figures
  const handleExportCSV = () => {
    const fyLabel = `FY_${selectedFyStartYear}_${selectedFyStartYear + 1}_${rangePreset}`;
    const headers = [
      'Month',
      'Calendar Year',
      'Total Credits ($)',
      'Total Debits ($)',
      'Net Cash Flow ($)',
      'Credit Count',
      'Debit Count',
      'Total Transactions',
    ];
    const data = chartData.map(p => [
      p.monthName,
      p.year,
      p.credits.toFixed(2),
      p.debits.toFixed(2),
      p.net.toFixed(2),
      p.creditCount,
      p.debitCount,
      p.totalCount,
    ]);
    const summary = [
      { label: 'Fiscal Year', value: `FY ${selectedFyStartYear} - ${selectedFyStartYear + 1}` },
      { label: 'Range Filter', value: `${rangeLabel} (${formatDate(definedRangeStart.toISOString())} to ${formatDate(definedRangeEnd.toISOString())})` },
      { label: 'Active Scope', value: accountScope.toUpperCase() },
      { label: 'Inactive Accounts', value: includeInactive ? 'Included' : 'Excluded' },
      {
        label: summaryTotals.useMasterCredits
          ? 'Total Credits (All Master Account Credits)'
          : 'Total Credits (Student Account Credits)',
        value: formatCurrency(summaryTotals.totalCredits),
      },
      {
        label: summaryTotals.useMasterCredits
          ? 'Total Master Credit Tx Count'
          : 'Total Student Credit Tx Count',
        value: summaryTotals.totalCreditsCount.toString(),
      },
      { label: 'Total Debits', value: formatCurrency(summaryTotals.totalDebits) },
      { label: 'Net Cash Flow', value: formatCurrency(summaryTotals.net) },
      { label: 'Total Transactions', value: summaryTotals.totalTransactions.toString() },
    ];
    exportCSV(`${fyLabel}_monthly_credits_vs_debits.csv`, headers, data, summary);
  };

  // Custom Recharts Tooltip
  const CustomTooltip = ({ active, payload, label }: any) => {
    if (active && payload && payload.length) {
      const dataPoint: MonthlyDataPoint = payload[0]?.payload;
      if (!dataPoint) return null;
      return (
        <div className="bg-slate-900/95 backdrop-blur-sm text-white px-4 py-3 rounded-xl shadow-xl border border-slate-700/60 text-xs min-w-[200px] z-50">
          <p className="font-bold text-slate-100 text-sm mb-2 border-b border-slate-700 pb-1 flex items-center justify-between">
            <span>{dataPoint.monthName}</span>
            <span className="text-[10px] text-slate-400 font-normal">
              {dataPoint.totalCount} txns
            </span>
          </p>
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-emerald-400">
              <span className="flex items-center gap-1.5 font-medium">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                Credits:
              </span>
              <span className="font-bold">
                {formatCurrency(dataPoint.credits)} ({dataPoint.creditCount})
              </span>
            </div>
            <div className="flex justify-between items-center text-rose-400">
              <span className="flex items-center gap-1.5 font-medium">
                <span className="w-2 h-2 rounded-full bg-rose-400" />
                Debits:
              </span>
              <span className="font-bold">
                {formatCurrency(dataPoint.debits)} ({dataPoint.debitCount})
              </span>
            </div>
            <div className="pt-2 mt-1 border-t border-slate-700/80 flex justify-between items-center">
              <span className="text-slate-300 font-semibold">Monthly Net:</span>
              <span
                className={`font-bold ${
                  dataPoint.net >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {dataPoint.net >= 0 ? '+' : ''}
                {formatCurrency(dataPoint.net)}
              </span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  const isCurrentFY = selectedFyStartYear === fiscalYearsList.currentFyStartYear;
  const isNextFY = selectedFyStartYear === fiscalYearsList.currentFyStartYear + 1;
  const masterAccountName = siteSettings?.masterAccountName || 'Master Account';

  return (
    <div
      className={`bg-white rounded-2xl shadow-sm border border-slate-100 p-6 space-y-6 ${className}`}
    >
      {/* Widget Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-800">
                  Fiscal Year Cash Flow
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    isCurrentFY
                      ? 'bg-blue-100 text-blue-700 border border-blue-200'
                      : isNextFY
                      ? 'bg-indigo-100 text-indigo-700 border border-indigo-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {formatFiscalYearLabel(selectedFyStartYear, fiscalYearStart)}
                  {isCurrentFY ? ' (Current)' : isNextFY ? ' (Next)' : ''}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {rangeLabel}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                <span>
                  Defined range: <strong className="text-slate-700 font-semibold">{formatDate(definedRangeStart.toISOString())}</strong> to{' '}
                  <strong className="text-slate-700 font-semibold">{formatDate(definedRangeEnd.toISOString())}</strong>
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-emerald-700 font-medium">
                  {summaryTotals.useMasterCredits
                    ? `Total Master Credits: +${formatCurrency(masterCreditsTotal)} (${masterCreditsCount} txns)`
                    : `Total Student Credits: +${formatCurrency(studentCreditsTotal)} (${studentCreditsCount} txns)`}
                </span>
                {!includeInactive && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="text-slate-500 font-medium">Excluding inactive accounts</span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Fiscal Year Selector */}
          <div className="relative">
            <select
              value={selectedFyStartYear}
              onChange={e => setSelectedFyStartYear(Number(e.target.value))}
              aria-label="Select Fiscal Year"
              className="text-xs font-semibold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl px-3 py-2 pr-7 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {fiscalYearsList.sortedYears.map(year => (
                <option key={year} value={year}>
                  {formatFiscalYearLabel(year, fiscalYearStart)}
                  {year === fiscalYearsList.currentFyStartYear
                    ? ' • Current'
                    : year === fiscalYearsList.currentFyStartYear + 1
                    ? ' • Next'
                    : ''}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Range Filter Selector */}
          <div className="relative">
            <select
              value={rangePreset}
              onChange={e => setRangePreset(e.target.value as any)}
              aria-label="Filter Date Range"
              className="text-xs font-semibold bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl px-3 py-2 pr-7 appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="full">Full Fiscal Year (12 Mo)</option>
              <option value="ytd">Year to Date (YTD)</option>
              <option value="q1">Q1 (1st Quarter)</option>
              <option value="q2">Q2 (2nd Quarter)</option>
              <option value="q3">Q3 (3rd Quarter)</option>
              <option value="q4">Q4 (4th Quarter)</option>
              <option value="custom">Custom Date Range...</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Account Scope Toggle */}
          {siteSettings?.masterAccountEnabled && (
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200/60">
              <button
                onClick={() => setAccountScope('master')}
                title="Master Account cash flow & authoritative ledger"
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  accountScope === 'master'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {masterAccountName}
              </button>
              <button
                onClick={() => setAccountScope('students')}
                title="Student sub-ledger transactions"
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  accountScope === 'students'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Student Ledgers
              </button>
            </div>
          )}

          {/* Chart Type Toggle */}
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200/60">
            <button
              onClick={() => setChartType('bar')}
              title="Side-by-side Bars"
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                chartType === 'bar'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Grouped
            </button>
            <button
              onClick={() => setChartType('stacked')}
              title="Stacked Bars"
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                chartType === 'stacked'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Stacked
            </button>
            <button
              onClick={() => setChartType('area')}
              title="Area Trend"
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                chartType === 'area'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Trend
            </button>
          </div>

          {/* Include Inactive Accounts Toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={includeInactive}
            onClick={() => setIncludeInactive(prev => !prev)}
            title={
              includeInactive
                ? 'Totals currently include transactions from inactive accounts — click to exclude'
                : 'Totals currently exclude transactions from inactive accounts — click to include'
            }
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 transition-colors cursor-pointer select-none"
          >
            <span>Include Inactive</span>
            <span
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                includeInactive ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                  includeInactive ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          {/* Export CSV */}
          <button
            onClick={handleExportCSV}
            title="Export Cash Flow CSV"
            className="p-2 text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Custom Date Range Picker when selected */}
      {rangePreset === 'custom' && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-blue-600" />
            <span className="font-semibold text-slate-700">Custom Date Range:</span>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-slate-500 font-medium">From:</label>
            <input
              type="date"
              value={customStartDate}
              onChange={e => setCustomStartDate(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-slate-500 font-medium">To:</label>
            <input
              type="date"
              value={customEndDate}
              onChange={e => setCustomEndDate(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          {(customStartDate || customEndDate) && (
            <button
              onClick={() => {
                setCustomStartDate('');
                setCustomEndDate('');
              }}
              className="text-xs text-rose-600 hover:text-rose-700 underline font-medium ml-auto"
            >
              Reset to Full FY
            </button>
          )}
        </div>
      )}

      {/* Top Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Total Credits: Reflects ALL credits to the Master Account within defined range */}
        <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-4 flex items-center justify-between relative overflow-hidden">
          <div className="relative z-10">
            <div className="flex items-center gap-1.5 mb-0.5">
              <p className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">
                Total Credits ({summaryTotals.totalCreditsCount})
              </p>
              {summaryTotals.useMasterCredits ? (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                  {masterAccountName}
                </span>
              ) : (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                  Student Accounts
                </span>
              )}
            </div>
            <h4 className="text-xl font-bold text-emerald-700 mt-0.5">
              +{formatCurrency(summaryTotals.totalCredits)}
            </h4>
            <p className="text-[11px] text-emerald-600 mt-0.5">
              {summaryTotals.useMasterCredits ? (
                accountScope === 'students' ? (
                  <>All Master revenue deposits (Student credits: +{formatCurrency(studentCreditsTotal)})</>
                ) : (
                  <>All credits & revenue deposited to {masterAccountName}</>
                )
              ) : (
                <>Credits applied directly to Student Accounts</>
              )}
            </p>
          </div>
          <div className="p-3 bg-emerald-100 rounded-xl text-emerald-700 relative z-10">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        {/* Total Debits */}
        <div className="bg-rose-50/60 border border-rose-100 rounded-xl p-4 flex items-center justify-between relative overflow-hidden">
          <div className="relative z-10">
            <div className="flex items-center gap-1.5 mb-0.5">
              <p className="text-[11px] font-semibold text-rose-800 uppercase tracking-wider">
                Total Debits ({summaryTotals.totalDebitsCount})
              </p>
              {accountScope === 'master' && (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 border border-rose-200">
                  Master Outflow
                </span>
              )}
            </div>
            <h4 className="text-xl font-bold text-rose-700 mt-0.5">
              -{formatCurrency(summaryTotals.totalDebits)}
            </h4>
            <p className="text-[11px] text-rose-600 mt-0.5">
              {accountScope === 'master'
                ? `Disbursements & expenses from ${masterAccountName}`
                : 'Student ledger fees & assessed charges'}
            </p>
          </div>
          <div className="p-3 bg-rose-100 rounded-xl text-rose-700 relative z-10">
            <TrendingDown className="w-5 h-5" />
          </div>
        </div>

        {/* Net Cash Flow */}
        <div
          className={`border rounded-xl p-4 flex items-center justify-between relative overflow-hidden ${
            summaryTotals.net >= 0
              ? 'bg-blue-50/60 border-blue-100 text-blue-900'
              : 'bg-amber-50/60 border-amber-100 text-amber-900'
          }`}
        >
          <div className="relative z-10">
            <p
              className={`text-[11px] font-semibold uppercase tracking-wider ${
                summaryTotals.net >= 0 ? 'text-blue-800' : 'text-amber-800'
              }`}
            >
              Fiscal Net Cash Flow
            </p>
            <h4
              className={`text-xl font-bold mt-0.5 ${
                summaryTotals.net >= 0 ? 'text-blue-700' : 'text-amber-700'
              }`}
            >
              {summaryTotals.net >= 0 ? '+' : ''}
              {formatCurrency(summaryTotals.net)}
            </h4>
            <p
              className={`text-[11px] mt-0.5 ${
                summaryTotals.net >= 0 ? 'text-blue-600' : 'text-amber-600'
              }`}
            >
              {summaryTotals.net >= 0 ? 'Positive net margin' : 'Net deficit'} • {rangeLabel}
            </p>
          </div>
          <div
            className={`p-3 rounded-xl relative z-10 ${
              summaryTotals.net >= 0
                ? 'bg-blue-100 text-blue-700'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            <DollarSign className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Recharts Visual Canvas */}
      <div className="w-full h-[320px] pt-2">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'area' ? (
            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
              <defs>
                <linearGradient id="colorCredit" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="colorDebit" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="shortName"
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={val =>
                  val === 0 ? '$0' : `$${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`
                }
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={55}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                verticalAlign="top"
                align="right"
                iconType="circle"
                wrapperStyle={{ paddingBottom: 15, fontSize: 12 }}
              />
              <Area
                type="monotone"
                dataKey="credits"
                name={accountScope === 'master' ? `${masterAccountName} Credits` : 'Student Ledger Credits'}
                stroke="#10b981"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorCredit)"
              />
              <Area
                type="monotone"
                dataKey="debits"
                name={accountScope === 'master' ? `${masterAccountName} Debits` : 'Student Ledger Charges'}
                stroke="#f43f5e"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorDebit)"
              />
            </AreaChart>
          ) : (
            <BarChart
              data={chartData}
              margin={{ top: 10, right: 10, left: 0, bottom: 20 }}
              barGap={chartType === 'stacked' ? 0 : 4}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="shortName"
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={val =>
                  val === 0 ? '$0' : `$${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`
                }
                tick={{ fill: '#64748b', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={55}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                verticalAlign="top"
                align="right"
                iconType="circle"
                wrapperStyle={{ paddingBottom: 15, fontSize: 12 }}
              />
              <Bar
                dataKey="credits"
                name={accountScope === 'master' ? `${masterAccountName} Credits` : 'Student Ledger Credits'}
                fill="#10b981"
                stackId={chartType === 'stacked' ? 'a' : undefined}
                radius={chartType === 'stacked' ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                maxBarSize={36}
              />
              <Bar
                dataKey="debits"
                name={accountScope === 'master' ? `${masterAccountName} Debits` : 'Student Ledger Charges'}
                fill="#f43f5e"
                stackId={chartType === 'stacked' ? 'a' : undefined}
                radius={chartType === 'stacked' ? [4, 4, 0, 0] : [4, 4, 0, 0]}
                maxBarSize={36}
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Toggle Monthly Data Table */}
      <div className="pt-2 border-t border-slate-100 flex flex-col space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <button
            onClick={() => setShowTable(!showTable)}
            className="flex items-center gap-1.5 font-semibold text-blue-600 hover:text-blue-700 transition-colors"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{showTable ? 'Hide Monthly Breakdown' : 'Show Monthly Breakdown Table'}</span>
          </button>
          <span className="text-[11px] text-slate-400">
            Fiscal Year begins on {fiscalYearStart}
          </span>
        </div>

        {showTable && (
          <div className="overflow-x-auto rounded-xl border border-slate-100">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100">
                <tr>
                  <th className="px-4 py-2.5">Month</th>
                  <th className="px-4 py-2.5 text-right">Credits ($)</th>
                  <th className="px-4 py-2.5 text-right">Debits ($)</th>
                  <th className="px-4 py-2.5 text-right">Monthly Net</th>
                  <th className="px-4 py-2.5 text-center">Tx Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {chartData.map(row => (
                  <tr key={row.key} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-2 font-medium text-slate-800">{row.monthName}</td>
                    <td className="px-4 py-2 text-right font-medium text-emerald-600">
                      {row.credits > 0 ? `+${formatCurrency(row.credits)}` : '$0.00'}
                    </td>
                    <td className="px-4 py-2 text-right font-medium text-rose-600">
                      {row.debits > 0 ? `-${formatCurrency(row.debits)}` : '$0.00'}
                    </td>
                    <td
                      className={`px-4 py-2 text-right font-bold ${
                        row.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {row.net >= 0 ? '+' : ''}
                      {formatCurrency(row.net)}
                    </td>
                    <td className="px-4 py-2 text-center text-slate-400">
                      {row.totalCount}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-bold border-t border-slate-200 text-slate-800">
                <tr>
                  <td className="px-4 py-2.5">
                    Total ({rangeLabel})
                  </td>
                  <td className="px-4 py-2.5 text-right text-emerald-700">
                    +{formatCurrency(summaryTotals.totalCredits)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-rose-700">
                    -{formatCurrency(summaryTotals.totalDebits)}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right ${
                      summaryTotals.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {summaryTotals.net >= 0 ? '+' : ''}
                    {formatCurrency(summaryTotals.net)}
                  </td>
                  <td className="px-4 py-2.5 text-center text-slate-600">
                    {summaryTotals.totalTransactions}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
