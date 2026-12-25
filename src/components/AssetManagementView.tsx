import React, { useState, useMemo, useEffect } from 'react';
import {
  Package,
  Plus,
  Search,
  MapPin,
  Filter,
  ArrowUpRight,
  ArrowDownLeft,
  Edit,
  Trash2,
  History,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  LayoutList,
  FolderKanban,
  X,
  Download,
  User as UserIcon,
  Calendar,
  Tag,
  Mail,
  Send,
  MessageSquare,
  RotateCcw,
  Clock,
  Sparkles,
  Music,
  QrCode,
  ScanLine,
} from 'lucide-react';
import {
  Asset,
  AssetHistoryEntry,
  AssetPossessionRecord,
  AssetStatus,
  SiteSettings,
  User,
  ReminderChannel,
} from '../types/ledger';
import {
  apiCreateAsset,
  apiUpdateAsset,
  apiDeleteAsset,
  apiCheckoutAsset,
  apiCheckinAsset,
  apiFetchAssetHistory,
  apiDispatchReminders,
  apiUpdateSettings,
} from '../services/api';
import { formatDate, formatDateTime, exportCSV } from '../utils/formatters';
import {
  ASSET_REMINDER_VARIABLES,
  DEFAULT_ASSET_REMINDER_SUBJECT,
  DEFAULT_ASSET_REMINDER_TEMPLATE,
  renderAssetReminderEmail,
} from '../utils/assetReminders';
import { generateNextAssetTag } from '../utils/assetId';
import { getAssetReminderRecipients, formatRecipientSummary } from '../utils/parentEmails';
import { ReminderChannelSelector, getDefaultReminderChannel } from './ReminderChannelSelector';
import {
  MUSIC_GENRES,
  MUSIC_DIFFICULTIES,
  MUSIC_ENSEMBLE_TYPES,
  COMMON_INSTRUMENTS,
  isMusicAsset,
  formatMusicCredits,
} from '../utils/musicCatalog';
import { parseScannedAssetCode } from '../utils/assetQr';
import { SingleAssetQrModal, BatchAssetQrSheetModal } from './modals/AssetQrModal';
import { AssetQrScannerModal } from './modals/AssetQrScannerModal';

const DEFAULT_CATEGORIES = [
  'Instrument',
  'Equipment',
  'Music',
  'Uniform',
  'Electronics',
  'Percussion',
  'Case / Accessory',
  'Other',
];

const CONDITIONS = ['Excellent', 'Good', 'Fair', 'Needs Repair'];

