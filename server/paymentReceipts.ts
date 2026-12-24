import crypto from 'crypto';
import {
  buildStandardEmailHeaderRowHtml,
  buildStandardEmailHeaderText,
  resolveOrganizationLogoAttachment,
} from './emailTemplates';

export interface PublicReceiptEmailParams {
  paymentType: 'student' | 'donation';
  orgTitle: string;
  orgLogo?: string | null;
  treasurerName: string;
  treasurerEmail: string;
  receiptFooter?: string;
  amount: number;
  currency: string;
  description: string;
  studentName?: string | null;
  buyerName?: string | null;
  buyerEmail: string;
  squarePaymentId: string;
  receiptUrl?: string | null;
  cardBrand?: string;
  last4?: string;
  dateIso: string;
  isSandbox?: boolean;
}

export interface GeneratedReceiptEmail {
  receiptNumber: string;
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHeaderBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function getSafeHttpsUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatReceiptMoney(amount: number, currency: string): string {
  const safeCurrency = /^[A-Z]{3}$/.test(currency.toUpperCase()) ? currency.toUpperCase() : 'USD';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: safeCurrency,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)} ${safeCurrency}`;
  }
}

function formatReceiptTimestamp(dateIso: string): string {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return dateIso;
  try {
    return new Intl.DateTimeFormat('en-US', {
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(d);
  } catch {
    return d.toUTCString();
  }
}

/**
 * Generates a unique, human-readable receipt identifier (e.g., RCPT-20261224-8F2K9A).
 */
export function generateReceiptNumber(squarePaymentId: string, dateIso: string): string {
  const datePart = (dateIso || new Date().toISOString()).slice(0, 10).replace(/-/g, '');
  const hash = crypto
    .createHash('sha256')
    .update(`${squarePaymentId}:${dateIso}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();
  return `RCPT-${datePart}-${hash}`;
}

/**
 * Generates both a rich, table-based HTML receipt and a clean plain-text receipt
 * for completed Public Payment Portal contributions (donations and student payments).
 */
