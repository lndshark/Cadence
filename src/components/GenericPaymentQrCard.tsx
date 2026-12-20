import React, { useEffect, useState } from 'react';
import {
  QrCode,
  Copy,
  Check,
  Download,
  CreditCard,
  ArrowUpRight,
  Settings,
  AlertCircle,
  FileImage,
  ShieldCheck,
} from 'lucide-react';
import { SiteSettings } from '../types/ledger';
import {
  generateQrCodeDataUrl,
  getPublicPaymentPortalUrl,
  downloadQrCode,
  downloadBrandedQrPoster,
} from '../utils/qrcode';

interface GenericPaymentQrCardProps {
  siteSettings: SiteSettings;
  variant: 'admin' | 'login';
  onOpenPublicPayment: () => void;
  onNavigateToSettings?: () => void;
}

export const GenericPaymentQrCard: React.FC<GenericPaymentQrCardProps> = ({
  siteSettings,
  variant,
  onOpenPublicPayment,
  onNavigateToSettings,
}) => {
  const publicUrl = getPublicPaymentPortalUrl();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const isSquareConfigured =
    siteSettings.paymentMethod === 'square' &&
    Boolean(siteSettings.squareApplicationId?.trim()) &&
    Boolean(siteSettings.squareLocationId?.trim());
  const isUrlConfigured =
    siteSettings.paymentMethod !== 'square' && Boolean(siteSettings.paymentUrl?.trim());
  const isPaymentConfigured = isSquareConfigured || isUrlConfigured;

  useEffect(() => {
    let active = true;
    generateQrCodeDataUrl(publicUrl, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'H',
    })
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(err => {
        console.error('Failed to generate public payment QR code:', err);
      });
    return () => {
      active = false;
    };
  }, [publicUrl]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const prefix = (siteSettings.title || 'LedgerSystem').replace(/[^a-zA-Z0-9]+/g, '_');
    downloadQrCode(qrDataUrl, `${prefix}_Public_Payment_QR.png`);
  };

  const handleDownloadPoster = async () => {
    if (!qrDataUrl) return;
    const prefix = (siteSettings.title || 'LedgerSystem').replace(/[^a-zA-Z0-9]+/g, '_');
    await downloadBrandedQrPoster({
      qrCodeDataUrl: qrDataUrl,
      paymentUrl: publicUrl,
      orgTitle: siteSettings.title || 'Student Account Payments',
      filename: `${prefix}_Public_Payment_Poster.png`,
    });
  };

  if (variant === 'login') {
    return (
      <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-6 flex flex-col justify-between h-full">
        <div className="space-y-4">
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200/70 text-[11px] font-bold text-indigo-700 mb-2">
              <QrCode className="w-3.5 h-3.5" />
              <span>No Login Required</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900">Quick Payment &amp; Donations</h2>
            <p className="text-xs text-slate-500 mt-1">
              Scan the QR code or open the link below to pay a student account or make a general donation directly.
            </p>
          </div>

          {/* QR Code Box */}
          <div className="flex flex-col items-center">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Public Student Payment QR Code"
                  className="w-40 h-40 object-contain rounded-lg"
                />
              ) : (
                <div className="w-40 h-40 flex items-center justify-center text-xs text-slate-400">
                  Generating QR...
                </div>
              )}
            </div>
            <span className="text-[11px] text-slate-500 mt-2 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Select student name on next screen</span>
            </span>
          </div>

          {/* Shareable Public URL */}
          <div className="flex items-center gap-1.5 p-2 bg-white rounded-xl border border-slate-200">
            <span
              className="flex-1 font-mono text-[11px] text-slate-700 truncate px-1.5 select-all"
              title={publicUrl}
            >
              {publicUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyUrl}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1 transition-colors shrink-0 ${
                copied
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
              title="Copy public payment link"
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Actions */}
        <div className="mt-4 space-y-2">
          <button
            type="button"
            onClick={onOpenPublicPayment}
            className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
          >
            <CreditCard className="w-4 h-4" />
            <span>Make a Payment Without Logging In</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDownloadQr}
            disabled={!qrDataUrl}
            className="w-full py-2 px-3 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl text-[11px] font-semibold transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download QR Code (PNG)</span>
          </button>
        </div>
      </div>
    );
  }

  // Admin Dashboard Card Variant
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
      <div className="p-5 sm:p-6 flex flex-col lg:flex-row items-start lg:items-center gap-5">
        {/* Left: Scannable QR Preview */}
        <div className="shrink-0 mx-auto lg:mx-0">
          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 shadow-xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Generic Public Student Payment QR Code"
                className="w-32 h-32 object-contain bg-white p-1.5 rounded-xl border border-slate-100"
              />
            ) : (
              <div className="w-32 h-32 flex items-center justify-center text-xs text-slate-400">
                Loading QR...
              </div>
            )}
          </div>
        </div>

        {/* Middle: Info + URL */}
        <div className="flex-1 min-w-0 space-y-3 w-full">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <QrCode className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>Public Student Payment QR Code &amp; Link</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Share this link or post the QR code for families and supporters to pay a student account or make a general donation without signing in.
              </p>
            </div>
            <span
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border shrink-0 ${
                isSquareConfigured
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : isUrlConfigured
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {isSquareConfigured
                ? `Square Checkout (${siteSettings.squareEnvironment === 'production' ? 'Live' : 'Sandbox'})`
                : isUrlConfigured
                ? 'External Payment Link Active'
                : 'Payment Method Not Set'}
            </span>
          </div>

          {!isPaymentConfigured && (
            <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Configure Square API or an external payment URL in Settings to accept payments from this link.</span>
              </div>
              {onNavigateToSettings && (
                <button
                  type="button"
                  onClick={onNavigateToSettings}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-colors"
                >
                  <Settings className="w-3 h-3" />
                  <span>Payment Settings</span>
                </button>
              )}
            </div>
          )}

          {/* Copyable URL row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 min-w-0">
              <span
                className="flex-1 font-mono text-xs text-indigo-700 truncate select-all"
                title={publicUrl}
              >
                {publicUrl}
              </span>
              <button
                type="button"
                onClick={handleCopyUrl}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border flex items-center gap-1 transition-colors shrink-0 ${
                  copied
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy URL'}</span>
              </button>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenPublicPayment}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Open Portal</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleDownloadQr}
                disabled={!qrDataUrl}
                className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                title="Download QR code image"
              >
                <Download className="w-3.5 h-3.5" />
                <span>QR PNG</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPoster}
                disabled={!qrDataUrl}
                className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                title="Download printable branded QR poster"
              >
                <FileImage className="w-3.5 h-3.5" />
                <span>Printable Poster</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
