import React, { useMemo } from 'react';
import {
  DollarSign,
  Database,
  Users,
  AlertCircle,
  BarChart,
  UserPlus,
  Plus,
  Layers,
  TrendingDown,
  Mail,
  BookOpen,
} from 'lucide-react';
import { User, Transaction, SiteSettings, CalendarEvent, UserNotification } from '../types/ledger';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import { DashboardWidget } from './DashboardWidget';
import { TransactionGlobalSearch } from './TransactionGlobalSearch';
import { GenericPaymentQrCard } from './GenericPaymentQrCard';
import { UpcomingEventsCard } from './UpcomingEventsCard';
import { NotificationsCard } from './NotificationsCard';

export { DashboardWidget, TransactionGlobalSearch };

interface AdminDashboardProps {
  users: User[];
  transactions: Transaction[];
  siteSettings: SiteSettings;
  grandTotal: number;
  negativeUsers: User[];
  onOpenModal: (type: string, userId?: string | null) => void;
  onNavigateToUser: (userId: string) => void;
  onNavigateToView: (view: string) => void;
  onFilterDirectory: (negativeOnly: boolean) => void;
  onSendRemindersAll: () => void;
  onViewTransaction: (txId: string) => void;
  onOpenPublicPayment?: () => void;
  calendarEvents?: CalendarEvent[];
  onOpenCalendarEvent?: (eventId: string) => void;
  onOpenVolunteerNeeds?: () => void;
  notifications?: UserNotification[];
  unreadNotificationsCount?: number;
  isPushSupported?: boolean;
  isPushSubscribed?: boolean;
  isTogglingPush?: boolean;
  onEnablePush?: () => Promise<void>;
  onMarkNotificationRead?: (id: string, isRead: boolean) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onOpenNotifications?: (tab?: 'inbox' | 'compose' | 'sent') => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  users,
  transactions,
  siteSettings,
  grandTotal,
  negativeUsers,
  onOpenModal,
  onNavigateToUser,
  onNavigateToView,
  onFilterDirectory,
  onSendRemindersAll,
  onViewTransaction,
  onOpenPublicPayment,
  calendarEvents = [],
  onOpenCalendarEvent,
  onOpenVolunteerNeeds,
  notifications = [],
  unreadNotificationsCount = 0,
  isPushSupported = false,
  isPushSubscribed = false,
  isTogglingPush = false,
  onEnablePush,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onOpenNotifications,
}) => {
  const masterUser = users.find(u => u.id === 'system_master_account');
  const masterTxs = useMemo(() => {
    return transactions.filter(t => t.userId === 'system_master_account');
  }, [transactions]);

  const masterBalance = useMemo(() => {
    const calculated = masterTxs.reduce(
      (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
      0
    );
    if (masterTxs.length > 0) return calculated;
    if (masterUser && typeof masterUser.balance === 'number') return masterUser.balance;
    return 0;
  }, [masterTxs, masterUser]);

  const regularUsers = users.filter(u => u.id !== 'system_master_account');
  const totalStudents = regularUsers.reduce((acc, u) => acc + (u.students?.length || 0), 0);
  const studentsInRed = negativeUsers.reduce((acc, u) => acc + (u.students?.length || 0), 0);

  const recentTxs = transactions
    .filter(t => t.userId !== 'system_master_account')
    .slice(0, 10);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Metric Cards */}
      <div
        className={`grid grid-cols-1 md:grid-cols-2 ${
          siteSettings.masterAccountEnabled ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        } gap-5`}
      >
        {/* Student Accounts Net Balance */}
        <div
          onClick={() => onNavigateToView('reports')}
          className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex items-center space-x-4 cursor-pointer hover:border-blue-300 hover:shadow-md transition-all group relative"
        >
          <div
            className={`p-4 rounded-2xl ${
              grandTotal >= 0 ? 'bg-blue-50 text-blue-600' : 'bg-rose-50 text-rose-600'
            }`}
          >
            <DollarSign className="w-7 h-7" />
          </div>
          <div className="flex-1">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Student Accounts Net
            </p>
            <h3
              className={`text-2xl font-bold ${
                grandTotal >= 0 ? 'text-slate-800' : 'text-rose-600'
              }`}
            >
              {formatCurrency(grandTotal)}
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {grandTotal < 0 ? 'Outstanding dues owed' : 'Positive account reserves'}
            </p>
          </div>
          <BarChart className="w-5 h-5 text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity absolute right-4 top-4" />
        </div>

        {/* Master Ledger Balance */}
        {siteSettings.masterAccountEnabled && (
          <div
            onClick={() => onNavigateToView('masterDashboard')}
            className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex items-center space-x-4 cursor-pointer hover:border-emerald-300 hover:shadow-md transition-all group relative"
          >
            <div
              className={`p-4 rounded-2xl ${
                masterBalance >= 0
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-rose-50 text-rose-600'
              }`}
            >
              <Database className="w-7 h-7" />
            </div>
            <div className="flex-1">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1 truncate">
                {siteSettings.masterAccountName || 'Master Ledger'}
              </p>
              <h3
                className={`text-2xl font-bold ${
                  masterBalance >= 0 ? 'text-emerald-900' : 'text-rose-600'
                }`}
              >
                {formatCurrency(masterBalance)}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">Total collected revenue balance</p>
            </div>
          </div>
        )}

        {/* Total Students */}
        <div
          onClick={() => {
            onFilterDirectory(false);
            onNavigateToView('directory');
          }}
          className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex items-center space-x-4 cursor-pointer hover:border-indigo-300 hover:shadow-md transition-all group relative"
        >
          <div className="p-4 rounded-2xl bg-indigo-50 text-indigo-600">
            <Users className="w-7 h-7" />
          </div>
          <div className="flex-1">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Enrolled Students
            </p>
            <h3 className="text-2xl font-bold text-slate-800">{totalStudents}</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Across {regularUsers.length} families
            </p>
          </div>
        </div>

        {/* Students in Red */}
        <div
          onClick={() => {
            onFilterDirectory(true);
            onNavigateToView('directory');
          }}
          className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 flex items-center space-x-4 cursor-pointer hover:border-amber-300 hover:shadow-md transition-all group relative"
        >
          <div
            className={`p-4 rounded-2xl ${
              negativeUsers.length > 0
                ? 'bg-amber-50 text-amber-600'
                : 'bg-emerald-50 text-emerald-600'
            }`}
          >
            <AlertCircle className="w-7 h-7" />
          </div>
          <div className="flex-1">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Accounts in Red
            </p>
            <h3 className="text-2xl font-bold text-slate-800">
              {negativeUsers.length}{' '}
              <span className="text-sm font-normal text-slate-500">
                ({studentsInRed} students)
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {negativeUsers.length > 0 ? 'Requires follow-up' : 'All accounts settled'}
            </p>
          </div>
        </div>
      </div>

      {/* Global Transaction Search Bar (Description, Entity/Vendor, Amount across entire system) */}
      <TransactionGlobalSearch
        transactions={transactions}
        users={users}
        siteSettings={siteSettings}
        onViewTransaction={onViewTransaction}
        onNavigateToUser={onNavigateToUser}
      />

      {/* Action Bar */}
      <div className="admin-action-bar flex flex-wrap gap-3">
        <button
          onClick={() => onOpenModal('newUser')}
          className="admin-action-btn admin-btn-new-account px-4 py-2.5 bg-emerald-600 text-white rounded-xl shadow-sm hover:bg-emerald-700 flex items-center gap-2 text-sm font-semibold transition-all"
        >
          <UserPlus className="w-4 h-4" />
          <span>New Account</span>
        </button>
        <button
          onClick={() => onOpenModal('globalTransaction')}
          className="admin-action-btn admin-btn-post-tx px-4 py-2.5 bg-blue-600 text-white rounded-xl shadow-sm hover:bg-blue-700 flex items-center gap-2 text-sm font-semibold transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Post Transaction</span>
        </button>
        <button
          onClick={() => onOpenModal('assessFees')}
          className="admin-action-btn admin-btn-assess-fees px-4 py-2.5 bg-purple-600 text-white rounded-xl shadow-sm hover:bg-purple-700 flex items-center gap-2 text-sm font-semibold transition-all"
        >
          <Layers className="w-4 h-4" />
          <span>Assess Fees</span>
        </button>
        <button
          onClick={() => onOpenModal('batchTransaction')}
          className="admin-action-btn admin-btn-batch-tx px-4 py-2.5 bg-indigo-600 text-white rounded-xl shadow-sm hover:bg-indigo-700 flex items-center gap-2 text-sm font-semibold transition-all"
        >
          <Users className="w-4 h-4" />
          <span>Batch Credit / Debit</span>
        </button>
      </div>

      {/* Messages & Notifications (with quick compose for admins) */}
      {siteSettings.pushNotificationsEnabled !== false &&
        onMarkNotificationRead &&
        onMarkAllNotificationsRead &&
        onOpenNotifications && (
          <NotificationsCard
            notifications={notifications}
            unreadCount={unreadNotificationsCount}
            isPushSupported={isPushSupported}
            isPushSubscribed={isPushSubscribed}
            isSubscribingPush={isTogglingPush}
            onEnablePush={onEnablePush}
            onMarkRead={onMarkNotificationRead}
            onMarkAllRead={onMarkAllNotificationsRead}
            onOpenAllNotifications={() => onOpenNotifications('inbox')}
            onNavigateActionView={onNavigateToView}
            canCompose
            onOpenCompose={() => onOpenNotifications('compose')}
            maxItems={3}
          />
        )}

      {/* Upcoming Events (Next 7 Days, max 3) — flags events missing required volunteers */}
      {siteSettings.calendarEnabled !== false && onOpenCalendarEvent && (
        <UpcomingEventsCard
          events={calendarEvents}
          siteSettings={siteSettings}
          onOpenCalendar={() => onNavigateToView('calendar')}
          onSelectEvent={onOpenCalendarEvent}
          flagVolunteerShortfall
          onOpenVolunteerNeeds={onOpenVolunteerNeeds}
        />
      )}

      {/* Generic Public Payment QR Code & Shareable URL */}
      {onOpenPublicPayment && (
        <GenericPaymentQrCard
          siteSettings={siteSettings}
          variant="admin"
          onOpenPublicPayment={onOpenPublicPayment}
          onNavigateToSettings={() => onNavigateToView('settings')}
        />
      )}

      {/* Overdue Accounts Alert Banner */}
      {negativeUsers.length > 0 && (
        <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-4">
            <div>
              <h3 className="text-rose-900 font-bold flex items-center gap-2 text-base">
                <TrendingDown className="w-5 h-5 text-rose-600 shrink-0" />
                <span>Overdue Accounts Requiring Action</span>
              </h3>
              <p className="text-xs text-rose-700 mt-0.5">
                {negativeUsers.length} accounts currently have a negative balance.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  onFilterDirectory(true);
                  onNavigateToView('directory');
                }}
                className="admin-btn-directory px-3.5 py-1.5 bg-white text-rose-800 hover:bg-rose-50 text-xs font-semibold rounded-lg shadow-sm border border-rose-200 transition-all"
              >
                View in Directory
              </button>
              <button
                onClick={onSendRemindersAll}
                className="admin-action-btn admin-btn-reminders px-3.5 py-1.5 bg-rose-600 text-white hover:bg-rose-700 text-xs font-semibold rounded-lg shadow-sm transition-all flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email All Reminders</span>
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[...negativeUsers]
              .sort((a, b) => a.balance - b.balance)
              .slice(0, 4)
              .map(u => (
                <div
                  key={u.id}
                  onClick={() => onNavigateToUser(u.id)}
                  className="bg-white rounded-xl p-3.5 shadow-sm flex justify-between items-center cursor-pointer hover:border-rose-300 border border-slate-100 transition-all hover:scale-[1.01]"
                >
                  <div className="truncate pr-2">
                    <p className="font-semibold text-slate-800 text-sm truncate">
                      {u.students?.map(s => s.name).join(', ') || u.name}
                    </p>
                    <p className="text-xs text-slate-400 truncate">{u.name}</p>
                  </div>
                  <p className="font-bold text-rose-600 text-sm shrink-0">
                    {formatCurrency(u.balance)}
                  </p>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Fiscal Year Cash Flow Visualization Widget (Monthly Credit vs Debit via Recharts) */}
      <DashboardWidget
        transactions={transactions}
        siteSettings={siteSettings}
        users={users}
        onNavigateToLedger={() => onNavigateToView('ledger')}
      />

      {/* Recent Activity Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
          <div>
            <h3 className="text-base font-bold text-slate-800">Recent Transactions</h3>
            <p className="text-xs text-slate-500">Latest recorded student ledger entries</p>
          </div>
          <button
            onClick={() => onNavigateToView('ledger')}
            className="admin-btn-open-ledger px-3.5 py-1.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-all shadow-sm"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Open Ledger</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-semibold border-b border-slate-100">
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Student</th>
                <th className="px-6 py-3">Parent</th>
                <th className="px-6 py-3">Description</th>
                <th className="px-6 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {recentTxs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-slate-400">
                    No transactions recorded yet. Click "Post Transaction" above to begin.
                  </td>
                </tr>
              ) : (
                recentTxs.map(t => {
                  const u = users.find(user => user.id === t.userId);
                  const student = u?.students?.find(s => s.id === t.studentId);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onViewTransaction(t.id)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="px-6 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTime(t.date)}
                      </td>
                      <td className="px-6 py-3.5 font-semibold text-slate-800">
                        {student?.name || 'Specific Student'}
                      </td>
                      <td className="px-6 py-3.5 text-slate-500">{u?.name || 'Unknown'}</td>
                      <td className="px-6 py-3.5 text-slate-700">{t.description}</td>
                      <td
                        className={`px-6 py-3.5 font-bold text-right whitespace-nowrap ${
                          t.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {t.type === 'credit' ? '+' : '-'}
                        {formatCurrency(t.amount)}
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
