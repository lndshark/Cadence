export const DEFAULT_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="cadenceLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4f46e5"/>
      <stop offset="55%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
    <linearGradient id="cadenceSheen" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.16"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#cadenceLogoGrad)"/>
  <rect width="128" height="128" rx="28" fill="url(#cadenceSheen)"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M87.6 39.5A34 34 0 1 0 87.6 88.5" stroke="#ffffff" stroke-width="10.5"/>
    <line x1="65" y1="56.5" x2="65" y2="71.5" stroke="#ffffff" stroke-opacity="0.88" stroke-width="8.5"/>
    <line x1="81" y1="49" x2="81" y2="79" stroke="#ffffff" stroke-width="8.5"/>
    <line x1="97" y1="56.5" x2="97" y2="71.5" stroke="#ffffff" stroke-opacity="0.88" stroke-width="8.5"/>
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
