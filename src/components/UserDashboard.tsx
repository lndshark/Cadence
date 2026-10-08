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
} from 'lucide-react';
import { User, Transaction, SiteSettings } from '../types/ledger';
import {
  formatCurrency,
  formatDateTime,
  formatPhoneNumber,
  exportCSV,
  exportPDF,
} from '../utils/formatters';

interface UserDashboardProps {
  user: User;
  transactions: Transaction[];
  activeUser: User;
  siteSettings: SiteSettings;
  onBackToAdmin?: () => void;
  onOpenModal: (type: string, userId?: string | null, studentId?: string | null, txId?: string | null) => void;
  onDeleteUser: (userId: string) => void;
  onEmailBalance: (user: User) => void;
  onEditTransaction: (txId: string) => void;
  onDeleteTransaction: (txId: string) => void;
  onViewTransaction: (txId: string) => void;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({
  user,
  transactions,
  activeUser,
  siteSettings,
  onBackToAdmin,
  onOpenModal,
  onDeleteUser,
  onEmailBalance,
  onEditTransaction,
  onDeleteTransaction,
  onViewTransaction,
}) => {
  const isAdmin = activeUser.isAdmin;
  const isOwnProfile = activeUser.id === user.id;

  const [dateFilter, setDateFilter] = useState({ start: '', end: '' });
  const [selectedStudentFilter, setSelectedStudentFilter] = useState<string>('all');
  const [notice, setNotice] = useState<string | null>(null);

  const userTxs = useMemo(() => {
    return transactions.filter(t => t.userId === user.id);
  }, [transactions, user.id]);

  const filteredTxs = useMemo(() => {
    return userTxs.filter(t => {
      const txDate = new Date(t.date);
      const afterStart =
        !dateFilter.start || txDate >= new Date(dateFilter.start + 'T00:00:00');
      const beforeEnd =
        !dateFilter.end || txDate <= new Date(dateFilter.end + 'T23:59:59');
      const matchesStudent =
        selectedStudentFilter === 'all' || t.studentId === selectedStudentFilter;
      return afterStart && beforeEnd && matchesStudent;
    });
  }, [userTxs, dateFilter, selectedStudentFilter]);

  const hasStudents = user.students && user.students.length > 0;

  const handleExportStatement = (type: 'csv' | 'pdf') => {
    const selectedStudent = user.students?.find(s => s.id === selectedStudentFilter);
    const headers = ['Date', 'Student Applied', 'Description', 'Type', 'Amount'];
    const data = filteredTxs.map(t => {
      const st = user.students?.find(s => s.id === t.studentId);
      return [
        formatDateTime(t.date),
        st?.name || 'Specific Student',
        t.description,
        t.type.toUpperCase(),
        formatCurrency(t.amount),
      ];
    });

    const summary = [
      { label: 'Account Holder', value: user.name },
      {
        label: 'Student Scope',
        value: selectedStudent ? selectedStudent.name : 'All Registered Students',
      },
      {
        label: 'Current Account Balance',
        value: formatCurrency(
          selectedStudent && selectedStudent.balance !== undefined
            ? selectedStudent.balance
            : user.balance
        ),
      },
      {
        label: 'Statement Date Range',
        value:
          dateFilter.start || dateFilter.end
            ? `${dateFilter.start || 'Start'} to ${dateFilter.end || 'End'}`
            : 'All Recorded Time',
      },
    ];

    const studentSuffix = selectedStudent ? `_${selectedStudent.name.replace(/\s+/g, '_')}` : '';
    const filename = `${user.name.replace(/\s+/g, '_')}${studentSuffix}_Statement`;
    if (type === 'csv') {
      exportCSV(filename, headers, data, summary);
    } else {
      exportPDF(
        `${user.name} - Official Student Account Statement ${selectedStudent ? `(${selectedStudent.name})` : ''}`,
        headers,
        data,
        summary
      );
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
        <div className="flex-1 flex justify-between items-start">
          <div>
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <span>{isOwnProfile ? 'My Account Dashboard' : `${user.name}'s Account`}</span>
              {user.isAdmin && (
                <span className="text-[11px] font-semibold px-2 py-0.5 bg-amber-100 text-amber-800 rounded-md border border-amber-200 flex items-center gap-1">
                  <Shield className="w-3 h-3" /> Admin
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
          </div>

          {(isOwnProfile || isAdmin) && (
            <button
              onClick={() => onOpenModal(isAdmin ? 'editUser' : 'editProfile', user.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-colors border border-slate-200"
            >
              <Edit className="w-3.5 h-3.5" />
              <span>{isAdmin ? 'Edit Account' : 'Edit Profile'}</span>
            </button>
          )}
        </div>
      </div>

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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Balance & Quick Actions */}
        <div className="space-y-5 lg:col-span-1">
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Total Family Account Balance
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

            <div className="space-y-2.5">
              {siteSettings.paymentUrl ? (
                <a
                  href={siteSettings.paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm shadow-sm transition-colors"
                >
                  <Wallet className="w-4 h-4" />
                  <span>Make an Online Payment</span>
                </a>
              ) : (
                <button
                  onClick={() =>
                    setNotice('Online payment URL is not configured yet. Please contact the treasurer.')
                  }
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-indigo-600/90 hover:bg-indigo-700 text-white font-semibold rounded-xl text-sm shadow-sm transition-colors"
                >
                  <Wallet className="w-4 h-4" />
                  <span>Make an Online Payment</span>
                </button>
              )}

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
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold rounded-xl text-xs border border-emerald-200 transition-colors"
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
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-rose-50 text-rose-700 hover:bg-rose-100 font-semibold rounded-xl text-xs border border-rose-200 transition-colors"
                  >
                    <Minus className="w-4 h-4" /> Add Debit (Charge)
                  </button>
                  <button
                    onClick={() => onEmailBalance(user)}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold rounded-xl text-xs border border-blue-200 transition-colors"
                  >
                    <Mail className="w-4 h-4" /> Email Balance Statement
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Family Profile & Registered Students Breakdown */}
          <div className="bg-slate-50/80 rounded-2xl p-6 border border-slate-200">
            <h4 className="font-bold text-slate-700 text-sm mb-4 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-slate-500" />
              <span>Family Profile & Students</span>
            </h4>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="text-slate-500">Phone</span>
                <span className="text-slate-800 font-medium">
                  {formatPhoneNumber(user.phoneNumber)}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="text-slate-500">Total Entries</span>
                <span className="text-slate-800 font-medium">{userTxs.length} transactions</span>
              </div>
              <div className="flex justify-between border-b border-slate-200/60 pb-2">
                <span className="text-slate-500">Last Reminder</span>
                <span className="text-slate-800 font-medium">
                  {user.lastEmailed ? formatDateTime(user.lastEmailed) : 'Never sent'}
                </span>
              </div>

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
                      const studentBalance = s.balance !== undefined ? s.balance : 0;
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
                                <div className="font-bold text-slate-800 text-xs">{s.name}</div>
                                <div className="text-[10px] text-slate-400">
                                  {s.schoolLevel} {s.section && `• ${s.section}`}
                                </div>
                              </div>
                            </div>

                            <div className="text-right">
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
                          </div>

                          {/* Quick student-specific transaction buttons for admins */}
                          {isAdmin && (
                            <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-100">
                              <button
                                onClick={() => onOpenModal('credit', user.id, s.id)}
                                className="flex-1 py-1 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-colors border border-emerald-200/60"
                                title={`Add credit directly to ${s.name}`}
                              >
                                <Plus className="w-3 h-3" /> Credit {s.name.split(' ')[0]}
                              </button>
                              <button
                                onClick={() => onOpenModal('debit', user.id, s.id)}
                                className="flex-1 py-1 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold rounded-lg text-[11px] flex items-center justify-center gap-1 transition-colors border border-rose-200/60"
                                title={`Add debit directly to ${s.name}`}
                              >
                                <Minus className="w-3 h-3" /> Debit {s.name.split(' ')[0]}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold block">No Students Registered:</span>
                        Transactions must be applied to a Student, not a General Family Account. Please edit this account to register at least one student.
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {isAdmin && !isOwnProfile && (
                <button
                  onClick={() => onDeleteUser(user.id)}
                  className="w-full mt-4 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Account</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Transaction History */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 h-full flex flex-col">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-5 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <Activity className="w-4 h-4 text-blue-600" />
                  <span>Student Ledger Statement</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Itemized credits, dues, and payment records applied to students
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {/* Student Filter Dropdown */}
                {user.students && user.students.length > 1 && (
                  <div className="flex items-center gap-1">
                    <Filter className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={selectedStudentFilter}
                      onChange={e => setSelectedStudentFilter(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none font-medium text-slate-700"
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

                <input
                  type="date"
                  value={dateFilter.start}
                  onChange={e => setDateFilter(prev => ({ ...prev, start: e.target.value }))}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none"
                />
                <span className="text-slate-400">-</span>
                <input
                  type="date"
                  value={dateFilter.end}
                  onChange={e => setDateFilter(prev => ({ ...prev, end: e.target.value }))}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs outline-none"
                />
                {(dateFilter.start || dateFilter.end || selectedStudentFilter !== 'all') && (
                  <button
                    onClick={() => {
                      setDateFilter({ start: '', end: '' });
                      setSelectedStudentFilter('all');
                    }}
                    className="text-slate-400 hover:text-rose-500 p-1"
                    title="Clear filters"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                <div className="flex gap-1 ml-2 border-l border-slate-200 pl-2">
                  <button
                    onClick={() => handleExportStatement('csv')}
                    className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 transition-colors"
                    title="Export CSV Statement"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleExportStatement('pdf')}
                    className="p-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 transition-colors"
                    title="Print Statement"
                  >
                    <Printer className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Applied Student</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredTxs.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 5 : 4} className="px-4 py-10 text-center text-slate-400">
                        No transactions found matching your criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredTxs.map(t => {
                      const student = user.students?.find(s => s.id === t.studentId);
                      return (
                        <tr
                          key={t.id}
                          onClick={() => onViewTransaction(t.id)}
                          className="hover:bg-slate-50 cursor-pointer group transition-colors"
                        >
                          <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                            {formatDateTime(t.date)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-800 text-xs">
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md border border-blue-100 font-medium">
                              <UserIcon className="w-3 h-3 text-blue-500" />
                              <span>{student?.name || 'Specific Student'}</span>
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-700 text-xs">
                            <div className="flex items-center gap-1.5">
                              <span>{t.description}</span>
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
          </div>
        </div>
      </div>
    </div>
  );
};
