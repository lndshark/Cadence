import React from 'react';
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
} from 'lucide-react';
import { User, SiteSettings } from '../types/ledger';
import { DEFAULT_LOGO_URL, handleLogoImageError } from '../constants/logo';
import {
  canManageFinances,
  canManageAssets,
  canManageSettings,
  isFullAdmin,
  hasAnyAdminRole,
  getPrimaryRoleLabel,
} from '../utils/permissions';

interface NavigationProps {
  currentView: string;
  setCurrentView: (view: string) => void;
  activeUser: User;
  siteSettings: SiteSettings;
  onLogout: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  currentView,
  setCurrentView,
  activeUser,
  siteSettings,
  onLogout,
}) => {
  const showFinancial = canManageFinances(activeUser);
  const showAssets = canManageAssets(activeUser) && siteSettings.assetManagementEnabled !== false;
  const showMusicLibrary =
    siteSettings.assetManagementEnabled !== false &&
    siteSettings.musicLibraryEnabled !== false;
  const showSettings = canManageSettings(activeUser);
  const isAnyAdmin = hasAnyAdminRole(activeUser);
  const roleLabel = getPrimaryRoleLabel(activeUser);
  const showManagementHeader = showFinancial || showAssets || showSettings;

  return (
    <aside className="w-full md:w-64 bg-slate-900 text-slate-300 flex flex-col shrink-0 md:sticky top-0 md:h-screen z-20 select-none">
      <div className="p-5 border-b border-slate-800">
        {/* Apple macOS Window Control Dots Indicator */}
        <div className="apple-traffic-lights hidden items-center gap-1.5 mb-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56] inline-block shadow-2xs"></span>
          <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e] inline-block shadow-2xs"></span>
          <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f] inline-block shadow-2xs"></span>
        </div>

        {/* Google Material 4-Color Accent Bar */}
        <div className="google-brand-bar hidden h-1 w-16 rounded-full overflow-hidden mb-2.5 shadow-2xs">
          <div className="flex h-full w-full">
            <div className="w-1/4 bg-[#1a73e8]"></div>
            <div className="w-1/4 bg-[#ea4335]"></div>
            <div className="w-1/4 bg-[#fbbc04]"></div>
            <div className="w-1/4 bg-[#34a853]"></div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-white font-bold text-lg">
          <img
            src={siteSettings.logo || DEFAULT_LOGO_URL}
            alt="Logo"
            onError={handleLogoImageError}
            className="w-9 h-9 rounded-xl object-cover bg-white shrink-0 shadow-md"
          />
        <div className="truncate">
          <div
            className="truncate text-base"
            style={{ fontFamily: siteSettings.titleFont || 'Inter' }}
          >
            {siteSettings.title || 'LedgerSystem'}
          </div>
          <div className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
            {isAnyAdmin ? (
              <span
                className={`flex items-center gap-1 truncate ${
                  isFullAdmin(activeUser)
                    ? 'text-amber-400'
                    : showFinancial && showAssets
                    ? 'text-teal-400'
                    : showFinancial
                    ? 'text-emerald-400'
                    : 'text-indigo-400'
                }`}
              >
                {isFullAdmin(activeUser) ? (
                  <Shield className="w-3 h-3 shrink-0" />
                ) : showFinancial ? (
                  <DollarSign className="w-3 h-3 shrink-0" />
                ) : (
                  <Package className="w-3 h-3 shrink-0" />
                )}
                <span className="truncate">{roleLabel}</span>
              </span>
            ) : (
              <span className="text-blue-400">Student Account</span>
            )}
          </div>
        </div>
      </div>
    </div>

      <nav className="p-3 flex-1 space-y-1.5 overflow-y-auto">
        {showFinancial && (
          <button
            onClick={() => setCurrentView('admin')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              currentView === 'admin'
                ? 'bg-blue-600 text-white shadow-md'
                : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <BarChart className="w-4 h-4 shrink-0" />
            <span>Dashboard</span>
          </button>
        )}

        {siteSettings.masterAccountEnabled && showFinancial && (
          <button
            onClick={() => setCurrentView('masterDashboard')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              currentView === 'masterDashboard'
                ? 'bg-blue-600 text-white shadow-md'
                : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <PieChart className="w-4 h-4 shrink-0" />
            <span className="truncate">{siteSettings.masterAccountName || 'Master Ledger'}</span>
          </button>
        )}

        <button
          onClick={() => setCurrentView('user')}
          className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            currentView === 'user'
              ? 'bg-blue-600 text-white shadow-md'
              : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
          }`}
        >
          <UserIcon className="w-4 h-4 shrink-0" />
          <span>My Account</span>
        </button>

        {Boolean(siteSettings.calendarFeedUrl && siteSettings.calendarFeedUrl.trim()) && (
          <button
            onClick={() => setCurrentView('calendar')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              currentView === 'calendar'
                ? 'bg-blue-600 text-white shadow-md'
                : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <CalendarIcon className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="truncate">{siteSettings.calendarName?.trim() || 'Calendar'}</span>
          </button>
        )}

        {showMusicLibrary && (
          <button
            onClick={() => setCurrentView('musicLibrary')}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              currentView === 'musicLibrary'
                ? 'bg-blue-600 text-white shadow-md'
                : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Music className="w-4 h-4 shrink-0 text-indigo-400" />
            <span className="truncate">Music Library</span>
          </button>
        )}

        {showManagementHeader && (
          <>
            <div className="pt-3 pb-1 px-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Management
            </div>

            {showFinancial && (
              <button
                onClick={() => setCurrentView('ledger')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'ledger'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>Student Ledger</span>
              </button>
            )}

            {showFinancial && (
              <button
                onClick={() => setCurrentView('directory')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'directory'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>Student Directory</span>
              </button>
            )}

            {showAssets && (
              <button
                onClick={() => setCurrentView('assets')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'assets'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Package className="w-4 h-4 shrink-0 text-indigo-400" />
                <span>Asset Management</span>
              </button>
            )}

            {showFinancial && (
              <button
                onClick={() => setCurrentView('reports')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'reports'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>Reports</span>
              </button>
            )}

            {showFinancial && (
              <button
                onClick={() => setCurrentView('adminFunctions')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'adminFunctions'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Wrench className="w-4 h-4 shrink-0" />
                <span>Admin Tools</span>
              </button>
            )}

            {showFinancial && (
              <button
                onClick={() => setCurrentView('audit')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'audit'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>Audit & Health</span>
              </button>
            )}

            {showSettings && (
              <button
                onClick={() => setCurrentView('settings')}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  currentView === 'settings'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'hover:bg-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" />
                <span>Settings</span>
              </button>
            )}
          </>
        )}
      </nav>

      <div className="p-3 border-t border-slate-800 space-y-2">
        <a
          href={`mailto:${siteSettings.treasurerEmail || 'treasurer@example.com'}`}
          className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-slate-400 hover:bg-slate-800 hover:text-slate-200 text-xs transition-colors"
        >
          <HelpCircle className="w-4 h-4 shrink-0" />
          <div className="text-left truncate">
            <div className="font-semibold truncate">Treasurer Support</div>
            <div className="text-[10px] text-slate-500 truncate">
              {siteSettings.treasurerName}
            </div>
          </div>
        </a>

        <button
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 text-xs font-semibold transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};
