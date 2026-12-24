import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Minus, X, Upload, CheckCircle2, AlertTriangle, AlertCircle, Edit3, User as UserIcon, Banknote, FileCheck2, CreditCard } from 'lucide-react';
import { User, Transaction, SiteSettings, CreditPaymentType } from '../../types/ledger';
import { SearchableSelect, CategoryCombobox } from '../SearchableSelect';
import { apiUploadReceipt } from '../../services/api';
import {
  formatFiscalYearLabel,
  getFiscalYearOptions,
  getFiscalYearStartYearForDate,
} from '../../utils/fiscalYear';

interface TransactionModalProps {
  isOpen: boolean;
  type: 'credit' | 'debit' | 'master' | 'global';
  userId?: string | null;
  studentId?: string | null;
  editingTransaction?: Transaction | null;
  users: User[];
  transactions?: Transaction[];
  creditCategories: string[];
  debitCategories: string[];
  siteSettings?: SiteSettings;
  onClose: () => void;
  onSubmit: (data: {
    userId: string;
    studentId?: string | null;
    type: 'credit' | 'debit';
    amount: number;
    date: string;
    fiscalYear?: number | null;
    description: string;
    category?: string;
    paymentType?: CreditPaymentType | null;
    entity?: string;
    receiptFile?: string | null;
  }) => Promise<void>;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  type,
  userId: initialUserId,
  studentId: initialStudentId,
  editingTransaction,
  users,
  transactions = [],
  creditCategories,
  debitCategories,
  siteSettings,
  onClose,
  onSubmit,
}) => {
  const [selectedUserId, setSelectedUserId] = useState<string>(() => {
    if (editingTransaction) return editingTransaction.userId;
    if (type === 'master') return 'system_master_account';
    return initialUserId || '';
  });

  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (editingTransaction && editingTransaction.studentId) return editingTransaction.studentId;
    if (initialStudentId) return initialStudentId;
    if (initialUserId && type !== 'master') {
      const u = users.find(user => user.id === initialUserId);
      if (u?.students?.length === 1) return u.students[0].id;
    }
    return '';
  });

  const [txType, setTxType] = useState<'credit' | 'debit'>(() => {
    if (editingTransaction) return editingTransaction.type;
    return type === 'debit' ? 'debit' : 'credit';
  });

  const [amount, setAmount] = useState<string>(() => {
    if (editingTransaction) return String(editingTransaction.amount);
    return '';
  });

  const [description, setDescription] = useState<string>(() => {
    if (editingTransaction) return editingTransaction.description;
    return '';
  });

  const [category, setCategory] = useState<string>(() => {
    if (editingTransaction) return editingTransaction.category || (editingTransaction.type === 'credit' ? 'Payment' : 'General');
    return txType === 'credit' ? 'Payment' : 'General';
  });

  const [paymentType, setPaymentType] = useState<CreditPaymentType | ''>(() => {
    if (editingTransaction?.type === 'credit' && editingTransaction.paymentType) {
      return editingTransaction.paymentType;
    }
    return '';
  });

  const [entity, setEntity] = useState<string>(() => {
    if (editingTransaction) return editingTransaction.entity || '';
    return '';
  });

  const [dateTime, setDateTime] = useState<string>(() => {
    if (editingTransaction?.date) {
      try {
        const d = new Date(editingTransaction.date);
        const offset = d.getTimezoneOffset() * 60000;
        return new Date(d.getTime() - offset).toISOString().slice(0, 16);
      } catch {
        // fallback below
      }
    }
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - offset).toISOString().slice(0, 16);
  });

  const fiscalYearStart = siteSettings?.fiscalYearStart || '07-01';

  const dateDefaultFy = useMemo(
    () => getFiscalYearStartYearForDate(dateTime, fiscalYearStart),
    [dateTime, fiscalYearStart]
  );

  const [selectedFiscalYear, setSelectedFiscalYear] = useState<number>(() => {
    if (editingTransaction?.fiscalYear !== undefined && editingTransaction?.fiscalYear !== null) {
      return Number(editingTransaction.fiscalYear);
    }
    return getFiscalYearStartYearForDate(
      editingTransaction?.date || new Date(),
      fiscalYearStart
    );
  });

  const [hasManualFyOverride, setHasManualFyOverride] = useState<boolean>(() => {
    if (editingTransaction?.fiscalYear !== undefined && editingTransaction?.fiscalYear !== null) {
      const edDefault = getFiscalYearStartYearForDate(editingTransaction.date, fiscalYearStart);
      return Number(editingTransaction.fiscalYear) !== edDefault;
    }
    return false;
  });

  // Keep fiscal year synced with transaction date unless manually overridden
  useEffect(() => {
    if (!hasManualFyOverride) {
      setSelectedFiscalYear(dateDefaultFy);
    }
  }, [dateDefaultFy, hasManualFyOverride]);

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

  const [receiptUrl, setReceiptUrl] = useState<string | null>(() => {
    return editingTransaction?.receiptFile || null;
  });

  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const selectedUser = users.find(u => u.id === selectedUserId);

  // When selected user changes, auto-select if exactly 1 student, otherwise clear
  useEffect(() => {
    if (selectedUser && selectedUser.students) {
      if (selectedUser.students.length === 1) {
        setSelectedStudentId(selectedUser.students[0].id);
      } else if (!selectedUser.students.some(s => s.id === selectedStudentId)) {
        if (!initialStudentId || !selectedUser.students.some(s => s.id === initialStudentId)) {
          setSelectedStudentId('');
        }
      }
    }
  }, [selectedUserId, selectedUser, initialStudentId]);

  // Student options
  const studentSelectOptions = users
    .filter(u => u.id !== 'system_master_account')
    .flatMap(u =>
      (u.students || []).map(s => ({
        value: `${u.id}|${s.id}`,
        label: `${s.name} (${u.name})`,
        searchString: `${s.name} ${u.name} ${u.email || ''}`,
      }))
    )
    .sort((a, b) => a.label.localeCompare(b.label));

  const userSelectOptions = users
    .filter(u => u.id !== 'system_master_account')
    .map(u => ({
      value: u.id,
      label: u.email ? `${u.name} (${u.email})` : u.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage('');
    if (file.size > 5 * 1024 * 1024) {
      setErrorMessage('Receipt file must be less than 5MB.');
      return;
    }
    setUploadingReceipt(true);
    try {
      const url = await apiUploadReceipt(file);
      setReceiptUrl(url);
    } catch (err: any) {
      setErrorMessage('Receipt upload failed: ' + (err.message || 'Unknown error'));
    } finally {
      setUploadingReceipt(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setErrorMessage('Please enter a valid amount greater than $0.00.');
      return;
    }

    if (type !== 'master' && selectedUserId !== 'system_master_account') {
      if (!selectedUserId) {
        setErrorMessage('Please select an account holder / family.');
        return;
      }
      if (!selectedStudentId) {
        setErrorMessage('Transactions must be applied to a Student, not a General Family Account.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const effectivePaymentType: CreditPaymentType | null =
        txType === 'credit' && category !== 'Discount' && paymentType ? paymentType : null;
      await onSubmit({
        userId: type === 'master' ? 'system_master_account' : selectedUserId,
        studentId: type === 'master' || selectedUserId === 'system_master_account' ? null : selectedStudentId,
        type: txType,
        amount: numAmount,
        date: dateTime,
        fiscalYear: selectedFiscalYear === dateDefaultFy ? null : selectedFiscalYear,
        description,
        category,
        paymentType: effectivePaymentType,
        entity: type === 'master' || selectedUserId === 'system_master_account' ? entity : undefined,
        receiptFile: receiptUrl,
      });
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to post transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const isMasterEntry = type === 'master' || selectedUserId === 'system_master_account';
  const isMirroringActive = Boolean(siteSettings?.masterAccountEnabled && siteSettings?.masterAccountMirroring !== false);
  const hasNoStudents = !isMasterEntry && selectedUser && (!selectedUser.students || selectedUser.students.length === 0);
  const isSubmitDisabled = submitting || (!isMasterEntry && (!selectedStudentId || hasNoStudents));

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
            {editingTransaction ? (
              <Edit3 className="w-5 h-5 text-blue-600" />
            ) : txType === 'credit' ? (
              <Plus className="w-5 h-5 text-emerald-600" />
            ) : (
              <Minus className="w-5 h-5 text-rose-600" />
            )}
            <span>
              {editingTransaction
                ? 'Edit Transaction Record'
                : isMasterEntry
                ? `Add Manual ${siteSettings?.masterAccountName || 'Master'} Entry`
                : txType === 'credit'
                ? 'Add Student Credit (Payment)'
                : 'Add Student Debit (Fee / Charge)'}
            </span>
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

          {/* Target Account Selection if global or not pre-selected */}
          {type === 'global' && !editingTransaction && (
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
              <span className="text-xs font-bold text-slate-700 block">
                Select Student / Account
              </span>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Search by Student Name (Recommended)
                </label>
                <SearchableSelect
                  options={studentSelectOptions}
                  value={
                    selectedStudentId ? `${selectedUserId}|${selectedStudentId}` : ''
                  }
                  onChange={val => {
                    if (val) {
                      const [uid, sid] = val.split('|');
                      setSelectedUserId(uid);
                      setSelectedStudentId(sid);
                      setErrorMessage('');
                    } else {
                      setSelectedStudentId('');
                    }
                  }}
                  placeholder="Type student name..."
                />
              </div>

              <div className="text-center text-[10px] font-bold text-slate-400 uppercase tracking-widest my-1">
                OR
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Search by Parent Name
                </label>
                <SearchableSelect
                  options={userSelectOptions}
                  value={selectedUserId}
                  onChange={val => {
                    setSelectedUserId(val);
                    setSelectedStudentId('');
                    setErrorMessage('');
                  }}
                  placeholder="Type parent name..."
                />
              </div>
            </div>
          )}

          {/* Student Association Requirement Check */}
          {!isMasterEntry && selectedUser && (
            <div>
              {selectedUser.students && selectedUser.students.length > 0 ? (
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Applied Student <span className="text-rose-500">* (Required)</span>
                    </label>
                    <span className="text-[11px] text-slate-400 font-medium">
                      Account: {selectedUser.name}
                    </span>
                  </div>

                  {selectedUser.students.length === 1 ? (
                    <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200/80 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                          <UserIcon className="w-4 h-4" />
                        </div>
                        <div>
                          <span className="font-bold text-slate-800">{selectedUser.students[0].name}</span>
                          <span className="text-slate-500 text-[11px] ml-1.5">
                            ({selectedUser.students[0].schoolLevel}{selectedUser.students[0].section ? ` • ${selectedUser.students[0].section}` : ''})
                          </span>
                        </div>
                      </div>
                      <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-[10px] font-bold">
                        Applied Student
                      </span>
                    </div>
                  ) : (
                    <select
                      required
                      value={selectedStudentId}
                      onChange={e => {
                        setSelectedStudentId(e.target.value);
                        setErrorMessage('');
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs outline-none bg-white font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="" disabled>
                        Choose Student to Apply Transaction (Required)...
                      </option>
                      {selectedUser.students.map(s => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.schoolLevel}{s.section ? ` • ${s.section}` : ''})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : (
                <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block mb-0.5">No Students Registered:</span>
                    Transactions must be applied to a Student, not a General Family Account. Please add a student to this family account first before posting transactions.
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Master account entity field */}
          {isMasterEntry && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                From / To Entity
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Target, State Grant, Booster Club"
                value={entity}
                onChange={e => setEntity(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
              />
            </div>
          )}

          {/* Transaction Type & Amount */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
              <select
                value={txType}
                onChange={e => {
                  const newT = e.target.value as 'credit' | 'debit';
                  setTxType(newT);
                  setCategory(newT === 'credit' ? 'Payment' : 'General');
                  if (newT === 'debit') setPaymentType('');
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white font-medium"
              >
                <option value="credit">Credit (Inflow / Payment)</option>
                <option value="debit">Debit (Outflow / Charge)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Amount ($)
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

          {/* Category */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Category
            </label>
            {isMasterEntry ? (
              <CategoryCombobox
                value={category}
                options={txType === 'credit' ? creditCategories : debitCategories}
                onChange={setCategory}
              />
            ) : txType === 'credit' ? (
              <div className="flex gap-4 p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="cat"
                    value="Payment"
                    checked={category === 'Payment'}
                    onChange={() => setCategory('Payment')}
                    className="text-emerald-600"
                  />
                  <span className="font-semibold text-slate-700">
                    {isMirroringActive ? 'Payment (Mirrored)' : 'Payment'}
                  </span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="cat"
                    value="Discount"
                    checked={category === 'Discount'}
                    onChange={() => {
                      setCategory('Discount');
                      setPaymentType('');
                    }}
                    className="text-emerald-600"
                  />
                  <span className="font-semibold text-slate-700">Discount / Waiver</span>
                </label>
              </div>
            ) : (
              <CategoryCombobox
                value={category}
                options={debitCategories}
                onChange={setCategory}
              />
            )}
          </div>

          {/* Payment Type (Credit Payments Only) */}
          {txType === 'credit' && category !== 'Discount' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Payment Type <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                {paymentType && (
                  <button
                    type="button"
                    onClick={() => setPaymentType('')}
                    className="text-[10px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {(
                  [
                    { value: 'Cash', label: 'Cash', icon: <Banknote className="w-3.5 h-3.5 shrink-0" /> },
                    { value: 'Check', label: 'Check', icon: <FileCheck2 className="w-3.5 h-3.5 shrink-0" /> },
                    { value: 'Online/Card', label: 'Online/Card', icon: <CreditCard className="w-3.5 h-3.5 shrink-0" /> },
                  ] as const
                ).map(opt => {
                  const isActive = paymentType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPaymentType(isActive ? '' : opt.value)}
                      className={`py-2 px-2.5 rounded-xl font-semibold border flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        isActive
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-800'
                      }`}
                    >
                      {opt.icon}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Date & Time + Fiscal Year */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date & Time</label>
              <input
                type="datetime-local"
                required
                value={dateTime}
                onChange={e => setDateTime(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Fiscal Year</label>
                {isFyOverridden && (
                  <button
                    type="button"
                    onClick={() => {
                      setHasManualFyOverride(false);
                      setSelectedFiscalYear(dateDefaultFy);
                    }}
                    className="text-[10px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Reset to date default
                  </button>
                )}
              </div>
              <select
                value={selectedFiscalYear}
                onChange={e => {
                  const chosen = Number(e.target.value);
                  setSelectedFiscalYear(chosen);
                  setHasManualFyOverride(chosen !== dateDefaultFy);
                }}
                aria-label="Apply to Fiscal Year"
                className={`w-full px-3 py-2 rounded-xl border text-xs outline-none bg-white font-medium ${
                  isFyOverridden
                    ? 'border-blue-300 bg-blue-50/40 text-blue-900'
                    : 'border-slate-200 text-slate-800'
                }`}
              >
                {fiscalYearOptions.map(opt => (
                  <option key={opt.year} value={opt.year}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {isFyOverridden && (
            <p className="text-[11px] text-blue-700 -mt-2">
              Manually applied to {formatFiscalYearLabel(selectedFiscalYear, fiscalYearStart)} (transaction date falls in {formatFiscalYearLabel(dateDefaultFy, fiscalYearStart)}).
            </p>
          )}

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
            <input
              type="text"
              required
              placeholder="What is this transaction for?"
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
            />
          </div>

          {/* Receipt Upload with Preview */}
          <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Attach Receipt / Invoice (Optional)
            </label>
            {receiptUrl ? (
              <div className="flex items-center justify-between bg-white p-2.5 rounded-lg border border-slate-200">
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 truncate">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="truncate">Receipt attached</span>
                </div>
                <button
                  type="button"
                  onClick={() => setReceiptUrl(null)}
                  className="text-rose-600 hover:text-rose-700 p-1 text-xs font-semibold"
                >
                  Remove
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-slate-200 hover:border-blue-400 bg-white rounded-xl cursor-pointer transition-colors text-xs text-slate-600">
                <Upload className="w-4 h-4 text-slate-400" />
                <span>
                  {uploadingReceipt ? 'Uploading receipt...' : 'Select image or PDF (max 5MB)'}
                </span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleReceiptFileChange}
                  disabled={uploadingReceipt}
                  className="hidden"
                />
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitDisabled}
            className={`w-full py-2.5 rounded-xl text-white font-bold text-xs transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed ${
              txType === 'credit'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            {submitting
              ? 'Saving Entry...'
              : editingTransaction
              ? 'Save Transaction Changes'
              : `Post ${txType === 'credit' ? 'Credit' : 'Debit'}`}
          </button>
        </form>
      </div>
    </div>
  );
};
