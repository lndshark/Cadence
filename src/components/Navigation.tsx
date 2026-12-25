import React, { useState, useEffect } from 'react';
import {
  BarChart,
  PieChart,
  User as UserIcon,
  BookOpen,
  Users,
  FileText,
  Wrench,
  ShieldCheck,
  Settings,
  HelpCircle,
  LogOut,
  DollarSign,
  Shield,
  Calendar as CalendarIcon,
  Package,
  Music,
  Menu,
  X,
  ChevronLeft,
  Eye,
  GraduationCap,
  UserCheck,
  TrendingUp,
  FolderOpen,
  Bell,
  BellRing,
} from 'lucide-react';
import { User, SiteSettings } from '../types/ledger';
import { DEFAULT_LOGO_URL, handleLogoImageError } from '../constants/logo';
import {
  canManageFinances,
  canManageAssets,
  canManageSettings,
  getAdminRoles,
  isFullAdmin,
  hasAnyAdminRole,
  getPrimaryRoleLabel,
} from '../utils/permissions';

const SIDEBAR_STORAGE_KEY = 'ledger_sidebar_collapsed_v1';

interface NavigationProps {
  currentView: string;
  setCurrentView: (view: string) => void;
  activeUser: User;
  siteSettings: SiteSettings;
  onLogout: () => void;
  canToggleParentView?: boolean;
  isParentView?: boolean;
  onToggleParentView?: (nextParentView: boolean) => void;
  unreadNotificationsCount?: number;
}

interface NavItemDef {
  id: string;
  label: string;
  icon: React.ReactNode;
  badgeCount?: number;
}

function getMobileViewTitle(view: string, siteSettings: SiteSettings): string {
  switch (view) {
    case 'admin':
      return 'Dashboard';
    case 'masterDashboard':
      return siteSettings.masterAccountName?.trim() || 'Master Ledger';
    case 'user':
      return 'My Account';
    case 'calendar':
      return siteSettings.calendarName?.trim() || 'Calendar';
    case 'volunteer':
      return 'Volunteer';
    case 'fundraising':
      return 'Fundraising';
    case 'documents':
      return 'Documents';
    case 'notifications':
      return 'Messages';
    case 'musicLibrary':
      return 'Music Library';
    case 'ledger':
      return 'Student Ledger';
    case 'directory':
      return 'Student Directory';
    case 'assets':
      return 'Asset Management';
    case 'reports':
      return 'Reports';
    case 'adminFunctions':
      return 'Admin Tools';
    case 'audit':
      return 'Audit & Health';
    case 'settings':
      return 'Settings';
    default:
      return '';
  }
}

