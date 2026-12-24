import React, { useEffect } from 'react';

export type ThemeStyleId = 'classic' | 'google' | 'apple';

export interface ThemeStyleConfig {
  id: ThemeStyleId;
  name: string;
  badge: string;
  tagline: string;
  description: string;
  recommendedFont: string;
  recommendedPalette: string;
  brandColors: string[];
}

export const THEME_STYLES: Record<ThemeStyleId, ThemeStyleConfig> = {
  classic: {
    id: 'classic',
    name: 'Classic Ledger',
    badge: 'Standard Pro',
    tagline: 'High-contrast financial workstation with dark slate navigation',
    description: 'Crisp borders, dark navy-slate navigation sidebar, and solid enterprise data density.',
    recommendedFont: 'Inter',
    recommendedPalette: 'blue',
    brandColors: ['#0f172a', '#1e293b', '#2563eb', '#ffffff'],
  },
  google: {
    id: 'google',
    name: 'Google Workspace',
    badge: 'Material Design 3',
    tagline: 'Airy Material You surfaces, signature Google Blue, and rounded pill navigation',
    description: 'Clean light drawer navigation, soft tonal container fills, Google blue buttons, and friendly rounded-pill controls.',
    recommendedFont: "'Roboto', -apple-system, sans-serif",
    recommendedPalette: 'googleBlue',
    brandColors: ['#1a73e8', '#ea4335', '#fbbc04', '#34a853'],
  },
  apple: {
    id: 'apple',
    name: 'Apple Cupertino',
    badge: 'macOS & iOS HIG',
    tagline: 'Frosted glass translucency, San Francisco typography, and squircle minimalism',
    description: 'Ultra-refined hairline borders, frosted translucent sidebar, Apple system blue accents, and squircle card geometry.',
    recommendedFont: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", sans-serif',
    recommendedPalette: 'appleBlue',
    brandColors: ['#0071e3', '#f5f5f7', '#1d1d1f', '#8e8e93'],
  },
};

export interface ThemePalette {
  name: string;
  label: string;
  primary: string;
  primaryHover: string;
  primaryActive: string;
  lightBg: string;
  lightHover: string;
  border: string;
  textDark: string;
  ring: string;
  badgeBg: string;
}

export const THEME_PALETTES: Record<string, ThemePalette> = {
  blue: {
    name: 'blue',
    label: 'Sapphire Blue',
    primary: '#2563eb',
    primaryHover: '#1d4ed8',
    primaryActive: '#1e40af',
    lightBg: '#eff6ff',
    lightHover: '#dbeafe',
    border: '#bfdbfe',
    textDark: '#1e40af',
    ring: 'rgba(37, 99, 235, 0.5)',
    badgeBg: '#eff6ff',
  },
  googleBlue: {
    name: 'googleBlue',
    label: 'Google Blue',
    primary: '#1a73e8',
    primaryHover: '#1557b0',
    primaryActive: '#174ea6',
    lightBg: '#e8f0fe',
    lightHover: '#d2e3fc',
    border: '#aecbfa',
    textDark: '#174ea6',
    ring: 'rgba(26, 115, 232, 0.5)',
    badgeBg: '#e8f0fe',
  },
  appleBlue: {
    name: 'appleBlue',
    label: 'Apple Blue',
    primary: '#0071e3',
    primaryHover: '#0077ed',
    primaryActive: '#0058b0',
    lightBg: '#f2f7ff',
    lightHover: '#e3efff',
    border: '#b8d7ff',
    textDark: '#0058b0',
    ring: 'rgba(0, 113, 227, 0.5)',
    badgeBg: '#f2f7ff',
  },
  emerald: {
    name: 'emerald',
    label: 'Emerald Forest',
    primary: '#059669',
    primaryHover: '#047857',
    primaryActive: '#065f46',
    lightBg: '#ecfdf5',
    lightHover: '#d1fae5',
    border: '#a7f3d0',
    textDark: '#065f46',
    ring: 'rgba(5, 150, 105, 0.5)',
    badgeBg: '#ecfdf5',
  },
  indigo: {
    name: 'indigo',
    label: 'Royal Indigo',
    primary: '#4f46e5',
    primaryHover: '#4338ca',
    primaryActive: '#3730a3',
    lightBg: '#eef2ff',
    lightHover: '#e0e7ff',
    border: '#c7d2fe',
    textDark: '#3730a3',
    ring: 'rgba(79, 70, 229, 0.5)',
    badgeBg: '#eef2ff',
  },
  rose: {
    name: 'rose',
    label: 'Crimson Rose',
    primary: '#e11d48',
    primaryHover: '#be123c',
    primaryActive: '#9f1239',
    lightBg: '#fff1f2',
    lightHover: '#ffe4e6',
    border: '#fecdd3',
    textDark: '#9f1239',
    ring: 'rgba(225, 29, 72, 0.5)',
    badgeBg: '#fff1f2',
  },
  amber: {
    name: 'amber',
    label: 'Warm Amber',
    primary: '#d97706',
    primaryHover: '#b45309',
    primaryActive: '#92400e',
    lightBg: '#fffbeb',
    lightHover: '#fef3c7',
    border: '#fde68a',
    textDark: '#92400e',
    ring: 'rgba(217, 119, 6, 0.5)',
    badgeBg: '#fffbeb',
  },
  slate: {
    name: 'slate',
    label: 'Modern Slate',
    primary: '#475569',
    primaryHover: '#334155',
    primaryActive: '#1e293b',
    lightBg: '#f1f5f9',
    lightHover: '#e2e8f0',
    border: '#cbd5e1',
    textDark: '#1e293b',
    ring: 'rgba(71, 85, 105, 0.5)',
    badgeBg: '#f1f5f9',
  },
};

