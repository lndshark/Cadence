import React, { useState, useEffect } from 'react';
import { X, Flag, AlertCircle, Check, Users, Trash2 } from 'lucide-react';
import { User } from '../../types/ledger';

interface AccountReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: User | null;
  targetUserIds?: string[];
  targetUserNames?: string[];
  onSubmit: (data: {
    userIds: string[];
    needsReview: boolean;
    reason?: string;
  }) => Promise<void>;
}

const QUICK_REASONS = [
  'Financial / Balance review',
  'Payment verification needed',
  'Missing travel / activity waiver',
  'Contact info verification',
  'Follow-up phone call needed',
  'General audit / special review',
];

export const AccountReviewModal: React.FC<AccountReviewModalProps> = ({
  isOpen,
  onClose,
  user,
  targetUserIds = [],
  targetUserNames = [],
  onSubmit,
}) => {
  const isBatch = !user && targetUserIds.length > 0;
  const effectiveUserIds = isBatch ? targetUserIds : (user ? [user.id] : []);
  const initialReason = user?.reviewReason || '';
  const initialNeedsReview = user ? Boolean(user.needsReview) : true;

  const [needsReview, setNeedsReview] = useState(initialNeedsReview);
  const [reason, setReason] = useState(initialReason);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setNeedsReview(Boolean(user.needsReview));
      setReason(user.reviewReason || '');
    } else {
      setNeedsReview(true);
      setReason('');
    }
    setError(null);
  }, [user, isOpen]);

  if (!isOpen || effectiveUserIds.length === 0) return null;

  const handleSave = async (forceNeedsReview?: boolean) => {
    setError(null);
    setSubmitting(true);
    const targetStatus = forceNeedsReview !== undefined ? forceNeedsReview : needsReview;
    try {
      await onSubmit({
        userIds: effectiveUserIds,
        needsReview: targetStatus,
        reason: targetStatus ? (reason.trim() || 'Flagged for further review') : undefined,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to update review status');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100 animate-in fade-in zoom-in-95"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-amber-50/70">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shadow-2xs">
              <Flag className="w-5 h-5 fill-amber-500 text-amber-700" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-base">
                {isBatch ? 'Batch Review Tag' : 'Tag Account for Review'}
              </h3>
              <p className="text-xs text-slate-500">
                {isBatch
                  ? `${effectiveUserIds.length} accounts selected`
                  : user?.name}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 rounded-lg p-1.5 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Account Info Pill */}
          {!isBatch && user && (
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between text-xs">
              <div>
                <span className="font-bold text-slate-800 block">{user.name}</span>
                <span className="text-slate-500 text-[11px]">{user.email || 'No email associated'}</span>
                {user.students && user.students.length > 0 && (
                  <span className="text-slate-600 text-2xs block mt-0.5">
                    Student(s): {user.students.map(s => s.name).join(', ')}
                  </span>
                )}
              </div>
              <div>
                {user.needsReview ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-2xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                    <Flag className="w-3 h-3 fill-amber-500 text-amber-700" /> Under Review
                  </span>
                ) : (
                  <span className="text-2xs text-slate-400 font-medium">Standard Account</span>
                )}
              </div>
            </div>
          )}

          {isBatch && (
            <div className="p-3 bg-purple-50 rounded-xl border border-purple-200 text-xs text-purple-900 flex items-start gap-2">
              <Users className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Applying to {effectiveUserIds.length} accounts:</span>
                <p className="text-2xs text-purple-700 mt-0.5 truncate max-w-sm">
                  {targetUserNames.slice(0, 5).join(', ')}
                  {targetUserNames.length > 5 ? ` and ${targetUserNames.length - 5} more` : ''}
                </p>
              </div>
            </div>
          )}

          {/* Review Status Toggle */}
          <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-1.5 rounded-lg ${
                  needsReview ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-400'
                }`}
              >
                <Flag className={`w-4 h-4 ${needsReview ? 'fill-amber-500 text-amber-700' : ''}`} />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-800 block">Flag for Further Review</span>
                <span className="text-2xs text-slate-500">
                  Account will be marked with a review badge and can be isolated with filters
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={needsReview}
              onChange={e => setNeedsReview(e.target.checked)}
              className="w-5 h-5 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
            />
          </div>

          {/* Review Reason / Notes (Shown when flagged) */}
          {needsReview && (
            <div className="space-y-2 animate-in fade-in">
              <label className="block text-xs font-semibold text-slate-700">
                Reason / Note for Review (Optional)
              </label>

              {/* Quick Reason Chips */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map(qr => (
                  <button
                    key={qr}
                    type="button"
                    onClick={() => setReason(qr)}
                    className={`px-2 py-1 rounded-lg text-2xs font-medium border transition-colors cursor-pointer ${
                      reason === qr
                        ? 'bg-amber-100 text-amber-900 border-amber-300 font-bold'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {qr}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                placeholder="e.g. Check missing trip payment confirmation, parent requested follow-up..."
                value={reason}
                onChange={e => setReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-100">
            <div>
              {!isBatch && user?.needsReview && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSave(false)}
                  className="px-3 py-2 text-rose-600 hover:bg-rose-50 rounded-xl text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Review Tag</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSave()}
                disabled={submitting}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{submitting ? 'Saving...' : 'Save Status'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