interface AssetManagementViewProps {
  assets: Asset[];
  users: User[];
  activeUser: User;
  siteSettings: SiteSettings;
  onReloadData: () => Promise<void>;
  onNavigateToUser: (userId: string) => void;
  onOpenMusicLibrary?: () => void;
  initialScannedAssetTag?: string | null;
  onClearInitialScannedAssetTag?: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface FlattenedStudent {
  id: string;
  userId: string;
  name: string;
  parentName: string;
  section?: string;
  graduationYear?: number | string;
  schoolLevel?: string;
  isInactive?: boolean;
}

function isAssetOverdue(asset: Asset): boolean {
  if (asset.status !== 'checked_out' || !asset.dueDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return asset.dueDate < today;
}

function getStatusBadge(status: AssetStatus, overdue = false) {
  if (status === 'checked_out') {
    return overdue
      ? {
          label: 'Overdue',
          className: 'bg-rose-50 text-rose-700 border-rose-200',
        }
      : {
          label: 'Checked Out',
          className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        };
  }
  if (status === 'available') {
    return {
      label: 'Available',
      className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (status === 'maintenance') {
    return {
      label: 'Maintenance',
      className: 'bg-amber-50 text-amber-700 border-amber-200',
    };
  }
  return {
    label: 'Retired',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  };
}

function formatPossessionDuration(startIso: string, endIso?: string | null): string {
  const startMs = new Date(startIso).getTime();
  const endMs = endIso ? new Date(endIso).getTime() : Date.now();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return '';
  const days = Math.floor((endMs - startMs) / (1000 * 60 * 60 * 24));
  if (days <= 0) return 'Same day';
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  const months = Math.floor(days / 30);
  if (months === 1) return '1 mo';
  if (months < 12) return `${months} mos`;
  const years = Math.floor(days / 365);
  return years === 1 ? '1 yr' : `${years} yrs`;
}

export const AssetManagementView: React.FC<AssetManagementViewProps> = ({
  assets,
  users,
  activeUser,
  siteSettings,
  onReloadData,
  onNavigateToUser,
  onOpenMusicLibrary,
  initialScannedAssetTag,
  onClearInitialScannedAssetTag,
  showToast,
}) => {
  // Search, filter & view mode
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AssetStatus | 'overdue'>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'table' | 'location'>('table');

  // Create / Edit modal state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [formState, setFormState] = useState({
    assetTag: '',
    name: '',
    category: 'Instrument',
    customCategory: '',
    description: '',
    location: '',
    serialNumber: '',
    condition: 'Good',
    status: 'available' as 'available' | 'maintenance' | 'retired',
    composer: '',
    arranger: '',
    musicGenre: '',
    musicDifficulty: '',
    musicEnsembleType: '',
    musicInstrumentation: '',
    musicPublisher: '',
  });
  const [isAssetTagManual, setIsAssetTagManual] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Checkout modal state
  const [checkoutAsset, setCheckoutAsset] = useState<Asset | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [includeInactiveStudents, setIncludeInactiveStudents] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [checkoutDueDate, setCheckoutDueDate] = useState('');
  const [checkoutCondition, setCheckoutCondition] = useState('Good');
  const [checkoutNotes, setCheckoutNotes] = useState('');

  // Checkin modal state
  const [checkinAsset, setCheckinAsset] = useState<Asset | null>(null);
  const [checkinCondition, setCheckinCondition] = useState('Good');
  const [checkinLocation, setCheckinLocation] = useState('');
  const [checkinNotes, setCheckinNotes] = useState('');
  const [checkinReturnStatus, setCheckinReturnStatus] = useState<'available' | 'maintenance'>('available');

  // History modal state
  const [historyAsset, setHistoryAsset] = useState<Asset | null>(null);
  const [historyEntries, setHistoryEntries] = useState<AssetHistoryEntry[]>([]);
  const [historyPossessions, setHistoryPossessions] = useState<AssetPossessionRecord[]>([]);
  const [historyTab, setHistoryTab] = useState<'possessions' | 'activity'>('possessions');
  const [historyLoading, setHistoryLoading] = useState(false);

  // Delete confirmation modal state
  const [deletingAsset, setDeletingAsset] = useState<Asset | null>(null);

  // Individual Asset Reminder modal state
  const pushRemindersAvailable = siteSettings.pushNotificationsEnabled !== false;
  const smtpRemindersConfigured = siteSettings.smtpConfigured !== false;
  const [reminderAsset, setReminderAsset] = useState<Asset | null>(null);
  const [reminderToEmail, setReminderToEmail] = useState('');
  const [reminderToName, setReminderToName] = useState('');
  const [reminderEmailCount, setReminderEmailCount] = useState(0);
  const [reminderChannel, setReminderChannel] = useState<ReminderChannel>('both');
  const [reminderSubject, setReminderSubject] = useState('');
  const [reminderMessage, setReminderMessage] = useState('');
  const [isSendingReminder, setIsSendingReminder] = useState(false);

  // Bulk Asset Reminders modal state
  const [isBulkReminderOpen, setIsBulkReminderOpen] = useState(false);
  const [bulkScope, setBulkScope] = useState<'overdue' | 'all_checked_out'>('all_checked_out');
  const [bulkChannel, setBulkChannel] = useState<ReminderChannel>('both');
  const [isSendingBulk, setIsSendingBulk] = useState(false);

  // Reminder Template Editor modal state
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [templateSubjectDraft, setTemplateSubjectDraft] = useState('');
  const [templateBodyDraft, setTemplateBodyDraft] = useState('');
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  // QR Code generation & scanning modal state
  const [qrAsset, setQrAsset] = useState<Asset | null>(null);
  const [isBatchQrOpen, setIsBatchQrOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerInitialAsset, setScannerInitialAsset] = useState<Asset | null>(null);
  const [scannerInitialUnmatchedCode, setScannerInitialUnmatchedCode] = useState<string | null>(null);

  // Open scanned asset sheet automatically when deep-linked via ?asset=TAG
  useEffect(() => {
    if (!initialScannedAssetTag) return;
    const parsed = parseScannedAssetCode(initialScannedAssetTag, assets);
    if (parsed.asset) {
      setScannerInitialAsset(parsed.asset);
      setScannerInitialUnmatchedCode(null);
      setIsScannerOpen(true);
      onClearInitialScannedAssetTag?.();
    } else if (assets.length > 0) {
      setScannerInitialAsset(null);
      setScannerInitialUnmatchedCode(parsed.extractedCode || initialScannedAssetTag);
      setIsScannerOpen(true);
      onClearInitialScannedAssetTag?.();
    }
  }, [initialScannedAssetTag, assets, onClearInitialScannedAssetTag]);

  // Lookup map from userId -> User for email addresses
  const usersById = useMemo(() => {
    const map = new Map<string, User>();
    for (const u of users) {
      map.set(u.id, u);
    }
    return map;
  }, [users]);

  const getAccountForAsset = (asset: Asset): User | null => {
    if (asset.checkedOutUserId && usersById.has(asset.checkedOutUserId)) {
      return usersById.get(asset.checkedOutUserId) || null;
    }
    if (asset.checkedOutStudentId) {
      for (const u of users) {
        if ((u.students || []).some(s => s.id === asset.checkedOutStudentId)) {
          return u;
        }
      }
    }
    return null;
  };

  // Flatten all students across non-master accounts
  const allStudents = useMemo<FlattenedStudent[]>(() => {
    const list: FlattenedStudent[] = [];
    for (const u of users) {
      if (u.id === 'system_master_account') continue;
      for (const s of u.students || []) {
        list.push({
          id: s.id,
          userId: u.id,
          name: s.name,
          parentName: u.name,
          section: s.section,
          graduationYear: s.graduationYear,
          schoolLevel: s.schoolLevel,
          isInactive: Boolean(s.isInactive),
        });
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [users]);

  // Distinct locations & categories from existing assets
  const distinctLocations = useMemo(() => {
    const set = new Set<string>();
    for (const a of assets) {
      if (a.location && a.location.trim()) set.add(a.location.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assets]);

  const hasUnassignedLocation = useMemo(
    () => assets.some(a => !a.location || !a.location.trim()),
    [assets]
  );

  const distinctCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const a of assets) {
      if (a.category && a.category.trim()) set.add(a.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assets]);

  // Summary metrics
  const stats = useMemo(() => {
    let available = 0;
    let checkedOut = 0;
    let overdue = 0;
    let maintenance = 0;
    let retired = 0;
    for (const a of assets) {
      if (a.status === 'available') available++;
      else if (a.status === 'checked_out') {
        checkedOut++;
        if (isAssetOverdue(a)) overdue++;
      } else if (a.status === 'maintenance') maintenance++;
      else if (a.status === 'retired') retired++;
    }
    return {
      total: assets.length,
      available,
      checkedOut,
      overdue,
      maintenance,
      retired,
      locations: distinctLocations.length,
    };
  }, [assets, distinctLocations.length]);

  // Filtered assets
  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter(a => {
      if (statusFilter === 'overdue') {
        if (!isAssetOverdue(a)) return false;
      } else if (statusFilter !== 'all' && a.status !== statusFilter) {
        return false;
      }

      if (locationFilter !== 'all') {
        if (locationFilter === '__unassigned__') {
          if (a.location && a.location.trim()) return false;
        } else if ((a.location || '').trim() !== locationFilter) {
          return false;
        }
      }

      if (categoryFilter !== 'all' && a.category !== categoryFilter) {
        return false;
      }

      if (q) {
        const recentHolderNames = (a.recentHolders || []).map(h => h.studentName);
        const haystack = [
          a.assetTag,
          a.name,
          a.category,
          a.description,
          a.location,
          a.serialNumber,
          a.condition,
          a.checkedOutStudentName,
          a.checkedOutParentName,
          a.checkedOutStudentSection,
          a.checkoutNotes,
          a.composer,
          a.arranger,
          a.musicGenre,
          a.musicDifficulty,
          a.musicEnsembleType,
          a.musicInstrumentation,
          a.musicPublisher,
          ...recentHolderNames,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [assets, searchQuery, statusFilter, locationFilter, categoryFilter]);

  // Group filtered assets by location for Location View
  const groupedByLocation = useMemo(() => {
    const map = new Map<string, Asset[]>();
    for (const a of filteredAssets) {
      const key = a.location && a.location.trim() ? a.location.trim() : 'Unassigned Location';
      const bucket = map.get(key) || [];
      bucket.push(a);
      map.set(key, bucket);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (a[0] === 'Unassigned Location') return 1;
      if (b[0] === 'Unassigned Location') return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [filteredAssets]);

  // Filter students in Checkout modal
  const checkoutStudentOptions = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return allStudents.filter(s => {
      if (!includeInactiveStudents && s.isInactive) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q) ||
        (s.section || '').toLowerCase().includes(q) ||
        String(s.graduationYear || '').includes(q)
      );
    });
  }, [allStudents, studentSearch, includeInactiveStudents]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    statusFilter !== 'all' ||
    locationFilter !== 'all' ||
    categoryFilter !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setLocationFilter('all');
    setCategoryFilter('all');
  };

  const resolvedEditorCategory =
    formState.category === '__custom__'
      ? formState.customCategory.trim() || 'Other'
      : formState.category;

  const suggestedAssetTag = useMemo(
    () => generateNextAssetTag(resolvedEditorCategory, assets),
    [resolvedEditorCategory, assets]
  );

  const isDuplicateAssetTag = useMemo(() => {
    const clean = formState.assetTag.trim().toLowerCase();
    if (!clean) return false;
    return assets.some(
      a => a.id !== editingAsset?.id && a.assetTag.trim().toLowerCase() === clean
    );
  }, [formState.assetTag, assets, editingAsset]);

  const isMusicFormCategory = isMusicAsset({ category: resolvedEditorCategory });
  const musicCount = useMemo(() => assets.filter(isMusicAsset).length, [assets]);

  // Modal openers
  const openCreateModal = (initialCategory = 'Instrument', prefillAssetTag?: string) => {
    const cleanPrefill = (prefillAssetTag || '').trim();
    setEditingAsset(null);
    setIsAssetTagManual(Boolean(cleanPrefill));
    setFormState({
      assetTag: cleanPrefill || generateNextAssetTag(initialCategory, assets),
      name: '',
      category: initialCategory,
      customCategory: '',
      description: '',
      location: '',
      serialNumber: '',
      condition: 'Good',
      status: 'available',
      composer: '',
      arranger: '',
      musicGenre: '',
      musicDifficulty: '',
      musicEnsembleType: '',
      musicInstrumentation: '',
      musicPublisher: '',
    });
    setIsEditorOpen(true);
  };

  const openQrScanner = () => {
    setScannerInitialAsset(null);
    setScannerInitialUnmatchedCode(null);
    setIsScannerOpen(true);
  };

  const openEditModal = (asset: Asset) => {
    const isPreset = DEFAULT_CATEGORIES.includes(asset.category);
    setEditingAsset(asset);
    setIsAssetTagManual(true);
    setFormState({
      assetTag: asset.assetTag,
      name: asset.name,
      category: isPreset ? asset.category : '__custom__',
      customCategory: isPreset ? '' : asset.category,
      description: asset.description || '',
      location: asset.location || '',
      serialNumber: asset.serialNumber || '',
      condition: asset.condition || 'Good',
      status:
        asset.status === 'maintenance' || asset.status === 'retired'
          ? asset.status
          : 'available',
      composer: asset.composer || '',
      arranger: asset.arranger || '',
      musicGenre: asset.musicGenre || '',
      musicDifficulty: asset.musicDifficulty || '',
      musicEnsembleType: asset.musicEnsembleType || '',
      musicInstrumentation: asset.musicInstrumentation || '',
      musicPublisher: asset.musicPublisher || '',
    });
    setIsEditorOpen(true);
  };

  const openCheckoutModal = (asset: Asset) => {
    setCheckoutAsset(asset);
    setStudentSearch('');
    setIncludeInactiveStudents(false);
    setSelectedStudentId('');
    setCheckoutDueDate('');
    setCheckoutCondition(asset.condition || 'Good');
    setCheckoutNotes('');
  };

  const openCheckinModal = (asset: Asset) => {
    setCheckinAsset(asset);
    setCheckinCondition(asset.condition || 'Good');
    setCheckinLocation(asset.location || '');
    setCheckinNotes('');
    setCheckinReturnStatus('available');
  };

  const openHistoryModal = async (asset: Asset) => {
    setHistoryAsset(asset);
    setHistoryEntries([]);
    setHistoryPossessions(asset.recentHolders || []);
    setHistoryTab('possessions');
    setHistoryLoading(true);
    try {
      const result = await apiFetchAssetHistory(asset.id);
      setHistoryEntries(result.history);
      setHistoryPossessions(result.possessions);
    } catch (err: any) {
      showToast(err.message || 'Failed to load asset history', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  // Mutations
  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory =
      formState.category === '__custom__'
        ? formState.customCategory.trim() || 'Other'
        : formState.category;

    if (!formState.assetTag.trim() || !formState.name.trim()) {
      showToast('Asset ID and Name are required.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const isMusic = isMusicAsset({ category: resolvedCategory });
      const payload = {
        assetTag: formState.assetTag.trim(),
        name: formState.name.trim(),
        category: resolvedCategory,
        description: formState.description.trim(),
        location: formState.location.trim(),
        serialNumber: formState.serialNumber.trim(),
        condition: formState.condition,
        status: formState.status,
        composer: isMusic ? formState.composer.trim() : '',
        arranger: isMusic ? formState.arranger.trim() : '',
        musicGenre: isMusic ? formState.musicGenre.trim() : '',
        musicDifficulty: isMusic ? formState.musicDifficulty.trim() : '',
        musicEnsembleType: isMusic ? formState.musicEnsembleType.trim() : '',
        musicInstrumentation: isMusic ? formState.musicInstrumentation.trim() : '',
        musicPublisher: isMusic ? formState.musicPublisher.trim() : '',
        authorName: activeUser.name,
      };

      if (editingAsset) {
        await apiUpdateAsset(editingAsset.id, payload);
        showToast(`Updated asset ${payload.assetTag}.`);
      } else {
        await apiCreateAsset(payload);
        showToast(`Created asset ${payload.assetTag}.`);
      }
      setIsEditorOpen(false);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to save asset', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutAsset || !selectedStudentId) {
      showToast('Please select a student first.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const updated = await apiCheckoutAsset(checkoutAsset.id, {
        studentId: selectedStudentId,
        dueDate: checkoutDueDate || undefined,
        condition: checkoutCondition,
        notes: checkoutNotes.trim() || undefined,
        authorName: activeUser.name,
      });
      showToast(
        `Checked out ${updated.assetTag} to ${updated.checkedOutStudentName || 'student'}.`
      );
      setCheckoutAsset(null);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Checkout failed', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkinAsset) return;
    setIsSaving(true);
    try {
      const updated = await apiCheckinAsset(checkinAsset.id, {
        condition: checkinCondition,
        location: checkinLocation.trim(),
        notes: checkinNotes.trim() || undefined,
        returnStatus: checkinReturnStatus,
        authorName: activeUser.name,
      });
      showToast(
        `Checked in ${updated.assetTag} (${
          updated.status === 'maintenance' ? 'flagged for maintenance' : 'now available'
        }).`
      );
      setCheckinAsset(null);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Check-in failed', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingAsset) return;
    setIsSaving(true);
    try {
      await apiDeleteAsset(deletingAsset.id, activeUser.name);
      showToast(`Deleted asset ${deletingAsset.assetTag}.`);
      setDeletingAsset(null);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete asset', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Reminder modal handlers (sends to all parents on the account + the checked-out student's login)
  const openSingleReminderModal = (asset: Asset) => {
    const account = getAccountForAsset(asset);
    const recipients = getAssetReminderRecipients(account, asset.checkedOutStudentId);
    if (!account) {
      showToast('No linked family account found for this checked-out asset.', 'error');
      return;
    }
    if (recipients.length === 0 && !pushRemindersAvailable) {
      showToast(
        `No parent or student email address on file for ${account.name || asset.checkedOutParentName || 'this account'}, and push notifications are disabled.`,
        'error'
      );
      return;
    }
    const rendered = renderAssetReminderEmail({
      asset,
      accountUser: account,
      siteSettings,
    });
    setReminderAsset(asset);
    setReminderEmailCount(recipients.length);
    setReminderChannel(
      getDefaultReminderChannel({
        emailAvailable: recipients.length > 0,
        pushAvailable: pushRemindersAvailable,
        smtpConfigured: smtpRemindersConfigured,
      })
    );
    setReminderToEmail(recipients.map(r => r.email).join(', '));
    setReminderToName(
      recipients.length > 0
        ? formatRecipientSummary(recipients, account.name || asset.checkedOutParentName || 'Family')
        : account.name || asset.checkedOutParentName || 'Family'
    );
    setReminderSubject(rendered.subject);
    setReminderMessage(rendered.message);
  };

  const handleSendSingleReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderAsset) return;
    const account = getAccountForAsset(reminderAsset);
    if (!account) {
      showToast('No linked family account found for this asset.', 'error');
      return;
    }
    setIsSendingReminder(true);
    try {
      const subject = reminderSubject.trim() || `Asset Return Reminder: ${reminderAsset.name}`;
      const res = await apiDispatchReminders({
        channel: reminderChannel,
        category: 'asset',
        actionView: 'user',
        items: [
          {
            userId: account.id,
            subject,
            message: reminderMessage.trim(),
            includeStudents: true,
            studentIds: reminderAsset.checkedOutStudentId
              ? [reminderAsset.checkedOutStudentId]
              : undefined,
          },
        ],
      });
      const isSimulatedOnly =
        res.channelUsed === 'email' && res.email.simulatedMode && res.push.recipientCount === 0;
      showToast(res.message, isSimulatedOnly ? 'info' : 'success');
      setReminderAsset(null);
    } catch (err: any) {
      showToast(err.message || 'Failed to send asset reminder', 'error');
    } finally {
      setIsSendingReminder(false);
    }
  };

  const openBulkReminderModal = () => {
    const nextScope = stats.overdue > 0 ? 'overdue' : 'all_checked_out';
    setBulkScope(nextScope);
    const matching = assets.filter(
      a => a.status === 'checked_out' && (nextScope === 'all_checked_out' || isAssetOverdue(a))
    );
    const anyEmail = matching.some(a => {
      const acct = getAccountForAsset(a);
      return getAssetReminderRecipients(acct, a.checkedOutStudentId).length > 0;
    });
    setBulkChannel(
      getDefaultReminderChannel({
        emailAvailable: anyEmail,
        pushAvailable: pushRemindersAvailable,
        smtpConfigured: smtpRemindersConfigured,
      })
    );
    setIsBulkReminderOpen(true);
  };

  const bulkCandidateAssets = useMemo(() => {
    return assets.filter(a => {
      if (a.status !== 'checked_out') return false;
      if (bulkScope === 'overdue') return isAssetOverdue(a);
      return true;
    });
  }, [assets, bulkScope]);

  const bulkEligibleTargets = useMemo(() => {
    const allTargets: Array<{
      asset: Asset;
      account: User;
      emails: string[];
      subject: string;
      message: string;
    }> = [];
    const missingEmail: Asset[] = [];
    let totalEmails = 0;

    for (const asset of bulkCandidateAssets) {
      const account = getAccountForAsset(asset);
      if (!account) {
        missingEmail.push(asset);
        continue;
      }
      const recipients = getAssetReminderRecipients(account, asset.checkedOutStudentId);
      if (recipients.length === 0) {
        missingEmail.push(asset);
      } else {
        totalEmails += recipients.length;
      }
      const rendered = renderAssetReminderEmail({
        asset,
        accountUser: account,
        siteSettings,
      });
      allTargets.push({
        asset,
        account,
        emails: recipients.map(r => r.email),
        subject: rendered.subject,
        message: rendered.message,
      });
    }
    const emailTargets = allTargets.filter(t => t.emails.length > 0);
    return { allTargets, emailTargets, missingEmail, totalEmails };
  }, [bulkCandidateAssets, usersById, siteSettings]);

  const bulkEmailAvailable = bulkEligibleTargets.totalEmails > 0;
  const bulkPushAvailable = pushRemindersAvailable && bulkEligibleTargets.allTargets.length > 0;

  useEffect(() => {
    if (!isBulkReminderOpen) return;
    if (bulkChannel === 'both' && (!bulkEmailAvailable || !bulkPushAvailable)) {
      if (bulkPushAvailable) setBulkChannel('push');
      else if (bulkEmailAvailable) setBulkChannel('email');
    } else if (bulkChannel === 'email' && !bulkEmailAvailable && bulkPushAvailable) {
      setBulkChannel('push');
    } else if (bulkChannel === 'push' && !bulkPushAvailable && bulkEmailAvailable) {
      setBulkChannel('email');
    }
  }, [isBulkReminderOpen, bulkChannel, bulkEmailAvailable, bulkPushAvailable]);

  const activeBulkTargets =
    bulkChannel === 'email' ? bulkEligibleTargets.emailTargets : bulkEligibleTargets.allTargets;

  const handleSendBulkReminders = async () => {
    if (activeBulkTargets.length === 0) {
      showToast('No eligible recipients found for the selected delivery method.', 'error');
      return;
    }
    setIsSendingBulk(true);
    try {
      const res = await apiDispatchReminders({
        channel: bulkChannel,
        category: 'asset',
        actionView: 'user',
        items: activeBulkTargets.map(item => ({
          userId: item.account.id,
          subject: item.subject,
          message: item.message,
          includeStudents: true,
          studentIds: item.asset.checkedOutStudentId
            ? [item.asset.checkedOutStudentId]
            : undefined,
        })),
      });
      const isSimulatedOnly =
        res.channelUsed === 'email' && res.email.simulatedMode && res.push.recipientCount === 0;
      showToast(res.message, isSimulatedOnly ? 'info' : 'success');
      setIsBulkReminderOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Failed to send asset reminders', 'error');
    } finally {
      setIsSendingBulk(false);
    }
  };

  const openTemplateModal = () => {
    setTemplateSubjectDraft(
      siteSettings.assetReminderSubject || DEFAULT_ASSET_REMINDER_SUBJECT
    );
    setTemplateBodyDraft(
      siteSettings.assetReminderTemplate || DEFAULT_ASSET_REMINDER_TEMPLATE
    );
    setIsTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingTemplate(true);
    try {
      await apiUpdateSettings({
        assetReminderSubject:
          templateSubjectDraft.trim() || DEFAULT_ASSET_REMINDER_SUBJECT,
        assetReminderTemplate:
          templateBodyDraft.trim() || DEFAULT_ASSET_REMINDER_TEMPLATE,
      });
      await onReloadData();
      showToast('Asset reminder email template saved.');
      setIsTemplateModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Failed to save template', 'error');
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Asset ID',
      'Name / Title',
      'Category',
      'Status',
      'Location',
      'Condition',
      'Serial / Catalog #',
      'Composer',
      'Arranger',
      'Genre / Style',
      'Difficulty',
      'Ensemble Type',
      'Instruments / Parts',
      'Publisher',
      'Checked Out To (Student)',
      'Account / Parent',
      'Checked Out Date',
      'Due Date',
      'Description',
      'Checkout Notes',
      'Recent Student Possession History',
    ];
    const rows = filteredAssets.map(a => [
      a.assetTag,
      a.name,
      a.category,
      a.status === 'checked_out' ? 'Checked Out' : a.status,
      a.location || '',
      a.condition || '',
      a.serialNumber || '',
      a.composer || '',
      a.arranger || '',
      a.musicGenre || '',
      a.musicDifficulty || '',
      a.musicEnsembleType || '',
      a.musicInstrumentation || '',
      a.musicPublisher || '',
      a.checkedOutStudentName || '',
      a.checkedOutParentName || '',
      a.checkedOutAt ? formatDate(a.checkedOutAt) : '',
      a.dueDate ? formatDate(a.dueDate) : '',
      a.description || '',
      a.checkoutNotes || '',
      (a.recentHolders || [])
        .map(h =>
          `${h.studentName} (${formatDate(h.checkedOutAt)} - ${
            h.checkedInAt ? formatDate(h.checkedInAt) : 'Current'
          })`
        )
        .join('; '),
    ]);
    exportCSV(`asset-inventory-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    showToast(`Exported ${filteredAssets.length} asset(s) to CSV.`, 'info');
  };

  const renderAssetTable = (rows: Asset[], hideLocationCol = false) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <th className="py-3 px-4">Asset ID &amp; Item</th>
            <th className="py-3 px-4">Category</th>
            {!hideLocationCol && <th className="py-3 px-4">Location</th>}
            <th className="py-3 px-4">Condition</th>
            <th className="py-3 px-4">Status</th>
            <th className="py-3 px-4">Assigned Student &amp; History</th>
            <th className="py-3 px-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-xs">
          {rows.map(asset => {
            const overdue = isAssetOverdue(asset);
            const badge = getStatusBadge(asset.status, overdue);
            return (
              <tr key={asset.id} className="hover:bg-slate-50/80 transition-colors">
                <td className="py-3.5 px-4 align-top">
                  <div className="flex items-start gap-2.5">
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200 shrink-0 mt-0.5">
                      {asset.assetTag}
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 leading-snug">{asset.name}</div>
                      {isMusicAsset(asset) && (() => {
                        const credits = formatMusicCredits(asset);
                        const metaParts = [
                          credits,
                          asset.musicGenre,
                          asset.musicDifficulty,
                          asset.musicEnsembleType,
                        ].filter(Boolean);
                        if (metaParts.length === 0 && !asset.musicInstrumentation) return null;
                        return (
                          <div className="mt-0.5 space-y-0.5">
                            {metaParts.length > 0 && (
                              <div className="text-[11px] text-slate-600 leading-snug">
                                {metaParts.join(' · ')}
                              </div>
                            )}
                            {asset.musicInstrumentation && (
                              <div className="text-[10px] text-slate-500 leading-snug">
                                Instruments: {asset.musicInstrumentation}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {asset.description && (
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 max-w-xs">
                          {asset.description}
                        </div>
                      )}
                      {asset.serialNumber && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {isMusicAsset(asset) ? 'Cat/Ed:' : 'S/N:'} {asset.serialNumber}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="py-3.5 px-4 align-top">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100/80 text-slate-700 font-medium text-[11px]">
                    <Tag className="w-3 h-3 text-slate-400" />
                    {asset.category}
                  </span>
                </td>
                {!hideLocationCol && (
                  <td className="py-3.5 px-4 align-top">
                    {asset.location ? (
                      <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{asset.location}</span>
                      </span>
                    ) : (
                      <span className="text-slate-400 italic">Unassigned</span>
                    )}
                  </td>
                )}
                <td className="py-3.5 px-4 align-top">
                  <span
                    className={`text-[11px] font-medium ${
                      asset.condition === 'Needs Repair'
                        ? 'text-rose-600 font-semibold'
                        : asset.condition === 'Fair'
                        ? 'text-amber-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {asset.condition || 'Good'}
                  </span>
                </td>
                <td className="py-3.5 px-4 align-top">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </td>
                <td className="py-3.5 px-4 align-top">
                  {asset.status === 'checked_out' && asset.checkedOutStudentName ? (
                    <div className="space-y-0.5">
                      {asset.checkedOutUserId ? (
                        <button
                          type="button"
                          onClick={() => onNavigateToUser(asset.checkedOutUserId!)}
                          className="font-semibold text-blue-600 hover:text-blue-800 hover:underline text-left flex items-center gap-1 cursor-pointer"
                        >
                          <UserIcon className="w-3 h-3 shrink-0" />
                          <span>{asset.checkedOutStudentName}</span>
                        </button>
                      ) : (
                        <div className="font-semibold text-slate-800">
                          {asset.checkedOutStudentName}
                        </div>
                      )}
                      {asset.checkedOutParentName && (
                        <div className="text-[11px] text-slate-500">
                          Acct: {asset.checkedOutParentName}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-400">
                        {asset.checkedOutAt && <span>Out {formatDate(asset.checkedOutAt)}</span>}
                        {asset.dueDate && (
                          <span
                            className={
                              overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'
                            }
                          >
                            Due {formatDate(asset.dueDate)}
                          </span>
                        )}
                      </div>
                      {asset.checkoutNotes && (
                        <div className="text-[10px] text-slate-500 italic max-w-[200px] truncate" title={asset.checkoutNotes}>
                          &ldquo;{asset.checkoutNotes}&rdquo;
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}

                  {(() => {
                    const pastHolders = (asset.recentHolders || []).filter(h => Boolean(h.checkedInAt));
                    if (pastHolders.length === 0) return null;
                    const shown = pastHolders.slice(0, 3);
                    return (
                      <button
                        type="button"
                        onClick={() => openHistoryModal(asset)}
                        className="mt-1.5 flex items-start gap-1 text-[10px] text-slate-500 hover:text-indigo-700 text-left transition-colors cursor-pointer group"
                        title="View full student possession history"
                      >
                        <History className="w-3 h-3 shrink-0 mt-0.5 text-slate-400 group-hover:text-indigo-600" />
                        <span className="leading-snug">
                          <span className="font-semibold text-slate-600 group-hover:text-indigo-700">
                            Prev:
                          </span>{' '}
                          {shown.map(h => h.studentName).join(', ')}
                          {pastHolders.length > 3 ? ` +${pastHolders.length - 3}` : ''}
                        </span>
                      </button>
                    );
                  })()}
                </td>
                <td className="py-3.5 px-4 align-top text-right">
                  <div className="inline-flex items-center justify-end gap-1.5">
                    {asset.status === 'available' && (
                      <button
                        type="button"
                        onClick={() => openCheckoutModal(asset)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        title="Check out to a student"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Check Out</span>
                      </button>
                    )}
                    {asset.status === 'checked_out' && (() => {
                      const acct = getAccountForAsset(asset);
                      const recipients = getAssetReminderRecipients(acct, asset.checkedOutStudentId);
                      const canRemind = Boolean(acct && (recipients.length > 0 || pushRemindersAvailable));
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => openSingleReminderModal(asset)}
                            disabled={!canRemind}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                              canRemind
                                ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer'
                                : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                            }`}
                            title={
                              canRemind
                                ? `Send return reminder to ${acct?.name}`
                                : 'No email address on file and push notifications are disabled'
                            }
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Remind</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openCheckinModal(asset)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                            title="Check asset back in"
                          >
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            <span>Check In</span>
                          </button>
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => setQrAsset(asset)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                      title="View or print QR code label"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openHistoryModal(asset)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                      title="Custody history"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(asset)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                      title="Edit asset"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingAsset(asset)}
                      disabled={asset.status === 'checked_out'}
                      className={`p-1.5 rounded-lg transition-colors ${
                        asset.status === 'checked_out'
                          ? 'text-slate-300 cursor-not-allowed'
                          : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer'
                      }`}
                      title={
                        asset.status === 'checked_out'
                          ? 'Check asset in before deleting'
                          : 'Delete asset'
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Package className="w-6 h-6 text-indigo-600" />
            <span>Asset Management</span>
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Catalog instruments, equipment, sheet music, and gear, track storage locations, and manage student check-in/check-out.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {siteSettings.musicLibraryEnabled !== false && onOpenMusicLibrary && (
            <button
              type="button"
              onClick={onOpenMusicLibrary}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="Open the dedicated Music Library view"
            >
              <Music className="w-3.5 h-3.5 text-indigo-600" />
              <span>Music Library ({musicCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={openTemplateModal}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Edit asset return reminder email template"
          >
            <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />
            <span>Reminder Template</span>
          </button>
          {stats.checkedOut > 0 && (
            <button
              type="button"
              onClick={openBulkReminderModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>
                Send Reminders{stats.overdue > 0 ? ` (${stats.overdue} Overdue)` : ''}
              </span>
            </button>
          )}
          {assets.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setIsBatchQrOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Generate and print a sheet of asset QR labels"
              >
                <QrCode className="w-3.5 h-3.5 text-indigo-600" />
                <span>QR Labels</span>
              </button>
              <button
                type="button"
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openQrScanner}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-900 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Scan an asset QR code with camera, image upload, or USB scanner"
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>Scan QR</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('Instrument')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Asset</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left bg-white rounded-2xl p-4 border shadow-2xs transition-all cursor-pointer ${
            statusFilter === 'all'
              ? 'border-blue-300 ring-2 ring-blue-100'
              : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Total Assets
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{stats.total}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">All cataloged items</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'available' ? 'all' : 'available')}
          className={`text-left bg-white rounded-2xl p-4 border shadow-2xs transition-all cursor-pointer ${
            statusFilter === 'available'
              ? 'border-emerald-400 ring-2 ring-emerald-100'
              : 'border-slate-200/80 hover:border-emerald-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Available</span>
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">{stats.available}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Ready for checkout</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'checked_out' ? 'all' : 'checked_out')}
          className={`text-left bg-white rounded-2xl p-4 border shadow-2xs transition-all cursor-pointer ${
            statusFilter === 'checked_out'
              ? 'border-indigo-400 ring-2 ring-indigo-100'
              : 'border-slate-200/80 hover:border-indigo-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Checked Out</span>
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-indigo-700">{stats.checkedOut}</span>
            {stats.overdue > 0 && (
              <span className="text-[11px] font-semibold text-rose-600">
                ({stats.overdue} overdue)
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Assigned to students</div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'maintenance' ? 'all' : 'maintenance')}
          className={`text-left bg-white rounded-2xl p-4 border shadow-2xs transition-all cursor-pointer ${
            statusFilter === 'maintenance'
              ? 'border-amber-400 ring-2 ring-amber-100'
              : 'border-slate-200/80 hover:border-amber-200'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 flex items-center gap-1">
            <Wrench className="w-3.5 h-3.5" />
            <span>Maintenance</span>
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-1">{stats.maintenance}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {stats.retired > 0 ? `${stats.retired} retired` : 'Needs repair / service'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setViewMode(prev => (prev === 'location' ? 'table' : 'location'))}
          className={`text-left bg-white rounded-2xl p-4 border shadow-2xs transition-all cursor-pointer col-span-2 lg:col-span-1 ${
            viewMode === 'location'
              ? 'border-slate-800 ring-2 ring-slate-200'
              : 'border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5" />
            <span>Locations</span>
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{stats.locations}</div>
          <div className="text-[11px] text-blue-600 font-medium mt-0.5">
            {viewMode === 'location' ? 'Showing grouped view' : 'Click to group by location'}
          </div>
        </button>
      </div>

      {/* Search, Filters & View Mode Bar */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Omni-Search */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by Asset ID, name, serial #, location, category, or student..."
              className="w-full pl-10 pr-9 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as any)}
                className="bg-transparent text-xs font-medium text-slate-700 outline-none cursor-pointer"
                aria-label="Filter by status"
              >
                <option value="all">All Statuses</option>
                <option value="available">Available</option>
                <option value="checked_out">Checked Out</option>
                {stats.overdue > 0 && <option value="overdue">Overdue Only</option>}
                <option value="maintenance">Maintenance</option>
                <option value="retired">Retired</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={locationFilter}
                onChange={e => setLocationFilter(e.target.value)}
                className="bg-transparent text-xs font-medium text-slate-700 outline-none cursor-pointer max-w-[160px]"
                aria-label="Filter by location"
              >
                <option value="all">All Locations</option>
                {distinctLocations.map(loc => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
                {hasUnassignedLocation && <option value="__unassigned__">Unassigned Location</option>}
              </select>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
              <Tag className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                className="bg-transparent text-xs font-medium text-slate-700 outline-none cursor-pointer"
                aria-label="Filter by category"
              >
                <option value="all">All Categories</option>
                {distinctCategories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* View Toggle */}
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('location')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'location'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>By Location</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
          <span>
            Showing <strong className="text-slate-800">{filteredAssets.length}</strong> of{' '}
            <strong className="text-slate-800">{assets.length}</strong> asset
            {assets.length === 1 ? '' : 's'}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Main Content: Empty / Table View / Location Grouped View */}
      {assets.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center shadow-2xs">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
            <Package className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No assets cataloged yet</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
            Add instruments, equipment, sheet music, uniforms, or other organization items to track storage locations and student checkouts.
          </p>
          <button
            type="button"
            onClick={() => openCreateModal('Instrument')}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Your First Asset</span>
          </button>
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center shadow-2xs">
          <p className="text-sm font-semibold text-slate-700">No assets match your current filters.</p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-3 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
          >
            Reset all filters
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          {renderAssetTable(filteredAssets, false)}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByLocation.map(([locName, locAssets]) => {
            const locAvail = locAssets.filter(a => a.status === 'available').length;
            const locOut = locAssets.filter(a => a.status === 'checked_out').length;
            return (
              <div
                key={locName}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden"
              >
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-indigo-600" />
                    <h3 className="text-sm font-bold text-slate-900">{locName}</h3>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700">
                      {locAssets.length} item{locAssets.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-semibold">
                    <span className="text-emerald-700">{locAvail} available</span>
                    <span className="text-indigo-700">{locOut} checked out</span>
                  </div>
                </div>
                {renderAssetTable(locAssets, true)}
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================= */}
      {/* CREATE / EDIT ASSET MODAL                 */}
      {/* ========================================= */}
      {isEditorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-indigo-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {editingAsset ? `Edit Asset (${editingAsset.assetTag})` : 'Create New Asset'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsEditorOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAsset} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Asset ID <span className="text-rose-500">*</span>
                    </label>
                    {(!editingAsset || isDuplicateAssetTag) && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAssetTagManual(false);
                          setFormState(prev => ({ ...prev, assetTag: suggestedAssetTag }));
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                        title={`Auto-fill next unique ID (${suggestedAssetTag})`}
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Suggest</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={formState.assetTag}
                    onChange={e => {
                      setIsAssetTagManual(true);
                      setFormState({ ...formState, assetTag: e.target.value });
                    }}
                    placeholder={`e.g., ${suggestedAssetTag}`}
                    className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none ${
                      isDuplicateAssetTag
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                        : 'border-slate-200 focus:border-blue-500'
                    }`}
                  />
                  {isDuplicateAssetTag ? (
                    <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-rose-600 font-medium">
                      <span>ID already in use.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAssetTagManual(false);
                          setFormState(prev => ({ ...prev, assetTag: suggestedAssetTag }));
                        }}
                        className="underline font-semibold hover:text-rose-800 cursor-pointer"
                      >
                        Use {suggestedAssetTag}
                      </button>
                    </div>
                  ) : (
                    !editingAsset && (
                      <div className="mt-1 text-[10px] text-slate-400">
                        {isAssetTagManual
                          ? 'Custom ID entered (verified unique)'
                          : 'Auto-suggested unique ID — type to customize'}
                      </div>
                    )
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formState.category}
                    onChange={e => {
                      const nextCat = e.target.value;
                      setFormState(prev => {
                        const resolved =
                          nextCat === '__custom__'
                            ? prev.customCategory.trim() || 'Other'
                            : nextCat;
                        return {
                          ...prev,
                          category: nextCat,
                          assetTag:
                            !editingAsset && !isAssetTagManual
                              ? generateNextAssetTag(resolved, assets)
                              : prev.assetTag,
                        };
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none bg-white"
                  >
                    {DEFAULT_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">Custom Category...</option>
                  </select>
                </div>
              </div>

              {formState.category === '__custom__' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Custom Category Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={formState.customCategory}
                    onChange={e => {
                      const nextCustom = e.target.value;
                      setFormState(prev => ({
                        ...prev,
                        customCategory: nextCustom,
                        assetTag:
                          !editingAsset && !isAssetTagManual
                            ? generateNextAssetTag(nextCustom.trim() || 'Other', assets)
                            : prev.assetTag,
                      }));
                    }}
                    placeholder="e.g., Guard Flag, Sound System"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isMusicFormCategory ? 'Music Title' : 'Asset Name'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={formState.name}
                  onChange={e => setFormState({ ...formState, name: e.target.value })}
                  placeholder={
                    isMusicFormCategory
                      ? 'e.g., First Suite in E-Flat for Military Band'
                      : 'e.g., Yamaha YAS-280 Alto Saxophone'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              {isMusicFormCategory && (
                <div className="p-4 rounded-xl border border-indigo-200/80 bg-indigo-50/40 space-y-3.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                    <Music className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Music Library Details</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Composer
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={formState.composer}
                        onChange={e => setFormState({ ...formState, composer: e.target.value })}
                        placeholder="e.g., Gustav Holst"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Arranger
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={formState.arranger}
                        onChange={e => setFormState({ ...formState, arranger: e.target.value })}
                        placeholder="Optional arranger or editor"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Genre / Style
                      </label>
                      <input
                        type="text"
                        list="asset-music-genre-options"
                        maxLength={80}
                        value={formState.musicGenre}
                        onChange={e => setFormState({ ...formState, musicGenre: e.target.value })}
                        placeholder="e.g., Concert Band, Jazz"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                      <datalist id="asset-music-genre-options">
                        {MUSIC_GENRES.map(g => (
                          <option key={g} value={g} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Difficulty / Grade
                      </label>
                      <input
                        type="text"
                        list="asset-music-difficulty-options"
                        maxLength={60}
                        value={formState.musicDifficulty}
                        onChange={e =>
                          setFormState({ ...formState, musicDifficulty: e.target.value })
                        }
                        placeholder="e.g., Grade 3 (Medium)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                      <datalist id="asset-music-difficulty-options">
                        {MUSIC_DIFFICULTIES.map(d => (
                          <option key={d} value={d} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Solo / Ensemble
                      </label>
                      <input
                        type="text"
                        list="asset-music-ensemble-options"
                        maxLength={80}
                        value={formState.musicEnsembleType}
                        onChange={e =>
                          setFormState({ ...formState, musicEnsembleType: e.target.value })
                        }
                        placeholder="e.g., Solo, Quartet, Band"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                      <datalist id="asset-music-ensemble-options">
                        {MUSIC_ENSEMBLE_TYPES.map(t => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Instruments / Parts
                      </label>
                      <input
                        type="text"
                        list="asset-music-instrument-options"
                        maxLength={300}
                        value={formState.musicInstrumentation}
                        onChange={e =>
                          setFormState({ ...formState, musicInstrumentation: e.target.value })
                        }
                        placeholder="e.g., Flute, Piano or 2 Trumpets, Horn, Trombone, Tuba"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                      <datalist id="asset-music-instrument-options">
                        {COMMON_INSTRUMENTS.map(inst => (
                          <option key={inst} value={inst} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Publisher
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={formState.musicPublisher}
                        onChange={e =>
                          setFormState({ ...formState, musicPublisher: e.target.value })
                        }
                        placeholder="e.g., Hal Leonard, Boosey & Hawkes"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:border-indigo-500 outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Storage Location
                  </label>
                  <input
                    type="text"
                    list="asset-location-suggestions"
                    maxLength={120}
                    value={formState.location}
                    onChange={e => setFormState({ ...formState, location: e.target.value })}
                    placeholder={
                      isMusicFormCategory
                        ? 'e.g., Music Cabinet B, Folder 14'
                        : 'e.g., Band Room A, Music Library'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                  <datalist id="asset-location-suggestions">
                    {distinctLocations.map(loc => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isMusicFormCategory ? 'Catalog / Edition #' : 'Serial Number'}
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={formState.serialNumber}
                    onChange={e => setFormState({ ...formState, serialNumber: e.target.value })}
                    placeholder={
                      isMusicFormCategory
                        ? 'Optional catalog #, copy #, or ISBN'
                        : 'Optional manufacturer serial #'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Condition
                  </label>
                  <select
                    value={formState.condition}
                    onChange={e => setFormState({ ...formState, condition: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none bg-white"
                  >
                    {CONDITIONS.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Availability Status
                  </label>
                  {editingAsset?.status === 'checked_out' ? (
                    <div className="px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-semibold">
                      Checked Out (use Check In to change)
                    </div>
                  ) : (
                    <select
                      value={formState.status}
                      onChange={e =>
                        setFormState({
                          ...formState,
                          status: e.target.value as 'available' | 'maintenance' | 'retired',
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none bg-white"
                    >
                      <option value="available">Available</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="retired">Retired</option>
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description / Accessories Included
                </label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={formState.description}
                  onChange={e => setFormState({ ...formState, description: e.target.value })}
                  placeholder="Describe model details, case contents, accessories, or special notes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isDuplicateAssetTag}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  {isSaving ? 'Saving...' : editingAsset ? 'Save Changes' : 'Create Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* CHECK OUT ASSET MODAL                     */}
      {/* ========================================= */}
      {checkoutAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">Check Out Asset</h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutAsset(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCheckout} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5">
                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800 shrink-0">
                  {checkoutAsset.assetTag}
                </span>
                <div className="text-xs min-w-0">
                  <div className="font-bold text-slate-900">{checkoutAsset.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {checkoutAsset.category}
                    {checkoutAsset.location ? ` • ${checkoutAsset.location}` : ''}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">
                    Assign to Student <span className="text-rose-500">*</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeInactiveStudents}
                      onChange={e => setIncludeInactiveStudents(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Include inactive</span>
                  </label>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={e => setStudentSearch(e.target.value)}
                    placeholder="Filter students by name, parent, section, or grad year..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>

                <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {checkoutStudentOptions.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      No matching students found.
                    </div>
                  ) : (
                    checkoutStudentOptions.map(st => {
                      const isSelected = selectedStudentId === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setSelectedStudentId(st.id)}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-blue-50 text-blue-900 font-semibold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate flex items-center gap-1.5">
                              <span>{st.name}</span>
                              {st.isInactive && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-200 text-slate-600">
                                  Inactive
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              Acct: {st.parentName}
                              {st.section ? ` • ${st.section}` : ''}
                              {st.graduationYear ? ` • Class of ${st.graduationYear}` : ''}
                            </div>
                          </div>
                          {isSelected && (
                            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={checkoutDueDate}
                    onChange={e => setCheckoutDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Condition at Checkout
                  </label>
                  <select
                    value={checkoutCondition}
                    onChange={e => setCheckoutCondition(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none bg-white"
                  >
                    {CONDITIONS.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Checkout Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={checkoutNotes}
                  onChange={e => setCheckoutNotes(e.target.value)}
                  placeholder="Optional notes (e.g., mouthpiece, neck strap, lock combination)..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCheckoutAsset(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !selectedStudentId}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  {isSaving ? 'Checking Out...' : 'Confirm Check Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* CHECK IN ASSET MODAL                      */}
      {/* ========================================= */}
      {checkinAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">Check In Asset</h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckinAsset(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCheckin} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-emerald-200 text-slate-800">
                    {checkinAsset.assetTag}
                  </span>
                  <span className="font-bold text-slate-900">{checkinAsset.name}</span>
                </div>
                {checkinAsset.checkedOutStudentName && (
                  <div className="text-[11px] text-emerald-900">
                    Returning from <strong>{checkinAsset.checkedOutStudentName}</strong>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Condition
                  </label>
                  <select
                    value={checkinCondition}
                    onChange={e => setCheckinCondition(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none bg-white"
                  >
                    {CONDITIONS.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status After Check-In
                  </label>
                  <select
                    value={checkinReturnStatus}
                    onChange={e =>
                      setCheckinReturnStatus(e.target.value as 'available' | 'maintenance')
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none bg-white"
                  >
                    <option value="available">Available</option>
                    <option value="maintenance">Needs Maintenance</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Return Storage Location
                </label>
                <input
                  type="text"
                  list="asset-location-suggestions"
                  maxLength={120}
                  value={checkinLocation}
                  onChange={e => setCheckinLocation(e.target.value)}
                  placeholder="Confirm or update storage location"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Check-In Notes
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={checkinNotes}
                  onChange={e => setCheckinNotes(e.target.value)}
                  placeholder="Optional inspection notes upon return..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCheckinAsset(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  {isSaving ? 'Checking In...' : 'Confirm Check In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ASSET HISTORY MODAL                       */}
      {/* ========================================= */}
      {historyAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[86vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-4 h-4 text-indigo-600 shrink-0" />
                <div className="truncate">
                  <h2 className="text-sm font-bold text-slate-900 truncate">
                    Asset History — {historyAsset.assetTag}
                  </h2>
                  <p className="text-[11px] text-slate-500 truncate">{historyAsset.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryAsset(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Tabs: Student Possession History vs Full Activity Log */}
            <div className="px-5 pt-3 border-b border-slate-100 flex items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => setHistoryTab('possessions')}
                className={`pb-2.5 font-semibold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                  historyTab === 'possessions'
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Student Possession History</span>
                <span className="px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                  {historyPossessions.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('activity')}
                className={`pb-2.5 font-semibold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                  historyTab === 'activity'
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Full Activity Log</span>
                <span className="px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                  {historyEntries.length}
                </span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              {historyLoading ? (
                <div className="py-8 text-center text-xs text-slate-400">Loading asset history...</div>
              ) : historyTab === 'possessions' ? (
                historyPossessions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    This asset has not been checked out to any student yet.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {historyPossessions.map((record, idx) => {
                      const isCurrent = !record.checkedInAt;
                      const accountExists = Boolean(record.userId && usersById.has(record.userId));
                      const duration = formatPossessionDuration(
                        record.checkedOutAt,
                        record.checkedInAt
                      );

                      return (
                        <div
                          key={`${record.checkedOutAt}-${idx}`}
                          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                            isCurrent
                              ? 'bg-indigo-50/60 border-indigo-200'
                              : 'bg-slate-50/70 border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold shrink-0 ${
                                  isCurrent
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              {accountExists && record.userId ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHistoryAsset(null);
                                    onNavigateToUser(record.userId!);
                                  }}
                                  className="font-bold text-blue-600 hover:text-blue-800 hover:underline truncate cursor-pointer text-left"
                                >
                                  {record.studentName}
                                </button>
                              ) : (
                                <span className="font-bold text-slate-900 truncate">
                                  {record.studentName}
                                </span>
                              )}
                            </div>

                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                isCurrent
                                  ? 'bg-indigo-100 text-indigo-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {isCurrent ? 'Currently Held' : 'Returned'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 pl-7">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              <span>
                                {formatDate(record.checkedOutAt)} &rarr;{' '}
                                {record.checkedInAt ? formatDate(record.checkedInAt) : 'Present'}
                              </span>
                            </span>
                            {duration && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500 font-medium">
                                {duration}
                              </span>
                            )}
                            {(record.conditionOut || record.conditionIn) && (
                              <span className="text-[10px] text-slate-500">
                                Condition: {record.conditionOut || '—'}
                                {record.conditionIn && record.conditionIn !== record.conditionOut
                                  ? ` → ${record.conditionIn}`
                                  : ''}
                              </span>
                            )}
                          </div>

                          {(record.checkoutNotes || record.checkinNotes) && (
                            <div className="pl-7 space-y-0.5 text-[11px] text-slate-500">
                              {record.checkoutNotes && (
                                <div>
                                  <span className="font-semibold text-slate-600">Out note:</span>{' '}
                                  {record.checkoutNotes}
                                </div>
                              )}
                              {record.checkinNotes && (
                                <div>
                                  <span className="font-semibold text-slate-600">Return note:</span>{' '}
                                  {record.checkinNotes}
                                </div>
                              )}
                            </div>
                          )}

                          {(record.checkedOutBy || record.checkedInBy) && (
                            <div className="pl-7 flex flex-wrap gap-3 text-[10px] text-slate-400">
                              {record.checkedOutBy && <span>Issued by {record.checkedOutBy}</span>}
                              {record.checkedInBy && <span>Checked in by {record.checkedInBy}</span>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              ) : historyEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No activity records logged yet.
                </div>
              ) : (
                historyEntries.map(entry => {
                  const isOut = entry.action === 'checked_out';
                  const isIn = entry.action === 'checked_in';
                  return (
                    <div
                      key={entry.id}
                      className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/60 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                            isOut
                              ? 'bg-indigo-100 text-indigo-700'
                              : isIn
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {entry.action.replace('_', ' ')}
                        </span>
                        <span className="text-[10px] text-slate-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatDateTime(entry.timestamp)}
                        </span>
                      </div>
                      {entry.studentName && (
                        <div className="text-slate-800 font-medium">
                          Student: <strong>{entry.studentName}</strong>
                        </div>
                      )}
                      {entry.notes && <p className="text-slate-600 leading-relaxed">{entry.notes}</p>}
                      <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400 pt-0.5">
                        {entry.actorName && <span>By {entry.actorName}</span>}
                        {entry.condition && <span>Condition: {entry.condition}</span>}
                        {entry.location && <span>Location: {entry.location}</span>}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryAsset(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* DELETE CONFIRMATION MODAL                 */}
      {/* ========================================= */}
      {deletingAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Delete Asset?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <strong>
                    {deletingAsset.assetTag} ({deletingAsset.name})
                  </strong>{' '}
                  and its custody history?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletingAsset(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {isSaving ? 'Deleting...' : 'Delete Asset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* SEND INDIVIDUAL ASSET REMINDER MODAL      */}
      {/* ========================================= */}
      {reminderAsset && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold text-slate-900">Send Asset Reminder</h2>
              </div>
              <button
                type="button"
                onClick={() => setReminderAsset(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendSingleReminder} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-amber-200 text-slate-800">
                    {reminderAsset.assetTag}
                  </span>
                  <span className="font-bold text-slate-900">{reminderAsset.name}</span>
                </div>
                <div className="text-[11px] text-amber-900">
                  Recipient: <strong>{reminderToName || 'Account Holder'}</strong>
                  {reminderToEmail ? ` (${reminderToEmail})` : ' (No email on file)'}
                  {reminderAsset.checkedOutStudentName && (
                    <span> &bull; Student: {reminderAsset.checkedOutStudentName}</span>
                  )}
                </div>
              </div>

              <ReminderChannelSelector
                value={reminderChannel}
                onChange={setReminderChannel}
                emailAvailable={reminderEmailCount > 0}
                pushAvailable={pushRemindersAvailable}
                smtpConfigured={smtpRemindersConfigured}
                emailSummary={
                  reminderEmailCount > 0
                    ? `${reminderEmailCount} email${reminderEmailCount === 1 ? '' : 's'}`
                    : undefined
                }
                pushSummary={pushRemindersAvailable ? 'Account + student' : undefined}
              />

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject / Notification Title
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={reminderSubject}
                  onChange={e => setReminderSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Message
                </label>
                <textarea
                  rows={8}
                  required
                  value={reminderMessage}
                  onChange={e => setReminderMessage(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-mono focus:border-blue-500 outline-none bg-slate-50/60"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setReminderAsset(null);
                    openTemplateModal();
                  }}
                  className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  Edit Default Template
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReminderAsset(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingReminder}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSendingReminder ? 'Sending...' : 'Send Reminder'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* BULK ASSET REMINDERS MODAL                */}
      {/* ========================================= */}
      {isBulkReminderOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold text-slate-900">Send Bulk Asset Reminders</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkReminderOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Target Checked-Out Assets
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkScope('overdue')}
                    className={`px-3 py-2.5 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                      bulkScope === 'overdue'
                        ? 'border-rose-300 bg-rose-50 text-rose-900 font-semibold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div>Overdue Only</div>
                    <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                      {stats.overdue} asset{stats.overdue === 1 ? '' : 's'} past due date
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkScope('all_checked_out')}
                    className={`px-3 py-2.5 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                      bulkScope === 'all_checked_out'
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-900 font-semibold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div>All Checked Out</div>
                    <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                      {stats.checkedOut} checked-out asset{stats.checkedOut === 1 ? '' : 's'}
                    </div>
                  </button>
                </div>
              </div>

              <ReminderChannelSelector
                value={bulkChannel}
                onChange={setBulkChannel}
                emailAvailable={bulkEmailAvailable}
                pushAvailable={pushRemindersAvailable}
                smtpConfigured={smtpRemindersConfigured}
                emailSummary={
                  bulkEmailAvailable
                    ? `${bulkEligibleTargets.totalEmails} email${bulkEligibleTargets.totalEmails === 1 ? '' : 's'}`
                    : undefined
                }
                pushSummary={
                  pushRemindersAvailable
                    ? `${bulkEligibleTargets.allTargets.length} asset${bulkEligibleTargets.allTargets.length === 1 ? '' : 's'}`
                    : undefined
                }
              />

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-semibold text-slate-600">
                  <span>
                    Ready to send: {activeBulkTargets.length} asset reminder
                    {activeBulkTargets.length === 1 ? '' : 's'}
                  </span>
                  {bulkEligibleTargets.missingEmail.length > 0 && bulkChannel !== 'push' && (
                    <span className="text-amber-700">
                      {bulkEligibleTargets.missingEmail.length} without email
                      {bulkChannel === 'both' ? ' (Push only)' : ' (skipped)'}
                    </span>
                  )}
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {activeBulkTargets.length === 0 ? (
                    <div className="p-4 text-center text-slate-400">
                      No checked-out assets with eligible recipients match this selection.
                    </div>
                  ) : (
                    activeBulkTargets.map(item => (
                      <div
                        key={item.asset.id}
                        className="px-3.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">
                            {item.asset.assetTag} — {item.asset.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.account.name}
                            {item.emails.length > 0
                              ? ` (${item.emails.join(', ')})`
                              : ' (Push only)'}
                            {item.asset.checkedOutStudentName
                              ? ` • ${item.asset.checkedOutStudentName}`
                              : ''}
                          </div>
                        </div>
                        {item.asset.dueDate && (
                          <span className="text-[10px] text-slate-500 shrink-0">
                            Due {formatDate(item.asset.dueDate)}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {activeBulkTargets.length > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                    <span>Preview (First Recipient)</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsBulkReminderOpen(false);
                        openTemplateModal();
                      }}
                      className="text-indigo-600 hover:underline cursor-pointer"
                    >
                      Edit Template
                    </button>
                  </div>
                  <div className="text-xs font-semibold text-slate-800">
                    Subject: {activeBulkTargets[0].subject}
                  </div>
                  <pre className="text-[11px] text-slate-600 whitespace-pre-wrap font-mono bg-white p-2.5 rounded-lg border border-slate-200 max-h-36 overflow-y-auto">
                    {activeBulkTargets[0].message}
                  </pre>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBulkReminderOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    isSendingBulk ||
                    activeBulkTargets.length === 0 ||
                    (!bulkEmailAvailable && !bulkPushAvailable)
                  }
                  onClick={handleSendBulkReminders}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {isSendingBulk
                      ? 'Sending Reminders...'
                      : `Send ${activeBulkTargets.length} Reminder${
                          activeBulkTargets.length === 1 ? '' : 's'
                        }`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ASSET REMINDER TEMPLATE MODAL             */}
      {/* ========================================= */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-indigo-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Asset Reminder Email Template
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Subject Line
                </label>
                <input
                  type="text"
                  required
                  value={templateSubjectDraft}
                  onChange={e => setTemplateSubjectDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:border-indigo-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Message Body
                </label>
                <textarea
                  rows={8}
                  required
                  value={templateBodyDraft}
                  onChange={e => setTemplateBodyDraft(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-mono focus:border-indigo-500 outline-none bg-slate-50/70"
                />
              </div>

              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 space-y-2">
                <div className="text-[11px] font-bold text-indigo-900">
                  Click a variable to insert into the message:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ASSET_REMINDER_VARIABLES.map(v => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() =>
                        setTemplateBodyDraft(prev => `${prev}${v.token}`)
                      }
                      title={v.label}
                      className="px-2 py-0.5 rounded-md bg-white border border-indigo-200 hover:bg-indigo-100 text-[11px] font-mono font-semibold text-indigo-800 cursor-pointer transition-colors"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setTemplateSubjectDraft(DEFAULT_ASSET_REMINDER_SUBJECT);
                    setTemplateBodyDraft(DEFAULT_ASSET_REMINDER_TEMPLATE);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Default</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTemplateModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingTemplate}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm cursor-pointer"
                  >
                    {isSavingTemplate ? 'Saving...' : 'Save Template'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* QR SCANNER MODAL (z-40 so child action modals float above) */}
      {/* ========================================= */}
      {isScannerOpen && (
        <AssetQrScannerModal
          assets={assets}
          initialAsset={scannerInitialAsset}
          initialUnmatchedCode={scannerInitialUnmatchedCode}
          hasEmailForAsset={asset => {
            const acct = getAccountForAsset(asset);
            if (!acct) return false;
            return (
              getAssetReminderRecipients(acct, asset.checkedOutStudentId).length > 0 ||
              pushRemindersAvailable
            );
          }}
          onClose={() => {
            setIsScannerOpen(false);
            setScannerInitialAsset(null);
            setScannerInitialUnmatchedCode(null);
          }}
          onCheckout={asset => openCheckoutModal(asset)}
          onCheckin={asset => openCheckinModal(asset)}
          onRemind={asset => openSingleReminderModal(asset)}
          onHistory={asset => openHistoryModal(asset)}
          onEdit={asset => openEditModal(asset)}
          onShowQr={asset => setQrAsset(asset)}
          onLocateInList={asset => {
            setStatusFilter('all');
            setLocationFilter('all');
            setCategoryFilter('all');
            setSearchQuery(asset.assetTag);
          }}
          onNavigateToUser={onNavigateToUser}
          onCreateAssetFromCode={code => openCreateModal('Instrument', code)}
          showToast={showToast}
        />
      )}

      {/* ========================================= */}
      {/* SINGLE ASSET QR LABEL MODAL               */}
      {/* ========================================= */}
      {qrAsset && (
        <SingleAssetQrModal
          asset={qrAsset}
          orgTitle={siteSettings.title || 'Asset Inventory'}
          onClose={() => setQrAsset(null)}
          showToast={showToast}
        />
      )}

      {/* ========================================= */}
      {/* BATCH PRINTABLE QR LABEL SHEET MODAL      */}
      {/* ========================================= */}
      {isBatchQrOpen && (
        <BatchAssetQrSheetModal
          assets={assets}
          filteredAssets={filteredAssets}
          orgTitle={siteSettings.title || 'Asset Inventory'}
          onClose={() => setIsBatchQrOpen(false)}
          showToast={showToast}
        />
      )}
    </div>
  );
};