interface ThemeStylesProps {
  colorTheme?: string;
  titleFont?: string;
  themeStyle?: 'classic' | 'google' | 'apple';
}

export const ThemeStyles: React.FC<ThemeStylesProps> = ({
  colorTheme = 'blue',
  titleFont = 'Inter',
  themeStyle = 'classic',
}) => {
  const palette = THEME_PALETTES[colorTheme] || THEME_PALETTES.blue;

  const css = `
    /* Root Variables */
    :root {
      --theme-primary: ${palette.primary};
      --theme-primary-hover: ${palette.primaryHover};
      --theme-light: ${palette.lightBg};
      --theme-border: ${palette.border};
      --theme-text-dark: ${palette.textDark};
      --theme-font-title: ${titleFont};
    }

    /* Accent color overrides across colorTheme */
    .bg-blue-600,
    .bg-blue-700 {
      background-color: ${palette.primary} !important;
    }

    .hover\\:bg-blue-700:hover,
    .hover\\:bg-blue-800:hover,
    .bg-blue-600:hover {
      background-color: ${palette.primaryHover} !important;
    }

    .text-blue-600,
    .text-blue-500,
    .text-blue-700 {
      color: ${palette.primary} !important;
    }

    .hover\\:text-blue-600:hover,
    .hover\\:text-blue-700:hover,
    .hover\\:text-blue-800:hover {
      color: ${palette.primaryHover} !important;
    }

    .bg-blue-50 {
      background-color: ${palette.lightBg} !important;
    }

    .hover\\:bg-blue-50:hover,
    .hover\\:bg-blue-100:hover,
    .bg-blue-100 {
      background-color: ${palette.lightHover} !important;
    }

    .text-blue-700,
    .text-blue-800,
    .text-blue-900 {
      color: ${palette.textDark} !important;
    }

    .border-blue-100,
    .border-blue-200 {
      border-color: ${palette.border} !important;
    }

    .focus\\:ring-blue-500:focus,
    .focus-within\\:ring-blue-500:focus-within {
      --tw-ring-color: ${palette.primary} !important;
    }

    .text-blue-400 {
      color: ${palette.border} !important;
    }

    .hover\\:border-blue-300:hover,
    .hover\\:border-blue-400:hover {
      border-color: ${palette.primary} !important;
    }

    /* =====================================================================
       THEME PRESET 1: GOOGLE WORKSPACE / MATERIAL DESIGN 3
       ===================================================================== */
    [data-theme-style="google"] {
      font-family: 'Roboto', 'Google Sans', -apple-system, BlinkMacSystemFont, sans-serif !important;
      -webkit-font-smoothing: antialiased;
    }

    [data-theme-style="google"] body {
      background-color: #f8fafd !important;
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] .bg-slate-50 {
      background-color: #f8fafd !important;
    }

    /* Google Material Navigation Drawer & Mobile Bar */
    [data-theme-style="google"] aside.bg-slate-900 {
      background-color: #f8fafd !important;
      border-right: 1px solid #e0e2ec !important;
      color: #444746 !important;
      box-shadow: none !important;
    }

    [data-theme-style="google"] header.mobile-nav-bar {
      background-color: #f8fafd !important;
      border-bottom: 1px solid #e0e2ec !important;
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] header.mobile-nav-bar button {
      color: #444746 !important;
    }

    [data-theme-style="google"] header.mobile-nav-bar button:hover {
      background-color: #eaeff8 !important;
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] aside .border-b.border-slate-800,
    [data-theme-style="google"] aside .border-t.border-slate-800 {
      border-color: #e0e2ec !important;
    }

    [data-theme-style="google"] aside .bg-slate-800 {
      background-color: #e0e2ec !important;
    }

    [data-theme-style="google"] aside .text-white {
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] aside .text-slate-400,
    [data-theme-style="google"] aside .text-slate-500 {
      color: #444746 !important;
    }

    [data-theme-style="google"] aside .text-slate-300 {
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] aside button:hover:not(.bg-blue-600) {
      background-color: #eaeff8 !important;
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] aside button.sidebar-collapse-toggle {
      background-color: #ffffff !important;
      border-color: #e0e2ec !important;
      color: #5f6368 !important;
    }

    [data-theme-style="google"] aside button.sidebar-collapse-toggle:hover {
      background-color: #f0f4f9 !important;
      border-color: #c4c7c5 !important;
      color: #1f1f1f !important;
    }

    [data-theme-style="google"] aside .sidebar-view-toggle {
      background-color: #e9eef6 !important;
      border-color: #d3dbe8 !important;
      border-radius: 9999px !important;
    }

    [data-theme-style="google"] aside .sidebar-view-toggle-btn {
      border-radius: 9999px !important;
      color: #444746 !important;
    }

    [data-theme-style="google"] aside .sidebar-view-toggle-btn.sidebar-view-toggle-active {
      background-color: #ffffff !important;
      color: #0b57d0 !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08) !important;
    }

    [data-theme-style="google"] aside .sidebar-view-toggle-btn.sidebar-view-toggle-active.bg-blue-600 {
      background-color: #c2e7ff !important;
      color: #001d35 !important;
    }

    [data-theme-style="google"] aside .sidebar-view-toggle-compact {
      background-color: #e9eef6 !important;
      color: #444746 !important;
      border-radius: 9999px !important;
    }

    [data-theme-style="google"] aside .sidebar-view-toggle-compact.sidebar-view-toggle-active {
      background-color: #c2e7ff !important;
      color: #001d35 !important;
    }

    [data-theme-style="google"] aside nav button {
      border-radius: 9999px !important;
      font-weight: 500 !important;
      color: #444746 !important;
      padding-top: 0.625rem !important;
      padding-bottom: 0.625rem !important;
      transition: background-color 0.15s cubic-bezier(0.2, 0, 0, 1), color 0.15s cubic-bezier(0.2, 0, 0, 1) !important;
    }

    [data-theme-style="google"] aside nav button:hover {
      background-color: #eaeff8 !important;
      color: #1f1f1f !important;
    }

    /* Active nav item in Google style */
    [data-theme-style="google"] aside nav button.bg-blue-600 {
      background-color: #c2e7ff !important;
      color: #001d35 !important;
      font-weight: 600 !important;
      box-shadow: none !important;
    }

    [data-theme-style="google"] aside nav button.bg-blue-600 svg {
      color: #001d35 !important;
    }

    /* Google Card Styling: Material 3 Surface */
    [data-theme-style="google"] .bg-white {
      border-radius: 20px !important;
      border-color: #e0e2ec !important;
      box-shadow: 0 1px 3px 0 rgba(60,64,67,0.1), 0 1px 2px 0 rgba(60,64,67,0.15) !important;
    }

    [data-theme-style="google"] .border-slate-100,
    [data-theme-style="google"] .border-slate-200 {
      border-color: #e0e2ec !important;
    }

    [data-theme-style="google"] .bg-slate-50\/80,
    [data-theme-style="google"] .bg-slate-50\/60,
    [data-theme-style="google"] .bg-slate-50\/70 {
      background-color: #f0f4f9 !important;
      border-radius: 16px !important;
      border-color: #e0e2ec !important;
    }

    /* Google Button Styling: Rounded Material Pill Consistency across Dashboard & Action Bars */
    [data-theme-style="google"] .admin-action-bar,
    [data-theme-style="google"] .user-action-bar {
      gap: 0.65rem !important;
    }

    [data-theme-style="google"] .student-action-bar {
      gap: 0.45rem !important;
    }

    [data-theme-style="google"] .admin-action-btn,
    [data-theme-style="google"] .admin-btn-open-ledger,
    [data-theme-style="google"] .admin-btn-reminders,
    [data-theme-style="google"] .admin-btn-directory,
    [data-theme-style="google"] .user-action-btn,
    [data-theme-style="google"] a.user-action-btn,
    [data-theme-style="google"] .student-action-btn,
    [data-theme-style="google"] button.bg-blue-600,
    [data-theme-style="google"] button.bg-emerald-600,
    [data-theme-style="google"] button.bg-purple-600,
    [data-theme-style="google"] button.bg-indigo-600,
    [data-theme-style="google"] button.bg-rose-600,
    [data-theme-style="google"] button.bg-slate-800,
    [data-theme-style="google"] button.bg-slate-900 {
      border-radius: 9999px !important;
      font-weight: 500 !important;
      letter-spacing: 0.015em !important;
      font-family: 'Roboto', 'Google Sans', sans-serif !important;
      transition: background-color 0.15s cubic-bezier(0.2, 0, 0, 1), box-shadow 0.15s cubic-bezier(0.2, 0, 0, 1), transform 0.1s ease !important;
    }

    [data-theme-style="google"] .admin-action-btn:hover,
    [data-theme-style="google"] .admin-btn-open-ledger:hover,
    [data-theme-style="google"] .admin-btn-reminders:hover,
    [data-theme-style="google"] button.bg-blue-600:hover,
    [data-theme-style="google"] button.bg-emerald-600:hover,
    [data-theme-style="google"] button.bg-purple-600:hover,
    [data-theme-style="google"] button.bg-indigo-600:hover,
    [data-theme-style="google"] button.bg-rose-600:hover,
    [data-theme-style="google"] button.bg-slate-800:hover,
    [data-theme-style="google"] button.bg-slate-900:hover {
      box-shadow: 0 2px 6px 0 rgba(60,64,67,0.3), 0 4px 8px 3px rgba(60,64,67,0.15) !important;
      transform: translateY(-0.5px) !important;
    }

    [data-theme-style="google"] .admin-action-btn:active,
    [data-theme-style="google"] button.bg-blue-600:active {
      transform: translateY(0) !important;
      box-shadow: 0 1px 2px 0 rgba(60,64,67,0.3) !important;
    }

    /* Google Workspace Palette Overrides for Buttons */
    [data-theme-style="google"] .admin-btn-post-tx,
    [data-theme-style="google"] button.bg-blue-600 {
      background-color: #1a73e8 !important;
      color: #ffffff !important;
    }
    [data-theme-style="google"] .admin-btn-post-tx:hover,
    [data-theme-style="google"] button.bg-blue-600:hover {
      background-color: #1557b0 !important;
    }

    [data-theme-style="google"] .admin-btn-new-account,
    [data-theme-style="google"] button.bg-emerald-600 {
      background-color: #1e8e3e !important;
      color: #ffffff !important;
    }
    [data-theme-style="google"] .admin-btn-new-account:hover,
    [data-theme-style="google"] button.bg-emerald-600:hover {
      background-color: #137333 !important;
    }

    [data-theme-style="google"] .admin-btn-assess-fees,
    [data-theme-style="google"] button.bg-purple-600 {
      background-color: #8430ce !important;
      color: #ffffff !important;
    }
    [data-theme-style="google"] .admin-btn-assess-fees:hover,
    [data-theme-style="google"] button.bg-purple-600:hover {
      background-color: #681da8 !important;
    }

    [data-theme-style="google"] .admin-btn-batch-tx,
    [data-theme-style="google"] button.bg-indigo-600 {
      background-color: #174ea6 !important;
      color: #ffffff !important;
    }
    [data-theme-style="google"] .admin-btn-batch-tx:hover,
    [data-theme-style="google"] button.bg-indigo-600:hover {
      background-color: #0d3a82 !important;
    }

    [data-theme-style="google"] .admin-btn-reminders,
    [data-theme-style="google"] button.bg-rose-600 {
      background-color: #d93025 !important;
      color: #ffffff !important;
    }
    [data-theme-style="google"] .admin-btn-reminders:hover,
    [data-theme-style="google"] button.bg-rose-600:hover {
      background-color: #b31412 !important;
    }

    [data-theme-style="google"] .admin-btn-directory {
      border-radius: 9999px !important;
      border: 1px solid #e0e2ec !important;
      background-color: #ffffff !important;
      color: #b3261e !important;
      font-weight: 500 !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .admin-btn-directory:hover {
      background-color: #fce8e6 !important;
      border-color: #f2b8b5 !important;
    }

    [data-theme-style="google"] .admin-btn-open-ledger,
    [data-theme-style="google"] button.bg-slate-800,
    [data-theme-style="google"] button.bg-slate-900 {
      background-color: #3c4043 !important;
      color: #ffffff !important;
    }
    [data-theme-style="google"] .admin-btn-open-ledger:hover,
    [data-theme-style="google"] button.bg-slate-800:hover,
    [data-theme-style="google"] button.bg-slate-900:hover {
      background-color: #202124 !important;
    }

    /* Google Workspace User Dashboard Action Bar & Student Actions */
    [data-theme-style="google"] .user-action-bar .user-action-btn {
      padding-top: 0.65rem !important;
      padding-bottom: 0.65rem !important;
      min-height: 42px !important;
      font-size: 0.8125rem !important;
    }

    /* Primary Pay Button: Google Blue Filled Pill */
    [data-theme-style="google"] .user-btn-pay,
    [data-theme-style="google"] a.user-btn-pay,
    [data-theme-style="google"] .student-btn-square {
      background-color: #1a73e8 !important;
      color: #ffffff !important;
      border: 1px solid #1a73e8 !important;
      box-shadow: 0 1px 3px 0 rgba(60,64,67,0.3), 0 1px 2px 0 rgba(60,64,67,0.15) !important;
    }
    [data-theme-style="google"] .user-btn-pay:hover,
    [data-theme-style="google"] a.user-btn-pay:hover,
    [data-theme-style="google"] .student-btn-square:hover {
      background-color: #1557b0 !important;
      border-color: #1557b0 !important;
      box-shadow: 0 2px 6px 0 rgba(60,64,67,0.3), 0 4px 8px 3px rgba(60,64,67,0.15) !important;
      transform: translateY(-0.5px) !important;
    }

    /* QR Code Scan Button: Material Charcoal Neutral Pill */
    [data-theme-style="google"] .user-btn-qr {
      background-color: #3c4043 !important;
      color: #ffffff !important;
      border: 1px solid #3c4043 !important;
      box-shadow: 0 1px 3px 0 rgba(60,64,67,0.3) !important;
    }
    [data-theme-style="google"] .user-btn-qr:hover {
      background-color: #202124 !important;
      border-color: #202124 !important;
      box-shadow: 0 2px 6px 0 rgba(60,64,67,0.3) !important;
      transform: translateY(-0.5px) !important;
    }

    /* Student QR Code: Material Blue Tonal Pill */
    [data-theme-style="google"] .student-btn-qr {
      background-color: #e8f0fe !important;
      color: #174ea6 !important;
      border: 1px solid #d2e3fc !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .student-btn-qr:hover {
      background-color: #d2e3fc !important;
      border-color: #aecbfa !important;
      color: #1557b0 !important;
    }

    /* Credit (Payment): Material Green Tonal Pill */
    [data-theme-style="google"] .user-btn-credit,
    [data-theme-style="google"] .student-btn-credit {
      background-color: #e6f4ea !important;
      color: #137333 !important;
      border: 1px solid #ceead6 !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .user-btn-credit:hover,
    [data-theme-style="google"] .student-btn-credit:hover {
      background-color: #ceead6 !important;
      border-color: #a8dab5 !important;
      color: #0d652d !important;
    }

    /* Debit (Charge) & Student Delete: Material Red Tonal Pill */
    [data-theme-style="google"] .user-btn-debit,
    [data-theme-style="google"] .student-btn-debit,
    [data-theme-style="google"] .student-btn-delete {
      background-color: #fce8e6 !important;
      color: #c5221f !important;
      border: 1px solid #fad2cf !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .user-btn-debit:hover,
    [data-theme-style="google"] .student-btn-debit:hover,
    [data-theme-style="google"] .student-btn-delete:hover {
      background-color: #fad2cf !important;
      border-color: #f6aea9 !important;
      color: #a50e0e !important;
    }

    /* Email Statement: Material Blue Tonal Pill */
    [data-theme-style="google"] .user-btn-email {
      background-color: #e8f0fe !important;
      color: #174ea6 !important;
      border: 1px solid #d2e3fc !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .user-btn-email:hover {
      background-color: #d2e3fc !important;
      border-color: #aecbfa !important;
      color: #1557b0 !important;
    }

    /* Quick Notes (Header & Card): Material Amber Tonal Pill */
    [data-theme-style="google"] .user-btn-notes,
    [data-theme-style="google"] .user-btn-notes-card {
      background-color: #fef7e0 !important;
      color: #b06000 !important;
      border: 1px solid #feefc3 !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .user-btn-notes:hover,
    [data-theme-style="google"] .user-btn-notes-card:hover {
      background-color: #feefc3 !important;
      border-color: #fdd663 !important;
      color: #8c4c00 !important;
    }

    /* Edit Profile / Account: Material Outlined Surface Pill */
    [data-theme-style="google"] .user-btn-edit {
      background-color: #ffffff !important;
      color: #1f1f1f !important;
      border: 1px solid #dadce0 !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .user-btn-edit:hover {
      background-color: #f1f3f4 !important;
      border-color: #c4c7c5 !important;
      color: #1a73e8 !important;
    }

    /* Student Action Bar Buttons Unified Dimensions */
    [data-theme-style="google"] .student-action-btn {
      padding: 0.35rem 0.65rem !important;
      font-size: 0.72rem !important;
      border-radius: 9999px !important;
    }

    /* School Year Toggle & Statement Icon Buttons */
    [data-theme-style="google"] .user-btn-sy-toggle {
      border-radius: 9999px !important;
      font-weight: 500 !important;
      font-family: 'Roboto', 'Google Sans', sans-serif !important;
      background-color: #f1f3f4 !important;
      border: 1px solid #dadce0 !important;
      color: #444746 !important;
      box-shadow: none !important;
    }
    [data-theme-style="google"] .user-btn-sy-toggle:hover {
      background-color: #e8f0fe !important;
      color: #174ea6 !important;
      border-color: #aecbfa !important;
    }

    [data-theme-style="google"] .user-icon-btn {
      border-radius: 9999px !important;
      background-color: #ffffff !important;
      border: 1px solid #dadce0 !important;
      color: #444746 !important;
      transition: all 0.15s ease !important;
    }
    [data-theme-style="google"] .user-icon-btn:hover {
      background-color: #eaeff8 !important;
      color: #1a73e8 !important;
      border-color: #aecbfa !important;
    }

    /* Auxiliary Account Actions (Delete Account, Link Student, Add Student) */
    [data-theme-style="google"] .user-btn-delete-account {
      background-color: #fce8e6 !important;
      color: #c5221f !important;
      border: 1px solid #fad2cf !important;
      border-radius: 9999px !important;
    }
    [data-theme-style="google"] .user-btn-delete-account:hover {
      background-color: #fad2cf !important;
      color: #a50e0e !important;
    }

    [data-theme-style="google"] .user-btn-link-student,
    [data-theme-style="google"] .user-btn-add-student {
      border-radius: 9999px !important;
      border-color: #dadce0 !important;
    }

    [data-theme-style="google"] input,
    [data-theme-style="google"] select,
    [data-theme-style="google"] textarea {
      border-radius: 12px !important;
      border-color: #c4c7c5 !important;
    }

    [data-theme-style="google"] input:focus,
    [data-theme-style="google"] select:focus,
    [data-theme-style="google"] textarea:focus {
      border-color: #1a73e8 !important;
      box-shadow: 0 0 0 2px rgba(26, 115, 232, 0.25) !important;
    }

    /* =====================================================================
       THEME PRESET 2: APPLE CUPERTINO / macOS & iOS HIG
       ===================================================================== */
    [data-theme-style="apple"] {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", sans-serif !important;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      letter-spacing: -0.012em;
    }

    [data-theme-style="apple"] body {
      background-color: #f5f5f7 !important;
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] .bg-slate-50 {
      background-color: #f5f5f7 !important;
    }

    /* macOS Translucent Frosted Sidebar & Mobile Bar */
    [data-theme-style="apple"] aside.bg-slate-900 {
      background: rgba(246, 246, 248, 0.94) !important;
      backdrop-filter: blur(28px) saturate(190%) !important;
      -webkit-backdrop-filter: blur(28px) saturate(190%) !important;
      border-right: 1px solid rgba(0, 0, 0, 0.08) !important;
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] header.mobile-nav-bar {
      background: rgba(246, 246, 248, 0.9) !important;
      backdrop-filter: blur(24px) saturate(180%) !important;
      -webkit-backdrop-filter: blur(24px) saturate(180%) !important;
      border-bottom: 1px solid rgba(0, 0, 0, 0.08) !important;
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] header.mobile-nav-bar button {
      color: #333336 !important;
    }

    [data-theme-style="apple"] header.mobile-nav-bar button:hover {
      background-color: rgba(0, 0, 0, 0.06) !important;
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] aside .border-b.border-slate-800,
    [data-theme-style="apple"] aside .border-t.border-slate-800 {
      border-color: rgba(0, 0, 0, 0.06) !important;
    }

    [data-theme-style="apple"] aside .bg-slate-800 {
      background-color: rgba(0, 0, 0, 0.08) !important;
    }

    [data-theme-style="apple"] aside .text-white {
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] aside .text-slate-400,
    [data-theme-style="apple"] aside .text-slate-500 {
      color: #86868b !important;
    }

    [data-theme-style="apple"] aside .text-slate-300 {
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] aside button:hover:not(.bg-blue-600) {
      background-color: rgba(0, 0, 0, 0.05) !important;
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] aside button.sidebar-collapse-toggle {
      background-color: #ffffff !important;
      border-color: rgba(0, 0, 0, 0.1) !important;
      color: #86868b !important;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06) !important;
    }

    [data-theme-style="apple"] aside button.sidebar-collapse-toggle:hover {
      background-color: #f5f5f7 !important;
      border-color: rgba(0, 0, 0, 0.16) !important;
      color: #1d1d1f !important;
    }

    [data-theme-style="apple"] aside .sidebar-view-toggle {
      background-color: rgba(0, 0, 0, 0.06) !important;
      border-color: rgba(0, 0, 0, 0.06) !important;
      border-radius: 10px !important;
    }

    [data-theme-style="apple"] aside .sidebar-view-toggle-btn {
      border-radius: 8px !important;
      color: #515154 !important;
    }

    [data-theme-style="apple"] aside .sidebar-view-toggle-btn.sidebar-view-toggle-active {
      background-color: #ffffff !important;
      color: #1d1d1f !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08) !important;
    }

    [data-theme-style="apple"] aside .sidebar-view-toggle-btn.sidebar-view-toggle-active.bg-blue-600 {
      background-color: #0071e3 !important;
      color: #ffffff !important;
    }

    [data-theme-style="apple"] aside .sidebar-view-toggle-compact {
      background-color: rgba(0, 0, 0, 0.06) !important;
      color: #515154 !important;
    }

    [data-theme-style="apple"] aside .sidebar-view-toggle-compact.sidebar-view-toggle-active {
      background-color: #0071e3 !important;
      color: #ffffff !important;
    }

    [data-theme-style="apple"] aside nav button {
      border-radius: 10px !important;
      font-weight: 500 !important;
      color: #333336 !important;
      transition: background-color 0.15s ease, color 0.15s ease !important;
    }

    [data-theme-style="apple"] aside nav button:hover {
      background-color: rgba(0, 0, 0, 0.05) !important;
      color: #1d1d1f !important;
    }

    /* Active nav item in Apple macOS style */
    [data-theme-style="apple"] aside nav button.bg-blue-600 {
      background-color: #0071e3 !important;
      color: #ffffff !important;
      font-weight: 600 !important;
      box-shadow: 0 1px 3px rgba(0, 113, 227, 0.28), inset 0 1px 0.5px rgba(255, 255, 255, 0.3) !important;
    }

    [data-theme-style="apple"] aside nav button.bg-blue-600 svg {
      color: #ffffff !important;
    }

    /* Apple Squircle Card Styling */
    [data-theme-style="apple"] .bg-white {
      border-radius: 18px !important;
      border: 1px solid rgba(0, 0, 0, 0.06) !important;
      box-shadow: 0 4px 20px -2px rgba(0, 0, 0, 0.04), 0 2px 6px -1px rgba(0, 0, 0, 0.02) !important;
    }

    [data-theme-style="apple"] .border-slate-100,
    [data-theme-style="apple"] .border-slate-200 {
      border-color: rgba(0, 0, 0, 0.07) !important;
    }

    [data-theme-style="apple"] .bg-slate-50\/80,
    [data-theme-style="apple"] .bg-slate-50\/60,
    [data-theme-style="apple"] .bg-slate-50\/70 {
      background-color: rgba(0, 0, 0, 0.025) !important;
      border-radius: 14px !important;
      border-color: rgba(0, 0, 0, 0.06) !important;
    }

    /* Apple Button Styling: Sleek Rounded Capsule / Squircle Consistency */
    [data-theme-style="apple"] .admin-action-btn,
    [data-theme-style="apple"] .admin-btn-open-ledger,
    [data-theme-style="apple"] .admin-btn-reminders,
    [data-theme-style="apple"] .admin-btn-directory,
    [data-theme-style="apple"] button.bg-blue-600,
    [data-theme-style="apple"] button.bg-emerald-600,
    [data-theme-style="apple"] button.bg-purple-600,
    [data-theme-style="apple"] button.bg-indigo-600,
    [data-theme-style="apple"] button.bg-rose-600,
    [data-theme-style="apple"] button.bg-slate-800,
    [data-theme-style="apple"] button.bg-slate-900 {
      border-radius: 980px !important;
      font-weight: 500 !important;
      letter-spacing: -0.01em !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), inset 0 1px 0.5px rgba(255, 255, 255, 0.25) !important;
      transition: background-color 0.15s ease, opacity 0.15s ease, transform 0.1s ease !important;
    }

    [data-theme-style="apple"] .admin-btn-post-tx,
    [data-theme-style="apple"] button.bg-blue-600 {
      background-color: #0071e3 !important;
      color: #ffffff !important;
    }
    [data-theme-style="apple"] .admin-btn-post-tx:hover,
    [data-theme-style="apple"] button.bg-blue-600:hover {
      background-color: #0077ed !important;
    }

    [data-theme-style="apple"] .admin-btn-new-account,
    [data-theme-style="apple"] button.bg-emerald-600 {
      background-color: #34c759 !important;
      color: #ffffff !important;
    }
    [data-theme-style="apple"] .admin-btn-new-account:hover,
    [data-theme-style="apple"] button.bg-emerald-600:hover {
      background-color: #2db84d !important;
    }

    [data-theme-style="apple"] .admin-btn-assess-fees,
    [data-theme-style="apple"] button.bg-purple-600 {
      background-color: #af52de !important;
      color: #ffffff !important;
    }
    [data-theme-style="apple"] .admin-btn-assess-fees:hover,
    [data-theme-style="apple"] button.bg-purple-600:hover {
      background-color: #9f40ce !important;
    }

    [data-theme-style="apple"] .admin-btn-batch-tx,
    [data-theme-style="apple"] button.bg-indigo-600 {
      background-color: #5856d6 !important;
      color: #ffffff !important;
    }
    [data-theme-style="apple"] .admin-btn-batch-tx:hover,
    [data-theme-style="apple"] button.bg-indigo-600:hover {
      background-color: #4745be !important;
    }

    [data-theme-style="apple"] .admin-btn-reminders,
    [data-theme-style="apple"] button.bg-rose-600 {
      background-color: #ff3b30 !important;
      color: #ffffff !important;
    }
    [data-theme-style="apple"] .admin-btn-reminders:hover,
    [data-theme-style="apple"] button.bg-rose-600:hover {
      background-color: #e0342a !important;
    }

    [data-theme-style="apple"] .admin-btn-directory {
      border-radius: 980px !important;
      border: 1px solid rgba(255, 59, 48, 0.3) !important;
      background-color: #ffffff !important;
      color: #ff3b30 !important;
    }
    [data-theme-style="apple"] .admin-btn-directory:hover {
      background-color: #fff2f2 !important;
    }

    [data-theme-style="apple"] .admin-btn-open-ledger,
    [data-theme-style="apple"] button.bg-slate-800,
    [data-theme-style="apple"] button.bg-slate-900 {
      background-color: #48484a !important;
      color: #ffffff !important;
    }
    [data-theme-style="apple"] .admin-btn-open-ledger:hover,
    [data-theme-style="apple"] button.bg-slate-800:hover,
    [data-theme-style="apple"] button.bg-slate-900:hover {
      background-color: #3a3a3c !important;
    }

    /* Apple Cupertino User Dashboard Action Bar & Student Actions */
    [data-theme-style="apple"] .user-action-bar {
      gap: 0.65rem !important;
    }

    [data-theme-style="apple"] .student-action-bar {
      gap: 0.45rem !important;
    }

    [data-theme-style="apple"] .user-action-btn,
    [data-theme-style="apple"] a.user-action-btn,
    [data-theme-style="apple"] .student-action-btn {
      border-radius: 980px !important;
      font-weight: 500 !important;
      letter-spacing: -0.01em !important;
      transition: background-color 0.15s ease, opacity 0.15s ease, transform 0.1s ease !important;
    }

    [data-theme-style="apple"] .user-action-bar .user-action-btn {
      padding-top: 0.65rem !important;
      padding-bottom: 0.65rem !important;
      min-height: 42px !important;
      font-size: 0.8125rem !important;
    }

    /* Primary Pay Button: Apple System Blue */
    [data-theme-style="apple"] .user-btn-pay,
    [data-theme-style="apple"] a.user-btn-pay,
    [data-theme-style="apple"] .student-btn-square {
      background-color: #0071e3 !important;
      color: #ffffff !important;
      border: none !important;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), inset 0 1px 0.5px rgba(255, 255, 255, 0.25) !important;
    }
    [data-theme-style="apple"] .user-btn-pay:hover,
    [data-theme-style="apple"] a.user-btn-pay:hover,
    [data-theme-style="apple"] .student-btn-square:hover {
      background-color: #0077ed !important;
    }

    /* QR Code Button: Apple Dark / Charcoal Capsule */
    [data-theme-style="apple"] .user-btn-qr {
      background-color: #48484a !important;
      color: #ffffff !important;
      border: none !important;
    }
    [data-theme-style="apple"] .user-btn-qr:hover {
      background-color: #3a3a3c !important;
    }

    /* Student QR Code: Apple Translucent Blue Capsule */
    [data-theme-style="apple"] .student-btn-qr {
      background-color: rgba(0, 113, 227, 0.08) !important;
      color: #0071e3 !important;
      border: 1px solid rgba(0, 113, 227, 0.18) !important;
    }
    [data-theme-style="apple"] .student-btn-qr:hover {
      background-color: rgba(0, 113, 227, 0.16) !important;
    }

    /* Credit (Payment): Apple System Green Capsule */
    [data-theme-style="apple"] .user-btn-credit,
    [data-theme-style="apple"] .student-btn-credit {
      background-color: rgba(52, 199, 89, 0.12) !important;
      color: #248a3d !important;
      border: 1px solid rgba(52, 199, 89, 0.25) !important;
    }
    [data-theme-style="apple"] .user-btn-credit:hover,
    [data-theme-style="apple"] .student-btn-credit:hover {
      background-color: rgba(52, 199, 89, 0.2) !important;
    }

    /* Debit (Charge) & Student Delete: Apple System Red Capsule */
    [data-theme-style="apple"] .user-btn-debit,
    [data-theme-style="apple"] .student-btn-debit,
    [data-theme-style="apple"] .student-btn-delete {
      background-color: rgba(255, 59, 48, 0.1) !important;
      color: #d70015 !important;
      border: 1px solid rgba(255, 59, 48, 0.22) !important;
    }
    [data-theme-style="apple"] .user-btn-debit:hover,
    [data-theme-style="apple"] .student-btn-debit:hover,
    [data-theme-style="apple"] .student-btn-delete:hover {
      background-color: rgba(255, 59, 48, 0.18) !important;
    }

    /* Email Statement: Apple System Blue Capsule */
    [data-theme-style="apple"] .user-btn-email {
      background-color: rgba(0, 113, 227, 0.08) !important;
      color: #0071e3 !important;
      border: 1px solid rgba(0, 113, 227, 0.2) !important;
    }
    [data-theme-style="apple"] .user-btn-email:hover {
      background-color: rgba(0, 113, 227, 0.16) !important;
    }

    /* Quick Notes: Apple System Amber Capsule */
    [data-theme-style="apple"] .user-btn-notes,
    [data-theme-style="apple"] .user-btn-notes-card {
      background-color: rgba(255, 149, 0, 0.12) !important;
      color: #b25000 !important;
      border: 1px solid rgba(255, 149, 0, 0.25) !important;
    }
    [data-theme-style="apple"] .user-btn-notes:hover,
    [data-theme-style="apple"] .user-btn-notes-card:hover {
      background-color: rgba(255, 149, 0, 0.2) !important;
    }

    /* Edit Profile / Account: Apple Hairline White Capsule */
    [data-theme-style="apple"] .user-btn-edit {
      background-color: #ffffff !important;
      color: #1d1d1f !important;
      border: 1px solid rgba(0, 0, 0, 0.12) !important;
    }
    [data-theme-style="apple"] .user-btn-edit:hover {
      background-color: rgba(0, 0, 0, 0.04) !important;
      color: #0071e3 !important;
    }

    /* Student Action Bar Buttons Unified Dimensions */
    [data-theme-style="apple"] .student-action-btn {
      padding: 0.35rem 0.65rem !important;
      font-size: 0.72rem !important;
      border-radius: 980px !important;
    }

    /* School Year Toggle & Statement Icon Buttons */
    [data-theme-style="apple"] .user-btn-sy-toggle {
      border-radius: 980px !important;
      background-color: rgba(0, 0, 0, 0.04) !important;
      border: 1px solid rgba(0, 0, 0, 0.08) !important;
      color: #1d1d1f !important;
    }
    [data-theme-style="apple"] .user-btn-sy-toggle:hover {
      background-color: rgba(0, 113, 227, 0.08) !important;
      color: #0071e3 !important;
    }

    [data-theme-style="apple"] .user-icon-btn {
      border-radius: 980px !important;
      background-color: rgba(0, 0, 0, 0.03) !important;
      border: 1px solid rgba(0, 0, 0, 0.08) !important;
      color: #1d1d1f !important;
    }
    [data-theme-style="apple"] .user-icon-btn:hover {
      background-color: rgba(0, 113, 227, 0.08) !important;
      color: #0071e3 !important;
    }

    /* Auxiliary Account Actions (Delete Account, Link Student, Add Student) */
    [data-theme-style="apple"] .user-btn-delete-account {
      background-color: rgba(255, 59, 48, 0.08) !important;
      color: #d70015 !important;
      border: 1px solid rgba(255, 59, 48, 0.2) !important;
      border-radius: 980px !important;
    }
    [data-theme-style="apple"] .user-btn-delete-account:hover {
      background-color: rgba(255, 59, 48, 0.16) !important;
    }

    [data-theme-style="apple"] .user-btn-link-student,
    [data-theme-style="apple"] .user-btn-add-student {
      border-radius: 980px !important;
      border-color: rgba(0, 0, 0, 0.12) !important;
    }

    [data-theme-style="apple"] input,
    [data-theme-style="apple"] select,
    [data-theme-style="apple"] textarea {
      border-radius: 10px !important;
      border-color: rgba(0, 0, 0, 0.12) !important;
      background-color: #ffffff !important;
    }

    [data-theme-style="apple"] input:focus,
    [data-theme-style="apple"] select:focus,
    [data-theme-style="apple"] textarea:focus {
      border-color: #0071e3 !important;
      box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.2) !important;
    }

    /* Modals in Apple theme */
    [data-theme-style="apple"] .fixed.inset-0 > div.bg-white {
      border-radius: 20px !important;
      border: 1px solid rgba(0, 0, 0, 0.08) !important;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.18) !important;
    }
  `;

  useEffect(() => {
    // Apply data-theme and data-theme-style attribute on root document
    document.documentElement.setAttribute('data-theme', colorTheme);
    document.documentElement.setAttribute('data-theme-style', themeStyle);

    // Apply root CSS variables
    const root = document.documentElement;
    root.style.setProperty('--theme-primary', palette.primary);
    root.style.setProperty('--theme-primary-hover', palette.primaryHover);
    root.style.setProperty('--theme-primary-active', palette.primaryActive);
    root.style.setProperty('--theme-light', palette.lightBg);
    root.style.setProperty('--theme-light-hover', palette.lightHover);
    root.style.setProperty('--theme-border', palette.border);
    root.style.setProperty('--theme-text-dark', palette.textDark);
    root.style.setProperty('--theme-ring', palette.ring);
    root.style.setProperty('--theme-font-title', titleFont || 'Inter');

    // Injected CSS overrides safely into document.head
    let styleEl = document.getElementById('theme-dynamic-styles') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'theme-dynamic-styles';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = css;
  }, [colorTheme, titleFont, themeStyle, palette, css]);

  return null;
};
