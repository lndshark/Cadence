import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Bell,
  BellRing,
  BellOff,
  BellPlus,
  CheckCheck,
  Search,
  Trash2,
  Send,
  Users,
  Mail,
  MailOpen,
  ExternalLink,
  RefreshCw,
  Loader2,
  Sparkles,
  Megaphone,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Eye,
  Filter,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react';
import {
  User,
  SiteSettings,
  UserNotification,
  SentNotificationSummary,
  NotificationCategory,
  NotificationPriority,
  NotificationAudienceType,
  PushStatusInfo,
} from '../types/ledger';
import {
  apiGetSentNotifications,
  apiSendNotification,
  apiDeleteSentNotification,
  apiSendTestPush,
  apiGetPushStatus,
} from '../services/api';
import {
  NOTIFICATION_CATEGORY_META,
  getNotificationCategoryIcon,
  getActionViewLabel,
} from './NotificationsCard';
import { formatDateTime } from '../utils/formatters';
import { hasAnyAdminRole, isFullAdmin } from '../utils/permissions';
import { BrowserPushPermission } from '../utils/pushClient';

interface NotificationsViewProps {
  activeUser: User;
  users: User[];
  siteSettings: SiteSettings;
  notifications: UserNotification[];
  unreadCount: number;
  isLoadingNotifications: boolean;
  isPushSupported: boolean;
  pushPermission: BrowserPushPermission;
  isPushSubscribed: boolean;
  isTogglingPush: boolean;
  initialTab?: 'inbox' | 'compose' | 'sent';
  onEnablePush: () => Promise<void>;
  onDisablePush: () => Promise<void>;
  onRefreshNotifications: () => Promise<void>;
  onMarkRead: (id: string, isRead: boolean) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onDeleteNotification: (id: string) => Promise<void>;
  onNavigateView: (view: string) => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const CATEGORY_OPTIONS: { value: NotificationCategory; label: string }[] = [
  { value: 'general', label: 'Announcement' },
  { value: 'event', label: 'Event' },
  { value: 'volunteer', label: 'Volunteer' },
  { value: 'fundraising', label: 'Fundraising' },
  { value: 'financial', label: 'Financial' },
  { value: 'asset', label: 'Assets & Instruments' },
  { value: 'document', label: 'Document' },
  { value: 'urgent', label: 'Urgent Alert' },
];

const AUDIENCE_OPTIONS: {
  value: NotificationAudienceType;
  label: string;
  description: string;
}[] = [
  { value: 'all', label: 'All Members', description: 'Every family, parent, and student login' },
  { value: 'parents', label: 'Parents & Guardians', description: 'Primary & secondary parent accounts' },
  { value: 'students', label: 'Students', description: 'Individual student logins' },
  { value: 'admins', label: 'Administrators', description: 'Full & scoped admin coordinators' },
  { value: 'section', label: 'By Section', description: 'Families & students in a specific section' },
  { value: 'users', label: 'Specific Accounts', description: 'Pick individual accounts' },
];

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  activeUser,
  users,
  siteSettings,
  notifications,
  unreadCount,
  isLoadingNotifications,
  isPushSupported,
  pushPermission,
  isPushSubscribed,
  isTogglingPush,
  initialTab = 'inbox',
  onEnablePush,
  onDisablePush,
  onRefreshNotifications,
  onMarkRead,
  onMarkAllRead,
  onDeleteNotification,
  onNavigateView,
  showToast,
}) => {
  const canBroadcast = hasAnyAdminRole(activeUser);
  const isFullAdminUser = isFullAdmin(activeUser);

  const [activeTab, setActiveTab] = useState<'inbox' | 'compose' | 'sent'>(
    initialTab !== 'inbox' && canBroadcast ? initialTab : 'inbox'
  );

  // Sync tab when navigated via quick action
  useEffect(() => {
    if (initialTab !== 'inbox' && canBroadcast) {
      setActiveTab(initialTab);
    }
  }, [initialTab, canBroadcast]);

  // Inbox filters & expanded state
  const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [showPushSettings, setShowPushSettings] = useState(false);

  // Push status metadata from server
  const [pushStatus, setPushStatus] = useState<PushStatusInfo | null>(null);

  // Admin sent history
  const [sentHistory, setSentHistory] = useState<SentNotificationSummary[]>([]);
  const [isLoadingSent, setIsLoadingSent] = useState(false);
  const [confirmDeleteSentId, setConfirmDeleteSentId] = useState<string | null>(null);

  // Admin compose form state
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<NotificationCategory>('general');
  const [priority, setPriority] = useState<NotificationPriority>('normal');
  const [audienceType, setAudienceType] = useState<NotificationAudienceType>('all');
  const [selectedSection, setSelectedSection] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [userPickerQuery, setUserPickerQuery] = useState('');
  const [actionView, setActionView] = useState<string>('');
  const [isSending, setIsSending] = useState(false);

  const loadPushStatus = useCallback(async () => {
    try {
      const status = await apiGetPushStatus();
      setPushStatus(status);
    } catch {
      // ignore transient status errors
    }
  }, []);

  const loadSentHistory = useCallback(async () => {
    if (!canBroadcast) return;
    setIsLoadingSent(true);
    try {
      const items = await apiGetSentNotifications(80);
      setSentHistory(items);
    } catch (err: any) {
      showToast(err.message || 'Failed to load sent notifications', 'error');
    } finally {
      setIsLoadingSent(false);
    }
  }, [canBroadcast, showToast]);

  useEffect(() => {
    loadPushStatus();
  }, [loadPushStatus, isPushSubscribed]);

  useEffect(() => {
    if (canBroadcast && (activeTab === 'sent' || activeTab === 'compose')) {
      loadSentHistory();
    }
  }, [canBroadcast, activeTab, loadSentHistory]);

  const regularUsers = useMemo(
    () =>
      users
        .filter(u => u.id !== 'system_master_account')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  const availableSections = useMemo(() => {
    const set = new Set<string>();
    for (const u of regularUsers) {
      for (const s of u.students || []) {
        if (!s.isInactive && s.section?.trim()) {
          set.add(s.section.trim());
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [regularUsers]);

  const filteredPickerUsers = useMemo(() => {
    const q = userPickerQuery.trim().toLowerCase();
    if (!q) return regularUsers;
    return regularUsers.filter(
      u =>
        u.name.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.students || []).some(s => s.name.toLowerCase().includes(q))
    );
  }, [regularUsers, userPickerQuery]);

  // Live filtered inbox items
  const filteredInbox = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter(item => {
      if (readFilter === 'unread' && item.isRead) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.body} ${item.senderName} ${item.audienceLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, readFilter, categoryFilter, searchQuery]);

  // Estimate recipient count in composer
  const estimatedRecipients = useMemo(() => {
    if (audienceType === 'all') {
      return regularUsers.reduce((acc, u) => acc + 1 + (u.logins?.length || 0), 0);
    }
    if (audienceType === 'parents') {
      return regularUsers.reduce(
        (acc, u) => acc + 1 + (u.logins?.filter(l => l.loginType === 'parent').length || 0),
        0
      );
    }
    if (audienceType === 'students') {
      return regularUsers.reduce(
        (acc, u) => acc + (u.logins?.filter(l => l.loginType === 'student').length || 0),
        0
      );
    }
    if (audienceType === 'admins') {
      return regularUsers.reduce((acc, u) => {
        const primary = hasAnyAdminRole(u) ? 1 : 0;
        const parentAdmins = (u.logins || []).filter(
          l => l.loginType === 'parent' && hasAnyAdminRole(l)
        ).length;
        return acc + primary + parentAdmins;
      }, 0);
    }
    if (audienceType === 'section') {
      if (!selectedSection) return 0;
      const target = selectedSection.toLowerCase();
      let count = 0;
      for (const u of regularUsers) {
        const matchingStudents = (u.students || []).filter(
          s => !s.isInactive && (s.section || '').trim().toLowerCase() === target
        );
        if (matchingStudents.length > 0) {
          const studentIds = new Set(matchingStudents.map(s => s.id));
          count += 1;
          count += (u.logins || []).filter(
            l =>
              l.loginType === 'parent' ||
              (l.loginType === 'student' && l.studentId && studentIds.has(l.studentId))
          ).length;
        }
      }
      return count;
    }
    if (audienceType === 'users') {
      const selectedSet = new Set(selectedUserIds);
      return regularUsers
        .filter(u => selectedSet.has(u.id))
        .reduce((acc, u) => acc + 1 + (u.logins?.length || 0), 0);
    }
    return 0;
  }, [audienceType, regularUsers, selectedSection, selectedUserIds]);

  const handleToggleItem = async (item: UserNotification) => {
    const nextOpen = !expandedIds[item.id];
    setExpandedIds(prev => ({ ...prev, [item.id]: nextOpen }));
    if (nextOpen && !item.isRead) {
      await onMarkRead(item.id, true);
    }
  };

  const handleSendTest = async () => {
    setIsSendingTest(true);
    try {
      const res = await apiSendTestPush();
      await onRefreshNotifications();
      if (res.pushDelivered > 0) {
        showToast('Test push notification delivered to your device and added to your inbox.');
      } else {
        showToast('Test notification added to your inbox. Enable browser push above to also receive OS alerts.', 'info');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to send test notification', 'error');
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      showToast('Please provide both a title and a message.', 'error');
      return;
    }
    if (audienceType === 'section' && !selectedSection) {
      showToast('Please select a section.', 'error');
      return;
    }
    if (audienceType === 'users' && selectedUserIds.length === 0) {
      showToast('Please select at least one recipient account.', 'error');
      return;
    }

    setIsSending(true);
    try {
      const res = await apiSendNotification({
        title: title.trim(),
        body: body.trim(),
        category,
        priority,
        audienceType,
        section: audienceType === 'section' ? selectedSection : undefined,
        userIds: audienceType === 'users' ? selectedUserIds : undefined,
        actionView: actionView || null,
      });

      setTitle('');
      setBody('');
      setCategory('general');
      setPriority('normal');
      setActionView('');
      setSelectedUserIds([]);

      await Promise.all([onRefreshNotifications(), loadSentHistory()]);

      const pushSummary =
        res.pushAttempted > 0
          ? ` (${res.pushDelivered} of ${res.pushAttempted} browser push alerts delivered)`
          : '';
      showToast(`Sent to ${res.recipientCount} recipient${res.recipientCount === 1 ? '' : 's'}${pushSummary}.`);
      setActiveTab('sent');
    } catch (err: any) {
      showToast(err.message || 'Failed to send notification', 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteSent = async (id: string) => {
    try {
      await apiDeleteSentNotification(id);
      setSentHistory(prev => prev.filter(item => item.id !== id));
      setConfirmDeleteSentId(null);
      await onRefreshNotifications();
      showToast('Announcement removed from history.');
    } catch (err: any) {
      showToast(err.message || 'Failed to delete announcement', 'error');
    }
  };

  const toggleUserSelection = (uid: string) => {
    setSelectedUserIds(prev =>
      prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
            {unreadCount > 0 ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                Messages & Notifications
              </h1>
              {unreadCount > 0 && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500 text-white tabular-nums">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              View announcements, manage device push alerts, and stay up to date with {siteSettings.title || 'Cadence'}.
            </p>
          </div>
        </div>

        {/* Push Status Indicator & Admin Tab Switcher */}
        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowPushSettings(prev => !prev)}
            aria-expanded={showPushSettings}
            title="Click to manage device push notifications and send a test alert"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              showPushSettings
                ? 'bg-blue-50 text-blue-700 border-blue-300 ring-2 ring-blue-500/15'
                : isPushSubscribed
                ? 'bg-emerald-50/80 hover:bg-emerald-100/80 text-emerald-700 border-emerald-200'
                : pushPermission === 'denied'
                ? 'bg-rose-50/80 hover:bg-rose-100/80 text-rose-700 border-rose-200'
                : 'bg-white hover:bg-slate-50 text-slate-600 border-slate-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isPushSubscribed
                  ? 'bg-emerald-500'
                  : pushPermission === 'denied'
                  ? 'bg-rose-500'
                  : 'bg-slate-400'
              }`}
            />
            <span>
              {isPushSubscribed
                ? 'Push Enabled'
                : pushPermission === 'denied'
                ? 'Push Blocked'
                : 'Push Disabled'}
            </span>
            {showPushSettings ? (
              <ChevronUp className="w-3.5 h-3.5 opacity-70" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            )}
          </button>

          {canBroadcast && (
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setActiveTab('inbox')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'inbox'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Inbox</span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-500 text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('compose')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'compose'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sent')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'sent'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>Sent</span>
                {sentHistory.length > 0 && (
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    ({sentHistory.length})
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Browser Push Subscription Status Banner (hidden by default; revealed via Push indicator) */}
      {showPushSettings && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in duration-200">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isPushSubscribed
                  ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                  : pushPermission === 'denied'
                  ? 'bg-rose-50 text-rose-600 border border-rose-100'
                  : 'bg-blue-50 text-blue-600 border border-blue-100'
              }`}
            >
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900">Device Push Notifications</h2>
                {isPushSubscribed ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 className="w-3 h-3" />
                    Active on this browser
                  </span>
                ) : pushPermission === 'denied' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                    <AlertCircle className="w-3 h-3" />
                    Blocked in browser
                  </span>
                ) : !isPushSupported ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">
                    In-App Mode
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                    Not enabled on this device
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {isPushSubscribed
                  ? `You'll receive instant alerts on this browser even when the tab is in the background.${
                      pushStatus && pushStatus.subscribedDeviceCount > 1
                        ? ` (${pushStatus.subscribedDeviceCount} devices linked to your account.)`
                        : ''
                    }`
                  : pushPermission === 'denied'
                  ? 'Browser notifications are blocked for this site. Update your browser site permissions to re-enable push alerts. All messages still appear in your inbox below.'
                  : !isPushSupported
                  ? 'This browser context does not expose background Web Push (for example, embedded previews or older browsers). All messages and unread counts still update live here.'
                  : 'Enable push notifications to receive instant browser alerts for schedule changes, fundraisers, volunteer needs, and urgent announcements.'}
              </p>
              {canBroadcast && pushStatus?.totalOrgSubscribedDevices !== undefined && (
                <p className="text-[11px] text-slate-400 mt-1">
                  Organization reach: <strong className="text-slate-600">{pushStatus.totalOrgSubscribedDevices}</strong> subscribed device{pushStatus.totalOrgSubscribedDevices === 1 ? '' : 's'} across all members.
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleSendTest}
              disabled={isSendingTest}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSendingTest ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              )}
              <span>Send Test</span>
            </button>

            {isPushSupported && pushPermission !== 'denied' && (
              isPushSubscribed ? (
                <button
                  type="button"
                  onClick={onDisablePush}
                  disabled={isTogglingPush}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isTogglingPush ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>Disable on Device</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onEnablePush}
                  disabled={isTogglingPush}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isTogglingPush ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <BellPlus className="w-3.5 h-3.5" />
                  )}
                  <span>Enable Push Notifications</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setShowPushSettings(false)}
              title="Hide push notification settings"
              aria-label="Hide push notification settings"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 1: MESSAGE HISTORY INBOX */}
      {/* ========================================================= */}
      {activeTab === 'inbox' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          {/* Toolbar */}
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => setReadFilter('all')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    readFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({notifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setReadFilter('unread')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    readFilter === 'unread'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Unread ({unreadCount})
                </button>
              </div>

              <div className="relative flex items-center">
                <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <select
                  value={categoryFilter}
                  onChange={e => setCategoryFilter(e.target.value)}
                  aria-label="Filter by category"
                  className="pl-8 pr-7 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  <option value="all">All Categories</option>
                  {CATEGORY_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search messages..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/70 transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              )}

              <button
                type="button"
                onClick={onRefreshNotifications}
                disabled={isLoadingNotifications}
                title="Refresh messages"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingNotifications ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* List */}
          {isLoadingNotifications && notifications.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <span className="text-xs font-medium">Loading message history...</span>
            </div>
          ) : filteredInbox.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <MailOpen className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">
                {readFilter === 'unread'
                  ? 'No unread messages'
                  : searchQuery || categoryFilter !== 'all'
                  ? 'No messages match your filter'
                  : 'Your message history is empty'}
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                {readFilter === 'unread'
                  ? "You've caught up on every notification."
                  : 'Announcements, schedule updates, and reminders sent to your account will be saved here.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredInbox.map(item => {
                const isExpanded = Boolean(expandedIds[item.id]);
                const meta =
                  NOTIFICATION_CATEGORY_META[item.category] || NOTIFICATION_CATEGORY_META.general;
                const isUrgent = item.priority === 'high' || item.category === 'urgent';

                return (
                  <div
                    key={item.id}
                    className={`transition-colors ${
                      !item.isRead
                        ? 'bg-blue-50/35 hover:bg-blue-50/55'
                        : 'bg-white hover:bg-slate-50/60'
                    }`}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => handleToggleItem(item)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleToggleItem(item);
                        }
                      }}
                      className="px-5 py-4 flex items-start gap-3.5 cursor-pointer"
                    >
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${meta.badgeClass}`}
                      >
                        {getNotificationCategoryIcon(item.category)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex items-center gap-2 flex-wrap">
                            {!item.isRead && (
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  isUrgent ? 'bg-rose-500' : 'bg-blue-600'
                                }`}
                              />
                            )}
                            <h3
                              className={`text-sm ${
                                !item.isRead
                                  ? 'font-bold text-slate-900'
                                  : 'font-semibold text-slate-700'
                              }`}
                            >
                              {item.title}
                            </h3>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {isUrgent && item.category !== 'urgent' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md border bg-rose-50 text-rose-700 border-rose-200 text-[10px] font-semibold">
                                High Priority
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                            {formatDateTime(item.createdAt)}
                          </span>
                        </div>

                        <p
                          className={`text-xs sm:text-sm mt-1.5 leading-relaxed ${
                            isExpanded
                              ? 'text-slate-700 whitespace-pre-wrap'
                              : 'text-slate-600 line-clamp-2'
                          }`}
                        >
                          {item.body}
                        </p>

                        <div
                          className="mt-3 flex items-center justify-between gap-2 flex-wrap"
                          onClick={e => e.stopPropagation()}
                        >
                          <div className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                            <span>
                              From <strong className="text-slate-600 font-medium">{item.senderName}</strong>
                            </span>
                            <span>·</span>
                            <span>{item.audienceLabel}</span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {item.actionView && item.actionView !== 'notifications' && (
                              <button
                                type="button"
                                onClick={() => onNavigateView(item.actionView!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{getActionViewLabel(item.actionView)}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onMarkRead(item.id, !item.isRead)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              {item.isRead ? (
                                <>
                                  <Mail className="w-3.5 h-3.5" />
                                  <span>Unread</span>
                                </>
                              ) : (
                                <>
                                  <MailOpen className="w-3.5 h-3.5" />
                                  <span>Mark read</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => onDeleteNotification(item.id)}
                              title="Remove from inbox"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: ADMIN COMPOSE & SEND BROADCAST */}
      {/* ========================================================= */}
      {activeTab === 'compose' && canBroadcast && (
        <form
          onSubmit={handleSendBroadcast}
          className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-base font-bold text-slate-900">Send Push Notification</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Delivers both an instant browser push alert to subscribed devices and a permanent message in each recipient's dashboard history.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 tabular-nums">
              <Users className="w-3.5 h-3.5" />
              <span>
                {estimatedRecipients} recipient{estimatedRecipients === 1 ? '' : 's'}
              </span>
            </span>
          </div>

          <div className="p-6 space-y-5">
            {/* Audience Selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Target Audience
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {AUDIENCE_OPTIONS.map(opt => {
                  const active = audienceType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setAudienceType(opt.value)}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/15'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section Selector */}
            {audienceType === 'section' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Section
                </label>
                {availableSections.length === 0 ? (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
                    No active student sections are configured yet. Assign sections in the Student Directory first.
                  </p>
                ) : (
                  <select
                    value={selectedSection}
                    onChange={e => setSelectedSection(e.target.value)}
                    required
                    className="w-full sm:w-72 px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="">Choose a section...</option>
                    {availableSections.map(sec => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Specific Accounts Picker */}
            {audienceType === 'users' && (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userPickerQuery}
                      onChange={e => setUserPickerQuery(e.target.value)}
                      placeholder="Filter accounts by parent or student name..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>
                  <span className="text-xs font-semibold text-slate-600 shrink-0">
                    {selectedUserIds.length} selected
                  </span>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                  {filteredPickerUsers.map(u => {
                    const checked = selectedUserIds.includes(u.id);
                    return (
                      <label
                        key={u.id}
                        className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-slate-50 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleUserSelection(u.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-800 truncate">{u.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {u.email || 'No email'}
                            {u.students?.length > 0 &&
                              ` · ${u.students.map(s => s.name).join(', ')}`}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Category, Priority, Quick Link */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  onChange={e => setCategory(e.target.value as NotificationCategory)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  {CATEGORY_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={e => setPriority(e.target.value as NotificationPriority)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High Priority (Persistent Alert)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Quick Link Button (Optional)
                </label>
                <select
                  value={actionView}
                  onChange={e => setActionView(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                >
                  <option value="">None</option>
                  {siteSettings.calendarEnabled !== false && <option value="calendar">Calendar</option>}
                  {siteSettings.calendarEnabled !== false &&
                    siteSettings.volunteerSignupsEnabled !== false && (
                      <option value="volunteer">Volunteer</option>
                    )}
                  {siteSettings.fundraisingEnabled !== false && (
                    <option value="fundraising">Fundraising</option>
                  )}
                  <option value="documents">Documents</option>
                  {siteSettings.assetManagementEnabled !== false &&
                    siteSettings.musicLibraryEnabled !== false && (
                      <option value="musicLibrary">Music Library</option>
                    )}
                  <option value="user">My Account</option>
                </select>
              </div>
            </div>

            {/* Title */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">Title</label>
                <span className="text-[11px] text-slate-400 tabular-nums">{title.length}/140</span>
              </div>
              <input
                type="text"
                required
                maxLength={140}
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g., Rehearsal Moved Indoors — Check Calendar"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            {/* Message Body */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">Message</label>
                <span className="text-[11px] text-slate-400 tabular-nums">{body.length}/2000</span>
              </div>
              <textarea
                required
                rows={4}
                maxLength={2000}
                value={body}
                onChange={e => setBody(e.target.value)}
                placeholder="Write your announcement or update..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y"
              />
            </div>
          </div>

          <div className="px-6 py-4 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-slate-500">
              Sent by <strong className="text-slate-700">{activeUser.activeLoginName || activeUser.name}</strong>
            </p>
            <button
              type="submit"
              disabled={isSending || !title.trim() || !body.trim() || estimatedRecipients === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>Send Notification</span>
            </button>
          </div>
        </form>
      )}

      {/* ========================================================= */}
      {/* TAB 3: ADMIN SENT HISTORY */}
      {/* ========================================================= */}
      {activeTab === 'sent' && canBroadcast && (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Sent Announcements</h2>
              <p className="text-xs text-slate-500">
                Delivery and read-receipt metrics across sent push notifications.
              </p>
            </div>
            <button
              type="button"
              onClick={loadSentHistory}
              disabled={isLoadingSent}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingSent ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {isLoadingSent && sentHistory.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <span className="text-xs font-medium">Loading sent history...</span>
            </div>
          ) : sentHistory.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
                <Megaphone className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-800">No announcements sent yet</h3>
              <p className="text-xs text-slate-500 mt-1">
                Compose your first push notification to reach members immediately.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('compose')}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Compose Notification</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {sentHistory.map(item => {
                const meta =
                  NOTIFICATION_CATEGORY_META[item.category] || NOTIFICATION_CATEGORY_META.general;
                const readPct =
                  item.recipientCount > 0
                    ? Math.round((item.readCount / item.recipientCount) * 100)
                    : 0;
                const canDeleteThis = isFullAdminUser || item.senderUserId === activeUser.id;

                return (
                  <div key={item.id} className="px-5 py-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-semibold">
                            <Users className="w-3 h-3" />
                            {item.audienceLabel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1.5 whitespace-pre-wrap leading-relaxed">
                          {item.body}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          {formatDateTime(item.createdAt)}
                        </span>
                        {canDeleteThis &&
                          (confirmDeleteSentId === item.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteSent(item.id)}
                                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSentId(null)}
                                className="px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSentId(item.id)}
                              title="Delete announcement"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 flex-wrap pt-1 text-[11px] text-slate-500">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span>
                          Sent by <strong className="text-slate-700">{item.senderName}</strong>
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Eye className="w-3.5 h-3.5 text-blue-600" />
                          <strong className="text-slate-700">{item.readCount}</strong> / {item.recipientCount} read ({readPct}%)
                        </span>
                        {item.pushAttempted > 0 && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                              <strong className="text-slate-700">{item.pushDelivered}</strong> / {item.pushAttempted} push delivered
                            </span>
                          </>
                        )}
                      </div>

                      <div className="w-28 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full transition-all"
                          style={{ width: `${readPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
