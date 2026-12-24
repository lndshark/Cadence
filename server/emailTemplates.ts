import path from 'path';
import fs from 'fs';

export const EMAIL_LOGO_CID = 'org-logo@ledgersystem.local';

const LOGOS_DIR = path.resolve(process.cwd(), 'uploads/logos');
const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const MAX_LOGO_BYTES = 3 * 1024 * 1024;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

export interface EmailLogoAttachment {
  filename: string;
  path: string;
  cid: string;
  contentType: string;
}

export interface EmailBranding {
  orgTitle: string;
  treasurerName: string;
  treasurerEmail: string;
  logoAttachment: EmailLogoAttachment | null;
}

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripEmailHeaderBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function querySettingsMap(db: any, keys: string[]): Record<string, string> {
  const placeholders = keys.map(() => '?').join(', ');
  const stmt = db.prepare(`SELECT key, value FROM settings WHERE key IN (${placeholders})`);
  try {
    stmt.bind(keys);
    const map: Record<string, string> = {};
    while (stmt.step()) {
      const row = stmt.getAsObject();
      map[String(row.key)] = String(row.value ?? '');
    }
    return map;
  } finally {
    stmt.free();
  }
}

function tryBuildLogoAttachment(
  candidatePath: string,
  allowedBaseDir: string
): EmailLogoAttachment | null {
  try {
    const resolved = path.resolve(candidatePath);
    if (!resolved.startsWith(allowedBaseDir + path.sep)) {
      return null;
    }
    if (!fs.existsSync(resolved)) {
      return null;
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_LOGO_BYTES) {
      return null;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = EXT_TO_CONTENT_TYPE[ext];
    if (!contentType) {
      return null;
    }
    return {
      filename: `organization-logo${ext}`,
      path: resolved,
      cid: EMAIL_LOGO_CID,
      contentType,
    };
  } catch {
    return null;
  }
}

/**
 * Safely resolves the organization's logo file on disk for inline CID embedding,
 * strictly confined to uploads/logos or public/default-logo.svg.
 */
export function resolveOrganizationLogoAttachment(rawLogo?: string | null): EmailLogoAttachment | null {
  if (rawLogo && typeof rawLogo === 'string') {
    const trimmed = rawLogo.trim();
    if (trimmed.startsWith('/api/logo/')) {
      const safeName = path.basename(trimmed.replace('/api/logo/', ''));
      if (safeName && safeName !== '.' && safeName !== '..') {
        const uploaded = tryBuildLogoAttachment(path.join(LOGOS_DIR, safeName), LOGOS_DIR);
        if (uploaded) return uploaded;
      }
    }
  }

  // Fallback to default logo stored in uploads/logos or public/
  const defaultUploaded = tryBuildLogoAttachment(
    path.join(LOGOS_DIR, 'default_logo.svg'),
    LOGOS_DIR
  );
  if (defaultUploaded) return defaultUploaded;

  return tryBuildLogoAttachment(path.join(PUBLIC_DIR, 'default-logo.svg'), PUBLIC_DIR);
}

/**
 * Loads organization email branding (logo, organization name, treasurer name & email)
 * directly from SQLite settings.
 */
export function getEmailBranding(db: any): EmailBranding {
  const map = querySettingsMap(db, ['title', 'logo', 'treasurerName', 'treasurerEmail']);
  const orgTitle = stripEmailHeaderBreaks(map.title || 'LedgerSystem') || 'LedgerSystem';
  const treasurerName = stripEmailHeaderBreaks(map.treasurerName || 'Treasurer') || 'Treasurer';
  const treasurerEmail = stripEmailHeaderBreaks(map.treasurerEmail || '');
  const logoAttachment = resolveOrganizationLogoAttachment(map.logo);

  return {
    orgTitle,
    treasurerName,
    treasurerEmail,
    logoAttachment,
  };
}

/**
 * Renders the standard branded email header table row (<tr>...</tr>) featuring:
 * - Organization Logo (CID inline image or clean monogram fallback)
 * - Organization Name
 * - Treasurer Name & Email Address
 * - Optional subtitle/kicker (e.g., "Official Contribution Receipt")
 */
export function buildStandardEmailHeaderRowHtml(
  branding: {
    orgTitle: string;
    treasurerName: string;
    treasurerEmail: string;
    hasLogo?: boolean;
  },
  options?: {
    subtitle?: string;
  }
): string {
  const rawOrgTitle = stripEmailHeaderBreaks(branding.orgTitle || 'LedgerSystem') || 'LedgerSystem';
  const safeOrgTitle = escapeEmailHtml(rawOrgTitle);
  const safeTreasurerName = escapeEmailHtml(stripEmailHeaderBreaks(branding.treasurerName || 'Treasurer'));
  const rawEmail = stripEmailHeaderBreaks(branding.treasurerEmail || '');
  const hasValidEmail = Boolean(rawEmail && EMAIL_REGEX.test(rawEmail));
  const safeTreasurerEmail = escapeEmailHtml(rawEmail);
  const safeSubtitle = options?.subtitle
    ? escapeEmailHtml(stripEmailHeaderBreaks(options.subtitle))
    : '';
  const rawInitials =
    rawOrgTitle
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() || '')
      .join('') || 'LS';
  const initials = escapeEmailHtml(rawInitials);

  const logoCellHtml = branding.hasLogo
    ? `<td style="width:56px;vertical-align:middle;padding-right:14px;">
        <div style="width:52px;height:52px;border-radius:10px;background-color:#ffffff;border:1px solid rgba(255,255,255,0.18);padding:4px;box-sizing:border-box;text-align:center;line-height:42px;">
          <img src="cid:${EMAIL_LOGO_CID}" alt="${safeOrgTitle} logo" width="44" height="44" style="display:block;width:44px;height:44px;object-fit:contain;border-radius:6px;border:0;" />
        </div>
      </td>`
    : `<td style="width:56px;vertical-align:middle;padding-right:14px;">
        <div style="width:48px;height:48px;border-radius:10px;background-color:#2563eb;color:#ffffff;font-size:17px;font-weight:700;text-align:center;line-height:48px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
          ${initials}
        </div>
      </td>`;

  const treasurerLineHtml = hasValidEmail
    ? `Treasurer: <strong style="color:#f8fafc;font-weight:600;">${safeTreasurerName}</strong> <span style="color:#64748b;">&middot;</span> <a href="mailto:${safeTreasurerEmail}" style="color:#93c5fd;text-decoration:none;">${safeTreasurerEmail}</a>`
    : `Treasurer: <strong style="color:#f8fafc;font-weight:600;">${safeTreasurerName}</strong>`;

  return `<tr>
        <td style="background-color:#0f172a;padding:22px 26px;color:#ffffff;border-bottom:3px solid #2563eb;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
            <tr>
              ${logoCellHtml}
              <td style="vertical-align:middle;">
                ${
                  safeSubtitle
                    ? `<div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#93c5fd;font-weight:600;margin-bottom:3px;">${safeSubtitle}</div>`
                    : ''
                }
                <div style="font-size:19px;font-weight:700;line-height:1.25;color:#ffffff;">${safeOrgTitle}</div>
                <div style="font-size:12px;line-height:1.45;color:#cbd5e1;margin-top:4px;">${treasurerLineHtml}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
}

