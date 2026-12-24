import React from 'react';
import {
  Shield,
  DollarSign,
  Package,
  Calendar,
  UserCheck,
  TrendingUp,
  FolderOpen,
  Check,
} from 'lucide-react';
import type { AdminRole } from '../types/ledger';
import { ADMIN_ROLE_DEFINITIONS, SCOPED_ADMIN_ROLES } from '../utils/permissions';

interface AdminRoleSelectorProps {
  roles: AdminRole[];
  onChange: (nextRoles: AdminRole[]) => void;
  disabled?: boolean;
  disableFullUncheck?: boolean;
  compact?: boolean;
}

type ScopedRole = Exclude<AdminRole, 'full'>;

const SCOPED_ROLE_STYLES: Record<
  ScopedRole,
  {
    activeCard: string;
    fullIncludedCard: string;
    activeCheck: string;
    fullIncludedCheck: string;
    iconClass: string;
    includedText: string;
  }
> = {
  financial: {
    activeCard: 'bg-emerald-50/80 border-emerald-300 ring-1 ring-emerald-300/60',
    fullIncludedCard: 'bg-emerald-50/40 border-emerald-200/80',
    activeCheck: 'bg-emerald-600 border-emerald-600 text-white',
    fullIncludedCheck: 'bg-emerald-500/70 border-emerald-500/70 text-white',
    iconClass: 'text-emerald-600',
    includedText: 'text-emerald-700',
  },
  asset: {
    activeCard: 'bg-indigo-50/80 border-indigo-300 ring-1 ring-indigo-300/60',
    fullIncludedCard: 'bg-indigo-50/40 border-indigo-200/80',
    activeCheck: 'bg-indigo-600 border-indigo-600 text-white',
    fullIncludedCheck: 'bg-indigo-500/70 border-indigo-500/70 text-white',
    iconClass: 'text-indigo-600',
    includedText: 'text-indigo-700',
  },
  event: {
    activeCard: 'bg-violet-50/80 border-violet-300 ring-1 ring-violet-300/60',
    fullIncludedCard: 'bg-violet-50/40 border-violet-200/80',
    activeCheck: 'bg-violet-600 border-violet-600 text-white',
    fullIncludedCheck: 'bg-violet-500/70 border-violet-500/70 text-white',
    iconClass: 'text-violet-600',
    includedText: 'text-violet-700',
  },
  volunteer: {
    activeCard: 'bg-teal-50/80 border-teal-300 ring-1 ring-teal-300/60',
    fullIncludedCard: 'bg-teal-50/40 border-teal-200/80',
    activeCheck: 'bg-teal-600 border-teal-600 text-white',
    fullIncludedCheck: 'bg-teal-500/70 border-teal-500/70 text-white',
    iconClass: 'text-teal-600',
    includedText: 'text-teal-700',
  },
  fundraising: {
    activeCard: 'bg-rose-50/80 border-rose-300 ring-1 ring-rose-300/60',
    fullIncludedCard: 'bg-rose-50/40 border-rose-200/80',
    activeCheck: 'bg-rose-600 border-rose-600 text-white',
    fullIncludedCheck: 'bg-rose-500/70 border-rose-500/70 text-white',
    iconClass: 'text-rose-600',
    includedText: 'text-rose-700',
  },
  document: {
    activeCard: 'bg-sky-50/80 border-sky-300 ring-1 ring-sky-300/60',
    fullIncludedCard: 'bg-sky-50/40 border-sky-200/80',
    activeCheck: 'bg-sky-600 border-sky-600 text-white',
    fullIncludedCheck: 'bg-sky-500/70 border-sky-500/70 text-white',
    iconClass: 'text-sky-600',
    includedText: 'text-sky-700',
  },
};

function renderRoleIcon(role: AdminRole, className: string) {
  switch (role) {
    case 'full':
      return <Shield className={className} />;
    case 'financial':
      return <DollarSign className={className} />;
    case 'asset':
      return <Package className={className} />;
    case 'event':
      return <Calendar className={className} />;
    case 'volunteer':
      return <UserCheck className={className} />;
    case 'fundraising':
      return <TrendingUp className={className} />;
    case 'document':
      return <FolderOpen className={className} />;
  }
}

