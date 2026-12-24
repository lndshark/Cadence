import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Paperclip,
  Image as ImageIcon,
  FileText,
  Download,
  Eye,
  X,
  Upload,
  Plus,
  Search,
  Check,
  Loader2,
  Trash2,
  AlertCircle,
  FolderOpen,
} from 'lucide-react';
import { DocumentEntityType, DocumentItem } from '../types/ledger';
import {
  apiAttachDocument,
  apiDetachDocument,
  apiUploadDocument,
} from '../services/api';
import {
  ALLOWED_DOCUMENT_ACCEPT,
  DOCUMENT_CATEGORIES,
  downloadDocumentFile,
  formatFileSize,
  getFileExtensionLabel,
  isPdfDocument,
  useDocumentPreviewUrl,
} from '../utils/documentBlobCache';

interface DocumentThumbnailProps {
  doc: DocumentItem;
  className?: string;
}

export const DocumentThumbnail: React.FC<DocumentThumbnailProps> = ({ doc, className = 'w-full h-full' }) => {
  const { url, loading, error } = useDocumentPreviewUrl(doc.id, doc.isImage);

  if (!doc.isImage) {
    const ext = getFileExtensionLabel(doc.originalFilename);
    return (
      <div className={`${className} bg-slate-100 flex flex-col items-center justify-center text-slate-500 select-none`}>
        <FileText className="w-6 h-6 text-slate-400" />
        <span className="mt-1 text-[10px] font-bold tracking-wider text-slate-500">{ext}</span>
      </div>
    );
  }

  if (loading) {
    return (
      <div className={`${className} bg-slate-100 flex items-center justify-center text-slate-400`}>
        <Loader2 className="w-4 h-4 animate-spin" />
      </div>
    );
  }

  if (error || !url) {
    return (
      <div className={`${className} bg-slate-100 flex items-center justify-center text-slate-400`}>
        <ImageIcon className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={doc.title}
      className={`${className} object-cover`}
      loading="lazy"
    />
  );
};

interface DocumentPreviewModalProps {
  doc: DocumentItem | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({ doc, onClose }) => {
  const canInlinePreview = Boolean(doc && (doc.isImage || isPdfDocument(doc)));
  const { url, loading, error } = useDocumentPreviewUrl(doc?.id, canInlinePreview);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadDocumentFile(doc);
    } finally {
      setDownloading(false);
    }
  };

  const ext = getFileExtensionLabel(doc.originalFilename);
  const uploadedDate = doc.createdAt
    ? new Date(doc.createdAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${doc.title}`}
    >
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">{doc.title}</h3>
            <p className="text-xs text-slate-500 truncate mt-0.5 tabular-nums">
              {doc.originalFilename} · {ext} · {formatFileSize(doc.fileSize)}
              {doc.category ? ` · ${doc.category}` : ''}
              {uploadedDate ? ` · Uploaded ${uploadedDate}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-50 flex items-center justify-center min-h-[320px] p-4">
          {canInlinePreview ? (
            loading ? (
              <div className="flex flex-col items-center gap-2 text-slate-500 text-sm">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span>Loading preview...</span>
              </div>
            ) : error || !url ? (
              <div className="text-center max-w-sm">
                <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-800">{error || 'Preview unavailable'}</p>
                <p className="text-xs text-slate-500 mt-1">Use the Download button above to open this file locally.</p>
              </div>
            ) : doc.isImage ? (
              <img
                src={url}
                alt={doc.title}
                className="max-w-full max-h-[68vh] object-contain rounded-lg shadow-xs bg-white"
              />
            ) : (
              <iframe
                src={url}
                title={doc.title}
                className="w-full h-[68vh] rounded-lg border border-slate-200 bg-white"
              />
            )
          ) : (
            <div className="text-center max-w-md py-10 px-6">
              <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center mx-auto mb-3 text-slate-500">
                <FileText className="w-7 h-7" />
              </div>
              <p className="text-sm font-semibold text-slate-900">{doc.originalFilename}</p>
              <p className="text-xs text-slate-500 mt-1">
                In-browser preview is available for images and PDF files. Download this {ext} file to view it in its native app.
              </p>
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download File ({formatFileSize(doc.fileSize)})</span>
              </button>
            </div>
          )}
        </div>

        {(doc.description || doc.uploadedBy) && (
          <div className="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="min-w-0">{doc.description || 'No additional notes.'}</span>
            {doc.uploadedBy && (
              <span className="text-slate-400 shrink-0">Uploaded by {doc.uploadedBy}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

interface DocumentAttachmentsListProps {
  entityType: DocumentEntityType;
  entityId: string;
  attachments: DocumentItem[];
  libraryDocuments: DocumentItem[];
  canManage: boolean;
  canUpload?: boolean;
  onAttachmentsUpdated: (nextAttachments: DocumentItem[]) => void;
  onLibraryChanged?: () => void;
  compact?: boolean;
}

export const DocumentAttachmentsList: React.FC<DocumentAttachmentsListProps> = ({
  entityType,
  entityId,
  attachments,
  libraryDocuments,
  canManage,
  canUpload,
  onAttachmentsUpdated,
  onLibraryChanged,
  compact = false,
}) => {
  const allowUpload = canUpload ?? canManage;
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [attachTab, setAttachTab] = useState<'upload' | 'library'>(allowUpload ? 'upload' : 'library');
  const [librarySearch, setLibrarySearch] = useState('');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Upload form state inside modal
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState<string>('General');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploading, setUploading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const attachedIds = useMemo(() => new Set(attachments.map(a => a.id)), [attachments]);
  const images = useMemo(() => attachments.filter(a => a.isImage), [attachments]);
  const docs = useMemo(() => attachments.filter(a => !a.isImage), [attachments]);

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    return libraryDocuments.filter(doc => {
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.originalFilename.toLowerCase().includes(q) ||
        doc.category.toLowerCase().includes(q)
      );
    });
  }, [libraryDocuments, librarySearch]);

  const resetUploadForm = () => {
    setSelectedFile(null);
    setUploadTitle('');
    setUploadCategory('General');
    setUploadDescription('');
    setModalError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openModal = (initialTab: 'upload' | 'library' = 'upload') => {
    resetUploadForm();
    setAttachTab(allowUpload ? initialTab : 'library');
    setLibrarySearch('');
    setShowAttachModal(true);
  };

  const handleUploadAndAttach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setModalError('Choose a file or image to upload.');
      return;
    }
    setUploading(true);
    setModalError(null);
    try {
      const created = await apiUploadDocument({
        file: selectedFile,
        title: uploadTitle.trim() || undefined,
        category: uploadCategory,
        description: uploadDescription.trim() || undefined,
        attachEntityType: entityType,
        attachEntityId: entityId,
      });
      const next = [created, ...attachments.filter(a => a.id !== created.id)];
      onAttachmentsUpdated(next);
      onLibraryChanged?.();
      setShowAttachModal(false);
      resetUploadForm();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to upload file.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleLibraryAttach = async (doc: DocumentItem) => {
    setBusyDocId(doc.id);
    setModalError(null);
    try {
      const isAttached = attachedIds.has(doc.id);
      const next = isAttached
        ? await apiDetachDocument({ documentId: doc.id, entityType, entityId })
        : await apiAttachDocument({ documentId: doc.id, entityType, entityId });
      onAttachmentsUpdated(next);
      onLibraryChanged?.();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to update attachment.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDetachDirect = async (docId: string) => {
    setBusyDocId(docId);
    try {
      const next = await apiDetachDocument({ documentId: docId, entityType, entityId });
      onAttachmentsUpdated(next);
      onLibraryChanged?.();
    } catch (err) {
      console.error('Failed to detach document:', err);
    } finally {
      setBusyDocId(null);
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

  if (attachments.length === 0 && !canManage) {
    return null;
  }

  return (
    <div className={compact ? 'pt-3.5 border-t border-slate-100' : 'pt-5 border-t border-slate-100'}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
          <Paperclip className="w-4 h-4 text-slate-400" />
          <span>Documents &amp; Images</span>
          {attachments.length > 0 && (
            <span className="text-slate-400 font-normal tabular-nums">
              ({attachments.length})
            </span>
          )}
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => openModal('upload')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Attach file</span>
          </button>
        )}
      </div>

      {attachments.length === 0 ? (
        <p className="text-xs text-slate-400">
          No documents or images attached yet.
        </p>
      ) : (
        <div className="space-y-2.5">
          {images.length > 0 && (
            <div className={`grid gap-2 ${compact ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'}`}>
              {images.map(img => (
                <div
                  key={img.id}
                  className="group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-50 aspect-[4/3]"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(img)}
                    className="w-full h-full block cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    title={`Preview ${img.title}`}
                  >
                    <DocumentThumbnail doc={img} className="w-full h-full" />
                  </button>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent px-2 py-1.5 pointer-events-none">
                    <div className="text-[11px] font-medium text-white truncate">{img.title}</div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        handleDetachDirect(img.id);
                      }}
                      disabled={busyDocId === img.id}
                      title="Detach image"
                      aria-label={`Detach ${img.title}`}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-md bg-slate-950/70 hover:bg-rose-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                    >
                      {busyDocId === img.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {docs.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
              {docs.map(doc => {
                const ext = getFileExtensionLabel(doc.originalFilename);
                const canPreview = isPdfDocument(doc);
                return (
                  <div
                    key={doc.id}
                    className="px-3 py-2 flex items-center justify-between gap-2.5 text-xs hover:bg-slate-50 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => (canPreview ? setPreviewDoc(doc) : handleDownload(doc))}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate hover:text-blue-600">
                          {doc.title}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate tabular-nums">
                          {ext} · {formatFileSize(doc.fileSize)}
                          {doc.category && doc.category !== 'General' ? ` · ${doc.category}` : ''}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {canPreview && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          title="Preview PDF"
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
                        title="Download file"
                        aria-label={`Download ${doc.title}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        {downloadingId === doc.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleDetachDirect(doc.id)}
                          disabled={busyDocId === doc.id}
                          title="Detach from this item"
                          aria-label={`Detach ${doc.title}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          {busyDocId === doc.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Attach / Upload Modal */}
      {showAttachModal && (
        <div
          className="fixed inset-0 z-[65] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAttachModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Attach documents or images"
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Attach Documents &amp; Images</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {allowUpload
                    ? 'Upload a new file or link an existing file from the Document Library.'
                    : 'Link an existing file from the Document Library.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAttachModal(false)}
                aria-label="Close attach dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {allowUpload && (
              <div className="px-5 pt-3 border-b border-slate-200 flex gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setAttachTab('upload');
                    setModalError(null);
                  }}
                  className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    attachTab === 'upload'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Upload New File
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttachTab('library');
                    setModalError(null);
                  }}
                  className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    attachTab === 'library'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Choose from Library ({libraryDocuments.length})
                </button>
              </div>
            )}

            {modalError && (
              <div className="mx-5 mt-3 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            {attachTab === 'upload' ? (
              <form onSubmit={handleUploadAndAttach} className="p-5 space-y-3.5 overflow-y-auto">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Select File or Image (max 15 MB)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ALLOWED_DOCUMENT_ACCEPT}
                    onChange={e => {
                      const file = e.target.files?.[0] || null;
                      setSelectedFile(file);
                      if (file && !uploadTitle.trim()) {
                        const base = file.name.replace(/\.[^.]+$/, '');
                        setUploadTitle(base);
                      }
                    }}
                    className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 border border-slate-200 rounded-lg p-1.5 cursor-pointer"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Accepted: PDF, Word, Excel, PowerPoint, TXT, CSV, JPG, PNG, WEBP, GIF.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Display Title</label>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={e => setUploadTitle(e.target.value)}
                    placeholder="e.g., Spring Concert Flyer"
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

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={uploadDescription}
                    onChange={e => setUploadDescription(e.target.value)}
                    placeholder="Short description for families and admins"
                    maxLength={500}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAttachModal(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={uploading || !selectedFile}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>{uploading ? 'Uploading...' : 'Upload & Attach'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="p-5 flex-1 flex flex-col min-h-0">
                <div className="relative mb-3">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={librarySearch}
                    onChange={e => setLibrarySearch(e.target.value)}
                    placeholder="Search library by title, filename, or category..."
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {filteredLibrary.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      <FolderOpen className="w-6 h-6 mx-auto mb-1.5 text-slate-300" />
                      {libraryDocuments.length === 0
                        ? 'No files in the Document Library yet. Switch to Upload New File.'
                        : 'No files match your search.'}
                    </div>
                  ) : (
                    filteredLibrary.map(doc => {
                      const isAttached = attachedIds.has(doc.id);
                      const isBusy = busyDocId === doc.id;
                      return (
                        <div
                          key={doc.id}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-md overflow-hidden border border-slate-200 shrink-0">
                              <DocumentThumbnail doc={doc} className="w-full h-full" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-800 truncate">{doc.title}</div>
                              <div className="text-[11px] text-slate-400 truncate tabular-nums">
                                {doc.category} · {getFileExtensionLabel(doc.originalFilename)} · {formatFileSize(doc.fileSize)}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleLibraryAttach(doc)}
                            disabled={isBusy}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                              isAttached
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                : 'bg-slate-100 text-slate-700 hover:bg-blue-600 hover:text-white'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isAttached ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Attached</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>Attach</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="pt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowAttachModal(false)}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};

interface DocumentAttachmentPickerProps {
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  libraryDocuments: DocumentItem[];
  onDocumentUploaded: (doc: DocumentItem) => void;
  variant?: 'default' | 'minimal';
  canUpload?: boolean;
}

export const DocumentAttachmentPicker: React.FC<DocumentAttachmentPickerProps> = ({
  selectedIds,
  onChange,
  libraryDocuments,
  onDocumentUploaded,
  variant = 'default',
  canUpload = true,
}) => {
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [locallyUploadedDocs, setLocallyUploadedDocs] = useState<DocumentItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mergedLibrary = useMemo(() => {
    const map = new Map<string, DocumentItem>();
    for (const d of locallyUploadedDocs) map.set(d.id, d);
    for (const d of libraryDocuments) map.set(d.id, d);
    return Array.from(map.values());
  }, [libraryDocuments, locallyUploadedDocs]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedDocs = useMemo(
    () =>
      selectedIds
        .map(id => mergedLibrary.find(d => d.id === id))
        .filter((d): d is DocumentItem => Boolean(d)),
    [selectedIds, mergedLibrary]
  );

  const filteredLibrary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedLibrary.filter(doc => {
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.originalFilename.toLowerCase().includes(q) ||
        doc.category.toLowerCase().includes(q)
      );
    });
  }, [mergedLibrary, search]);

  const handleQuickUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    const addedDocs: DocumentItem[] = [];
    try {
      for (const file of Array.from(files)) {
        const uploaded = await apiUploadDocument({ file, category: 'General' });
        addedDocs.push(uploaded);
        onDocumentUploaded(uploaded);
      }
      if (addedDocs.length > 0) {
        setLocallyUploadedDocs(prev => [...addedDocs, ...prev]);
        onChange(Array.from(new Set([...selectedIds, ...addedDocs.map(d => d.id)])));
      }
    } catch (err: any) {
      setUploadError(err?.message || 'File upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleDoc = (docId: string) => {
    if (selectedSet.has(docId)) {
      onChange(selectedIds.filter(id => id !== docId));
    } else {
      onChange([...selectedIds, docId]);
    }
  };

  return (
    <div
      className={
        variant === 'minimal'
          ? 'pt-5 border-t border-slate-100 space-y-3'
          : 'border border-slate-200 rounded-xl p-3.5 bg-slate-50/60 space-y-2.5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
          <Paperclip className="w-4 h-4 text-slate-400" />
          <span>Documents &amp; Images</span>
          {selectedDocs.length > 0 && (
            <span className="text-slate-400 font-normal tabular-nums">({selectedDocs.length})</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {canUpload && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ALLOWED_DOCUMENT_ACCEPT}
                onChange={handleQuickUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5 text-slate-500" />}
                <span>{uploading ? 'Uploading...' : 'Upload'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowLibraryPicker(prev => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-blue-600 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>{showLibraryPicker ? 'Hide library' : 'From library'}</span>
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{uploadError}</span>
        </div>
      )}

      {selectedDocs.length > 0 ? (
        <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
          {selectedDocs.map(doc => (
            <div key={doc.id} className="px-3 py-2 flex items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-md overflow-hidden border border-slate-200/80 shrink-0">
                  <DocumentThumbnail doc={doc} className="w-full h-full" />
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-slate-800 truncate">{doc.title}</div>
                  <div className="text-[11px] text-slate-400 truncate tabular-nums">
                    {getFileExtensionLabel(doc.originalFilename)} · {formatFileSize(doc.fileSize)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => toggleDoc(doc.id)}
                aria-label={`Remove ${doc.title}`}
                className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-400">
          Attach flyers, permission slips, schedules, or photos from your device or library.
        </p>
      )}

      {showLibraryPicker && (
        <div className="border border-slate-200/80 rounded-xl p-3 space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter library files..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
            {filteredLibrary.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-slate-400">
                No files in the library match your filter.
              </div>
            ) : (
              filteredLibrary.map(doc => {
                const checked = selectedSet.has(doc.id);
                return (
                  <label
                    key={doc.id}
                    className="flex items-center justify-between gap-2 py-1.5 px-1.5 hover:bg-slate-50 rounded cursor-pointer text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDoc(doc.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="truncate font-medium text-slate-700">{doc.title}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                      {getFileExtensionLabel(doc.originalFilename)} · {formatFileSize(doc.fileSize)}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