/**
 * Renders the standard plain-text email header featuring Organization Name,
 * Treasurer Name, and Treasurer Email Address.
 */
export function buildStandardEmailHeaderText(
  branding: {
    orgTitle: string;
    treasurerName: string;
    treasurerEmail: string;
  },
  options?: {
    subtitle?: string;
  }
): string {
  const orgTitle = stripEmailHeaderBreaks(branding.orgTitle || 'LedgerSystem');
  const treasurerName = stripEmailHeaderBreaks(branding.treasurerName || 'Treasurer');
  const treasurerEmail = stripEmailHeaderBreaks(branding.treasurerEmail || '');
  const subtitle = options?.subtitle ? stripEmailHeaderBreaks(options.subtitle) : '';

  const lines = [
    '==================================================',
    orgTitle,
    ...(subtitle ? [subtitle] : []),
    treasurerEmail
      ? `Treasurer: ${treasurerName} (${treasurerEmail})`
      : `Treasurer: ${treasurerName}`,
    '==================================================',
  ];
  return lines.join('\n');
}

/**
 * Prepends the standard plain-text header to an outgoing plain-text email body
 * unless the message already starts with the standard divider banner.
 */
export function prependStandardEmailTextHeader(
  branding: EmailBranding,
  message: string
): string {
  const trimmed = message.trimStart();
  if (trimmed.startsWith('==================================================')) {
    return message;
  }
  return `${buildStandardEmailHeaderText(branding)}\n\n${message}`;
}

function formatMessageBodyToSafeHtml(message: string): string {
  const normalized = message.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return '';

  const paragraphs = normalized.split(/\n{2,}/);
  return paragraphs
    .map(para => {
      const escaped = escapeEmailHtml(para).replace(/\n/g, '<br />');
      return `<p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#1e293b;">${escaped}</p>`;
    })
    .join('\n');
}

/**
 * Wraps any standard outgoing plain-text email message into a responsive,
 * cleanly branded HTML email featuring the standard organization header
 * (logo, organization name, treasurer name, and email address).
 */
export function buildStandardEmailHtmlDocument(
  branding: EmailBranding,
  params: {
    subject: string;
    message: string;
    subtitle?: string;
  }
): string {
  const safeSubject = escapeEmailHtml(stripEmailHeaderBreaks(params.subject || branding.orgTitle));
  const safeOrgTitle = escapeEmailHtml(branding.orgTitle);
  const safeTreasurerName = escapeEmailHtml(branding.treasurerName);
  const rawEmail = stripEmailHeaderBreaks(branding.treasurerEmail || '');
  const hasValidEmail = Boolean(rawEmail && EMAIL_REGEX.test(rawEmail));
  const safeTreasurerEmail = escapeEmailHtml(rawEmail);

  const headerRow = buildStandardEmailHeaderRowHtml(
    {
      orgTitle: branding.orgTitle,
      treasurerName: branding.treasurerName,
      treasurerEmail: branding.treasurerEmail,
      hasLogo: Boolean(branding.logoAttachment),
    },
    { subtitle: params.subtitle }
  );

  const bodyHtml = formatMessageBodyToSafeHtml(params.message);

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeSubject}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
      ${headerRow}
      <tr>
        <td style="padding:26px 26px 14px 26px;">
          ${bodyHtml}
        </td>
      </tr>
      <tr>
        <td style="background-color:#f8fafc;padding:14px 26px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.5;">
          <strong style="color:#334155;">${safeOrgTitle}</strong> &middot; ${safeTreasurerName}${
            hasValidEmail
              ? ` &middot; <a href="mailto:${safeTreasurerEmail}" style="color:#2563eb;text-decoration:none;">${safeTreasurerEmail}</a>`
              : ''
          }
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