export const Navigation: React.FC<NavigationProps> = ({
  currentView,
  setCurrentView,
  activeUser,
  siteSettings,
  onLogout,
  canToggleParentView = false,
  isParentView = false,
  onToggleParentView,
  unreadNotificationsCount = 0,
}) => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Persist desktop collapsed preference
  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, isDesktopCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [isDesktopCollapsed]);

  // Close mobile drawer on Escape key and lock background scroll while open
  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileOpen]);

  // Auto-close mobile drawer if viewport expands past md breakpoint
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches) setIsMobileOpen(false);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const handleSelectView = (view: string) => {
    setCurrentView(view);
    setIsMobileOpen(false);
  };

  const showFinancial = canManageFinances(activeUser);
  const showAssets = canManageAssets(activeUser) && siteSettings.assetManagementEnabled !== false;
  const showMusicLibrary =
    siteSettings.assetManagementEnabled !== false &&
    siteSettings.musicLibraryEnabled !== false;
  const showSettings = canManageSettings(activeUser);
  const isAnyAdmin = hasAnyAdminRole(activeUser);
  const activeRoles = getAdminRoles(activeUser);
  const roleLabel = getPrimaryRoleLabel(activeUser);
  const showManagementHeader = showFinancial || showAssets || showSettings;
  const mobilePageTitle = getMobileViewTitle(currentView, siteSettings);

  const primaryItems: NavItemDef[] = [];
  if (showFinancial) {
    primaryItems.push({
      id: 'admin',
      label: 'Dashboard',
      icon: <BarChart className="w-4 h-4 shrink-0" />,
    });
  }
  if (siteSettings.masterAccountEnabled && showFinancial) {
    primaryItems.push({
      id: 'masterDashboard',
      label: siteSettings.masterAccountName || 'Master Ledger',
      icon: <PieChart className="w-4 h-4 shrink-0" />,
    });
  }
  primaryItems.push({
    id: 'user',
    label: 'My Account',
    icon: <UserIcon className="w-4 h-4 shrink-0" />,
  });
  if (siteSettings.pushNotificationsEnabled !== false) {
    primaryItems.push({
      id: 'notifications',
      label: 'Messages',
      icon:
        unreadNotificationsCount > 0 ? (
          <BellRing
            className={`w-4 h-4 shrink-0 ${
              currentView === 'notifications' ? 'text-white' : 'text-rose-400'
            }`}
          />
        ) : (
          <Bell
            className={`w-4 h-4 shrink-0 ${
              currentView === 'notifications' ? 'text-white' : 'text-blue-400'
            }`}
          />
        ),
      badgeCount: unreadNotificationsCount,
    });
  }
  if (siteSettings.calendarEnabled !== false) {
    primaryItems.push({
      id: 'calendar',
      label: siteSettings.calendarName?.trim() || 'Calendar',
      icon: <CalendarIcon className="w-4 h-4 shrink-0 text-amber-400" />,
    });
    if (siteSettings.volunteerSignupsEnabled !== false) {
      primaryItems.push({
        id: 'volunteer',
        label: 'Volunteer',
        icon: <UserCheck className="w-4 h-4 shrink-0 text-emerald-400" />,
      });
    }
  }
  if (siteSettings.fundraisingEnabled !== false) {
    primaryItems.push({
      id: 'fundraising',
      label: 'Fundraising',
      icon: <TrendingUp className="w-4 h-4 shrink-0 text-teal-400" />,
    });
  }
  primaryItems.push({
    id: 'documents',
    label: 'Documents',
    icon: <FolderOpen className="w-4 h-4 shrink-0 text-sky-400" />,
  });
  if (showMusicLibrary) {
    primaryItems.push({
      id: 'musicLibrary',
      label: 'Music Library',
      icon: <Music className="w-4 h-4 shrink-0 text-indigo-400" />,
    });
  }

  const managementItems: NavItemDef[] = [];
  if (showFinancial) {
    managementItems.push({
      id: 'ledger',
      label: 'Student Ledger',
      icon: <BookOpen className="w-4 h-4 shrink-0" />,
    });
    managementItems.push({
      id: 'directory',
      label: 'Student Directory',
      icon: <Users className="w-4 h-4 shrink-0" />,
    });
  }
  if (showAssets) {
    managementItems.push({
      id: 'assets',
      label: 'Asset Management',
      icon: <Package className="w-4 h-4 shrink-0 text-indigo-400" />,
    });
  }
  if (showFinancial) {
    managementItems.push({
      id: 'reports',
      label: 'Reports',
      icon: <FileText className="w-4 h-4 shrink-0" />,
    });
    managementItems.push({
      id: 'adminFunctions',
      label: 'Admin Tools',
      icon: <Wrench className="w-4 h-4 shrink-0" />,
    });
    managementItems.push({
      id: 'audit',
      label: 'Audit & Health',
      icon: <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />,
    });
  }
  if (showSettings) {
    managementItems.push({
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4 shrink-0" />,
    });
  }

  const renderNavButton = (item: NavItemDef) => {
    const isActive = currentView === item.id;
    const hasUnread = Boolean(item.badgeCount && item.badgeCount > 0);
    const unreadLabel = hasUnread ? `${item.label} (${item.badgeCount} unread)` : item.label;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleSelectView(item.id)}
        title={isDesktopCollapsed ? unreadLabel : hasUnread ? unreadLabel : undefined}
        aria-label={unreadLabel}
        aria-current={isActive ? 'page' : undefined}
        className={`relative w-full flex items-center min-h-[44px] md:min-h-[40px] rounded-xl text-sm transition-colors cursor-pointer ${
          isDesktopCollapsed
            ? 'gap-3 px-3.5 py-2.5 md:justify-center md:px-0'
            : 'gap-3 px-3.5 py-2.5'
        } ${
          isActive
            ? 'bg-blue-600 text-white font-semibold shadow-md'
            : hasUnread
            ? 'bg-slate-800/75 text-white font-semibold hover:bg-slate-800'
            : 'font-medium hover:bg-slate-800 text-slate-400 hover:text-slate-200'
        }`}
      >
        <span className="relative inline-flex items-center justify-center shrink-0">
          {item.icon}
          {isDesktopCollapsed && hasUnread ? (
            <span className="hidden md:flex absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 items-center justify-center rounded-full bg-rose-500 text-white text-[9px] font-bold tabular-nums leading-none ring-2 ring-slate-900">
              {item.badgeCount! > 99 ? '99+' : item.badgeCount}
            </span>
          ) : null}
        </span>
        <span className={`truncate whitespace-nowrap flex-1 text-left ${isDesktopCollapsed ? 'md:hidden' : ''}`}>
          {item.label}
        </span>
        {hasUnread ? (
          <span
            className={`px-1.5 py-0.5 min-w-[20px] text-center rounded-full text-[10px] font-bold tabular-nums leading-tight shrink-0 ${
              isActive
                ? 'bg-white text-blue-700'
                : 'bg-rose-500 text-white shadow-xs'
            } ${isDesktopCollapsed ? 'md:hidden' : ''}`}
          >
            {item.badgeCount! > 99 ? '99+' : item.badgeCount}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <>
      {/* Mobile Compact Sticky Top Bar (< md) */}
      <header className="mobile-nav-bar md:hidden sticky top-0 z-30 h-14 bg-slate-900 text-white border-b border-slate-800 px-2 flex items-center justify-between gap-3 shrink-0 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={isMobileOpen}
            aria-controls="app-sidebar-nav"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
          <img
            src={siteSettings.logo || DEFAULT_LOGO_URL}
            alt="Logo"
            onError={handleLogoImageError}
            className="w-7 h-7 rounded-lg object-cover bg-white shrink-0"
          />
          <span
            className="font-bold text-sm truncate"
            style={{ fontFamily: siteSettings.titleFont || 'Inter' }}
          >
            {siteSettings.title || 'Cadence'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mobilePageTitle && (
            <span className="text-xs font-medium text-slate-400 truncate max-w-[120px] pr-1 shrink-0">
              {mobilePageTitle}
            </span>
          )}
          {siteSettings.pushNotificationsEnabled !== false && (
            <button
              type="button"
              onClick={() => handleSelectView('notifications')}
              aria-label={`Messages${unreadNotificationsCount > 0 ? ` (${unreadNotificationsCount} unread)` : ''}`}
              className={`relative min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                currentView === 'notifications'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Mobile Drawer Backdrop */}
      {isMobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-slate-950/55 backdrop-blur-[1px] transition-opacity"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Sidebar (Slide-over Drawer on Mobile, Collapsible Rail on Desktop) */}
      <aside
        id="app-sidebar-nav"
        aria-label="Main navigation"
        className={`group/sidebar fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-slate-900 text-slate-300 flex flex-col shrink-0 select-none transition-all duration-200 ease-out motion-reduce:transition-none md:sticky md:top-0 md:h-screen md:z-20 md:max-w-none md:translate-x-0 md:shadow-none ${
          isMobileOpen
            ? 'translate-x-0 shadow-2xl visible pointer-events-auto'
            : '-translate-x-full invisible pointer-events-none md:visible md:pointer-events-auto'
        } ${isDesktopCollapsed ? 'md:w-[74px]' : 'md:w-64'}`}
      >
        {/* Brand & Collapse Header */}
        <div
          className={`relative border-b border-slate-800 transition-all ${
            isDesktopCollapsed ? 'p-4 md:px-3 md:py-4' : 'p-4 md:p-5'
          }`}
        >
          {/* Apple macOS Window Control Dots Indicator */}
          {!isDesktopCollapsed && (
            <div className="apple-traffic-lights hidden items-center gap-1.5 mb-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56] inline-block shadow-2xs"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e] inline-block shadow-2xs"></span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f] inline-block shadow-2xs"></span>
            </div>
          )}

          {/* Google Material 4-Color Accent Bar */}
          {!isDesktopCollapsed && (
            <div className="google-brand-bar hidden h-1 w-16 rounded-full overflow-hidden mb-2.5 shadow-2xs">
              <div className="flex h-full w-full">
                <div className="w-1/4 bg-[#1a73e8]"></div>
                <div className="w-1/4 bg-[#ea4335]"></div>
                <div className="w-1/4 bg-[#fbbc04]"></div>
                <div className="w-1/4 bg-[#34a853]"></div>
              </div>
            </div>
          )}

          <div
            className={`flex items-center gap-2.5 ${
              isDesktopCollapsed ? 'justify-between md:justify-center' : 'justify-between'
            }`}
          >
            <div
              className={`flex items-center gap-3 text-white font-bold text-lg min-w-0 ${
                isDesktopCollapsed ? 'md:justify-center' : ''
              }`}
            >
              <img
                src={siteSettings.logo || DEFAULT_LOGO_URL}
                alt="Logo"
                onError={handleLogoImageError}
                title={isDesktopCollapsed ? siteSettings.title || 'Cadence' : undefined}
                className="w-9 h-9 rounded-xl object-cover bg-white shrink-0 shadow-md"
              />
              <div className={`truncate min-w-0 ${isDesktopCollapsed ? 'md:hidden' : ''}`}>
                <div
                  className="truncate text-base"
                  style={{ fontFamily: siteSettings.titleFont || 'Inter' }}
                >
                  {siteSettings.title || 'Cadence'}
                </div>
                <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                  {isAnyAdmin ? (
                    <span
                      className={`flex items-center gap-1 truncate ${
                        isFullAdmin(activeUser)
                          ? 'text-amber-400'
                          : activeRoles.length > 1
                          ? 'text-teal-400'
                          : activeRoles.includes('financial')
                          ? 'text-emerald-400'
                          : activeRoles.includes('asset')
                          ? 'text-indigo-400'
                          : activeRoles.includes('event')
                          ? 'text-violet-400'
                          : activeRoles.includes('volunteer')
                          ? 'text-teal-400'
                          : activeRoles.includes('fundraising')
                          ? 'text-rose-400'
                          : 'text-sky-400'
                      }`}
                    >
                      {isFullAdmin(activeUser) ? (
                        <Shield className="w-3 h-3 shrink-0" />
                      ) : activeRoles.includes('financial') ? (
                        <DollarSign className="w-3 h-3 shrink-0" />
                      ) : activeRoles.includes('asset') ? (
                        <Package className="w-3 h-3 shrink-0" />
                      ) : activeRoles.includes('event') ? (
                        <CalendarIcon className="w-3 h-3 shrink-0" />
                      ) : activeRoles.includes('volunteer') ? (
                        <UserCheck className="w-3 h-3 shrink-0" />
                      ) : activeRoles.includes('fundraising') ? (
                        <TrendingUp className="w-3 h-3 shrink-0" />
                      ) : (
                        <FolderOpen className="w-3 h-3 shrink-0" />
                      )}
                      <span className="truncate">{roleLabel}</span>
                    </span>
                  ) : isParentView ? (
                    <span className="text-blue-400 flex items-center gap-1 truncate">
                      <Eye className="w-3 h-3 shrink-0" />
                      <span className="truncate">Parent View</span>
                    </span>
                  ) : activeUser.activeLoginType === 'student' ? (
                    <span className="text-indigo-400 flex items-center gap-1 truncate">
                      <GraduationCap className="w-3 h-3 shrink-0" />
                      <span className="truncate">Student Login</span>
                    </span>
                  ) : activeUser.activeLoginType === 'parent' ? (
                    <span className="text-blue-400 truncate">Parent Login</span>
                  ) : (
                    <span className="text-blue-400 truncate">Family Account</span>
                  )}
                </div>
              </div>
            </div>

            {/* Mobile Close Drawer Button */}
            <button
              type="button"
              onClick={() => setIsMobileOpen(false)}
              aria-label="Close navigation menu"
              className="md:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Subtle Desktop Edge Collapse / Expand Toggle */}
          <button
            type="button"
            onClick={() => setIsDesktopCollapsed(prev => !prev)}
            aria-label={isDesktopCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!isDesktopCollapsed}
            title={isDesktopCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="sidebar-collapse-toggle hidden md:inline-flex items-center justify-center absolute -right-3 -bottom-3 z-30 w-6 h-6 rounded-full bg-slate-900 border border-slate-700/80 text-slate-400 hover:text-white hover:bg-slate-800 hover:border-slate-500 shadow-xs opacity-60 group-hover/sidebar:opacity-100 hover:opacity-100 focus-visible:opacity-100 transition-all duration-150 cursor-pointer"
          >
            <ChevronLeft
              strokeWidth={1.75}
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                isDesktopCollapsed ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* Admin / Parent View Switcher */}
        {canToggleParentView && onToggleParentView && (
          <div className={`border-b border-slate-800 ${isDesktopCollapsed ? 'p-3 md:px-3 md:py-2.5' : 'px-3 py-2.5'}`}>
            <div
              role="group"
              aria-label="Switch workspace view"
              className={`sidebar-view-toggle grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-800/80 border border-slate-700/60 ${
                isDesktopCollapsed ? 'md:hidden' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  if (isParentView) {
                    onToggleParentView(false);
                    setIsMobileOpen(false);
                  }
                }}
                aria-pressed={!isParentView}
                className={`sidebar-view-toggle-btn flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  !isParentView
                    ? 'sidebar-view-toggle-active bg-slate-700 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>Admin</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isParentView) {
                    onToggleParentView(true);
                    setIsMobileOpen(false);
                  }
                }}
                aria-pressed={isParentView}
                className={`sidebar-view-toggle-btn flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  isParentView
                    ? 'sidebar-view-toggle-active bg-blue-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5 shrink-0" />
                <span>Parent</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleParentView(!isParentView)}
              title={isParentView ? 'Parent View active — Switch to Admin View' : 'Switch to Parent View'}
              aria-label={isParentView ? 'Switch to Admin View' : 'Switch to Parent View'}
              aria-pressed={isParentView}
              className={`sidebar-view-toggle-compact ${
                isDesktopCollapsed ? 'hidden md:flex' : 'hidden'
              } w-full items-center justify-center min-h-[40px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                isParentView
                  ? 'sidebar-view-toggle-active bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {isParentView ? (
                <Eye className="w-4 h-4 shrink-0" />
              ) : (
                <Shield className="w-4 h-4 shrink-0" />
              )}
            </button>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="p-3 flex-1 space-y-1.5 overflow-y-auto">
          {primaryItems.map(renderNavButton)}

          {showManagementHeader && (
            <>
              <div
                className={`pt-3 pb-1 ${
                  isDesktopCollapsed ? 'md:px-1 md:pt-2.5 md:pb-1.5' : 'px-3'
                }`}
              >
                <div
                  className={`text-[11px] font-semibold text-slate-500 uppercase tracking-wider ${
                    isDesktopCollapsed ? 'md:hidden' : ''
                  }`}
                >
                  Management
                </div>
                {isDesktopCollapsed && (
                  <div
                    className="hidden md:block h-px bg-slate-800 mx-2"
                    aria-hidden="true"
                  />
                )}
              </div>

              {managementItems.map(renderNavButton)}
            </>
          )}
        </nav>

        {/* Footer Actions */}
        <div className="p-3 border-t border-slate-800 space-y-2">
          <a
            href={`mailto:${siteSettings.treasurerEmail || 'treasurer@example.com'}`}
            title={
              isDesktopCollapsed
                ? `Treasurer Support (${siteSettings.treasurerName})`
                : undefined
            }
            aria-label="Treasurer Support"
            className={`w-full flex items-center min-h-[44px] md:min-h-[40px] rounded-xl text-slate-400 hover:bg-slate-800 hover:text-slate-200 text-xs transition-colors ${
              isDesktopCollapsed
                ? 'gap-3 px-3.5 py-2 md:justify-center md:px-0'
                : 'gap-3 px-3.5 py-2'
            }`}
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <div className={`text-left truncate ${isDesktopCollapsed ? 'md:hidden' : ''}`}>
              <div className="font-semibold truncate">Treasurer Support</div>
              <div className="text-[10px] text-slate-500 truncate">
                {siteSettings.treasurerName}
              </div>
            </div>
          </a>

          <button
            type="button"
            onClick={() => {
              setIsMobileOpen(false);
              onLogout();
            }}
            title={isDesktopCollapsed ? 'Sign Out' : undefined}
            aria-label="Sign Out"
            className={`w-full flex items-center min-h-[44px] md:min-h-[40px] rounded-xl text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 text-xs font-semibold transition-colors cursor-pointer ${
              isDesktopCollapsed
                ? 'gap-3 px-3.5 py-2.5 md:justify-center md:px-0'
                : 'gap-3 px-3.5 py-2.5'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className={`whitespace-nowrap ${isDesktopCollapsed ? 'md:hidden' : ''}`}>
              Sign Out
            </span>
          </button>
        </div>
      </aside>
    </>
  );
};
