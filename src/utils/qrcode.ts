import QRCode from 'qrcode';

export interface PaymentSlipOptions {
  studentName: string;
  studentDetails?: string;
  parentName: string;
  parentEmail?: string;
  balance: number;
  paymentUrl: string;
  qrCodeDataUrl: string;
  orgTitle?: string;
  orgLogo?: string | null;
}

/**
 * Resolves the payment URL for a specific student and account.
 * By default, returns the configured payment URL directly as requested.
 * If the configured payment URL includes query placeholders like {student}, {studentId},
 * {amount}, or {account}, they are replaced.
 */
export function resolvePaymentUrl(
  paymentUrl: string,
  student?: { id: string; name: string } | null,
  amount?: number | null,
  user?: { id: string; name: string } | null
): string {
  if (!paymentUrl || !paymentUrl.trim()) {
    return '';
  }

  let url = paymentUrl.trim();

  // Ensure scheme is present if missing, and strictly enforce http/https only
  if (!/^https?:\/\//i.test(url)) {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) {
      return '';
    }
    url = `https://${url}`;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
  } catch {
    return '';
  }

  // If placeholders exist, replace them
  if (student?.name) {
    url = url.replace(/\{student\}/gi, encodeURIComponent(student.name));
  }
  if (student?.id) {
    url = url.replace(/\{studentId\}/gi, encodeURIComponent(student.id));
  }
  if (user?.name) {
    url = url.replace(/\{account\}/gi, encodeURIComponent(user.name));
    url = url.replace(/\{parent\}/gi, encodeURIComponent(user.name));
  }
  if (user?.id) {
    url = url.replace(/\{userId\}/gi, encodeURIComponent(user.id));
  }
  if (typeof amount === 'number' && !isNaN(amount)) {
    const formattedAmt = Math.abs(amount).toFixed(2);
    url = url.replace(/\{amount\}/gi, encodeURIComponent(formattedAmt));
  }

  return url;
}

/**
 * Builds the publicly accessible, no-login payment portal URL where
 * payers can select a student name and submit a payment.
 */
export function getPublicPaymentPortalUrl(studentId?: string | null): string {
  if (typeof window === 'undefined') return '/pay';
  const base = `${window.location.origin}/pay`;
  if (studentId && studentId.trim()) {
    return `${base}?studentId=${encodeURIComponent(studentId.trim())}`;
  }
  return base;
}

/**
 * Generates a high-quality QR code data URL (PNG format)
 */
export async function generateQrCodeDataUrl(
  text: string,
  options?: {
    width?: number;
    margin?: number;
    color?: {
      dark?: string;
      light?: string;
    };
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  }
): Promise<string> {
  if (!text) return '';

  return await QRCode.toDataURL(text, {
    width: options?.width || 360,
    margin: options?.margin ?? 2,
    errorCorrectionLevel: options?.errorCorrectionLevel || 'H',
    color: {
      dark: options?.color?.dark || '#0f172a',
      light: options?.color?.light || '#ffffff',
    },
  });
}

/**
 * Triggers a browser download of the QR code image
 */
export function downloadQrCode(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Generates a crisp, printable branded PNG poster for the generic public payment QR code
 * using HTML5 canvas (avoids window.open popups).
 */
export async function downloadBrandedQrPoster(options: {
  qrCodeDataUrl: string;
  paymentUrl: string;
  orgTitle?: string;
  subtitle?: string;
  filename?: string;
}): Promise<void> {
  const {
    qrCodeDataUrl,
    paymentUrl,
    orgTitle = 'Student Account Payments',
    subtitle = 'Scan with your phone camera to pay — no login required',
    filename = 'Public_Payment_QR_Poster.png',
  } = options;

  const canvas = document.createElement('canvas');
  const width = 900;
  const height = 1160;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    downloadQrCode(qrCodeDataUrl, filename);
    return;
  }

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Top accent bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, width, 16);

  // Outer frame
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 44, width - 72, height - 88);

  // Title
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 42px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(orgTitle.slice(0, 38), width / 2, 130);

  // Badge label
  ctx.fillStyle = '#4f46e5';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('QUICK STUDENT PAYMENT PORTAL', width / 2, 178);

  // Subtitle
  ctx.fillStyle = '#475569';
  ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(subtitle.slice(0, 65), width / 2, 224);

  // Load and draw QR image centered
  await new Promise<void>(resolve => {
    const img = new Image();
    img.onload = () => {
      const qrSize = 540;
      const qrX = (width - qrSize) / 2;
      const qrY = 270;

      // Subtle card shadow/border around QR
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3;
      ctx.strokeRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48);

      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = qrCodeDataUrl;
  });

  // Steps / instructions
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('1. Scan QR Code   •   2. Select Student   •   3. Pay Securely', width / 2, 900);

  // URL pill
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(80, 938, width - 160, 74);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(80, 938, width - 160, 74);

  ctx.fillStyle = '#334155';
  ctx.font = '600 21px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const displayUrl = paymentUrl.length > 56 ? `${paymentUrl.slice(0, 53)}...` : paymentUrl;
  ctx.fillText(displayUrl, width / 2, 983);

  // Footer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('No account login required • Payments credit directly to the selected student', width / 2, 1072);

  downloadQrCode(canvas.toDataURL('image/png'), filename);
}

