import { useEffect, useState } from 'react';
import { apiFetchDocumentBlob } from '../services/api';
import { DocumentItem } from '../types/ledger';

export const DOCUMENT_CATEGORIES = [
  'General',
  'Flyer / Poster',
  'Permission Slip',
  'Schedule / Itinerary',
  'Fundraiser Packet',
  'Form / Handbook',
  'Photo',
  'Other',
] as const;

export const ALLOWED_DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif';

const blobUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

export async function getDocumentObjectUrl(documentId: string): Promise<string> {
  const cached = blobUrlCache.get(documentId);
  if (cached) return cached;

  const existingPromise = inFlightRequests.get(documentId);
  if (existingPromise) return existingPromise;

  const promise = apiFetchDocumentBlob(documentId, false)
    .then(blob => {
      const url = URL.createObjectURL(blob);
      blobUrlCache.set(documentId, url);
      inFlightRequests.delete(documentId);
      return url;
    })
    .catch(err => {
      inFlightRequests.delete(documentId);
      throw err;
    });

  inFlightRequests.set(documentId, promise);
  return promise;
}

export function revokeDocumentObjectUrl(documentId: string): void {
  const url = blobUrlCache.get(documentId);
  if (url) {
    URL.revokeObjectURL(url);
    blobUrlCache.delete(documentId);
  }
}

export function useDocumentPreviewUrl(documentId: string | null | undefined, enabled = true): {
  url: string | null;
  loading: boolean;
  error: string | null;
} {
  const [url, setUrl] = useState<string | null>(() =>
    documentId && enabled ? blobUrlCache.get(documentId) || null : null
  );
  const [loading, setLoading] = useState<boolean>(() =>
    Boolean(documentId && enabled && !blobUrlCache.get(documentId))
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!documentId || !enabled) {
      setUrl(null);
      setLoading(false);
      setError(null);
      return;
    }

    const cached = blobUrlCache.get(documentId);
    if (cached) {
      setUrl(cached);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    getDocumentObjectUrl(documentId)
      .then(objectUrl => {
        if (!cancelled) {
          setUrl(objectUrl);
          setLoading(false);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err?.message || 'Unable to load preview');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [documentId, enabled]);

  return { url, loading, error };
}

export async function downloadDocumentFile(doc: Pick<DocumentItem, 'id' | 'originalFilename' | 'title'>): Promise<void> {
  const blob = await apiFetchDocumentBlob(doc.id, true);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = doc.originalFilename || `${doc.title || 'document'}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

export function formatFileSize(bytes: number): string {
  const size = Number(bytes || 0);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileExtensionLabel(filename: string): string {
  const parts = String(filename || '').split('.');
  if (parts.length < 2) return 'FILE';
  return parts[parts.length - 1].toUpperCase().slice(0, 5);
}

export function isPdfDocument(doc: Pick<DocumentItem, 'mimeType' | 'originalFilename'>): boolean {
  return (
    doc.mimeType === 'application/pdf' ||
    String(doc.originalFilename || '').toLowerCase().endsWith('.pdf')
  );
}
