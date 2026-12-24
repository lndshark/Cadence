import React, { useEffect, useMemo, useState } from 'react';
import {
  QrCode,
  X,
  Download,
  Printer,
  Copy,
  Check,
  Search,
  CheckSquare,
  Square,
  FileImage,
} from 'lucide-react';
import { Asset } from '../../types/ledger';
import {
  getAssetQrUrl,
  generateAssetQrDataUrl,
  downloadAssetQrLabelPng,
  downloadBatchAssetQrSheetPng,
  printAssetQrLabels,
} from '../../utils/assetQr';
import { downloadQrCode } from '../../utils/qrcode';

interface SingleAssetQrModalProps {
  asset: Asset;
  orgTitle: string;
  onClose: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const SingleAssetQrModal: React.FC<SingleAssetQrModalProps> = ({
  asset,
  orgTitle,
  onClose,
  showToast,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const assetUrl = useMemo(() => getAssetQrUrl(asset.assetTag), [asset.assetTag]);

  useEffect(() => {
    let active = true;
    setQrDataUrl('');
    generateAssetQrDataUrl(asset, 420)
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(err => {
        console.error('Failed to generate asset QR code:', err);
        if (active) showToast('Failed to generate QR code.', 'error');
      });
    return () => {
      active = false;
    };
  }, [asset, showToast]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(assetUrl);
      setCopied(true);
      showToast(`Copied QR link for ${asset.assetTag}.`, 'info');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Could not copy link to clipboard.', 'error');
    }
  };

  const handleDownloadRawQr = () => {
    if (!qrDataUrl) return;
    const safeTag = asset.assetTag.replace(/[^a-zA-Z0-9_-]+/g, '_');
    downloadQrCode(qrDataUrl, `${safeTag}_QR.png`);
    showToast(`Downloaded QR code for ${asset.assetTag}.`, 'info');
  };

  const handleDownloadLabel = async () => {
    if (!qrDataUrl) return;
    setIsExporting(true);
    try {
      await downloadAssetQrLabelPng(asset, qrDataUrl, orgTitle);
      showToast(`Downloaded printable label for ${asset.assetTag}.`, 'info');
    } catch {
      showToast('Failed to render label PNG.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrint = () => {
    if (!qrDataUrl) return;
    const ok = printAssetQrLabels([{ asset, qrDataUrl }], {
      orgTitle,
      columns: 2,
    });
    if (!ok) {
      showToast('Printing is unavailable in this browser. Try Download Label PNG instead.', 'error');
    }
  };

  const metaItems = [
    asset.category,
    asset.location?.trim() || 'Unassigned location',
    asset.condition || 'Good',
  ].filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-indigo-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 truncate">
              Asset QR Label
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close QR modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Asset summary */}
          <div>
            <div className="font-mono tabular-nums text-xs font-bold text-indigo-700 tracking-tight">
              {asset.assetTag}
            </div>
            <h3 className="text-base font-bold text-slate-900 mt-0.5 leading-snug">
              {asset.name}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
              {metaItems.map((item, idx) => (
                <React.Fragment key={`${item}-${idx}`}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>{item}</span>
                </React.Fragment>
              ))}
              {asset.serialNumber?.trim() && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">S/N {asset.serialNumber.trim()}</span>
                </>
              )}
            </div>
          </div>

          {/* QR Code Display */}
          <div className="flex flex-col items-center py-4 border-y border-slate-100">
            <div className="w-52 h-52 bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for ${asset.assetTag} ${asset.name}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400">Generating QR…</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-2.5 text-center max-w-xs">
              Scan with the Asset Management QR scanner or any phone camera to jump straight to this item.
            </p>
          </div>

          {/* Encoded Link */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
            <span
              className="flex-1 font-mono text-[11px] text-slate-600 truncate select-all"
              title={assetUrl}
            >
              {assetUrl}
            </span>
            <button
              type="button"
              onClick={handleCopyLink}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                copied
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy Link'}</span>
            </button>
          </div>

          {/* Primary & Secondary Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleDownloadRawQr}
              disabled={!qrDataUrl}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>QR PNG</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadLabel}
              disabled={!qrDataUrl || isExporting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileImage className="w-3.5 h-3.5" />
              <span>{isExporting ? 'Rendering…' : 'Label PNG'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!qrDataUrl}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Label</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface BatchAssetQrSheetModalProps {
  assets: Asset[];
  filteredAssets: Asset[];
  orgTitle: string;
  onClose: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const BatchAssetQrSheetModal: React.FC<BatchAssetQrSheetModalProps> = ({
  assets,
  filteredAssets,
  orgTitle,
  onClose,
  showToast,
}) => {
  const initialSelected = useMemo(() => {
    const source = filteredAssets.length > 0 ? filteredAssets : assets;
    return new Set(source.map(a => a.id));
  }, [assets, filteredAssets]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(initialSelected);
  const [searchTerm, setSearchTerm] = useState('');
  const [columns, setColumns] = useState<2 | 3>(2);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);

  const visibleAssets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(a =>
      [a.assetTag, a.name, a.category, a.location, a.serialNumber]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [assets, searchTerm]);

  const selectedAssets = useMemo(
    () => assets.filter(a => selectedIds.has(a.id)),
    [assets, selectedIds]
  );

  // Lazily generate QR data URLs for any selected assets that aren't cached yet
  useEffect(() => {
    const missing = selectedAssets.filter(a => !qrMap[a.id]);
    if (missing.length === 0) return;

    let active = true;
    setIsGenerating(true);

    Promise.all(
      missing.map(async a => {
        const dataUrl = await generateAssetQrDataUrl(a, 280);
        return [a.id, dataUrl] as const;
      })
    )
      .then(entries => {
        if (!active) return;
        setQrMap(prev => {
          const next = { ...prev };
          for (const [id, url] of entries) {
            next[id] = url;
          }
          return next;
        });
      })
      .catch(err => {
        console.error('Failed generating batch QR codes:', err);
        if (active) showToast('Failed to generate some QR codes.', 'error');
      })
      .finally(() => {
        if (active) setIsGenerating(false);
      });

    return () => {
      active = false;
    };
  }, [selectedAssets, qrMap, showToast]);

  const toggleAsset = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      visibleAssets.forEach(a => next.add(a.id));
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const selectFilteredOnly = () => {
    setSelectedIds(new Set(filteredAssets.map(a => a.id)));
  };

  const readyItems = useMemo(
    () =>
      selectedAssets
        .filter(a => Boolean(qrMap[a.id]))
        .map(a => ({ asset: a, qrDataUrl: qrMap[a.id] })),
    [selectedAssets, qrMap]
  );

  const handlePrintSheet = () => {
    if (readyItems.length === 0) {
      showToast('Select at least one asset to print.', 'error');
      return;
    }
    const ok = printAssetQrLabels(readyItems, { orgTitle, columns });
    if (!ok) {
      showToast('Printing is unavailable here. Use Download Sheet PNG instead.', 'error');
    }
  };

  const handleDownloadSheetPng = async () => {
    if (readyItems.length === 0) {
      showToast('Select at least one asset to export.', 'error');
      return;
    }
    setIsExportingPng(true);
    try {
      const pages = await downloadBatchAssetQrSheetPng(readyItems, {
        orgTitle,
        columns,
      });
      showToast(
        `Downloaded ${pages} printable QR sheet PNG${pages === 1 ? '' : 's'} (${readyItems.length} labels).`,
        'info'
      );
    } catch {
      showToast('Failed to export label sheet PNG.', 'error');
    } finally {
      setIsExportingPng(false);
    }
  };

  const allReady = selectedAssets.length > 0 && readyItems.length === selectedAssets.length;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-indigo-600 shrink-0" />
              <h2 className="text-base font-bold text-slate-900">
                Print Asset QR Label Sheet
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Select assets to generate scannable QR stickers for cases, folders, and storage shelves.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close label sheet modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-column body: Left selector + Right live preview */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 overflow-hidden">
          {/* Left: Asset picker */}
          <div className="lg:col-span-5 flex flex-col min-h-0 p-4 space-y-3 overflow-hidden">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Filter assets by ID, name, or location…"
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-medium text-slate-600 tabular-nums">
                <strong className="text-slate-900">{selectedAssets.length}</strong> of {assets.length} selected
              </span>
              <div className="flex items-center gap-2">
                {filteredAssets.length !== assets.length && (
                  <button
                    type="button"
                    onClick={selectFilteredOnly}
                    className="text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Filtered ({filteredAssets.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={selectAllVisible}
                  className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer whitespace-nowrap"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="text-slate-500 hover:text-slate-800 font-semibold cursor-pointer whitespace-nowrap"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {visibleAssets.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No assets match your search.
                </div>
              ) : (
                visibleAssets.map(asset => {
                  const checked = selectedIds.has(asset.id);
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => toggleAsset(asset.id)}
                      className={`w-full text-left px-3 py-2.5 flex items-start gap-2.5 transition-colors cursor-pointer ${
                        checked ? 'bg-blue-50/50 hover:bg-blue-50' : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono tabular-nums text-[11px] font-bold text-slate-800 shrink-0">
                            {asset.assetTag}
                          </span>
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {asset.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {[asset.category, asset.location?.trim()].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Sheet layout options & preview */}
          <div className="lg:col-span-7 flex flex-col min-h-0 p-4 space-y-3 bg-slate-50/60 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700">
                Label Preview
                {isGenerating && (
                  <span className="ml-2 text-slate-400 font-normal">Generating QR codes…</span>
                )}
              </div>
              <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setColumns(2)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    columns === 2
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Standard (2 / row)
                </button>
                <button
                  type="button"
                  onClick={() => setColumns(3)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    columns === 3
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Compact (3 / row)
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {selectedAssets.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center p-6 border border-dashed border-slate-200 rounded-xl bg-white">
                  <QrCode className="w-8 h-8 text-slate-300 mb-2" />
                  <p className="text-xs font-semibold text-slate-700">No assets selected</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Check one or more items on the left to build your printable QR sheet.
                  </p>
                </div>
              ) : (
                <div
                  className={`grid gap-2.5 ${
                    columns === 3
                      ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {selectedAssets.slice(0, 60).map(asset => {
                    const dataUrl = qrMap[asset.id];
                    const meta = [asset.category, asset.location?.trim()]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <div
                        key={asset.id}
                        className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-center gap-2.5"
                      >
                        <div className="w-16 h-16 shrink-0 bg-white flex items-center justify-center">
                          {dataUrl ? (
                            <img
                              src={dataUrl}
                              alt={`QR for ${asset.assetTag}`}
                              className="w-16 h-16 object-contain"
                            />
                          ) : (
                            <div className="w-14 h-14 bg-slate-100 rounded animate-pulse" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 border-l border-slate-100 pl-2.5">
                          <div className="text-[10px] text-slate-400 truncate">{orgTitle}</div>
                          <div className="font-mono tabular-nums text-xs font-bold text-slate-900 truncate">
                            {asset.assetTag}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-800 line-clamp-2 leading-tight mt-0.5">
                            {asset.name}
                          </div>
                          {meta && (
                            <div className="text-[10px] text-slate-500 truncate mt-0.5">
                              {meta}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {selectedAssets.length > 60 && (
                    <div className="col-span-full text-center py-2 text-[11px] text-slate-500">
                      Showing first 60 labels in preview — all {selectedAssets.length} selected labels will be included when printing or downloading.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-100 bg-white shrink-0">
          <div className="text-xs text-slate-500 tabular-nums">
            {selectedAssets.length > 0
              ? `Ready to output ${selectedAssets.length} label${selectedAssets.length === 1 ? '' : 's'} (${
                  columns === 3 ? '18 per page' : '10 per page'
                })`
              : 'Select assets to enable printing or PNG export'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleDownloadSheetPng}
              disabled={!allReady || isExportingPng}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileImage className="w-3.5 h-3.5" />
              <span>{isExportingPng ? 'Rendering PNG…' : 'Download Sheet PNG'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintSheet}
              disabled={!allReady}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Labels ({selectedAssets.length})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
