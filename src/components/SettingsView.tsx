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
} from 'lucide-react';
import { SiteSettings, User } from '../types/ledger';
import { DEFAULT_LOGO_URL, handleLogoImageError } from '../constants/logo';
import {
  apiSendEmail,
  apiUploadLogo,
  apiRemoveLogo,
} from '../services/api';
import { THEME_PALETTES } from './ThemeStyles';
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

  const schoolYearInfo = getSchoolYearInfo(formData.schoolYearStart || '08-01');

  useEffect(() => {
    setFormData({ ...settings });
  }, [settings]);

  useEffect(() => {
    let active = true;
    if (!formData.paymentUrl?.trim()) {
      setPaymentQrPreview('');
      return;
    }
    generateQrCodeDataUrl(formData.paymentUrl.trim(), { width: 180, margin: 1 })
      .then(url => {
        if (active) setPaymentQrPreview(url);
      })
      .catch(() => {
        if (active) setPaymentQrPreview('');
      });
    return () => {
      active = false;
    };
  }, [formData.paymentUrl]);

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
          <div className="space-y-4">
            <h3 className="font-bold text-sm text-slate-800 border-b border-slate-100 pb-2">
              Branding & Display
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                  <option value="Inter">Inter (Default Clean)</option>
                  <option value="'Roboto', sans-serif">Roboto</option>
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
                  <option value="blue">Sapphire Blue (Default)</option>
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
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                {Object.values(THEME_PALETTES).map(palette => {
                  const isSelected = (formData.colorTheme || 'blue') === palette.name;
                  return (
                    <button
                      type="button"
                      key={palette.name}
                      onClick={() => handleThemeChange(palette.name)}
                      className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition-all text-left ${
                        isSelected
                          ? 'bg-white shadow-xs border-slate-400 ring-2 ring-offset-1 ring-slate-800'
                          : 'bg-white/80 hover:bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full shrink-0 shadow-xs"
                        style={{ backgroundColor: palette.primary }}
                      />
                      <span className="truncate text-[11px]">{palette.label}</span>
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

            {/* Online Payment Link & QR Code */}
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
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                A high-resolution QR code is automatically generated for each student account linking directly to this payment portal so parents can scan with their phone camera to pay.
              </p>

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
                        {formData.title || 'LedgerSystem'}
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
          </div>

          {/* Master Account Configuration */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-600" />
              <span>Master Revenue Ledger Configuration</span>
            </h3>
            <div className="p-3.5 bg-emerald-50/70 border border-emerald-100 rounded-xl text-xs text-emerald-900 leading-relaxed">
              When enabled, any credit payment applied to student accounts is automatically mirrored
              into the organization Master Ledger to maintain double-entry financial integrity.
            </div>

            <div className="flex items-center gap-2.5">
              <input
                type="checkbox"
                id="masterEnabled"
                checked={formData.masterAccountEnabled}
                onChange={e => setFormData({ ...formData, masterAccountEnabled: e.target.checked })}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300"
              />
              <label htmlFor="masterEnabled" className="text-xs font-semibold text-slate-700">
                Enable Organization Master Revenue Ledger
              </label>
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
