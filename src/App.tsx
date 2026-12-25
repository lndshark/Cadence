import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Eye } from 'lucide-react';
import { User, Transaction, SiteSettings, Asset, CalendarEvent, Fundraiser, DocumentItem, UserNotification } from './types/ledger';
import { DEFAULT_LOGO_URL, DEFAULT_LOGO_DATA_URL } from './constants/logo';
import {
  apiFetchData,
  apiFetchCalendarEvents,
  apiFetchFundraisers,
  apiFetchDocuments,
  apiGetNotifications,
  apiGetUnreadNotificationCount,
  apiMarkNotificationRead,
  apiMarkAllNotificationsRead,
  apiDeleteNotification,
  apiLogin,
  apiLogout,
  apiChangePassword,
  apiCreateTransaction,
  apiUpdateTransaction,
  apiDeleteTransaction,
  apiBatchTransactions,
  apiAssessFees,
  apiCreateUser,
  apiUpdateUser,
  apiDeleteUser,
  apiDeleteStudent,
  apiSendEmail,
  apiSendEmailBatch,
  apiUpdateSettings,
  apiCreateCategory,
  apiDeleteCategory,
  apiWriteOffSenior,
  apiBatchWriteOffSeniors,
  apiImportTransactions,
} from './services/api';
import { Navigation } from './components/Navigation';
import {
  PageBreadcrumbs,
  NavEntry,
  getHomeEntry,
  isSameNavEntry,
} from './components/PageBreadcrumbs';
import { AdminDashboard } from './components/AdminDashboard';
import { MasterLedger } from './components/MasterLedger';
import { StudentDirectory } from './components/StudentDirectory';
import { StudentLedger } from './components/StudentLedger';
import { UserDashboard } from './components/UserDashboard';
import { ReportsView } from './components/ReportsView';
import { AdminFunctions } from './components/AdminFunctions';
import { AuditLogView } from './components/AuditLogView';
import { SettingsView } from './components/SettingsView';
import { CalendarView } from './components/CalendarView';
import { VolunteerView } from './components/VolunteerView';
import { FundraisingView } from './components/FundraisingView';
import { DocumentsView } from './components/DocumentsView';
import { NotificationsView } from './components/NotificationsView';
import { AssetManagementView } from './components/AssetManagementView';
import { MusicLibraryView } from './components/MusicLibraryView';
import { LoginView } from './components/LoginView';
import { PublicPaymentPortal } from './components/PublicPaymentPortal';
import { TransactionModal } from './components/modals/TransactionModal';
import { UserModal } from './components/modals/UserModal';
import { BatchTransactionModal } from './components/modals/BatchTransactionModal';
import { AssessFeesModal } from './components/modals/AssessFeesModal';
import { ViewTransactionModal } from './components/modals/ViewTransactionModal';
import { ConfirmDialog, ConfirmDialogProps } from './components/modals/ConfirmDialog';
import { ToastContainer, ToastMessage } from './components/Toast';
import { ThemeStyles } from './components/ThemeStyles';
import { getSchoolYearInfo } from './utils/schoolYear';
import { getParentEmailRecipients } from './utils/parentEmails';
import {
  isPushSupported as checkBrowserPushSupported,
  getBrowserNotificationPermission,
  getCurrentBrowserSubscription,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
  BrowserPushPermission,
} from './utils/pushClient';
import {
  canManageFinances,
  canManageAssets,
  canManageSettings,
  canManageRoles,
  getAdminRoles,
  isFullAdmin,
  hasAnyAdminRole,
} from './utils/permissions';

