import React, { useEffect } from 'react';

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
}

export const ThemeStyles: React.FC<ThemeStylesProps> = ({
  colorTheme = 'blue',
  titleFont = 'Inter',
}) => {
  const palette = THEME_PALETTES[colorTheme] || THEME_PALETTES.blue;

  const css = `
    :root[data-theme="${colorTheme}"] {
      --theme-primary: ${palette.primary};
      --theme-primary-hover: ${palette.primaryHover};
      --theme-light: ${palette.lightBg};
      --theme-border: ${palette.border};
      --theme-text-dark: ${palette.textDark};
    }

    [data-theme="${colorTheme}"] .bg-blue-600,
    [data-theme="${colorTheme}"] .bg-blue-700 {
      background-color: ${palette.primary} !important;
    }

    [data-theme="${colorTheme}"] .hover\\:bg-blue-700:hover,
    [data-theme="${colorTheme}"] .hover\\:bg-blue-800:hover,
    [data-theme="${colorTheme}"] .bg-blue-600:hover {
      background-color: ${palette.primaryHover} !important;
    }

    [data-theme="${colorTheme}"] .text-blue-600,
    [data-theme="${colorTheme}"] .text-blue-500,
    [data-theme="${colorTheme}"] .text-blue-700 {
      color: ${palette.primary} !important;
    }

    [data-theme="${colorTheme}"] .hover\\:text-blue-600:hover,
    [data-theme="${colorTheme}"] .hover\\:text-blue-700:hover,
    [data-theme="${colorTheme}"] .hover\\:text-blue-800:hover {
      color: ${palette.primaryHover} !important;
    }

    [data-theme="${colorTheme}"] .bg-blue-50 {
      background-color: ${palette.lightBg} !important;
    }

    [data-theme="${colorTheme}"] .hover\\:bg-blue-50:hover,
    [data-theme="${colorTheme}"] .hover\\:bg-blue-100:hover,
    [data-theme="${colorTheme}"] .bg-blue-100 {
      background-color: ${palette.lightHover} !important;
    }

    [data-theme="${colorTheme}"] .text-blue-700,
    [data-theme="${colorTheme}"] .text-blue-800,
    [data-theme="${colorTheme}"] .text-blue-900 {
      color: ${palette.textDark} !important;
    }

    [data-theme="${colorTheme}"] .border-blue-100,
    [data-theme="${colorTheme}"] .border-blue-200 {
      border-color: ${palette.border} !important;
    }

    [data-theme="${colorTheme}"] .focus\\:ring-blue-500:focus,
    [data-theme="${colorTheme}"] .focus-within\\:ring-blue-500:focus-within {
      --tw-ring-color: ${palette.primary} !important;
    }

    [data-theme="${colorTheme}"] .text-blue-400 {
      color: ${palette.border} !important;
    }

    [data-theme="${colorTheme}"] .hover\\:border-blue-300:hover,
    [data-theme="${colorTheme}"] .hover\\:border-blue-400:hover {
      border-color: ${palette.primary} !important;
    }
  `;

  useEffect(() => {
    // Apply data-theme attribute on root document
    document.documentElement.setAttribute('data-theme', colorTheme);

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
  }, [colorTheme, titleFont, palette, css]);

  return null;
};
