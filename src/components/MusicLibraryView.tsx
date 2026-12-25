import React, { useState, useMemo } from 'react';
import {
  Music,
  Plus,
  Search,
  Filter,
  ArrowUpRight,
  ArrowDownLeft,
  Edit,
  Trash2,
  History,
  X,
  Download,
  User as UserIcon,
  Mail,
  Send,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Package,
  Clock,
  BookOpen,
} from 'lucide-react';
import {
  Asset,
  AssetHistoryEntry,
  AssetPossessionRecord,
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
} from '../services/api';
import { canManageAssets } from '../utils/permissions';
import { formatDate, formatDateTime, exportCSV } from '../utils/formatters';
import { generateNextAssetTag } from '../utils/assetId';
import { renderAssetReminderEmail } from '../utils/assetReminders';
import { getAssetReminderRecipients, formatRecipientSummary } from '../utils/parentEmails';
import { ReminderChannelSelector, getDefaultReminderChannel } from './ReminderChannelSelector';
import {
  MUSIC_GENRES,
  MUSIC_DIFFICULTIES,
  MUSIC_ENSEMBLE_TYPES,
  COMMON_INSTRUMENTS,
  isMusicAsset,
  formatMusicCredits,
  parseInstrumentList,
} from '../utils/musicCatalog';

const CONDITIONS = ['Excellent', 'Good', 'Fair', 'Needs Repair'];

