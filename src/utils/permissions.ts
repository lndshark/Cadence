import type { AdminRole } from '../types/ledger';

export const VALID_ADMIN_ROLES: readonly AdminRole[] = [
  'full',
  'financial',
  'asset',
  'event',
  'volunteer',
  'fundraising',
  'document',
] as const;

export const SCOPED_ADMIN_ROLES: readonly Exclude<AdminRole, 'full'>[] = [
  'financial',
  'asset',
  'event',
  'volunteer',
  'fundraising',
  'document',
] as const;

export interface AdminRoleDefinition {
  role: AdminRole;
  label: string;
  shortLabel: string;
  description: string;
  compactSummary: string;
  capabilities: string[];
  badgeClass: string;
  dotClass: string;
}

export const ADMIN_ROLE_DEFINITIONS: Record<AdminRole, AdminRoleDefinition> = {
  full: {
    role: 'full',
    label: 'Full Admin',
    shortLabel: 'Full Admin',
    description:
      'Unrestricted access to finances, assets, events, volunteers, fundraising, documents, system settings, backups, and role assignment.',
    compactSummary: 'Unrestricted access to every module, settings, backups & role assignment.',
    capabilities: [
      'Assign & revoke administrator roles',
      'Full financial ledger, reporting & closeout access',
      'Full asset catalog, custody & reminder access',
      'Full events, volunteer management, fundraising & document library',
      'System settings, branding, SMTP, Square & backups',
    ],
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  financial: {
    role: 'financial',
    label: 'Financial Admin',
    shortLabel: 'Financial',
    description:
      'Manages student accounts, transactions, fee assessments, master ledger, financial reports, and family communications.',
    compactSummary: 'Ledgers, transactions, fees, reports, student directory & reminders.',
    capabilities: [
      'Student & Master Ledger transactions and imports',
      'Fee assessments, reconciliation & senior closeout',
      'Financial reports, categories & balance reminders',
      'Student directory, notes & account reviews',
    ],
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  asset: {
    role: 'asset',
    label: 'Asset Admin',
    shortLabel: 'Assets',
    description:
      'Manages instruments, equipment, music inventory, student check-in/check-out custody, possession history, and return reminders.',
    compactSummary: 'Instruments, equipment, QR tags, check-in/out custody & reminders.',
    capabilities: [
      'Add, edit, categorize & retire inventory assets',
      'Check assets out to and back in from students',
      'View custody & student possession history',
      'Send asset return reminders & edit asset template',
    ],
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-500',
  },
  event: {
    role: 'event',
    label: 'Event Manager',
    shortLabel: 'Events',
    description:
      'Creates, edits, and deletes calendar events, configures event schedules and locations, attaches library documents to events, and coordinates event volunteer shifts.',
    compactSummary: 'Create, edit & delete calendar events, schedules, locations & shifts.',
    capabilities: [
      'Create, edit & delete calendar events',
      'Set event dates, categories, locations & descriptions',
      'Configure volunteer shifts & view event volunteer rosters',
      'Attach & detach library documents on calendar events',
    ],
    badgeClass: 'bg-violet-100 text-violet-800 border-violet-200',
    dotClass: 'bg-violet-500',
  },
  volunteer: {
    role: 'volunteer',
    label: 'Volunteer Manager',
    shortLabel: 'Volunteers',
    description:
      'Manages volunteer opportunities, role shifts, volunteer instructions, contact lists, and signup rosters across calendar events.',
    compactSummary: 'Configure volunteer roles/shifts, view emails & manage signup rosters.',
    capabilities: [
      'Enable & configure volunteer roles, shifts & instructions on events',
      'View volunteer contact details & copy email rosters',
      'Remove or adjust volunteer signups on event shifts',
    ],
    badgeClass: 'bg-teal-100 text-teal-800 border-teal-200',
    dotClass: 'bg-teal-500',
  },
  fundraising: {
    role: 'fundraising',
    label: 'Fundraising Manager',
    shortLabel: 'Fundraising',
    description:
      'Creates and manages fundraising campaigns, sets goals and start/end dates synced to the calendar, updates raised progress, and attaches campaign documents.',
    compactSummary: 'Create & edit fundraisers, goals, calendar dates, progress & links.',
    capabilities: [
      'Create, edit & delete fundraising campaigns',
      'Update amounts raised & log campaign progress',
      'Sync fundraiser start & end dates to the Events Calendar',
      'Attach & detach library documents on fundraisers',
    ],
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
  },
  document: {
    role: 'document',
    label: 'Document Manager',
    shortLabel: 'Documents',
    description:
      'Uploads, organizes, edits, and deletes files and images in the Document Library and links them to calendar events and fundraisers.',
    compactSummary: 'Upload, edit, categorize & delete documents and link to events/fundraisers.',
    capabilities: [
      'Upload PDFs, office documents & images to the Document Library',
      'Edit document titles, categories & descriptions',
      'Delete documents & images from the library',
      'Attach & detach files on calendar events and fundraisers',
    ],
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
    dotClass: 'bg-sky-500',
  },
};

/**
 * Normalizes raw role values (array, JSON string, or legacy isAdmin boolean) into a clean,
 * deduplicated list of valid AdminRole values.
 * If 'full' is included, returns ['full'] because Full Admin encompasses all privileges.
 */
export function normalizeAdminRoles(
  rawRoles?: unknown,
  legacyIsAdmin?: boolean | number | null
): AdminRole[] {
  let parsed: unknown[] | null = null;

  if (Array.isArray(rawRoles)) {
    parsed = rawRoles;
  } else if (typeof rawRoles === 'string' && rawRoles.trim()) {
    try {
      const json = JSON.parse(rawRoles);
      if (Array.isArray(json)) {
        parsed = json;
      }
    } catch {
      parsed = rawRoles
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    }
  }

  if (parsed !== null) {
    const validSet = new Set<AdminRole>();
    for (const item of parsed) {
      if (typeof item === 'string' && (VALID_ADMIN_ROLES as readonly string[]).includes(item)) {
        validSet.add(item as AdminRole);
      }
    }
    if (validSet.has('full')) {
      return ['full'];
    }
    return VALID_ADMIN_ROLES.filter(r => r !== 'full' && validSet.has(r));
  }

  // Fallback for legacy records without explicit adminRoles array
  return legacyIsAdmin ? ['full'] : [];
}

type RoleBearer = {
  isAdmin?: boolean | null;
  adminRoles?: AdminRole[] | null;
};

export function getAdminRoles(user?: RoleBearer | null): AdminRole[] {
  if (!user) return [];
  return normalizeAdminRoles(user.adminRoles, user.isAdmin);
}

export function isFullAdmin(user?: RoleBearer | null): boolean {
  return getAdminRoles(user).includes('full');
}

export function canManageRoles(user?: RoleBearer | null): boolean {
  return isFullAdmin(user);
}

export function canManageSettings(user?: RoleBearer | null): boolean {
  return isFullAdmin(user);
}

export function canManageFinances(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('financial');
}

export function canManageAssets(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('asset');
}

export function canManageEvents(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('event');
}

export function canManageVolunteers(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('event') || roles.includes('volunteer');
}

export function canManageFundraising(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('fundraising');
}

export function canManageDocuments(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('document');
}

export function canManageEventAttachments(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('document') || roles.includes('event');
}

export function canManageFundraiserAttachments(user?: RoleBearer | null): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('document') || roles.includes('fundraising');
}

export function hasAnyAdminRole(user?: RoleBearer | null): boolean {
  return getAdminRoles(user).length > 0;
}

export function getPrimaryRoleLabel(user?: RoleBearer | null): string {
  const roles = getAdminRoles(user);
  if (roles.includes('full')) return 'Full Admin';
  if (roles.length === 0) return 'Student Account';
  if (roles.length === 1) {
    return ADMIN_ROLE_DEFINITIONS[roles[0]].label;
  }
  if (roles.length === 2) {
    return `${ADMIN_ROLE_DEFINITIONS[roles[0]].shortLabel} & ${ADMIN_ROLE_DEFINITIONS[roles[1]].shortLabel} Admin`;
  }
  return `${ADMIN_ROLE_DEFINITIONS[roles[0]].shortLabel} +${roles.length - 1} Roles`;
}
