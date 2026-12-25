import React from 'react';
import { ArrowLeft, ChevronRight, Home } from 'lucide-react';
import { User, SiteSettings } from '../types/ledger';
import {
  canManageFinances,
  canManageAssets,
  canManageEvents,
  canManageVolunteers,
  canManageFundraising,
  canManageDocuments,
  hasAnyAdminRole,
} from '../utils/permissions';

export interface NavEntry {
  view: string;
  userId?: string | null;
}

export interface BreadcrumbItem {
  label: string;
  target?: NavEntry;
  isCurrent?: boolean;
  isHome?: boolean;
}

export function getViewLabel(
  entry: NavEntry,
  activeUser: User,
  users: User[],
  siteSettings: SiteSettings
): string {
  switch (entry.view) {
    case 'admin':
      return 'Dashboard';
    case 'masterDashboard':
      return siteSettings.masterAccountName?.trim() || 'Master Account';
    case 'directory':
      return 'Student Directory';
    case 'assets':
      return 'Asset Management';
    case 'musicLibrary':
      return 'Music Library';
    case 'ledger':
      return 'Student Ledger';
    case 'reports':
      return 'Reports';
    case 'adminFunctions':
      return 'Admin Tools';
    case 'audit':
      return 'Audit & Health';
    case 'settings':
      return 'Settings';
    case 'calendar':
      return siteSettings.calendarName?.trim() || 'Calendar';
    case 'volunteer':
      return 'Volunteer';
    case 'fundraising':
      return 'Fundraising';
    case 'documents':
      return 'Documents';
    case 'notifications':
      return 'Messages & Notifications';
    case 'user': {
      const targetId = entry.userId || activeUser.id;
      if (targetId === activeUser.id) {
        return 'My Account';
      }
      const targetUser = users.find(u => u.id === targetId);
      return targetUser?.name || 'Account';
    }
    default:
      return 'Dashboard';
  }
}

export function getHomeEntry(
  activeUser: User,
  assetManagementEnabled = true,
  options?: {
    calendarEnabled?: boolean;
    volunteerSignupsEnabled?: boolean;
    fundraisingEnabled?: boolean;
  }
): NavEntry {
  const calendarEnabled = options?.calendarEnabled !== false;
  const volunteerEnabled = calendarEnabled && options?.volunteerSignupsEnabled !== false;
  const fundraisingEnabled = options?.fundraisingEnabled !== false;
  if (canManageFinances(activeUser)) {
    return { view: 'admin', userId: null };
  }
  if (canManageAssets(activeUser) && assetManagementEnabled) {
    return { view: 'assets', userId: null };
  }
  if (canManageEvents(activeUser) && calendarEnabled) {
    return { view: 'calendar', userId: null };
  }
  if (canManageVolunteers(activeUser) && volunteerEnabled) {
    return { view: 'volunteer', userId: null };
  }
  if (canManageFundraising(activeUser) && fundraisingEnabled) {
    return { view: 'fundraising', userId: null };
  }
  if (canManageDocuments(activeUser)) {
    return { view: 'documents', userId: null };
  }
  return { view: 'user', userId: activeUser.id };
}

export function isSameNavEntry(a: NavEntry, b: NavEntry, activeUserId: string): boolean {
  if (a.view !== b.view) return false;
  if (a.view === 'user') {
    return (a.userId || activeUserId) === (b.userId || activeUserId);
  }
  return true;
}

/**
 * Builds the hierarchical breadcrumb trail for the current page,
 * reflecting the user's real parent context when viewing another account
 * (e.g., Dashboard > Student Ledger > Jane Doe vs Dashboard > Student Directory > Jane Doe).
 */