interface MusicLibraryViewProps {
  assets: Asset[];
  users: User[];
  activeUser: User;
  siteSettings: SiteSettings;
  onReloadData: () => Promise<void>;
  onNavigateToUser: (userId: string) => void;
  onOpenAssetManagement?: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

interface FlattenedStudent {
  id: string;
  userId: string;
  name: string;
  parentName: string;
  section?: string;
  graduationYear?: number | string;
  isInactive?: boolean;
}

function isOverdue(asset: Asset): boolean {
  if (asset.status !== 'checked_out' || !asset.dueDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return asset.dueDate < today;
}

function getAvailabilityText(
  asset: Asset,
  isOwnCheckout: boolean,
  canManage: boolean
): { label: string; className: string } {
  const overdue = isOverdue(asset);
  if (asset.status === 'available') {
    return { label: 'Available', className: 'text-emerald-700 font-semibold' };
  }
  if (asset.status === 'checked_out') {
    if (isOwnCheckout) {
      return {
        label: overdue ? 'Checked Out (Yours · Overdue)' : 'Checked Out (Yours)',
        className: overdue ? 'text-rose-700 font-semibold' : 'text-blue-700 font-semibold',
      };
    }
    if (overdue && canManage) {
      return { label: 'Overdue', className: 'text-rose-700 font-semibold' };
    }
    return { label: 'Checked Out', className: 'text-amber-700 font-semibold' };
  }
  if (asset.status === 'maintenance') {
    return { label: 'In Repair / Missing Parts', className: 'text-amber-700 font-medium' };
  }
  return { label: 'Archived', className: 'text-slate-500 font-medium' };
}

function parseDifficultyRank(val?: string | null): number {
  if (!val) return 999;
  const match = val.match(/(\d+(?:\.\d+)?)/);
  if (match) return parseFloat(match[1]);
  const lower = val.toLowerCase();
  if (lower.includes('begin')) return 1;
  if (lower.includes('easy')) return 2;
  if (lower.includes('inter') || lower.includes('medium')) return 3;
  if (lower.includes('adv')) return 5;
  return 500;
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

export const MusicLibraryView: React.FC<MusicLibraryViewProps> = ({
  assets,
  users,
  activeUser,
  siteSettings,
  onReloadData,
  onNavigateToUser,
  onOpenAssetManagement,
  showToast,
}) => {
  const canManage = canManageAssets(activeUser);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<
    'all' | 'available' | 'checked_out' | 'mine'
  >('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [ensembleFilter, setEnsembleFilter] = useState('all');
  const [instrumentFilter, setInstrumentFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'title' | 'composer' | 'difficulty' | 'tag' | 'status'>(
    'title'
  );

  // Detail modal
  const [detailPiece, setDetailPiece] = useState<Asset | null>(null);

  // Admin Create/Edit modal
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingPiece, setEditingPiece] = useState<Asset | null>(null);
  const [isTagManual, setIsTagManual] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formState, setFormState] = useState({
    assetTag: '',
    name: '',
    composer: '',
    arranger: '',
    musicGenre: '',
    musicDifficulty: '',
    musicEnsembleType: '',
    musicInstrumentation: '',
    musicPublisher: '',
    location: '',
    serialNumber: '',
    condition: 'Good',
    status: 'available' as 'available' | 'maintenance' | 'retired',
    description: '',
  });

  // Admin Checkout modal
  const [checkoutPiece, setCheckoutPiece] = useState<Asset | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [includeInactiveStudents, setIncludeInactiveStudents] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [checkoutDueDate, setCheckoutDueDate] = useState('');
  const [checkoutCondition, setCheckoutCondition] = useState('Good');
  const [checkoutNotes, setCheckoutNotes] = useState('');

  // Admin Checkin modal
  const [checkinPiece, setCheckinPiece] = useState<Asset | null>(null);
  const [checkinCondition, setCheckinCondition] = useState('Good');
  const [checkinLocation, setCheckinLocation] = useState('');
  const [checkinNotes, setCheckinNotes] = useState('');
  const [checkinReturnStatus, setCheckinReturnStatus] = useState<'available' | 'maintenance'>(
    'available'
  );

  // Admin History modal
  const [historyPiece, setHistoryPiece] = useState<Asset | null>(null);
  const [historyEntries, setHistoryEntries] = useState<AssetHistoryEntry[]>([]);
  const [historyPossessions, setHistoryPossessions] = useState<AssetPossessionRecord[]>([]);
  const [historyTab, setHistoryTab] = useState<'possessions' | 'activity'>('possessions');
  const [historyLoading, setHistoryLoading] = useState(false);

  // Admin Delete confirmation
  const [deletingPiece, setDeletingPiece] = useState<Asset | null>(null);

  // Admin Reminder modal
  const pushRemindersAvailable = siteSettings.pushNotificationsEnabled !== false;
  const smtpRemindersConfigured = siteSettings.smtpConfigured !== false;
  const [reminderPiece, setReminderPiece] = useState<Asset | null>(null);
  const [reminderToEmail, setReminderToEmail] = useState('');
  const [reminderToName, setReminderToName] = useState('');
  const [reminderEmailCount, setReminderEmailCount] = useState(0);
  const [reminderChannel, setReminderChannel] = useState<ReminderChannel>('both');
  const [reminderSubject, setReminderSubject] = useState('');
  const [reminderMessage, setReminderMessage] = useState('');
  const [isSendingReminder, setIsSendingReminder] = useState(false);

  // All music pieces from assets
  const musicPieces = useMemo(() => {
    const list = assets.filter(isMusicAsset);
    // Standard users should not see retired/archived catalog entries
    if (!canManage) {
      return list.filter(item => item.status !== 'retired');
    }
    return list;
  }, [assets, canManage]);

  const ownStudentIds = useMemo(
    () => new Set((activeUser.students || []).map(s => s.id)),
    [activeUser.students]
  );

  const isOwnedByActiveUser = (piece: Asset): boolean => {
    if (piece.status !== 'checked_out') return false;
    if (activeUser.activeLoginType === 'student') {
      return Boolean(
        activeUser.activeStudentId && piece.checkedOutStudentId === activeUser.activeStudentId
      );
    }
    if (piece.checkedOutUserId && piece.checkedOutUserId === activeUser.id) return true;
    if (piece.checkedOutStudentId && ownStudentIds.has(piece.checkedOutStudentId)) return true;
    return false;
  };

  // Lookup maps for admin operations
  const usersById = useMemo(() => {
    const map = new Map<string, User>();
    for (const u of users) map.set(u.id, u);
    return map;
  }, [users]);

  const getAccountForPiece = (piece: Asset): User | null => {
    if (piece.checkedOutUserId && usersById.has(piece.checkedOutUserId)) {
      return usersById.get(piece.checkedOutUserId) || null;
    }
    if (piece.checkedOutStudentId) {
      for (const u of users) {
        if ((u.students || []).some(s => s.id === piece.checkedOutStudentId)) {
          return u;
        }
      }
    }
    return null;
  };

  const allStudents = useMemo<FlattenedStudent[]>(() => {
    if (!canManage) return [];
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
          isInactive: Boolean(s.isInactive),
        });
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [users, canManage]);

  // Distinct facet options from catalog
  const distinctGenres = useMemo(() => {
    const set = new Set<string>();
    for (const p of musicPieces) {
      if (p.musicGenre?.trim()) set.add(p.musicGenre.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [musicPieces]);

  const distinctDifficulties = useMemo(() => {
    const set = new Set<string>();
    for (const p of musicPieces) {
      if (p.musicDifficulty?.trim()) set.add(p.musicDifficulty.trim());
    }
    return Array.from(set).sort((a, b) => {
      const diff = parseDifficultyRank(a) - parseDifficultyRank(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
  }, [musicPieces]);

  const distinctEnsembleTypes = useMemo(() => {
    const set = new Set<string>();
    for (const p of musicPieces) {
      if (p.musicEnsembleType?.trim()) set.add(p.musicEnsembleType.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [musicPieces]);

  const distinctInstruments = useMemo(() => {
    const set = new Set<string>();
    for (const p of musicPieces) {
      for (const inst of parseInstrumentList(p.musicInstrumentation)) {
        set.add(inst);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [musicPieces]);

  const distinctLocations = useMemo(() => {
    const set = new Set<string>();
    for (const p of musicPieces) {
      if (p.location?.trim()) set.add(p.location.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [musicPieces]);

  // Summary metrics
  const stats = useMemo(() => {
    let available = 0;
    let checkedOut = 0;
    let overdue = 0;
    let mine = 0;
    for (const p of musicPieces) {
      if (p.status === 'available') available++;
      else if (p.status === 'checked_out') {
        checkedOut++;
        if (isOverdue(p)) overdue++;
        if (isOwnedByActiveUser(p)) mine++;
      }
    }
    return {
      total: musicPieces.length,
      available,
      checkedOut,
      overdue,
      mine,
    };
  }, [
    musicPieces,
    activeUser.id,
    activeUser.activeLoginType,
    activeUser.activeStudentId,
    ownStudentIds,
  ]);

  // Filtered and sorted music list
  const filteredPieces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = musicPieces.filter(p => {
      if (availabilityFilter === 'available' && p.status !== 'available') return false;
      if (availabilityFilter === 'checked_out' && p.status !== 'checked_out') return false;
      if (availabilityFilter === 'mine' && !isOwnedByActiveUser(p)) return false;

      if (genreFilter !== 'all' && (p.musicGenre || '').trim() !== genreFilter) return false;
      if (difficultyFilter !== 'all' && (p.musicDifficulty || '').trim() !== difficultyFilter) {
        return false;
      }
      if (ensembleFilter !== 'all' && (p.musicEnsembleType || '').trim() !== ensembleFilter) {
        return false;
      }
      if (instrumentFilter !== 'all') {
        const insts = parseInstrumentList(p.musicInstrumentation).map(s => s.toLowerCase());
        if (!insts.includes(instrumentFilter.toLowerCase())) return false;
      }

      if (q) {
        const fields = [
          p.assetTag,
          p.name,
          p.composer,
          p.arranger,
          p.musicGenre,
          p.musicDifficulty,
          p.musicEnsembleType,
          p.musicInstrumentation,
          p.musicPublisher,
          p.location,
          p.serialNumber,
          p.description,
          ...(canManage
            ? [
                p.checkedOutStudentName,
                p.checkedOutParentName,
                ...(p.recentHolders || []).map(h => h.studentName),
              ]
            : isOwnedByActiveUser(p)
            ? [p.checkedOutStudentName]
            : []),
        ];
        const haystack = fields.filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'composer') {
        const ca = (a.composer || 'zzz').toLowerCase();
        const cb = (b.composer || 'zzz').toLowerCase();
        return ca.localeCompare(cb) || a.name.localeCompare(b.name);
      }
      if (sortBy === 'difficulty') {
        const diff =
          parseDifficultyRank(a.musicDifficulty) - parseDifficultyRank(b.musicDifficulty);
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      }
      if (sortBy === 'tag') {
        return a.assetTag.localeCompare(b.assetTag, undefined, { numeric: true });
      }
      if (sortBy === 'status') {
        const order: Record<string, number> = {
          available: 0,
          checked_out: 1,
          maintenance: 2,
          retired: 3,
        };
        return (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.name.localeCompare(b.name);
      }
      return a.name.localeCompare(b.name);
    });
  }, [
    musicPieces,
    searchQuery,
    availabilityFilter,
    genreFilter,
    difficultyFilter,
    ensembleFilter,
    instrumentFilter,
    sortBy,
    canManage,
    activeUser.id,
    activeUser.activeLoginType,
    activeUser.activeStudentId,
    ownStudentIds,
  ]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    availabilityFilter !== 'all' ||
    genreFilter !== 'all' ||
    difficultyFilter !== 'all' ||
    ensembleFilter !== 'all' ||
    instrumentFilter !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setAvailabilityFilter('all');
    setGenreFilter('all');
    setDifficultyFilter('all');
    setEnsembleFilter('all');
    setInstrumentFilter('all');
  };

  // Auto-suggested tag for new music entries
  const suggestedMusicTag = useMemo(() => generateNextAssetTag('Music', assets), [assets]);

  const isDuplicateTag = useMemo(() => {
    const clean = formState.assetTag.trim().toLowerCase();
    if (!clean) return false;
    return assets.some(
      a => a.id !== editingPiece?.id && a.assetTag.trim().toLowerCase() === clean
    );
  }, [formState.assetTag, assets, editingPiece]);

  // Checkout student picker filter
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

  // Admin modal openers
  const openCreateMusicModal = () => {
    if (!canManage) return;
    setEditingPiece(null);
    setIsTagManual(false);
    setFormState({
      assetTag: generateNextAssetTag('Music', assets),
      name: '',
      composer: '',
      arranger: '',
      musicGenre: '',
      musicDifficulty: '',
      musicEnsembleType: '',
      musicInstrumentation: '',
      musicPublisher: '',
      location: '',
      serialNumber: '',
      condition: 'Good',
      status: 'available',
      description: '',
    });
    setIsEditorOpen(true);
  };

  const openEditMusicModal = (piece: Asset) => {
    if (!canManage) return;
    setEditingPiece(piece);
    setIsTagManual(true);
    setFormState({
      assetTag: piece.assetTag,
      name: piece.name,
      composer: piece.composer || '',
      arranger: piece.arranger || '',
      musicGenre: piece.musicGenre || '',
      musicDifficulty: piece.musicDifficulty || '',
      musicEnsembleType: piece.musicEnsembleType || '',
      musicInstrumentation: piece.musicInstrumentation || '',
      musicPublisher: piece.musicPublisher || '',
      location: piece.location || '',
      serialNumber: piece.serialNumber || '',
      condition: piece.condition || 'Good',
      status:
        piece.status === 'maintenance' || piece.status === 'retired'
          ? piece.status
          : 'available',
      description: piece.description || '',
    });
    setIsEditorOpen(true);
  };

  const openCheckoutModal = (piece: Asset) => {
    if (!canManage) return;
    setCheckoutPiece(piece);
    setStudentSearch('');
    setIncludeInactiveStudents(false);
    setSelectedStudentId('');
    setCheckoutDueDate('');
    setCheckoutCondition(piece.condition || 'Good');
    setCheckoutNotes('');
  };

  const openCheckinModal = (piece: Asset) => {
    if (!canManage) return;
    setCheckinPiece(piece);
    setCheckinCondition(piece.condition || 'Good');
    setCheckinLocation(piece.location || '');
    setCheckinNotes('');
    setCheckinReturnStatus('available');
  };

  const openHistoryModal = async (piece: Asset) => {
    if (!canManage) return;
    setHistoryPiece(piece);
    setHistoryEntries([]);
    setHistoryPossessions(piece.recentHolders || []);
    setHistoryTab('possessions');
    setHistoryLoading(true);
    try {
      const result = await apiFetchAssetHistory(piece.id);
      setHistoryEntries(result.history);
      setHistoryPossessions(result.possessions);
    } catch (err: any) {
      showToast(err.message || 'Failed to load custody history', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  const openReminderModal = (piece: Asset) => {
    if (!canManage) return;
    const account = getAccountForPiece(piece);
    const recipients = getAssetReminderRecipients(account, piece.checkedOutStudentId);
    if (!account) {
      showToast('No linked family account found for this checked-out music entry.', 'error');
      return;
    }
    if (recipients.length === 0 && !pushRemindersAvailable) {
      showToast(
        `No parent or student email address on file for ${account.name || piece.checkedOutParentName || 'this account'}, and push notifications are disabled.`,
        'error'
      );
      return;
    }
    const rendered = renderAssetReminderEmail({
      asset: piece,
      accountUser: account,
      siteSettings,
    });
    setReminderPiece(piece);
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
        ? formatRecipientSummary(recipients, account.name || piece.checkedOutParentName || 'Family')
        : account.name || piece.checkedOutParentName || 'Family'
    );
    setReminderSubject(rendered.subject);
    setReminderMessage(rendered.message);
  };

  const appendInstrumentToken = (inst: string) => {
    setFormState(prev => {
      const existing = parseInstrumentList(prev.musicInstrumentation);
      if (existing.some(e => e.toLowerCase() === inst.toLowerCase())) {
        return prev;
      }
      return {
        ...prev,
        musicInstrumentation:
          existing.length > 0 ? `${existing.join(', ')}, ${inst}` : inst,
      };
    });
  };

  // Admin mutation handlers
  const handleSaveMusic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    if (!formState.assetTag.trim() || !formState.name.trim()) {
      showToast('Catalog ID and Title are required.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        assetTag: formState.assetTag.trim(),
        name: formState.name.trim(),
        category: 'Music',
        composer: formState.composer.trim(),
        arranger: formState.arranger.trim(),
        musicGenre: formState.musicGenre.trim(),
        musicDifficulty: formState.musicDifficulty.trim(),
        musicEnsembleType: formState.musicEnsembleType.trim(),
        musicInstrumentation: formState.musicInstrumentation.trim(),
        musicPublisher: formState.musicPublisher.trim(),
        location: formState.location.trim(),
        serialNumber: formState.serialNumber.trim(),
        condition: formState.condition,
        status: formState.status,
        description: formState.description.trim(),
        authorName: activeUser.name,
      };
      if (editingPiece) {
        await apiUpdateAsset(editingPiece.id, payload);
        showToast(`Updated "${payload.name}" (${payload.assetTag}).`);
      } else {
        await apiCreateAsset(payload);
        showToast(`Added "${payload.name}" (${payload.assetTag}) to the Music Library.`);
      }
      setIsEditorOpen(false);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to save music entry', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !checkoutPiece || !selectedStudentId) {
      showToast('Please select a student first.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const updated = await apiCheckoutAsset(checkoutPiece.id, {
        studentId: selectedStudentId,
        dueDate: checkoutDueDate || undefined,
        condition: checkoutCondition,
        notes: checkoutNotes.trim() || undefined,
        authorName: activeUser.name,
      });
      showToast(
        `Checked out "${updated.name}" to ${updated.checkedOutStudentName || 'student'}.`
      );
      setCheckoutPiece(null);
      setDetailPiece(null);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Checkout failed', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !checkinPiece) return;
    setIsSaving(true);
    try {
      const updated = await apiCheckinAsset(checkinPiece.id, {
        condition: checkinCondition,
        location: checkinLocation.trim(),
        notes: checkinNotes.trim() || undefined,
        returnStatus: checkinReturnStatus,
        authorName: activeUser.name,
      });
      showToast(
        `Checked in "${updated.name}" (${
          updated.status === 'maintenance' ? 'flagged for repair/missing parts' : 'now available'
        }).`
      );
      setCheckinPiece(null);
      setDetailPiece(null);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Check-in failed', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canManage || !deletingPiece) return;
    setIsSaving(true);
    try {
      await apiDeleteAsset(deletingPiece.id, activeUser.name);
      showToast(`Removed "${deletingPiece.name}" (${deletingPiece.assetTag}).`);
      setDeletingPiece(null);
      setDetailPiece(null);
      await onReloadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete music entry', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || !reminderPiece) return;
    const account = getAccountForPiece(reminderPiece);
    if (!account) {
      showToast('No linked family account found for this music entry.', 'error');
      return;
    }
    setIsSendingReminder(true);
    try {
      const subject = reminderSubject.trim() || `Music Return Reminder: ${reminderPiece.name}`;
      const res = await apiDispatchReminders({
        channel: reminderChannel,
        category: 'asset',
        actionView: 'musicLibrary',
        items: [
          {
            userId: account.id,
            subject,
            message: reminderMessage.trim(),
            includeStudents: true,
            studentIds: reminderPiece.checkedOutStudentId
              ? [reminderPiece.checkedOutStudentId]
              : undefined,
          },
        ],
      });
      const isSimulatedOnly =
        res.channelUsed === 'email' && res.email.simulatedMode && res.push.recipientCount === 0;
      showToast(res.message, isSimulatedOnly ? 'info' : 'success');
      setReminderPiece(null);
    } catch (err: any) {
      showToast(err.message || 'Failed to send reminder', 'error');
    } finally {
      setIsSendingReminder(false);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Catalog ID',
      'Title',
      'Composer',
      'Arranger',
      'Genre / Style',
      'Difficulty',
      'Solo / Ensemble',
      'Instruments / Parts',
      'Publisher',
      'Edition / Catalog #',
      'Location',
      'Condition',
      'Availability',
      ...(canManage ? ['Checked Out To', 'Account', 'Due Date'] : []),
      'Notes',
    ];
    const rows = filteredPieces.map(p => [
      p.assetTag,
      p.name,
      p.composer || '',
      p.arranger || '',
      p.musicGenre || '',
      p.musicDifficulty || '',
      p.musicEnsembleType || '',
      p.musicInstrumentation || '',
      p.musicPublisher || '',
      p.serialNumber || '',
      p.location || '',
      p.condition || '',
      p.status === 'checked_out' ? 'Checked Out' : p.status,
      ...(canManage
        ? [
            p.checkedOutStudentName || '',
            p.checkedOutParentName || '',
            p.dueDate ? formatDate(p.dueDate) : '',
          ]
        : []),
      p.description || '',
    ]);
    exportCSV(`music-library-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    showToast(`Exported ${filteredPieces.length} music entry(ies) to CSV.`, 'info');
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Music Library</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {canManage
              ? 'Catalog sheet music, scores, solos, and ensemble repertoire, and manage student check-in and check-out.'
              : 'Browse and search the sheet music catalog by title, composer, style, difficulty, and instrumentation.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManage && onOpenAssetManagement && (
            <button
              type="button"
              onClick={onOpenAssetManagement}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Package className="w-3.5 h-3.5 text-slate-500" />
              <span>All Assets</span>
            </button>
          )}
          {filteredPieces.length > 0 && (
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Export CSV</span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openCreateMusicModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Music</span>
            </button>
          )}
        </div>
      </div>

      {/* Clean Single-Elevation Summary Strip */}
      <div className="bg-white rounded-xl border border-slate-200 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
        <button
          type="button"
          onClick={() => setAvailabilityFilter('all')}
          className={`px-5 py-3.5 text-left transition-colors cursor-pointer ${
            availabilityFilter === 'all' ? 'bg-slate-50/80' : 'hover:bg-slate-50/50'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Catalog Titles</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-0.5">{stats.total}</div>
        </button>

        <button
          type="button"
          onClick={() =>
            setAvailabilityFilter(availabilityFilter === 'available' ? 'all' : 'available')
          }
          className={`px-5 py-3.5 text-left transition-colors cursor-pointer ${
            availabilityFilter === 'available' ? 'bg-emerald-50/40' : 'hover:bg-slate-50/50'
          }`}
        >
          <div className="text-xs font-medium text-emerald-700">Available Now</div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
            {stats.available}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setAvailabilityFilter(availabilityFilter === 'checked_out' ? 'all' : 'checked_out')
          }
          className={`px-5 py-3.5 text-left transition-colors cursor-pointer ${
            availabilityFilter === 'checked_out' ? 'bg-amber-50/40' : 'hover:bg-slate-50/50'
          }`}
        >
          <div className="text-xs font-medium text-amber-700">Checked Out</div>
          <div className="flex items-baseline gap-2 mt-0.5">
            <span className="text-2xl font-bold text-amber-700 tabular-nums">
              {stats.checkedOut}
            </span>
            {canManage && stats.overdue > 0 && (
              <span className="text-xs font-medium text-rose-600 tabular-nums">
                {stats.overdue} overdue
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (stats.mine > 0) {
              setAvailabilityFilter(availabilityFilter === 'mine' ? 'all' : 'mine');
            }
          }}
          className={`px-5 py-3.5 text-left transition-colors ${
            stats.mine > 0 ? 'cursor-pointer hover:bg-slate-50/50' : 'cursor-default'
          } ${availabilityFilter === 'mine' ? 'bg-blue-50/50' : ''}`}
        >
          <div className="text-xs font-medium text-slate-500">
            {canManage ? 'Genres & Styles' : 'Checked Out to You'}
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums mt-0.5">
            {canManage ? distinctGenres.length : stats.mine}
          </div>
        </button>
      </div>

      {/* Search & Faceted Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Omni-Search */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder={
                canManage
                  ? 'Search title, composer, arranger, genre, difficulty, instrument, catalog ID, or student...'
                  : 'Search title, composer, arranger, genre, difficulty, instrument, or catalog ID...'
              }
              className="w-full pl-10 pr-9 py-2 rounded-lg border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Segmented Availability Filter */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0">
            <button
              type="button"
              onClick={() => setAvailabilityFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                availabilityFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setAvailabilityFilter('available')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                availabilityFilter === 'available'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Available
            </button>
            <button
              type="button"
              onClick={() => setAvailabilityFilter('checked_out')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                availabilityFilter === 'checked_out'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Checked Out
            </button>
            {stats.mine > 0 && (
              <button
                type="button"
                onClick={() => setAvailabilityFilter('mine')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  availabilityFilter === 'mine'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                My Music ({stats.mine})
              </button>
            )}
          </div>
        </div>

        {/* Facet Dropdowns */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 mr-1">
            <Filter className="w-3.5 h-3.5" />
            <span>Filter:</span>
          </div>

          <select
            value={genreFilter}
            onChange={e => setGenreFilter(e.target.value)}
            aria-label="Filter by genre or style"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Genres / Styles</option>
            {distinctGenres.map(g => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={difficultyFilter}
            onChange={e => setDifficultyFilter(e.target.value)}
            aria-label="Filter by difficulty"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Difficulties</option>
            {distinctDifficulties.map(d => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={ensembleFilter}
            onChange={e => setEnsembleFilter(e.target.value)}
            aria-label="Filter by solo or ensemble type"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Voicings / Ensembles</option>
            {distinctEnsembleTypes.map(t => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={instrumentFilter}
            onChange={e => setInstrumentFilter(e.target.value)}
            aria-label="Filter by instrument"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">All Instruments</option>
            {distinctInstruments.map(inst => (
              <option key={inst} value={inst}>
                {inst}
              </option>
            ))}
          </select>

          <div className="ml-auto flex items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset filters
              </button>
            )}

            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as any)}
              aria-label="Sort music library"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="title">Sort: Title A–Z</option>
              <option value="composer">Sort: Composer A–Z</option>
              <option value="difficulty">Sort: Difficulty</option>
              <option value="tag">Sort: Catalog ID</option>
              <option value="status">Sort: Availability</option>
            </select>
          </div>
        </div>
      </div>

      {/* Read-Only Guidance Note for Non-Admin Users */}
      {!canManage && musicPieces.length > 0 && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600">
          <span>
            Browse available solos, ensembles, and band pieces below. To check out or return music, contact an administrator or director.
          </span>
          <span className="text-slate-400 tabular-nums whitespace-nowrap shrink-0">
            Showing {filteredPieces.length} of {musicPieces.length}
          </span>
        </div>
      )}

      {/* Main Catalog Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {musicPieces.length === 0 ? (
          <div className="py-14 px-6 text-center max-w-md mx-auto">
            <Music className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <h2 className="text-base font-semibold text-slate-900">
              No sheet music in the library yet
            </h2>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              {canManage
                ? 'Start building your Music Library by cataloging solos, chamber ensembles, method books, and concert scores with composer, style, difficulty, and instrumentation.'
                : 'Your organization has not added any sheet music to the library catalog yet. Check back soon.'}
            </p>
            {canManage && (
              <button
                type="button"
                onClick={openCreateMusicModal}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Piece</span>
              </button>
            )}
          </div>
        ) : filteredPieces.length === 0 ? (
          <div className="py-12 px-6 text-center max-w-md mx-auto">
            <Search className="w-7 h-7 text-slate-300 mx-auto mb-2.5" />
            <h2 className="text-sm font-semibold text-slate-800">
              No matching music found
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Try broadening your search terms or clearing one of the active filters.
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="mt-3.5 px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Title &amp; Composer</th>
                  <th className="py-3 px-4">Style &amp; Difficulty</th>
                  <th className="py-3 px-4">Ensemble &amp; Instruments</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Availability</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredPieces.map(piece => {
                  const isMine = isOwnedByActiveUser(piece);
                  const availability = getAvailabilityText(piece, isMine, canManage);
                  const credits = formatMusicCredits(piece);
                  const overdue = isOverdue(piece);

                  return (
                    <tr
                      key={piece.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      {/* Title & Composer */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setDetailPiece(piece)}
                              className="font-semibold text-sm text-slate-900 hover:text-blue-600 text-left transition-colors cursor-pointer"
                            >
                              {piece.name}
                            </button>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {piece.assetTag}
                            </span>
                          </div>
                          {credits && (
                            <div className="text-xs text-slate-600 mt-0.5">{credits}</div>
                          )}
                          {piece.musicPublisher && (
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {piece.musicPublisher}
                              {piece.serialNumber ? ` · #${piece.serialNumber}` : ''}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Style & Difficulty */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="space-y-0.5">
                          <div className="text-slate-800 font-medium">
                            {piece.musicGenre || <span className="text-slate-400 font-normal">—</span>}
                          </div>
                          {piece.musicDifficulty && (
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {piece.musicDifficulty}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Ensemble & Instruments */}
                      <td className="py-3.5 px-4 align-top max-w-[260px]">
                        <div className="space-y-0.5">
                          {piece.musicEnsembleType && (
                            <div className="text-slate-800 font-medium">
                              {piece.musicEnsembleType}
                            </div>
                          )}
                          {piece.musicInstrumentation ? (
                            <div className="text-[11px] text-slate-600 leading-snug">
                              {piece.musicInstrumentation}
                            </div>
                          ) : (
                            !piece.musicEnsembleType && (
                              <span className="text-slate-400">—</span>
                            )
                          )}
                        </div>
                      </td>

                      {/* Location */}
                      <td className="py-3.5 px-4 align-top text-slate-600">
                        {piece.location ? (
                          <span>{piece.location}</span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      {/* Availability & Custody */}
                      <td className="py-3.5 px-4 align-top">
                        <div className={availability.className}>{availability.label}</div>

                        {canManage && piece.status === 'checked_out' && piece.checkedOutStudentName && (
                          <div className="mt-0.5 space-y-0.5">
                            {piece.checkedOutUserId ? (
                              <button
                                type="button"
                                onClick={() => onNavigateToUser(piece.checkedOutUserId!)}
                                className="text-blue-600 hover:text-blue-800 hover:underline font-medium text-left cursor-pointer"
                              >
                                {piece.checkedOutStudentName}
                              </button>
                            ) : (
                              <div className="text-slate-700 font-medium">
                                {piece.checkedOutStudentName}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {piece.checkedOutAt && `Out ${formatDate(piece.checkedOutAt)}`}
                              {piece.dueDate && (
                                <span className={overdue ? ' text-rose-600 font-medium' : ''}>
                                  {piece.checkedOutAt ? ' · ' : ''}
                                  Due {formatDate(piece.dueDate)}
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {!canManage && isMine && (
                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            {piece.checkedOutStudentName && `${piece.checkedOutStudentName}`}
                            {piece.dueDate &&
                              `${piece.checkedOutStudentName ? ' · ' : ''}Due ${formatDate(
                                piece.dueDate
                              )}`}
                          </div>
                        )}

                        {!canManage && !isMine && piece.status === 'checked_out' && piece.dueDate && (
                          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                            Due back {formatDate(piece.dueDate)}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailPiece(piece)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Details
                          </button>

                          {canManage && piece.status === 'available' && (
                            <button
                              type="button"
                              onClick={() => openCheckoutModal(piece)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              title="Check out sheet music to a student"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              <span>Check Out</span>
                            </button>
                          )}

                          {canManage && piece.status === 'checked_out' && (
                            <>
                              {(() => {
                                const acct = getAccountForPiece(piece);
                                const recipients = getAssetReminderRecipients(acct, piece.checkedOutStudentId);
                                const canRemind = Boolean(
                                  acct && (recipients.length > 0 || pushRemindersAvailable)
                                );
                                return (
                                  <button
                                    type="button"
                                    onClick={() => openReminderModal(piece)}
                                    disabled={!canRemind}
                                    className={`p-1.5 rounded-lg border transition-colors ${
                                      canRemind
                                        ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer'
                                        : 'border-slate-200 bg-slate-50 text-slate-300 cursor-not-allowed'
                                    }`}
                                    title={
                                      canRemind
                                        ? `Send return reminder to ${acct?.name}`
                                        : 'No email on file and push notifications are disabled'
                                    }
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                onClick={() => openCheckinModal(piece)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                title="Check sheet music back in"
                              >
                                <ArrowDownLeft className="w-3.5 h-3.5" />
                                <span>Check In</span>
                              </button>
                            </>
                          )}

                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openHistoryModal(piece)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                                title="Possession history"
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditMusicModal(piece)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                                title="Edit music details"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingPiece(piece)}
                                disabled={piece.status === 'checked_out'}
                                className={`p-1.5 rounded-lg transition-colors ${
                                  piece.status === 'checked_out'
                                    ? 'text-slate-300 cursor-not-allowed'
                                    : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer'
                                }`}
                                title={
                                  piece.status === 'checked_out'
                                    ? 'Check in before deleting'
                                    : 'Delete piece'
                                }
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ========================================= */}
      {/* PIECE DETAILS MODAL (ALL LOGGED-IN USERS) */}
      {/* ========================================= */}
      {detailPiece && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-100">
              <div className="min-w-0">
                <div className="text-xs font-mono text-slate-400">{detailPiece.assetTag}</div>
                <h2 className="text-lg font-bold text-slate-900 leading-snug mt-0.5">
                  {detailPiece.name}
                </h2>
                {formatMusicCredits(detailPiece) && (
                  <p className="text-sm text-slate-600 mt-0.5">
                    {formatMusicCredits(detailPiece)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailPiece(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Availability Row */}
              {(() => {
                const isMine = isOwnedByActiveUser(detailPiece);
                const avail = getAvailabilityText(detailPiece, isMine, canManage);
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <div className="text-xs text-slate-500">Status</div>
                      <div className={`text-sm mt-0.5 ${avail.className}`}>{avail.label}</div>
                    </div>
                    {detailPiece.location && (
                      <div className="text-right">
                        <div className="text-xs text-slate-500">Shelf / Filing Location</div>
                        <div className="text-sm font-medium text-slate-800 mt-0.5">
                          {detailPiece.location}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Metadata Grid */}
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3.5 text-xs">
                <div>
                  <dt className="text-slate-500">Composer</dt>
                  <dd className="text-slate-900 font-medium mt-0.5">
                    {detailPiece.composer || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Arranger</dt>
                  <dd className="text-slate-900 font-medium mt-0.5">
                    {detailPiece.arranger || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Genre / Style</dt>
                  <dd className="text-slate-900 font-medium mt-0.5">
                    {detailPiece.musicGenre || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Difficulty / Grade</dt>
                  <dd className="text-slate-900 font-medium mt-0.5 tabular-nums">
                    {detailPiece.musicDifficulty || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Solo / Ensemble</dt>
                  <dd className="text-slate-900 font-medium mt-0.5">
                    {detailPiece.musicEnsembleType || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Condition</dt>
                  <dd className="text-slate-900 font-medium mt-0.5">
                    {detailPiece.condition || 'Good'}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Instruments / Parts</dt>
                  <dd className="text-slate-900 font-medium mt-0.5 leading-relaxed">
                    {detailPiece.musicInstrumentation || '—'}
                  </dd>
                </div>
                {(detailPiece.musicPublisher || detailPiece.serialNumber) && (
                  <>
                    <div>
                      <dt className="text-slate-500">Publisher</dt>
                      <dd className="text-slate-900 font-medium mt-0.5">
                        {detailPiece.musicPublisher || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Catalog / Edition #</dt>
                      <dd className="text-slate-900 font-mono mt-0.5">
                        {detailPiece.serialNumber || '—'}
                      </dd>
                    </div>
                  </>
                )}
              </dl>

              {detailPiece.description && (
                <div className="pt-3 border-t border-slate-100">
                  <div className="text-xs text-slate-500 mb-1">Library Notes / Parts Included</div>
                  <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {detailPiece.description}
                  </p>
                </div>
              )}

              {/* Current Checkout Details (Admin or Own Checkout) */}
              {detailPiece.status === 'checked_out' &&
                (canManage || isOwnedByActiveUser(detailPiece)) && (
                  <div className="pt-3 border-t border-slate-100 text-xs space-y-1">
                    <div className="font-semibold text-slate-800">Current Checkout</div>
                    <div className="text-slate-600">
                      Assigned to{' '}
                      <span className="font-semibold text-slate-900">
                        {detailPiece.checkedOutStudentName || 'Student'}
                      </span>
                      {detailPiece.checkedOutAt && ` · Out ${formatDate(detailPiece.checkedOutAt)}`}
                      {detailPiece.dueDate && ` · Due ${formatDate(detailPiece.dueDate)}`}
                    </div>
                    {detailPiece.checkoutNotes && (
                      <div className="text-slate-500 italic">
                        &ldquo;{detailPiece.checkoutNotes}&rdquo;
                      </div>
                    )}
                  </div>
                )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                {canManage ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {detailPiece.status === 'available' && (
                      <button
                        type="button"
                        onClick={() => openCheckoutModal(detailPiece)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>Check Out</span>
                      </button>
                    )}
                    {detailPiece.status === 'checked_out' && (
                      <button
                        type="button"
                        onClick={() => openCheckinModal(detailPiece)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <ArrowDownLeft className="w-3.5 h-3.5" />
                        <span>Check In</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailPiece;
                        setDetailPiece(null);
                        openEditMusicModal(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailPiece;
                        setDetailPiece(null);
                        openHistoryModal(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History</span>
                    </button>
                  </div>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Ask an administrator to check out or return this piece.
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => setDetailPiece(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ADMIN: CREATE / EDIT MUSIC MODAL          */}
      {/* ========================================= */}
      {canManage && isEditorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {editingPiece ? 'Edit Music Catalog Entry' : 'Add Music to Library'}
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

            <form onSubmit={handleSaveMusic} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Catalog ID <span className="text-rose-500">*</span>
                    </label>
                    {(!editingPiece || isDuplicateTag) && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsTagManual(false);
                          setFormState(prev => ({ ...prev, assetTag: suggestedMusicTag }));
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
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
                      setIsTagManual(true);
                      setFormState({ ...formState, assetTag: e.target.value });
                    }}
                    placeholder={suggestedMusicTag}
                    className={`w-full px-3 py-2 rounded-lg border text-xs font-mono outline-none ${
                      isDuplicateTag
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500'
                        : 'border-slate-200 focus:border-blue-500'
                    }`}
                  />
                  {isDuplicateTag ? (
                    <div className="mt-1 text-[10px] text-rose-600 font-medium">
                      ID already in use.
                    </div>
                  ) : (
                    !editingPiece && (
                      <div className="mt-1 text-[10px] text-slate-400">
                        {isTagManual ? 'Custom ID (unique)' : 'Auto-suggested unique ID'}
                      </div>
                    )
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={formState.name}
                    onChange={e => setFormState({ ...formState, name: e.target.value })}
                    placeholder="e.g., First Suite in E-Flat for Military Band"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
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
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Genre / Style
                  </label>
                  <input
                    type="text"
                    list="music-lib-genres"
                    maxLength={80}
                    value={formState.musicGenre}
                    onChange={e => setFormState({ ...formState, musicGenre: e.target.value })}
                    placeholder="e.g., Concert Band, Jazz"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                  <datalist id="music-lib-genres">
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
                    list="music-lib-difficulties"
                    maxLength={60}
                    value={formState.musicDifficulty}
                    onChange={e =>
                      setFormState({ ...formState, musicDifficulty: e.target.value })
                    }
                    placeholder="e.g., Grade 3 (Medium)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                  <datalist id="music-lib-difficulties">
                    {MUSIC_DIFFICULTIES.map(d => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Solo / Ensemble Type
                  </label>
                  <input
                    type="text"
                    list="music-lib-ensembles"
                    maxLength={80}
                    value={formState.musicEnsembleType}
                    onChange={e =>
                      setFormState({ ...formState, musicEnsembleType: e.target.value })
                    }
                    placeholder="e.g., Solo, Brass Quintet, Band"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                  <datalist id="music-lib-ensembles">
                    {MUSIC_ENSEMBLE_TYPES.map(t => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Instruments / Parts (comma-separated for solo or ensemble)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={formState.musicInstrumentation}
                  onChange={e =>
                    setFormState({ ...formState, musicInstrumentation: e.target.value })
                  }
                  placeholder="e.g., Flute, Piano or Trumpet, French Horn, Trombone, Tuba"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                />
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span className="text-[11px] text-slate-400 mr-0.5">Quick add:</span>
                  {COMMON_INSTRUMENTS.slice(0, 12).map(inst => (
                    <button
                      key={inst}
                      type="button"
                      onClick={() => appendInstrumentToken(inst)}
                      className="px-2 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 text-[11px] text-slate-600 transition-colors cursor-pointer"
                    >
                      + {inst}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Publisher
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={formState.musicPublisher}
                    onChange={e => setFormState({ ...formState, musicPublisher: e.target.value })}
                    placeholder="e.g., Boosey & Hawkes, Hal Leonard"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catalog / Edition #
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={formState.serialNumber}
                    onChange={e => setFormState({ ...formState, serialNumber: e.target.value })}
                    placeholder="Optional publisher catalog # or copy #"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-mono focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Filing / Storage Location
                  </label>
                  <input
                    type="text"
                    list="music-lib-locations"
                    maxLength={120}
                    value={formState.location}
                    onChange={e => setFormState({ ...formState, location: e.target.value })}
                    placeholder="e.g., Cabinet A, Folder 12"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                  <datalist id="music-lib-locations">
                    {distinctLocations.map(loc => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Condition
                  </label>
                  <select
                    value={formState.condition}
                    onChange={e => setFormState({ ...formState, condition: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white focus:border-blue-500 outline-none"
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
                    Status
                  </label>
                  {editingPiece?.status === 'checked_out' ? (
                    <div className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-xs font-medium">
                      Checked Out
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
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white focus:border-blue-500 outline-none"
                    >
                      <option value="available">Available</option>
                      <option value="maintenance">In Repair / Missing Parts</option>
                      <option value="retired">Archived</option>
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Library Notes / Parts Included
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={formState.description}
                  onChange={e => setFormState({ ...formState, description: e.target.value })}
                  placeholder="Optional notes on score count, piano accompaniment, missing parts, or performance duration..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isDuplicateTag}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {isSaving ? 'Saving...' : editingPiece ? 'Save Changes' : 'Add to Library'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ADMIN: CHECK OUT MUSIC MODAL              */}
      {/* ========================================= */}
      {canManage && checkoutPiece && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-blue-600" />
                <h2 className="text-base font-bold text-slate-900">Check Out Music</h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPiece(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCheckout} className="p-5 space-y-4">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div className="font-bold text-slate-900">
                  {checkoutPiece.name}{' '}
                  <span className="font-mono font-normal text-slate-500">
                    ({checkoutPiece.assetTag})
                  </span>
                </div>
                {formatMusicCredits(checkoutPiece) && (
                  <div className="text-slate-600 mt-0.5">{formatMusicCredits(checkoutPiece)}</div>
                )}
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
                    placeholder="Search students by name, parent, section, or grad year..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>

                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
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
                            <div className="truncate">{st.name}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {st.parentName}
                              {st.section ? ` · ${st.section}` : ''}
                              {st.graduationYear ? ` · Class of ${st.graduationYear}` : ''}
                            </div>
                          </div>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Due Date
                  </label>
                  <input
                    type="date"
                    value={checkoutDueDate}
                    onChange={e => setCheckoutDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Condition at Checkout
                  </label>
                  <select
                    value={checkoutCondition}
                    onChange={e => setCheckoutCondition(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white focus:border-blue-500 outline-none"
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
                  placeholder="Optional notes (e.g., Solo + Piano accompaniment included)..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCheckoutPiece(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !selectedStudentId}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {isSaving ? 'Checking Out...' : 'Confirm Check Out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ADMIN: CHECK IN MUSIC MODAL               */}
      {/* ========================================= */}
      {canManage && checkinPiece && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">Check In Music</h2>
              </div>
              <button
                type="button"
                onClick={() => setCheckinPiece(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCheckin} className="p-5 space-y-4">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div className="font-bold text-slate-900">
                  {checkinPiece.name}{' '}
                  <span className="font-mono font-normal text-slate-500">
                    ({checkinPiece.assetTag})
                  </span>
                </div>
                {checkinPiece.checkedOutStudentName && (
                  <div className="text-slate-600 mt-0.5">
                    Returning from {checkinPiece.checkedOutStudentName}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Return Condition
                  </label>
                  <select
                    value={checkinCondition}
                    onChange={e => setCheckinCondition(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white focus:border-blue-500 outline-none"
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
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs bg-white focus:border-blue-500 outline-none"
                  >
                    <option value="available">Available</option>
                    <option value="maintenance">Missing Parts / Repair</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Return Filing Location
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={checkinLocation}
                  onChange={e => setCheckinLocation(e.target.value)}
                  placeholder="e.g., Cabinet A, Folder 12"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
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
                  placeholder="Optional inspection notes (all parts verified, markings erased, etc.)..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCheckinPiece(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {isSaving ? 'Checking In...' : 'Confirm Check In'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ADMIN: POSSESSION HISTORY MODAL           */}
      {/* ========================================= */}
      {canManage && historyPiece && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {historyPiece.name}
                </h2>
                <div className="text-xs text-slate-500 font-mono">{historyPiece.assetTag}</div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPiece(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 flex items-center gap-1 border-b border-slate-100">
              <button
                type="button"
                onClick={() => setHistoryTab('possessions')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  historyTab === 'possessions'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Student History ({historyPossessions.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('activity')}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                  historyTab === 'activity'
                    ? 'border-blue-600 text-blue-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Full Log ({historyEntries.length})
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1">
              {historyLoading ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Loading custody history...
                </div>
              ) : historyTab === 'possessions' ? (
                historyPossessions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    This piece has not been checked out to any students yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {historyPossessions.map((rec, idx) => (
                      <div key={idx} className="py-3 first:pt-0 last:pb-0 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                            <UserIcon className="w-3.5 h-3.5 text-slate-400" />
                            <span>{rec.studentName}</span>
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            {rec.checkedInAt
                              ? formatPossessionDuration(rec.checkedOutAt, rec.checkedInAt)
                              : 'Currently Checked Out'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums flex items-center gap-1.5">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>
                            {formatDate(rec.checkedOutAt)} —{' '}
                            {rec.checkedInAt ? formatDate(rec.checkedInAt) : 'Present'}
                          </span>
                        </div>
                        {rec.checkoutNotes && (
                          <div className="text-[11px] text-slate-500 italic">
                            Out: &ldquo;{rec.checkoutNotes}&rdquo;
                          </div>
                        )}
                        {rec.checkinNotes && (
                          <div className="text-[11px] text-slate-500 italic">
                            In: &ldquo;{rec.checkinNotes}&rdquo;
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : historyEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No activity logged yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {historyEntries.map(entry => (
                    <div key={entry.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 capitalize">
                          {entry.action.replace(/_/g, ' ')}
                          {entry.studentName ? ` · ${entry.studentName}` : ''}
                        </span>
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {formatDateTime(entry.timestamp)}
                        </span>
                      </div>
                      {entry.notes && <div className="text-slate-600">{entry.notes}</div>}
                      <div className="text-[11px] text-slate-400">
                        By {entry.actorName || 'Admin'}
                        {entry.location ? ` · ${entry.location}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ADMIN: SEND RETURN REMINDER MODAL         */}
      {/* ========================================= */}
      {canManage && reminderPiece && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-bold text-slate-900">Send Return Reminder</h2>
              </div>
              <button
                type="button"
                onClick={() => setReminderPiece(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendReminder} className="p-5 space-y-3.5">
              <div className="text-xs text-slate-600">
                To: <span className="font-semibold text-slate-900">{reminderToName}</span>
                {reminderToEmail ? (
                  <>
                    {' '}(<span className="font-mono">{reminderToEmail}</span>)
                  </>
                ) : (
                  <span className="text-amber-700 font-medium"> (No email on file)</span>
                )}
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
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Message</label>
                <textarea
                  rows={7}
                  required
                  value={reminderMessage}
                  onChange={e => setReminderMessage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:border-blue-500 outline-none font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setReminderPiece(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSendingReminder}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSendingReminder ? 'Sending...' : 'Send Reminder'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================= */}
      {/* ADMIN: DELETE CONFIRMATION MODAL          */}
      {/* ========================================= */}
      {canManage && deletingPiece && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-bold text-slate-900">Delete Music Entry</h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Permanently remove{' '}
                  <span className="font-semibold text-slate-900">{deletingPiece.name}</span> (
                  <span className="font-mono">{deletingPiece.assetTag}</span>) and its custody
                  history from the Music Library?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeletingPiece(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isSaving}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {isSaving ? 'Deleting...' : 'Delete Entry'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
