import React, { useState } from 'react';
import {
  Pin,
  PinOff,
  Tag,
  MessageSquare,
  Lock,
  Plus,
  Trash2,
  Edit2,
  Check,
  X,
  AlertCircle,
  Clock,
  User as UserIcon,
  ChevronDown,
  Sparkles,
} from 'lucide-react';
import { User, Student, UserNote } from '../types/ledger';
import {
  apiAddUserNote,
  apiUpdateUserNote,
  apiTogglePinUserNote,
  apiDeleteUserNote,
} from '../services/api';
import { formatDateTime } from '../utils/formatters';

interface QuickNotesSectionProps {
  user: User;
  activeUser: User;
  students?: Student[];
  onReloadData?: () => Promise<void>;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const STATUS_TAGS = [
  { label: 'Payment Plan', bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' },
  { label: 'Pending Payment', bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  { label: 'Financial Aid', bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  { label: 'Follow-Up Required', bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200' },
  { label: 'Disputed Balance', bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  { label: 'In Good Standing', bg: 'bg-teal-50', text: 'text-teal-700', border: 'border-teal-200' },
  { label: 'General Note', bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200' },
];

export const getStatusTagStyle = (tag?: string) => {
  const match = STATUS_TAGS.find(t => t.label.toLowerCase() === (tag || '').toLowerCase());
  if (match) return match;
  return { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200' };
};

export const QuickNotesSection: React.FC<QuickNotesSectionProps> = ({
  user,
  activeUser,
  students = [],
  onReloadData,
  showToast,
}) => {
  const [isComposing, setIsComposing] = useState(false);
  const [noteContent, setNoteContent] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('General Note');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [isPinned, setIsPinned] = useState(true); // Default to pinned for immediate visibility
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Editing state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editTag, setEditTag] = useState('');
  const [editStudentId, setEditStudentId] = useState('');
  const [editIsPinned, setEditIsPinned] = useState(false);

  // Deletion confirmation state (inline, avoids window.confirm which is blocked in iframes)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Filter state
  const [filterStudent, setFilterStudent] = useState<string>('all');
  const [filterTag, setFilterTag] = useState<string>('all');

  const notes = user.notes || [];

  const pinnedNotes = notes.filter(n => n.isPinned);
  const unpinnedNotes = notes.filter(n => !n.isPinned);

  const filteredNotes = notes.filter(n => {
    const matchStudent = filterStudent === 'all' || (n.studentId || 'family') === filterStudent;
    const matchTag = filterTag === 'all' || (n.statusTag || 'General Note') === filterTag;
    return matchStudent && matchTag;
  });

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) {
      showToast?.('Please enter note content', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      await apiAddUserNote(user.id, {
        content: noteContent.trim(),
        statusTag: selectedTag,
        isPinned,
        studentId: selectedStudentId || null,
        authorId: activeUser.id,
        authorName: activeUser.name,
      });

      setNoteContent('');
      setIsComposing(false);
      showToast?.(
        isPinned ? 'Internal note pinned to student profile!' : 'Internal note saved successfully',
        'success'
      );
      if (onReloadData) await onReloadData();
    } catch (err: any) {
      showToast?.(err.message || 'Failed to save note', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartEdit = (note: UserNote) => {
    setEditingNoteId(note.id);
    setEditContent(note.content);
    setEditTag(note.statusTag || 'General Note');
    setEditStudentId(note.studentId || '');
    setEditIsPinned(note.isPinned);
  };

  const handleSaveEdit = async (noteId: string) => {
    if (!editContent.trim()) {
      showToast?.('Note content cannot be empty', 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      await apiUpdateUserNote(user.id, noteId, {
        content: editContent.trim(),
        statusTag: editTag,
        isPinned: editIsPinned,
        studentId: editStudentId || null,
        authorName: activeUser.name,
      });

      setEditingNoteId(null);
      showToast?.('Note updated', 'success');
      if (onReloadData) await onReloadData();
    } catch (err: any) {
      showToast?.(err.message || 'Failed to update note', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTogglePin = async (note: UserNote) => {
    try {
      const newPinned = !note.isPinned;
      await apiTogglePinUserNote(user.id, note.id, newPinned, activeUser.name);
      showToast?.(
        newPinned ? 'Note pinned to top of profile' : 'Note unpinned',
        'info'
      );
      if (onReloadData) await onReloadData();
    } catch (err: any) {
      showToast?.(err.message || 'Failed to update pin state', 'error');
    }
  };

  const handleDeleteConfirm = async (noteId: string) => {
    try {
      setIsDeleting(true);
      setConfirmDeleteId(null);
      await apiDeleteUserNote(user.id, noteId, activeUser.name);
      showToast?.('Internal note deleted successfully', 'success');
      if (onReloadData) await onReloadData();
    } catch (err: any) {
      showToast?.(err.message || 'Failed to delete note', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const getStudentName = (sid?: string | null) => {
    if (!sid) return 'Family / Account-Level';
    const found = students.find(s => s.id === sid);
    return found ? found.name : 'Linked Student';
  };

  return (
    <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 space-y-5">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
              <Pin className="w-4 h-4 fill-amber-500 text-amber-600" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-800">Quick Notes</h3>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                  <Lock className="w-2.5 h-2.5" /> Staff Internal
                </span>
                {pinnedNotes.length > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white shadow-xs">
                    <Pin className="w-2.5 h-2.5 fill-white" /> {pinnedNotes.length} Pinned
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Pin comments on student account status, fee plans, or staff reminders
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsComposing(prev => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all shadow-xs ${
              isComposing
                ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                : 'bg-indigo-600 text-white hover:bg-indigo-700'
            }`}
          >
            {isComposing ? (
              <>
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>New Quick Note</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Quick Compose Form */}
      {isComposing && (
        <form
          onSubmit={handleCreateNote}
          className="bg-slate-50 rounded-xl p-4 border border-indigo-100 shadow-inner space-y-3.5 animate-in fade-in duration-200"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />
              <span>Create Internal Comment</span>
            </span>
            <span className="text-[11px] text-slate-400">
              Visible to administrators only
            </span>
          </div>

          <textarea
            value={noteContent}
            onChange={e => setNoteContent(e.target.value)}
            placeholder="Write internal note about account status (e.g. 'Guardian agreed to $50 monthly installment starting Nov 1', 'Scholarship application submitted to booster club', 'Follow up after next rehearsal')..."
            rows={3}
            className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-lg p-3 outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 resize-none transition-all placeholder:text-slate-400"
            autoFocus
          />

          {/* Configuration controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {/* Account Status Tag */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Account Status Tag
              </label>
              <select
                value={selectedTag}
                onChange={e => setSelectedTag(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500 font-medium"
              >
                {STATUS_TAGS.map(t => (
                  <option key={t.label} value={t.label}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Target Student */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Associated Student
              </label>
              <select
                value={selectedStudentId}
                onChange={e => setSelectedStudentId(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500 font-medium"
              >
                <option value="">All Students (Account-Level)</option>
                {students.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.schoolLevel})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Pin toggle and submit button */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
            <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-slate-700 font-semibold">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={e => setIsPinned(e.target.checked)}
                className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300"
              />
              <span className="flex items-center gap-1.5">
                <Pin className={`w-3.5 h-3.5 ${isPinned ? 'text-amber-600 fill-amber-500' : 'text-slate-400'}`} />
                <span>Pin to top of student profile</span>
              </span>
            </label>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  setIsComposing(false);
                  setNoteContent('');
                }}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-800 font-medium rounded-lg hover:bg-slate-200/60 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !noteContent.trim()}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Saving...' : 'Save Quick Note'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter / Search Bar if notes exist */}
      {notes.length > 3 && (
        <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
          <span className="text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            Filter:
          </span>
          {students.length > 1 && (
            <select
              value={filterStudent}
              onChange={e => setFilterStudent(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 outline-none"
            >
              <option value="all">All Students</option>
              <option value="family">Family / Account-Level</option>
              {students.map(s => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={filterTag}
            onChange={e => setFilterTag(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 outline-none"
          >
            <option value="all">All Status Tags</option>
            {STATUS_TAGS.map(t => (
              <option key={t.label} value={t.label}>
                {t.label}
              </option>
            ))}
          </select>

          {(filterStudent !== 'all' || filterTag !== 'all') && (
            <button
              onClick={() => {
                setFilterStudent('all');
                setFilterTag('all');
              }}
              className="text-slate-400 hover:text-slate-700 p-1 text-xs"
              title="Reset note filters"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Notes Display */}
      {notes.length === 0 ? (
        <div className="text-center py-8 px-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
          <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-2.5">
            <MessageSquare className="w-5 h-5" />
          </div>
          <p className="text-xs font-semibold text-slate-700 mb-1">
            No internal notes recorded yet
          </p>
          <p className="text-[11px] text-slate-400 max-w-sm mx-auto mb-3">
            Use Quick Notes to pin agreements, payment arrangement plans, and internal comments for administrators.
          </p>
          <button
            onClick={() => setIsComposing(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-semibold transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add First Note</span>
          </button>
        </div>
      ) : filteredNotes.length === 0 ? (
        <div className="text-center py-6 text-slate-400 text-xs">
          No notes match your filter criteria.
        </div>
      ) : (
        <div className="space-y-3">
          {/* Render Notes (Sorted by Pinned First) */}
          {filteredNotes.map(note => {
            const isEditing = editingNoteId === note.id;
            const tagStyle = getStatusTagStyle(note.statusTag);
            const studentLabel = getStudentName(note.studentId);

            if (isEditing) {
              return (
                <div
                  key={note.id}
                  className="bg-amber-50/40 rounded-xl p-4 border border-amber-300 shadow-sm space-y-3"
                >
                  <div className="flex justify-between items-center text-xs font-bold text-slate-700">
                    <span className="flex items-center gap-1">
                      <Edit2 className="w-3.5 h-3.5 text-amber-600" /> Edit Note
                    </span>
                    <button
                      onClick={() => setEditingNoteId(null)}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <textarea
                    value={editContent}
                    onChange={e => setEditContent(e.target.value)}
                    rows={3}
                    className="w-full text-xs text-slate-800 bg-white border border-slate-300 rounded-lg p-2.5 outline-none focus:border-indigo-500"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        Status Tag
                      </label>
                      <select
                        value={editTag}
                        onChange={e => setEditTag(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-md p-1.5 text-xs text-slate-700"
                      >
                        {STATUS_TAGS.map(t => (
                          <option key={t.label} value={t.label}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                        Student
                      </label>
                      <select
                        value={editStudentId}
                        onChange={e => setEditStudentId(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-md p-1.5 text-xs text-slate-700"
                      >
                        <option value="">Family / Account-Level</option>
                        {students.map(s => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editIsPinned}
                        onChange={e => setEditIsPinned(e.target.checked)}
                        className="w-4 h-4 rounded text-amber-600"
                      />
                      <span className="flex items-center gap-1">
                        <Pin className="w-3 h-3 text-amber-600" /> Pin note
                      </span>
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setEditingNoteId(null)}
                        className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(note.id)}
                        disabled={isSubmitting}
                        className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shadow-xs"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={note.id}
                className={`group rounded-xl p-4 transition-all duration-150 ${
                  note.isPinned
                    ? 'bg-amber-50/60 border-2 border-amber-300 shadow-sm'
                    : 'bg-slate-50/70 hover:bg-slate-50 border border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Left: Badges and author */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {note.isPinned && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500 text-white shadow-xs">
                        <Pin className="w-2.5 h-2.5 fill-white" /> PINNED
                      </span>
                    )}

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${tagStyle.bg} ${tagStyle.text} ${tagStyle.border}`}
                    >
                      <Tag className="w-2.5 h-2.5" />
                      {note.statusTag || 'General'}
                    </span>

                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                      <UserIcon className="w-2.5 h-2.5 text-slate-400" />
                      {studentLabel}
                    </span>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    {confirmDeleteId === note.id ? (
                      <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-xl text-2xs animate-in fade-in">
                        <span className="text-rose-800 font-bold">Delete?</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteConfirm(note.id)}
                          disabled={isDeleting}
                          className="px-2 py-0.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold rounded-md shadow-2xs transition-colors"
                        >
                          {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-0.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-md transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleTogglePin(note)}
                          className={`p-1.5 rounded-lg text-xs transition-colors ${
                            note.isPinned
                              ? 'text-amber-700 hover:bg-amber-100/80'
                              : 'text-slate-400 hover:text-amber-600 hover:bg-slate-200/60'
                          }`}
                          title={note.isPinned ? 'Unpin this note' : 'Pin note to top of profile'}
                        >
                          {note.isPinned ? (
                            <PinOff className="w-3.5 h-3.5" />
                          ) : (
                            <Pin className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleStartEdit(note)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-200/60 rounded-lg transition-colors"
                          title="Edit note"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(note.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Delete note"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Content */}
                <div className="mt-2 text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-normal">
                  {note.content}
                </div>

                {/* Metadata footer */}
                <div className="mt-2.5 pt-2 border-t border-slate-200/50 flex flex-wrap items-center justify-between text-[11px] text-slate-400">
                  <span className="font-medium text-slate-500">
                    By {note.authorName}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatDateTime(note.createdAt)}
                    {note.updatedAt && note.updatedAt !== note.createdAt && (
                      <span className="text-[10px] text-slate-400">(edited)</span>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