export const AdminRoleSelector: React.FC<AdminRoleSelectorProps> = ({
  roles,
  onChange,
  disabled = false,
  disableFullUncheck = false,
  compact = false,
}) => {
  const hasFull = roles.includes('full');

  const toggleFull = () => {
    if (disabled) return;
    if (hasFull) {
      if (disableFullUncheck) return;
      onChange([]);
    } else {
      onChange(['full']);
    }
  };

  const toggleScoped = (role: ScopedRole) => {
    if (disabled) return;
    if (hasFull) {
      // Switching from Full Admin down to scoped roles: keep all other scoped roles active
      if (disableFullUncheck) return;
      onChange(SCOPED_ADMIN_ROLES.filter(r => r !== role));
      return;
    }

    const next = new Set<AdminRole>(roles.filter(r => r !== 'full'));
    if (next.has(role)) {
      next.delete(role);
    } else {
      next.add(role);
    }
    onChange(SCOPED_ADMIN_ROLES.filter(r => next.has(r)));
  };

  return (
    <div className="space-y-2">
      {/* Full Admin */}
      <button
        type="button"
        disabled={disabled || (hasFull && disableFullUncheck)}
        onClick={toggleFull}
        className={`w-full text-left rounded-xl border transition-all flex items-start gap-3 ${
          compact ? 'p-2.5' : 'p-3'
        } ${
          hasFull
            ? 'bg-amber-50/80 border-amber-300 ring-1 ring-amber-300/60'
            : 'bg-white border-slate-200 hover:bg-slate-50'
        } ${
          disabled || (hasFull && disableFullUncheck)
            ? 'opacity-65 cursor-not-allowed'
            : 'cursor-pointer'
        }`}
      >
        <div
          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
            hasFull
              ? 'bg-amber-600 border-amber-600 text-white'
              : 'bg-white border-slate-300'
          }`}
        >
          {hasFull && <Check className="w-3 h-3 stroke-[3]" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Shield className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="text-xs font-bold text-slate-800">
              {ADMIN_ROLE_DEFINITIONS.full.label}
            </span>
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
              All Access + Role Assignment
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
            {ADMIN_ROLE_DEFINITIONS.full.description}
          </p>
          {hasFull && disableFullUncheck && (
            <p className="text-[10px] text-amber-700 font-semibold mt-1">
              Protected: At least one Full Admin must remain in the system.
            </p>
          )}
        </div>
      </button>

      {/* Scoped Roles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {SCOPED_ADMIN_ROLES.map(role => {
          const def = ADMIN_ROLE_DEFINITIONS[role];
          const styles = SCOPED_ROLE_STYLES[role];
          const isChecked = hasFull || roles.includes(role);
          const isLocked = disabled || (hasFull && disableFullUncheck);

          return (
            <button
              key={role}
              type="button"
              disabled={isLocked}
              onClick={() => toggleScoped(role)}
              className={`text-left rounded-xl border transition-all flex items-start gap-2.5 ${
                compact ? 'p-2.5' : 'p-3'
              } ${
                isChecked
                  ? hasFull
                    ? styles.fullIncludedCard
                    : styles.activeCard
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              } ${isLocked ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <div
                className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
                  isChecked
                    ? hasFull
                      ? styles.fullIncludedCheck
                      : styles.activeCheck
                    : 'bg-white border-slate-300'
                }`}
              >
                {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  {renderRoleIcon(role, `w-3.5 h-3.5 shrink-0 ${styles.iconClass}`)}
                  <span className="text-xs font-bold text-slate-800">{def.label}</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  {def.compactSummary}
                </p>
                {hasFull && (
                  <span className={`inline-block text-[10px] font-medium mt-1 ${styles.includedText}`}>
                    Included with Full Admin
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {roles.length === 0 && (
        <p className="text-[11px] text-slate-500 px-1">
          No admin roles selected — this account will have standard user permissions.
        </p>
      )}
    </div>
  );
};

interface AdminRoleBadgesProps {
  roles: AdminRole[];
  size?: 'xs' | 'sm';
}

export const AdminRoleBadges: React.FC<AdminRoleBadgesProps> = ({ roles, size = 'xs' }) => {
  const paddingClass = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-2xs';

  if (roles.length === 0) {
    return (
      <span
        className={`inline-flex items-center rounded-lg font-medium bg-slate-100 text-slate-600 border border-slate-200 ${paddingClass}`}
      >
        Standard User
      </span>
    );
  }

  return (
    <div className="inline-flex items-center flex-wrap gap-1">
      {roles.map(role => {
        const def = ADMIN_ROLE_DEFINITIONS[role];
        if (!def) return null;
        return (
          <span
            key={role}
            className={`inline-flex items-center gap-1 rounded-lg font-bold border ${def.badgeClass} ${paddingClass}`}
          >
            {renderRoleIcon(role, 'w-3 h-3 shrink-0')}
            <span>{def.label}</span>
          </span>
        );
      })}
    </div>
  );
};
