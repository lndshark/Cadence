import jsQR from 'jsqr';
import { Asset } from '../types/ledger';
import { generateQrCodeDataUrl, downloadQrCode } from './qrcode';

export interface ParsedAssetScanResult {
  asset: Asset | null;
  extractedCode: string;
  matchedBy: 'url' | 'tag' | 'id' | 'serial' | null;
}

/**
 * Builds the scannable URL encoded inside an asset's QR code.
 * Scanning with a phone camera opens the app and jumps directly to the asset,
 * and scanning with the in-app QR scanner resolves the tag immediately.
 */
export function getAssetQrUrl(assetTag: string): string {
  const cleanTag = assetTag.trim();
  if (typeof window === 'undefined') {
    return `/?asset=${encodeURIComponent(cleanTag)}`;
  }
  return `${window.location.origin}/?asset=${encodeURIComponent(cleanTag)}`;
}

/**
 * Generates a high-contrast QR code data URL for a specific asset.
 */
export async function generateAssetQrDataUrl(
  asset: Pick<Asset, 'assetTag'>,
  width = 360
): Promise<string> {
  return generateQrCodeDataUrl(getAssetQrUrl(asset.assetTag), {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

/**
 * Parses a raw QR code / barcode string and attempts to match it against the current asset inventory.
 * Supports:
 * - App asset URLs (?asset=TAG, ?assetTag=TAG, ?assetId=ID)
 * - JSON payloads ({"assetTag":"..."} or {"id":"..."})
 * - Prefixed strings (ASSET:TAG)
 * - Direct Asset IDs, internal IDs, or Serial Numbers
 */
export function parseScannedAssetCode(
  rawInput: string,
  assets: Asset[]
): ParsedAssetScanResult {
  const raw = rawInput.trim();
  if (!raw) {
    return { asset: null, extractedCode: '', matchedBy: null };
  }

  let candidateTag = raw;
  let candidateId = '';
  let fromUrl = false;

  // 1. Try URL parsing (full URL or relative path with query)
  if (/^https?:\/\//i.test(raw) || raw.startsWith('/?')) {
    try {
      const parsed = new URL(
        raw.startsWith('/?') ? `https://placeholder.local${raw}` : raw
      );
      const qAsset =
        parsed.searchParams.get('asset') || parsed.searchParams.get('assetTag');
      const qAssetId = parsed.searchParams.get('assetId');
      if (qAsset && qAsset.trim()) {
        candidateTag = qAsset.trim();
        fromUrl = true;
      } else if (qAssetId && qAssetId.trim()) {
        candidateId = qAssetId.trim();
        candidateTag = qAssetId.trim();
        fromUrl = true;
      }
    } catch {
      // Fall through to other formats
    }
  }

  // 2. Try JSON object payload
  if (!fromUrl && raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const obj = JSON.parse(raw);
      if (typeof obj?.assetTag === 'string' && obj.assetTag.trim()) {
        candidateTag = obj.assetTag.trim();
      } else if (typeof obj?.tag === 'string' && obj.tag.trim()) {
        candidateTag = obj.tag.trim();
      }
      if (typeof obj?.id === 'string' && obj.id.trim()) {
        candidateId = obj.id.trim();
      } else if (typeof obj?.assetId === 'string' && obj.assetId.trim()) {
        candidateId = obj.assetId.trim();
      }
    } catch {
      // Not JSON
    }
  }

  // 3. Try ASSET: prefix
  if (!fromUrl && /^asset:/i.test(candidateTag)) {
    candidateTag = candidateTag.replace(/^asset:/i, '').trim();
  }

  const normalizedCandidate = candidateTag.toLowerCase();

  // Match by exact assetTag (case-insensitive)
  const byTag = assets.find(
    a => a.assetTag.trim().toLowerCase() === normalizedCandidate
  );
  if (byTag) {
    return {
      asset: byTag,
      extractedCode: candidateTag,
      matchedBy: fromUrl ? 'url' : 'tag',
    };
  }

  // Match by internal asset ID
  const idToCheck = candidateId || candidateTag;
  const byId = assets.find(a => a.id === idToCheck);
  if (byId) {
    return {
      asset: byId,
      extractedCode: byId.assetTag,
      matchedBy: fromUrl ? 'url' : 'id',
    };
  }

  // Match by serial number (case-insensitive)
  const bySerial = assets.find(
    a =>
      Boolean(a.serialNumber && a.serialNumber.trim()) &&
      a.serialNumber!.trim().toLowerCase() === normalizedCandidate
  );
  if (bySerial) {
    return {
      asset: bySerial,
      extractedCode: candidateTag,
      matchedBy: 'serial',
    };
  }

  return {
    asset: null,
    extractedCode: candidateTag,
    matchedBy: null,
  };
}

/**
 * Decodes a QR code from a user-selected image file (PNG/JPG/WebP).
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read the selected image.'));
      image.src = objectUrl;
    });

    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const decoded = jsQR(imageData.data, width, height, {
      inversionAttempts: 'attemptBoth',
    });
    return decoded?.data?.trim() || null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load QR image'));
    img.src = src;
  });
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number
) {
  if (!text) return;
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  ctx.fillText(`${trimmed}…`, x, y);
}

function drawWrappedLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  let linesDrawn = 0;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      if (linesDrawn + 1 >= maxLines) {
        drawTruncatedText(ctx, `${line} ${words.slice(i).join(' ')}`, x, y + linesDrawn * lineHeight, maxWidth);
        return linesDrawn + 1;
      }
      ctx.fillText(line, x, y + linesDrawn * lineHeight);
      linesDrawn++;
      line = words[i];
    } else {
      line = testLine;
    }
  }

  if (line && linesDrawn < maxLines) {
    drawTruncatedText(ctx, line, x, y + linesDrawn * lineHeight, maxWidth);
    linesDrawn++;
  }
  return linesDrawn;
}

/**
 * Draws a single crisp asset sticker label onto a canvas context.
 */
function drawLabelCard(
  ctx: CanvasRenderingContext2D,
  qrImg: HTMLImageElement,
  asset: Asset,
  orgTitle: string,
  x: number,
  y: number,
  w: number,
  h: number
) {
  // White label card with crisp hairline border
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

  const pad = Math.round(h * 0.09);
  const qrSize = h - pad * 2;
  const qrX = x + pad;
  const qrY = y + pad;

  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

  // Subtle vertical divider between QR and text
  const textX = qrX + qrSize + Math.round(pad * 0.9);
  const textMaxW = x + w - textX - pad;

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(qrX + qrSize + Math.round(pad * 0.45), y + pad);
  ctx.lineTo(qrX + qrSize + Math.round(pad * 0.45), y + h - pad);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const scale = h / 320;
  let cursorY = y + pad + Math.round(4 * scale);

  // Organization kicker
  ctx.fillStyle = '#64748b';
  ctx.font = `600 ${Math.max(13, Math.round(18 * scale))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  drawTruncatedText(ctx, orgTitle || 'Asset Inventory', textX, cursorY, textMaxW);
  cursorY += Math.round(28 * scale);

  // Asset ID (dominant monospace anchor)
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${Math.max(20, Math.round(36 * scale))}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
  drawTruncatedText(ctx, asset.assetTag, textX, cursorY, textMaxW);
  cursorY += Math.round(48 * scale);

  // Asset Name (up to 2 lines)
  ctx.fillStyle = '#1e293b';
  ctx.font = `600 ${Math.max(15, Math.round(24 * scale))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const lines = drawWrappedLines(
    ctx,
    asset.name,
    textX,
    cursorY,
    textMaxW,
    Math.round(30 * scale),
    2
  );
  cursorY += lines * Math.round(30 * scale) + Math.round(14 * scale);

  // Category & Location metadata
  const metaParts = [asset.category, asset.location?.trim()].filter(Boolean);
  if (metaParts.length > 0) {
    ctx.fillStyle = '#475569';
    ctx.font = `500 ${Math.max(12, Math.round(18 * scale))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    drawTruncatedText(ctx, metaParts.join(' · '), textX, cursorY, textMaxW);
    cursorY += Math.round(26 * scale);
  }

  // Serial number if present
  if (asset.serialNumber?.trim()) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 ${Math.max(11, Math.round(16 * scale))}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    drawTruncatedText(ctx, `S/N: ${asset.serialNumber.trim()}`, textX, cursorY, textMaxW);
  }

  // Bottom instruction line
  ctx.fillStyle = '#94a3b8';
  ctx.font = `500 ${Math.max(11, Math.round(15 * scale))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  drawTruncatedText(
    ctx,
    'Scan QR to check in / check out',
    textX,
    y + h - pad - Math.round(20 * scale),
    textMaxW
  );
}

/**
 * Generates and downloads a single printable PNG sticker label for one asset.
 */
export async function downloadAssetQrLabelPng(
  asset: Asset,
  qrDataUrl: string,
  orgTitle = 'Asset Inventory'
): Promise<void> {
  const width = 760;
  const height = 320;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    downloadQrCode(qrDataUrl, `${asset.assetTag}_QR.png`);
    return;
  }

  const qrImg = await loadImage(qrDataUrl);
  drawLabelCard(ctx, qrImg, asset, orgTitle, 0, 0, width, height);

  const safeTag = asset.assetTag.replace(/[^a-zA-Z0-9_-]+/g, '_');
  downloadQrCode(canvas.toDataURL('image/png'), `${safeTag}_Label.png`);
}

/**
 * Generates and downloads high-resolution printable PNG sheet(s) for multiple asset labels.
 */
export async function downloadBatchAssetQrSheetPng(
  items: Array<{ asset: Asset; qrDataUrl: string }>,
  options: { orgTitle?: string; columns?: 2 | 3 } = {}
): Promise<number> {
  const { orgTitle = 'Asset Inventory', columns = 2 } = options;
  if (items.length === 0) return 0;

  const pageWidth = 1700;
  const pageHeight = 2200;
  const marginX = 70;
  const marginTop = 110;
  const marginBottom = 70;
  const gapX = 28;
  const gapY = 26;

  const rowsPerPage = columns === 3 ? 6 : 5;
  const perPage = columns * rowsPerPage;
  const labelW = Math.floor((pageWidth - marginX * 2 - gapX * (columns - 1)) / columns);
  const labelH = Math.floor((pageHeight - marginTop - marginBottom - gapY * (rowsPerPage - 1)) / rowsPerPage);

  const totalPages = Math.ceil(items.length / perPage);

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const slice = items.slice(pageIdx * perPage, (pageIdx + 1) * perPage);
    const canvas = document.createElement('canvas');
    canvas.width = pageWidth;
    canvas.height = pageHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    // Header
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`${orgTitle} — Asset QR Labels`, marginX, 42);

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      `Page ${pageIdx + 1} of ${totalPages} · ${items.length} label${items.length === 1 ? '' : 's'}`,
      pageWidth - marginX,
      48
    );

    for (let i = 0; i < slice.length; i++) {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const lx = marginX + col * (labelW + gapX);
      const ly = marginTop + row * (labelH + gapY);
      const qrImg = await loadImage(slice[i].qrDataUrl);
      drawLabelCard(ctx, qrImg, slice[i].asset, orgTitle, lx, ly, labelW, labelH);
    }

    const suffix = totalPages > 1 ? `_Page_${pageIdx + 1}` : '';
    const datePart = new Date().toISOString().slice(0, 10);
    downloadQrCode(
      canvas.toDataURL('image/png'),
      `Asset_QR_Labels_${datePart}${suffix}.png`
    );
  }

  return totalPages;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Prints one or more asset QR labels using a hidden iframe (never uses window.open).
 */
export function printAssetQrLabels(
  items: Array<{ asset: Asset; qrDataUrl: string }>,
  options: { orgTitle?: string; columns?: 2 | 3 } = {}
): boolean {
  if (typeof document === 'undefined' || items.length === 0) return false;
  const { orgTitle = 'Asset Inventory', columns = 2 } = options;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return false;
  }

  const cardsHtml = items
    .map(({ asset, qrDataUrl }) => {
      const meta = [asset.category, asset.location?.trim()].filter(Boolean).join(' · ');
      return `
        <div class="label-card">
          <img class="qr-img" src="${qrDataUrl}" alt="QR code for ${escapeHtml(asset.assetTag)}" />
          <div class="label-info">
            <div class="org-kicker">${escapeHtml(orgTitle)}</div>
            <div class="asset-tag">${escapeHtml(asset.assetTag)}</div>
            <div class="asset-name">${escapeHtml(asset.name)}</div>
            ${meta ? `<div class="asset-meta">${escapeHtml(meta)}</div>` : ''}
            ${
              asset.serialNumber?.trim()
                ? `<div class="asset-serial">S/N: ${escapeHtml(asset.serialNumber.trim())}</div>`
                : ''
            }
          </div>
        </div>
      `;
    })
    .join('');

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
  <head>
    <title>${escapeHtml(orgTitle)} - Asset QR Labels</title>
    <style>
      @page {
        size: letter portrait;
        margin: 10mm;
      }
      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        color: #0f172a;
        margin: 0;
        padding: 0;
        background: #ffffff;
      }
      .sheet-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-bottom: 10px;
        padding-bottom: 6px;
        border-bottom: 1px solid #e2e8f0;
        font-size: 11px;
        color: #64748b;
      }
      .sheet-title {
        font-weight: 700;
        color: #0f172a;
        font-size: 13px;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(${columns}, minmax(0, 1fr));
        gap: ${columns === 3 ? '8px' : '12px'};
      }
      .label-card {
        display: flex;
        align-items: center;
        gap: ${columns === 3 ? '8px' : '12px'};
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        padding: ${columns === 3 ? '8px' : '10px'};
        break-inside: avoid;
        page-break-inside: avoid;
        background: #ffffff;
      }
      .qr-img {
        width: ${columns === 3 ? '76px' : '104px'};
        height: ${columns === 3 ? '76px' : '104px'};
        flex-shrink: 0;
        object-fit: contain;
      }
      .label-info {
        min-width: 0;
        flex: 1;
        border-left: 1px solid #e2e8f0;
        padding-left: ${columns === 3 ? '8px' : '10px'};
      }
      .org-kicker {
        font-size: ${columns === 3 ? '8px' : '9px'};
        font-weight: 600;
        color: #64748b;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .asset-tag {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: ${columns === 3 ? '12px' : '15px'};
        font-weight: 700;
        color: #0f172a;
        margin-top: 2px;
        word-break: break-all;
      }
      .asset-name {
        font-size: ${columns === 3 ? '10px' : '12px'};
        font-weight: 600;
        color: #1e293b;
        margin-top: 2px;
        line-height: 1.25;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .asset-meta {
        font-size: ${columns === 3 ? '8.5px' : '10px'};
        color: #475569;
        margin-top: 4px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .asset-serial {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: ${columns === 3 ? '8px' : '9px'};
        color: #64748b;
        margin-top: 2px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    </style>
  </head>
  <body>
    <div class="sheet-header">
      <span class="sheet-title">${escapeHtml(orgTitle)} — Asset QR Labels</span>
      <span>${items.length} label${items.length === 1 ? '' : 's'} · Printed ${new Date().toLocaleDateString()}</span>
    </div>
    <div class="grid">${cardsHtml}</div>
  </body>
</html>`);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      cleanup();
    }
  }, 250);

  return true;
}
