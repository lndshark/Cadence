import React, { useState, useMemo } from 'react';
import {
  BookOpen,
  Plus,
  Layers,
  Users,
  Search,
  CheckSquare,
  Square,
  ChevronUp,
  ChevronDown,
  Edit,
  Trash2,
  Paperclip,
  Download,
  Printer,
} from 'lucide-react';
import { User, Transaction } from '../types/ledger';
import { formatCurrency, formatDateTime, exportCSV } from '../utils/formatters';
import {
  getFiscalYearStartYearForDate,
  formatShortFiscalYearLabel,
} from '../utils/fiscalYear';

interface StudentLedgerProps {
  users: User[];
  transactions: Transaction[];
  grandTotal: number;
  fiscalYearStart?: string;
  onOpenModal: (type: string, userId?: string | null, txId?: string | null) => void;
  onNavigateToUser: (userId: string) => void;
  onEditTransaction: (txId: string) => void;
  onDeleteTransaction: (txId: string) => void;
  onBatchDeleteTransactions: (txIds: string[]) => void;
  onViewTransaction: (txId: string) => void;
}

export const StudentLedger: React.FC<StudentLedgerProps> = ({
  users,
  transactions,
  grandTotal,
  fiscalYearStart = '07-01',
  onOpenModal,
  onNavigateToUser,
  onEditTransaction,
  onDeleteTransaction,
  onBatchDeleteTransactions,
  onViewTransaction,
}) => {
  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [filters, setFilters] = useState({
    search: '',
    type: 'all',
    startDate: '',
    endDate: '',
  });

  const [sortConfig, setSortConfig] = useState<{
    key: 'date' | 'user' | 'amount';
    direction: 'asc' | 'desc';
  }>({ key: 'date', direction: 'desc' });

  // Filter out system_master_account transactions
  const studentTxs = useMemo(() => {
    return transactions.filter(t => t.userId !== 'system_master_account');
  }, [transactions]);

  const filteredTxs = useMemo(() => {
    return studentTxs.filter(t => {
      const u = users.find(user => user.id === t.userId);
      const student = u?.students?.find(s => s.id === t.studentId);
      const search = filters.search.toLowerCase();

      const matchesSearch =
        !search ||
        (u && u.name.toLowerCase().includes(search)) ||
        (student && student.name.toLowerCase().includes(search)) ||
        t.description.toLowerCase().includes(search) ||
        Boolean(t.paymentType && t.paymentType.toLowerCase().includes(search));

      const matchesType = filters.type === 'all' || t.type === filters.type;

      const txDate = new Date(t.date);
      const afterStart =
        !filters.startDate || txDate >= new Date(filters.startDate + 'T00:00:00');
      const beforeEnd =
        !filters.endDate || txDate <= new Date(filters.endDate + 'T23:59:59');

      return matchesSearch && matchesType && afterStart && beforeEnd;
    });
  }, [studentTxs, users, filters]);

  const sortedTxs = useMemo(() => {
    const list = [...filteredTxs];
    list.sort((a, b) => {
      let aVal: any = 0;
      let bVal: any = 0;

      if (sortConfig.key === 'date') {
        aVal = new Date(a.date).getTime();
        bVal = new Date(b.date).getTime();
      } else if (sortConfig.key === 'amount') {
        aVal = a.amount;
        bVal = b.amount;
      } else if (sortConfig.key === 'user') {
        const uA = users.find(u => u.id === a.userId);
        const uB = users.find(u => u.id === b.userId);
        const stA = uA?.students?.find(s => s.id === a.studentId)?.name || '';
        const stB = uB?.students?.find(s => s.id === b.studentId)?.name || '';
        aVal = stA.toLowerCase();
        bVal = stB.toLowerCase();
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [filteredTxs, users, sortConfig]);

  const handleSort = (key: 'date' | 'user' | 'amount') => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const { totalFilteredCredits, totalFilteredDebits } = useMemo(() => {
    let creds = 0;
    let debs = 0;
    filteredTxs.forEach(t => {
      if (t.type === 'credit') creds += t.amount;
      else if (t.type === 'debit') debs += t.amount;
    });
    return { totalFilteredCredits: creds, totalFilteredDebits: debs };
  }, [filteredTxs]);

  const handleDownloadCSV = () => {
    const filename = `Student_Account_Ledger_${filters.startDate || 'all'}_to_${filters.endDate || 'all'}`;
    const headers = ['Date', 'Student', 'Parent (User)', 'Description', 'Category', 'Payment Type', 'Type', 'Amount'];
    const data = sortedTxs.map(t => {
      const u = users.find(user => user.id === t.userId);
      const student = u?.students?.find(s => s.id === t.studentId);
      const studentName = student?.name || 'Specific Student';
      const parentName = u?.name || 'Unknown';
      return [
        formatDateTime(t.date),
        studentName,
        parentName,
        t.description,
        t.category || 'General',
        t.type === 'credit' && t.paymentType ? t.paymentType : '',
        t.type.toUpperCase(),
        `${t.type === 'credit' ? '+' : '-'}${formatCurrency(t.amount)}`,
      ];
    });

    const summary = [
      { label: 'Student Accounts Net Balance', value: formatCurrency(grandTotal) },
      { label: 'Total Credits / Inflows (Filtered)', value: formatCurrency(totalFilteredCredits) },
      { label: 'Total Debits / Outflows (Filtered)', value: formatCurrency(totalFilteredDebits) },
      {
        label: 'Net Flow (Filtered)',
        value: formatCurrency(totalFilteredCredits - totalFilteredDebits),
      },
      {
        label: 'Date Range',
        value:
          filters.startDate || filters.endDate
            ? `${filters.startDate || 'Start'} to ${filters.endDate || 'Present'}`
            : 'All Time',
      },
      {
        label: 'Type Filter',
        value:
          filters.type === 'all'
            ? 'All Types'
            : filters.type === 'credit'
            ? 'Credits Only'
            : 'Debits Only',
      },
      ...(filters.search ? [{ label: 'Search Filter', value: `"${filters.search}"` }] : []),
      { label: 'Total Transactions', value: String(sortedTxs.length) },
    ];

    exportCSV(filename, headers, data, summary);
  };

  const handlePrintPDF = () => {
    const printWindow = window.open('', '', 'height=850,width=1000');
    if (!printWindow) {
      console.warn('Popup blocked');
      return;
    }

    const tableRows = sortedTxs
      .map(t => {
        const u = users.find(user => user.id === t.userId);
        const student = u?.students?.find(s => s.id === t.studentId);
        const studentName = student?.name || 'Specific Student';
        const parentName = u?.name || 'Unknown';
        const isCredit = t.type === 'credit';
        return `
          <tr style="border-bottom:1px solid #e2e8f0;">
            <td style="padding:7px 10px;font-size:11px;color:#475569;white-space:nowrap;">${formatDateTime(t.date)}</td>
            <td style="padding:7px 10px;font-size:11px;font-weight:600;color:#0f172a;">${studentName}</td>
            <td style="padding:7px 10px;font-size:11px;color:#475569;">${parentName}</td>
            <td style="padding:7px 10px;font-size:11px;color:#334155;">${t.description}</td>
            <td style="padding:7px 10px;font-size:11px;color:#64748b;">${t.category || 'General'}</td>
            <td style="padding:7px 10px;font-size:11px;font-weight:700;color:${isCredit ? '#047857' : '#b91c1c'};">${t.type.toUpperCase()}</td>
            <td style="padding:7px 10px;font-size:11px;font-weight:700;text-align:right;white-space:nowrap;color:${isCredit ? '#047857' : '#b91c1c'};">
              ${isCredit ? '+' : '-'}${formatCurrency(t.amount)}
            </td>
          </tr>
        `;
      })
      .join('');

    const dateRangeLabel =
      filters.startDate || filters.endDate
        ? `${filters.startDate || 'Start'} to ${filters.endDate || 'Present'}`
        : 'All Transactions';

    const netFiltered = totalFilteredCredits - totalFilteredDebits;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Student Account Ledger Report</title>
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
              color: #0f172a;
              margin: 0 0 4px 0;
            }
            .header-sub {
              font-size: 12px;
              color: #64748b;
              margin: 0;
            }
            .meta-badge {
              text-align: right;
              font-size: 11px;
              color: #64748b;
            }
            .meta-date {
              font-weight: 600;
              color: #1e293b;
            }
            .balances-grid {
              display: grid;
              grid-template-columns: repeat(4, 1fr);
              gap: 12px;
              margin-bottom: 20px;
            }
            .card {
              border: 1px solid #e2e8f0;
              border-radius: 10px;
              padding: 12px 14px;
              background: #f8fafc;
            }
            .card-label {
              font-size: 10px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.05em;
              color: #64748b;
              margin-bottom: 4px;
            }
            .card-value {
              font-size: 17px;
              font-weight: 800;
              color: #0f172a;
            }
            .table-container {
              border: 1px solid #cbd5e1;
              border-radius: 8px;
              overflow: hidden;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              text-align: left;
            }
            th {
              background: #f1f5f9;
              padding: 8px 10px;
              font-size: 10px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.04em;
              color: #475569;
              border-bottom: 2px solid #cbd5e1;
            }
            tr:nth-child(even) {
              background-color: #f8fafc;
            }
            .footer-note {
              margin-top: 18px;
              font-size: 11px;
              color: #94a3b8;
              display: flex;
              justify-content: space-between;
            }
            @media print {
              body {
                padding: 12px;
                -webkit-print-color-adjust: exact;
                print-color-adjust: exact;
              }
              .no-print { display: none; }
              tr { page-break-inside: avoid; }
            }
          </style>
        </head>
        <body>
          <div class="header-bar">
            <div>
              <h1 class="header-title">Student Account Ledger</h1>
              <p class="header-sub">Authoritative transaction audit and entry records</p>
            </div>
            <div class="meta-badge">
              <div>Generated: <span class="meta-date">${new Date().toLocaleString()}</span></div>
              <div>Range: <span class="meta-date">${dateRangeLabel}</span></div>
              <div>Filter: <span class="meta-date">${filters.type === 'all' ? 'All Types' : filters.type.toUpperCase()}${filters.search ? ` | "${filters.search}"` : ''}</span></div>
            </div>
          </div>

          <div class="balances-grid">
            <div class="card" style="border-left: 4px solid #2563eb;">
              <div class="card-label">Net Student Balance</div>
              <div class="card-value" style="color: ${grandTotal >= 0 ? '#0f172a' : '#b91c1c'};">${formatCurrency(grandTotal)}</div>
            </div>
            <div class="card" style="border-left: 4px solid #059669;">
              <div class="card-label">Credits In (Payments)</div>
              <div class="card-value" style="color: #047857;">${formatCurrency(totalFilteredCredits)}</div>
            </div>
            <div class="card" style="border-left: 4px solid #e11d48;">
              <div class="card-label">Debits Out (Fees/Charges)</div>
              <div class="card-value" style="color: #b91c1c;">${formatCurrency(totalFilteredDebits)}</div>
            </div>
            <div class="card" style="border-left: 4px solid #6366f1;">
              <div class="card-label">Filtered Net Change</div>
              <div class="card-value" style="color: ${netFiltered >= 0 ? '#047857' : '#b91c1c'};">${formatCurrency(netFiltered)}</div>
            </div>
          </div>

          <div class="table-container">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Student</th>
                  <th>Parent (User)</th>
                  <th>Description</th>
                  <th>Category</th>
                  <th>Type</th>
                  <th style="text-align: right;">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${
                  tableRows ||
                  '<tr><td colspan="7" style="padding:20px;text-align:center;color:#94a3b8;">No transactions found matching criteria.</td></tr>'
                }
              </tbody>
            </table>
          </div>

          <div class="footer-note">
            <span>Total Transactions: ${sortedTxs.length}</span>
            <span>Confidential Financial Record &bull; Generated from Student Ledger</span>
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

  const toggleSelectTx = (id: string) => {
    setSelectedTxIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedTxIds.length === sortedTxs.length && sortedTxs.length > 0) {
      setSelectedTxIds([]);
    } else {
      setSelectedTxIds(sortedTxs.map(t => t.id));
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden relative">
        {/* Floating Batch Delete Banner */}
        {selectedTxIds.length > 0 && (
          <div className="absolute top-0 left-0 right-0 bg-blue-600 text-white px-6 py-3 flex items-center justify-between z-10 animate-in slide-in-from-top-4 shadow-lg">
            <div className="flex items-center gap-3">
              <span className="bg-blue-800 text-blue-100 text-xs px-2.5 py-1 rounded-full font-bold">
                {selectedTxIds.length} Selected
              </span>
              <span className="text-sm font-medium">Batch Transaction Action</span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onBatchDeleteTransactions(selectedTxIds)}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 transition-colors rounded-xl text-xs font-semibold flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Selected
              </button>
              <button
                onClick={() => setSelectedTxIds([])}
                className="hover:bg-blue-500 p-1 rounded-lg transition-colors ml-2"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Top Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50">
          <div>
            <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-blue-600" />
              <span>Student Account Ledger</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Authoritative transaction audit and entry records
            </p>
          </div>
          <div className="bg-white px-5 py-2.5 rounded-xl border border-slate-200 text-center shadow-sm">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-0.5">
              Net Balance
            </p>
            <h3
              className={`text-lg font-bold ${
                grandTotal >= 0 ? 'text-slate-800' : 'text-rose-600'
              }`}
            >
              {formatCurrency(grandTotal)}
            </h3>
          </div>
        </div>

        {/* Action Controls & Filters */}
        <div className="p-5 border-b border-slate-100 bg-white space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-slate-100">
            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={() => onOpenModal('globalTransaction')}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Post Transaction</span>
              </button>
              <button
                onClick={() => onOpenModal('assessFees')}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors"
              >
                <Layers className="w-4 h-4" />
                <span>Assess Fees</span>
              </button>
              <button
                onClick={() => onOpenModal('batchTransaction')}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-sm flex items-center gap-1.5 transition-colors"
              >
                <Users className="w-4 h-4" />
                <span>Batch Transaction</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleDownloadCSV}
                className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-medium shadow-sm flex items-center gap-1.5 transition-colors"
                title="Download filtered transactions as CSV"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>Download CSV</span>
              </button>
              <button
                onClick={handlePrintPDF}
                className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-medium shadow-sm flex items-center gap-1.5 transition-colors"
                title="Print student ledger report or save as PDF"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>Print</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search user, student, or note..."
                value={filters.search}
                onChange={e => setFilters(prev => ({ ...prev, search: e.target.value }))}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <select
              value={filters.type}
              onChange={e => setFilters(prev => ({ ...prev, type: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            >
              <option value="all">All Transactions</option>
              <option value="credit">Credits (Payments & Inflows)</option>
              <option value="debit">Debits (Fees & Charges)</option>
            </select>
            <input
              type="date"
              value={filters.startDate}
              onChange={e => setFilters(prev => ({ ...prev, startDate: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="date"
              value={filters.endDate}
              onChange={e => setFilters(prev => ({ ...prev, endDate: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Ledger Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th className="px-5 py-3.5 w-10">
                  <button onClick={toggleSelectAll} className="p-0.5">
                    {selectedTxIds.length === sortedTxs.length && sortedTxs.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-blue-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                </th>
                <th
                  onClick={() => handleSort('date')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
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
                  onClick={() => handleSort('user')}
                  className="px-5 py-3.5 cursor-pointer hover:bg-slate-100"
                >
                  <div className="flex items-center gap-1">
                    Student{' '}
                    {sortConfig.key === 'user' &&
                      (sortConfig.direction === 'asc' ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      ))}
                  </div>
                </th>
                <th className="px-5 py-3.5">Parent (User)</th>
                <th className="px-5 py-3.5">Description</th>
                <th
                  onClick={() => handleSort('amount')}
                  className="px-5 py-3.5 text-right cursor-pointer hover:bg-slate-100"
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
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {sortedTxs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-slate-400">
                    No transactions match the selected filters.
                  </td>
                </tr>
              ) : (
                sortedTxs.map(t => {
                  const u = users.find(user => user.id === t.userId);
                  const student = u?.students?.find(s => s.id === t.studentId);
                  const isSelected = selectedTxIds.includes(t.id);

                  return (
                    <tr
                      key={t.id}
                      onClick={() => onViewTransaction(t.id)}
                      className={`hover:bg-slate-50 cursor-pointer group transition-colors ${
                        isSelected ? 'bg-blue-50/50' : ''
                      }`}
                    >
                      <td className="px-5 py-3.5" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectTx(t.id)}
                          className="w-4 h-4 text-blue-600 rounded"
                        />
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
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
                      <td className="px-5 py-3.5 font-semibold text-slate-800">
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            onNavigateToUser(t.userId);
                          }}
                          className="hover:text-blue-600 hover:underline text-left font-semibold text-slate-800"
                        >
                          {student?.name || 'Specific Student'}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-slate-500 text-xs">{u?.name || 'Unknown'}</td>
                      <td className="px-5 py-3.5 text-slate-700 text-xs">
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
                        className={`px-5 py-3.5 font-bold text-right whitespace-nowrap ${
                          t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {t.type === 'credit' ? '+' : '-'}
                        {formatCurrency(t.amount)}
                      </td>
                      <td
                        className="px-5 py-3.5 text-right whitespace-nowrap"
                        onClick={e => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1 opacity-70 group-hover:opacity-100">
                          <button
                            onClick={() => onEditTransaction(t.id)}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Edit Transaction"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => onDeleteTransaction(t.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Delete Transaction"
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