/**
 * Opens a print dialog with a formatted payment slip for parents to scan
 */
export function printPaymentSlip(options: PaymentSlipOptions): void {
  const printWindow = window.open('', '', 'height=800,width=800');
  if (!printWindow) {
    console.warn('Popup blocked when printing payment slip');
    return;
  }

  const {
    studentName,
    studentDetails,
    parentName,
    parentEmail,
    balance,
    paymentUrl,
    qrCodeDataUrl,
    orgTitle = 'Student Account Payment Slip',
    orgLogo,
  } = options;

  const formattedBalance = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(balance);

  const balanceColor = balance < 0 ? '#dc2626' : balance > 0 ? '#16a34a' : '#334155';
  const balanceLabel = balance < 0 ? 'Amount Owed / Outstanding' : balance > 0 ? 'Account Credit Balance' : 'Zero Balance';

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>Payment QR Code - ${studentName}</title>
        <style>
          @page {
            size: auto;
            margin: 20mm;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            color: #0f172a;
            padding: 24px;
            margin: 0;
            background: #ffffff;
          }
          .card {
            border: 2px dashed #94a3b8;
            border-radius: 16px;
            padding: 32px;
            max-width: 580px;
            margin: 0 auto;
            background: #ffffff;
          }
          .header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            border-bottom: 2px solid #e2e8f0;
            padding-bottom: 16px;
            margin-bottom: 20px;
          }
          .header-title {
            font-size: 20px;
            font-weight: 800;
            color: #1e293b;
          }
          .header-sub {
            font-size: 12px;
            color: #64748b;
            margin-top: 2px;
          }
          .logo {
            max-height: 48px;
            max-width: 140px;
            object-fit: contain;
          }
          .student-banner {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            padding: 16px;
            margin-bottom: 24px;
          }
          .student-name {
            font-size: 22px;
            font-weight: 800;
            color: #0f172a;
          }
          .student-meta {
            font-size: 13px;
            color: #475569;
            margin-top: 4px;
          }
          .account-row {
            display: flex;
            justify-content: space-between;
            font-size: 13px;
            color: #334155;
            margin-top: 8px;
            padding-top: 8px;
            border-top: 1px dashed #cbd5e1;
          }
          .qr-section {
            text-align: center;
            margin: 24px 0;
            padding: 20px;
            background: #fafafa;
            border: 1px solid #f1f5f9;
            border-radius: 14px;
          }
          .qr-img {
            width: 220px;
            height: 220px;
            border-radius: 8px;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
            background: #ffffff;
            padding: 8px;
          }
          .instruction {
            font-size: 14px;
            font-weight: 700;
            color: #1e293b;
            margin-top: 12px;
          }
          .sub-instruction {
            font-size: 12px;
            color: #64748b;
            margin-top: 4px;
            max-width: 360px;
            margin-left: auto;
            margin-right: auto;
          }
          .balance-box {
            text-align: center;
            margin: 16px 0;
            padding: 14px;
            border-radius: 10px;
            background: #f1f5f9;
          }
          .balance-val {
            font-size: 26px;
            font-weight: 800;
            color: ${balanceColor};
          }
          .balance-txt {
            font-size: 11px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #64748b;
          }
          .url-box {
            font-family: monospace;
            font-size: 11px;
            color: #475569;
            word-break: break-all;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 6px;
            padding: 8px 12px;
            margin-top: 12px;
          }
          .footer {
            margin-top: 24px;
            text-align: center;
            font-size: 11px;
            color: #94a3b8;
            border-top: 1px solid #e2e8f0;
            padding-top: 12px;
          }
          @media print {
            body { padding: 0; }
            .card { border: 1.5px solid #64748b; }
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <div>
              <div class="header-title">${orgTitle}</div>
              <div class="header-sub">Direct Parent Online Payment Slip</div>
            </div>
            ${orgLogo ? `<img src="${orgLogo}" class="logo" alt="Logo" onerror="this.style.display='none'" />` : ''}
          </div>

          <div class="student-banner">
            <div class="student-name">${studentName}</div>
            ${studentDetails ? `<div class="student-meta">${studentDetails}</div>` : ''}
            <div class="account-row">
              <span><strong>Account / Parent:</strong> ${parentName}</span>
              ${parentEmail ? `<span>${parentEmail}</span>` : ''}
            </div>
          </div>

          <div class="balance-box">
            <div class="balance-txt">${balanceLabel}</div>
            <div class="balance-val">${formattedBalance}</div>
          </div>

          <div class="qr-section">
            <img src="${qrCodeDataUrl}" class="qr-img" alt="Payment QR Code for ${studentName}" />
            <div class="instruction">📷 Scan with Phone Camera to Pay Directly</div>
            <div class="sub-instruction">Open your smartphone camera app, point it at the QR code above, and tap the prompt to open the secure payment link.</div>
            <div class="url-box">${paymentUrl}</div>
          </div>

          <div class="footer">
            Printed on ${new Date().toLocaleDateString()} &bull; Fast, direct mobile payment for parents
          </div>
        </div>
      </body>
    </html>
  `);

  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
    printWindow.close();
  }, 400);
}
