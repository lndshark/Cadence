import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  CreditCard,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
  Printer,
  Sparkles,
  Tag,
  DollarSign,
  ExternalLink,
  ShieldCheck,
  GraduationCap,
  Search,
  ChevronDown,
  Check,
  ArrowLeft,
  Copy,
  RefreshCw,
  LogIn,
  Heart,
  Info,
  Mail,
  MailCheck,
} from 'lucide-react';
import {
  apiFetchPublicPaymentConfig,
  apiProcessPublicSquarePayment,
  PublicPaymentConfig,
  PublicPaymentStudent,
} from '../services/api';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import { resolvePaymentUrl } from '../utils/qrcode';
import { DEFAULT_LOGO_URL, handleLogoImageError } from '../constants/logo';

declare global {
  interface Window {
    Square?: any;
  }
}

export type PublicPaymentType = 'student' | 'donation';

interface PublicPaymentPortalProps {
  initialStudentId?: string | null;
  initialPaymentType?: PublicPaymentType;
  isSignedIn?: boolean;
  onBackToApp: () => void;
  onPaymentRecorded?: () => void;
}

const STUDENT_COMMON_DESCRIPTIONS = [
  'Annual Student Dues',
  'Uniform & Gear Fee',
  'Fall Activity Fee',
  'Spring Trip / Tour Deposit',
  'Competition & Festival Entry',
  'Instrument / Equipment Rental',
  'Account Balance Payment',
];

const DONATION_COMMON_DESCRIPTIONS = [
  'General Donation',
  'Scholarship & Student Aid Fund',
  'Equipment & Instrument Fund',
  'Travel & Competition Support',
  'Annual Booster Contribution',
];

const DONATION_QUICK_AMOUNTS = [25, 50, 100, 250];