export default function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [creditCategories, setCreditCategories] = useState<string[]>(['Fees', 'Fundraiser', 'Donation']);
  const [debitCategories, setDebitCategories] = useState<string[]>(['Uniform & Gear', 'Travel', 'Equipment']);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({
    title: 'Cadence',
    treasurerName: 'System Admin',
    treasurerEmail: 'admin@example.com',
    reminderTemplate: 'Dear {name},\n\nThis is a friendly reminder that your student account currently has an outstanding balance of {balance}. Please review your dashboard statement at your earliest convenience.\n\nThank you,\n{treasurerName}',
    fiscalYearStart: '07-01',
    schoolYearStart: '08-01',
    titleFont: 'Inter',
    colorTheme: 'blue',
    themeStyle: 'classic',
    paymentUrl: '',
    paymentMethod: 'url',
    squareApplicationId: '',
    squareAccessToken: '',
    squareLocationId: '',
    squareEnvironment: 'sandbox',
    squareCurrency: 'USD',
    publicReceiptAutoSend: true,
    publicReceiptFooter: 'Thank you for supporting our program! Please retain this email receipt for your records.',
    masterAccountEnabled: true,
    masterAccountMirroring: true,
    masterAccountName: 'Master Account',
    calendarEnabled: true,
    volunteerSignupsEnabled: true,
    fundraisingEnabled: true,
    pushNotificationsEnabled: true,
    calendarName: '',
    assetManagementEnabled: true,
    musicLibraryEnabled: true,
    assetReminderSubject: 'Asset Return Reminder: {assetName} ({assetTag})',
    assetReminderTemplate:
      'Dear {name},\n\nThis is a friendly reminder regarding the {category} checked out to {studentName}:\n\n• Asset: {assetName} ({assetTag})\n• Checked Out: {checkedOutDate}\n• Return Due Date: {dueDate}\n• Condition: {condition}\n\nPlease return this item to {location} or reply to let us know if you need an extension.\n\nThank you,\n{treasurerName}',
    studentShowFinancials: false,
  });

  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [loadingCalendarEvents, setLoadingCalendarEvents] = useState(false);
  const [fundraisers, setFundraisers] = useState<Fundraiser[]>([]);
  const [loadingFundraisers, setLoadingFundraisers] = useState(false);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loadingDocuments, setLoadingDocuments] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [notificationsInitialTab, setNotificationsInitialTab] = useState<'inbox' | 'compose' | 'sent'>('inbox');
  const [browserPushSupported] = useState<boolean>(() => checkBrowserPushSupported());
  const [pushPermission, setPushPermission] = useState<BrowserPushPermission>(() =>
    getBrowserNotificationPermission()
  );
  const [isPushSubscribed, setIsPushSubscribed] = useState(false);
  const [isTogglingPush, setIsTogglingPush] = useState(false);
  const lastSeenNotifIdRef = useRef<string | null>(null);
  const [initialCalendarEventId, setInitialCalendarEventId] = useState<string | null>(null);
  const [initialVolunteerFilter, setInitialVolunteerFilter] = useState<'all' | 'open' | 'mine' | null>(null);
  const [initialScannedAssetTag, setInitialScannedAssetTag] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const tag = params.get('asset') || params.get('assetTag') || params.get('assetId');
    return tag && tag.trim() ? tag.trim() : null;
  });

  const [activeUser, setActiveUser] = useState<User | null>(null);
  const [isParentView, setIsParentView] = useState(false);
  const [mustChangePasswordUser, setMustChangePasswordUser] = useState<User | null>(null);
  const [navHistory, setNavHistory] = useState<NavEntry[]>([{ view: 'admin', userId: null }]);
  const [directoryNegativeOnly, setDirectoryNegativeOnly] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  const isActualAdmin = Boolean(activeUser && hasAnyAdminRole(activeUser));
  const effectiveParentView = isActualAdmin && isParentView;
  const effectiveUser: User | null = useMemo(() => {
    if (!activeUser) return null;
    if (!effectiveParentView) return activeUser;
    return {
      ...activeUser,
      isAdmin: false,
      adminRoles: [],
    };
  }, [activeUser, effectiveParentView]);

  const readPublicPayRoute = () => {
    if (typeof window === 'undefined') {
      return { isPublic: false, studentId: null as string | null, paymentType: 'student' as 'student' | 'donation' };
    }
    const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
    const params = new URLSearchParams(window.location.search);
    const payParam = (params.get('pay') || '').toLowerCase();
    const typeParam = (params.get('type') || '').toLowerCase();
    const isDonationPath = pathname === '/donate' || payParam === 'donation' || typeParam === 'donation';
    const isPublic = pathname === '/pay' || pathname === '/donate' || payParam === 'public' || payParam === 'square' || payParam === 'donation';
    return {
      isPublic,
      studentId: params.get('studentId'),
      paymentType: (isDonationPath ? 'donation' : 'student') as 'student' | 'donation',
    };
  };

  const [publicPayRoute, setPublicPayRoute] = useState<{
    isPublic: boolean;
    studentId: string | null;
    paymentType: 'student' | 'donation';
  }>(() => readPublicPayRoute());

  useEffect(() => {
    const handlePopState = () => {
      setPublicPayRoute(readPublicPayRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openPublicPaymentPortal = useCallback((studentId?: string | null, paymentType: 'student' | 'donation' = 'student') => {
    const targetUrl =
      paymentType === 'donation'
        ? '/pay?type=donation'
        : studentId
        ? `/pay?studentId=${encodeURIComponent(studentId)}`
        : '/pay';
    try {
      window.history.pushState({}, '', targetUrl);
    } catch {
      // ignore history errors in sandboxed iframes
    }
    setPublicPayRoute({ isPublic: true, studentId: studentId || null, paymentType });
  }, []);

  const closePublicPaymentPortal = useCallback(() => {
    try {
      window.history.pushState({}, '', '/');
    } catch {
      // ignore history errors
    }
    setPublicPayRoute({ isPublic: false, studentId: null, paymentType: 'student' });
  }, []);

  const currentNavEntry: NavEntry = navHistory[navHistory.length - 1] || { view: 'admin', userId: null };
  const previousNavEntry: NavEntry | null =
    navHistory.length > 1 ? navHistory[navHistory.length - 2] : null;
  const currentView = currentNavEntry.view;
  const selectedUserId = currentNavEntry.userId ?? null;

  const navigateTo = useCallback(
    (view: string, options?: { userId?: string | null; resetHistory?: boolean }) => {
      const nextEntry: NavEntry = {
        view,
        userId: view === 'user' ? (options?.userId ?? null) : null,
      };
      setNavHistory(prev => {
        if (options?.resetHistory || prev.length === 0) {
          return [nextEntry];
        }
        const top = prev[prev.length - 1];
        const activeId = activeUser?.id || '';
        if (isSameNavEntry(top, nextEntry, activeId)) {
          return prev;
        }
        const updated = [...prev, nextEntry];
        return updated.length > 30 ? updated.slice(updated.length - 30) : updated;
      });
    },
    [activeUser?.id]
  );

  const navigateBack = useCallback(() => {
    setNavHistory(prev => {
      if (prev.length > 1) {
        return prev.slice(0, -1);
      }
      if (!effectiveUser) return prev;
      const home = getHomeEntry(effectiveUser, siteSettings.assetManagementEnabled !== false, {
        calendarEnabled: siteSettings.calendarEnabled !== false,
        volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
        fundraisingEnabled: siteSettings.fundraisingEnabled !== false,
      });
      const top = prev[0];
      if (!top || !isSameNavEntry(top, home, effectiveUser.id)) {
        return [home];
      }
      return prev;
    });
  }, [
    effectiveUser,
    siteSettings.assetManagementEnabled,
    siteSettings.calendarEnabled,
    siteSettings.volunteerSignupsEnabled,
    siteSettings.fundraisingEnabled,
  ]);

  const navigateToBreadcrumb = useCallback(
    (target: NavEntry) => {
      if (!effectiveUser) return;
      setNavHistory(prev => {
        // If target already exists earlier in the history stack, unwind cleanly to avoid back-button loops
        for (let i = prev.length - 2; i >= 0; i--) {
          if (isSameNavEntry(prev[i], target, effectiveUser.id)) {
            return prev.slice(0, i + 1);
          }
        }
        const top = prev[prev.length - 1];
        if (top && isSameNavEntry(top, target, effectiveUser.id)) {
          return prev;
        }
        const updated = [...prev, target];
        return updated.length > 30 ? updated.slice(updated.length - 30) : updated;
      });
    },
    [effectiveUser]
  );

  const handleToggleParentView = useCallback(
    (nextParentView: boolean) => {
      if (!activeUser || !hasAnyAdminRole(activeUser)) return;
      setIsParentView(nextParentView);
      const keepCurrentSharedView =
        currentView === 'calendar' ||
        currentView === 'documents' ||
        currentView === 'musicLibrary' ||
        (currentView === 'notifications' && siteSettings.pushNotificationsEnabled !== false) ||
        (currentView === 'fundraising' && siteSettings.fundraisingEnabled !== false) ||
        (currentView === 'volunteer' &&
          siteSettings.calendarEnabled !== false &&
          siteSettings.volunteerSignupsEnabled !== false);
      if (nextParentView) {
        if (keepCurrentSharedView) {
          navigateTo(currentView, { resetHistory: true });
        } else {
          navigateTo('user', { userId: activeUser.id, resetHistory: true });
        }
      } else {
        const adminHome = getHomeEntry(activeUser, siteSettings.assetManagementEnabled !== false, {
          calendarEnabled: siteSettings.calendarEnabled !== false,
          volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
          fundraisingEnabled: siteSettings.fundraisingEnabled !== false,
        });
        if (keepCurrentSharedView) {
          setNavHistory([adminHome, { view: currentView, userId: null }]);
        } else {
          navigateTo(adminHome.view, { userId: adminHome.userId ?? null, resetHistory: true });
        }
      }
    },
    [
      activeUser,
      currentView,
      navigateTo,
      siteSettings.assetManagementEnabled,
      siteSettings.calendarEnabled,
      siteSettings.volunteerSignupsEnabled,
      siteSettings.fundraisingEnabled,
    ]
  );

  // Notifications & confirmation
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmProps, setConfirmProps] = useState<ConfirmDialogProps | null>(null);

  // Modals state
  const [txModal, setTxModal] = useState<{
    isOpen: boolean;
    type: 'credit' | 'debit' | 'master' | 'global';
    userId?: string | null;
    studentId?: string | null;
    editingTx?: Transaction | null;
  }>({ isOpen: false, type: 'credit' });

  const [userModal, setUserModal] = useState<{
    isOpen: boolean;
    type: 'newUser' | 'editUser' | 'editProfile';
    user?: User | null;
  }>({ isOpen: false, type: 'newUser' });

  const [batchModal, setBatchModal] = useState<{
    isOpen: boolean;
    initialType?: 'credit' | 'debit';
    initialUserIds?: string[];
    initialTargets?: string[];
  }>({ isOpen: false });

  const [assessModalOpen, setAssessModalOpen] = useState(false);
  const [viewTxModalId, setViewTxModalId] = useState<string | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = `toast_${Date.now()}_${Math.random()}`;
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3500);
  }, []);

  const hasLoadedDataRef = useRef(false);

  const loadData = useCallback(async () => {
    try {
      const data = await apiFetchData();
      hasLoadedDataRef.current = true;
      setUsers(data.users);
      setTransactions(data.transactions);
      setAssets(data.assets || []);
      setSiteSettings(prev => ({ ...prev, ...data.settings }));
      if (data.categories) {
        setCreditCategories(data.categories.credit);
        setDebitCategories(data.categories.debit);
      }

      // If activeUser exists, update in-memory reference while preserving individual login session metadata
      setActiveUser(prevActive => {
        if (!prevActive) return null;
        const fresh = data.users.find(u => u.id === prevActive.id);
        if (!fresh) return prevActive;
        const matchedLogin = prevActive.activeLoginId
          ? fresh.logins?.find(l => l.id === prevActive.activeLoginId)
          : undefined;
        const loginType = prevActive.activeLoginType || 'primary';
        const resolvedAdminRoles = prevActive.activeLoginId
          ? loginType === 'parent'
            ? matchedLogin
              ? getAdminRoles(matchedLogin)
              : getAdminRoles(prevActive)
            : []
          : getAdminRoles(fresh);
        return {
          ...fresh,
          isAdmin: resolvedAdminRoles.length > 0,
          adminRoles: resolvedAdminRoles,
          activeLoginId: prevActive.activeLoginId ?? null,
          activeLoginType: loginType,
          activeStudentId: prevActive.activeStudentId ?? null,
          activeLoginName: matchedLogin?.name || prevActive.activeLoginName || fresh.name,
          activeLoginEmail: matchedLogin?.email || prevActive.activeLoginEmail || fresh.email || undefined,
        };
      });
    } catch (err: any) {
      console.error('Failed to load ledger data:', err);
    }
  }, []);

  const loadCalendarEvents = useCallback(async () => {
    setLoadingCalendarEvents(true);
    try {
      const res = await apiFetchCalendarEvents();
      setCalendarEvents(res.enabled ? res.events || [] : []);
    } catch (err) {
      console.error('Failed to load calendar events:', err);
    } finally {
      setLoadingCalendarEvents(false);
    }
  }, []);

  const loadFundraisers = useCallback(async () => {
    setLoadingFundraisers(true);
    try {
      const res = await apiFetchFundraisers();
      setFundraisers(res.enabled ? res.fundraisers || [] : []);
    } catch (err) {
      console.error('Failed to load fundraisers:', err);
    } finally {
      setLoadingFundraisers(false);
    }
  }, []);

  const loadDocuments = useCallback(async () => {
    setLoadingDocuments(true);
    try {
      const docs = await apiFetchDocuments();
      setDocuments(docs);
    } catch (err) {
      console.error('Failed to load documents:', err);
    } finally {
      setLoadingDocuments(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    setLoadingNotifications(true);
    try {
      const res = await apiGetNotifications({ limit: 120 });
      if (!res.enabled) {
        setNotifications([]);
        setUnreadNotificationsCount(0);
        return;
      }
      setNotifications(res.items || []);
      setUnreadNotificationsCount(res.unreadCount || 0);
      if (res.items.length > 0) {
        lastSeenNotifIdRef.current = res.items[0].id;
      }
    } catch (err) {
      console.error('Failed to load notifications:', err);
    } finally {
      setLoadingNotifications(false);
    }
  }, []);

  const syncBrowserPushState = useCallback(async () => {
    setPushPermission(getBrowserNotificationPermission());
    const sub = await getCurrentBrowserSubscription();
    setIsPushSubscribed(Boolean(sub));
  }, []);

  const handleEnablePush = useCallback(async () => {
    setIsTogglingPush(true);
    try {
      await subscribeBrowserToPush();
      setPushPermission(getBrowserNotificationPermission());
      setIsPushSubscribed(true);
      showToast('Push notifications enabled on this device.');
    } catch (err: any) {
      setPushPermission(getBrowserNotificationPermission());
      showToast(err.message || 'Could not enable push notifications.', 'error');
    } finally {
      setIsTogglingPush(false);
    }
  }, [showToast]);

  const handleDisablePush = useCallback(async () => {
    setIsTogglingPush(true);
    try {
      await unsubscribeBrowserFromPush();
      setIsPushSubscribed(false);
      showToast('Push notifications disabled on this device.', 'info');
    } catch (err: any) {
      showToast(err.message || 'Could not disable push notifications.', 'error');
    } finally {
      setIsTogglingPush(false);
    }
  }, [showToast]);

  const handleMarkNotificationRead = useCallback(
    async (id: string, isRead: boolean) => {
      try {
        const res = await apiMarkNotificationRead(id, isRead);
        setNotifications(prev =>
          prev.map(item =>
            item.id === id ? { ...item, isRead: res.isRead, readAt: res.readAt } : item
          )
        );
        setUnreadNotificationsCount(res.unreadCount);
      } catch (err: any) {
        showToast(err.message || 'Failed to update message status', 'error');
      }
    },
    [showToast]
  );

  const handleMarkAllNotificationsRead = useCallback(async () => {
    try {
      await apiMarkAllNotificationsRead();
      const now = new Date().toISOString();
      setNotifications(prev => prev.map(item => ({ ...item, isRead: true, readAt: item.readAt || now })));
      setUnreadNotificationsCount(0);
    } catch (err: any) {
      showToast(err.message || 'Failed to mark messages as read', 'error');
    }
  }, [showToast]);

  const handleDeleteNotification = useCallback(
    async (id: string) => {
      try {
        const res = await apiDeleteNotification(id);
        setNotifications(prev => prev.filter(item => item.id !== id));
        setUnreadNotificationsCount(res.unreadCount);
      } catch (err: any) {
        showToast(err.message || 'Failed to delete message', 'error');
      }
    },
    [showToast]
  );

  const handleOpenNotifications = useCallback(
    (tab: 'inbox' | 'compose' | 'sent' = 'inbox') => {
      setNotificationsInitialTab(tab);
      navigateTo('notifications');
    },
    [navigateTo]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const retryIfUnloaded = () => {
      if (!hasLoadedDataRef.current && document.visibilityState !== 'hidden') {
        loadData();
      }
    };
    window.addEventListener('online', retryIfUnloaded);
    document.addEventListener('visibilitychange', retryIfUnloaded);
    return () => {
      window.removeEventListener('online', retryIfUnloaded);
      document.removeEventListener('visibilitychange', retryIfUnloaded);
    };
  }, [loadData]);

  useEffect(() => {
    if (!activeUser) return;
    if (siteSettings.calendarEnabled === false) {
      setCalendarEvents([]);
      return;
    }
    loadCalendarEvents();
  }, [activeUser, siteSettings.calendarEnabled, loadCalendarEvents]);

  useEffect(() => {
    if (!activeUser) return;
    if (siteSettings.fundraisingEnabled === false) {
      setFundraisers([]);
      return;
    }
    loadFundraisers();
  }, [activeUser, siteSettings.fundraisingEnabled, loadFundraisers]);

  useEffect(() => {
    if (!activeUser) {
      setDocuments([]);
      return;
    }
    loadDocuments();
  }, [activeUser, loadDocuments]);

  // Load notifications & sync push subscription state on login / setting change
  useEffect(() => {
    if (!activeUser || siteSettings.pushNotificationsEnabled === false) {
      setNotifications([]);
      setUnreadNotificationsCount(0);
      lastSeenNotifIdRef.current = null;
      return;
    }
    loadNotifications();
    syncBrowserPushState();

    // Poll unread count every 30s and on tab focus for real-time dashboard badge sync
    let cancelled = false;
    const pollUnread = async () => {
      if (cancelled || document.visibilityState === 'hidden') return;
      try {
        const res = await apiGetUnreadNotificationCount();
        if (cancelled) return;
        setUnreadNotificationsCount(res.unreadCount);
        if (
          res.latestNotificationId &&
          lastSeenNotifIdRef.current &&
          res.latestNotificationId !== lastSeenNotifIdRef.current
        ) {
          lastSeenNotifIdRef.current = res.latestNotificationId;
          await loadNotifications();
          if (res.latestTitle) {
            showToast(`New message: ${res.latestTitle}`, 'info');
          }
        } else if (res.latestNotificationId && !lastSeenNotifIdRef.current) {
          lastSeenNotifIdRef.current = res.latestNotificationId;
          await loadNotifications();
        }
      } catch {
        // ignore transient polling errors
      }
    };

    const intervalId = window.setInterval(pollUnread, 30000);
    const handleFocus = () => {
      pollUnread();
    };
    window.addEventListener('focus', handleFocus);

    // Listen to Service Worker push & click messages
    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'CADENCE_PUSH_RECEIVED') {
        loadNotifications();
      } else if (msg.type === 'CADENCE_NOTIFICATION_CLICK') {
        const targetView = typeof msg.actionView === 'string' ? msg.actionView : 'notifications';
        if (targetView === 'notifications') {
          setNotificationsInitialTab('inbox');
        }
        navigateTo(targetView);
        loadNotifications();
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [
    activeUser,
    siteSettings.pushNotificationsEnabled,
    loadNotifications,
    syncBrowserPushState,
    showToast,
    navigateTo,
  ]);

  const handleOpenCalendarEvent = useCallback(
    (eventId: string) => {
      setInitialCalendarEventId(eventId);
      navigateTo('calendar');
    },
    [navigateTo]
  );

  const handleOpenMyVolunteerSignups = useCallback(() => {
    setInitialVolunteerFilter('mine');
    navigateTo('volunteer');
  }, [navigateTo]);

  const handleOpenVolunteerNeeds = useCallback(() => {
    setInitialVolunteerFilter('open');
    navigateTo('volunteer');
  }, [navigateTo]);

  const handleCalendarEventUpdated = useCallback((updatedEvent: CalendarEvent) => {
    setCalendarEvents(prev => prev.map(ev => (ev.id === updatedEvent.id ? updatedEvent : ev)));
  }, []);

  // Automatically jump to Asset Management when an authorized admin arrives from a scanned asset QR link (?asset=TAG)
  useEffect(() => {
    if (!initialScannedAssetTag || !effectiveUser) return;
    if (siteSettings.assetManagementEnabled === false || !canManageAssets(effectiveUser)) {
      return;
    }
    if (currentView !== 'assets') {
      navigateTo('assets');
    }
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('asset') || url.searchParams.has('assetTag') || url.searchParams.has('assetId')) {
        url.searchParams.delete('asset');
        url.searchParams.delete('assetTag');
        url.searchParams.delete('assetId');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {
      // ignore history errors in sandboxed iframes
    }
  }, [
    initialScannedAssetTag,
    effectiveUser,
    siteSettings.assetManagementEnabled,
    currentView,
    navigateTo,
  ]);

  // Automatically redirect cleanly back to the user's authorized home view if their role or feature toggles forbid currentView
  useEffect(() => {
    if (!effectiveUser) return;
    const assetEnabled = siteSettings.assetManagementEnabled !== false;
    const musicLibraryEnabled = assetEnabled && siteSettings.musicLibraryEnabled !== false;
    const calendarEnabled = siteSettings.calendarEnabled !== false;
    const volunteerSignupsActive = calendarEnabled && siteSettings.volunteerSignupsEnabled !== false;
    const fundraisingEnabled = siteSettings.fundraisingEnabled !== false;
    const pushNotificationsEnabled = siteSettings.pushNotificationsEnabled !== false;
    const isViewingOtherUserInParentView =
      effectiveParentView &&
      currentView === 'user' &&
      Boolean(selectedUserId && selectedUserId !== effectiveUser.id);
    const canViewCurrent =
      (!isViewingOtherUserInParentView && currentView === 'user') ||
      (currentView === 'notifications' && pushNotificationsEnabled) ||
      (currentView === 'calendar' && calendarEnabled) ||
      (currentView === 'volunteer' && volunteerSignupsActive) ||
      (currentView === 'fundraising' && fundraisingEnabled) ||
      currentView === 'documents' ||
      (currentView === 'musicLibrary' && musicLibraryEnabled) ||
      (currentView === 'assets' && canManageAssets(effectiveUser) && assetEnabled) ||
      (currentView === 'settings' && canManageSettings(effectiveUser)) ||
      (['admin', 'masterDashboard', 'directory', 'ledger', 'reports', 'adminFunctions', 'audit'].includes(currentView) &&
        canManageFinances(effectiveUser));

    if (!canViewCurrent) {
      const home = getHomeEntry(effectiveUser, assetEnabled, {
        calendarEnabled,
        volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
        fundraisingEnabled,
      });
      navigateTo(home.view, {
        userId: home.userId ?? null,
        resetHistory: true,
      });
    }
  }, [
    siteSettings.assetManagementEnabled,
    siteSettings.musicLibraryEnabled,
    siteSettings.calendarEnabled,
    siteSettings.volunteerSignupsEnabled,
    siteSettings.fundraisingEnabled,
    siteSettings.pushNotificationsEnabled,
    currentView,
    selectedUserId,
    effectiveUser,
    effectiveParentView,
    navigateTo,
  ]);

  // Synchronize document title (including unread count) and browser favicon
  useEffect(() => {
    const baseTitle = siteSettings.title || 'Cadence';
    document.title =
      activeUser && unreadNotificationsCount > 0 && siteSettings.pushNotificationsEnabled !== false
        ? `(${unreadNotificationsCount}) ${baseTitle}`
        : baseTitle;

    const setFavicon = (url: string) => {
      let favicon = document.querySelector<HTMLLinkElement>("link[rel*='icon']");
      if (!favicon) {
        favicon = document.createElement('link');
        favicon.rel = 'icon';
        document.head.appendChild(favicon);
      }
      favicon.href = url;

      let appleTouch = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
      if (!appleTouch) {
        appleTouch = document.createElement('link');
        appleTouch.rel = 'apple-touch-icon';
        document.head.appendChild(appleTouch);
      }
      appleTouch.href = url;
    };

    const initialFavicon = siteSettings.logo || DEFAULT_LOGO_URL;
    setFavicon(initialFavicon);

    // If custom user logo is specified, test loading it; if not found, fallback to default logo
    if (siteSettings.logo && siteSettings.logo !== DEFAULT_LOGO_URL) {
      const img = new Image();
      img.src = siteSettings.logo;
      img.onerror = () => {
        setFavicon(DEFAULT_LOGO_DATA_URL);
      };
    }
  }, [
    siteSettings.title,
    siteSettings.logo,
    siteSettings.pushNotificationsEnabled,
    activeUser,
    unreadNotificationsCount,
  ]);

  // Aggregates
  const grandTotal = useMemo(() => {
    return users
      .filter(u => u.id !== 'system_master_account')
      .reduce((sum, u) => sum + u.balance, 0);
  }, [users]);

  const negativeUsers = useMemo(() => {
    return users.filter(u => u.balance < 0 && u.id !== 'system_master_account');
  }, [users]);

  const fullAdminCount = useMemo(() => {
    let count = 0;
    for (const u of users) {
      if (u.id === 'system_master_account') continue;
      if (isFullAdmin(u)) count++;
      for (const l of u.logins || []) {
        if (l.loginType === 'parent' && isFullAdmin(l)) count++;
      }
    }
    return count;
  }, [users]);

  // Determine if another administrator has been defined beyond initial unconfigured admin
  const hasOtherAdmin = useMemo(() => {
    const primaryAdmins = users.filter(u => hasAnyAdminRole(u) && u.id !== 'system_master_account');
    const elevatedParentLogins = users
      .filter(u => u.id !== 'system_master_account')
      .flatMap(u => (u.logins || []).filter(l => l.loginType === 'parent' && hasAnyAdminRole(l)));
    if (primaryAdmins.length + elevatedParentLogins.length > 1) return true;
    if (elevatedParentLogins.length === 1) return true;
    if (primaryAdmins.length === 1) {
      const admin = primaryAdmins[0];
      if (admin.id !== 'admin_default_1' && admin.email && admin.email.toLowerCase() !== 'admin@example.com') {
        return true;
      }
      return !admin.requiresPasswordChange;
    }
    return false;
  }, [users]);

  // Scroll main content back to top when navigating between pages
  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTo({ top: 0 });
    }
  }, [currentView, selectedUserId]);

  // Keyboard shortcut: Alt + Left Arrow triggers consistent Back navigation
  useEffect(() => {
    if (!activeUser) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.key !== 'ArrowLeft') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
      if (txModal.isOpen || userModal.isOpen || batchModal.isOpen || assessModalOpen || viewTxModalId || confirmProps) {
        return;
      }
      e.preventDefault();
      navigateBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeUser, navigateBack, txModal.isOpen, userModal.isOpen, batchModal.isOpen, assessModalOpen, viewTxModalId, confirmProps]);

  // Handle Login
  const handleLogin = async (email: string, pass: string) => {
    const user = await apiLogin(email, pass);
    if (user.requiresPasswordChange) {
      setMustChangePasswordUser(user);
    } else {
      setIsParentView(false);
      setActiveUser(user);
      setNavHistory([
        getHomeEntry(user, siteSettings.assetManagementEnabled !== false, {
          calendarEnabled: siteSettings.calendarEnabled !== false,
          volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
          fundraisingEnabled: siteSettings.fundraisingEnabled !== false,
        }),
      ]);
      await loadData();
      showToast(`Welcome back, ${user.activeLoginName || user.name}!`);
    }
  };

  const handleForcePasswordChange = async (userId: string, newPass: string) => {
    const pendingUser = mustChangePasswordUser;
    await apiChangePassword(userId, newPass, pendingUser?.activeLoginId);
    setMustChangePasswordUser(null);
    const refreshed = await apiFetchData();
    const user = refreshed.users.find(u => u.id === userId);
    if (user) {
      const matchedLogin = pendingUser?.activeLoginId
        ? user.logins?.find(l => l.id === pendingUser.activeLoginId)
        : undefined;
      const loginType = pendingUser?.activeLoginType || 'primary';
      const resolvedAdminRoles = pendingUser?.activeLoginId
        ? loginType === 'parent'
          ? matchedLogin
            ? getAdminRoles(matchedLogin)
            : getAdminRoles(pendingUser)
          : []
        : getAdminRoles(user);
      const mergedUser: User = {
        ...user,
        isAdmin: resolvedAdminRoles.length > 0,
        adminRoles: resolvedAdminRoles,
        activeLoginId: pendingUser?.activeLoginId ?? null,
        activeLoginType: loginType,
        activeStudentId: pendingUser?.activeStudentId ?? null,
        activeLoginName: matchedLogin?.name || pendingUser?.activeLoginName || user.name,
        activeLoginEmail: matchedLogin?.email || pendingUser?.activeLoginEmail || user.email || undefined,
      };
      setIsParentView(false);
      setActiveUser(mergedUser);
      setNavHistory([
        getHomeEntry(mergedUser, siteSettings.assetManagementEnabled !== false, {
          calendarEnabled: siteSettings.calendarEnabled !== false,
          volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
          fundraisingEnabled: siteSettings.fundraisingEnabled !== false,
        }),
      ]);
    }
    showToast('Password updated successfully. Account unlocked.');
  };

  const handleLogout = () => {
    apiLogout();
    try {
      sessionStorage.removeItem('ledger_balance_reconciliation_session_v1');
      sessionStorage.removeItem('ledger_admin_tools_tab');
    } catch {
      // ignore storage errors
    }
    setIsParentView(false);
    setActiveUser(null);
    setNavHistory([{ view: 'admin', userId: null }]);
    setMustChangePasswordUser(null);
    showToast('Signed out successfully.', 'info');
  };

  // Transaction Actions
  const handleSaveTransaction = async (data: any) => {
    if (txModal.editingTx) {
      await apiUpdateTransaction(txModal.editingTx.id, {
        ...data,
        authorName: activeUser?.name || 'System Admin',
      });
      showToast('Transaction updated successfully.');
    } else {
      await apiCreateTransaction({
        ...data,
        authorName: activeUser?.name || 'System Admin',
      });
      showToast('Transaction posted successfully.');
    }
    await loadData();
  };

  const handleStartEditTransaction = (txId: string) => {
    const tx = transactions.find(t => t.id === txId);
    if (!tx) return;
    setTxModal({
      isOpen: true,
      type: tx.userId === 'system_master_account' ? 'master' : tx.type,
      userId: tx.userId,
      studentId: tx.studentId,
      editingTx: tx,
    });
  };

  const handleDeleteTransaction = (txId: string) => {
    setConfirmProps({
      isOpen: true,
      title: 'Delete Transaction',
      message: 'Are you sure you want to delete this transaction record? Account balances will be recalculated atomically.',
      confirmLabel: 'Delete Entry',
      variant: 'danger',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          await apiDeleteTransaction(txId, activeUser?.name);
          await loadData();
          showToast('Transaction removed.');
        } catch (err: any) {
          showToast(err.message, 'error');
        }
      },
    });
  };

  const handleBatchDeleteTransactions = (txIds: string[]) => {
    setConfirmProps({
      isOpen: true,
      title: `Delete ${txIds.length} Transactions`,
      message: `Permanently delete ${txIds.length} transaction entries? All student balances will be automatically recalculated.`,
      confirmLabel: 'Confirm Batch Deletion',
      variant: 'danger',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          for (const id of txIds) {
            await apiDeleteTransaction(id, activeUser?.name);
          }
          await loadData();
          showToast(`Deleted ${txIds.length} transactions.`);
        } catch (err: any) {
          showToast(err.message, 'error');
        }
      },
    });
  };

  const handleBatchTransactionsSubmit = async (data: any) => {
    await apiBatchTransactions({
      ...data,
      authorName: activeUser?.name || 'System Admin',
    });
    await loadData();
    showToast('Batch transactions applied.');
  };

  const handleAssessFeesSubmit = async (data: any) => {
    const count = await apiAssessFees({
      ...data,
      authorName: activeUser?.name || 'System Admin',
    });
    await loadData();
    showToast(`Successfully assessed fees to ${count} student${count === 1 ? '' : 's'}.`, 'success');
  };

  // User Actions
  const handleSaveUser = async (data: any) => {
    if (userModal.type === 'newUser') {
      const res = await apiCreateUser(data);
      await loadData();
      showToast(`User created. Initial password: ${res.tempPassword}`, 'success');
    } else if (userModal.user) {
      await apiUpdateUser(userModal.user.id, data);
      await loadData();
      showToast('Account profile updated.');
    }
  };

  const handleDeleteUser = (userId: string) => {
    const targetUser = users.find(u => u.id === userId);
    const balanceWarning = targetUser && targetUser.balance < 0
      ? `\n\nWARNING: This account has an outstanding balance of $${Math.abs(targetUser.balance).toFixed(2)}.`
      : '';
    const isMirroringOn = siteSettings.masterAccountEnabled && siteSettings.masterAccountMirroring !== false;
    const masterNote = isMirroringOn
      ? '\n\nNote: Mirrored payment records to the Master Account remain securely preserved as organizational revenue.'
      : siteSettings.masterAccountEnabled
      ? '\n\nNote: The Master Account is managed independently and will not be affected.'
      : '';

    setConfirmProps({
      isOpen: true,
      title: 'Delete User Account',
      message: `Permanently delete ${targetUser?.name || 'this account'} and all associated student profiles?${balanceWarning}${masterNote}`,
      confirmLabel: 'Delete Account',
      variant: 'danger',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          await apiDeleteUser(userId);
          await loadData();
          showToast(isMirroringOn ? 'User account deleted. Master account revenue preserved.' : 'User account deleted.');
          setNavHistory(prev => {
            const filtered = prev.filter(entry => !(entry.view === 'user' && entry.userId === userId));
            return filtered.length > 0 ? filtered : [{ view: 'admin', userId: null }];
          });
        } catch (err: any) {
          showToast(err.message, 'error');
        }
      },
    });
  };

  const handleDeleteStudent = (userId: string, studentId: string) => {
    const targetUser = users.find(u => u.id === userId);
    const targetStudent = targetUser?.students?.find(s => s.id === studentId);
    if (!targetStudent) return;

    const studentTxs = transactions.filter(
      t => t.userId === userId && t.studentId === studentId
    );
    const balance = studentTxs.reduce(
      (sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount),
      0
    );

    const isMirroringOn = siteSettings.masterAccountEnabled && siteSettings.masterAccountMirroring !== false;
    const txInfo = studentTxs.length > 0
      ? `\n\nNotice: This student has ${studentTxs.length} transaction${studentTxs.length > 1 ? 's' : ''} (net: ${balance >= 0 ? '$' + balance.toFixed(2) : '-$' + Math.abs(balance).toFixed(2)}). Student profile and account entries will be removed${isMirroringOn ? ', while all mirrored payments to the Master Account remain securely preserved as organizational revenue' : ''}.`
      : isMirroringOn
      ? '\n\nNote: All mirrored payments to the Master Account remain securely preserved as organizational revenue.'
      : '';

    setConfirmProps({
      isOpen: true,
      title: `Delete Student: ${targetStudent.name}`,
      message: `Are you sure you want to permanently delete ${targetStudent.name} from ${targetUser?.name || 'this account'}?${txInfo}`,
      confirmLabel: 'Delete Student',
      variant: 'danger',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          await apiDeleteStudent(studentId, true, activeUser?.name);
          await loadData();
          showToast(isMirroringOn ? `Student ${targetStudent.name} deleted. Master revenue preserved.` : `Student ${targetStudent.name} deleted.`);
        } catch (err: any) {
          showToast(err.message, 'error');
        }
      },
    });
  };

  const handleBatchDeleteUsers = (userIds: string[]) => {
    const isMirroringOn = siteSettings.masterAccountEnabled && siteSettings.masterAccountMirroring !== false;
    const masterNote = isMirroringOn
      ? '\n\nNote: Mirrored payment records to the Master Account remain securely preserved as organizational revenue.'
      : siteSettings.masterAccountEnabled
      ? '\n\nNote: The Master Account is managed independently and will not be affected.'
      : '';

    setConfirmProps({
      isOpen: true,
      title: `Delete ${userIds.length} Accounts`,
      message: `Permanently delete ${userIds.length} accounts and their student records?${masterNote}`,
      confirmLabel: 'Confirm Delete',
      variant: 'danger',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          for (const uid of userIds) {
            await apiDeleteUser(uid);
          }
          await loadData();
          showToast(isMirroringOn ? `Deleted ${userIds.length} accounts. Master revenue preserved.` : `Deleted ${userIds.length} accounts.`);
        } catch (err: any) {
          showToast(err.message, 'error');
        }
      },
    });
  };

  // Senior Closeout
  const handleSeniorCloseout = async (onlyPaid: boolean, targetGradYear?: string) => {
    const schoolYearInfo = getSchoolYearInfo(siteSettings.schoolYearStart || '08-01');
    const closeoutYear = targetGradYear || schoolYearInfo.seniorGradYear;
    const seniors = users.filter(u =>
      u.id !== 'system_master_account' &&
      u.students?.some(s => String(s.graduationYear) === closeoutYear) &&
      (!onlyPaid || u.balance >= 0)
    );

    if (seniors.length === 0) {
      showToast(`No eligible Class of ${closeoutYear} senior accounts found.`, 'info');
      return;
    }

    const isMirroringOn = siteSettings.masterAccountEnabled && siteSettings.masterAccountMirroring !== false;
    setConfirmProps({
      isOpen: true,
      title: `Archive ${seniors.length} Class of ${closeoutYear} Accounts`,
      message: isMirroringOn
        ? `Are you sure you want to archive graduating students for ${seniors.length} accounts? Empty family accounts will be cleanly removed, and all revenue transactions mirrored to the Master Account will remain intact.`
        : `Are you sure you want to archive graduating students for ${seniors.length} accounts? Empty family accounts will be cleanly removed.`,
      confirmLabel: 'Confirm Closeout',
      variant: 'warning',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          for (const u of seniors) {
            const remaining = u.students.filter(s => String(s.graduationYear) !== closeoutYear);
            if (remaining.length === 0 && !u.isAdmin) {
              await apiDeleteUser(u.id);
            } else {
              await apiUpdateUser(u.id, {
                name: u.name,
                email: u.email,
                phoneNumber: u.phoneNumber,
                isAdmin: u.isAdmin,
                students: remaining,
              });
            }
          }
          await loadData();
          showToast(`Class of ${closeoutYear} closeout complete.`);
        } catch (err: any) {
          showToast(err.message, 'error');
        }
      },
    });
  };

  // Senior Write-Off (single & batch)
  const handleWriteOffSenior = async (payload: {
    userId: string;
    studentId?: string | null;
    amount: number;
    description: string;
  }) => {
    try {
      const author = activeUser?.name || 'System Admin';
      await apiWriteOffSenior({
        ...payload,
        authorName: author,
      });
      await loadData();
      showToast(`Successfully wrote off $${payload.amount.toFixed(2)}.`);
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  const handleBatchWriteOffSeniors = async (items: Array<{
    userId: string;
    studentId?: string | null;
    amount: number;
    description?: string;
  }>) => {
    try {
      const author = activeUser?.name || 'System Admin';
      const res = await apiBatchWriteOffSeniors(items, author);
      await loadData();
      showToast(`Successfully wrote off unpaid balances for ${res.processedCount || items.length} senior accounts.`);
    } catch (err: any) {
      showToast(err.message, 'error');
      throw err;
    }
  };

  // Email reminders (sent to ALL parents on the family account)
  const handleEmailBalance = async (user: User) => {
    try {
      const recipients = getParentEmailRecipients(user);
      if (recipients.length === 0) {
        showToast(`Cannot email statement: ${user.name} does not have an email address associated.`, 'error');
        return;
      }

      const subject = `Student Account Statement - ${siteSettings.title}`;
      const actorName = activeUser?.activeLoginName || activeUser?.name || siteSettings.treasurerName;

      if (recipients.length > 1) {
        const res = await apiSendEmailBatch(
          recipients.map(r => ({
            to: r.email,
            toName: r.name,
            subject,
            message: siteSettings.reminderTemplate
              .replace(/{name}/g, r.name || user.name)
              .replace(/{balance}/g, `$${user.balance.toFixed(2)}`)
              .replace(/{treasurerName}/g, siteSettings.treasurerName),
            userId: user.id,
          })),
          actorName
        );
        if (res.simulatedMode) {
          showToast(
            `Email simulated for all ${recipients.length} parents on ${user.name}'s account (SMTP not configured on server).`,
            'info'
          );
        } else {
          showToast(`Statement queued for all ${recipients.length} parents on ${user.name}'s account.`);
        }
        return;
      }

      const recipient = recipients[0];
      const msg = siteSettings.reminderTemplate
        .replace(/{name}/g, recipient.name || user.name)
        .replace(/{balance}/g, `$${user.balance.toFixed(2)}`)
        .replace(/{treasurerName}/g, siteSettings.treasurerName);

      const res = await apiSendEmail({
        to: recipient.email,
        toName: recipient.name || user.name,
        subject,
        message: msg,
        userId: user.id,
        actorName,
      });

      if (res.simulated) {
        showToast('Email simulated (SMTP not configured on server).', 'info');
      } else if (res.queued) {
        showToast(`Statement queued for ${recipient.name || user.name} (paced under 25 emails/min).`);
      } else {
        showToast(`Statement emailed to ${recipient.name || user.name}.`);
      }
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  const handleRemindAllNegative = () => {
    if (negativeUsers.length === 0) return;
    const emailablePairs = negativeUsers
      .map(u => ({ user: u, recipients: getParentEmailRecipients(u) }))
      .filter(pair => pair.recipients.length > 0);
    if (emailablePairs.length === 0) {
      showToast('None of the negative-balance accounts have a parent email address associated.', 'error');
      return;
    }

    const totalParentEmails = emailablePairs.reduce((sum, p) => sum + p.recipients.length, 0);

    setConfirmProps({
      isOpen: true,
      title: `Send Balance Notices to ${emailablePairs.length} Account${emailablePairs.length === 1 ? '' : 's'}`,
      message: `Queue ${totalParentEmails} individualized email reminder statement${totalParentEmails === 1 ? '' : 's'} to all parents across ${emailablePairs.length} account${emailablePairs.length === 1 ? '' : 's'} holding negative balances? Emails will be dispatched automatically under 25 emails/minute.`,
      confirmLabel: 'Queue Emails',
      variant: 'info',
      onCancel: () => setConfirmProps(null),
      onConfirm: async () => {
        setConfirmProps(null);
        try {
          const emails = emailablePairs.flatMap(({ user: u, recipients }) =>
            recipients.map(r => ({
              to: r.email,
              toName: r.name || u.name,
              subject: `Student Account Statement - ${siteSettings.title}`,
              message: siteSettings.reminderTemplate
                .replace(/{name}/g, r.name || u.name)
                .replace(/{balance}/g, `$${u.balance.toFixed(2)}`)
                .replace(/{treasurerName}/g, siteSettings.treasurerName),
              userId: u.id,
            }))
          );
          const res = await apiSendEmailBatch(
            emails,
            activeUser?.activeLoginName || activeUser?.name || siteSettings.treasurerName
          );
          if (res.simulatedMode) {
            showToast(`Simulated ${res.simulated} reminder email(s) (SMTP not configured on server).`, 'info');
          } else {
            const skipped = negativeUsers.length - emailablePairs.length;
            showToast(
              `Queued ${res.queued} reminder email(s) to all parents (under 25/min)${skipped > 0 ? `. Skipped ${skipped} account(s) without email.` : '.'}`
            );
          }
        } catch (err: any) {
          showToast(err.message || 'Failed to queue reminder emails', 'error');
        }
      },
    });
  };

  const handleUpdateCategory = async (txId: string, newCat: string) => {
    const tx = transactions.find(t => t.id === txId);
    if (!tx) return;
    await apiUpdateTransaction(txId, {
      type: tx.type,
      amount: tx.amount,
      studentId: tx.studentId,
      date: tx.date,
      fiscalYear: tx.fiscalYear ?? null,
      description: tx.description,
      category: newCat,
      entity: tx.entity,
      receiptFile: tx.receiptFile,
      authorName: activeUser?.name,
    });
    await loadData();
    showToast('Category updated.');
  };

  const handleAddCategory = async (name: string, type: 'credit' | 'debit') => {
    await apiCreateCategory(name, type);
    await loadData();
    showToast(`Added ${type} category: ${name}`);
  };

  const handleDeleteCategory = async (name: string) => {
    await apiDeleteCategory(name);
    await loadData();
    showToast(`Category removed: ${name}`);
  };

  const viewingUser = effectiveUser
    ? effectiveParentView
      ? effectiveUser
      : users.find(u => u.id === (selectedUserId || effectiveUser.id)) || effectiveUser
    : null;
  const viewingTx = transactions.find(t => t.id === viewTxModalId);

  return (
    <>
      <ThemeStyles
        colorTheme={siteSettings.colorTheme}
        titleFont={siteSettings.titleFont}
        themeStyle={siteSettings.themeStyle}
      />
      {publicPayRoute.isPublic ? (
        <PublicPaymentPortal
          initialStudentId={publicPayRoute.studentId}
          initialPaymentType={publicPayRoute.paymentType}
          isSignedIn={Boolean(activeUser)}
          onBackToApp={closePublicPaymentPortal}
          onPaymentRecorded={() => {
            if (activeUser) {
              loadData();
            }
          }}
        />
      ) : !activeUser || !effectiveUser ? (
        <LoginView
          siteSettings={siteSettings}
          onLogin={handleLogin}
          mustChangePasswordUser={mustChangePasswordUser}
          onForcePasswordChange={handleForcePasswordChange}
          hasOtherAdmin={hasOtherAdmin}
          onOpenPublicPayment={() => openPublicPaymentPortal()}
        />
      ) : (
        <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex flex-col md:flex-row relative">
          {/* Sidebar Navigation */}
          <Navigation
            currentView={currentView}
            setCurrentView={v => {
              if (v === 'directory') setDirectoryNegativeOnly(false);
              navigateTo(v, { userId: v === 'user' ? effectiveUser.id : null });
            }}
            activeUser={effectiveUser}
            siteSettings={siteSettings}
            onLogout={handleLogout}
            canToggleParentView={isActualAdmin}
            isParentView={effectiveParentView}
            onToggleParentView={handleToggleParentView}
            unreadNotificationsCount={unreadNotificationsCount}
          />

          {/* Main View Area */}
          <main ref={mainRef} className="flex-1 overflow-x-hidden md:h-screen md:overflow-y-auto">
            <div className="max-w-7xl mx-auto p-4 md:p-8">
              {effectiveParentView && (
                <div className="mb-4 px-3.5 py-2 rounded-xl bg-blue-50/90 border border-blue-200/80 text-blue-900 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Eye className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="truncate">
                      <strong className="font-semibold">Parent View</strong>
                      <span className="hidden sm:inline text-blue-700">
                        {' '}— Previewing the app as a parent account.
                      </span>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleParentView(false)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-100/70 text-blue-700 border border-blue-200 font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    Switch to Admin
                  </button>
                </div>
              )}

              <PageBreadcrumbs
                currentEntry={currentNavEntry}
                previousEntry={previousNavEntry}
                activeUser={effectiveUser}
                users={users}
                siteSettings={siteSettings}
                onBack={navigateBack}
                onNavigateCrumb={target => {
                  if (target.view === 'directory') setDirectoryNegativeOnly(false);
                  navigateToBreadcrumb(target);
                }}
              />
          {currentView === 'admin' && canManageFinances(effectiveUser) && (
            <AdminDashboard
              users={users}
              transactions={transactions}
              siteSettings={siteSettings}
              grandTotal={grandTotal}
              negativeUsers={negativeUsers}
              onOpenModal={(type, uid) => {
                if (type === 'newUser') setUserModal({ isOpen: true, type: 'newUser' });
                else if (type === 'globalTransaction')
                  setTxModal({ isOpen: true, type: 'global', userId: uid });
                else if (type === 'assessFees') setAssessModalOpen(true);
                else if (type === 'batchTransaction') setBatchModal({ isOpen: true });
              }}
              onNavigateToUser={uid => navigateTo('user', { userId: uid })}
              onNavigateToView={v => navigateTo(v)}
              onFilterDirectory={negOnly => setDirectoryNegativeOnly(negOnly)}
              onSendRemindersAll={handleRemindAllNegative}
              onViewTransaction={setViewTxModalId}
              onOpenPublicPayment={() => openPublicPaymentPortal()}
              calendarEvents={calendarEvents}
              onOpenCalendarEvent={handleOpenCalendarEvent}
              onOpenVolunteerNeeds={
                siteSettings.calendarEnabled !== false &&
                siteSettings.volunteerSignupsEnabled !== false
                  ? handleOpenVolunteerNeeds
                  : undefined
              }
              notifications={notifications}
              unreadNotificationsCount={unreadNotificationsCount}
              isPushSupported={browserPushSupported}
              isPushSubscribed={isPushSubscribed}
              isTogglingPush={isTogglingPush}
              onEnablePush={handleEnablePush}
              onMarkNotificationRead={handleMarkNotificationRead}
              onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
              onOpenNotifications={handleOpenNotifications}
            />
          )}

          {currentView === 'masterDashboard' && canManageFinances(effectiveUser) && (
            <MasterLedger
              users={users}
              transactions={transactions}
              creditCategories={creditCategories}
              debitCategories={debitCategories}
              grandTotal={grandTotal}
              siteSettings={siteSettings}
              masterAccountName={siteSettings.masterAccountName}
              onOpenModal={(type, _uid, txId) => {
                if (type === 'masterTransaction') {
                  setTxModal({ isOpen: true, type: 'master', editingTx: null });
                } else if (type === 'editMasterTransaction' && txId) {
                  handleStartEditTransaction(txId);
                }
              }}
              onUpdateCategory={handleUpdateCategory}
              onDeleteTransaction={handleDeleteTransaction}
              onViewTransaction={setViewTxModalId}
            />
          )}

          {currentView === 'directory' && canManageFinances(effectiveUser) && (
            <StudentDirectory
              users={users}
              transactions={transactions}
              siteSettings={siteSettings}
              initialNegativeOnly={directoryNegativeOnly}
              onNavigateToSettings={() => navigateTo('settings')}
              onOpenModal={(type, uid, sid) => {
                if (type === 'newUser') setUserModal({ isOpen: true, type: 'newUser' });
                else if (type === 'credit') setTxModal({ isOpen: true, type: 'credit', userId: uid, studentId: sid, editingTx: null });
                else if (type === 'debit') setTxModal({ isOpen: true, type: 'debit', userId: uid, studentId: sid, editingTx: null });
                else if (type === 'editUser') {
                  const u = users.find(user => user.id === uid);
                  setUserModal({ isOpen: true, type: 'editUser', user: u });
                }
              }}
              onNavigateToUser={uid => navigateTo('user', { userId: uid })}
              onDeleteUser={handleDeleteUser}
              onDeleteStudent={handleDeleteStudent}
              onBatchCredit={targets =>
                setBatchModal({ isOpen: true, initialType: 'credit', initialTargets: targets })
              }
              onBatchDebit={targets =>
                setBatchModal({ isOpen: true, initialType: 'debit', initialTargets: targets })
              }
              onBatchDelete={handleBatchDeleteUsers}
              currentUser={effectiveUser}
              onReloadData={loadData}
              onShowToast={showToast}
            />
          )}

          {currentView === 'assets' &&
            canManageAssets(effectiveUser) &&
            siteSettings.assetManagementEnabled !== false && (
              <AssetManagementView
                assets={assets}
                users={users}
                activeUser={effectiveUser}
                siteSettings={siteSettings}
                onReloadData={loadData}
                onNavigateToUser={uid => navigateTo('user', { userId: uid })}
                onOpenMusicLibrary={() => navigateTo('musicLibrary')}
                initialScannedAssetTag={initialScannedAssetTag}
                onClearInitialScannedAssetTag={() => setInitialScannedAssetTag(null)}
                showToast={showToast}
              />
            )}

          {currentView === 'musicLibrary' &&
            siteSettings.assetManagementEnabled !== false &&
            siteSettings.musicLibraryEnabled !== false && (
              <MusicLibraryView
                assets={assets}
                users={users}
                activeUser={effectiveUser}
                siteSettings={siteSettings}
                onReloadData={loadData}
                onNavigateToUser={uid => navigateTo('user', { userId: uid })}
                onOpenAssetManagement={
                  canManageAssets(effectiveUser) ? () => navigateTo('assets') : undefined
                }
                showToast={showToast}
              />
            )}

          {currentView === 'ledger' && canManageFinances(effectiveUser) && (
            <StudentLedger
              users={users}
              transactions={transactions}
              grandTotal={grandTotal}
              fiscalYearStart={siteSettings.fiscalYearStart}
              onOpenModal={(type, uid) => {
                if (type === 'globalTransaction') setTxModal({ isOpen: true, type: 'global', userId: uid, studentId: null, editingTx: null });
                else if (type === 'assessFees') setAssessModalOpen(true);
                else if (type === 'batchTransaction') setBatchModal({ isOpen: true });
              }}
              onNavigateToUser={uid => navigateTo('user', { userId: uid })}
              onEditTransaction={handleStartEditTransaction}
              onDeleteTransaction={handleDeleteTransaction}
              onBatchDeleteTransactions={handleBatchDeleteTransactions}
              onViewTransaction={setViewTxModalId}
            />
          )}

          {currentView === 'user' && viewingUser && (
            <UserDashboard
              user={viewingUser}
              transactions={transactions}
              assets={assets}
              activeUser={effectiveUser}
              siteSettings={siteSettings}
              onNavigateToSettings={() => navigateTo('settings')}
              onOpenAssetManagement={() => navigateTo('assets')}
              onOpenModal={(type, uid, sid) => {
                if (type === 'credit') setTxModal({ isOpen: true, type: 'credit', userId: uid, studentId: sid, editingTx: null });
                else if (type === 'debit') setTxModal({ isOpen: true, type: 'debit', userId: uid, studentId: sid, editingTx: null });
                else if (type === 'editUser' || type === 'editProfile') {
                  const u = users.find(user => user.id === uid);
                  setUserModal({ isOpen: true, type: type as any, user: u });
                }
              }}
              onDeleteUser={handleDeleteUser}
              onDeleteStudent={handleDeleteStudent}
              onEmailBalance={handleEmailBalance}
              onEditTransaction={handleStartEditTransaction}
              onDeleteTransaction={handleDeleteTransaction}
              onViewTransaction={setViewTxModalId}
              onReloadData={loadData}
              showToast={showToast}
              calendarEvents={calendarEvents}
              onOpenCalendar={() => navigateTo('calendar')}
              onOpenCalendarEvent={handleOpenCalendarEvent}
              onOpenMyVolunteerSignups={
                siteSettings.calendarEnabled !== false &&
                siteSettings.volunteerSignupsEnabled !== false
                  ? handleOpenMyVolunteerSignups
                  : undefined
              }
              totalFullAdmins={fullAdminCount}
              notifications={notifications}
              unreadNotificationsCount={unreadNotificationsCount}
              isPushSupported={browserPushSupported}
              isPushSubscribed={isPushSubscribed}
              isTogglingPush={isTogglingPush}
              onEnablePush={handleEnablePush}
              onMarkNotificationRead={handleMarkNotificationRead}
              onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
              onOpenNotifications={() => handleOpenNotifications('inbox')}
              onNavigateView={view => navigateTo(view)}
            />
          )}

          {currentView === 'reports' && canManageFinances(effectiveUser) && (
            <ReportsView
              users={users}
              transactions={transactions}
              grandTotal={grandTotal}
              fiscalYearStart={siteSettings.fiscalYearStart}
              masterAccountEnabled={siteSettings.masterAccountEnabled}
              masterAccountName={siteSettings.masterAccountName}
              showToast={showToast}
            />
          )}

          {currentView === 'adminFunctions' && canManageFinances(effectiveUser) && (
            <AdminFunctions
              users={users}
              transactions={transactions}
              siteSettings={siteSettings}
              creditCategories={creditCategories}
              debitCategories={debitCategories}
              onSaveTemplate={async t => {
                await apiUpdateSettings({ reminderTemplate: t });
                await loadData();
                showToast('Reminder template saved.');
              }}
              onSendEmail={async payload => {
                const res = await apiSendEmail(payload);
                if (res.simulated) {
                  showToast(`Email simulated for ${payload.to} (SMTP not configured).`, 'info');
                } else {
                  showToast(`Email queued for ${payload.to} (under 25/min).`);
                }
              }}
              onImportUsers={async imported => {
                let count = 0;
                for (const u of imported) {
                  try {
                    const uEmail = (u.email || '').toLowerCase().trim();
                    const existing = users.find(ex => {
                      if (uEmail && ex.email) {
                        return ex.email.toLowerCase().trim() === uEmail;
                      }
                      if (!uEmail && (!ex.email || !ex.email.trim())) {
                        return ex.name.toLowerCase().trim() === (u.name || '').toLowerCase().trim();
                      }
                      return false;
                    });

                    if (existing) {
                      const existingStudentNames = new Set(
                        (existing.students || []).map(s => s.name.toLowerCase().trim())
                      );
                      const newStudents = (u.students || []).filter(
                        (s: any) => !existingStudentNames.has((s.name || '').toLowerCase().trim())
                      );
                      if (newStudents.length > 0) {
                        const mergedStudents = [...(existing.students || []), ...newStudents];
                        await apiUpdateUser(existing.id, {
                          name: existing.name || u.name,
                          email: existing.email || u.email || undefined,
                          phoneNumber: existing.phoneNumber || u.phoneNumber,
                          students: mergedStudents,
                        });
                        count++;
                      }
                    } else {
                      await apiCreateUser(u);
                      count++;
                    }
                  } catch (err: any) {
                    console.error('Failed to import user:', u, err);
                  }
                }
                await loadData();
                showToast(`Successfully processed accounts (${count} imported or updated).`);
              }}
              onImportTransactions={async txs => {
                const res = await apiImportTransactions(txs, activeUser?.name);
                await loadData();
                showToast(`Successfully batch imported ${res.importedCount} transactions.`);
              }}
              onAddCategory={handleAddCategory}
              onDeleteCategory={handleDeleteCategory}
              onCloseoutSeniorClass={handleSeniorCloseout}
              onNavigateToUser={uid => navigateTo('user', { userId: uid })}
              onWriteOffSenior={handleWriteOffSenior}
              onBatchWriteOffSeniors={handleBatchWriteOffSeniors}
              activeUser={activeUser}
              onDeleteUser={handleDeleteUser}
              onReloadData={loadData}
              onShowToast={showToast}
            />
          )}

          {currentView === 'audit' && canManageFinances(effectiveUser) && <AuditLogView />}

          {currentView === 'settings' && canManageSettings(effectiveUser) && (
            <SettingsView
              settings={siteSettings}
              onSaveSettings={async s => {
                await apiUpdateSettings(s);
                await loadData();
              }}
              onShowToast={showToast}
              onReloadData={loadData}
              activeUser={effectiveUser}
            />
          )}

          {currentView === 'calendar' && siteSettings.calendarEnabled !== false && (
            <CalendarView
              siteSettings={siteSettings}
              activeUser={effectiveUser}
              events={calendarEvents}
              loading={loadingCalendarEvents}
              initialEventId={initialCalendarEventId}
              onClearInitialEventId={() => setInitialCalendarEventId(null)}
              onEventsChanged={loadCalendarEvents}
              onEventUpdated={handleCalendarEventUpdated}
              documents={documents}
              onDocumentsChanged={loadDocuments}
              onShowToast={showToast}
            />
          )}

          {currentView === 'volunteer' &&
            siteSettings.calendarEnabled !== false &&
            siteSettings.volunteerSignupsEnabled !== false && (
              <VolunteerView
                siteSettings={siteSettings}
                activeUser={effectiveUser}
                events={calendarEvents}
                loading={loadingCalendarEvents}
                initialFilterScope={initialVolunteerFilter}
                onClearInitialFilterScope={() => setInitialVolunteerFilter(null)}
                onOpenCalendar={() => navigateTo('calendar')}
                onOpenCalendarEvent={handleOpenCalendarEvent}
                onEventsChanged={loadCalendarEvents}
                onEventUpdated={handleCalendarEventUpdated}
                onShowToast={showToast}
              />
            )}

          {currentView === 'fundraising' && siteSettings.fundraisingEnabled !== false && (
            <FundraisingView
              siteSettings={siteSettings}
              activeUser={effectiveUser}
              fundraisers={fundraisers}
              loading={loadingFundraisers}
              onFundraisersChanged={loadFundraisers}
              onCalendarSyncNeeded={loadCalendarEvents}
              onOpenCalendarEvent={handleOpenCalendarEvent}
              documents={documents}
              onDocumentsChanged={loadDocuments}
              onShowToast={showToast}
            />
          )}

          {currentView === 'documents' && (
            <DocumentsView
              activeUser={effectiveUser}
              documents={documents}
              loading={loadingDocuments}
              calendarEvents={calendarEvents}
              fundraisers={fundraisers}
              onRefreshDocuments={loadDocuments}
              onRefreshEvents={loadCalendarEvents}
              onRefreshFundraisers={loadFundraisers}
              onNavigateView={view => navigateTo(view)}
            />
          )}

          {currentView === 'notifications' && siteSettings.pushNotificationsEnabled !== false && (
            <NotificationsView
              activeUser={effectiveUser}
              users={users}
              siteSettings={siteSettings}
              notifications={notifications}
              unreadCount={unreadNotificationsCount}
              isLoadingNotifications={loadingNotifications}
              isPushSupported={browserPushSupported}
              pushPermission={pushPermission}
              isPushSubscribed={isPushSubscribed}
              isTogglingPush={isTogglingPush}
              initialTab={notificationsInitialTab}
              onEnablePush={handleEnablePush}
              onDisablePush={handleDisablePush}
              onRefreshNotifications={loadNotifications}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onDeleteNotification={handleDeleteNotification}
              onNavigateView={view => navigateTo(view)}
              showToast={showToast}
            />
          )}
        </div>
      </main>

      {/* Modals */}
      {txModal.isOpen && (
        <TransactionModal
          isOpen={txModal.isOpen}
          type={txModal.type}
          userId={txModal.userId}
          studentId={txModal.studentId}
          editingTransaction={txModal.editingTx}
          users={users}
          transactions={transactions}
          creditCategories={creditCategories}
          debitCategories={debitCategories}
          siteSettings={siteSettings}
          onClose={() => setTxModal(prev => ({ ...prev, isOpen: false, editingTx: null }))}
          onSubmit={handleSaveTransaction}
        />
      )}

      {userModal.isOpen && (
        <UserModal
          isOpen={userModal.isOpen}
          type={userModal.type}
          user={userModal.user}
          schoolYearStart={siteSettings.schoolYearStart}
          canAssignRoles={canManageRoles(activeUser)}
          isLastFullAdmin={Boolean(userModal.user && isFullAdmin(userModal.user) && fullAdminCount <= 1)}
          onClose={() => setUserModal(prev => ({ ...prev, isOpen: false }))}
          onSubmit={handleSaveUser}
        />
      )}

      {batchModal.isOpen && (
        <BatchTransactionModal
          isOpen={batchModal.isOpen}
          initialType={batchModal.initialType}
          initialUserIds={batchModal.initialUserIds}
          initialTargets={batchModal.initialTargets}
          users={users}
          transactions={transactions}
          siteSettings={siteSettings}
          onClose={() => setBatchModal(prev => ({ ...prev, isOpen: false }))}
          onSubmit={handleBatchTransactionsSubmit}
        />
      )}

      {assessModalOpen && (
        <AssessFeesModal
          isOpen={assessModalOpen}
          users={users}
          transactions={transactions}
          siteSettings={siteSettings}
          categories={debitCategories}
          onClose={() => setAssessModalOpen(false)}
          onSubmit={handleAssessFeesSubmit}
        />
      )}

      {Boolean(viewTxModalId && viewingTx) && (
        <ViewTransactionModal
          transaction={viewingTx}
          users={users}
          siteSettings={siteSettings}
          onClose={() => setViewTxModalId(null)}
          onEdit={canManageFinances(effectiveUser) ? handleStartEditTransaction : undefined}
        />
      )}

      {confirmProps && <ConfirmDialog {...confirmProps} />}
      <ToastContainer toasts={toasts} onDismiss={id => setToasts(prev => prev.filter(t => t.id !== id))} />
    </div>
    )}
    </>
  );
}
