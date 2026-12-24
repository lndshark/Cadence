import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Users, X } from 'lucide-react';
import { CalendarEvent, VolunteerSlotInput } from '../types/ledger';
import { apiUpdateEventVolunteerConfig } from '../services/api';
import { getCategoryStyle } from '../utils/calendarCategories';

interface VolunteerShiftsModalProps {
  event: CalendarEvent | null;
  onClose: () => void;
  onSaved: (updatedEvent: CalendarEvent) => void;
  onShowToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

interface EditableSlotRow {
  localKey: string;
  id?: string | null;
  roleTitle: string;
  shiftTime: string;
  spotsNeeded: number;
  notes: string;
}

function makeLocalKey(): string {
  return `vrow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export const VolunteerShiftsModal: React.FC<VolunteerShiftsModalProps> = ({
  event,
  onClose,
  onSaved,
  onShowToast,
}) => {
  const [volunteerEnabled, setVolunteerEnabled] = useState(true);
  const [instructions, setInstructions] = useState('');
  const [slots, setSlots] = useState<EditableSlotRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!event) return;
    setVolunteerEnabled(Boolean(event.volunteerEnabled));
    setInstructions(event.volunteerInstructions || '');
    const existingSlots = event.volunteerSlots || [];
    if (existingSlots.length > 0) {
      setSlots(
        existingSlots.map(s => ({
          localKey: s.id || makeLocalKey(),
          id: s.id || null,
          roleTitle: s.roleTitle || '',
          shiftTime: s.shiftTime || '',
          spotsNeeded: Math.max(1, Number(s.spotsNeeded) || 1),
          notes: s.notes || '',
        }))
      );
    } else {
      setSlots([
        {
          localKey: makeLocalKey(),
          id: null,
          roleTitle: 'General Volunteer',
          shiftTime: '',
          spotsNeeded: 4,
          notes: '',
        },
      ]);
    }
    setError(null);
  }, [event]);

  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, saving, onClose]);

  if (!event) return null;

  const catStyle = getCategoryStyle(event.category);

  const handleToggleEnabled = () => {
    setVolunteerEnabled(prev => {
      const next = !prev;
      if (next && slots.length === 0) {
        setSlots([
          {
            localKey: makeLocalKey(),
            id: null,
            roleTitle: 'General Volunteer',
            shiftTime: '',
            spotsNeeded: 4,
            notes: '',
          },
        ]);
      }
      return next;
    });
  };

  const handleAddSlot = () => {
    setSlots(prev => [
      ...prev,
      {
        localKey: makeLocalKey(),
        id: null,
        roleTitle: '',
        shiftTime: '',
        spotsNeeded: 2,
        notes: '',
      },
    ]);
  };

  const handleUpdateSlot = (
    localKey: string,
    field: 'roleTitle' | 'shiftTime' | 'spotsNeeded' | 'notes',
    value: string | number
  ) => {
    setSlots(prev =>
      prev.map(row => (row.localKey === localKey ? { ...row, [field]: value } : row))
    );
  };

  const handleRemoveSlot = (localKey: string) => {
    setSlots(prev => prev.filter(row => row.localKey !== localKey));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const payloadSlots: VolunteerSlotInput[] = [];
    if (volunteerEnabled) {
      if (slots.length === 0) {
        setError('Add at least one volunteer role, or turn volunteer signups off.');
        return;
      }
      for (const row of slots) {
        const title = row.roleTitle.trim();
        if (!title) {
          setError('Each volunteer role needs a title.');
          return;
        }
        const spots = Math.max(1, Math.min(500, Math.round(Number(row.spotsNeeded) || 1)));
        payloadSlots.push({
          id: row.id || undefined,
          roleTitle: title,
          shiftTime: row.shiftTime.trim() || null,
          spotsNeeded: spots,
          notes: row.notes.trim() || null,
        });
      }
    }

    setSaving(true);
    try {
      const updated = await apiUpdateEventVolunteerConfig(event.id, {
        volunteerEnabled,
        volunteerInstructions: volunteerEnabled ? instructions.trim() || null : null,
        volunteerSlots: volunteerEnabled ? payloadSlots : [],
      });
      onSaved(updated);
      onShowToast?.('Volunteer shifts updated.', 'success');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to update volunteer shifts.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => !saving && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Manage volunteer shifts"
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className={`h-1 w-full shrink-0 ${catStyle.dot}`} aria-hidden="true" />

        <div className="px-7 pt-6 pb-4 flex items-start justify-between gap-4 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-700">
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>Volunteer Management</span>
            </div>
            <h3 className="text-lg font-semibold tracking-tight text-slate-900 mt-0.5 truncate">
              {event.title}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure volunteer roles, spots needed, and coordinator instructions for this event.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close volunteer shifts editor"
            className="p-2 -mr-2 -mt-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="px-7 py-6 space-y-5 overflow-y-auto flex-1">
            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200/80 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-900">Enable volunteer signups</div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Allow families to sign up for roles on the Calendar and Volunteer pages.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={volunteerEnabled}
                onClick={handleToggleEnabled}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  volunteerEnabled ? 'bg-blue-600' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                    volunteerEnabled ? 'translate-x-5.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {volunteerEnabled && (
              <>
                <div className="pt-4 border-t border-slate-100">
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    Volunteer instructions <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={instructions}
                    onChange={e => setInstructions(e.target.value)}
                    placeholder="Check-in time, parking notes, dress code, or point of contact..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 resize-y"
                  />
                </div>

                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600">
                      Roles &amp; shifts ({slots.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddSlot}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add role</span>
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 border-t border-slate-100">
                    {slots.map(slot => (
                      <div key={slot.localKey} className="py-3.5 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                          <div className="sm:col-span-6">
                            <input
                              type="text"
                              required
                              maxLength={120}
                              value={slot.roleTitle}
                              onChange={e =>
                                handleUpdateSlot(slot.localKey, 'roleTitle', e.target.value)
                              }
                              placeholder="Role title (e.g., Chaperone, Pit Crew)"
                              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <input
                              type="text"
                              maxLength={100}
                              value={slot.shiftTime}
                              onChange={e =>
                                handleUpdateSlot(slot.localKey, 'shiftTime', e.target.value)
                              }
                              placeholder="Shift time (optional)"
                              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                          </div>
                          <div className="sm:col-span-2 flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              required
                              value={slot.spotsNeeded}
                              onChange={e =>
                                handleUpdateSlot(
                                  slot.localKey,
                                  'spotsNeeded',
                                  Math.max(1, parseInt(e.target.value, 10) || 1)
                                )
                              }
                              aria-label="Spots needed"
                              title="Spots needed"
                              className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm text-slate-900 tabular-nums text-center focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                            />
                            {slots.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveSlot(slot.localKey)}
                                title="Remove role"
                                aria-label="Remove role"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="text"
                          maxLength={300}
                          value={slot.notes}
                          onChange={e => handleUpdateSlot(slot.localKey, 'notes', e.target.value)}
                          placeholder="Role notes (optional)"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200/80 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="px-7 py-4 bg-slate-50/40 border-t border-slate-100 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium shadow-xs transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save shifts'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
