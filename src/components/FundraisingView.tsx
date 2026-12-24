import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Calendar as CalendarIcon,
  ExternalLink,
  Copy,
  Check,
  Edit2,
  Trash2,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  X,
  ArrowUpRight,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DocumentItem,
  Fundraiser,
  FundraiserStatus,
  SiteSettings,
  User,
} from '../types/ledger';
import { DocumentAttachmentPicker, DocumentAttachmentsList } from './DocumentAttachments';
import {
  apiCreateFundraiser,
  apiUpdateFundraiser,
  apiUpdateFundraiserProgress,
  apiDeleteFundraiser,
  FundraiserMutationPayload,
} from '../services/api';
import {
  canManageFundraising,
  canManageDocuments,
  canManageFundraiserAttachments,
} from '../utils/permissions';
import { formatLocalDateKey, parseLocalDateStr } from '../utils/calendarCategories';

interface FundraisingViewProps {
  siteSettings: SiteSettings;
  activeUser: User;
  fundraisers: Fundraiser[];
  loading?: boolean;
  onFundraisersChanged: () => Promise<void>;
  onCalendarSyncNeeded: () => Promise<void>;
  onOpenCalendarEvent?: (eventId: string) => void;
  documents?: DocumentItem[];
  onDocumentsChanged?: () => Promise<void> | void;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const FUNDRAISER_CATEGORIES = [
  'General',
  'Equipment & Instruments',
  'Travel & Trips',
  'Uniforms & Gear',
  'Scholarships',
  'Events & Competitions',
  'Program Operations',
];

type StatusFilter = 'all' | 'active' | 'upcoming' | 'completed' | 'archived';
type SortOption = 'due_asc' | 'progress_desc' | 'goal_desc' | 'updated_desc';

function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

function formatCompactCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasCents = Math.abs(safe % 1) >= 0.005;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(safe);
}

