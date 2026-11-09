import React, { useState, useEffect } from 'react';
import {
  Database,
  Download,
  Trash2,
  RotateCcw,
  Upload,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HardDrive,
  X,
  FileSpreadsheet,
  RefreshCw,
  Calendar,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  apiCreateBackup,
  apiFetchBackups,
  apiDownloadBackup,
  apiDeleteBackup,
  apiRestoreBackupInPlace,
  apiUploadAndRestoreBackup,
  apiFetchBackupSchedule,
  apiTriggerAutoBackup,
  BackupScheduleMetadata,
} from '../services/api';
import { formatDateTime } from '../utils/formatters';
import { User } from '../types/ledger';

interface BackupSnapshot {
  filename: string;
  size: number;
  date: string;
}

interface BackupRestoreManagerProps {
  onReloadData?: () => Promise<void>;
  onShowToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  activeUser?: User | null;
}

export const BackupRestoreManager: React.FC<BackupRestoreManagerProps> = ({
  onReloadData,
  onShowToast,
  activeUser,
}) => {
  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (onShowToast) onShowToast(msg, type);
  };

  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [scheduleInfo, setScheduleInfo] = useState<BackupScheduleMetadata | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isTriggeringAuto, setIsTriggeringAuto] = useState(false);
  const [maxBackups] = useState(5);

  // Modal states
  const [restoreModal, setRestoreModal] = useState<{
    isOpen: boolean;
    backup: BackupSnapshot;
  } | null>(null);

  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean;
    backup: BackupSnapshot;
  } | null>(null);

  const [uploadModal, setUploadModal] = useState<{
    isOpen: boolean;
    file: File | null;
  } | null>(null);

  const [isActionPending, setIsActionPending] = useState(false);

  const loadBackupsList = async () => {
    setIsLoading(true);
    try {
      const [list, sched] = await Promise.all([
        apiFetchBackups(),
        apiFetchBackupSchedule().catch(() => null),
      ]);
      setBackups(list);
      if (sched) setScheduleInfo(sched);
    } catch (err: any) {
      console.error('Failed to load backups or schedule:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadBackupsList();
  }, []);

  const handleTestAutoBackup = async () => {
    setIsTriggeringAuto(true);
    try {
      const res = await apiTriggerAutoBackup();
      await loadBackupsList();
      setScheduleInfo(res.schedule);
      showToast(
        `Automated scheduled backup verified: ${res.backup.filename}${res.backup.pruned && res.backup.pruned.length > 0 ? ` (rotated out: ${res.backup.pruned[0]})` : ''}`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to trigger automated backup test', 'error');
    } finally {
      setIsTriggeringAuto(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setIsCreating(true);
    try {
      const author = activeUser?.name || 'System Admin';
      const res = await apiCreateBackup(author);
      await loadBackupsList();
      if (res.pruned && res.pruned.length > 0) {
        showToast(
          `Backup created. Kept 5 most recent snapshots (rotated out oldest: ${res.pruned[0]}).`,
          'info'
        );
      } else {
        showToast(`Dated backup snapshot created: ${res.filename}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to create backup snapshot', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  const handleDownload = async (filename: string) => {
    try {
      await apiDownloadBackup(filename);
      showToast(`Downloaded backup snapshot: ${filename}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to download backup', 'error');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteModal) return;
    setIsActionPending(true);
    try {
      const author = activeUser?.name || 'System Admin';
      await apiDeleteBackup(deleteModal.backup.filename, author);
      showToast(`Deleted backup snapshot: ${deleteModal.backup.filename}`, 'success');
      setDeleteModal(null);
      await loadBackupsList();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete backup', 'error');
    } finally {
      setIsActionPending(false);
    }
  };

  const handleRestoreInPlaceConfirm = async () => {
    if (!restoreModal) return;
    setIsActionPending(true);
    try {
      const author = activeUser?.name || 'System Admin';
      await apiRestoreBackupInPlace(restoreModal.backup.filename, author);
      showToast(
        `Database successfully restored in-place from snapshot: ${restoreModal.backup.filename}`,
        'success'
      );
      setRestoreModal(null);
      await loadBackupsList();
      await onReloadData?.();
    } catch (err: any) {
      showToast(err.message || 'Failed to restore database from backup', 'error');
    } finally {
      setIsActionPending(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.sqlite') && !lowerName.endsWith('.db') && !lowerName.endsWith('.sqlite3')) {
      showToast('Please select a valid SQLite database backup file (.sqlite or .db)', 'error');
      return;
    }

    setUploadModal({ isOpen: true, file });
    // Reset the input value so selecting the same file again triggers change event
    e.target.value = '';
  };

  const handleUploadAndRestoreConfirm = async () => {
    if (!uploadModal?.file) return;
    setIsActionPending(true);
    try {
      const author = activeUser?.name || 'System Admin';
      const res = await apiUploadAndRestoreBackup(uploadModal.file, author);
      showToast(`Database restored successfully from uploaded file: ${uploadModal.file.name}`, 'success');
      setUploadModal(null);
      await loadBackupsList();
      await onReloadData?.();
    } catch (err: any) {
      showToast(err.message || 'Failed to upload and restore backup', 'error');
    } finally {
      setIsActionPending(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100 space-y-6">
      {/* Header and Quota Overview */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-3 bg-emerald-50 text-emerald-700 rounded-2xl border border-emerald-100">
            <HardDrive className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-800">Database Backup & Recovery</h3>
              <span className="px-2 py-0.5 rounded-full text-2xs font-extrabold bg-emerald-100 text-emerald-800">
                Max 5 Dated Backups
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Create point-in-time database snapshots, download for offline archival, delete old backups, or restore in-place / via uploaded file.
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Upload and Restore Button */}
          <label className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs">
            <Upload className="w-3.5 h-3.5 text-blue-600" />
            <span>Upload & Restore</span>
            <input
              type="file"
              accept=".sqlite,.db,.sqlite3"
              onChange={handleFileSelect}
              className="hidden"
            />
          </label>

          {/* Create Backup Snapshot Button */}
          <button
            type="button"
            onClick={handleCreateSnapshot}
            disabled={isCreating}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
          >
            {isCreating ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            <span>{isCreating ? 'Creating Snapshot...' : 'Create Backup Snapshot'}</span>
          </button>
        </div>
      </div>

      {/* Automated Weekly Backup Schedule Status Card */}
      <div className="p-4 bg-gradient-to-r from-emerald-50/70 via-teal-50/50 to-blue-50/60 rounded-2xl border border-emerald-200/90 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-800">
                  Automated Database Backup Schedule
                </h4>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-2xs">
                  <ShieldCheck className="w-3 h-3 text-emerald-600" />
                  <span>Every Thursday at 3:00 AM</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatically archives full database snapshot point-in-time state weekly with 5-slot rotation.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTestAutoBackup}
            disabled={isTriggeringAuto}
            className="px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-2xs shrink-0 disabled:opacity-50"
            title="Immediately trigger an automated scheduled backup run to verify execution"
          >
            {isTriggeringAuto ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-emerald-600" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span>{isTriggeringAuto ? 'Running Scheduled Job...' : 'Test Auto-Backup Run'}</span>
          </button>
        </div>

        {/* Schedule Metadata Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1 text-xs">
          <div className="p-2.5 bg-white/90 rounded-xl border border-emerald-100 shadow-2xs">
            <span className="text-[10px] font-semibold text-slate-400 block uppercase tracking-wider">
              Recurrence Interval
            </span>
            <span className="font-bold text-slate-800 mt-0.5 block flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
              <span>Weekly on Thursdays</span>
            </span>
            <span className="text-[11px] text-slate-500">Fixed time: 03:00 AM</span>
          </div>

          <div className="p-2.5 bg-white/90 rounded-xl border border-emerald-100 shadow-2xs">
            <span className="text-[10px] font-semibold text-slate-400 block uppercase tracking-wider">
              Next Scheduled Backup
            </span>
            <span className="font-bold text-emerald-700 mt-0.5 block truncate">
              {scheduleInfo ? scheduleInfo.nextRunFormatted : 'Calculating...'}
            </span>
            <span className="text-[11px] text-slate-500">
              {scheduleInfo ? `Local time (${scheduleInfo.timeString})` : 'Every Thursday'}
            </span>
          </div>

          <div className="p-2.5 bg-white/90 rounded-xl border border-emerald-100 shadow-2xs sm:col-span-2 md:col-span-1">
            <span className="text-[10px] font-semibold text-slate-400 block uppercase tracking-wider">
              Last Automated Run
            </span>
            <span className="font-bold text-slate-800 mt-0.5 block truncate">
              {scheduleInfo?.lastRun ? formatDateTime(scheduleInfo.lastRun) : 'Pending initial run'}
            </span>
            <span className="text-[11px] text-slate-500 truncate block font-mono">
              {scheduleInfo?.lastFilename || 'Auto-rotates in 5 slots'}
            </span>
          </div>
        </div>
      </div>

      {/* Backup Slots Visual Tracker */}
      <div className="p-4 bg-slate-50/80 rounded-xl border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-slate-700">Backup Slots:</span>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: maxBackups }).map((_, idx) => {
              const isFilled = idx < backups.length;
              return (
                <div
                  key={idx}
                  className={`w-7 h-7 rounded-lg text-2xs font-bold flex items-center justify-center border transition-all ${
                    isFilled
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-2xs'
                      : 'bg-white text-slate-300 border-dashed border-slate-300'
                  }`}
                  title={
                    isFilled
                      ? `Slot ${idx + 1}: ${backups[idx]?.filename}`
                      : `Slot ${idx + 1}: Available`
                  }
                >
                  {idx + 1}
                </div>
              );
            })}
          </div>
          <span className="text-slate-500 font-medium ml-1">
            {backups.length} of {maxBackups} slots used
          </span>
        </div>

        <div className="text-2xs text-slate-500">
          {backups.length >= maxBackups ? (
            <span className="text-amber-700 font-semibold flex items-center gap-1">
              <Clock className="w-3 h-3 text-amber-600" />
              All 5 slots in use. Creating a new backup automatically rotates out the oldest snapshot.
            </span>
          ) : (
            <span className="text-slate-500">
              {maxBackups - backups.length} slot{maxBackups - backups.length === 1 ? '' : 's'} remaining before automated rotation.
            </span>
          )}
        </div>
      </div>

      {/* Backups List Table */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-2xs uppercase tracking-wider text-slate-500 font-bold">
                <th className="py-3 px-4">Backup Snapshot Filename</th>
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">File Size</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-12 px-4 text-center">
                    <Database className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-700">No backup snapshots saved yet</p>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                      Create a dated snapshot of your current ledger database, or upload an existing backup to restore.
                    </p>
                    <button
                      type="button"
                      onClick={handleCreateSnapshot}
                      disabled={isCreating}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Create First Backup
                    </button>
                  </td>
                </tr>
              ) : (
                backups.map((b, idx) => (
                  <tr key={b.filename} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <div className="p-1.5 bg-slate-100 text-slate-600 rounded-lg shrink-0">
                          <Database className="w-4 h-4 text-emerald-600" />
                        </div>
                        <div>
                          <span className="font-mono font-bold text-slate-800 block text-xs">
                            {b.filename}
                          </span>
                          <span className="text-2xs text-slate-400">
                            Snapshot #{idx + 1} {idx === 0 && '(Most Recent)'}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-slate-600 font-medium">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>{formatDateTime(b.date)}</span>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-slate-600 font-mono">
                      {b.size < 1024 * 1024
                        ? `${(b.size / 1024).toFixed(1)} KB`
                        : `${(b.size / (1024 * 1024)).toFixed(2)} MB`}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Download button */}
                        <button
                          type="button"
                          onClick={() => handleDownload(b.filename)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-2xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                          title="Download backup file to your computer"
                        >
                          <Download className="w-3 h-3 text-slate-600" />
                          <span>Download</span>
                        </button>

                        {/* Restore In-Place button */}
                        <button
                          type="button"
                          onClick={() => setRestoreModal({ isOpen: true, backup: b })}
                          className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-2xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                          title="Restore this backup snapshot in-place"
                        >
                          <RotateCcw className="w-3 h-3 text-blue-600" />
                          <span>Restore</span>
                        </button>

                        {/* Delete button */}
                        <button
                          type="button"
                          onClick={() => setDeleteModal({ isOpen: true, backup: b })}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          title="Delete this backup snapshot"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Confirmation Modal: In-Place Restore */}
      {restoreModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-50 text-blue-700 rounded-xl border border-blue-100">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Confirm Database Restore</h3>
                  <p className="text-2xs text-slate-400">Restore snapshot in-place</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRestoreModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Warning: Overwrite Existing Database</p>
                <p className="mt-1 text-2xs text-amber-800 leading-relaxed">
                  Restoring will replace all current users, student records, transactions, and site settings with the data from this snapshot. Any changes made since this backup was created will be permanently replaced.
                </p>
              </div>
            </div>

            {/* Selected Snapshot Info */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Snapshot:</span>
                <span className="font-mono font-bold text-slate-800 text-2xs">{restoreModal.backup.filename}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Recorded Date:</span>
                <span className="font-medium text-slate-700">{formatDateTime(restoreModal.backup.date)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">Size:</span>
                <span className="font-mono text-slate-600 text-2xs">
                  {(restoreModal.backup.size / 1024).toFixed(1)} KB
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRestoreModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isActionPending}
                onClick={handleRestoreInPlaceConfirm}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                {isActionPending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isActionPending ? 'Restoring Database...' : 'Confirm & Restore In-Place'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Backup Snapshot */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-rose-50 text-rose-700 rounded-xl border border-rose-100">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Delete Backup Snapshot</h3>
                  <p className="text-2xs text-slate-400">Permanently delete archive file</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Are you sure you want to permanently delete backup snapshot{' '}
              <strong className="font-mono text-slate-800">{deleteModal.backup.filename}</strong>? This file will be unlinked from the server and cannot be recovered.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isActionPending}
                onClick={handleDeleteConfirm}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                {isActionPending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isActionPending ? 'Deleting...' : 'Delete Snapshot'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Upload and Restore */}
      {uploadModal && uploadModal.file && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 text-indigo-700 rounded-xl border border-indigo-100">
                  <Upload className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">Upload & Restore Backup</h3>
                  <p className="text-2xs text-slate-400">Restore database from external file</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUploadModal(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Important Notice</p>
                <p className="mt-1 text-2xs text-amber-800 leading-relaxed">
                  Uploading and restoring this database will immediately replace all current ledger records with the contents of the uploaded file. A dated snapshot copy will also be added to your 5 backup archive slots.
                </p>
              </div>
            </div>

            {/* File Info */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">File Name:</span>
                <span className="font-mono font-bold text-slate-800 text-2xs">{uploadModal.file.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 font-medium">File Size:</span>
                <span className="font-mono text-slate-600 text-2xs">
                  {(uploadModal.file.size / 1024).toFixed(1)} KB
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setUploadModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isActionPending}
                onClick={handleUploadAndRestoreConfirm}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                {isActionPending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>{isActionPending ? 'Uploading & Restoring...' : 'Upload & Restore Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
