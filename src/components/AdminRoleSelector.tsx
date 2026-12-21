import React from 'react';
import { Shield, DollarSign, Package, Check } from 'lucide-react';
import type { AdminRole } from '../types/ledger';
import { ADMIN_ROLE_DEFINITIONS } from '../utils/permissions';

interface AdminRoleSelectorProps {
  roles: AdminRole[];
  onChange: (nextRoles: AdminRole[]) => void;
  disabled?: boolean;
  disableFullUncheck?: boolean;
  compact?: boolean;
}

export const AdminRoleSelector: React.FC<AdminRoleSelectorProps> = ({
  roles,
  onChange,
  disabled = false,
  disableFullUncheck = false,
  compact = false,
}) => {
  const hasFull = roles.includes('full');
  const hasFinancial = hasFull || roles.includes('financial');
  const hasAsset = hasFull || roles.includes('asset');

  const toggleFull = () => {
    if (disabled) return;
    if (hasFull) {
      if (disableFullUncheck) return;
      onChange([]);
    } else {
      onChange(['full']);
    }
  };

  const toggleScoped = (role: 'financial' | 'asset') => {
    if (disabled) return;
    if (hasFull) {
      // Switching from Full Admin down to scoped roles
      if (disableFullUncheck) return;
      // Keep the other scoped role so unchecking one leaves the other active
      const other: 'financial' | 'asset' = role === 'financial' ? 'asset' : 'financial';
      onChange([other]);
      return;
    }

    const next = new Set<AdminRole>(roles.filter(r => r !== 'full'));
    if (next.has(role)) {
      next.delete(role);
    } else {
      next.add(role);
    }
    const ordered: AdminRole[] = [];
    if (next.has('financial')) ordered.push('financial');
    if (next.has('asset')) ordered.push('asset');
    onChange(ordered);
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
        {/* Financial Admin */}
        <button
          type="button"
          disabled={disabled || (hasFull && disableFullUncheck)}
          onClick={() => toggleScoped('financial')}
          className={`text-left rounded-xl border transition-all flex items-start gap-2.5 ${
            compact ? 'p-2.5' : 'p-3'
          } ${
            hasFinancial
              ? hasFull
                ? 'bg-emerald-50/40 border-emerald-200/80'
                : 'bg-emerald-50/80 border-emerald-300 ring-1 ring-emerald-300/60'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          } ${
            disabled || (hasFull && disableFullUncheck)
              ? 'opacity-65 cursor-not-allowed'
              : 'cursor-pointer'
          }`}
        >
          <div
            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
              hasFinancial
                ? hasFull
                  ? 'bg-emerald-500/70 border-emerald-500/70 text-white'
                  : 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-white border-slate-300'
            }`}
          >
            {hasFinancial && <Check className="w-3 h-3 stroke-[3]" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="text-xs font-bold text-slate-800">
                {ADMIN_ROLE_DEFINITIONS.financial.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
              Ledgers, transactions, fees, reports, student directory & balance reminders.
            </p>
            {hasFull && (
              <span className="inline-block text-[10px] font-medium text-emerald-700 mt-1">
                Included with Full Admin
              </span>
            )}
          </div>
        </button>

        {/* Asset Admin */}
        <button
          type="button"
          disabled={disabled || (hasFull && disableFullUncheck)}
          onClick={() => toggleScoped('asset')}
          className={`text-left rounded-xl border transition-all flex items-start gap-2.5 ${
            compact ? 'p-2.5' : 'p-3'
          } ${
            hasAsset
              ? hasFull
                ? 'bg-indigo-50/40 border-indigo-200/80'
                : 'bg-indigo-50/80 border-indigo-300 ring-1 ring-indigo-300/60'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          } ${
            disabled || (hasFull && disableFullUncheck)
              ? 'opacity-65 cursor-not-allowed'
              : 'cursor-pointer'
          }`}
        >
          <div
            className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
              hasAsset
                ? hasFull
                  ? 'bg-indigo-500/70 border-indigo-500/70 text-white'
                  : 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-white border-slate-300'
            }`}
          >
            {hasAsset && <Check className="w-3 h-3 stroke-[3]" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="text-xs font-bold text-slate-800">
                {ADMIN_ROLE_DEFINITIONS.asset.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
              Instruments, equipment, check-in/out custody, history & return reminders.
            </p>
            {hasFull && (
              <span className="inline-block text-[10px] font-medium text-indigo-700 mt-1">
                Included with Full Admin
              </span>
            )}
          </div>
        </button>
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
        return (
          <span
            key={role}
            className={`inline-flex items-center gap-1 rounded-lg font-bold border ${def.badgeClass} ${paddingClass}`}
          >
            {role === 'full' && <Shield className="w-3 h-3 shrink-0" />}
            {role === 'financial' && <DollarSign className="w-3 h-3 shrink-0" />}
            {role === 'asset' && <Package className="w-3 h-3 shrink-0" />}
            <span>{def.label}</span>
          </span>
        );
      })}
    </div>
  );
};
