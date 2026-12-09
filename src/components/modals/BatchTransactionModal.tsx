import React, { useState, useMemo } from 'react';
import { Layers, X, AlertCircle } from 'lucide-react';
import { User, SiteSettings, Transaction } from '../../types/ledger';
import { MultiSearchableSelect } from '../SearchableSelect';
import { formatCurrency } from '../../utils/formatters';
import {
  formatFiscalYearLabel,
  getCurrentFiscalYearStartYear,
  getFiscalYearOptions,
} from '../../utils/fiscalYear';

interface BatchTransactionModalProps {
  isOpen: boolean;
  initialType?: 'credit' | 'debit';
  initialUserIds?: string[];
  initialTargets?: string[];
  users: User[];
  transactions?: Transaction[];
  siteSettings?: SiteSettings;
  onClose: () => void;
  onSubmit: (data: {
    targets: Array<{ userId: string; studentId?: string | null }>;
    type: 'credit' | 'debit';
    amount: number;
    fiscalYear?: number | null;
    description: string;
    category?: string;
  }) => Promise<void>;
}

export const BatchTransactionModal: React.FC<BatchTransactionModalProps> = ({
  isOpen,
  initialType = 'debit',
  initialUserIds = [],
  initialTargets,
  users,
  transactions = [],
  siteSettings,
  onClose,
  onSubmit,
}) => {
  const isMirroringActive = Boolean(siteSettings?.masterAccountEnabled && siteSettings?.masterAccountMirroring !== false);
  const [type, setType] = useState<'credit' | 'debit'>(initialType);
  const [selectedTargets, setSelectedTargets] = useState<string[]>(() => {
    if (initialTargets && initialTargets.length > 0) {
      return initialTargets.filter(target => {
        const [uid, sid] = target.split('|');
        const u = users.find(user => user.id === uid);
        const st = u?.students?.find(s => s.id === sid);
        return Boolean(st && !st.isInactive);
      });
    }
    // If user IDs were passed in, select all their active student targets
    return initialUserIds.flatMap(uid => {
      const u = users.find(user => user.id === uid);
      if (u && u.students?.length > 0) {
        return u.students.filter(s => !s.isInactive).map(s => `${u.id}|${s.id}`);
      }
      return [];
    });
  });
  const fiscalYearStart = siteSettings?.fiscalYearStart || '07-01';
  const dateDefaultFy = useMemo(
    () => getCurrentFiscalYearStartYear(fiscalYearStart),
    [fiscalYearStart]
  );
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number>(dateDefaultFy);
  const fiscalYearOptions = useMemo(
    () =>
      getFiscalYearOptions({
        fiscalYearStart,
        dateDefaultFy,
        selectedFy: selectedFiscalYear,
        existingTransactions: transactions,
      }),
    [fiscalYearStart, dateDefaultFy, selectedFiscalYear, transactions]
  );
  const isFyOverridden = selectedFiscalYear !== dateDefaultFy;

  const [amount, setAmount] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [category, setCategory] = useState<string>('Payment');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Available options: Only map to registered students
  const targetOptions = users
    .filter(u => u.id !== 'system_master_account')
    .flatMap(u => {
      if (u.students && u.students.length > 0) {
        return u.students
          .filter(s => !s.isInactive)
          .map(s => ({
            value: `${u.id}|${s.id}`,
            label: s.name,
            dropdownLabel: `${s.name} (Parent: ${u.name})`,
            searchString: `${s.name} ${u.name} ${u.email || ''}`,
          }));
      }
      return [];
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const numAmount = parseFloat(amount) || 0;
  const totalAmount = numAmount * selectedTargets.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    if (selectedTargets.length === 0 || numAmount <= 0) {
      setErrorMessage('Please select at least one student recipient and specify a valid amount.');
      return;
    }

    setSubmitting(true);
    try {
      const targets = selectedTargets.map(val => {
        const [userId, studentId] = val.split('|');
        return { userId, studentId: studentId || null };
      });

      for (const t of targets) {
        if (!t.studentId) {
          setErrorMessage('All transactions must be applied to a Student, not a General Family Account.');
          setSubmitting(false);
          return;
        }
      }

      await onSubmit({
        targets,
        type,
        amount: numAmount,
        fiscalYear: selectedFiscalYear === dateDefaultFy ? null : selectedFiscalYear,
        description,
        category: type === 'credit' ? category : undefined,
      });
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to submit batch transactions.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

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
            <Layers className="w-5 h-5 text-purple-600" />
            <span>Batch {type === 'credit' ? 'Credit' : 'Debit'} Application</span>
          </h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-full p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {errorMessage && (
            <div className="p-3 bg-rose-50 text-rose-700 text-xs rounded-xl border border-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Student Recipients ({selectedTargets.length} selected)
            </label>
            <MultiSearchableSelect
              options={targetOptions}
              values={selectedTargets}
              onChange={vals => {
                setSelectedTargets(vals);
                setErrorMessage('');
              }}
              placeholder="Search students or parent accounts..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={type}
                onChange={e => setType(e.target.value as 'credit' | 'debit')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white font-medium"
              >
                <option value="debit">Debit (Charge Fee)</option>
                <option value="credit">Credit (Apply Payment/Discount)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Amount per Account ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none font-bold text-slate-900"
              />
            </div>
          </div>

          {type === 'credit' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <div className="flex gap-4 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="batchCat"
                    value="Payment"
                    checked={category === 'Payment'}
                    onChange={() => setCategory('Payment')}
                    className="text-purple-600"
                  />
                  <span className="font-semibold text-slate-700">
                    {isMirroringActive ? 'Payment (Mirrored)' : 'Payment'}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="batchCat"
                    value="Discount"
                    checked={category === 'Discount'}
                    onChange={() => setCategory('Discount')}
                    className="text-purple-600"
                  />
                  <span className="font-semibold text-slate-700">Discount / Grant</span>
                </label>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Fiscal Year</label>
              {isFyOverridden && (
                <button
                  type="button"
                  onClick={() => setSelectedFiscalYear(dateDefaultFy)}
                  className="text-[10px] font-semibold text-purple-600 hover:text-purple-700 cursor-pointer"
                >
                  Reset to default
                </button>
              )}
            </div>
            <select
              value={selectedFiscalYear}
              onChange={e => setSelectedFiscalYear(Number(e.target.value))}
              aria-label="Apply Batch to Fiscal Year"
              className={`w-full px-3 py-2 rounded-xl border text-xs outline-none bg-white font-medium ${
                isFyOverridden
                  ? 'border-purple-300 bg-purple-50/40 text-purple-900'
                  : 'border-slate-200 text-slate-800'
              }`}
            >
              {fiscalYearOptions.map(opt => (
                <option key={opt.year} value={opt.year}>
                  {opt.label}
                </option>
              ))}
            </select>
            {isFyOverridden && (
              <p className="text-[11px] text-purple-700 mt-1">
                Manually applied to {formatFiscalYearLabel(selectedFiscalYear, fiscalYearStart)} instead of {formatFiscalYearLabel(dateDefaultFy, fiscalYearStart)}.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
            <input
              type="text"
              required
              placeholder="e.g. Spring Semester Registration Fee"
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
            />
          </div>

          {/* Dynamic Summary */}
          {selectedTargets.length > 0 && numAmount > 0 && (
            <div className="p-3.5 bg-purple-50 rounded-xl border border-purple-100 flex justify-between items-center text-xs text-purple-900">
              <span className="font-medium">
                {selectedTargets.length} account{selectedTargets.length > 1 ? 's' : ''} × {formatCurrency(numAmount)}
                {isFyOverridden && ` • ${formatFiscalYearLabel(selectedFiscalYear, fiscalYearStart)}`}
              </span>
              <span className="font-bold text-sm text-purple-700">
                Total: {formatCurrency(totalAmount)}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2"
          >
            {submitting ? 'Processing Batch...' : 'Process Batch Transaction'}
          </button>
        </form>
      </div>
    </div>
  );
};
