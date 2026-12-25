import React, { useState, useEffect } from 'react';
import {
  Settings,
  Mail,
  Send,
  Database,
  Eye,
  EyeOff,
  CheckCircle,
  Upload,
  Trash2,
  Image as ImageIcon,
  Globe,
  Sparkles,
  FileSpreadsheet,
  Layers,
  Check,
  QrCode,
  ExternalLink,
  Calendar,
  GraduationCap,
  CreditCard,
  Lock,
  ShieldCheck,
  Key,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Package,
  Music,
  Copy,
  UserCheck,
  TrendingUp,
  Bell,
} from 'lucide-react';
import { SiteSettings, User } from '../types/ledger';
import { DEFAULT_LOGO_URL, handleLogoImageError } from '../constants/logo';
import {
  apiSendEmail,
  apiUploadLogo,
  apiRemoveLogo,
  apiTestSquareConnection,
  getCalendarFeedUrl,
} from '../services/api';
import { THEME_PALETTES, THEME_STYLES, ThemeStyleId } from './ThemeStyles';
import { BackupRestoreManager } from './BackupRestoreManager';
import { generateQrCodeDataUrl } from '../utils/qrcode';
import { getSchoolYearInfo } from '../utils/schoolYear';

interface SettingsViewProps {
  settings: SiteSettings;
  onSaveSettings: (settings: Partial<SiteSettings>) => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onReloadData?: () => Promise<void>;
  activeUser?: User | null;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSaveSettings,
  onShowToast,
  onReloadData,
  activeUser,
}) => {
  const [formData, setFormData] = useState<SiteSettings>({ ...settings });
  const [showPassword, setShowPassword] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [paymentQrPreview, setPaymentQrPreview] = useState<string>('');

  // Square Settings State
  const [testingSquare, setTestingSquare] = useState(false);
  const [squareStatus, setSquareStatus] = useState<{
    success: boolean;
    message: string;
    merchantName?: string;
    locationName?: string;
  } | null>(null);
  const [showSquareToken, setShowSquareToken] = useState(false);

  const schoolYearInfo = getSchoolYearInfo(formData.schoolYearStart || '08-01');

  useEffect(() => {
    setFormData({ ...settings });
  }, [settings]);

  useEffect(() => {
    let active = true;
    const isSquare = formData.paymentMethod === 'square';
    const targetUrl = isSquare
      ? `${window.location.origin}/?pay=square`
      : (formData.paymentUrl || '').trim();

    if (!targetUrl) {
      setPaymentQrPreview('');
      return;
    }
    generateQrCodeDataUrl(targetUrl, { width: 180, margin: 1 })
      .then(url => {
        if (active) setPaymentQrPreview(url);
      })
      .catch(() => {
        if (active) setPaymentQrPreview('');
      });
    return () => {
      active = false;
    };
  }, [formData.paymentUrl, formData.paymentMethod]);

  const handleTestSquareConnection = async () => {
    if (!formData.squareAccessToken?.trim() || !formData.squareLocationId?.trim()) {
      onShowToast('Please provide both Square Access Token and Location ID to test.', 'error');
      return;
    }
    setTestingSquare(true);
    setSquareStatus(null);
    try {
      const res = await apiTestSquareConnection({
        squareAccessToken: formData.squareAccessToken.trim(),
        squareLocationId: formData.squareLocationId.trim(),
        squareEnvironment: formData.squareEnvironment || 'sandbox',
      });
      setSquareStatus({
        success: true,
        message: res.message,
        merchantName: res.merchantName,
        locationName: res.locationName,
      });
      onShowToast('Square connection verified successfully!', 'success');
    } catch (err: any) {
      setSquareStatus({
        success: false,
        message: err.message || 'Square connection test failed.',
      });
      onShowToast(err.message || 'Square connection test failed.', 'error');
    } finally {
      setTestingSquare(false);
    }
  };

  const handleFillSandboxSample = () => {
    setFormData(prev => ({
      ...prev,
      paymentMethod: 'square',
      squareEnvironment: 'sandbox',
      squareApplicationId: 'sandbox-sq0idb-demo-app-12345',
      squareAccessToken: 'sandbox-sq0atp-demo-access-token-98765',
      squareLocationId: 'L_SANDBOX_DEMO_CAMPUS',
      squareCurrency: 'USD',
    }));
    onShowToast('Loaded sample Square sandbox credentials.', 'info');
  };

  const handleCopyCalendarFeedUrl = async () => {
    const feedUrl = getCalendarFeedUrl();
    try {
      await navigator.clipboard.writeText(feedUrl);
      onShowToast('Calendar subscription URL copied to clipboard.', 'success');
    } catch {
      onShowToast('Unable to copy automatically — please select and copy the URL.', 'info');
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      onShowToast('Logo file must be less than 3 MB', 'error');
      return;
    }

    setUploadingLogo(true);
    try {
      const url = await apiUploadLogo(file);
      setFormData(prev => ({ ...prev, logo: url }));
      await onSaveSettings({ logo: url });
      onShowToast('Logo & favicon updated successfully!', 'success');
    } catch (err: any) {
      onShowToast(`Failed to upload logo: ${err.message}`, 'error');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    try {
      await apiRemoveLogo();
      setFormData(prev => ({ ...prev, logo: '' }));
      await onSaveSettings({ logo: '' });
      onShowToast('Logo removed and default favicon restored.', 'info');
    } catch (err: any) {
      onShowToast(`Failed to remove logo: ${err.message}`, 'error');
    }
  };

  const handleThemeStyleChange = async (styleId: ThemeStyleId) => {
    const config = THEME_STYLES[styleId];
    const newSettings: Partial<SiteSettings> = {
      themeStyle: styleId,
    };

    // Apply native signature font & accent when switching preset
    if (styleId === 'google') {
      newSettings.colorTheme = 'googleBlue';
      newSettings.titleFont = "'Roboto', sans-serif";
    } else if (styleId === 'apple') {
      newSettings.colorTheme = 'appleBlue';
      newSettings.titleFont = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
    } else {
      newSettings.colorTheme = 'blue';
      newSettings.titleFont = 'Inter';
    }

    setFormData(prev => ({ ...prev, ...newSettings }));
    await onSaveSettings(newSettings);
    onShowToast(`Visual Theme changed to ${config.name}!`, 'success');
  };

  const handleThemeChange = async (newTheme: string) => {
    setFormData(prev => ({ ...prev, colorTheme: newTheme }));
    await onSaveSettings({ colorTheme: newTheme });
    onShowToast(`Accent Theme switched to ${THEME_PALETTES[newTheme]?.label || newTheme}`, 'info');
  };

  const handleFontChange = async (newFont: string) => {
    setFormData(prev => ({ ...prev, titleFont: newFont }));
    await onSaveSettings({ titleFont: newFont });
    onShowToast('Typography font updated.', 'info');
  };

  const handleExportModeChange = async (mode: 'detail' | 'summary') => {
    setFormData(prev => ({ ...prev, csvExportDetailMode: mode }));
    await onSaveSettings({ ...formData, csvExportDetailMode: mode });
    onShowToast(
      mode === 'detail'
        ? 'CSV export format set to Full Detail (all transactions & line items)'
        : 'CSV export format set to Summarized Balances (student & account totals)',
      'success'
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings(formData);
    onShowToast('Settings saved successfully', 'success');
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await apiSendEmail({
        to: formData.treasurerEmail || 'test@example.com',
        toName: formData.treasurerName || 'Treasurer',
        subject: `SMTP Connectivity Verification - ${formData.title}`,
        message: 'This is a test message confirming your server-side SMTP configuration.',
        waitForSend: true,
        priority: 1,
      });
      if (res.simulated) {
        onShowToast('SMTP not configured on server; simulated email logged.', 'info');
      } else {
        onShowToast('Test email sent successfully!', 'success');
      }
    } catch (err: any) {
      onShowToast(`Email delivery test failed: ${err.message}`, 'error');
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300 max-w-4xl">
      <div>
        <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
          <Settings className="w-6 h-6 text-slate-600" />
          <span>System Settings & Configuration</span>
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Branding, organization details, server SMTP credentials, and database backups
        </p>
      </div>

      <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* General Branding */}
          <div className="space-y-5">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>Visual Theme & Design System</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Completely transforms the visual styling, card geometry, typography, and navigation aesthetic across the application without breaking any layout or financial features.
              </p>
            </div>

            {/* 3 Theme Presets Cards: Classic, Google, Apple */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {(Object.keys(THEME_STYLES) as ThemeStyleId[]).map(styleId => {
                const config = THEME_STYLES[styleId];
                const isSelected = (formData.themeStyle || 'classic') === styleId;

                return (
                  <button
                    type="button"
                    key={styleId}
                    onClick={() => handleThemeStyleChange(styleId)}
                    className={`relative p-4 rounded-2xl border text-left transition-all flex flex-col justify-between group ${
                      isSelected
                        ? 'bg-white border-indigo-600 ring-2 ring-indigo-500/20 shadow-md'
                        : 'bg-slate-50/70 hover:bg-white border-slate-200/80 hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    <div>
                      {/* Top Header of Card: Title & Badge */}
                      <div className="flex items-start justify-between gap-2 mb-2.5">
                        <div>
                          <div className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors flex items-center gap-1.5">
                            <span>{config.name}</span>
                          </div>
                          <span className="text-[10px] font-semibold text-slate-500 block">
                            {config.badge}
                          </span>
                        </div>

                        <div className="flex items-center">
                          {isSelected ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-white bg-indigo-600 px-2 py-0.5 rounded-full shadow-2xs">
                              <Check className="w-3 h-3" />
                              <span>Active</span>
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400 group-hover:text-indigo-600 font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200">
                              Select
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Visual Mockup Box */}
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs mb-3 space-y-1.5 overflow-hidden">
                        {/* Mockup Header Simulation */}
                        {styleId === 'google' ? (
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                            <div className="flex items-center gap-1">
                              <div className="h-1 w-8 rounded-full flex overflow-hidden">
                                <div className="w-1/4 bg-[#1a73e8]"></div>
                                <div className="w-1/4 bg-[#ea4335]"></div>
                                <div className="w-1/4 bg-[#fbbc04]"></div>
                                <div className="w-1/4 bg-[#34a853]"></div>
                              </div>
                              <span className="text-[9px] font-medium text-slate-700">Workspace</span>
                            </div>
                            <span className="text-[8px] bg-[#c2e7ff] text-[#001d35] font-bold px-1.5 py-0.2 rounded-full">
                              M3 Pill
                            </span>
                          </div>
                        ) : styleId === 'apple' ? (
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                            <div className="flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#ff5f56]"></span>
                              <span className="w-1.5 h-1.5 rounded-full bg-[#ffbd2e]"></span>
                              <span className="w-1.5 h-1.5 rounded-full bg-[#27c93f]"></span>
                            </div>
                            <span className="text-[8px] text-slate-600 font-medium">macOS Glass</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                            <span className="text-[9px] font-bold text-slate-800">Pro Ledger</span>
                            <span className="text-[8px] bg-slate-900 text-white font-semibold px-1.5 py-0.2 rounded">
                              Navy
                            </span>
                          </div>
                        )}

                        {/* Miniature layout preview */}
                        <div className="flex gap-1.5 h-10">
                          {/* Mini sidebar */}
                          <div
                            className={`w-1/3 rounded-lg p-1 flex flex-col justify-between ${
                              styleId === 'google'
                                ? 'bg-[#f0f4f9] border border-[#e0e2ec]'
                                : styleId === 'apple'
                                ? 'bg-[#f5f5f7] border border-slate-200'
                                : 'bg-slate-900 text-white'
                            }`}
                          >
                            <div
                              className={`h-2 rounded-full w-full ${
                                styleId === 'google'
                                  ? 'bg-[#c2e7ff]'
                                  : styleId === 'apple'
                                  ? 'bg-[#0071e3]'
                                  : 'bg-blue-600'
                              }`}
                            ></div>
                            <div className="h-1.5 rounded-full bg-slate-200/50 w-2/3"></div>
                          </div>

                          {/* Mini card */}
                          <div
                            className={`flex-1 rounded-lg p-1.5 flex flex-col justify-between ${
                              styleId === 'google'
                                ? 'bg-white border border-[#e0e2ec] shadow-2xs rounded-xl'
                                : styleId === 'apple'
                                ? 'bg-white border border-slate-100 shadow-2xs rounded-xl'
                                : 'bg-white border border-slate-200'
                            }`}
                          >
                            <div className="h-2 rounded bg-slate-100 w-1/2"></div>
                            <div
                              className={`h-2.5 rounded-full w-3/4 ${
                                styleId === 'google'
                                  ? 'bg-[#1a73e8]'
                                  : styleId === 'apple'
                                  ? 'bg-[#0071e3]'
                                  : 'bg-blue-600'
                              }`}
                            ></div>
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-600 leading-relaxed mb-3">
                        {config.description}
                      </p>
                    </div>

                    {/* Color Dots */}
                    <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200/60">
                      <span className="text-[10px] text-slate-400 font-medium mr-1">Palette:</span>
                      {config.brandColors.map((hex, i) => (
                        <span
                          key={i}
                          className="w-3 h-3 rounded-full border border-slate-200 shrink-0 shadow-2xs"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Title, Font & Accent Theme Selectors */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  System Title
                </label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={e => setFormData({ ...formData, title: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Typography Font
                </label>
                <select
                  value={formData.titleFont || 'Inter'}
                  onChange={e => handleFontChange(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white cursor-pointer"
                >
                  <option value="Inter">Inter (Clean Modern)</option>
                  <option value="'Roboto', sans-serif">Roboto (Google Standard)</option>
                  <option value="-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif">
                    SF Pro / Apple System
                  </option>
                  <option value="'Playfair Display', serif">Playfair Display (Serif)</option>
                  <option value="'Montserrat', sans-serif">Montserrat</option>
                  <option value="'Merriweather', serif">Merriweather</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Color Accent Theme
                </label>
                <select
                  value={formData.colorTheme || 'blue'}
                  onChange={e => handleThemeChange(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none bg-white cursor-pointer font-medium"
                >
                  <option value="blue">Sapphire Blue (Classic Default)</option>
                  <option value="googleBlue">Google Blue (#1a73e8)</option>
                  <option value="appleBlue">Apple System Blue (#0071e3)</option>
                  <option value="emerald">Emerald Forest</option>
                  <option value="indigo">Royal Indigo</option>
                  <option value="rose">Crimson Rose</option>
                  <option value="amber">Warm Amber</option>
                  <option value="slate">Modern Slate</option>
                </select>
              </div>
            </div>

            {/* Interactive Color Accent Swatches */}
            <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-200 space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Quick Theme Palettes (Click to switch accent instantly):
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2">
                {Object.values(THEME_PALETTES).map(palette => {
                  const isSelected = (formData.colorTheme || 'blue') === palette.name;
                  return (
                    <button
                      type="button"
                      key={palette.name}
                      onClick={() => handleThemeChange(palette.name)}
                      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold border transition-all text-left ${
                        isSelected
                          ? 'bg-white shadow-xs border-slate-400 ring-2 ring-offset-1 ring-slate-800'
                          : 'bg-white/80 hover:bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs"
                        style={{ backgroundColor: palette.primary }}
                      />
                      <span className="truncate text-[10px]">{palette.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  <span>Fiscal Year Start (MM-DD)</span>
                </label>
                <input
                  type="text"
                  placeholder="07-01"
                  value={formData.fiscalYearStart || '07-01'}
                  onChange={e => setFormData({ ...formData, fiscalYearStart: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Accounting & ledger fiscal period boundaries and financial reporting.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-indigo-600" />
                  <span>School Year Start (MM-DD)</span>
                </label>
                <input
                  type="text"
                  placeholder="08-01"
                  value={formData.schoolYearStart || '08-01'}
                  onChange={e => setFormData({ ...formData, schoolYearStart: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Determines academic year cohorts for Senior Closeout and Middle School graduation.
                </p>
              </div>
            </div>

            {/* School Year Info Live Preview Card */}
            <div className="p-3.5 bg-gradient-to-r from-indigo-50/80 to-purple-50/60 border border-indigo-100 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Active School Year: {schoolYearInfo.schoolYearLabel}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded-full border border-indigo-200">
                      Starts {formData.schoolYearStart || '08-01'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Senior Class Cohort: <strong className="text-indigo-900 font-bold">Class of {schoolYearInfo.seniorGradYear}</strong> • Rising Middle School: <strong className="text-purple-900 font-bold">Class of {schoolYearInfo.msTargetGradYear}</strong>
                  </p>
                </div>
              </div>
            </div>

            {/* Online Payment Method & Gateway Configuration */}
            <div className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-indigo-100 text-indigo-700 rounded-xl">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                      <span>Online Payment Options</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        formData.paymentMethod === 'square'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : 'bg-blue-100 text-blue-800 border border-blue-200'
                      }`}>
                        {formData.paymentMethod === 'square' ? 'Square API Active' : 'Payment Link'}
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500">
                      Configure how parents and students pay online via links, QR codes, or integrated Square checkout.
                    </p>
                  </div>
                </div>

                {/* Method Selector Tabs */}
                <div className="inline-flex rounded-xl bg-slate-200/70 p-1 border border-slate-300/50 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, paymentMethod: 'url' })}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all ${
                      formData.paymentMethod !== 'square'
                        ? 'bg-white text-slate-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Payment Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, paymentMethod: 'square' })}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all ${
                      formData.paymentMethod === 'square'
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Square Payments API</span>
                  </button>
                </div>
              </div>

              {/* METHOD 1: SQUARE PAYMENTS API */}
              {formData.paymentMethod === 'square' ? (
                <div className="space-y-4 pt-1 animate-in fade-in">
                  <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-2xl flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                    <div className="text-xs text-indigo-900 space-y-1">
                      <p className="font-bold">
                        Square Payments API Integration
                      </p>
                      <p className="text-[11px] text-indigo-800/80 leading-relaxed">
                        Parents pay directly inside the app without leaving for third-party websites. The payment form captures the <strong>Student Name</strong> and <strong>Description of Payment</strong> so you (the treasurer) can automatically and accurately credit transactions to the student's ledger.
                      </p>
                    </div>
                  </div>

                  {/* Square Credentials Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Square Environment */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Square Environment
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, squareEnvironment: 'sandbox' })}
                          className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                            (formData.squareEnvironment || 'sandbox') === 'sandbox'
                              ? 'bg-amber-50 border-amber-300 text-amber-800 ring-2 ring-amber-400/20'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span>Sandbox (Testing)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, squareEnvironment: 'production' })}
                          className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                            formData.squareEnvironment === 'production'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 ring-2 ring-emerald-400/20'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span>Production (Live)</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Use Sandbox for testing with test cards before accepting live funds.
                      </p>
                    </div>

                    {/* Square Currency */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Currency
                      </label>
                      <select
                        value={formData.squareCurrency || 'USD'}
                        onChange={e => setFormData({ ...formData, squareCurrency: e.target.value })}
                        className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-xs font-medium text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value="USD">USD ($) - United States Dollar</option>
                        <option value="CAD">CAD (C$) - Canadian Dollar</option>
                        <option value="GBP">GBP (£) - British Pound</option>
                        <option value="AUD">AUD (A$) - Australian Dollar</option>
                        <option value="EUR">EUR (€) - Euro</option>
                      </select>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Must match your Square merchant account deposit currency.
                      </p>
                    </div>

                    {/* Square Application ID */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Square Application ID
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. sandbox-sq0idb-..."
                        value={formData.squareApplicationId || ''}
                        onChange={e => setFormData({ ...formData, squareApplicationId: e.target.value.trim() })}
                        className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Found in Square Developer Portal under your application credentials.
                      </p>
                    </div>

                    {/* Square Location ID */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Square Location ID
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. LXXXXXXXXXXXX"
                        value={formData.squareLocationId || ''}
                        onChange={e => setFormData({ ...formData, squareLocationId: e.target.value.trim() })}
                        className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Location ID of the specific business or booster club account location.
                      </p>
                    </div>

                    {/* Square Access Token */}
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                        <span>Square Access Token</span>
                        <button
                          type="button"
                          onClick={() => setShowSquareToken(!showSquareToken)}
                          className="text-[11px] text-indigo-600 hover:text-indigo-700 flex items-center gap-1 font-normal"
                        >
                          {showSquareToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          <span>{showSquareToken ? 'Hide Token' : 'Show Token'}</span>
                        </button>
                      </label>
                      <input
                        type={showSquareToken ? 'text' : 'password'}
                        placeholder="e.g. sq0atp-... or EAAA..."
                        value={formData.squareAccessToken || ''}
                        onChange={e => setFormData({ ...formData, squareAccessToken: e.target.value.trim() })}
                        className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-xs font-mono text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        Your secret Square OAuth or Sandbox Access Token used to securely authorize charges.
                      </p>
                    </div>
                  </div>

                  {/* Test Connection Button & Status */}
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleTestSquareConnection}
                        disabled={testingSquare}
                        className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs"
                      >
                        {testingSquare ? (
                          <>
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying Connection...</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Test Square Connection</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleFillSandboxSample}
                        className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-colors"
                        title="Fill sample sandbox credentials for quick local testing"
                      >
                        Sample Credentials
                      </button>
                    </div>

                    {squareStatus && (
                      <div className={`px-3 py-1.5 rounded-xl border text-xs flex items-center gap-2 ${
                        squareStatus.success
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                      }`}>
                        {squareStatus.success ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        )}
                        <span>{squareStatus.message}</span>
                      </div>
                    )}
                  </div>

                  {/* Live QR Code Preview for Square Payment Form */}
                  {paymentQrPreview && (
                    <div className="mt-2 p-3 bg-white border border-slate-200 rounded-2xl flex items-center gap-3">
                      <div className="p-1.5 bg-slate-50 rounded-xl shadow-2xs border border-slate-100 shrink-0">
                        <img
                          src={paymentQrPreview}
                          alt="Square Online Payment QR Code"
                          className="w-14 h-14 object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <QrCode className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Student Payment QR Code (Square Payments API)</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          Links directly to in-app payment form: {window.location.origin}/?pay=square
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Automated Public Payment Portal Email Receipts */}
                  <div className="pt-3 border-t border-slate-200 space-y-3">
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        id="publicReceiptAutoSend"
                        checked={formData.publicReceiptAutoSend !== false}
                        onChange={e =>
                          setFormData({ ...formData, publicReceiptAutoSend: e.target.checked })
                        }
                        className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <label
                          htmlFor="publicReceiptAutoSend"
                          className="text-xs font-bold text-slate-800 cursor-pointer flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>Automatically Email Contribution Receipts (Public Payment Portal)</span>
                        </label>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          When a supporter enters their email address and completes a donation or student payment via the Public Payment Portal, automatically generate and dispatch an official receipt email.
                        </p>
                      </div>
                    </div>

                    {formData.publicReceiptAutoSend !== false && (
                      <div className="pl-7 space-y-2">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Receipt Footer / Tax Acknowledgment Note
                          </label>
                          <textarea
                            rows={2}
                            maxLength={600}
                            value={formData.publicReceiptFooter ?? ''}
                            onChange={e =>
                              setFormData({ ...formData, publicReceiptFooter: e.target.value })
                            }
                            placeholder="e.g., Thank you for supporting our program! Please retain this email receipt for your records (501(c)(3) EIN: XX-XXXXXXX)."
                            className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                          />
                          <p className="text-[11px] text-slate-500 mt-1">
                            Included at the bottom of every automated Public Payment Portal email receipt.
                            {!formData.smtpHost?.trim() && (
                              <span className="text-amber-700 font-medium">
                                {' '}Configure SMTP settings below to deliver receipts to live inboxes.
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* METHOD 2: PAYMENT LINK (EXTERNAL URL) */
                <div className="space-y-3 pt-1 animate-in fade-in">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <QrCode className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Online Payment Link URL (QR Code Source)</span>
                      </span>
                      {formData.paymentUrl && (
                        <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          QR Generated
                        </span>
                      )}
                    </label>
                    <input
                      type="url"
                      placeholder="https://paypal.me/... or https://square.link/..."
                      value={formData.paymentUrl || ''}
                      onChange={e => setFormData({ ...formData, paymentUrl: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                    />
                    <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                      A high-resolution QR code is automatically generated for each student account linking directly to this payment portal so parents can scan with their phone camera to pay.
                    </p>
                  </div>

                  {/* Live QR Code Preview Card */}
                  {paymentQrPreview && (
                    <div className="mt-2.5 p-3 bg-indigo-50/70 border border-indigo-200 rounded-2xl flex items-center gap-3 animate-in fade-in">
                      <div className="p-1.5 bg-white rounded-xl shadow-2xs border border-indigo-100 shrink-0">
                        <img
                          src={paymentQrPreview}
                          alt="Payment QR Code Preview"
                          className="w-14 h-14 object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                          <span>Live Student QR Code Preview</span>
                        </div>
                        <p className="text-[11px] text-indigo-800/80 truncate mt-0.5">
                          {formData.paymentUrl}
                        </p>
                      </div>
                      <a
                        href={formData.paymentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-2xs font-semibold shrink-0 flex items-center gap-1 transition-colors"
                        title="Test URL in new tab"
                      >
                        <span>Test Link</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Organization Logo & Favicon Upload Card */}
            <div className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-blue-100 text-blue-700 rounded-xl">
                    <ImageIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <span>Organization Logo & Browser Favicon</span>
                      <span className="text-[10px] bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
                        Favicon Synced
                      </span>
                    </h4>
                    <p className="text-xs text-slate-500">
                      Upload your school or club logo. It will automatically update both the app header and browser tab favicon.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center pt-1">
                {/* Visual Preview / Browser Tab Mockup */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
                  <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                    Browser Tab Preview
                  </span>

                  {/* Browser Tab Simulation */}
                  <div className="bg-slate-100 p-2 rounded-lg border border-slate-200 flex items-center gap-2">
                    <div className="bg-white px-3 py-1.5 rounded-md border border-slate-200 shadow-xs flex items-center gap-2 max-w-[220px] truncate">
                      <img
                        src={formData.logo || DEFAULT_LOGO_URL}
                        alt="Favicon"
                        onError={handleLogoImageError}
                        className="w-4 h-4 rounded object-cover shrink-0"
                      />
                      <span className="text-xs font-medium text-slate-700 truncate">
                        {formData.title || 'Cadence'}
                      </span>
                    </div>
                    <div className="flex-1"></div>
                  </div>

                  {/* Actual Logo Badge */}
                  <div className="flex items-center gap-3 pt-1">
                    <div className="w-14 h-14 rounded-xl border border-slate-200 bg-white p-1 shadow-xs flex items-center justify-center shrink-0 overflow-hidden">
                      <img
                        src={formData.logo || DEFAULT_LOGO_URL}
                        alt="Current Logo"
                        onError={handleLogoImageError}
                        className="w-full h-full object-contain rounded-lg"
                      />
                    </div>

                    <div className="text-xs">
                      <div className="font-semibold text-slate-800">
                        {formData.logo && formData.logo !== DEFAULT_LOGO_URL
                          ? 'Custom Logo Active'
                          : 'Default Logo Active'}
                      </div>
                      <div className="text-slate-400 text-[11px]">
                        {formData.logo && formData.logo !== DEFAULT_LOGO_URL
                          ? 'Used in sidebar and browser tab'
                          : 'Standard organization emblem in use (fallback)'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Upload & Actions */}
                <div className="space-y-3">
                  <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-300 hover:border-blue-500 bg-white rounded-xl cursor-pointer transition-colors text-center group">
                    <Upload className="w-6 h-6 text-slate-400 group-hover:text-blue-600 mb-1 transition-colors" />
                    <span className="text-xs font-semibold text-slate-700 group-hover:text-blue-600">
                      {uploadingLogo ? 'Uploading Logo...' : 'Click to Upload New Logo'}
                    </span>
                    <span className="text-[10px] text-slate-400 mt-0.5">
                      Supports PNG, JPG, SVG, WebP, or ICO (max 3 MB)
                    </span>
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.svg,.webp,.ico,image/*"
                      onChange={handleLogoUpload}
                      disabled={uploadingLogo}
                      className="hidden"
                    />
                  </label>

                  {formData.logo && formData.logo !== DEFAULT_LOGO_URL && (
                    <button
                      type="button"
                      onClick={handleRemoveLogo}
                      className="w-full py-2 px-3 text-xs font-semibold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Custom Logo & Reset to Default</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Native Event Calendar Module Configuration */}
            <div className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-100 text-amber-700 rounded-xl shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">
                    Event Calendar &amp; Subscriptions
                  </h4>
                  <p className="text-xs text-slate-500">
                    Manage rehearsals, concerts, fundraisers, and deadlines natively with category filters, venue details, dashboard previews, and iCal subscriptions.
                  </p>
                </div>
              </div>

              {formData.calendarEnabled !== false ? (
                <div className="p-3.5 bg-amber-50/60 border border-amber-200/80 rounded-xl text-xs text-amber-950 leading-relaxed">
                  <strong className="font-bold block mb-0.5">Native Calendar Active:</strong>
                  Admins can create and edit events with categories and venue details. All signed-in users can browse Calendar &amp; Agenda views, see upcoming events (next 7 days) on their dashboard, download individual events, or subscribe in Google Calendar and Outlook.
                </div>
              ) : (
                <div className="p-3.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
                  The Event Calendar is currently disabled. The Calendar menu, Volunteer Signups, dashboard upcoming events widget, and subscription feed are hidden. Existing events and signups remain safely stored if you re-enable this feature later.
                </div>
              )}

              <div className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white">
                <input
                  type="checkbox"
                  id="calendarEnabled"
                  checked={formData.calendarEnabled !== false}
                  onChange={e =>
                    setFormData({ ...formData, calendarEnabled: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 text-amber-600 rounded border-slate-300 cursor-pointer"
                />
                <div>
                  <label
                    htmlFor="calendarEnabled"
                    className="text-xs font-semibold text-slate-800 cursor-pointer block"
                  >
                    Enable Organization Event Calendar
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    Toggle this feature on or off for your organization. Turning it off hides Calendar navigation, Volunteer Signups, Upcoming Events dashboard cards, and the public subscription feed without deleting saved events.
                  </p>
                </div>
              </div>

              {formData.calendarEnabled !== false && (
                <>
                  <div className="flex items-start gap-2.5 p-3 rounded-xl border border-emerald-200/80 bg-emerald-50/40">
                    <input
                      type="checkbox"
                      id="volunteerSignupsEnabled"
                      checked={formData.volunteerSignupsEnabled !== false}
                      onChange={e =>
                        setFormData({ ...formData, volunteerSignupsEnabled: e.target.checked })
                      }
                      className="w-4 h-4 mt-0.5 text-emerald-600 rounded border-slate-300 cursor-pointer"
                    />
                    <div>
                      <label
                        htmlFor="volunteerSignupsEnabled"
                        className="text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Enable Volunteer Signups (Event Roles, Shifts &amp; One-Click Signup)</span>
                      </label>
                      <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                        Lets admins add volunteer roles and shifts to calendar events and allows logged-in users to sign up or cancel with one click. Requires the Event Calendar to be active. Turning this off hides the Volunteer menu and signup controls without deleting saved signups.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Calendar Display Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Band & Booster Calendar"
                      value={formData.calendarName || ''}
                      onChange={e => setFormData({ ...formData, calendarName: e.target.value })}
                      className="w-full px-3.5 py-2 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      Shown in the sidebar, Calendar page header, and subscribed iCal feeds.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Live iCal Subscription Feed URL
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={getCalendarFeedUrl()}
                        className="w-full px-3 py-2 bg-slate-100/80 rounded-xl border border-slate-200 text-[11px] font-mono text-slate-700 outline-none select-all"
                      />
                      <button
                        type="button"
                        onClick={handleCopyCalendarFeedUrl}
                        className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                        title="Copy subscription feed URL"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Automatically updates subscribed Google Calendar, Outlook, and Apple Calendar clients.
                    </p>
                  </div>
                  </div>
                </>
              )}
            </div>

            {/* Fundraising Dashboard Module Configuration */}
            <div className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl shrink-0">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">
                    Fundraising Dashboard
                  </h4>
                  <p className="text-xs text-slate-500">
                    Create fundraising campaigns with goals, live progress updates, external fundraising site URLs, and Events Calendar due dates.
                  </p>
                </div>
              </div>

              {formData.fundraisingEnabled !== false ? (
                <div className="p-3.5 bg-emerald-50/60 border border-emerald-200/80 rounded-xl text-xs text-emerald-950 leading-relaxed">
                  <strong className="font-bold block mb-0.5">Fundraising Dashboard Active:</strong>
                  Admins can create fundraisers, set goals, update progress, link fundraising websites, and sync due dates to the Events Calendar. All signed-in families and students have read-only access to follow campaigns.
                </div>
              ) : (
                <div className="p-3.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
                  The Fundraising Dashboard is currently disabled. The Fundraising navigation item and dashboard are hidden for all users. Saved campaigns and progress history remain safely stored if you re-enable this feature later.
                </div>
              )}

              <div className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white">
                <input
                  type="checkbox"
                  id="fundraisingEnabled"
                  checked={formData.fundraisingEnabled !== false}
                  onChange={e =>
                    setFormData({ ...formData, fundraisingEnabled: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 text-emerald-600 rounded border-slate-300 cursor-pointer"
                />
                <div>
                  <label
                    htmlFor="fundraisingEnabled"
                    className="text-xs font-semibold text-slate-800 cursor-pointer block"
                  >
                    Enable Fundraising Dashboard
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    Toggle this feature on or off for your organization. Turning it off hides Fundraising from the sidebar without deleting saved campaigns or progress updates.
                  </p>
                </div>
              </div>
            </div>

            {/* Push Notifications & Message History Configuration */}
            <div className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-100 text-blue-700 rounded-xl shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">
                    Push Notifications & Message History
                  </h4>
                  <p className="text-xs text-slate-500">
                    Send browser push notifications and keep a searchable message history with live unread counts on every user dashboard.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white">
                <input
                  type="checkbox"
                  id="pushNotificationsEnabled"
                  checked={formData.pushNotificationsEnabled !== false}
                  onChange={e =>
                    setFormData({ ...formData, pushNotificationsEnabled: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 text-blue-600 rounded border-slate-300 cursor-pointer"
                />
                <div>
                  <label
                    htmlFor="pushNotificationsEnabled"
                    className="text-xs font-semibold text-slate-800 cursor-pointer block"
                  >
                    Enable Push Notifications & Message Inbox
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    Allows admins to broadcast announcements and lets parents and students opt in to browser push alerts while viewing message history and unread counts on their dashboards.
                  </p>
                </div>
              </div>
            </div>

            {/* Individual Parent & Student Logins Configuration */}
            <div className="bg-slate-50/80 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-100 text-blue-700 rounded-xl shrink-0">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">
                    Individual Parent &amp; Student Logins
                  </h4>
                  <p className="text-xs text-slate-500">
                    Each family account supports multiple parent logins and individual student logins. Control whether student logins can view financial balances and transaction history.
                  </p>
                </div>
              </div>

              {formData.studentShowFinancials ? (
                <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-950 leading-relaxed">
                  <strong className="font-bold block mb-0.5">Student Financial View Enabled:</strong>
                  Students signed in with their own login can view their own balance and transaction history (read-only), alongside their checked-out items, Calendar, and Music Library.
                </div>
              ) : (
                <div className="p-3.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
                  <strong className="font-bold text-slate-800 block mb-0.5">Student Financial View Hidden:</strong>
                  Students signed in with their own login only see their profile, checked-out instruments/music, Calendar, and Music Library. Balances, payments, and transactions remain visible only to parents and admins.
                </div>
              )}

              <div className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white">
                <input
                  type="checkbox"
                  id="studentShowFinancials"
                  checked={Boolean(formData.studentShowFinancials)}
                  onChange={e =>
                    setFormData({ ...formData, studentShowFinancials: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 text-blue-600 rounded border-slate-300 cursor-pointer"
                />
                <div>
                  <label
                    htmlFor="studentShowFinancials"
                    className="text-xs font-semibold text-slate-800 cursor-pointer block"
                  >
                    Allow Student Logins to View Their Own Balance &amp; Transactions
                  </label>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                    When enabled, students can see read-only financial details scoped strictly to their own student profile (never siblings&rsquo; balances or family-wide notes).
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Master Account Configuration */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-600" />
              <span>Master Revenue Ledger Configuration</span>
            </h3>

            {!formData.masterAccountEnabled ? (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
                The Organization Master Revenue Ledger is currently disabled. Only individual User and Student accounts are tracked.
              </div>
            ) : formData.masterAccountMirroring !== false ? (
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-100 rounded-xl text-xs text-emerald-900 leading-relaxed">
                <strong className="font-bold block mb-0.5">Automatic Payment Mirroring Active:</strong>
                Any credit payment applied to student accounts is automatically mirrored into the organization Master Ledger to maintain double-entry financial integrity.
              </div>
            ) : (
              <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs text-indigo-950 leading-relaxed">
                <strong className="font-bold block mb-0.5">Independent Ledger Mode (Mirroring Off):</strong>
                The Master Account is managed completely separately from User Accounts. Student/User credit transactions will not be mirrored to the Master Account or vice versa.
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  id="masterEnabled"
                  checked={formData.masterAccountEnabled}
                  onChange={e => setFormData({ ...formData, masterAccountEnabled: e.target.checked })}
                  className="w-4 h-4 text-emerald-600 rounded border-slate-300"
                />
                <label htmlFor="masterEnabled" className="text-xs font-semibold text-slate-700 cursor-pointer">
                  Enable Organization Master Revenue Ledger
                </label>
              </div>

              <div
                className={`p-3 rounded-xl border transition-colors ${
                  !formData.masterAccountEnabled
                    ? 'bg-slate-50 border-slate-200 opacity-60'
                    : formData.masterAccountMirroring !== false
                    ? 'bg-emerald-50/40 border-emerald-200/80'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    id="masterMirroring"
                    disabled={!formData.masterAccountEnabled}
                    checked={formData.masterAccountMirroring !== false}
                    onChange={e =>
                      setFormData({ ...formData, masterAccountMirroring: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 text-emerald-600 rounded border-slate-300 disabled:cursor-not-allowed"
                  />
                  <div>
                    <label
                      htmlFor="masterMirroring"
                      className={`text-xs font-semibold block ${
                        !formData.masterAccountEnabled
                          ? 'text-slate-400 cursor-not-allowed'
                          : 'text-slate-800 cursor-pointer'
                      }`}
                    >
                      Mirror Student / User Credit Payments to Master Account
                    </label>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Turn off to manage the Master Account completely separately from User Accounts. When disabled, Student/User credit transactions will not be mirrored to the Master Account or vice versa.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Master Account Display Name
              </label>
              <input
                type="text"
                value={formData.masterAccountName || 'Master Account'}
                onChange={e => setFormData({ ...formData, masterAccountName: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
              />
            </div>
          </div>

          {/* Asset Management Module Configuration */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <Package className="w-4 h-4 text-indigo-600" />
              <span>Asset Management Module</span>
            </h3>

            {formData.assetManagementEnabled !== false ? (
              <div className="p-3.5 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs text-indigo-950 leading-relaxed">
                <strong className="font-bold block mb-0.5">Asset Tracking Active:</strong>
                Admins can catalog instruments, equipment, sheet music, uniforms, and gear by Asset ID and location, check items in and out to students, and display checked-out items directly on each student&rsquo;s dashboard.
              </div>
            ) : (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
                Asset Management is currently disabled. The Asset Management menu and checked-out asset panels on student dashboards are hidden. Existing asset records remain safely stored if you re-enable this feature later.
              </div>
            )}

            <div className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
              <input
                type="checkbox"
                id="assetManagementEnabled"
                checked={formData.assetManagementEnabled !== false}
                onChange={e =>
                  setFormData({ ...formData, assetManagementEnabled: e.target.checked })
                }
                className="w-4 h-4 mt-0.5 text-indigo-600 rounded border-slate-300 cursor-pointer"
              />
              <div>
                <label
                  htmlFor="assetManagementEnabled"
                  className="text-xs font-semibold text-slate-800 cursor-pointer block"
                >
                  Enable Asset Management (Instruments, Equipment, Music &amp; Checkout)
                </label>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                  Toggle this feature on or off for your organization. Turning it off hides Asset Management from the admin sidebar and hides checked-out asset listings from user dashboards without deleting stored inventory data.
                </p>
              </div>
            </div>

            {formData.assetManagementEnabled !== false && (
              <>
                <div className="flex items-start gap-2.5 p-3 rounded-xl border border-indigo-200/80 bg-indigo-50/40">
                  <input
                    type="checkbox"
                    id="musicLibraryEnabled"
                    checked={formData.musicLibraryEnabled !== false}
                    onChange={e =>
                      setFormData({ ...formData, musicLibraryEnabled: e.target.checked })
                    }
                    className="w-4 h-4 mt-0.5 text-indigo-600 rounded border-slate-300 cursor-pointer"
                  />
                  <div>
                    <label
                      htmlFor="musicLibraryEnabled"
                      className="text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5"
                    >
                      <Music className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Enable Music Library (Browse &amp; Search Sheet Music Catalog)</span>
                    </label>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Allows all logged-in users to browse and search your organization&rsquo;s sheet music by title, composer, genre/style, difficulty, and instrumentation, while restricting check-in, check-out, and catalog edits to Asset Admins and Full Admins. Turning this off hides the Music Library menu without deleting cataloged music.
                    </p>
                  </div>
                </div>

                <div className="space-y-3 p-4 rounded-xl border border-slate-200 bg-white">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asset Reminder Email Subject
                  </label>
                  <input
                    type="text"
                    value={
                      formData.assetReminderSubject ??
                      'Asset Return Reminder: {assetName} ({assetTag})'
                    }
                    onChange={e =>
                      setFormData({ ...formData, assetReminderSubject: e.target.value })
                    }
                    placeholder="Asset Return Reminder: {assetName} ({assetTag})"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Asset Reminder Email Template
                  </label>
                  <textarea
                    rows={6}
                    value={
                      formData.assetReminderTemplate ??
                      'Dear {name},\n\nThis is a friendly reminder regarding the {category} checked out to {studentName}:\n\n• Asset: {assetName} ({assetTag})\n• Checked Out: {checkedOutDate}\n• Return Due Date: {dueDate}\n• Condition: {condition}\n\nPlease return this item to {location} or reply to let us know if you need an extension.\n\nThank you,\n{treasurerName}'
                    }
                    onChange={e =>
                      setFormData({ ...formData, assetReminderTemplate: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono outline-none focus:border-indigo-500 bg-slate-50/60"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                    Available variables:{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{name}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{studentName}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{assetTag}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{assetName}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{category}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{checkedOutDate}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{dueDate}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{location}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{condition}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{treasurerName}'}</code>,{' '}
                    <code className="bg-slate-100 px-1 py-0.5 rounded">{'{organization}'}</code>.
                  </p>
                </div>
              </div>
              </>
            )}
          </div>

          {/* Treasurer & SMTP Configuration */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-600" />
              <span>Treasurer Information & Direct Server SMTP</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Treasurer Name
                </label>
                <input
                  type="text"
                  required
                  value={formData.treasurerName}
                  onChange={e => setFormData({ ...formData, treasurerName: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Treasurer Email Address
                </label>
                <input
                  type="email"
                  required
                  value={formData.treasurerEmail}
                  onChange={e => setFormData({ ...formData, treasurerEmail: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
              </div>
            </div>

            {/* Live Standard Outgoing Email Header Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">
                  Standard Outgoing Email Header Preview
                </span>
                <span>Applied automatically to all reminders, receipts &amp; notices</span>
              </div>
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-slate-900 px-5 py-4 border-b-[3px] border-blue-600 flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-white border border-white/20 p-1 flex items-center justify-center shrink-0">
                    <img
                      src={formData.logo || DEFAULT_LOGO_URL}
                      alt={`${formData.title || 'Organization'} logo`}
                      onError={handleLogoImageError}
                      className="w-10 h-10 object-contain rounded-md"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-bold text-white leading-tight truncate">
                      {formData.title?.trim() || 'Cadence'}
                    </div>
                    <div className="text-xs text-slate-300 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span>
                        Treasurer:{' '}
                        <strong className="text-slate-100 font-semibold">
                          {formData.treasurerName?.trim() || 'Treasurer'}
                        </strong>
                      </span>
                      {formData.treasurerEmail?.trim() && (
                        <>
                          <span className="text-slate-500" aria-hidden="true">·</span>
                          <span className="text-blue-300 break-all">
                            {formData.treasurerEmail.trim()}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  SMTP Host Server
                </label>
                <input
                  type="text"
                  placeholder="smtp.gmail.com"
                  value={formData.smtpHost || ''}
                  onChange={e => setFormData({ ...formData, smtpHost: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  SMTP Port
                </label>
                <input
                  type="text"
                  placeholder="587"
                  value={formData.smtpPort || '587'}
                  onChange={e => setFormData({ ...formData, smtpPort: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  SMTP Username / Email
                </label>
                <input
                  type="text"
                  placeholder="treasurer@school.org"
                  value={formData.smtpUser || ''}
                  onChange={e => setFormData({ ...formData, smtpUser: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  SMTP Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter SMTP App Password"
                    value={formData.smtpPassword || ''}
                    onChange={e => setFormData({ ...formData, smtpPassword: e.target.value })}
                    className="w-full px-3.5 pr-9 py-2 rounded-xl border border-slate-200 text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-4 border-t border-slate-100">
            <button
              type="submit"
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors"
            >
              Save System Settings
            </button>
            <button
              type="button"
              onClick={handleTestEmail}
              disabled={testingEmail}
              className="px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{testingEmail ? 'Sending...' : 'Test SMTP Dispatch'}</span>
            </button>
          </div>
        </form>

        {/* Database Backups & Restore Section */}
        <div className="mt-8 pt-6 border-t border-slate-200">
          <BackupRestoreManager
            onReloadData={onReloadData}
            onShowToast={onShowToast}
            activeUser={activeUser}
          />
        </div>
      </div>
    </div>
  );
};
