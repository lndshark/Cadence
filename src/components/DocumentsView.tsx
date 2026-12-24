import React, { useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Upload,
  Search,
  LayoutGrid,
  List,
  Download,
  Eye,
  Pencil,
  Trash2,
  X,
  Calendar as CalendarIcon,
  TrendingUp,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  AlertCircle,
  Plus,
  Check,
} from 'lucide-react';
import {
  CalendarEvent,
  DocumentEntityType,
  DocumentItem,
  Fundraiser,
  User,
} from '../types/ledger';
import {
  apiAttachDocument,
  apiDeleteDocument,
  apiDetachDocument,
  apiUpdateDocument,
  apiUploadDocument,
} from '../services/api';
import { canManageDocuments } from '../utils/permissions';
import {
  ALLOWED_DOCUMENT_ACCEPT,
  DOCUMENT_CATEGORIES,
  downloadDocumentFile,
  formatFileSize,
  getFileExtensionLabel,
  isPdfDocument,
  revokeDocumentObjectUrl,
} from '../utils/documentBlobCache';
import { DocumentPreviewModal, DocumentThumbnail } from './DocumentAttachments';

interface DocumentsViewProps {
  activeUser: User;
  documents: DocumentItem[];
  loading: boolean;
  calendarEvents: CalendarEvent[];
  fundraisers: Fundraiser[];
  onRefreshDocuments: () => Promise<void> | void;
  onRefreshEvents?: () => Promise<void> | void;
  onRefreshFundraisers?: () => Promise<void> | void;
  onNavigateView?: (view: string) => void;
}

