import React, { useState, useMemo, useRef } from 'react';
import {
  Search,
  X,
  Filter,
  DollarSign,
  ArrowUpDown,
  Building2,
  FileSpreadsheet,
  BookOpen,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Calendar,
  Tag,
  SlidersHorizontal,
} from 'lucide-react';
import { Transaction, User, SiteSettings } from '../types/ledger';
import { formatCurrency, formatDateTime, exportCSV } from '../utils/formatters';

export interface TransactionGlobalSearchProps {
  transactions: Transaction[];
  users: User[];
  onViewTransaction: (txId: string) => void;
  onNavigateToUser: (userId: string) => void;
  className?: string;
  siteSettings?: SiteSettings;
}

export const TransactionGlobalSearch: React.FC<TransactionGlobalSearchProps> = ({
  transactions,
  users,
  onViewTransaction,
  onNavigateToUser,
  className = '',
  siteSettings,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'credit' | 'debit'>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'students' | 'master'>('all');
  const [sortBy, setSortBy] = useState<'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc'>(
    'date-desc'
  );
  const [showFilters, setShowFilters] = useState(false);
  const [pageSize, setPageSize] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);

  const inputRef = useRef<HTMLInputElement>(null);

  // Fast user map for lookup
  const userMap = useMemo(() => {
    const map = new Map<string, User>();
    users.forEach(u => map.set(u.id, u));
    return map;
  }, [users]);

  // Filter & Search Logic
  const matchingTransactions = useMemo(() => {
    const rawQuery = searchQuery.trim();
    if (!rawQuery && typeFilter === 'all' && scopeFilter === 'all') {
      return [];
    }

    const queryLower = rawQuery.toLowerCase();

    // Check if query could be an amount (e.g. "$50", "50", "50.00", "1,200")
    const cleanedNumberStr = rawQuery.replace(/[$,]/g, '').trim();
    const queryNumber = parseFloat(cleanedNumberStr);
    const isNumericQuery = !isNaN(queryNumber) && cleanedNumberStr.length > 0;

    return transactions.filter(t => {
      // Type filter
      if (typeFilter !== 'all' && t.type !== typeFilter) {
        return false;
      }

      // Scope filter
      if (scopeFilter === 'students' && t.userId === 'system_master_account') {
        return false;
      }
      if (scopeFilter === 'master' && t.userId !== 'system_master_account') {
        return false;
      }

      // If no query string, pass if filters are applied
      if (!queryLower) {
        return true;
      }

      // 1. Match description
      if (t.description && t.description.toLowerCase().includes(queryLower)) {
        return true;
      }

      // 2. Match entity (vendor/organization/payee)
      if (t.entity && t.entity.toLowerCase().includes(queryLower)) {
        return true;
      }

      // 3. Match amount
      if (isNumericQuery) {
        const amtStr = String(t.amount);
        const amtFormatted = t.amount.toFixed(2);
        if (
          amtStr.includes(cleanedNumberStr) ||
          amtFormatted.includes(cleanedNumberStr) ||
          Math.abs(t.amount - queryNumber) < 0.001
        ) {
          return true;
        }
      }

      // 4. Match category
      if (t.category && t.category.toLowerCase().includes(queryLower)) {
        return true;
      }

      // 5. Match user / parent name
      const user = userMap.get(t.userId);
      if (user && user.name.toLowerCase().includes(queryLower)) {
        return true;
      }

      // 6. Match student name
      if (user?.students && t.studentId) {
        const student = user.students.find(s => s.id === t.studentId);
        if (student && student.name.toLowerCase().includes(queryLower)) {
          return true;
        }
      }

      return false;
    });
  }, [transactions, searchQuery, typeFilter, scopeFilter, userMap]);

  // Sort matching results
  const sortedTransactions = useMemo(() => {
    return [...matchingTransactions].sort((a, b) => {
      if (sortBy === 'date-desc') {
        return new Date(b.date).getTime() - new Date(a.date).getTime();
      }
      if (sortBy === 'date-asc') {
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      }
      if (sortBy === 'amount-desc') {
        return b.amount - a.amount;
      }
      if (sortBy === 'amount-asc') {
        return a.amount - b.amount;
      }
      return 0;
    });
  }, [matchingTransactions, sortBy]);

  // Pagination
  const totalPages = Math.ceil(sortedTransactions.length / pageSize) || 1;
  const paginatedTransactions = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedTransactions.slice(start, start + pageSize);
  }, [sortedTransactions, currentPage, pageSize]);

  // Stats summary for matching transactions
  const searchStats = useMemo(() => {
    let creditSum = 0;
    let debitSum = 0;
    let creditCount = 0;
    let debitCount = 0;

    matchingTransactions.forEach(t => {
      if (t.type === 'credit') {
        creditSum += t.amount;
        creditCount++;
      } else {
        debitSum += t.amount;
        debitCount++;
      }
    });

    return {
      total: matchingTransactions.length,
      creditSum,
      debitSum,
      creditCount,
      debitCount,
      net: creditSum - debitSum,
    };
  }, [matchingTransactions]);

  const handleClear = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setScopeFilter('all');
    setCurrentPage(1);
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  const handleExportSearchResults = () => {
    const headers = [
      'Transaction ID',
      'Date',
      'Type',
      'Amount',
      'Description',
      'Entity / Vendor',
      'Category',
      'Account / Parent',
      'Student',
    ];
    const data = sortedTransactions.map(t => {
      const u = userMap.get(t.userId);
      const s = u?.students?.find(st => st.id === t.studentId);
      return [
        t.id,
        formatDateTime(t.date),
        t.type.toUpperCase(),
        t.amount.toFixed(2),
        t.description,
        t.entity || '—',
        t.category || '—',
        u?.name || t.userId,
        s?.name || '—',
      ];
    });
    const summary = [
      { label: 'Search Query', value: searchQuery || 'None' },
      { label: 'Type Filter', value: typeFilter.toUpperCase() },
      { label: 'Matches Found', value: sortedTransactions.length.toString() },
      { label: 'Matching Credits', value: formatCurrency(searchStats.creditSum) },
      { label: 'Matching Debits', value: formatCurrency(searchStats.debitSum) },
      { label: 'Matching Net', value: formatCurrency(searchStats.net) },
    ];
    exportCSV('transaction_search_results.csv', headers, data, summary);
  };

  const isSearchActive = searchQuery.trim().length > 0 || typeFilter !== 'all' || scopeFilter !== 'all';

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Search Input Bar Card */}
      <div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-200/80 hover:border-slate-300 transition-all">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
          {/* Main Search Input */}
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-5 h-5 text-blue-600" />
            </div>
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search all transactions by description, entity, or amount (e.g., 'Camp', 'Stripe', '$50.00')..."
              className="w-full pl-11 pr-10 py-3 bg-slate-50 hover:bg-slate-50/80 focus:bg-white text-sm text-slate-800 placeholder-slate-400 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600"
                title="Clear search query"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Filter Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Type selector */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/60">
              <button
                onClick={() => {
                  setTypeFilter('all');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  typeFilter === 'all'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                All
              </button>
              <button
                onClick={() => {
                  setTypeFilter('credit');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  typeFilter === 'credit'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Credits
              </button>
              <button
                onClick={() => {
                  setTypeFilter('debit');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  typeFilter === 'debit'
                    ? 'bg-white text-rose-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Debits
              </button>
            </div>

            {/* Filter Toggle Button */}
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={`p-2.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                showFilters || scopeFilter !== 'all' || sortBy !== 'date-desc'
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
              title="Toggle advanced sorting & filters"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">Filters</span>
            </button>

            {isSearchActive && (
              <button
                onClick={handleClear}
                className="px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                title="Reset all search parameters"
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Filter Bar */}
        {showFilters && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs animate-in fade-in">
            <div className="flex flex-wrap items-center gap-4">
              {/* Account Scope */}
              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-medium">Account:</span>
                <select
                  value={scopeFilter}
                  onChange={e => {
                    setScopeFilter(e.target.value as any);
                    setCurrentPage(1);
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="all">All Accounts (Student + Master)</option>
                  <option value="students">Student Ledgers Only</option>
                  <option value="master">{siteSettings?.masterAccountName || 'Master Ledger'} Only</option>
                </select>
              </div>

              {/* Sort Order */}
              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-medium">Sort By:</span>
                <select
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value as any)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value="date-desc">Date: Most Recent First</option>
                  <option value="date-asc">Date: Oldest First</option>
                  <option value="amount-desc">Amount: Highest First</option>
                  <option value="amount-asc">Amount: Lowest First</option>
                </select>
              </div>

              {/* Page size */}
              <div className="flex items-center gap-2">
                <span className="text-slate-500 font-medium">Per Page:</span>
                <select
                  value={pageSize}
                  onChange={e => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </div>
            </div>

            {/* Quick search suggestion tags */}
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span>Quick:</span>
              <button
                onClick={() => {
                  setSearchQuery('Registration');
                  setCurrentPage(1);
                }}
                className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md font-medium"
              >
                Registration
              </button>
              <button
                onClick={() => {
                  setSearchQuery('Dues');
                  setCurrentPage(1);
                }}
                className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md font-medium"
              >
                Dues
              </button>
              <button
                onClick={() => {
                  setSearchQuery('100');
                  setCurrentPage(1);
                }}
                className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md font-medium"
              >
                $100
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Search Results Display (Appears when search query or filters are active) */}
      {isSearchActive && (
        <div className="bg-white rounded-2xl shadow-sm border border-blue-200/80 overflow-hidden animate-in fade-in duration-200">
          {/* Results Summary Header */}
          <div className="px-6 py-4 bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-white border-b border-blue-100 flex flex-col md:flex-row justify-between md:items-center gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-800">
                  Transaction Search Results
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-600 text-white shadow-sm">
                  {matchingTransactions.length} found
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {searchQuery ? (
                  <span>
                    Matching query <strong className="text-slate-800">"{searchQuery}"</strong>
                  </span>
                ) : (
                  <span>Filtered transaction records across the system</span>
                )}
                {typeFilter !== 'all' && <span> • {typeFilter.toUpperCase()}s only</span>}
                {scopeFilter !== 'all' && <span> • {scopeFilter} scope</span>}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {/* Financial KPI summary of search results */}
              <div className="hidden lg:flex items-center gap-3 text-xs">
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-800 font-semibold flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                  <span>+{formatCurrency(searchStats.creditSum)}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-100 text-rose-800 font-semibold flex items-center gap-1.5">
                  <TrendingDown className="w-3.5 h-3.5 text-rose-600" />
                  <span>-{formatCurrency(searchStats.debitSum)}</span>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-100 text-blue-900 font-bold">
                  Net: {searchStats.net >= 0 ? '+' : ''}
                  {formatCurrency(searchStats.net)}
                </div>
              </div>

              {/* Action Buttons */}
              <button
                onClick={handleExportSearchResults}
                disabled={sortedTransactions.length === 0}
                className="px-3.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl border border-slate-200 flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
                title="Export search results to CSV"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
                <span>Export CSV</span>
              </button>

              <button
                onClick={handleClear}
                className="px-3 py-1.5 bg-slate-200/70 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition-colors"
              >
                Close Search
              </button>
            </div>
          </div>

          {/* Results Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50/80 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                  <th className="px-6 py-3">Date</th>
                  <th className="px-6 py-3">Account / Student</th>
                  <th className="px-6 py-3">Description</th>
                  <th className="px-6 py-3">Entity / Vendor</th>
                  <th className="px-6 py-3">Category</th>
                  <th className="px-6 py-3 text-right">Amount</th>
                  <th className="px-6 py-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-slate-400">
                      <div className="max-w-md mx-auto space-y-2">
                        <Search className="w-8 h-8 text-slate-300 mx-auto" />
                        <p className="font-semibold text-slate-700 text-base">
                          No matching transactions found
                        </p>
                        <p className="text-xs text-slate-500">
                          We couldn't find any transaction matching description, entity, or amount
                          with "{searchQuery}". Try modifying your query or clearing filters.
                        </p>
                        <button
                          onClick={handleClear}
                          className="mt-3 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition-colors shadow-sm"
                        >
                          Clear Search
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedTransactions.map(t => {
                    const user = userMap.get(t.userId);
                    const isMaster = t.userId === 'system_master_account';
                    const student = user?.students?.find(s => s.id === t.studentId);

                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-blue-50/40 transition-colors group"
                      >
                        {/* Date */}
                        <td className="px-6 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTime(t.date)}
                        </td>

                        {/* Account & Student */}
                        <td className="px-6 py-3.5">
                          {isMaster ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-xs font-semibold border border-emerald-200">
                              {siteSettings?.masterAccountName || 'Master Ledger'}
                            </span>
                          ) : (
                            <div>
                              <p className="font-semibold text-slate-800 text-sm">
                                {student?.name || 'All Students'}
                              </p>
                              <p className="text-xs text-slate-400">
                                {user?.name || 'Unknown Account'}
                              </p>
                            </div>
                          )}
                        </td>

                        {/* Description */}
                        <td className="px-6 py-3.5 max-w-xs">
                          <p className="font-medium text-slate-800 text-sm line-clamp-2">
                            {t.description}
                          </p>
                        </td>

                        {/* Entity */}
                        <td className="px-6 py-3.5 text-xs">
                          {t.entity ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold border border-slate-200/60">
                              <Building2 className="w-3 h-3 text-slate-500" />
                              <span>{t.entity}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs italic">—</span>
                          )}
                        </td>

                        {/* Category */}
                        <td className="px-6 py-3.5 text-xs">
                          {t.category ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 text-slate-600 border border-slate-200 font-medium">
                              <Tag className="w-2.5 h-2.5 text-slate-400" />
                              <span>{t.category}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs italic">—</span>
                          )}
                        </td>

                        {/* Amount */}
                        <td
                          className={`px-6 py-3.5 font-bold text-right whitespace-nowrap text-sm ${
                            t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {t.type === 'credit' ? '+' : '-'}
                          {formatCurrency(t.amount)}
                        </td>

                        {/* Actions */}
                        <td className="px-6 py-3.5 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => onViewTransaction(t.id)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-blue-600 hover:text-white text-slate-700 text-xs font-semibold rounded-lg transition-colors"
                              title="View full transaction details"
                            >
                              Details
                            </button>
                            {!isMaster && (
                              <button
                                onClick={() => onNavigateToUser(t.userId)}
                                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                                title="Open student/family account ledger"
                              >
                                <ArrowRight className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Results Pagination & Footer */}
          {sortedTransactions.length > 0 && (
            <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row justify-between sm:items-center gap-3 text-xs text-slate-500">
              <div>
                Showing {(currentPage - 1) * pageSize + 1} to{' '}
                {Math.min(currentPage * pageSize, sortedTransactions.length)} of{' '}
                {sortedTransactions.length} transactions
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50"
                  >
                    Previous
                  </button>
                  <span className="font-semibold text-slate-700">
                    Page {currentPage} of {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-medium text-slate-700 disabled:opacity-40 hover:bg-slate-50"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
