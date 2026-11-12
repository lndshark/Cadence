import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  QrCode,
  Download,
  Printer,
  Copy,
  Check,
  ExternalLink,
  Wallet,
  AlertCircle,
  User as UserIcon,
  Sparkles,
  CreditCard,
} from 'lucide-react';
import { User, Student, SiteSettings } from '../../types/ledger';
import { formatCurrency } from '../../utils/formatters';
import {
  generateQrCodeDataUrl,
  resolvePaymentUrl,
  downloadQrCode,
  printPaymentSlip,
} from '../../utils/qrcode';
import { DEFAULT_LOGO_URL } from '../../constants/logo';

interface PaymentQrCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  initialStudentId?: string | null;
  siteSettings: SiteSettings;
  isAdmin?: boolean;
  onNavigateToSettings?: () => void;
  onPaySquare?: (studentId?: string | null) => void;
}

export const PaymentQrCodeModal: React.FC<PaymentQrCodeModalProps> = ({
  isOpen,
  onClose,
  user,
  initialStudentId,
  siteSettings,
  isAdmin = false,
  onNavigateToSettings,
  onPaySquare,
}) => {
  const students = useMemo(() => user.students || [], [user.students]);

  // Determine active student
  const [activeStudentId, setActiveStudentId] = useState<string>(() => {
    if (initialStudentId && students.some(s => s.id === initialStudentId)) {
      return initialStudentId;
    }
    return students.length > 0 ? students[0].id : '';
  });

  // Keep in sync if initialStudentId changes
  useEffect(() => {
    if (initialStudentId && students.some(s => s.id === initialStudentId)) {
      setActiveStudentId(initialStudentId);
    } else if (students.length > 0 && !students.some(s => s.id === activeStudentId)) {
      setActiveStudentId(students[0].id);
    }
  }, [initialStudentId, students]);

  const activeStudent: Student | undefined = useMemo(() => {
    return students.find(s => s.id === activeStudentId);
  }, [students, activeStudentId]);

  const activeBalance = activeStudent?.balance !== undefined ? activeStudent.balance : user.balance;

  const isSquare = siteSettings.paymentMethod === 'square';
  const isPaymentConfigured = isSquare
    ? !!siteSettings.squareApplicationId && !!siteSettings.squareLocationId
    : !!siteSettings.paymentUrl;

  // Resolve target payment URL
  const paymentUrl = useMemo(() => {
    if (isSquare) {
      const studentParam = activeStudent?.id ? `&studentId=${encodeURIComponent(activeStudent.id)}` : '';
      return `${window.location.origin}/?pay=square${studentParam}&userId=${encodeURIComponent(user.id)}`;
    }
    return resolvePaymentUrl(
      siteSettings.paymentUrl || '',
      activeStudent ? { id: activeStudent.id, name: activeStudent.name } : null,
      activeBalance,
      { id: user.id, name: user.name }
    );
  }, [siteSettings.paymentUrl, isSquare, activeStudent, activeBalance, user]);

  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  // Generate QR Code whenever payment URL or active student changes
  useEffect(() => {
    let isMounted = true;
    async function makeQr() {
      if (!paymentUrl) {
        setQrCodeDataUrl('');
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const url = await generateQrCodeDataUrl(paymentUrl, {
          width: 400,
          margin: 2,
          errorCorrectionLevel: 'H',
        });
        if (isMounted) {
          setQrCodeDataUrl(url);
          setLoading(false);
        }
      } catch (err) {
        console.error('Error generating QR code:', err);
        if (isMounted) {
          setLoading(false);
        }
      }
    }
    makeQr();
    return () => {
      isMounted = false;
    };
  }, [paymentUrl]);

  if (!isOpen) return null;

  const handleCopyLink = async () => {
    if (!paymentUrl) return;
    try {
      await navigator.clipboard.writeText(paymentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleDownloadQr = () => {
    if (!qrCodeDataUrl) return;
    const studentLabel = activeStudent ? activeStudent.name.replace(/\s+/g, '_') : user.name.replace(/\s+/g, '_');
    downloadQrCode(qrCodeDataUrl, `${studentLabel}_Payment_QR_Code`);
  };

  const handlePrintSlip = () => {
    if (!qrCodeDataUrl) return;
    printPaymentSlip({
      studentName: activeStudent?.name || user.name,
      studentDetails: activeStudent
        ? `${activeStudent.schoolLevel || ''}${activeStudent.section ? ` • ${activeStudent.section}` : ''}${
            activeStudent.graduationYear ? ` • Class of ${activeStudent.graduationYear}` : ''
          }`
        : 'Registered Account Member',
      parentName: user.name,
      parentEmail: user.email || 'None',
      balance: activeBalance,
      paymentUrl,
      qrCodeDataUrl,
      orgTitle: siteSettings.title || 'Student Account Payment Slip',
      orgLogo: siteSettings.logo || DEFAULT_LOGO_URL,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 max-w-lg w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-indigo-50/80 via-white to-purple-50/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <span>Student Payment QR Code</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                  Instant Scan
                </span>
              </h3>
              <p className="text-xs text-slate-500">
                Direct phone camera scanning for parents & families
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Multi-student selection tabs if account has multiple students */}
          {students.length > 1 && (
            <div>
              <label className="block text-2xs font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                Select Student Account
              </label>
              <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100/90 rounded-2xl">
                {students.map(s => {
                  const isActive = s.id === activeStudentId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveStudentId(s.id)}
                      className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                        isActive
                          ? 'bg-white text-indigo-700 shadow-xs border border-indigo-100 font-bold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <UserIcon className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="truncate">{s.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Student Info & Balance Banner */}
          <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-slate-900 text-base truncate">
                  {activeStudent?.name || user.name}
                </span>
                {activeStudent?.section && (
                  <span className="text-[10px] bg-slate-200 text-slate-700 font-medium px-2 py-0.5 rounded-md">
                    {activeStudent.section}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                Parent/Account: <span className="font-medium text-slate-700">{user.name}</span>
                {activeStudent?.schoolLevel && ` • ${activeStudent.schoolLevel}`}
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="block text-2xs uppercase tracking-wider font-semibold text-slate-400">
                {activeBalance < 0 ? 'Amount Owed' : 'Balance'}
              </span>
              <span
                className={`text-lg font-black ${
                  activeBalance < 0
                    ? 'text-rose-600'
                    : activeBalance > 0
                    ? 'text-emerald-600'
                    : 'text-slate-700'
                }`}
              >
                {formatCurrency(activeBalance)}
              </span>
            </div>
          </div>

          {/* Missing Payment URL / Square Credentials Warning */}
          {!isPaymentConfigured ? (
            <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 text-amber-900 space-y-2 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-amber-900">
                    {isSquare ? 'Square Payments API Not Configured' : 'Payment Link Not Configured'}
                  </h4>
                  <p className="text-amber-800 text-[11px] mt-0.5 leading-relaxed">
                    {isSquare
                      ? 'Square Application ID and Location ID have not been supplied in Settings yet. An administrator or treasurer needs to configure them.'
                      : 'The online payment URL has not been set yet. An administrator or treasurer needs to configure the payment link (e.g. PayPal, Square, SchoolPay, Stripe) in Settings.'}
                  </p>
                </div>
              </div>
              {isAdmin && onNavigateToSettings && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToSettings();
                    }}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl text-xs transition-colors flex items-center gap-1.5"
                  >
                    <span>Go to Settings to Configure {isSquare ? 'Square' : 'Payment URL'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* QR Code Container */}
              <div className="flex flex-col items-center justify-center p-6 bg-gradient-to-b from-slate-50 to-indigo-50/30 rounded-3xl border border-slate-200/90 shadow-inner">
                <div className="relative bg-white p-4 rounded-2xl shadow-md border border-slate-200/80">
                  {loading ? (
                    <div className="w-52 h-52 flex items-center justify-center">
                      <div className="animate-spin rounded-full h-8 w-8 border-2 border-indigo-600 border-t-transparent" />
                    </div>
                  ) : qrCodeDataUrl ? (
                    <img
                      src={qrCodeDataUrl}
                      alt={`Payment QR Code for ${activeStudent?.name || user.name}`}
                      className="w-52 h-52 object-contain rounded-lg"
                    />
                  ) : (
                    <div className="w-52 h-52 flex items-center justify-center text-slate-400 text-xs">
                      Failed to render QR Code
                    </div>
                  )}

                  {/* Corner indicator */}
                  <div className="absolute -bottom-2.5 -right-2.5 bg-indigo-600 text-white p-1.5 rounded-xl shadow-md">
                    <Sparkles className="w-3.5 h-3.5" />
                  </div>
                </div>

                {/* Scan Instructions */}
                <div className="mt-4 text-center">
                  <p className="text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5">
                    <span>Point phone camera at QR code to pay directly</span>
                  </p>
                  <p className="text-2xs text-slate-500 mt-0.5 max-w-xs">
                    {isSquare
                      ? 'Opens the in-app Square payment form prefilled with student details and payment memo capture.'
                      : 'Parents can scan this code with standard iOS Camera or Android Camera to open the payment portal without typing URLs.'}
                  </p>
                </div>

                {/* If Square is enabled and onPaySquare callback provided, show instant Pay button */}
                {isSquare && onPaySquare && (
                  <div className="mt-3.5 w-full max-w-xs">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onPaySquare(activeStudent?.id || null);
                      }}
                      className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 shadow-xs transition-colors"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>Pay Online with Square Now</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Direct Link Preview & Copy */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-2xs text-slate-500 font-semibold px-1">
                  <span>{isSquare ? 'In-App Square Payment Link' : 'Direct Configured Payment URL'}</span>
                  <span className="text-emerald-700 font-bold flex items-center gap-1">
                    {isSquare ? 'Square API Active' : 'Direct Link Active'}
                  </span>
                </div>
                <div className="flex items-center gap-2 p-2.5 bg-slate-50 rounded-2xl border border-slate-200">
                  <Wallet className="w-4 h-4 text-indigo-600 shrink-0" />
                  <a
                    href={paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 font-mono text-2xs text-indigo-700 hover:text-indigo-900 truncate hover:underline"
                    title={paymentUrl}
                  >
                    {paymentUrl}
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className={`px-2.5 py-1 text-2xs font-bold rounded-lg border transition-all flex items-center gap-1 ${
                      copied
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-slate-700 hover:text-indigo-600 border-slate-200 hover:border-indigo-300'
                    }`}
                    title="Copy payment URL to clipboard"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                  <a
                    href={paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1 text-slate-400 hover:text-indigo-600"
                    title="Open link in new tab"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!qrCodeDataUrl}
              onClick={handleDownloadQr}
              className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 font-semibold rounded-xl text-xs border border-slate-200 transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
              title="Download high-resolution QR Code image"
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>Download Image (PNG)</span>
            </button>
            <button
              type="button"
              disabled={!qrCodeDataUrl}
              onClick={handlePrintSlip}
              className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 font-semibold rounded-xl text-xs border border-slate-200 transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
              title="Print printable card slip for parent mail or handouts"
            >
              <Printer className="w-3.5 h-3.5 text-slate-600" />
              <span>Print Slip</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-xl text-xs transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