type TypeFilter = 'all' | 'images' | 'documents';

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  activeUser,
  documents,
  loading,
  calendarEvents,
  fundraisers,
  onRefreshDocuments,
  onRefreshEvents,
  onRefreshFundraisers,
  onNavigateView,
}) => {
  const canManage = canManageDocuments(activeUser);

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Upload modal state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState<string>('General');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadAttachType, setUploadAttachType] = useState<'' | DocumentEntityType>('');
  const [uploadAttachId, setUploadAttachId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Edit / Manage Links modal state
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('General');
  const [editDescription, setEditDescription] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [linkTargetType, setLinkTargetType] = useState<DocumentEntityType>('event');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);

  // Delete modal state
  const [deletingDoc, setDeletingDoc] = useState<DocumentItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const totalFiles = documents.length;
    const imageCount = documents.filter(d => d.isImage).length;
    const docCount = totalFiles - imageCount;
    const linkedCount = documents.filter(d => (d.links?.length || 0) > 0).length;
    return { totalFiles, imageCount, docCount, linkedCount };
  }, [documents]);

  const categories = useMemo(() => {
    const set = new Set<string>(DOCUMENT_CATEGORIES);
    documents.forEach(d => {
      if (d.category) set.add(d.category);
    });
    return Array.from(set);
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter(doc => {
      if (typeFilter === 'images' && !doc.isImage) return false;
      if (typeFilter === 'documents' && doc.isImage) return false;
      if (categoryFilter !== 'all' && doc.category !== categoryFilter) return false;
      if (q) {
        const matchesMeta =
          doc.title.toLowerCase().includes(q) ||
          doc.originalFilename.toLowerCase().includes(q) ||
          doc.description.toLowerCase().includes(q) ||
          doc.category.toLowerCase().includes(q);
        const matchesLink = (doc.links || []).some(l => l.entityTitle.toLowerCase().includes(q));
        if (!matchesMeta && !matchesLink) return false;
      }
      return true;
    });
  }, [documents, typeFilter, categoryFilter, searchQuery]);

  const sortedEvents = useMemo(
    () => [...calendarEvents].sort((a, b) => (b.start || '').localeCompare(a.start || '')),
    [calendarEvents]
  );

  const sortedFundraisers = useMemo(
    () => [...fundraisers].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    [fundraisers]
  );

  const openUploadModal = () => {
    setSelectedFile(null);
    setUploadTitle('');
    setUploadCategory('General');
    setUploadDescription('');
    setUploadAttachType('');
    setUploadAttachId('');
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setShowUploadModal(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Please select a file to upload.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      await apiUploadDocument({
        file: selectedFile,
        title: uploadTitle.trim() || undefined,
        category: uploadCategory,
        description: uploadDescription.trim() || undefined,
        attachEntityType: uploadAttachType && uploadAttachId ? uploadAttachType : undefined,
        attachEntityId: uploadAttachType && uploadAttachId ? uploadAttachId : undefined,
      });
      await onRefreshDocuments();
      if (uploadAttachType === 'event' && uploadAttachId) await onRefreshEvents?.();
      if (uploadAttachType === 'fundraiser' && uploadAttachId) await onRefreshFundraisers?.();
      setShowUploadModal(false);
    } catch (err: any) {
      setUploadError(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const openEditModal = (doc: DocumentItem) => {
    setEditingDoc(doc);
    setEditTitle(doc.title);
    setEditCategory(doc.category || 'General');
    setEditDescription(doc.description || '');
    setEditError(null);
    setLinkTargetType('event');
    setLinkTargetId('');
  };

  // Keep editingDoc synced with refreshed documents list (e.g., after attaching/detaching links)
  const activeEditingDoc = useMemo(() => {
    if (!editingDoc) return null;
    return documents.find(d => d.id === editingDoc.id) || editingDoc;
  }, [editingDoc, documents]);

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEditingDoc) return;
    if (!editTitle.trim()) {
      setEditError('Document title is required.');
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      await apiUpdateDocument(activeEditingDoc.id, {
        title: editTitle.trim(),
        category: editCategory,
        description: editDescription.trim(),
      });
      await onRefreshDocuments();
      await onRefreshEvents?.();
      await onRefreshFundraisers?.();
      setEditingDoc(null);
    } catch (err: any) {
      setEditError(err?.message || 'Failed to update document.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleAddLink = async () => {
    if (!activeEditingDoc || !linkTargetId) return;
    setLinkBusy(true);
    setEditError(null);
    try {
      await apiAttachDocument({
        documentId: activeEditingDoc.id,
        entityType: linkTargetType,
        entityId: linkTargetId,
      });
      await onRefreshDocuments();
      if (linkTargetType === 'event') await onRefreshEvents?.();
      else await onRefreshFundraisers?.();
      setLinkTargetId('');
    } catch (err: any) {
      setEditError(err?.message || 'Failed to attach link.');
    } finally {
      setLinkBusy(false);
    }
  };

  const handleRemoveLink = async (entityType: DocumentEntityType, entityId: string) => {
    if (!activeEditingDoc) return;
    setLinkBusy(true);
    setEditError(null);
    try {
      await apiDetachDocument({
        documentId: activeEditingDoc.id,
        entityType,
        entityId,
      });
      await onRefreshDocuments();
      if (entityType === 'event') await onRefreshEvents?.();
      else await onRefreshFundraisers?.();
    } catch (err: any) {
      setEditError(err?.message || 'Failed to remove link.');
    } finally {
      setLinkBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDoc) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await apiDeleteDocument(deletingDoc.id);
      revokeDocumentObjectUrl(deletingDoc.id);
      await onRefreshDocuments();
      await onRefreshEvents?.();
      await onRefreshFundraisers?.();
      setDeletingDoc(null);
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete document.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleDownload = async (doc: DocumentItem) => {
    setDownloadingId(doc.id);
    try {
      await downloadDocumentFile(doc);
    } finally {
      setDownloadingId(null);
    }
  };

  const formatDateShort = (iso: string) => {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Document Library</h1>
          <p className="text-sm text-slate-500 mt-1">
            Shared forms, flyers, schedules, and photos linked across events and fundraisers.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openUploadModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
          >
            <Upload className="w-4 h-4" />
            <span>Upload File</span>
          </button>
        )}
      </div>

      {/* Flat 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Total Files</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.totalFiles}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Images</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.imageCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Documents</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.docCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Attached to Events / Fundraisers</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{stats.linkedCount}</div>
        </div>
      </div>

      {/* Filter & View Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Segmented Type Filter */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Filter by file type">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'images', label: 'Images' },
                { id: 'documents', label: 'Documents' },
              ] as Array<{ id: TypeFilter; label: string }>
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  typeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Category Filter */}
          <select
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
          >
            <option value="all">All Categories</option>
            {categories.map(cat => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5 flex-1 lg:max-w-md lg:justify-end">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search files, notes, or linked events..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              title="Grid view"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              title="List view"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === 'list' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading && documents.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 py-16 flex flex-col items-center justify-center text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600 mb-2" />
          <span className="text-sm">Loading documents...</span>
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 py-16 px-6 text-center">
          <FolderOpen className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-800">
            {documents.length === 0 ? 'No files uploaded yet' : 'No matching files found'}
          </h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            {documents.length === 0
              ? 'Upload flyers, permission slips, schedules, or photos to share with families and attach to events or fundraisers.'
              : 'Try adjusting your search or filter criteria.'}
          </p>
          {canManage && documents.length === 0 && (
            <button
              type="button"
              onClick={openUploadModal}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload First File</span>
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredDocuments.map(doc => {
            const canPreview = doc.isImage || isPdfDocument(doc);
            const links = doc.links || [];
            return (
              <div
                key={doc.id}
                className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => (canPreview ? setPreviewDoc(doc) : handleDownload(doc))}
                  className="aspect-[16/10] w-full bg-slate-100 overflow-hidden border-b border-slate-100 block cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  title={canPreview ? `Preview ${doc.title}` : `Download ${doc.title}`}
                >
                  <DocumentThumbnail doc={doc} className="w-full h-full" />
                </button>

                <div className="p-3.5 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
                      {doc.title}
                    </h3>
                  </div>

                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {doc.category} · {getFileExtensionLabel(doc.originalFilename)} · {formatFileSize(doc.fileSize)}
                  </div>

                  {doc.description && (
                    <p className="mt-2 text-xs text-slate-600 line-clamp-2">{doc.description}</p>
                  )}

                  {links.length > 0 && (
                    <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1">
                      {links.slice(0, 3).map(link => (
                        <button
                          key={`${link.entityType}-${link.entityId}`}
                          type="button"
                          onClick={() =>
                            onNavigateView?.(link.entityType === 'event' ? 'calendar' : 'fundraising')
                          }
                          className="w-full flex items-center gap-1.5 text-[11px] text-slate-600 hover:text-blue-600 text-left transition-colors cursor-pointer"
                        >
                          {link.entityType === 'event' ? (
                            <CalendarIcon className="w-3 h-3 text-amber-500 shrink-0" />
                          ) : (
                            <TrendingUp className="w-3 h-3 text-teal-500 shrink-0" />
                          )}
                          <span className="truncate">{link.entityTitle}</span>
                        </button>
                      ))}
                      {links.length > 3 && (
                        <div className="text-[11px] text-slate-400">+{links.length - 3} more linked</div>
                      )}
                    </div>
                  )}

                  <div className="mt-auto pt-3 flex items-center justify-between gap-2 border-t border-slate-100 text-[11px] text-slate-400">
                    <span className="truncate">{formatDateShort(doc.createdAt)}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      {canPreview && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          title="Preview"
                          aria-label={`Preview ${doc.title}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownload(doc)}
                        disabled={downloadingId === doc.id}
                        title="Download"
                        aria-label={`Download ${doc.title}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        {downloadingId === doc.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(doc)}
                            title="Edit details & links"
                            aria-label={`Edit ${doc.title}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeletingDoc(doc);
                            }}
                            title="Delete file"
                            aria-label={`Delete ${doc.title}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500 bg-slate-50/70">
                <th className="py-3 px-4">File</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Linked To</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">Uploaded</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredDocuments.map(doc => {
                const canPreview = doc.isImage || isPdfDocument(doc);
                const links = doc.links || [];
                return (
                  <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <button
                          type="button"
                          onClick={() => (canPreview ? setPreviewDoc(doc) : handleDownload(doc))}
                          className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 shrink-0 cursor-pointer"
                        >
                          <DocumentThumbnail doc={doc} className="w-full h-full" />
                        </button>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => (canPreview ? setPreviewDoc(doc) : handleDownload(doc))}
                            className="font-semibold text-slate-900 hover:text-blue-600 truncate block max-w-[260px] text-left cursor-pointer"
                          >
                            {doc.title}
                          </button>
                          <div className="text-[11px] text-slate-400 truncate max-w-[260px]">
                            {doc.originalFilename}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{doc.category}</td>
                    <td className="py-3 px-4">
                      {links.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="space-y-1 max-w-[240px]">
                          {links.slice(0, 2).map(link => (
                            <button
                              key={`${link.entityType}-${link.entityId}`}
                              type="button"
                              onClick={() =>
                                onNavigateView?.(link.entityType === 'event' ? 'calendar' : 'fundraising')
                              }
                              className="flex items-center gap-1.5 text-slate-600 hover:text-blue-600 truncate cursor-pointer"
                            >
                              {link.entityType === 'event' ? (
                                <CalendarIcon className="w-3 h-3 text-amber-500 shrink-0" />
                              ) : (
                                <TrendingUp className="w-3 h-3 text-teal-500 shrink-0" />
                              )}
                              <span className="truncate">{link.entityTitle}</span>
                            </button>
                          ))}
                          {links.length > 2 && (
                            <div className="text-[11px] text-slate-400">+{links.length - 2} more</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                      {getFileExtensionLabel(doc.originalFilename)} · {formatFileSize(doc.fileSize)}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      <div>{formatDateShort(doc.createdAt)}</div>
                      {doc.uploadedBy && <div className="text-[11px] text-slate-400">{doc.uploadedBy}</div>}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {canPreview && (
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            title="Preview"
                            aria-label={`Preview ${doc.title}`}
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownload(doc)}
                          disabled={downloadingId === doc.id}
                          title="Download"
                          aria-label={`Download ${doc.title}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                        >
                          {downloadingId === doc.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Download className="w-4 h-4" />
                          )}
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(doc)}
                              title="Edit details & links"
                              aria-label={`Edit ${doc.title}`}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeletingDoc(doc);
                              }}
                              title="Delete"
                              aria-label={`Delete ${doc.title}`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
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

      {/* Upload Modal */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowUploadModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Upload document or image"
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Upload Document or Image</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add a file to the shared library and optionally attach it to an event or fundraiser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                aria-label="Close upload dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-5 space-y-4 overflow-y-auto">
              {uploadError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  File (max 15 MB)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ALLOWED_DOCUMENT_ACCEPT}
                  onChange={e => {
                    const file = e.target.files?.[0] || null;
                    setSelectedFile(file);
                    if (file && !uploadTitle.trim()) {
                      setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
                    }
                  }}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 border border-slate-200 rounded-lg p-1.5 cursor-pointer"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Supported: PDF, Word, Excel, PowerPoint, TXT, CSV, JPG, PNG, WEBP, GIF.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={e => setUploadTitle(e.target.value)}
                    placeholder="Document title"
                    maxLength={160}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={uploadCategory}
                    onChange={e => setUploadCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    {DOCUMENT_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={uploadDescription}
                  onChange={e => setUploadDescription(e.target.value)}
                  placeholder="Brief notes about this document or image..."
                  maxLength={1000}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Attach Immediately (Optional)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={uploadAttachType}
                    onChange={e => {
                      setUploadAttachType(e.target.value as '' | DocumentEntityType);
                      setUploadAttachId('');
                    }}
                    className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">Library only (no link yet)</option>
                    <option value="event">Calendar Event</option>
                    <option value="fundraiser">Fundraiser</option>
                  </select>

                  {uploadAttachType === 'event' && (
                    <select
                      value={uploadAttachId}
                      onChange={e => setUploadAttachId(e.target.value)}
                      className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Select an event...</option>
                      {sortedEvents.map(ev => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title}
                        </option>
                      ))}
                    </select>
                  )}

                  {uploadAttachType === 'fundraiser' && (
                    <select
                      value={uploadAttachId}
                      onChange={e => setUploadAttachId(e.target.value)}
                      className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Select a fundraiser...</option>
                      {sortedFundraisers.map(f => (
                        <option key={f.id} value={f.id}>
                          {f.title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Metadata & Links Modal */}
      {activeEditingDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingDoc(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Edit document details"
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">Edit Document &amp; Links</h2>
                <p className="text-xs text-slate-500 truncate mt-0.5">{activeEditingDoc.originalFilename}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                aria-label="Close edit dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto">
              {editError && (
                <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <form onSubmit={handleEditSave} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={e => setEditTitle(e.target.value)}
                    required
                    maxLength={160}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={editCategory}
                    onChange={e => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    {DOCUMENT_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={editDescription}
                    onChange={e => setEditDescription(e.target.value)}
                    maxLength={1000}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={editSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {editSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>{editSaving ? 'Saving...' : 'Save Details'}</span>
                  </button>
                </div>
              </form>

              {/* Linked Events & Fundraisers Management */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Link2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>Attached To Events &amp; Fundraisers</span>
                </div>

                {(activeEditingDoc.links || []).length === 0 ? (
                  <p className="text-xs text-slate-400">Not attached to any event or fundraiser yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {(activeEditingDoc.links || []).map(link => (
                      <div
                        key={`${link.entityType}-${link.entityId}`}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {link.entityType === 'event' ? (
                            <CalendarIcon className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          ) : (
                            <TrendingUp className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                          )}
                          <span className="truncate font-medium text-slate-700">{link.entityTitle}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveLink(link.entityType, link.entityId)}
                          disabled={linkBusy}
                          className="text-xs font-medium text-rose-600 hover:text-rose-700 shrink-0 cursor-pointer"
                        >
                          Detach
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={linkTargetType}
                    onChange={e => {
                      setLinkTargetType(e.target.value as DocumentEntityType);
                      setLinkTargetId('');
                    }}
                    className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="event">Event</option>
                    <option value="fundraiser">Fundraiser</option>
                  </select>
                  <select
                    value={linkTargetId}
                    onChange={e => setLinkTargetId(e.target.value)}
                    className="flex-1 px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="">
                      {linkTargetType === 'event' ? 'Select an event...' : 'Select a fundraiser...'}
                    </option>
                    {(linkTargetType === 'event' ? sortedEvents : sortedFundraisers).map(item => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAddLink}
                    disabled={!linkTargetId || linkBusy}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {linkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>Attach</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeletingDoc(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete document"
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-md p-5 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">Delete File</h3>
              <p className="text-sm text-slate-600 mt-1">
                Permanently remove <span className="font-semibold text-slate-900">{deletingDoc.title}</span> from the Document Library?
              </p>
              {(deletingDoc.links?.length || 0) > 0 && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2.5">
                  This file is currently attached to {deletingDoc.links!.length} event/fundraiser{' '}
                  {deletingDoc.links!.length === 1 ? 'item' : 'items'} and will also be detached from them.
                </p>
              )}
              {deleteError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 mt-2.5">
                  {deleteError}
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingDoc(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {deleteBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{deleteBusy ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
