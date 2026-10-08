import React, { useState } from 'react';
import { Layers, X } from 'lucide-react';
import { User } from '../../types/ledger';
import { formatCurrency } from '../../utils/formatters';

interface AssessFeesModalProps {
  isOpen: boolean;
  users: User[];
  onClose: () => void;
  onSubmit: (data: {
    targetLevel: string;
    amount: number;
    description: string;
    date: string;
  }) => Promise<void>;
}

export const AssessFeesModal: React.FC<AssessFeesModalProps> = ({
  isOpen,
  users,
  onClose,
  onSubmit,
}) => {
  const [targetLevel, setTargetLevel] = useState<string>('Both');
  const [amount, setAmount] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [date, setDate] = useState<string>(() => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 16);
  });
  const [submitting, setSubmitting] = useState(false);

  // Compute matching student count
  const matchingStudentsCount = users
    .filter(u => u.id !== 'system_master_account')
    .flatMap(u => u.students || [])
    .filter(s => targetLevel === 'Both' || s.schoolLevel === targetLevel).length;

  const numAmount = parseFloat(amount) || 0;
  const totalCharge = numAmount * matchingStudentsCount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount <= 0) return;

    setSubmitting(true);
    try {
      await onSubmit({
        targetLevel,
        amount: numAmount,
        description,
        date,
      });
      onClose();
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
            <span>Global Fee Assessment</span>
          </h3>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-full p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <div className="p-3 bg-purple-50 rounded-xl border border-purple-100 text-xs text-purple-900">
            Debits every student matching the selected level and posts individual ledger records.
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Target Cohort Level
            </label>
            <select
              value={targetLevel}
              onChange={e => setTargetLevel(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white font-medium"
            >
              <option value="Both">All Enrolled Students (High School & Middle School)</option>
              <option value="High School">High School Students Only</option>
              <option value="Middle School">Middle School Students Only</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Assessment Fee Amount ($ per student)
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

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Assessment Date & Time
            </label>
            <input
              type="datetime-local"
              required
              value={date}
              onChange={e => setDate(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
            <input
              type="text"
              required
              placeholder="e.g. 2026 Annual Technology & Activity Assessment"
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
            />
          </div>

          {/* Impact preview */}
          {matchingStudentsCount > 0 && numAmount > 0 && (
            <div className="p-3.5 bg-purple-50 rounded-xl border border-purple-100 flex justify-between items-center text-xs text-purple-900">
              <span className="font-medium">
                {matchingStudentsCount} student{matchingStudentsCount > 1 ? 's' : ''} × {formatCurrency(numAmount)}
              </span>
              <span className="font-bold text-sm text-purple-700">
                Total Assessment: {formatCurrency(totalCharge)}
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || matchingStudentsCount === 0}
            className="w-full py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors shadow-sm mt-2"
          >
            {submitting ? 'Applying Assessment...' : `Assess Fees to ${matchingStudentsCount} Students`}
          </button>
        </form>
      </div>
    </div>
  );
};