export function buildBreadcrumbs(params: {
  currentEntry: NavEntry;
  previousEntry: NavEntry | null;
  activeUser: User;
  users: User[];
  siteSettings: SiteSettings;
}): BreadcrumbItem[] {
  const { currentEntry, previousEntry, activeUser, users, siteSettings } = params;
  const assetManagementEnabled = siteSettings.assetManagementEnabled !== false;
  const homeEntry = getHomeEntry(activeUser, assetManagementEnabled, {
    calendarEnabled: siteSettings.calendarEnabled !== false,
    volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
    fundraisingEnabled: siteSettings.fundraisingEnabled !== false,
  });
  const homeLabel = getViewLabel(homeEntry, activeUser, users, siteSettings);

  // At home root
  if (isSameNavEntry(currentEntry, homeEntry, activeUser.id)) {
    return [{ label: homeLabel, isCurrent: true, isHome: true }];
  }

  const crumbs: BreadcrumbItem[] = [
    { label: homeLabel, target: homeEntry, isHome: true },
  ];

  // Admin inspecting another user's account: include the contextual parent section
  if (
    hasAnyAdminRole(activeUser) &&
    currentEntry.view === 'user' &&
    (currentEntry.userId || activeUser.id) !== activeUser.id
  ) {
    const defaultParent = canManageFinances(activeUser) ? 'directory' : 'assets';
    const contextualParentView =
      previousEntry &&
      (previousEntry.view === 'ledger' ||
        previousEntry.view === 'adminFunctions' ||
        previousEntry.view === 'directory' ||
        previousEntry.view === 'assets' ||
        previousEntry.view === 'musicLibrary')
        ? previousEntry.view
        : defaultParent;

    const parentEntry: NavEntry = { view: contextualParentView, userId: null };
    if (!isSameNavEntry(parentEntry, homeEntry, activeUser.id)) {
      crumbs.push({
        label: getViewLabel(parentEntry, activeUser, users, siteSettings),
        target: parentEntry,
      });
    }
  }

  crumbs.push({
    label: getViewLabel(currentEntry, activeUser, users, siteSettings),
    isCurrent: true,
  });

  return crumbs;
}

interface PageBreadcrumbsProps {
  currentEntry: NavEntry;
  previousEntry: NavEntry | null;
  activeUser: User;
  users: User[];
  siteSettings: SiteSettings;
  onBack: () => void;
  onNavigateCrumb: (target: NavEntry) => void;
}

export const PageBreadcrumbs: React.FC<PageBreadcrumbsProps> = ({
  currentEntry,
  previousEntry,
  activeUser,
  users,
  siteSettings,
  onBack,
  onNavigateCrumb,
}) => {
  const assetManagementEnabled = siteSettings.assetManagementEnabled !== false;
  const homeEntry = getHomeEntry(activeUser, assetManagementEnabled, {
    calendarEnabled: siteSettings.calendarEnabled !== false,
    volunteerSignupsEnabled: siteSettings.volunteerSignupsEnabled !== false,
    fundraisingEnabled: siteSettings.fundraisingEnabled !== false,
  });
  const isAtHome = isSameNavEntry(currentEntry, homeEntry, activeUser.id);
  const canGoBack = Boolean(previousEntry) || !isAtHome;

  const backTarget = previousEntry || (!isAtHome ? homeEntry : null);
  const backDestinationLabel = backTarget
    ? getViewLabel(backTarget, activeUser, users, siteSettings)
    : '';

  const crumbs = buildBreadcrumbs({
    currentEntry,
    previousEntry,
    activeUser,
    users,
    siteSettings,
  });

  return (
    <div className="flex items-center gap-3 pb-4 mb-5 border-b border-slate-200/80 min-h-[45px]">
      {canGoBack && (
        <>
          <button
            type="button"
            onClick={onBack}
            title={`Back to ${backDestinationLabel} (Alt+←)`}
            aria-label={`Back to ${backDestinationLabel}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors shrink-0 bg-white/90 hover:bg-slate-100 text-slate-700 hover:text-slate-900 border-slate-200 shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Back</span>
          </button>

          <div className="h-4 w-px bg-slate-200 shrink-0" aria-hidden="true" />
        </>
      )}

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center flex-wrap gap-1.5 text-xs">
          {crumbs.map((crumb, index) => (
            <li key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5 min-w-0">
              {index > 0 && (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              )}
              {crumb.isCurrent || !crumb.target ? (
                <span
                  aria-current="page"
                  className="inline-flex items-center gap-1.5 font-semibold text-slate-800 max-w-[200px] sm:max-w-[280px] truncate"
                  title={crumb.label}
                >
                  {crumb.isHome && <Home className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
                  <span className="truncate">{crumb.label}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigateCrumb(crumb.target!)}
                  className="inline-flex items-center gap-1.5 text-slate-500 hover:text-blue-600 font-medium transition-colors cursor-pointer max-w-[180px] sm:max-w-[240px] truncate"
                  title={crumb.label}
                >
                  {crumb.isHome && <Home className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{crumb.label}</span>
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
};
