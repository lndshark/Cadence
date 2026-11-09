import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
  Printer,
  Sparkles,
  User as UserIcon,
  Tag,
  DollarSign,
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Building2,
  GraduationCap,
  Check,
} from 'lucide-react';
import { User, Student, SiteSettings } from '../../types/ledger';
import { formatCurrency, formatDateTime } from '../../utils/formatters';
import { apiProcessSquarePayment } from '../../services/api';

declare global {
  interface Window {
    Square?: any;
  }
}

interface SquarePaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  initialStudentId?: string | null;
  siteSettings: SiteSettings;
  onPaymentSuccess?: (result: any) => void;
}

const COMMON_DESCRIPTIONS = [
  'Annual Student Dues',
  'Uniform & Gear Fee',
  'Fall Activity Fee',
  'Spring Trip / Tour Deposit',
  'Competition & Festival Entry',
  'Instrument / Equipment Rental',
  'Account Balance Payment',
];

export const SquarePaymentModal: React.FC<SquarePaymentModalProps> = ({
  isOpen,
  onClose,
  user,
  initialStudentId,
  siteSettings,
  onPaymentSuccess,
}) => {
  const students = user.students || [];

  // Selected student state
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (initialStudentId && students.some(s => s.id === initialStudentId)) {
      return initialStudentId;
    }
    return students[0]?.id || '';
  });

  // Keep in sync when initialStudentId changes
  useEffect(() => {
    if (initialStudentId && students.some(s => s.id === initialStudentId)) {
      setSelectedStudentId(initialStudentId);
    } else if (students.length > 0 && !students.some(s => s.id === selectedStudentId)) {
      setSelectedStudentId(students[0].id);
    }
  }, [initialStudentId, students]);

  const activeStudent = useMemo(() => {
    return students.find(s => s.id === selectedStudentId);
  }, [students, selectedStudentId]);

  // Form Fields - MUST capture Student Name and Description of Payment
  const [studentName, setStudentName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [amountStr, setAmountStr] = useState<string>('0.00');
  const [payerName, setPayerName] = useState<string>(user.name || '');
  const [payerEmail, setPayerEmail] = useState<string>(user.email || '');

  // Square Card Form State
  const [cardHolderName, setCardHolderName] = useState<string>(user.name || '');
  const [postalCode, setPostalCode] = useState<string>('90210');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Success State
  const [paymentResult, setPaymentResult] = useState<any | null>(null);

  // Square Web Payments SDK reference
  const [squareCardInstance, setSquareCardInstance] = useState<any | null>(null);
  const [sdkLoading, setSdkLoading] = useState<boolean>(false);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const cardContainerRef = useRef<HTMLDivElement>(null);

  const env = siteSettings.squareEnvironment === 'production' ? 'production' : 'sandbox';
  const isSandbox = env === 'sandbox';

  // Reset to clean state with amount at zero whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setAmountStr('0.00');
      setPaymentResult(null);
      setErrorMessage(null);
    }
  }, [isOpen]);

  // Sync Student Name when activeStudent changes (do not pre-populate full balance; leave at zero)
  useEffect(() => {
    if (activeStudent) {
      setStudentName(activeStudent.name);
      setDescription(prev => {
        if (!prev || prev.startsWith('Student Activity Fee - ')) {
          return `Student Activity Fee - ${activeStudent.name}`;
        }
        return prev;
      });
    } else {
      setStudentName('');
    }
  }, [activeStudent]);

  // Load and attach Square Web Payments SDK
  useEffect(() => {
    if (!isOpen || paymentResult) return;

    let isMounted = true;
    const appId = siteSettings.squareApplicationId?.trim();
    const locId = siteSettings.squareLocationId?.trim();

    if (!appId || !locId) {
      setSdkError('Square credentials (Application ID & Location ID) are not configured in Settings.');
      return;
    }

    const scriptSrc = isSandbox
      ? 'https://sandbox.web.squarecdn.com/v1/square.js'
      : 'https://web.squarecdn.com/v1/square.js';

    async function initSquareSdk() {
      setSdkLoading(true);
      setSdkError(null);

      // Check if script already on page
      let scriptTag = document.querySelector(`script[src="${scriptSrc}"]`) as HTMLScriptElement;
      if (!scriptTag) {
        scriptTag = document.createElement('script');
        scriptTag.src = scriptSrc;
        scriptTag.async = true;
        document.body.appendChild(scriptTag);
        await new Promise((resolve, reject) => {
          scriptTag.onload = resolve;
          scriptTag.onerror = () => reject(new Error('Failed to load Square Web Payments SDK'));
        });
      } else if (!window.Square) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }

      if (!isMounted) return;

      if (!window.Square) {
        setSdkError('Square SDK could not be initialized.');
        setSdkLoading(false);
        return;
      }

      try {
        const payments = window.Square.payments(appId, locId);
        const card = await payments.card({
          style: {
            '.input-container': {
              borderColor: '#e2e8f0',
              borderRadius: '12px',
            },
            '.input-container.is-focus': {
              borderColor: '#6366f1',
            },
            input: {
              fontSize: '14px',
              color: '#1e293b',
            },
          },
        });

        if (!isMounted) return;

        // Clean container before attaching
        if (cardContainerRef.current) {
          cardContainerRef.current.innerHTML = '';
          await card.attach(cardContainerRef.current);
          setSquareCardInstance(card);
        }
      } catch (err: any) {
        console.warn('Square SDK initialization warning:', err);
        setSdkError(err.message || 'Unable to attach Square card form.');
      } finally {
        if (isMounted) setSdkLoading(false);
      }
    }

    initSquareSdk();

    return () => {
      isMounted = false;
      if (squareCardInstance) {
        try {
          squareCardInstance.destroy();
        } catch {
          // Ignore
        }
      }
    };
  }, [isOpen, siteSettings.squareApplicationId, siteSettings.squareLocationId, isSandbox, paymentResult]);

  if (!isOpen) return null;

  // Handle Payment Submission
  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Strict validation: Square payments can be credited ONLY to a specific student
    if (!activeStudent || !activeStudent.id) {
      setErrorMessage(
        'Square payments can be credited only to a specific student, not to a general user account. Please select a registered student.'
      );
      return;
    }

    const trimmedDescription = description.trim();
    if (!trimmedDescription) {
      setErrorMessage('Please provide a Description of Payment so the treasurer knows what this payment is for.');
      return;
    }

    const parsedAmount = parseFloat(amountStr);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage('Please enter a valid payment amount greater than $0.00.');
      return;
    }

    setIsSubmitting(true);

    try {
      let sourceId = '';

      // 1. Try to tokenize through Square Web Payments SDK if attached
      if (squareCardInstance) {
        try {
          const tokenizeResult = await squareCardInstance.tokenize();
          if (tokenizeResult.status === 'OK') {
            sourceId = tokenizeResult.token;
          } else {
            const tokenErr = tokenizeResult.errors?.map((err: any) => err.message).join('; ');
            throw new Error(tokenErr || 'Card validation failed. Please check your card details.');
          }
        } catch (tokenErr: any) {
          // If in sandbox and tokenization threw, allow sandbox fallback
          if (isSandbox) {
            sourceId = 'cnon:card-nonce-ok';
          } else {
            throw tokenErr;
          }
        }
      } else {
        // Fallback for sandbox / testing mode
        if (isSandbox) {
          sourceId = 'cnon:card-nonce-ok';
        } else {
          throw new Error('Square card form is not initialized. Please refresh and check your internet connection.');
        }
      }

      // 2. Call server-side Square Payments API process endpoint
      const result = await apiProcessSquarePayment({
        userId: user.id,
        studentId: activeStudent.id,
        studentName: activeStudent.name,
        description: trimmedDescription,
        amount: parsedAmount,
        sourceId,
        buyerEmail: payerEmail,
        buyerName: payerName,
      });

      setPaymentResult(result);
      if (onPaymentSuccess) {
        onPaymentSuccess(result);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Payment processing failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintReceipt = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-white">Square Online Payment</h3>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    isSandbox
                      ? 'bg-amber-400/20 text-amber-300 border-amber-400/30'
                      : 'bg-emerald-400/20 text-emerald-300 border-emerald-400/30'
                  }`}
                >
                  {isSandbox ? 'Sandbox Test' : 'Square Live'}
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-700 flex-1">
          {/* ===================== SUCCESS SCREEN ===================== */}
          {paymentResult ? (
            <div className="space-y-6 text-center py-2 animate-in fade-in zoom-in-95">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 className="w-9 h-9" />
              </div>

              <div>
                <h4 className="text-lg font-bold text-slate-900">Payment Processed Successfully!</h4>
                <p className="text-xs text-slate-500 mt-1">
                  The payment has been recorded and credited to the student's ledger.
                </p>
              </div>

              {/* Receipt Summary Card */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left space-y-3">
                <div className="flex justify-between items-center pb-2.5 border-b border-slate-200">
                  <span className="text-slate-500 font-medium">Amount Paid</span>
                  <span className="text-base font-extrabold text-emerald-600">
                    +{formatCurrency(paymentResult.amount)}
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">Credited Student</span>
                  <div className="text-right">
                    <span className="font-bold text-slate-800 flex items-center justify-end gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5 text-indigo-600" />
                      {paymentResult.studentName}
                    </span>
                    {paymentResult.studentId && (
                      <span className="text-[10px] text-slate-400 font-mono block">
                        ID: {paymentResult.studentId}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">Payment Description</span>
                  <span className="font-semibold text-slate-800 max-w-[200px] truncate text-right">
                    {paymentResult.description}
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">Square Ref ID</span>
                  <span className="font-mono text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200 text-[11px] select-all">
                    {paymentResult.squarePaymentId}
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">Date & Time</span>
                  <span className="text-slate-700">{formatDateTime(paymentResult.date)}</span>
                </div>

                {paymentResult.cardDetails && (
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-500 font-medium">Card Paid</span>
                    <span className="text-slate-700">
                      {paymentResult.cardDetails.brand} •••• {paymentResult.cardDetails.last4}
                    </span>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <span>Done</span>
                </button>
              </div>
            </div>
          ) : (
            /* ===================== PAYMENT FORM ===================== */
            <form onSubmit={handleSubmitPayment} className="space-y-4">
              {errorMessage && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 flex items-start gap-2 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <div className="text-xs leading-relaxed">{errorMessage}</div>
                </div>
              )}

              {/* 1. Student Selection / Specific Student Requirement */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4 text-indigo-600" />
                    <span>Crediting Student (Required)</span>
                  </label>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                    Specific Student Only
                  </span>
                </div>

                {students.length === 0 ? (
                  /* Zero registered students: prohibited state */
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-amber-800">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>No Registered Students Found</span>
                    </div>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      Square payments can be credited <strong>only to a specific student</strong>, not to a general user account. This user account does not currently have any registered students linked to it.
                    </p>
                    <p className="text-[11px] text-amber-700">
                      Please contact your band director or administrator to link your student to your account before processing payments.
                    </p>
                  </div>
                ) : students.length === 1 ? (
                  /* Single registered student: clear confirmation card */
                  <div className="space-y-2">
                    <div className="p-3 bg-white rounded-xl border border-indigo-100 flex items-center justify-between shadow-2xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200/60 flex items-center justify-center text-indigo-700 font-bold text-sm shrink-0">
                          {activeStudent?.name.charAt(0) || 'S'}
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                            {activeStudent?.name}
                          </h4>
                          <p className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                            Student ID: <span className="font-mono text-slate-700">{activeStudent?.id}</span>
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <span className="text-[9px] uppercase tracking-wider font-semibold text-slate-400 block">
                          Current Balance
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            (activeStudent?.balance ?? 0) < 0
                              ? 'text-rose-600'
                              : (activeStudent?.balance ?? 0) > 0
                              ? 'text-emerald-600'
                              : 'text-slate-700'
                          }`}
                        >
                          {formatCurrency(activeStudent?.balance ?? 0)}
                        </span>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        Square payments credit directly to <strong>{activeStudent?.name}</strong>'s student ledger. Payments cannot be applied to general user accounts.
                      </span>
                    </p>
                  </div>
                ) : (
                  /* Multiple students: require explicit student selection */
                  <div className="space-y-2.5">
                    <p className="text-[11px] text-slate-600">
                      Square payments must be credited to a specific student. Select which student to credit:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {students.map(s => {
                        const sBal = s.balance ?? 0;
                        const isSelected = selectedStudentId === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(s.id);
                              setStudentName(s.name);
                            }}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              isSelected
                                ? 'bg-white border-indigo-600 ring-2 ring-indigo-500/20 shadow-xs'
                                : 'bg-white/70 border-slate-200 hover:border-slate-300 hover:bg-white'
                            }`}
                          >
                            <div className="flex items-start justify-between">
                              <div className="min-w-0 pr-1">
                                <p className="font-bold text-slate-800 text-xs truncate">{s.name}</p>
                                <p className="text-[10px] font-mono text-slate-400">ID: {s.id}</p>
                              </div>
                              {isSelected && (
                                <span className="p-0.5 bg-indigo-600 text-white rounded-full shrink-0">
                                  <Check className="w-3 h-3" />
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-1.5 pt-1 border-t border-slate-100 flex items-center justify-between">
                              <span>Balance:</span>
                              <strong
                                className={
                                  sBal < 0
                                    ? 'text-rose-600'
                                    : sBal > 0
                                    ? 'text-emerald-600'
                                    : 'text-slate-600'
                                }
                              >
                                {formatCurrency(sBal)}
                              </strong>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {activeStudent && (
                      <p className="text-[11px] text-indigo-700 font-medium bg-indigo-50/70 px-2.5 py-1.5 rounded-lg border border-indigo-100 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>Crediting: <strong>{activeStudent.name}</strong></span>
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 2. Description of Payment Capture (REQUIRED) */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-purple-600" />
                    <span>Description of Payment (Required for Treasurer)</span>
                  </label>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                    Memo / Allocation
                  </span>
                </div>

                <input
                  type="text"
                  required
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="e.g., Fall Band Dues, Uniform Fee, Spring Trip Deposit"
                  className="w-full px-3.5 py-2.5 bg-white rounded-xl border border-slate-200 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-purple-500"
                />

                {/* Quick Suggestion Chips */}
                <div>
                  <p className="text-[11px] text-slate-400 mb-1.5 font-medium">Quick select memo:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_DESCRIPTIONS.map(desc => (
                      <button
                        key={desc}
                        type="button"
                        onClick={() => setDescription(desc)}
                        className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all ${
                          description === desc
                            ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-800'
                        }`}
                      >
                        {desc}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3. Payment Amount */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <DollarSign className="w-4 h-4 text-emerald-600" />
                    <span>Payment Amount (USD)</span>
                  </label>
                  {(() => {
                    if (activeStudent && (activeStudent.balance ?? 0) < 0) {
                      const balanceOwed = Math.abs(activeStudent.balance ?? 0);
                      return (
                        <button
                          type="button"
                          onClick={() => setAmountStr(balanceOwed.toFixed(2))}
                          className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 underline"
                        >
                          Pay Full Balance ({formatCurrency(balanceOwed)})
                        </button>
                      );
                    }
                    return null;
                  })()}
                </div>

                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-base">
                    $
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.50"
                    required
                    value={amountStr}
                    onChange={e => setAmountStr(e.target.value)}
                    onFocus={e => {
                      if (e.target.value === '0.00' || e.target.value === '0') {
                        e.target.select();
                      }
                    }}
                    placeholder="0.00"
                    className="w-full pl-8 pr-3.5 py-2.5 bg-white rounded-xl border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* 4. Square Card Form & Secure Tokenization */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-600" />
                    <span>Card Information</span>
                  </label>
                  <span className="text-[10px] text-slate-400 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>256-bit Encrypted Square API</span>
                  </span>
                </div>

                {/* Square Card Container mounted by Web Payments SDK */}
                <div className="bg-white p-3 rounded-xl border border-slate-200 min-h-[90px] relative">
                  {sdkLoading && (
                    <div className="absolute inset-0 bg-white/90 rounded-xl flex items-center justify-center gap-2 text-slate-500 z-10">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      <span>Initializing Square card form...</span>
                    </div>
                  )}

                  {/* DOM attachment target for Square SDK */}
                  <div ref={cardContainerRef} id="square-card-container" className="w-full" />

                  {/* Sandbox helper banner if in sandbox mode */}
                  {isSandbox && (
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-amber-700 bg-amber-50/60 px-2 py-1.5 rounded-lg border border-amber-200/60">
                      <span className="flex items-center gap-1 font-medium">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                        <span>Sandbox Test Mode Active</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          // Quick test card filler
                          setCardHolderName('Test Parent');
                          setPostalCode('94103');
                        }}
                        className="text-[10px] bg-amber-200/60 hover:bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-bold transition-colors"
                      >
                        Autofill Test Details
                      </button>
                    </div>
                  )}
                </div>

                {/* Additional Billing / Receipt Fields */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Payer / Parent Name
                    </label>
                    <input
                      type="text"
                      value={payerName}
                      onChange={e => setPayerName(e.target.value)}
                      placeholder="Name on Card"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Receipt Email
                    </label>
                    <input
                      type="email"
                      value={payerEmail}
                      onChange={e => setPayerEmail(e.target.value)}
                      placeholder="parent@example.com"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Submit Button */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmitting || sdkLoading || !activeStudent}
                  className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold rounded-2xl flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing with Square Payments API...</span>
                    </>
                  ) : !activeStudent ? (
                    <>
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                      <span>Cannot Process: Student Record Required</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>
                        Pay {amountStr ? formatCurrency(parseFloat(amountStr) || 0) : '$0.00'} for {activeStudent.name}
                      </span>
                    </>
                  )}
                </button>
                <p className="text-[11px] text-center text-slate-400 mt-2">
                  Transaction is processed via Square and instantly reflected in {siteSettings.title || 'LedgerSystem'}.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