export function buildPublicPaymentReceiptEmail(
  params: PublicReceiptEmailParams
): GeneratedReceiptEmail {
  const isDonation = params.paymentType === 'donation';
  const orgTitle = stripHeaderBreaks(params.orgTitle || 'LedgerSystem') || 'LedgerSystem';
  const treasurerName = stripHeaderBreaks(params.treasurerName || 'Treasurer') || 'Treasurer';
  const treasurerEmail = stripHeaderBreaks(params.treasurerEmail || '');
  const currency = (params.currency || 'USD').toUpperCase().trim() || 'USD';
  const formattedAmount = formatReceiptMoney(params.amount, currency);
  const formattedDate = formatReceiptTimestamp(params.dateIso);
  const receiptNumber = generateReceiptNumber(params.squarePaymentId, params.dateIso);
  const supporterName = stripHeaderBreaks(params.buyerName || '');
  const studentName = stripHeaderBreaks(params.studentName || '');
  const description = stripHeaderBreaks(
    params.description || (isDonation ? 'General Donation' : 'Student Account Payment')
  );
  const paymentMethodText = params.cardBrand
    ? `${stripHeaderBreaks(params.cardBrand)} ending in ${stripHeaderBreaks(params.last4 || 'XXXX')}`
    : 'Online Card Payment';
  const safeReceiptUrl = getSafeHttpsUrl(params.receiptUrl);
  const footerNote = (params.receiptFooter || '').trim() ||
    'Thank you for supporting our program! Please retain this email receipt for your records.';

  const receiptHeading = isDonation
    ? 'Official Contribution Receipt'
    : 'Official Payment Receipt';

  const subject = stripHeaderBreaks(
    isDonation
      ? `Receipt ${receiptNumber}: Thank you for your ${formattedAmount} donation to ${orgTitle}`
      : `Receipt ${receiptNumber}: ${formattedAmount} payment for ${studentName || 'Student Account'} — ${orgTitle}`
  ).slice(0, 280);

  // Plain-text version
  const greetingLine = supporterName ? `Dear ${supporterName},` : 'Hello,';
  const introLine = isDonation
    ? `Thank you for your generous contribution of ${formattedAmount} to ${orgTitle}.`
    : `Thank you for your payment of ${formattedAmount} to ${orgTitle}, which has been credited directly to ${studentName || 'the selected student'}'s account.`;

  const textLines: string[] = [
    buildStandardEmailHeaderText(
      { orgTitle, treasurerName, treasurerEmail },
      { subtitle: receiptHeading }
    ),
    '',
    greetingLine,
    '',
    introLine,
    '',
    `Receipt Number:   ${receiptNumber}`,
    `Date & Time:      ${formattedDate}`,
    `Amount Paid:      ${formattedAmount} (${currency})`,
    `Type:             ${isDonation ? 'General Donation (Organization Support)' : `Student Account Payment (${studentName})`}`,
    `Designation/Memo: ${description}`,
    ...(supporterName ? [`Supporter/Payer:  ${supporterName}`] : []),
    `Payment Method:   ${paymentMethodText}`,
    `Confirmation ID:  ${params.squarePaymentId}`,
    ...(params.isSandbox ? ['Mode:             Sandbox Test Transaction (No real funds charged)'] : []),
    '--------------------------------------------------',
    '',
    ...(isDonation
      ? ['Allocation Note: General donations support the organization directly and are not credited to any individual student ledger.', '']
      : []),
    ...(safeReceiptUrl ? [`Processor Receipt: ${safeReceiptUrl}`, ''] : []),
    footerNote,
    '',
    `Questions about this receipt? Reply to this email${treasurerEmail ? ` or contact ${treasurerName} at ${treasurerEmail}` : ''}.`,
    '',
    `Warm regards,`,
    `${treasurerName}`,
    `${orgTitle}`,
  ];
  const text = textLines.join('\n');

  // HTML version (every interpolated value strictly escaped)
  const accentColor = isDonation ? '#be123c' : '#4338ca';
  const safeOrgTitle = escapeHtml(orgTitle);
  const safeHeading = escapeHtml(receiptHeading);
  const safeGreeting = escapeHtml(greetingLine);
  const safeIntro = escapeHtml(introLine);
  const safeReceiptNumber = escapeHtml(receiptNumber);
  const safeDate = escapeHtml(formattedDate);
  const safeAmount = escapeHtml(formattedAmount);
  const safeCurrency = escapeHtml(currency);
  const safeDescription = escapeHtml(description);
  const safeSupporterName = escapeHtml(supporterName);
  const safeStudentName = escapeHtml(studentName);
  const safePaymentMethod = escapeHtml(paymentMethodText);
  const safeSquareId = escapeHtml(params.squarePaymentId);
  const safeFooterNote = escapeHtml(footerNote).replace(/\n/g, '<br />');
  const safeTreasurerName = escapeHtml(treasurerName);
  const safeTreasurerEmail = escapeHtml(treasurerEmail);

  const detailRow = (label: string, valueHtml: string) => `
    <tr>
      <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:13px;vertical-align:top;width:42%;">${label}</td>
      <td style="padding:10px 0;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:600;text-align:right;vertical-align:top;">${valueHtml}</td>
    </tr>
  `;

  const rowsHtml = [
    detailRow('Receipt Number', `<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${safeReceiptNumber}</span>`),
    detailRow('Date &amp; Time', safeDate),
    detailRow(
      isDonation ? 'Contribution Type' : 'Student Credited',
      isDonation ? 'General Donation (Organization Support)' : safeStudentName || 'Student Account'
    ),
    detailRow(isDonation ? 'Designation / Note' : 'Payment Memo', safeDescription),
    ...(safeSupporterName ? [detailRow(isDonation ? 'Donor Name' : 'Payer Name', safeSupporterName)] : []),
    detailRow('Payment Method', safePaymentMethod),
    detailRow(
      'Confirmation ID',
      `<span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;color:#334155;">${safeSquareId}</span>`
    ),
  ].join('');

  const hasLogo = Boolean(resolveOrganizationLogoAttachment(params.orgLogo));
  const standardHeaderRowHtml = buildStandardEmailHeaderRowHtml(
    { orgTitle, treasurerName, treasurerEmail, hasLogo },
    { subtitle: receiptHeading }
  );

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeading} — ${safeOrgTitle}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
      ${standardHeaderRowHtml}
      <tr>
        <td style="padding:28px;">
          <p style="margin:0 0 10px 0;font-size:14px;color:#334155;">${safeGreeting}</p>
          <p style="margin:0 0 22px 0;font-size:14px;line-height:1.55;color:#334155;">${safeIntro}</p>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin-bottom:22px;">
            <tr>
              <td style="padding:18px 20px;text-align:center;">
                <div style="font-size:12px;color:#64748b;font-weight:600;">${isDonation ? 'Total Contribution' : 'Total Paid'} (${safeCurrency})</div>
                <div style="font-size:30px;font-weight:800;color:${accentColor};margin-top:4px;font-variant-numeric:tabular-nums;">${safeAmount}</div>
                ${
                  params.isSandbox
                    ? `<div style="margin-top:6px;font-size:11px;color:#b45309;font-weight:600;">Sandbox Test Transaction — No Real Funds Charged</div>`
                    : ''
                }
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
            ${rowsHtml}
          </table>

          ${
            isDonation
              ? `<p style="margin:18px 0 0 0;font-size:12px;line-height:1.5;color:#64748b;">General donations support ${safeOrgTitle} directly and are not credited to any individual student ledger.</p>`
              : ''
          }

          ${
            safeReceiptUrl
              ? `<div style="margin-top:22px;text-align:center;">
                  <a href="${escapeHtml(safeReceiptUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:10px 20px;background-color:${accentColor};color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;border-radius:8px;">View Payment Processor Receipt</a>
                </div>`
              : ''
          }

          <div style="margin-top:24px;padding-top:18px;border-top:1px solid #e2e8f0;font-size:13px;line-height:1.55;color:#475569;">
            ${safeFooterNote}
          </div>

          <div style="margin-top:18px;font-size:12px;color:#64748b;line-height:1.5;">
            Questions about this receipt? Reply to this message${
              safeTreasurerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(treasurerEmail)
                ? ` or contact <strong>${safeTreasurerName}</strong> at <a href="mailto:${safeTreasurerEmail}" style="color:#4338ca;text-decoration:none;">${safeTreasurerEmail}</a>`
                : ''
            }.
          </div>
        </td>
      </tr>
      <tr>
        <td style="background-color:#f8fafc;padding:14px 28px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center;">
          ${safeOrgTitle} · Automated Contribution Receipt · ${safeReceiptNumber}
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    receiptNumber,
    subject,
    text,
    html,
  };
}
