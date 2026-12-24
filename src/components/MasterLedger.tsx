import React, { useState, useMemo } from 'react';
import {
  PieChart as PieIcon,
  Plus,
  Shield,
  Edit,
  Trash2,
  X,
  ChevronUp,
  ChevronDown,
  Paperclip,
  Download,
  Printer,
} from 'lucide-react';
import { User, Transaction, SiteSettings } from '../types/ledger';
import { formatCurrency, formatDateTime, exportCSV } from '../utils/formatters';
import {
  getFiscalYearStartYearForDate,
  formatShortFiscalYearLabel,
} from '../utils/fiscalYear';
import { MasterPieChart } from './MasterPieChart';
import { CategoryCombobox } from './SearchableSelect';

interface MasterLedgerProps {
  users: User[];
  transactions: Transaction[];
  creditCategories: string[];
  debitCategories: string[];
  grandTotal: number;
  siteSettings?: SiteSettings;
  masterAccountName?: string;
  onOpenModal: (type: string, userId?: string | null, txId?: string | null) => void;
  onUpdateCategory: (txId: string, newCat: string) => void;
  onDeleteTransaction: (txId: string) => void;
  onViewTransaction: (txId: string) => void;
}

export const MasterLedger: React.FC<MasterLedgerProps> = ({
  users,
  transactions,
  creditCategories,
  debitCategories,
  grandTotal,
  siteSettings,
  masterAccountName,
  onOpenModal,
  onUpdateCategory,
  onDeleteTransaction,
  onViewTransaction,
}) => {
  // Master Account Display Name reflecting Settings
  const masterDisplayName =
    masterAccountName?.trim() ||
    siteSettings?.masterAccountName?.trim() ||
    'Master Account';
  const isMirroringActive = siteSettings?.masterAccountMirroring !== false;
  const fiscalYearStart = siteSettings?.fiscalYearStart || '07-01';

  const masterUser = users.find(u => u.id === 'system_master_account');
  const masterTxs = useMemo(() => {
    return transactions.filter(t => t.userId === 'system_master_account');
  }, [transactions]);

  // Master Balance reflects the current balance of the Master Account
  const masterBalance = useMemo(() => {
    const calculated = masterTxs.reduce(
      (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
      0
    );
    if (masterTxs.length > 0) return calculated;
    if (masterUser && typeof masterUser.balance === 'number') return masterUser.balance;
    return 0;
  }, [masterTxs, masterUser]);

  const [dateRange, setDateRange] = useState<{ start: string; end: string }>(() => {
    const today = new Date();
    const lastMonth = new Date(today);
    lastMonth.setMonth(today.getMonth() - 1);
    return {
      start: lastMonth.toISOString().split('T')[0],
      end: today.toISOString().split('T')[0],
    };
  });

  const [sortConfig, setSortConfig] = useState<{
    key: 'date' | 'amount' | 'category' | 'entity';
    direction: 'asc' | 'desc';
  }>({ key: 'date', direction: 'desc' });

  // Filtered transactions
  const filteredTxs = useMemo(() => {
    return masterTxs.filter(t => {
      const d = new Date(t.date);
      const afterStart = !dateRange.start || d >= new Date(dateRange.start + 'T00:00:00');
      const beforeEnd = !dateRange.end || d <= new Date(dateRange.end + 'T23:59:59');
      return afterStart && beforeEnd;
    });
  }, [masterTxs, dateRange]);

  // Aggregates
  const { totalCredits, totalDebits, creditChartData, debitChartData } = useMemo(() => {
    let creds = 0;
    let debs = 0;
    const credAgg: Record<string, number> = {};
    const debAgg: Record<string, number> = {};

    filteredTxs.forEach(t => {
      const cat = t.category || 'Uncategorized';
      if (t.type === 'credit') {
        creds += t.amount;
        credAgg[cat] = (credAgg[cat] || 0) + t.amount;
      } else {
        debs += t.amount;
        debAgg[cat] = (debAgg[cat] || 0) + t.amount;
      }
    });

    const PIE_COLORS = [
      '#2563eb',
      '#10b981',
      '#f59e0b',
      '#ef4444',
      '#8b5cf6',
      '#06b6d4',
      '#f97316',
      '#ec4899',
    ];

    const prepData = (agg: Record<string, number>, total: number) => {
      if (total === 0) return [];
      return Object.entries(agg)
        .map(([name, value]) => ({
          name,
          value,
          percent: (value / total) * 100,
        }))
        .sort((a, b) => b.value - a.value);
    };

    return {
      totalCredits: creds,
      totalDebits: debs,
      creditChartData: prepData(credAgg, creds),
      debitChartData: prepData(debAgg, debs),
    };
  }, [filteredTxs]);

  const PIE_COLORS = [
    '#2563eb',
    '#10b981',
    '#f59e0b',
    '#ef4444',
    '#8b5cf6',
    '#06b6d4',
    '#f97316',
    '#ec4899',
  ];

  // Resolve student name only for student-linked / mirrored transactions; keep standalone Master entries independent
  const getTransactionEntity = (t: Transaction): { name: string; isStudent: boolean } => {
    const isLinkedStudentEntry = Boolean(t.studentId || t.originalTxId);
    if (!isLinkedStudentEntry) {
      return { name: t.entity || 'Organization Entry', isStudent: false };
    }

    const targetStudentId =
      t.studentId ||
      (t.originalTxId
        ? transactions.find(orig => orig.id === t.originalTxId)?.studentId
        : null);

    if (targetStudentId) {
      for (const u of users) {
        const found = u.students?.find(s => s.id === targetStudentId);
        if (found) return { name: found.name, isStudent: true };
      }
    }

    for (const u of users) {
      const foundByName = u.students?.find(s => s.name === t.entity);
      if (foundByName) return { name: foundByName.name, isStudent: true };
    }

    if (t.originalTxId) {
      const orig = transactions.find(o => o.id === t.originalTxId);
      if (orig) {
        const origUser = users.find(u => u.id === orig.userId);
        if (origUser?.students && origUser.students.length > 0) {
          const matchStudent = origUser.students.find(s => s.id === orig.studentId);
          return { name: matchStudent ? matchStudent.name : origUser.students[0].name, isStudent: true };
        }
      }
      const matchedUser = users.find(u => u.name === t.entity);
      if (matchedUser?.students && matchedUser.students.length > 0) {
        return { name: matchedUser.students[0].name, isStudent: true };
      }
    }

    return { name: t.entity || 'Organization Entry', isStudent: false };
  };

  const getDisplayDescription = (t: Transaction, studentName?: string) => {
    let desc = t.description;
    if (studentName) {
      for (const u of users) {
        if (u.name && desc.includes(`from ${u.name}`) && u.name !== studentName) {
          desc = desc.replace(`from ${u.name}`, `from ${studentName}`);
        }
      }
    }
    return desc;
  };

  // Sorting
  const sortedTxs = useMemo(() => {
    const list = [...filteredTxs];
    list.sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';
      if (sortConfig.key === 'date') {
        aVal = new Date(a.date).getTime();
        bVal = new Date(b.date).getTime();
      } else if (sortConfig.key === 'amount') {
        aVal = a.amount;
        bVal = b.amount;
      } else if (sortConfig.key === 'category') {
        aVal = (a.category || '').toLowerCase();
        bVal = (b.category || '').toLowerCase();
      } else if (sortConfig.key === 'entity') {
        aVal = getTransactionEntity(a).name.toLowerCase();
        bVal = getTransactionEntity(b).name.toLowerCase();
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [filteredTxs, sortConfig, users, transactions]);

  const handleSort = (key: 'date' | 'amount' | 'category' | 'entity') => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const handleDownloadCSV = () => {
    const filename = `${masterDisplayName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Transactions_${dateRange.start || 'all'}_to_${dateRange.end || 'all'}`;
    const headers = ['Date', 'Type', 'Category', 'From / To', 'Description', 'Amount'];
    const data = sortedTxs.map(t => {
      const entity = getTransactionEntity(t).name;
      const desc = getDisplayDescription(t, entity);
      return [
        formatDateTime(t.date),
        t.type.toUpperCase(),
        t.category || 'General',
        entity,
        desc,
        formatCurrency(t.amount),
      ];
    });

    const summary = [
      { label: `${masterDisplayName} Balance`, value: formatCurrency(masterBalance) },
      { label: 'Student Accounts Net', value: formatCurrency(grandTotal) },
      { label: 'Total Revenue In (Filtered)', value: formatCurrency(totalCredits) },
      { label: 'Total Expenses Out (Filtered)', value: formatCurrency(totalDebits) },
      { label: 'Net Operating Flow (Filtered)', value: formatCurrency(totalCredits - totalDebits) },
      {
        label: 'Date Range',
        value:
          dateRange.start || dateRange.end
            ? `${dateRange.start || 'Start'} to ${dateRange.end || 'Present'}`
            : 'All Time',
      },
      { label: 'Transactions Count', value: String(sortedTxs.length) },
    ];

    exportCSV(filename, headers, data, summary);
  };

  const handlePrintPDF = () => {
    const printWindow = window.open('', '', 'height=850,width=1000');
    if (!printWindow) {
      console.warn('Popup blocked');
      return;
    }

    const renderSvgPie = (
      items: Array<{ name: string; value: number; percent: number }>,
      colors: string[]
    ) => {
      if (!items || items.length === 0) {
        return `<div style="width:110px;height:110px;border-radius:50%;background:#f8fafc;border:1px solid #e2e8f0;display:flex;align-items:center;justify-content:center;font-size:11px;color:#94a3b8;flex-shrink:0;">No Data</div>`;
      }
      const r = 25;
      const circumference = 2 * Math.PI * r;
      let currentOffset = 0;
      const circles = items
        .map((item, i) => {
          const dash = (item.percent / 100) * circumference;
          const gap = circumference - dash;
          const offset = circumference - currentOffset;
          currentOffset += dash;
          const color = colors[i % colors.length];
          return `<circle cx="50" cy="50" r="${r}" fill="transparent" stroke="${color}" stroke-width="50" stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" />`;
        })
        .join('');

      return `<svg viewBox="0 0 100 100" style="width:110px;height:110px;border-radius:50%;transform:rotate(-90deg);flex-shrink:0;box-shadow:0 1px 4px rgba(0,0,0,0.08);">${circles}</svg>`;
    };

    const renderBreakdownRows = (
      items: Array<{ name: string; value: number; percent: number }>,
      colors: string[],
      isCredit: boolean
    ) => {
      if (!items || items.length === 0) {
        return `<div style="font-size:11px;color:#94a3b8;font-style:italic;">No records in selected range</div>`;
      }
      return items
        .map(
          (item, idx) => `
          <div style="display:flex;justify-content:space-between;align-items:center;padding:3.5px 0;font-size:11px;border-bottom:1px solid #f8fafc;">
            <div style="display:flex;align-items:center;gap:6px;max-width:55%;">
              <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background-color:${colors[idx % colors.length]};flex-shrink:0;"></span>
              <span style="font-weight:500;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${item.name}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
              <span style="font-weight:600;color:${isCredit ? '#047857' : '#b91c1c'};">${formatCurrency(item.value)}</span>
              <span style="background:#f1f5f9;color:#475569;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:600;">${item.percent.toFixed(1)}%</span>
            </div>
          </div>
        `
        )
        .join('');
    };

    const tableRows = sortedTxs
      .map(t => {
        const entity = getTransactionEntity(t).name;
        const desc = getDisplayDescription(t, entity);
        const isCredit = t.type === 'credit';
        return `
          <tr style="border-bottom:1px solid #e2e8f0;">
            <td style="padding:7px 10px;font-size:11px;color:#475569;white-space:nowrap;">${formatDateTime(t.date)}</td>
            <td style="padding:7px 10px;font-size:11px;font-weight:700;color:${isCredit ? '#047857' : '#b91c1c'};">${t.type.toUpperCase()}</td>
            <td style="padding:7px 10px;font-size:11px;color:#334155;">${t.category || 'General'}</td>
            <td style="padding:7px 10px;font-size:11px;color:#1e293b;font-weight:500;">${entity}</td>
            <td style="padding:7px 10px;font-size:11px;color:#475569;">${desc}</td>
            <td style="padding:7px 10px;font-size:11px;font-weight:700;text-align:right;white-space:nowrap;color:${isCredit ? '#047857' : '#b91c1c'};">
              ${isCredit ? '+' : '-'}${formatCurrency(t.amount)}
            </td>
          </tr>
        `;
      })
      .join('');

    const dateRangeLabel =
      dateRange.start || dateRange.end
        ? `${dateRange.start || 'Start'} to ${dateRange.end || 'Present'}`
        : 'All Transactions';

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${masterDisplayName} Report</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              color: #0f172a;
              background: #ffffff;
              padding: 24px;
              margin: 0;
            }
            .header-bar {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              border-bottom: 2px solid #e2e8f0;
              padding-bottom: 14px;
              margin-bottom: 18px;
            }
            .header-title {
              font-size: 22px;
              font-weight: 800;
              color: #1e1b4b;
              margin: 0 0 4px 0;
            }
            .header-subtitle {
              font-size: 12px;
              color: #64748b;
              margin: 0;
            }
            .meta-box {
              text-align: right;
              font-size: 11px;
              color: #64748b;
            }
            .meta-box strong {
              color: #1e293b;
            }
            .balance-cards {
              display: grid;
              grid-template-columns: repeat(4, 1fr);
              gap: 12px;
              margin-bottom: 18px;
            }
            .balance-card {
              border-radius: 10px;
              padding: 12px 14px;
              border: 1px solid #e2e8f0;
              background: #f8fafc;
            }
            .balance-card.highlight {
              background: #eef2ff;
              border-color: #c7d2fe;
            }
            .balance-card-label {
              font-size: 10px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.5px;
              color: #64748b;
              margin-bottom: 4px;
            }
            .balance-card.highlight .balance-card-label {
              color: #4f46e5;
            }
            .balance-card-val {
              font-size: 18px;
              font-weight: 800;
              color: #0f172a;
            }
            .balance-card.highlight .balance-card-val {
              color: #312e81;
            }
            .pie-section {
              display: grid;
              grid-template-columns: 1fr 1fr;
              gap: 14px;
              margin-bottom: 22px;
            }
            .pie-card {
              border-radius: 10px;
              border: 1px solid #e2e8f0;
              background: #ffffff;
              padding: 14px;
              display: flex;
              gap: 14px;
              align-items: center;
              box-shadow: 0 1px 3px rgba(0,0,0,0.03);
            }
            .pie-info {
              flex: 1;
              min-width: 0;
            }
            .pie-header {
              display: flex;
              justify-content: space-between;
              align-items: center;
              border-bottom: 1px solid #e2e8f0;
              padding-bottom: 6px;
              margin-bottom: 8px;
              font-size: 13px;
              font-weight: 700;
              color: #334155;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              margin-top: 10px;
              text-align: left;
            }
            th {
              background: #f1f5f9;
              padding: 8px 10px;
              font-size: 11px;
              font-weight: 700;
              text-transform: uppercase;
              color: #475569;
              border-bottom: 2px solid #cbd5e1;
            }
            tr:nth-child(even) {
              background-color: #fafafa;
            }
            @media print {
              body { padding: 0; }
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
              .page-break { page-break-inside: avoid; }
            }
          </style>
        </head>
        <body>
          <div class="header-bar">
            <div>
              <h1 class="header-title">${masterDisplayName}</h1>
              <p class="header-subtitle">${
                isMirroringActive
                  ? 'System-wide double-entry revenue & expense tracking'
                  : 'Independent organization revenue & expense ledger (Mirroring Off)'
              }</p>
            </div>
            <div class="meta-box">
              <div><strong>Date Range:</strong> ${dateRangeLabel}</div>
              <div><strong>Generated:</strong> ${new Date().toLocaleString()}</div>
              <div><strong>Total Transactions:</strong> ${sortedTxs.length}</div>
            </div>
          </div>

          <div class="balance-cards page-break">
            <div class="balance-card">
              <div class="balance-card-label">Student Accounts Net</div>
              <div class="balance-card-val">${formatCurrency(grandTotal)}</div>
            </div>
            <div class="balance-card highlight">
              <div class="balance-card-label">${masterDisplayName} Balance</div>
              <div class="balance-card-val">${formatCurrency(masterBalance)}</div>
            </div>
            <div class="balance-card">
              <div class="balance-card-label">Revenue In (Window)</div>
              <div class="balance-card-val" style="color:#047857;">+${formatCurrency(totalCredits)}</div>
            </div>
            <div class="balance-card">
              <div class="balance-card-label">Expenses Out (Window)</div>
              <div class="balance-card-val" style="color:#b91c1c;">-${formatCurrency(totalDebits)}</div>
            </div>
          </div>

          <div class="pie-section page-break">
            <div class="pie-card">
              <div>${renderSvgPie(creditChartData, PIE_COLORS)}</div>
              <div class="pie-info">
                <div class="pie-header">
                  <span>Revenue Breakdown</span>
                  <span style="color:#047857;">+${formatCurrency(totalCredits)}</span>
                </div>
                <div>${renderBreakdownRows(creditChartData, PIE_COLORS, true)}</div>
              </div>
            </div>

            <div class="pie-card">
              <div>${renderSvgPie(debitChartData, PIE_COLORS)}</div>
              <div class="pie-info">
                <div class="pie-header">
                  <span>Expense Breakdown</span>
                  <span style="color:#b91c1c;">-${formatCurrency(totalDebits)}</span>
                </div>
                <div>${renderBreakdownRows(debitChartData, PIE_COLORS, false)}</div>
              </div>
            </div>
          </div>

          <div style="margin-top: 16px;">
            <div style="font-size: 13px; font-weight: 700; color: #1e293b; margin-bottom: 6px;">
              Itemized ${masterDisplayName} Transactions (${sortedTxs.length})
            </div>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Category</th>
                  <th>From / To</th>
                  <th>Description</th>
                  <th style="text-align:right;">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${tableRows || '<tr><td colspan="6" style="text-align:center;padding:20px;color:#94a3b8;">No transactions found</td></tr>'}
              </tbody>
            </table>
          </div>
        </body>
      </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 350);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header & Balance Cards */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <PieIcon className="w-6 h-6 text-indigo-600" />
              <span>{masterDisplayName}</span>
            </h2>
            {!isMirroringActive && (
              <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                Independent Mode (Mirroring Off)
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {isMirroringActive
              ? 'System-wide double-entry revenue & expense tracking'
              : 'Managed separately from user & student accounts — credit transactions are not mirrored'}
          </p>
        </div>
        <div className="flex gap-4">
          <div className="bg-slate-50 px-5 py-3 rounded-xl border border-slate-200 text-center shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-0.5">
              Student Accounts Net
            </p>
            <h3
              className={`text-xl font-bold ${
                grandTotal >= 0 ? 'text-slate-800' : 'text-rose-600'
              }`}
            >
              {formatCurrency(grandTotal)}
            </h3>
          </div>
          <div className="bg-indigo-50 px-5 py-3 rounded-xl border border-indigo-100 text-center shadow-sm">
            <p className="text-[11px] font-semibold text-indigo-600 uppercase tracking-wider mb-0.5">
              {masterDisplayName} Balance
            </p>
            <h3
              className={`text-xl font-bold ${
                masterBalance >= 0 ? 'text-indigo-900' : 'text-rose-600'
              }`}
            >
              {formatCurrency(masterBalance)}
            </h3>
          </div>
        </div>
      </div>

      {/* Pie Chart Summaries */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex gap-6 items-center">
          <MasterPieChart data={creditChartData} colors={PIE_COLORS} />
          <div className="flex-1 min-w-0">
            <h4 className="font-bold text-slate-700 text-sm mb-2 border-b border-slate-100 pb-2 flex justify-between items-center">
              <span>Revenue In:</span>
              <span className="text-emerald-600 font-bold">+{formatCurrency(totalCredits)}</span>
            </h4>
            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
              {creditChartData.length === 0 ? (
                <div className="text-xs text-slate-400">No credits in selected range</div>
              ) : (
                creditChartData.map((item, idx) => (
                  <div key={item.name} className="flex justify-between items-center text-xs py-0.5">
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      <div
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      ></div>
                      <span className="text-slate-700 truncate font-medium" title={item.name}>
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold text-emerald-700">
                        {formatCurrency(item.value)}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded min-w-[42px] text-center">
                        {item.percent.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 flex gap-6 items-center">
          <MasterPieChart data={debitChartData} colors={PIE_COLORS} />
          <div className="flex-1 min-w-0">
            <h4 className="font-bold text-slate-700 text-sm mb-2 border-b border-slate-100 pb-2 flex justify-between items-center">
              <span>Expenses Out:</span>
              <span className="text-rose-600 font-bold">-{formatCurrency(totalDebits)}</span>
            </h4>
            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
              {debitChartData.length === 0 ? (
                <div className="text-xs text-slate-400">No debits in selected range</div>
              ) : (
                debitChartData.map((item, idx) => (
                  <div key={item.name} className="flex justify-between items-center text-xs py-0.5">
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      <div
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      ></div>
                      <span className="text-slate-700 truncate font-medium" title={item.name}>
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold text-rose-700">
                        {formatCurrency(item.value)}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded min-w-[42px] text-center">
                        {item.percent.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-xs font-semibold text-slate-600">Date Range:</span>
            <input
              type="date"
              value={dateRange.start}
              onChange={e => setDateRange({ ...dateRange, start: e.target.value })}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
            />
            <span className="text-slate-400">-</span>
            <input
              type="date"
              value={dateRange.end}
              onChange={e => setDateRange({ ...dateRange, end: e.target.value })}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-indigo-400"
            />
            {(dateRange.start || dateRange.end) && (
              <button
                onClick={() => setDateRange({ start: '', end: '' })}
                className="text-slate-400 hover:text-rose-500 p-1"
                title="Clear dates"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleDownloadCSV}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Download filtered transactions as CSV"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Download CSV</span>
            </button>
            <button
              onClick={handlePrintPDF}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Print report including balances, pie charts, and itemized ledger"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>Print</span>
            </button>
            <button
              onClick={() => onOpenModal('masterTransaction')}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Manual {masterDisplayName} Entry</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th
                  onClick={() => handleSort('date')}
                  className="px-6 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Date{' '}
                    {sortConfig.key === 'date' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('entity')}
                  className="px-6 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    From / To{' '}
                    {sortConfig.key === 'entity' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th className="px-6 py-3.5">Description</th>
                <th
                  onClick={() => handleSort('category')}
                  className="px-6 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Category{' '}
                    {sortConfig.key === 'category' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('amount')}
                  className="px-6 py-3.5 text-right cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center justify-end gap-1">
                    Amount{' '}
                    {sortConfig.key === 'amount' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th className="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedTxs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-400">
                    No transactions match the selected filter.
                  </td>
                </tr>
              ) : (
                sortedTxs.map(t => {
                  const entityInfo = getTransactionEntity(t);
                  const displayDesc = getDisplayDescription(t, entityInfo.isStudent ? entityInfo.name : undefined);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onViewTransaction(t.id)}
                      className="hover:bg-slate-50 cursor-pointer group transition-colors"
                    >
                      <td className="px-6 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        <div>{formatDateTime(t.date)}</div>
                        {t.fiscalYear != null &&
                          t.fiscalYear !== getFiscalYearStartYearForDate(t.date, fiscalYearStart) && (
                            <span
                              className="inline-flex items-center mt-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold"
                              title="Manually assigned to a different fiscal year than the transaction date"
                            >
                              {formatShortFiscalYearLabel(t.fiscalYear, fiscalYearStart)}
                            </span>
                          )}
                      </td>
                      <td className="px-6 py-3.5 font-semibold text-slate-800">
                        {entityInfo.isStudent ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-800">{entityInfo.name}</span>
                            <span className="text-[10px] text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded font-medium">
                              Student
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md text-xs font-semibold border border-indigo-100">
                            <Shield className="w-3 h-3" /> {entityInfo.name}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-slate-700">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{displayDesc}</span>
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
                            <span title="Receipt attached">
                              <Paperclip className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className="px-6 py-3.5 w-48"
                        onClick={e => e.stopPropagation()}
                      >
                        <CategoryCombobox
                          value={t.category}
                          options={t.type === 'credit' ? creditCategories : debitCategories}
                          onChange={val => onUpdateCategory(t.id, val)}
                        />
                      </td>
                      <td
                        className={`px-6 py-3.5 font-bold text-right whitespace-nowrap ${
                          t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {t.type === 'credit' ? '+' : '-'}
                        {formatCurrency(t.amount)}
                      </td>
                      <td
                        className="px-6 py-3.5 text-right whitespace-nowrap"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100">
                          <button
                            onClick={() => onOpenModal('editMasterTransaction', null, t.id)}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                            title="Edit entry"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onDeleteTransaction(t.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Delete entry"
                          >
                            <Trash2 className="w-4 h-4" />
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
    </div>
  );
};