export const PublicPaymentPortal: React.FC<PublicPaymentPortalProps> = ({
  initialStudentId,
  initialPaymentType = 'student',
  isSignedIn = false,
  onBackToApp,
  onPaymentRecorded,
}) => {
  const [config, setConfig] = useState<PublicPaymentConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  // Payment type toggle: Student Payment vs General Donation
  const [paymentType, setPaymentType] = useState<PublicPaymentType>(() =>
    initialStudentId ? 'student' : initialPaymentType
  );
  const isDonation = paymentType === 'donation';

  // Student dropdown state
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudentId || '');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Payment form fields
  const [description, setDescription] = useState<string>(() =>
    !initialStudentId && initialPaymentType === 'donation' ? 'General Donation' : ''
  );
  const [amountStr, setAmountStr] = useState<string>('');
  const [payerName, setPayerName] = useState<string>('');
  const [payerEmail, setPayerEmail] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [paymentResult, setPaymentResult] = useState<any | null>(null);
  const [copiedMemo, setCopiedMemo] = useState<boolean>(false);

  // Square Web Payments SDK state
  const [squareCardInstance, setSquareCardInstance] = useState<any | null>(null);
  const [sdkLoading, setSdkLoading] = useState<boolean>(false);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const cardContainerRef = useRef<HTMLDivElement>(null);

  // Fetch public-only payment configuration & active student list (no login required)
  useEffect(() => {
    let active = true;
    async function loadPublicConfig() {
      setLoadingConfig(true);
      setConfigError(null);
      try {
        const data = await apiFetchPublicPaymentConfig();
        if (!active) return;
        setConfig(data);
        if (initialStudentId && data.students.some(s => s.id === initialStudentId)) {
          setSelectedStudentId(initialStudentId);
          setPaymentType('student');
        }
      } catch (err: any) {
        if (!active) return;
        setConfigError(err.message || 'Unable to load payment portal.');
      } finally {
        if (active) setLoadingConfig(false);
      }
    }
    loadPublicConfig();
    return () => {
      active = false;
    };
  }, [initialStudentId]);

  // Close student dropdown on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const students = config?.students || [];

  const selectedStudent: PublicPaymentStudent | undefined = useMemo(() => {
    return students.find(s => s.id === selectedStudentId);
  }, [students, selectedStudentId]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(s => {
      const hay = `${s.name} ${s.section || ''} ${s.schoolLevel || ''} ${s.graduationYear || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [students, studentSearch]);

  const isSquareMode = Boolean(config?.payment.paymentMethod === 'square' && config?.payment.squareEnabled);
  const isUrlMode = Boolean(config?.payment.paymentMethod !== 'square' && config?.payment.paymentUrl);
  const isSandbox = config?.payment.squareEnvironment !== 'production';

  const handleSelectPaymentType = (nextType: PublicPaymentType) => {
    if (nextType === paymentType) return;
    setPaymentType(nextType);
    setErrorMessage(null);
    setDropdownOpen(false);
    if (nextType === 'donation') {
      setDescription(prev => {
        if (
          !prev ||
          prev.startsWith('Student Activity Fee - ') ||
          STUDENT_COMMON_DESCRIPTIONS.includes(prev)
        ) {
          return 'General Donation';
        }
        return prev;
      });
    } else {
      setDescription(prev => {
        if (DONATION_COMMON_DESCRIPTIONS.includes(prev)) {
          return selectedStudent ? `Student Activity Fee - ${selectedStudent.name}` : '';
        }
        return prev;
      });
    }
  };

  // Keep description synced smoothly when student changes in student payment mode
  useEffect(() => {
    if (!isDonation && selectedStudent) {
      setDescription(prev => {
        if (!prev || prev.startsWith('Student Activity Fee - ')) {
          return `Student Activity Fee - ${selectedStudent.name}`;
        }
        return prev;
      });
    }
  }, [selectedStudent, isDonation]);

  // Load and attach Square Web Payments SDK when Square checkout is active
  useEffect(() => {
    if (!isSquareMode || !config || paymentResult) return;

    let isMounted = true;
    let attachedCard: any = null;
    const appId = config.payment.squareApplicationId;
    const locId = config.payment.squareLocationId;

    if (!appId || !locId) {
      setSdkError('Square payment form is not configured.');
      return;
    }

    const scriptSrc = isSandbox
      ? 'https://sandbox.web.squarecdn.com/v1/square.js'
      : 'https://web.squarecdn.com/v1/square.js';

    async function initSquare() {
      setSdkLoading(true);
      setSdkError(null);
      try {
        let scriptTag = document.querySelector(`script[src="${scriptSrc}"]`) as HTMLScriptElement | null;
        if (!scriptTag) {
          scriptTag = document.createElement('script');
          scriptTag.src = scriptSrc;
          scriptTag.async = true;
          document.body.appendChild(scriptTag);
          await new Promise((resolve, reject) => {
            scriptTag!.onload = resolve;
            scriptTag!.onerror = () => reject(new Error('Failed to load Square card form'));
          });
        } else if (!window.Square) {
          await new Promise(resolve => setTimeout(resolve, 350));
        }

        if (!isMounted) return;
        if (!window.Square) {
          setSdkError('Square payment library could not be initialized.');
          return;
        }

        const payments = window.Square.payments(appId, locId);
        const card = await payments.card({
          style: {
            '.input-container': {
              borderColor: '#e2e8f0',
              borderRadius: '12px',
            },
            '.input-container.is-focus': {
              borderColor: '#4f46e5',
            },
            input: {
              fontSize: '14px',
              color: '#1e293b',
            },
          },
        });

        if (!isMounted) {
          try {
            await card.destroy();
          } catch {
            // ignore
          }
          return;
        }

        if (cardContainerRef.current) {
          cardContainerRef.current.innerHTML = '';
          await card.attach(cardContainerRef.current);
          attachedCard = card;
          setSquareCardInstance(card);
        }
      } catch (err: any) {
        if (isMounted) {
          setSdkError(err.message || 'Unable to load card input.');
        }
      } finally {
        if (isMounted) setSdkLoading(false);
      }
    }

    initSquare();

    return () => {
      isMounted = false;
      if (attachedCard) {
        try {
          attachedCard.destroy();
        } catch {
          // ignore
        }
      }
      setSquareCardInstance(null);
    };
  }, [isSquareMode, config, isSandbox, paymentResult]);

  // Resolved external URL when paymentMethod === 'url'
  const resolvedExternalUrl = useMemo(() => {
    if (!isUrlMode || !config?.payment.paymentUrl) return '';
    const parsedAmt = parseFloat(amountStr);
    const targetRef = isDonation
      ? { id: 'DONATION', name: 'General Donation' }
      : selectedStudent
      ? { id: selectedStudent.id, name: selectedStudent.name }
      : null;

    return resolvePaymentUrl(
      config.payment.paymentUrl,
      targetRef,
      !isNaN(parsedAmt) && parsedAmt > 0 ? parsedAmt : null,
      null
    );
  }, [isUrlMode, config?.payment.paymentUrl, isDonation, selectedStudent, amountStr]);

  const handleSquareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isDonation && !selectedStudent) {
      setErrorMessage('Please select a student from the dropdown list before submitting payment.');
      return;
    }

    const trimmedDesc = description.trim() || (isDonation ? 'General Donation' : '');
    if (!trimmedDesc) {
      setErrorMessage('Please enter a description so the treasurer knows how to apply your payment.');
      return;
    }

    const parsedAmount = parseFloat(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0.5) {
      setErrorMessage('Please enter a valid amount of at least $0.50.');
      return;
    }

    if (parsedAmount > 25000) {
      setErrorMessage('Single online transactions cannot exceed $25,000.00.');
      return;
    }

    setIsSubmitting(true);
    try {
      let sourceId = '';
      if (squareCardInstance) {
        try {
          const tokenRes = await squareCardInstance.tokenize();
          if (tokenRes.status === 'OK') {
            sourceId = tokenRes.token;
          } else {
            const tokenErr = tokenRes.errors?.map((err: any) => err.message).join('; ');
            throw new Error(tokenErr || 'Card validation failed. Please check your card details.');
          }
        } catch (tokenErr: any) {
          if (isSandbox) {
            sourceId = 'cnon:card-nonce-ok';
          } else {
            throw tokenErr;
          }
        }
      } else if (isSandbox) {
        sourceId = 'cnon:card-nonce-ok';
      } else {
        throw new Error('Card entry form is not ready. Please refresh and try again.');
      }

      const result = await apiProcessPublicSquarePayment({
        paymentType,
        studentId: isDonation ? null : selectedStudent!.id,
        description: trimmedDesc,
        amount: Math.round(parsedAmount * 100) / 100,
        sourceId,
        buyerName: payerName.trim() || undefined,
        buyerEmail: payerEmail.trim() || undefined,
      });

      setPaymentResult(result);
      if (onPaymentRecorded) {
        onPaymentRecorded();
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Payment failed. Please verify your details and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyMemo = async () => {
    const label = isDonation ? 'General Donation' : selectedStudent?.name || '';
    if (!label) return;
    const trimmedDesc = description.trim();
    const text =
      trimmedDesc && trimmedDesc.toLowerCase() !== label.toLowerCase()
        ? `${label} - ${trimmedDesc}`
        : label;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard restrictions
    }
    setCopiedMemo(true);
    setTimeout(() => setCopiedMemo(false), 2000);
  };

  const handleResetForAnotherPayment = () => {
    setPaymentResult(null);
    setErrorMessage(null);
    setAmountStr('');
    if (!isDonation) {
      setSelectedStudentId('');
      setStudentSearch('');
      setDescription('');
    } else {
      setDescription('General Donation');
    }
  };

  const orgTitle = config?.branding.title || 'LedgerSystem';
  const orgLogo = config?.branding.logo || DEFAULT_LOGO_URL;
  const titleFont = config?.branding.titleFont || 'Inter';
  const quickDescriptions = isDonation ? DONATION_COMMON_DESCRIPTIONS : STUDENT_COMMON_DESCRIPTIONS;
  const canProceedExternal = isDonation ? Boolean(resolvedExternalUrl) : Boolean(selectedStudent && resolvedExternalUrl);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl">
        {/* Top utility bar */}
        <div className="flex items-center justify-between mb-3 px-1">
          <button
            type="button"
            onClick={onBackToApp}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
          >
            {isSignedIn ? (
              <>
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Ledger</span>
              </>
            ) : (
              <>
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In to Account</span>
              </>
            )}
          </button>

          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Public Payment Portal • No Login Needed</span>
          </span>
        </div>

        {/* Main Card */}
        <div className="bg-white rounded-3xl shadow-xl border border-slate-200/80 overflow-hidden">
          {/* Header */}
          <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white">
            <div className="flex items-center gap-3.5">
              <img
                src={orgLogo}
                alt={orgTitle}
                onError={handleLogoImageError}
                className="w-12 h-12 rounded-2xl object-cover bg-white p-1 border border-white/20 shadow-sm shrink-0"
              />
              <div className="min-w-0 flex-1">
                <h1
                  className="text-xl font-bold text-white truncate"
                  style={{ fontFamily: titleFont }}
                >
                  {orgTitle}
                </h1>
                <p className="text-xs text-slate-300 mt-0.5">
                  Make a student account payment or a general donation — no login required
                </p>
              </div>
              {isSquareMode && (
                <span
                  className={`text-[10px] font-bold px-2.5 py-1 rounded-full border shrink-0 ${
                    isSandbox
                      ? 'bg-amber-400/20 text-amber-200 border-amber-300/30'
                      : 'bg-emerald-400/20 text-emerald-200 border-emerald-300/30'
                  }`}
                >
                  {isSandbox ? 'Sandbox Test' : 'Square Live'}
                </span>
              )}
            </div>
          </div>

          {/* Body */}
          <div className="p-6 space-y-5">
            {loadingConfig ? (
              <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500">
                <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
                <p className="text-sm font-medium">Loading payment portal...</p>
              </div>
            ) : configError ? (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold">Unable to Load Payment Portal</h3>
                    <p className="text-xs mt-1 text-rose-700">{configError}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-rose-200 hover:bg-rose-100 text-rose-800 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : paymentResult ? (
              /* ===================== PAYMENT / DONATION SUCCESS RECEIPT ===================== */
              <div className="space-y-5 text-center py-2 animate-in fade-in zoom-in-95">
                <div
                  className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto shadow-inner ${
                    paymentResult.paymentType === 'donation'
                      ? 'bg-rose-100 text-rose-600'
                      : 'bg-emerald-100 text-emerald-600'
                  }`}
                >
                  {paymentResult.paymentType === 'donation' ? (
                    <Heart className="w-8 h-8 fill-current" />
                  ) : (
                    <CheckCircle2 className="w-9 h-9" />
                  )}
                </div>

                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {paymentResult.paymentType === 'donation'
                      ? 'Thank You for Your Donation!'
                      : 'Payment Received!'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {paymentResult.paymentType === 'donation' ? (
                      <>
                        Your general donation to <strong>{orgTitle}</strong> has been received. Donations are not credited to any individual student account.
                      </>
                    ) : (
                      <>
                        Your payment has been credited directly to <strong>{paymentResult.studentName}</strong>&apos;s ledger.
                      </>
                    )}
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left space-y-2.5 text-xs">
                  <div className="flex justify-between items-center pb-2.5 border-b border-slate-200">
                    <span className="text-slate-500 font-medium">
                      {paymentResult.paymentType === 'donation' ? 'Donation Amount' : 'Amount Paid'}
                    </span>
                    <span className="text-lg font-extrabold text-emerald-600">
                      {formatCurrency(paymentResult.amount)}
                    </span>
                  </div>

                  {paymentResult.paymentType === 'donation' ? (
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 font-medium">Allocation</span>
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        <Heart className="w-3.5 h-3.5 text-rose-500" />
                        General Donation (No Student Account)
                      </span>
                    </div>
                  ) : (
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 font-medium">Student Credited</span>
                      <span className="font-bold text-slate-900 flex items-center gap-1.5">
                        <GraduationCap className="w-3.5 h-3.5 text-indigo-600" />
                        {paymentResult.studentName}
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between items-center gap-3">
                    <span className="text-slate-500 font-medium shrink-0">
                      {paymentResult.paymentType === 'donation' ? 'Designation / Note' : 'Payment Memo'}
                    </span>
                    <span className="font-semibold text-slate-800 text-right truncate">
                      {paymentResult.description}
                    </span>
                  </div>
                  {(paymentResult.receiptNumber || paymentResult.emailReceipt?.receiptNumber) && (
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 font-medium">Receipt Number</span>
                      <span className="font-mono tabular-nums text-[11px] font-bold text-slate-900 select-all">
                        {paymentResult.receiptNumber || paymentResult.emailReceipt?.receiptNumber}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 font-medium">Confirmation ID</span>
                    <span className="font-mono tabular-nums text-[11px] bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-700 select-all">
                      {paymentResult.squarePaymentId}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500 font-medium">Date &amp; Time</span>
                    <span className="text-slate-700 tabular-nums">{formatDateTime(paymentResult.date)}</span>
                  </div>
                  {paymentResult.cardDetails && (
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 font-medium">Payment Method</span>
                      <span className="text-slate-700 tabular-nums">
                        {paymentResult.cardDetails.brand} •••• {paymentResult.cardDetails.last4}
                      </span>
                    </div>
                  )}
                </div>

                {/* Automated Email Receipt Status */}
                {paymentResult.emailReceipt && paymentResult.emailReceipt.status !== 'disabled' && (
                  <div
                    className={`rounded-2xl border p-3.5 text-left flex items-start gap-2.5 text-xs ${
                      paymentResult.emailReceipt.status === 'queued'
                        ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                        : paymentResult.emailReceipt.status === 'failed'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {paymentResult.emailReceipt.status === 'queued' ? (
                      <MailCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : paymentResult.emailReceipt.status === 'failed' ? (
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <Mail className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 leading-relaxed">
                      {paymentResult.emailReceipt.status === 'queued' && (
                        <>
                          <div className="font-semibold text-emerald-900">
                            Email receipt sent automatically
                          </div>
                          <div className="text-[11px] text-emerald-800 mt-0.5">
                            An official receipt has been queued for{' '}
                            <strong className="font-semibold break-all">
                              {paymentResult.emailReceipt.recipientEmail}
                            </strong>
                            .
                          </div>
                        </>
                      )}
                      {paymentResult.emailReceipt.status === 'simulated' && (
                        <>
                          <div className="font-semibold text-slate-900">
                            Receipt generated (email test mode)
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            Generated for{' '}
                            <strong className="font-semibold break-all">
                              {paymentResult.emailReceipt.recipientEmail}
                            </strong>
                            . Outgoing SMTP is not yet configured in Settings, so you can also save a copy using Print Receipt below.
                          </div>
                        </>
                      )}
                      {paymentResult.emailReceipt.status === 'no_email' && (
                        <>
                          <div className="font-semibold text-slate-800">
                            No email address provided
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5">
                            Use Print Receipt below to save a copy for your records.
                          </div>
                        </>
                      )}
                      {paymentResult.emailReceipt.status === 'failed' && (
                        <>
                          <div className="font-semibold text-amber-900">
                            Receipt email could not be queued
                          </div>
                          <div className="text-[11px] text-amber-800 mt-0.5">
                            {paymentResult.emailReceipt.message}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Receipt</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForAnotherPayment}
                    className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                  >
                    {paymentResult.paymentType === 'donation' ? (
                      <>
                        <Heart className="w-4 h-4" />
                        <span>Make Another Contribution</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>Make Another Payment</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : !isSquareMode && !isUrlMode ? (
              /* ===================== NOT CONFIGURED STATE ===================== */
              <div className="p-5 bg-amber-50 border border-amber-200 rounded-2xl text-amber-900 space-y-2">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold">Online Payments Not Configured Yet</h3>
                    <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                      The organization treasurer has not enabled an online payment link or Square checkout in Settings yet. Please check back later or contact your administrator.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              /* ===================== ACTIVE PAYMENT / DONATION FORM ===================== */
              <form
                onSubmit={isSquareMode ? handleSquareSubmit : e => e.preventDefault()}
                className="space-y-4"
              >
                {errorMessage && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 flex items-start gap-2 text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* 0. Payment Type Switcher: Student Payment vs Make a Donation */}
                <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => handleSelectPaymentType('student')}
                    aria-pressed={!isDonation}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      !isDonation
                        ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4 shrink-0" />
                    <span>Student Payment</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectPaymentType('donation')}
                    aria-pressed={isDonation}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      isDonation
                        ? 'bg-white text-rose-700 shadow-sm border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Heart className={`w-4 h-4 shrink-0 ${isDonation ? 'fill-rose-500 text-rose-500' : ''}`} />
                    <span>Make a Donation</span>
                  </button>
                </div>

                {/* 1. Student Selection OR Donation Info Banner */}
                {isDonation ? (
                  <div className="bg-rose-50/70 border border-rose-200/80 rounded-2xl p-4 flex items-start gap-3">
                    <div className="p-2 bg-white rounded-xl border border-rose-200 text-rose-600 shrink-0">
                      <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-slate-900">
                        General Donation to {orgTitle}
                      </p>
                      <p className="text-[11px] text-slate-600 leading-relaxed flex items-start gap-1.5">
                        <Info className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                        <span>
                          Donations support the organization directly and are <strong>not</strong> automatically credited to any student account in the ledger.
                        </span>
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <GraduationCap className="w-4 h-4 text-indigo-600" />
                        <span>Select Student (Required)</span>
                      </label>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                        {students.length} Active {students.length === 1 ? 'Student' : 'Students'}
                      </span>
                    </div>

                    {students.length === 0 ? (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
                        No active students are currently listed. You can still switch to &ldquo;Make a Donation&rdquo; above, or contact your organization administrator.
                      </div>
                    ) : (
                      <div ref={dropdownRef} className="relative">
                        <button
                          type="button"
                          onClick={() => setDropdownOpen(prev => !prev)}
                          className={`w-full px-3.5 py-2.5 bg-white rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                            dropdownOpen
                              ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {selectedStudent ? (
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {selectedStudent.name}
                              </p>
                              {(selectedStudent.schoolLevel || selectedStudent.section || selectedStudent.graduationYear) && (
                                <p className="text-[11px] text-slate-500 truncate">
                                  {[
                                    selectedStudent.schoolLevel,
                                    selectedStudent.section,
                                    selectedStudent.graduationYear ? `Class of ${selectedStudent.graduationYear}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' • ')}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-sm text-slate-400">
                              Choose a student name...
                            </span>
                          )}
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                              dropdownOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        {dropdownOpen && (
                          <div className="absolute z-30 mt-1.5 w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
                            <div className="p-2 border-b border-slate-100 bg-slate-50/70">
                              <div className="relative">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                  type="text"
                                  autoFocus
                                  value={studentSearch}
                                  onChange={e => setStudentSearch(e.target.value)}
                                  placeholder="Search student name, section, or class..."
                                  className="w-full pl-8 pr-3 py-2 bg-white rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              </div>
                            </div>
                            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                              {filteredStudents.length === 0 ? (
                                <div className="p-4 text-center text-xs text-slate-400">
                                  No students match &ldquo;{studentSearch}&rdquo;
                                </div>
                              ) : (
                                filteredStudents.map(student => {
                                  const isSel = student.id === selectedStudentId;
                                  const meta = [
                                    student.schoolLevel,
                                    student.section,
                                    student.graduationYear ? `Class of ${student.graduationYear}` : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' • ');
                                  return (
                                    <button
                                      key={student.id}
                                      type="button"
                                      onClick={() => {
                                        setSelectedStudentId(student.id);
                                        setDropdownOpen(false);
                                        setStudentSearch('');
                                        setErrorMessage(null);
                                      }}
                                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                        isSel
                                          ? 'bg-indigo-50 text-indigo-900'
                                          : 'hover:bg-slate-50 text-slate-800'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold truncate">{student.name}</p>
                                        {meta && (
                                          <p className="text-[11px] text-slate-500 truncate">{meta}</p>
                                        )}
                                      </div>
                                      {isSel && (
                                        <Check className="w-4 h-4 text-indigo-600 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 2. Description / Memo */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-purple-600" />
                    <span>
                      {isDonation
                        ? 'Donation Designation / Note'
                        : `Payment Description / Memo ${isSquareMode ? '(Required)' : '(Optional)'}`}
                    </span>
                  </label>

                  <input
                    type="text"
                    required={isSquareMode && !isDonation}
                    maxLength={200}
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    placeholder={
                      isDonation
                        ? 'e.g., General Donation, Scholarship Fund, In Honor Of...'
                        : 'e.g., Annual Student Dues, Uniform Fee, Trip Deposit'
                    }
                    className="w-full px-3.5 py-2.5 bg-white rounded-xl border border-slate-200 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-purple-500"
                  />

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {quickDescriptions.map(desc => (
                      <button
                        key={desc}
                        type="button"
                        onClick={() => setDescription(desc)}
                        className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                          description === desc
                            ? isDonation
                              ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                              : 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {desc}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3. Amount */}
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <DollarSign className="w-4 h-4 text-emerald-600" />
                    <span>
                      {isDonation ? 'Donation Amount' : 'Payment Amount'} ({config?.payment.squareCurrency || 'USD'}){' '}
                      {isSquareMode ? '(Required)' : '(Optional)'}
                    </span>
                  </label>

                  {isDonation && (
                    <div className="grid grid-cols-4 gap-2">
                      {DONATION_QUICK_AMOUNTS.map(amt => {
                        const isSelected = parseFloat(amountStr) === amt;
                        return (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setAmountStr(amt.toFixed(2))}
                            className={`py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
                            }`}
                          >
                            ${amt}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-base">
                      $
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.50"
                      max="25000"
                      required={isSquareMode}
                      value={amountStr}
                      onChange={e => setAmountStr(e.target.value)}
                      placeholder="0.00"
                      className="w-full pl-8 pr-3.5 py-2.5 bg-white rounded-xl border border-slate-200 text-sm font-bold text-slate-900 outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                {/* 4A. Square Direct Card Checkout */}
                {isSquareMode && (
                  <>
                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-slate-600" />
                          <span>Card Information</span>
                        </label>
                        <span className="text-[10px] text-slate-500 flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Encrypted Square Checkout</span>
                        </span>
                      </div>

                      <div className="bg-white p-3 rounded-xl border border-slate-200 min-h-[92px] relative">
                        {sdkLoading && (
                          <div className="absolute inset-0 bg-white/90 rounded-xl flex items-center justify-center gap-2 text-xs text-slate-500 z-10">
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                            <span>Loading secure card form...</span>
                          </div>
                        )}
                        <div ref={cardContainerRef} id="public-square-card-container" className="w-full" />
                        {sdkError && !isSandbox && (
                          <p className="text-xs text-rose-600 mt-2">{sdkError}</p>
                        )}
                        {isSandbox && (
                          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-amber-800 bg-amber-50/70 px-2.5 py-1.5 rounded-lg border border-amber-200/60">
                            <span className="flex items-center gap-1 font-medium">
                              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                              <span>Sandbox Test Mode Active</span>
                            </span>
                            <span className="text-[10px] text-amber-700 font-semibold">
                              No real card charged
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {isDonation ? 'Donor Name (Optional)' : 'Payer Name (Optional)'}
                          </label>
                          <input
                            type="text"
                            maxLength={120}
                            value={payerName}
                            onChange={e => setPayerName(e.target.value)}
                            placeholder={isDonation ? 'Your name or leave anonymous' : 'Your full name'}
                            className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            {config?.payment.autoReceiptEnabled !== false
                              ? 'Email for Automated Receipt (Optional)'
                              : 'Receipt Email (Optional)'}
                          </label>
                          <input
                            type="email"
                            maxLength={160}
                            value={payerEmail}
                            onChange={e => setPayerEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>
                      {config?.payment.autoReceiptEnabled !== false && (
                        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span>
                            Enter your email above to automatically receive an official contribution receipt upon completion.
                          </span>
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || sdkLoading || (!isDonation && !selectedStudent)}
                      className={`w-full py-3.5 px-4 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold rounded-2xl text-sm flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer ${
                        isDonation
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-indigo-600 hover:bg-indigo-700'
                      }`}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{isDonation ? 'Processing Donation...' : 'Processing Payment...'}</span>
                        </>
                      ) : isDonation ? (
                        <>
                          <Heart className="w-4 h-4 fill-current" />
                          <span>
                            Donate {amountStr && parseFloat(amountStr) > 0 ? formatCurrency(parseFloat(amountStr)) : ''} to {orgTitle}
                          </span>
                        </>
                      ) : !selectedStudent ? (
                        <span>Select a Student Above to Pay</span>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>
                            Pay {amountStr && parseFloat(amountStr) > 0 ? formatCurrency(parseFloat(amountStr)) : ''} for {selectedStudent.name}
                          </span>
                        </>
                      )}
                    </button>
                  </>
                )}

                {/* 4B. External Payment Link Mode */}
                {isUrlMode && (
                  <div className="space-y-3 pt-1">
                    {(isDonation || selectedStudent) && (
                      <div
                        className={`p-3.5 rounded-2xl flex items-center justify-between gap-3 border ${
                          isDonation
                            ? 'bg-rose-50/70 border-rose-200'
                            : 'bg-indigo-50/70 border-indigo-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            className={`text-[11px] font-semibold uppercase tracking-wider ${
                              isDonation ? 'text-rose-700' : 'text-indigo-700'
                            }`}
                          >
                            {isDonation ? 'Donation Memo Reference' : 'Payment Memo Reference'}
                          </p>
                          <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                            {isDonation
                              ? description.trim() && description.trim().toLowerCase() !== 'general donation'
                                ? `General Donation — ${description.trim()}`
                                : 'General Donation'
                              : `${selectedStudent!.name}${description.trim() ? ` — ${description.trim()}` : ''}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleCopyMemo}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                            copiedMemo
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : isDonation
                              ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-100'
                              : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          {copiedMemo ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedMemo ? 'Copied' : 'Copy Memo'}</span>
                        </button>
                      </div>
                    )}

                    {canProceedExternal ? (
                      <a
                        href={resolvedExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`w-full py-3.5 px-4 text-white font-bold rounded-2xl text-sm flex items-center justify-center gap-2 shadow-sm transition-all ${
                          isDonation
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-indigo-600 hover:bg-indigo-700'
                        }`}
                      >
                        {isDonation ? (
                          <>
                            <Heart className="w-4 h-4 fill-current" />
                            <span>Continue to Payment Portal to Donate</span>
                          </>
                        ) : (
                          <>
                            <CreditCard className="w-4 h-4" />
                            <span>Continue to Payment Portal for {selectedStudent!.name}</span>
                          </>
                        )}
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="w-full py-3.5 px-4 bg-slate-200 text-slate-400 font-bold rounded-2xl text-sm cursor-not-allowed"
                      >
                        Select a Student Above to Continue
                      </button>
                    )}

                    <p className="text-[11px] text-center text-slate-500">
                      {isDonation
                        ? 'Include "General Donation" in the payment memo/note on the external portal. Donations are not automatically credited to any student account.'
                        : "Include the student's name in the payment memo/note on the external payment page so your payment is credited accurately."}
                    </p>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>

        {/* Footer note */}
        <p className="text-center text-[11px] text-slate-500 mt-4">
          Private account balances and family contact details are never shown on this public page.
        </p>
      </div>
    </div>
  );
};
