export const DEFAULT_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="ledgerLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#3b82f6"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#ledgerLogoGrad)"/>
  <g fill="none" stroke="#ffffff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round">
    <line x1="64" y1="22" x2="64" y2="106"/>
    <path d="M86 44H54a14 14 0 0 0 0 28h20a14 14 0 0 1 0 28H42"/>
  </g>
</svg>`;

export const DEFAULT_LOGO_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(DEFAULT_LOGO_SVG)}`;
export const DEFAULT_LOGO_URL = '/default-logo.svg';

/**
 * Image error handler that gracefully falls back to the default logo
 * when the configured user logo cannot be loaded or is not found.
 */
export const handleLogoImageError = (
  e: React.SyntheticEvent<HTMLImageElement, Event>,
  fallbackSrc: string = DEFAULT_LOGO_DATA_URL
) => {
  const target = e.currentTarget;
  if (target.src !== fallbackSrc && !target.src.endsWith(DEFAULT_LOGO_URL)) {
    target.onerror = null;
    target.src = fallbackSrc;
  }
};
