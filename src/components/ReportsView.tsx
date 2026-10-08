import React, { useState } from 'react';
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
} from 'lucide-react';
import { User, Transaction } from '../types/ledger';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatPhoneNumber,
  exportCSV,
  exportPDF,
} from '../utils/formatters';

interface ReportsViewProps {
  users: User[];
  transactions: Transaction[];
  grandTotal: number;
  fiscalYearStart?: string;
  masterAccountEnabled?: boolean;
  masterAccountName?: string;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  users,
  transactions,
  grandTotal,
  fiscalYearStart = '07-01',
  masterAccountEnabled = true,
  masterAccountName = 'Master Account',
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

  // Preview modal state
  const [previewData, setPreviewData] = useState<{
    title: string;
    headers: string[];
    data: (string | number)[][];
    summary?: Array<{ label: string; value: string }>;
  } | null>(null);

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
      u.email,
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
        u.email,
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
      <div>
        <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
          <BarChart className="w-6 h-6 text-slate-600" />
          <span>Financial Reports & Audits</span>
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Generate, preview, export to CSV, and print formatted official statements
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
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
              <h3 className="text-base font-bold text-slate-800">{previewData.title}</h3>
              <button
                onClick={() => setPreviewData(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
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
