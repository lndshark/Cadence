import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Upload,
  Keyboard,
  X,
  ScanLine,
  ArrowUpRight,
  ArrowDownLeft,
  History,
  Edit,
  QrCode,
  Mail,
  User as UserIcon,
  Plus,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Search,
  SwitchCamera,
} from 'lucide-react';
import { Asset } from '../../types/ledger';
import { decodeQrFromImageFile, parseScannedAssetCode } from '../../utils/assetQr';
import { formatDate } from '../../utils/formatters';

type ScanTab = 'camera' | 'image' | 'manual';

interface AssetQrScannerModalProps {
  assets: Asset[];
  initialAsset?: Asset | null;
  initialUnmatchedCode?: string | null;
  hasEmailForAsset: (asset: Asset) => boolean;
  onClose: () => void;
  onCheckout: (asset: Asset) => void;
  onCheckin: (asset: Asset) => void;
  onRemind: (asset: Asset) => void;
  onHistory: (asset: Asset) => void;
  onEdit: (asset: Asset) => void;
  onShowQr: (asset: Asset) => void;
  onLocateInList: (asset: Asset) => void;
  onNavigateToUser: (userId: string) => void;
  onCreateAssetFromCode: (code: string) => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function isAssetOverdue(asset: Asset): boolean {
  if (asset.status !== 'checked_out' || !asset.dueDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return asset.dueDate < today;
}

export const AssetQrScannerModal: React.FC<AssetQrScannerModalProps> = ({
  assets,
  initialAsset = null,
  initialUnmatchedCode = null,
  hasEmailForAsset,
  onClose,
  onCheckout,
  onCheckin,
  onRemind,
  onHistory,
  onEdit,
  onShowQr,
  onLocateInList,
  onNavigateToUser,
  onCreateAssetFromCode,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<ScanTab>('camera');
  const [matchedAssetId, setMatchedAssetId] = useState<string | null>(
    initialAsset?.id || null
  );
  const [unmatchedCode, setUnmatchedCode] = useState<string | null>(
    initialUnmatchedCode || null
  );
  const [matchedByLabel, setMatchedByLabel] = useState<string>('');

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string>('');
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');

  // Image upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDecodingImage, setIsDecodingImage] = useState(false);
  const [imageError, setImageError] = useState('');

  // Manual / USB scanner input state
  const [manualInput, setManualInput] = useState('');
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  // Always resolve the freshest asset record from `assets` so status updates immediately after checkout/checkin
  const matchedAsset = matchedAssetId
    ? assets.find(a => a.id === matchedAssetId) || null
    : null;

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedCode = useCallback(
    (rawText: string) => {
      const parsed = parseScannedAssetCode(rawText, assets);
      stopCamera();
      if (parsed.asset) {
        setMatchedAssetId(parsed.asset.id);
        setUnmatchedCode(null);
        setMatchedByLabel(
          parsed.matchedBy === 'serial'
            ? 'Matched by Serial #'
            : parsed.matchedBy === 'url'
            ? 'Scanned Asset QR'
            : 'Matched by Asset ID'
        );
      } else {
        setMatchedAssetId(null);
        setUnmatchedCode(parsed.extractedCode || rawText.trim());
        setMatchedByLabel('');
      }
    },
    [assets, stopCamera]
  );

  // Start / stop live camera when on camera tab and no result is currently displayed
  const showingResult = Boolean(matchedAsset || unmatchedCode);

  useEffect(() => {
    if (activeTab !== 'camera' || showingResult) {
      stopCamera();
      setCameraStatus('idle');
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraStatus('error');
        setCameraError(
          'Camera access is unavailable in this browser context. Use Upload Image or Manual / USB Entry instead.'
        );
        return;
      }

      setCameraStatus('starting');
      setCameraError('');

      try {
        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        streamRef.current = stream;

        // Enumerate cameras now that permission is granted
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoInputs = devices.filter(d => d.kind === 'videoinput');
          if (!cancelled) {
            setAvailableCameras(videoInputs);
            if (!selectedDeviceId && videoInputs.length > 0) {
              const activeTrack = stream.getVideoTracks()[0];
              const activeId = activeTrack?.getSettings()?.deviceId || '';
              if (activeId) setSelectedDeviceId(activeId);
            }
          }
        } catch {
          // ignore enumeration errors
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();

        if (cancelled) return;
        setCameraStatus('active');

        const scanFrame = (timestamp: number) => {
          if (cancelled) return;
          // Throttle decoding to ~12fps for smooth UI and low CPU usage
          if (timestamp - lastFrameTimeRef.current >= 85) {
            lastFrameTimeRef.current = timestamp;
            const v = videoRef.current;
            const c = canvasRef.current;
            if (v && c && v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && v.videoHeight > 0) {
              const targetW = Math.min(v.videoWidth, 960);
              const scale = targetW / v.videoWidth;
              const targetH = Math.round(v.videoHeight * scale);
              if (c.width !== targetW || c.height !== targetH) {
                c.width = targetW;
                c.height = targetH;
              }
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const result = jsQR(imgData.data, targetW, targetH, {
                  inversionAttempts: 'dontInvert',
                });
                if (result?.data && result.data.trim()) {
                  handleDecodedCode(result.data);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err: any) {
        if (cancelled) return;
        setCameraStatus('error');
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser settings, or scan by uploading a QR image or using Manual / USB entry.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'No camera was detected on this device. You can upload a QR code image or type/scan with a USB scanner instead.'
          );
        } else {
          setCameraError(
            err?.message || 'Unable to access the camera. Try Upload Image or Manual / USB entry.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [activeTab, showingResult, selectedDeviceId, handleDecodedCode, stopCamera]);

  // Focus manual input when switching to Manual tab
  useEffect(() => {
    if (activeTab === 'manual' && !showingResult) {
      setTimeout(() => manualInputRef.current?.focus(), 50);
    }
  }, [activeTab, showingResult]);

  const handleResetScan = () => {
    setMatchedAssetId(null);
    setUnmatchedCode(null);
    setMatchedByLabel('');
    setImageError('');
    setManualInput('');
  };

  const handleImageFile = async (file: File | null | undefined) => {
    if (!file) return;
    setImageError('');
    setIsDecodingImage(true);
    try {
      const decoded = await decodeQrFromImageFile(file);
      if (!decoded) {
        setImageError('No QR code was found in that image. Try a sharper photo or a downloaded QR PNG.');
        return;
      }
      handleDecodedCode(decoded);
    } catch (err: any) {
      setImageError(err?.message || 'Could not decode the uploaded image.');
    } finally {
      setIsDecodingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedCode(manualInput);
  };

  const handleSwitchCamera = () => {
    if (availableCameras.length <= 1) return;
    const currentIdx = availableCameras.findIndex(c => c.deviceId === selectedDeviceId);
    const nextIdx = (currentIdx + 1) % availableCameras.length;
    setSelectedDeviceId(availableCameras[nextIdx].deviceId);
  };

  const renderStatusIndicator = (asset: Asset) => {
    const overdue = isAssetOverdue(asset);
    if (asset.status === 'available') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Available</span>
        </span>
      );
    }
    if (asset.status === 'checked_out') {
      return overdue ? (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Overdue</span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          <span>Checked Out</span>
        </span>
      );
    }
    if (asset.status === 'maintenance') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <Wrench className="w-3.5 h-3.5 shrink-0" />
          <span>Maintenance</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        <span>Retired</span>
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={e => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose();
        }
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ScanLine className="w-4 h-4 text-indigo-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 truncate">
              Scan Asset QR Code
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close QR scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Selector (shown when actively scanning) */}
        {!showingResult && (
          <div className="px-5 pt-4 shrink-0">
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab('camera')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'camera'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>Camera</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('image')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'image'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>Upload Image</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === 'manual'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5 shrink-0" />
                <span>Manual / USB</span>
              </button>
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="p-5 overflow-y-auto flex-1">
          {/* 1. MATCHED ASSET RESULT */}
          {matchedAsset ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono tabular-nums font-bold text-indigo-700">
                      {matchedAsset.assetTag}
                    </span>
                    {matchedByLabel && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">·</span>
                        <span className="text-slate-500">{matchedByLabel}</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mt-1 leading-snug">
                    {matchedAsset.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                    <span>{matchedAsset.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{matchedAsset.location?.trim() || 'Unassigned location'}</span>
                    <span aria-hidden="true">·</span>
                    <span>Condition: {matchedAsset.condition || 'Good'}</span>
                    {matchedAsset.serialNumber?.trim() && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          S/N {matchedAsset.serialNumber.trim()}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="shrink-0 pt-0.5">
                  {renderStatusIndicator(matchedAsset)}
                </div>
              </div>

              {/* Current Assignment Details (when checked out) */}
              {matchedAsset.status === 'checked_out' && matchedAsset.checkedOutStudentName && (
                <div className="py-3.5 border-y border-slate-100 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Currently Assigned To
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      {matchedAsset.checkedOutUserId ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateToUser(matchedAsset.checkedOutUserId!);
                          }}
                          className="inline-flex items-center gap-1.5 text-sm font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                        >
                          <UserIcon className="w-3.5 h-3.5" />
                          <span>{matchedAsset.checkedOutStudentName}</span>
                        </button>
                      ) : (
                        <span className="text-sm font-bold text-slate-900">
                          {matchedAsset.checkedOutStudentName}
                        </span>
                      )}
                      {matchedAsset.checkedOutParentName && (
                        <div className="text-xs text-slate-500">
                          Account: {matchedAsset.checkedOutParentName}
                        </div>
                      )}
                    </div>
                    <div className="text-right text-xs tabular-nums">
                      {matchedAsset.checkedOutAt && (
                        <div className="text-slate-500">
                          Out {formatDate(matchedAsset.checkedOutAt)}
                        </div>
                      )}
                      {matchedAsset.dueDate && (
                        <div
                          className={
                            isAssetOverdue(matchedAsset)
                              ? 'text-rose-600 font-semibold'
                              : 'text-slate-700 font-medium'
                          }
                        >
                          Due {formatDate(matchedAsset.dueDate)}
                        </div>
                      )}
                    </div>
                  </div>
                  {matchedAsset.checkoutNotes && (
                    <p className="text-xs text-slate-500 italic pt-0.5">
                      &ldquo;{matchedAsset.checkoutNotes}&rdquo;
                    </p>
                  )}
                </div>
              )}

              {/* Description (if present and not checked out) */}
              {matchedAsset.description && matchedAsset.status !== 'checked_out' && (
                <p className="text-xs text-slate-600 leading-relaxed py-3 border-y border-slate-100">
                  {matchedAsset.description}
                </p>
              )}

              {/* Primary Workflow Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {matchedAsset.status === 'available' && (
                  <button
                    type="button"
                    onClick={() => onCheckout(matchedAsset)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    <span>Check Out to Student</span>
                  </button>
                )}

                {matchedAsset.status === 'checked_out' && (
                  <>
                    <button
                      type="button"
                      onClick={() => onCheckin(matchedAsset)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ArrowDownLeft className="w-4 h-4" />
                      <span>Check In Asset</span>
                    </button>
                    {hasEmailForAsset(matchedAsset) && (
                      <button
                        type="button"
                        onClick={() => onRemind(matchedAsset)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Send Reminder</span>
                      </button>
                    )}
                  </>
                )}

                {(matchedAsset.status === 'maintenance' || matchedAsset.status === 'retired') && (
                  <button
                    type="button"
                    onClick={() => onEdit(matchedAsset)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Update Status / Details</span>
                  </button>
                )}
              </div>

              {/* Secondary Utility Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onHistory(matchedAsset)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>History</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(matchedAsset)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onShowQr(matchedAsset)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>QR Label</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onLocateInList(matchedAsset);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Filter in List</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleResetScan}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Scan Another</span>
                </button>
              </div>
            </div>
          ) : unmatchedCode ? (
            /* 2. UNRECOGNIZED CODE RESULT */
            <div className="space-y-4 py-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900">
                    No matching asset found
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    The scanned QR code did not match any existing Asset ID or Serial Number in your catalog.
                  </p>
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-medium text-slate-500 mb-0.5">
                  Decoded Value
                </div>
                <div className="font-mono text-xs font-semibold text-slate-900 break-all">
                  {unmatchedCode}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResetScan}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Scan Again</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const code = unmatchedCode;
                    onClose();
                    onCreateAssetFromCode(code);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Asset with this ID</span>
                </button>
              </div>
            </div>
          ) : activeTab === 'camera' ? (
            /* 3A. CAMERA SCANNER VIEWFINDER */
            <div className="space-y-3">
              <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    cameraStatus === 'active' ? 'opacity-100' : 'opacity-0'
                  } transition-opacity`}
                />
                <canvas ref={canvasRef} className="hidden" />

                {/* Clean viewfinder frame guides when active */}
                {cameraStatus === 'active' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-48 h-48 relative">
                      <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-white rounded-tl-lg" />
                      <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-white rounded-tr-lg" />
                      <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-white rounded-bl-lg" />
                      <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-white rounded-br-lg" />
                    </div>
                  </div>
                )}

                {/* Starting state */}
                {cameraStatus === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-200 gap-2 p-6 text-center">
                    <Camera className="w-7 h-7 text-slate-400" />
                    <span className="text-xs font-medium">Starting camera…</span>
                  </div>
                )}

                {/* Error / No Camera fallback */}
                {cameraStatus === 'error' && (
                  <div className="absolute inset-0 bg-slate-50 flex flex-col items-center justify-center p-6 text-center space-y-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                      <AlertCircle className="w-5 h-5" />
                    </div>
                    <p className="text-xs text-slate-600 max-w-xs leading-relaxed">
                      {cameraError}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('image')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload QR Image</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('manual')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Keyboard className="w-3.5 h-3.5" />
                        <span>Manual / USB</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  Point your camera at an asset QR label to open check-in/check-out actions.
                </span>
                {availableCameras.length > 1 && cameraStatus === 'active' && (
                  <button
                    type="button"
                    onClick={handleSwitchCamera}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    <span>Switch Camera</span>
                  </button>
                )}
              </div>
            </div>
          ) : activeTab === 'image' ? (
            /* 3B. UPLOAD QR IMAGE */
            <div className="space-y-3">
              <label
                className="flex flex-col items-center justify-center gap-2.5 p-8 border-2 border-dashed border-slate-200 hover:border-blue-400 rounded-xl bg-slate-50/70 hover:bg-blue-50/30 transition-colors cursor-pointer text-center"
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  handleImageFile(file);
                }}
              >
                <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-indigo-600">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    {isDecodingImage ? 'Decoding QR code…' : 'Drop a QR code image or click to browse'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Supports PNG, JPG, and WebP photos of asset labels or downloaded QR codes.
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={e => handleImageFile(e.target.files?.[0])}
                />
              </label>

              {imageError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{imageError}</span>
                </div>
              )}
            </div>
          ) : (
            /* 3C. MANUAL / USB BARCODE SCANNER */
            <form onSubmit={handleManualSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Asset ID, Serial Number, or QR Link
                </label>
                <input
                  ref={manualInputRef}
                  type="text"
                  value={manualInput}
                  onChange={e => setManualInput(e.target.value)}
                  placeholder="Scan with USB scanner or type e.g. INS-001…"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Works with handheld USB/Bluetooth QR scanners (just aim and pull the trigger) or direct Asset ID / Serial # lookup.
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!manualInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Look Up Asset</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