function getSafeExternalUrl(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getHostnameLabel(safeUrl: string): string {
  try {
    const u = new URL(safeUrl);
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return 'fundraising site';
  }
}

function formatDateLabel(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const d = parseLocalDateStr(dateStr);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

function formatTimestampShort(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function getDueCountdown(
  dueDate?: string | null,
  status?: FundraiserStatus
): { text: string; toneClass: string } | null {
  if (!dueDate) return null;
  if (status === 'completed' || status === 'archived') {
    return { text: `Ended ${formatDateLabel(dueDate)}`, toneClass: 'text-slate-500' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = parseLocalDateStr(dueDate);
  due.setHours(0, 0, 0, 0);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return {
      text: `Past due by ${abs} ${abs === 1 ? 'day' : 'days'}`,
      toneClass: 'text-rose-700 font-semibold',
    };
  }
  if (diffDays === 0) {
    return { text: 'Due today', toneClass: 'text-amber-700 font-semibold' };
  }
  if (diffDays <= 7) {
    return {
      text: `${diffDays} ${diffDays === 1 ? 'day' : 'days'} remaining`,
      toneClass: 'text-amber-700 font-semibold',
    };
  }
  return {
    text: `${diffDays} days remaining`,
    toneClass: 'text-slate-500',
  };
}

function getStatusMeta(status: FundraiserStatus): { label: string; textClass: string } {
  switch (status) {
    case 'active':
      return { label: 'Active', textClass: 'text-emerald-700 font-semibold' };
    case 'upcoming':
      return { label: 'Upcoming', textClass: 'text-blue-700 font-semibold' };
    case 'completed':
      return { label: 'Completed', textClass: 'text-slate-700 font-semibold' };
    case 'archived':
      return { label: 'Archived', textClass: 'text-slate-500 font-medium' };
    default:
      return { label: 'Active', textClass: 'text-emerald-700 font-semibold' };
  }
}

function resolveClientFundraiserStatus(
  status: FundraiserStatus,
  startDate?: string | null,
  dueDate?: string | null,
  todayKey: string = formatLocalDateKey(new Date())
): FundraiserStatus {
  if (status === 'archived') return 'archived';
  if (!startDate && !dueDate) return status;
  if (startDate && todayKey < startDate) return 'upcoming';
  if (dueDate && todayKey > dueDate) return 'completed';
  return 'active';
}

interface FundraiserFormState {
  title: string;
  description: string;
  category: string;
  goalAmount: string;
  raisedAmount: string;
  startDate: string;
  dueDate: string;
  status: FundraiserStatus;
  fundraisingUrl: string;
  fundraisingUrlLabel: string;
  organizerName: string;
  syncStartToCalendar: boolean;
  syncToCalendar: boolean;
  attachmentIds: string[];
}

function createEmptyFormState(defaultOrganizer?: string | null): FundraiserFormState {
  return {
    title: '',
    description: '',
    category: 'General',
    goalAmount: '',
    raisedAmount: '0',
    startDate: '',
    dueDate: '',
    status: 'active',
    fundraisingUrl: '',
    fundraisingUrlLabel: '',
    organizerName: defaultOrganizer || '',
    syncStartToCalendar: true,
    syncToCalendar: true,
    attachmentIds: [],
  };
}

export const FundraisingView: React.FC<FundraisingViewProps> = ({
  siteSettings,
  activeUser,
  fundraisers,
  loading = false,
  onFundraisersChanged,
  onCalendarSyncNeeded,
  onOpenCalendarEvent,
  documents = [],
  onDocumentsChanged,
  onShowToast,
}) => {
  const isAdmin = canManageFundraising(activeUser);
  const canAttachDocuments = canManageFundraiserAttachments(activeUser);
  const canUploadDocuments = canManageDocuments(activeUser);
  const calendarEnabled = siteSettings.calendarEnabled !== false;

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('due_asc');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create / Edit modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingFundraiser, setEditingFundraiser] = useState<Fundraiser | null>(null);
  const [formState, setFormState] = useState<FundraiserFormState>(() =>
    createEmptyFormState(activeUser.activeLoginName || activeUser.name)
  );
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Quick Progress modal state
  const [progressTarget, setProgressTarget] = useState<Fundraiser | null>(null);
  const [progressMode, setProgressMode] = useState<'add' | 'set'>('add');
  const [progressAmount, setProgressAmount] = useState('');
  const [progressNote, setProgressNote] = useState('');
  const [progressMarkCompleted, setProgressMarkCompleted] = useState(false);
  const [savingProgress, setSavingProgress] = useState(false);
  const [progressError, setProgressError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<Fundraiser | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Normalize status against local browser date so auto-status is always exact
  const normalizedFundraisers = useMemo(() => {
    const todayKey = formatLocalDateKey(new Date());
    return fundraisers.map(f => ({
      ...f,
      status: resolveClientFundraiserStatus(f.status, f.startDate, f.dueDate, todayKey),
    }));
  }, [fundraisers]);

  // Non-admin users do not see archived campaigns
  const visibleBaseFundraisers = useMemo(() => {
    if (isAdmin) return normalizedFundraisers;
    return normalizedFundraisers.filter(f => f.status !== 'archived');
  }, [normalizedFundraisers, isAdmin]);

  // Summary metrics across non-archived fundraisers
  const summaryStats = useMemo(() => {
    const activePool = visibleBaseFundraisers.filter(f => f.status !== 'archived');
    const totalRaised = activePool.reduce((sum, f) => sum + Number(f.raisedAmount || 0), 0);
    const totalGoal = activePool.reduce((sum, f) => sum + Number(f.goalAmount || 0), 0);
    const overallPct = totalGoal > 0 ? (totalRaised / totalGoal) * 100 : 0;
    const activeCount = activePool.filter(f => f.status === 'active').length;
    const upcomingCount = activePool.filter(f => f.status === 'upcoming').length;
    const goalsReachedCount = activePool.filter(
      f => f.status === 'completed' || (f.goalAmount > 0 && f.raisedAmount >= f.goalAmount)
    ).length;

    const todayKey = new Date().toISOString().slice(0, 10);
    const nextDueCampaign = activePool
      .filter(f => (f.status === 'active' || f.status === 'upcoming') && f.dueDate && f.dueDate >= todayKey)
      .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0] || null;

    return {
      totalRaised,
      totalGoal,
      overallPct,
      activeCount,
      upcomingCount,
      goalsReachedCount,
      totalCampaigns: activePool.length,
      nextDueCampaign,
    };
  }, [visibleBaseFundraisers]);

  const filterCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: 0,
      active: 0,
      upcoming: 0,
      completed: 0,
      archived: 0,
    };
    for (const f of visibleBaseFundraisers) {
      if (f.status !== 'archived') {
        counts.all++;
      }
      if (f.status in counts) {
        counts[f.status]++;
      }
    }
    return counts;
  }, [visibleBaseFundraisers]);

  const filteredFundraisers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleBaseFundraisers.filter(f => {
      if (statusFilter === 'all') {
        if (f.status === 'archived') return false;
      } else if (f.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q) ||
        (f.category || '').toLowerCase().includes(q) ||
        (f.organizerName || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'due_asc') {
        const aHasDue = Boolean(a.dueDate);
        const bHasDue = Boolean(b.dueDate);
        if (aHasDue && bHasDue) return String(a.dueDate).localeCompare(String(b.dueDate));
        if (aHasDue) return -1;
        if (bHasDue) return 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      }
      if (sortBy === 'progress_desc') {
        const aPct = a.goalAmount > 0 ? a.raisedAmount / a.goalAmount : 0;
        const bPct = b.goalAmount > 0 ? b.raisedAmount / b.goalAmount : 0;
        return bPct - aPct;
      }
      if (sortBy === 'goal_desc') {
        return b.goalAmount - a.goalAmount;
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [visibleBaseFundraisers, statusFilter, searchQuery, sortBy]);

  const openCreateModal = () => {
    setEditingFundraiser(null);
    setFormState(createEmptyFormState(activeUser.activeLoginName || activeUser.name));
    setFormError(null);
    setFormModalOpen(true);
  };

  const openEditModal = (fundraiser: Fundraiser) => {
    setEditingFundraiser(fundraiser);
    setFormState({
      title: fundraiser.title,
      description: fundraiser.description || '',
      category: fundraiser.category || 'General',
      goalAmount: String(fundraiser.goalAmount ?? ''),
      raisedAmount: String(fundraiser.raisedAmount ?? 0),
      startDate: fundraiser.startDate || '',
      dueDate: fundraiser.dueDate || '',
      status: fundraiser.status,
      fundraisingUrl: fundraiser.fundraisingUrl || '',
      fundraisingUrlLabel: fundraiser.fundraisingUrlLabel || '',
      organizerName: fundraiser.organizerName || '',
      syncStartToCalendar: fundraiser.syncStartToCalendar ?? Boolean(fundraiser.startDate),
      syncToCalendar: fundraiser.syncToCalendar,
      attachmentIds: (fundraiser.attachments || []).map(a => a.id),
    });
    setFormError(null);
    setFormModalOpen(true);
  };

  const openProgressModal = (fundraiser: Fundraiser) => {
    setProgressTarget(fundraiser);
    setProgressMode('add');
    setProgressAmount('');
    setProgressNote('');
    setProgressMarkCompleted(false);
    setProgressError(null);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = formState.title.trim();
    if (!title) {
      setFormError('Please enter a fundraiser title.');
      return;
    }

    const goal = Number(formState.goalAmount);
    if (!Number.isFinite(goal) || goal <= 0) {
      setFormError('Please enter a positive fundraising goal amount.');
      return;
    }

    const raised = formState.raisedAmount.trim() === '' ? 0 : Number(formState.raisedAmount);
    if (!Number.isFinite(raised) || raised < 0) {
      setFormError('Amount raised must be $0.00 or greater.');
      return;
    }

    if (formState.startDate && formState.dueDate && formState.dueDate < formState.startDate) {
      setFormError('End / due date cannot be earlier than the start date.');
      return;
    }

    const effectiveFormStatus = resolveClientFundraiserStatus(
      formState.status,
      formState.startDate || null,
      formState.dueDate || null
    );

    const payload: FundraiserMutationPayload = {
      title,
      description: formState.description.trim(),
      category: formState.category || 'General',
      goalAmount: goal,
      raisedAmount: raised,
      startDate: formState.startDate || null,
      dueDate: formState.dueDate || null,
      status: effectiveFormStatus,
      fundraisingUrl: formState.fundraisingUrl.trim() || null,
      fundraisingUrlLabel: formState.fundraisingUrlLabel.trim() || null,
      organizerName: formState.organizerName.trim() || null,
      syncStartToCalendar: Boolean(formState.startDate && formState.syncStartToCalendar),
      syncToCalendar: Boolean(formState.dueDate && formState.syncToCalendar),
      attachmentIds: formState.attachmentIds,
    };

    setSavingForm(true);
    try {
      if (editingFundraiser) {
        await apiUpdateFundraiser(editingFundraiser.id, payload);
        onShowToast(`Updated "${title}".`, 'success');
      } else {
        await apiCreateFundraiser(payload);
        onShowToast(`Created fundraiser "${title}".`, 'success');
      }
      setFormModalOpen(false);
      await Promise.all([
        onFundraisersChanged(),
        onCalendarSyncNeeded(),
        Promise.resolve(onDocumentsChanged?.()),
      ]);
    } catch (err: any) {
      setFormError(err.message || 'Could not save fundraiser.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleSaveProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressTarget) return;
    setProgressError(null);

    const parsed = Number(progressAmount);
    if (!Number.isFinite(parsed)) {
      setProgressError('Please enter a valid dollar amount.');
      return;
    }
    if (progressMode === 'set' && parsed < 0) {
      setProgressError('Total raised cannot be negative.');
      return;
    }
    if (progressMode === 'add' && Math.abs(parsed) < 0.005) {
      setProgressError('Please enter a non-zero adjustment amount.');
      return;
    }

    setSavingProgress(true);
    try {
      await apiUpdateFundraiserProgress(progressTarget.id, {
        mode: progressMode,
        amount: parsed,
        note: progressNote.trim() || undefined,
        markCompleted: progressMarkCompleted,
      });
      onShowToast(`Updated progress for "${progressTarget.title}".`, 'success');
      setProgressTarget(null);
      await Promise.all([onFundraisersChanged(), onCalendarSyncNeeded()]);
    } catch (err: any) {
      setProgressError(err.message || 'Could not update progress.');
    } finally {
      setSavingProgress(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const deletedTitle = deleteTarget.title;
      await apiDeleteFundraiser(deleteTarget.id);
      setDeleteTarget(null);
      onShowToast(`Deleted "${deletedTitle}".`, 'info');
      await Promise.all([
        onFundraisersChanged(),
        onCalendarSyncNeeded(),
        Promise.resolve(onDocumentsChanged?.()),
      ]);
    } catch (err: any) {
      onShowToast(err.message || 'Failed to delete fundraiser.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyUrl = async (id: string, safeUrl: string) => {
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopiedId(id);
      onShowToast('Fundraising link copied to clipboard.', 'info');
      setTimeout(() => {
        setCopiedId(prev => (prev === id ? null : prev));
      }, 2000);
    } catch {
      onShowToast('Unable to copy link to clipboard.', 'error');
    }
  };

  const toggleHistory = (id: string) => {
    setExpandedHistoryIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Projected progress preview inside Update Progress modal
  const projectedProgress = useMemo(() => {
    if (!progressTarget) return null;
    const raw = Number(progressAmount);
    const valid = progressAmount.trim() !== '' && Number.isFinite(raw);
    const current = Number(progressTarget.raisedAmount || 0);
    const goal = Number(progressTarget.goalAmount || 0);
    const next = !valid
      ? current
      : progressMode === 'set'
      ? Math.max(0, raw)
      : Math.max(0, current + raw);
    const delta = next - current;
    const pct = goal > 0 ? (next / goal) * 100 : 0;
    return { current, next, delta, goal, pct, valid };
  }, [progressTarget, progressMode, progressAmount]);

  const statusTabs: { id: StatusFilter; label: string }[] = [
    { id: 'all', label: `All (${filterCounts.all})` },
    { id: 'active', label: `Active (${filterCounts.active})` },
    { id: 'upcoming', label: `Upcoming (${filterCounts.upcoming})` },
    { id: 'completed', label: `Completed (${filterCounts.completed})` },
    ...(isAdmin ? [{ id: 'archived' as StatusFilter, label: `Archived (${filterCounts.archived})` }] : []),
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance">
            Fundraising Dashboard
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Track active campaigns, progress toward program goals, key deadlines, and direct fundraising links.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>New Fundraiser</span>
          </button>
        )}
      </div>

      {/* KPI Summary Strip (Single Elevation, Flat Hairline Dividers, Tabular Numerals) */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Total Raised</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {formatCompactCurrency(summaryStats.totalRaised)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summaryStats.totalGoal > 0
              ? `${summaryStats.overallPct.toFixed(1)}% of combined goal`
              : 'No active goals yet'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Combined Goal</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {formatCompactCurrency(summaryStats.totalGoal)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summaryStats.totalGoal > summaryStats.totalRaised
              ? `${formatCompactCurrency(summaryStats.totalGoal - summaryStats.totalRaised)} remaining`
              : summaryStats.totalGoal > 0
              ? 'Overall goal surpassed'
              : 'Add a fundraiser to set a goal'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Active Campaigns</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {summaryStats.activeCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate">
            {summaryStats.nextDueCampaign
              ? `Next due ${formatDateLabel(summaryStats.nextDueCampaign.dueDate)}`
              : summaryStats.upcomingCount > 0
              ? `${summaryStats.upcomingCount} upcoming`
              : 'No upcoming deadlines'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-slate-500">Goals Reached</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
            {summaryStats.goalsReachedCount}
            <span className="text-sm font-medium text-slate-400">
              {' '}
              / {summaryStats.totalCampaigns}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Campaigns at 100% or completed
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter fundraisers by status"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full"
        >
          {statusTabs.map(tab => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search campaigns..."
              aria-label="Search fundraisers"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
          </div>

          <div className="relative">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              aria-label="Sort fundraisers"
              className="w-full sm:w-auto pl-8 pr-8 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 cursor-pointer"
            >
              <option value="due_asc">Due Date (Soonest)</option>
              <option value="progress_desc">Highest Progress</option>
              <option value="goal_desc">Largest Goal</option>
              <option value="updated_desc">Recently Updated</option>
            </select>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && fundraisers.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {[0, 1].map(idx => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 animate-pulse"
            >
              <div className="h-3 w-40 bg-slate-200 rounded" />
              <div className="h-5 w-2/3 bg-slate-200 rounded" />
              <div className="h-4 w-full bg-slate-100 rounded" />
              <div className="h-2.5 w-full bg-slate-200 rounded-full" />
              <div className="h-9 w-44 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : visibleBaseFundraisers.length === 0 ? (
        /* Empty State */
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-3">
            <TrendingUp className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">No fundraisers yet</h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            {isAdmin
              ? 'Launch your first fundraiser to track goals, share external donation links, and automatically add deadlines to the Events Calendar.'
              : 'When program administrators launch fundraising campaigns, goals, deadlines, and contribution links will appear here.'}
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Fundraiser</span>
            </button>
          )}
        </div>
      ) : filteredFundraisers.length === 0 ? (
        /* Filtered Empty State */
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-slate-800">No fundraisers match the current filter.</p>
          <p className="text-xs text-slate-500 mt-1">
            Try clearing your search query or switching status tabs.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setSearchQuery('');
            }}
            className="mt-4 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        /* Campaign Cards Grid */
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {filteredFundraisers.map(fundraiser => {
            const goal = Number(fundraiser.goalAmount || 0);
            const raised = Number(fundraiser.raisedAmount || 0);
            const rawPct = goal > 0 ? (raised / goal) * 100 : 0;
            const barWidthPct = Math.min(100, Math.max(0, rawPct));
            const remaining = Math.max(0, goal - raised);
            const exceededBy = Math.max(0, raised - goal);
            const statusMeta = getStatusMeta(fundraiser.status);
            const countdown = getDueCountdown(fundraiser.dueDate, fundraiser.status);
            const safeUrl = getSafeExternalUrl(fundraiser.fundraisingUrl);
            const historyExpanded = Boolean(expandedHistoryIds[fundraiser.id]);
            const hasStartCalLink = Boolean(
              calendarEnabled && fundraiser.startCalendarEventId && onOpenCalendarEvent
            );
            const hasEndCalLink = Boolean(
              calendarEnabled && fundraiser.calendarEventId && onOpenCalendarEvent
            );

            const barColorClass =
              rawPct >= 100 || fundraiser.status === 'completed'
                ? 'bg-emerald-600'
                : fundraiser.status === 'upcoming'
                ? 'bg-blue-500'
                : 'bg-blue-600';

            return (
              <article
                key={fundraiser.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  {/* Quiet 1-line Unboxed Metadata Kicker */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        <span className={statusMeta.textClass}>{statusMeta.label}</span>
                        <span aria-hidden="true">·</span>
                        <span>{fundraiser.category || 'General'}</span>
                        {fundraiser.organizerName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">Coordinator: {fundraiser.organizerName}</span>
                          </>
                        )}
                      </div>

                      <h2 className="text-lg font-bold text-slate-900 mt-1 leading-snug text-balance">
                        {fundraiser.title}
                      </h2>
                    </div>

                    {isAdmin && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(fundraiser)}
                          title="Edit fundraiser"
                          aria-label={`Edit ${fundraiser.title}`}
                          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(fundraiser)}
                          title="Delete fundraiser"
                          aria-label={`Delete ${fundraiser.title}`}
                          className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Description */}
                  {fundraiser.description && (
                    <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                      {fundraiser.description}
                    </p>
                  )}

                  {/* Progress Readout & Bar */}
                  <div className="pt-1 space-y-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-2xl font-bold text-slate-900 tabular-nums">
                          {formatCompactCurrency(raised)}
                        </span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          of {formatCompactCurrency(goal)} goal
                        </span>
                      </div>
                      <span
                        className={`text-sm font-bold tabular-nums shrink-0 ${
                          rawPct >= 100 ? 'text-emerald-700' : 'text-slate-800'
                        }`}
                      >
                        {rawPct.toFixed(1)}%
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-valuenow={Math.round(rawPct)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${fundraiser.title} fundraising progress`}
                      className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                        style={{ width: `${barWidthPct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                      <span>
                        {exceededBy > 0
                          ? `Goal reached (+${formatCompactCurrency(exceededBy)} over goal)`
                          : remaining === 0 && goal > 0
                          ? 'Goal reached'
                          : `${formatCompactCurrency(remaining)} to go`}
                      </span>
                      <span>Updated {formatTimestampShort(fundraiser.updatedAt)}</span>
                    </div>
                  </div>

                  {/* Schedule & Calendar Integration Metadata */}
                  {(fundraiser.startDate || fundraiser.dueDate) && (
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-slate-600">
                        <CalendarIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {fundraiser.startDate && (
                          <span>Starts {formatDateLabel(fundraiser.startDate)}</span>
                        )}
                        {fundraiser.startDate && fundraiser.dueDate && (
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                        )}
                        {fundraiser.dueDate && (
                          <span className="font-medium text-slate-800">
                            Ends {formatDateLabel(fundraiser.dueDate)}
                          </span>
                        )}
                        {countdown && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className={countdown.toneClass}>{countdown.text}</span>
                          </>
                        )}
                      </div>

                      {(hasStartCalLink || hasEndCalLink) && (
                        <div className="flex items-center gap-2 shrink-0">
                          {hasStartCalLink && hasEndCalLink ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenCalendarEvent?.(fundraiser.startCalendarEventId!)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <span>Start on Calendar</span>
                                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                              </button>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenCalendarEvent?.(fundraiser.calendarEventId!)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <span>End on Calendar</span>
                                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                              </button>
                            </>
                          ) : hasEndCalLink ? (
                            <button
                              type="button"
                              onClick={() => onOpenCalendarEvent?.(fundraiser.calendarEventId!)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>View on Calendar</span>
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenCalendarEvent?.(fundraiser.startCalendarEventId!)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span>Start on Calendar</span>
                              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Progress History Accordion */}
                  {fundraiser.updates && fundraiser.updates.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => toggleHistory(fundraiser.id)}
                        className="w-full flex items-center justify-between py-1 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Progress History ({fundraiser.updates.length})
                          </span>
                        </span>
                        {historyExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </button>

                      {historyExpanded && (
                        <ul className="mt-2 divide-y divide-slate-100 text-xs">
                          {fundraiser.updates.slice(0, 6).map(upd => {
                            const isPositive = upd.deltaAmount >= 0;
                            return (
                              <li key={upd.id} className="py-2 flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="text-slate-700">
                                    {upd.note ? upd.note : 'Progress updated'}
                                  </div>
                                  <div className="text-[11px] text-slate-400 mt-0.5">
                                    {upd.actorName} · {formatTimestampShort(upd.createdAt)}
                                  </div>
                                </div>
                                <div className="text-right shrink-0 tabular-nums">
                                  <div
                                    className={`font-semibold ${
                                      isPositive ? 'text-emerald-700' : 'text-rose-700'
                                    }`}
                                  >
                                    {isPositive ? '+' : '-'}
                                    {formatCurrency(Math.abs(upd.deltaAmount))}
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    Total {formatCompactCurrency(upd.newAmount)}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Attached Documents & Images */}
                  <DocumentAttachmentsList
                    entityType="fundraiser"
                    entityId={fundraiser.id}
                    attachments={fundraiser.attachments || []}
                    libraryDocuments={documents}
                    canManage={canAttachDocuments}
                    canUpload={canUploadDocuments}
                    compact
                    onAttachmentsUpdated={() => {
                      void onFundraisersChanged();
                    }}
                    onLibraryChanged={onDocumentsChanged}
                  />
                </div>

                {/* Action Footer (External Site Link + Admin Quick Progress Update) */}
                {(safeUrl || isAdmin) && (
                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {safeUrl && (
                        <>
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                          >
                            <span>
                              {fundraiser.fundraisingUrlLabel?.trim() || 'Visit Fundraising Site'}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyUrl(fundraiser.id, safeUrl)}
                            title={`Copy link (${getHostnameLabel(safeUrl)})`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copiedId === fundraiser.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5 text-slate-400" />
                                <span>Copy Link</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => openProgressModal(fundraiser)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <TrendingUp className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Update Progress</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Fundraiser Modal */}
      {formModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={e => {
            if (e.target === e.currentTarget && !savingForm) setFormModalOpen(false);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingFundraiser ? 'Edit Fundraiser' : 'New Fundraiser'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Set goals, external fundraising links, and optional Events Calendar deadlines.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingForm && setFormModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Campaign Title <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={formState.title}
                  onChange={e => setFormState(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g., Spring Trip Popcorn Fundraiser"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={formState.category}
                    onChange={e => setFormState(prev => ({ ...prev, category: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  >
                    {FUNDRAISER_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status
                  </label>
                  {formState.startDate || formState.dueDate ? (
                    (() => {
                      const autoPreviewStatus = resolveClientFundraiserStatus(
                        'active',
                        formState.startDate || null,
                        formState.dueDate || null
                      );
                      const autoLabel = getStatusMeta(autoPreviewStatus).label;
                      return (
                        <select
                          value={formState.status === 'archived' ? 'archived' : 'auto'}
                          onChange={e =>
                            setFormState(prev => ({
                              ...prev,
                              status: e.target.value === 'archived' ? 'archived' : autoPreviewStatus,
                            }))
                          }
                          className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                        >
                          <option value="auto">Auto — {autoLabel} (from dates)</option>
                          <option value="archived">Archived</option>
                        </select>
                      );
                    })()
                  ) : (
                    <select
                      value={formState.status}
                      onChange={e =>
                        setFormState(prev => ({ ...prev, status: e.target.value as FundraiserStatus }))
                      }
                      className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    >
                      <option value="active">Active</option>
                      <option value="upcoming">Upcoming</option>
                      <option value="completed">Completed</option>
                      <option value="archived">Archived</option>
                    </select>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Goal Amount ($) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={formState.goalAmount}
                    onChange={e => setFormState(prev => ({ ...prev, goalAmount: e.target.value }))}
                    placeholder="5000.00"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Amount Raised So Far ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formState.raisedAmount}
                    onChange={e => setFormState(prev => ({ ...prev, raisedAmount: e.target.value }))}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Start Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={formState.startDate}
                    onChange={e => {
                      const nextStart = e.target.value;
                      setFormState(prev => ({
                        ...prev,
                        startDate: nextStart,
                        syncStartToCalendar: !prev.startDate && nextStart ? true : prev.syncStartToCalendar,
                      }));
                    }}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    End / Due Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={formState.dueDate}
                    onChange={e => {
                      const nextDue = e.target.value;
                      setFormState(prev => ({
                        ...prev,
                        dueDate: nextDue,
                        syncToCalendar: !prev.dueDate && nextDue ? true : prev.syncToCalendar,
                      }));
                    }}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Events Calendar Sync Controls (Start & End Dates) */}
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2.5 text-xs">
                <div className="font-semibold text-slate-800">Events Calendar Integration</div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label
                    className={`flex items-start gap-2 ${
                      formState.startDate ? 'text-slate-800 cursor-pointer' : 'text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(formState.startDate && formState.syncStartToCalendar)}
                      disabled={!formState.startDate}
                      onChange={e =>
                        setFormState(prev => ({ ...prev, syncStartToCalendar: e.target.checked }))
                      }
                      className="w-4 h-4 mt-0.5 text-emerald-600 rounded border-slate-300 cursor-pointer disabled:opacity-50"
                    />
                    <span>Add start date to Events Calendar</span>
                  </label>

                  <label
                    className={`flex items-start gap-2 ${
                      formState.dueDate ? 'text-slate-800 cursor-pointer' : 'text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(formState.dueDate && formState.syncToCalendar)}
                      disabled={!formState.dueDate}
                      onChange={e =>
                        setFormState(prev => ({ ...prev, syncToCalendar: e.target.checked }))
                      }
                      className="w-4 h-4 mt-0.5 text-emerald-600 rounded border-slate-300 cursor-pointer disabled:opacity-50"
                    />
                    <span>Add end / due date to Events Calendar</span>
                  </label>
                </div>

                <p className="text-slate-500 leading-relaxed">
                  {!formState.startDate && !formState.dueDate
                    ? 'Add a start date and/or end date above to automatically determine status and publish Fundraiser milestones on the Events Calendar.'
                    : calendarEnabled
                    ? formState.startDate && formState.dueDate && formState.startDate === formState.dueDate
                      ? 'Start and end fall on the same day—one combined Fundraiser event will be synced to the Events Calendar.'
                      : 'Selected start and end dates automatically sync as Fundraiser events on the Events Calendar and dashboard previews. Campaign status updates automatically from these dates.'
                    : 'The Event Calendar is currently turned off in Settings; selected dates will still sync so they appear if re-enabled.'}
                </p>
              </div>

              {/* External Fundraising Site URL */}
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Fundraising Site URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={formState.fundraisingUrl}
                    onChange={e =>
                      setFormState(prev => ({ ...prev, fundraisingUrl: e.target.value }))
                    }
                    placeholder="https://raise.snap.app/..."
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Button Label (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formState.fundraisingUrlLabel}
                    onChange={e =>
                      setFormState(prev => ({ ...prev, fundraisingUrlLabel: e.target.value }))
                    }
                    placeholder="e.g., Donate Online"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Coordinator / Contact Name (Optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={formState.organizerName}
                  onChange={e => setFormState(prev => ({ ...prev, organizerName: e.target.value }))}
                  placeholder="e.g., Booster Fundraising Chair"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Details &amp; Instructions (Optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={formState.description}
                  onChange={e => setFormState(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Share what the funds support, participation instructions, or pickup details..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 resize-y"
                />
              </div>

              <DocumentAttachmentPicker
                selectedIds={formState.attachmentIds}
                onChange={nextIds =>
                  setFormState(prev => ({ ...prev, attachmentIds: nextIds }))
                }
                libraryDocuments={documents}
                canUpload={canUploadDocuments}
                onDocumentUploaded={() => {
                  void onDocumentsChanged?.();
                }}
              />

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingForm}
                  onClick={() => setFormModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {savingForm
                    ? 'Saving...'
                    : editingFundraiser
                    ? 'Save Changes'
                    : 'Create Fundraiser'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Update Progress Modal */}
      {progressTarget && projectedProgress && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={e => {
            if (e.target === e.currentTarget && !savingProgress) setProgressTarget(null);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">Update Progress</h2>
                <p className="text-xs text-slate-500 truncate mt-0.5">{progressTarget.title}</p>
              </div>
              <button
                type="button"
                onClick={() => !savingProgress && setProgressTarget(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProgress} className="p-6 space-y-4">
              {progressError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800">
                  {progressError}
                </div>
              )}

              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setProgressMode('add');
                    setProgressAmount('');
                    setProgressError(null);
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    progressMode === 'add'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Add / Adjust (+/-)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProgressMode('set');
                    setProgressAmount(String(progressTarget.raisedAmount));
                    setProgressError(null);
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    progressMode === 'set'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Set Exact Total
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {progressMode === 'add' ? 'Amount to Add or Subtract ($)' : 'New Total Raised ($)'}
                </label>
                <input
                  type="number"
                  required
                  step="0.01"
                  min={progressMode === 'set' ? '0' : undefined}
                  value={progressAmount}
                  onChange={e => setProgressAmount(e.target.value)}
                  placeholder={progressMode === 'add' ? 'e.g., 250.00 or -50.00' : 'e.g., 3250.00'}
                  autoFocus
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-lg text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {/* Live Projected Preview */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex items-center justify-between text-slate-600 tabular-nums">
                  <span>Current Total</span>
                  <span className="font-medium text-slate-800">
                    {formatCurrency(projectedProgress.current)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-slate-900 font-semibold tabular-nums">
                  <span>Projected Total</span>
                  <span>
                    {formatCurrency(projectedProgress.next)} ({projectedProgress.pct.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      projectedProgress.pct >= 100 ? 'bg-emerald-600' : 'bg-blue-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, projectedProgress.pct))}%` }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Update Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={progressNote}
                  onChange={e => setProgressNote(e.target.value)}
                  placeholder="e.g., Saturday bake sale deposit"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {progressTarget.startDate || progressTarget.dueDate ? (
                <p className="text-xs text-slate-500">
                  Campaign status updates automatically based on its start and end dates.
                </p>
              ) : (
                progressTarget.status !== 'completed' && (
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={progressMarkCompleted}
                      onChange={e => setProgressMarkCompleted(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded border-slate-300 cursor-pointer"
                    />
                    <span>Mark campaign as Completed</span>
                  </label>
                )
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingProgress}
                  onClick={() => setProgressTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProgress}
                  className="px-4 py-2 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {savingProgress ? 'Updating...' : 'Save Progress'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={e => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-sm p-6 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Delete Fundraiser</h2>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Are you sure you want to permanently delete{' '}
                <strong className="font-semibold text-slate-900">{deleteTarget.title}</strong>?
                {deleteTarget.startCalendarEventId && deleteTarget.calendarEventId
                  ? ' Its synced start and end events will also be removed from the Events Calendar.'
                  : deleteTarget.startCalendarEventId || deleteTarget.calendarEventId
                  ? ' Its synced event will also be removed from the Events Calendar.'
                  : ''}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
