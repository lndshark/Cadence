import type { AdminRole, User } from '../types/ledger';

export const VALID_ADMIN_ROLES: readonly AdminRole[] = ['full', 'financial', 'asset'] as const;

export interface AdminRoleDefinition {
  role: AdminRole;
  label: string;
  shortLabel: string;
  description: string;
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
      'Unrestricted access to all financial tools, asset management, system settings, backups, and role assignment.',
    capabilities: [
      'Assign & revoke administrator roles',
      'Full financial ledger, reporting & closeout access',
      'Full asset catalog, custody & reminder access',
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
    capabilities: [
      'Add, edit, categorize & retire inventory assets',
      'Check assets out to and back in from students',
      'View custody & student possession history',
      'Send asset return reminders & edit asset template',
    ],
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-500',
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
      if (item === 'full' || item === 'financial' || item === 'asset') {
        validSet.add(item);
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

export function getAdminRoles(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): AdminRole[] {
  if (!user) return [];
  return normalizeAdminRoles(user.adminRoles, user.isAdmin);
}

export function isFullAdmin(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): boolean {
  return getAdminRoles(user).includes('full');
}

export function canManageRoles(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): boolean {
  return isFullAdmin(user);
}

export function canManageSettings(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): boolean {
  return isFullAdmin(user);
}

export function canManageFinances(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('financial');
}

export function canManageAssets(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): boolean {
  const roles = getAdminRoles(user);
  return roles.includes('full') || roles.includes('asset');
}

export function hasAnyAdminRole(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): boolean {
  return getAdminRoles(user).length > 0;
}

export function getPrimaryRoleLabel(
  user?: Pick<User, 'isAdmin' | 'adminRoles'> | null
): string {
  const roles = getAdminRoles(user);
  if (roles.includes('full')) return 'Full Admin';
  if (roles.includes('financial') && roles.includes('asset')) return 'Financial & Asset Admin';
  if (roles.includes('financial')) return 'Financial Admin';
  if (roles.includes('asset')) return 'Asset Admin';
  return 'Student Account';
}
