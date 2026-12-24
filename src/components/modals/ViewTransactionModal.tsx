import React from 'react';
import { Info, X, ExternalLink, Edit3, User as UserIcon } from 'lucide-react';
import { Transaction, User, SiteSettings } from '../../types/ledger';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import {
  formatFiscalYearLabel,
  getEffectiveFiscalYear,
  getFiscalYearStartYearForDate,
} from '../../utils/fiscalYear';

interface ViewTransactionModalProps {
  transaction?: Transaction | null;
  users: User[];
  siteSettings?: SiteSettings;
  onClose: () => void;
  onEdit?: (txId: string) => void;
}

export const ViewTransactionModal: React.FC<ViewTransactionModalProps> = ({
  transaction,
  users,
  siteSettings,
  onClose,
  onEdit,
}) => {
  if (!transaction) return null;

  const isMaster = transaction.userId === 'system_master_account';
  const user = users.find(u => u.id === transaction.userId);
  let student = user?.students?.find(s => s.id === transaction.studentId);
  if (!student && transaction.studentId) {
    for (const u of users) {
      const s = u.students?.find(st => st.id === transaction.studentId);
      if (s) {
        student = s;
        break;
      }
    }
  }
  if (!student && isMaster && transaction.originalTxId) {
    for (const u of users) {
      const s = u.students?.find(st => st.name === transaction.entity);
      if (s) {
        student = s;
        break;
      }
    }
  }

  let displayDescription = transaction.description;
  if (isMaster && student) {
    for (const u of users) {
      if (u.name && displayDescription.includes(`from ${u.name}`) && u.name !== student.name) {
        displayDescription = displayDescription.replace(`from ${u.name}`, `from ${student.name}`);
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
          <h3 className="font-bold text-slate-800 text-base flex items-center gap-2">
            <Info className="w-5 h-5 text-blue-600" />
            <span>Transaction Details</span>
          </h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-full p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Transaction ID
              </span>
              <span className="font-mono text-slate-700 bg-slate-50 px-2 py-1 rounded select-all border border-slate-200">
                {transaction.id}
              </span>
            </div>

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Date & Time
              </span>
              <span className="text-slate-800 font-semibold">
                {formatDateTime(transaction.date)}
              </span>
            </div>

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Account
              </span>
              <span className="text-slate-800 font-semibold">
                {isMaster ? (siteSettings?.masterAccountName || 'Master Revenue Ledger') : user?.name || 'Unknown User'}
              </span>
            </div>

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                {isMaster ? 'From / To' : 'Applied Student'}
              </span>
              <span className="text-slate-800 font-semibold flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5 text-blue-500" />
                {student?.name || (isMaster ? transaction.entity || 'General Entry' : 'Specific Student')}
              </span>
            </div>

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Type
              </span>
              <span
                className={`inline-block px-2.5 py-1 rounded-md font-bold text-[11px] ${
                  transaction.type === 'credit'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {transaction.type === 'credit' ? 'CREDIT (INFLOW)' : 'DEBIT (CHARGE)'}
              </span>
            </div>

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Amount
              </span>
              <span
                className={`font-extrabold text-base ${
                  transaction.type === 'credit' ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {transaction.type === 'credit' ? '+' : '-'}
                {formatCurrency(transaction.amount)}
              </span>
            </div>

            {transaction.category && (
              <div>
                <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                  Category
                </span>
                <span className="text-slate-700 bg-slate-50 px-2 py-1 rounded border border-slate-200 font-medium">
                  {transaction.category}
                </span>
              </div>
            )}

            {transaction.type === 'credit' && transaction.paymentType && (
              <div>
                <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                  Payment Type
                </span>
                <span
                  className={`inline-block px-2.5 py-1 rounded-md font-semibold text-[11px] border ${
                    transaction.paymentType === 'Cash'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : transaction.paymentType === 'Check'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200'
                  }`}
                >
                  {transaction.paymentType}
                </span>
              </div>
            )}

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Fiscal Year
              </span>
              {(() => {
                const fyStart = siteSettings?.fiscalYearStart || '07-01';
                const effectiveFy = getEffectiveFiscalYear(transaction, fyStart);
                const dateFy = getFiscalYearStartYearForDate(transaction.date, fyStart);
                const isManual = transaction.fiscalYear !== undefined && transaction.fiscalYear !== null && effectiveFy !== dateFy;
                return (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-slate-800 font-semibold">
                      {formatFiscalYearLabel(effectiveFy, fyStart)}
                    </span>
                    {isManual && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
                        Manual Override
                      </span>
                    )}
                  </div>
                );
              })()}
            </div>

            <div>
              <span className="block text-slate-400 font-semibold uppercase tracking-wider mb-1">
                Last Modified By
              </span>
              <span className="text-slate-700 font-medium">
                {transaction.lastModifiedBy || transaction.createdBy || 'System'}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <span className="block text-slate-400 font-semibold uppercase tracking-wider text-xs mb-1">
              Description
            </span>
            <p className="text-slate-800 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs leading-relaxed">
              {displayDescription}
            </p>
          </div>

          {(transaction.entity?.startsWith('Square Ref:') || transaction.createdBy === 'Square Payments API') && (
            <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px] uppercase">
                  Square Online Payment
                </span>
                <span className="text-emerald-950 font-mono text-[11px] font-semibold">
                  {transaction.entity || 'Processed via Square API'}
                </span>
              </div>
              <span className="text-[10px] text-emerald-700 font-medium">Verified Gateway</span>
            </div>
          )}

          {transaction.receiptFile && (
            <div className="pt-3 border-t border-slate-100">
              <span className="block text-slate-400 font-semibold uppercase tracking-wider text-xs mb-2">
                Attached Receipt / Document
              </span>
              <div className="relative group rounded-xl border border-slate-200 overflow-hidden bg-slate-50 p-2 text-center">
                <a
                  href={transaction.receiptFile}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-semibold p-2"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Open Full Attachment</span>
                </a>
                {transaction.receiptFile.match(/\.(jpg|jpeg|png|webp)$/i) && (
                  <img
                    src={transaction.receiptFile}
                    alt="Receipt"
                    className="max-h-60 mx-auto rounded-lg object-contain shadow-sm"
                  />
                )}
              </div>
            </div>
          )}

          {onEdit && (
            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(transaction.id);
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit Transaction</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
