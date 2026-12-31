import React, { useState, useEffect } from 'react';
import { User, ActivityLog } from '../types';
import { deleteLog, Game, updateLog } from '../services/dataService';
import { BONUS_ACTIVITIES, CHALLENGE } from '../challenge.config';
import { addDays, minDate, todayIn } from '../shared/challenge';
import {
  Pencil,
  Trash2,
  X,
  Check,
  Calendar,
  Footprints,
  Activity,
  ChevronDown,
  ChevronUp,
  AlertCircle
} from 'lucide-react';

interface MyEntriesProps {
  user: User;
  game: Game;
  onChanged: () => Promise<void>;
}

const ACTIVITY_TYPES = [
  'Walking',
  'Running',
  ...BONUS_ACTIVITIES.map(b => b.type)
];

const MyEntries: React.FC<MyEntriesProps> = ({ user, game, onChanged }) => {
  const entries: ActivityLog[] = game.logs.filter((l) => l.user_id === user.id).sort((a, b) => b.date_logged.localeCompare(a.date_logged) || b.id - a.id);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  // Edit form state
  const [editSteps, setEditSteps] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editActivityType, setEditActivityType] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Grouping
  const [expandedDates, setExpandedDates] = useState<Set<string>>(() => new Set([todayIn(), addDays(todayIn(), -1)]));

  const startEdit = (entry: ActivityLog) => {
    setEditingId(entry.id);
    setEditSteps(entry.step_count.toString());
    setEditDate(entry.date_logged);
    setEditActivityType(entry.activity_type);
    setDeleteConfirmId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditSteps('');
    setEditDate('');
    setEditActivityType('');
  };

  const handleUpdate = async (entryId: number) => {
    if (isSubmitting || !editSteps || !editDate || !editActivityType) return;
    setIsSubmitting(true);

    try {
      await updateLog(entryId, parseInt(editSteps), editActivityType, editDate);
      await onChanged();
      cancelEdit();
    } catch (err: any) {
      alert(err.message);
    }
    setIsSubmitting(false);
  };

  const handleDelete = async (entryId: number) => {
    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      await deleteLog(entryId);
      await onChanged();
      setDeleteConfirmId(null);
    } catch (err: any) {
      alert(err.message);
    }
    setIsSubmitting(false);
  };

  const toggleDateExpand = (date: string) => {
    const newExpanded = new Set(expandedDates);
    if (newExpanded.has(date)) {
      newExpanded.delete(date);
    } else {
      newExpanded.add(date);
    }
    setExpandedDates(newExpanded);
  };

  // Group entries by date
  const groupedEntries = entries.reduce((acc, entry) => {
    const date = entry.date_logged;
    if (!acc[date]) {
      acc[date] = [];
    }
    acc[date].push(entry);
    return acc;
  }, {} as Record<string, ActivityLog[]>);

  const sortedDates = Object.keys(groupedEntries).sort((a, b) =>
    new Date(b).getTime() - new Date(a).getTime()
  );

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr + 'T12:00:00');
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Denver' });
    const yesterdayDate = new Date(Date.now() - 86400000);
    const yesterdayStr = yesterdayDate.toLocaleDateString('en-CA', { timeZone: 'America/Denver' });

    if (dateStr === todayStr) {
      return 'Today';
    }
    if (dateStr === yesterdayStr) {
      return 'Yesterday';
    }

    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
  };

  const getActivityIcon = (type: string) => {
    if (type.startsWith('Bonus:')) {
      return '🎯';
    }
    if (type === 'Running') {
      return '🏃';
    }
    if (type.includes('Workout')) {
      return '💪';
    }
    return '🚶';
  };

  const totalSteps = entries.reduce((sum, e) => sum + e.step_count, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white card">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-bold text-navy flex items-center">
              <Activity className="mr-2 text-sky-deep" size={24} />
              My Activity Log
            </h2>
            <p className="text-sm text-navy/60 mt-1">
              View and manage all your logged entries
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold text-sky-deep">
              {totalSteps.toLocaleString()}
            </div>
            <div className="text-xs text-navy/60 uppercase tracking-wider">
              Total Steps
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-sm text-navy/60 bg-gray-50 rounded-xl p-3">
          <span>{entries.length} entries</span>
          <span>{sortedDates.length} days logged</span>
        </div>
      </div>

      {/* Entries by Date */}
      {entries.length === 0 ? (
        <div className="bg-white rounded-2xl p-8 shadow-sm border border-gray-100 text-center">
          <div className="text-4xl mb-3">📝</div>
          <h3 className="text-lg font-bold text-navy mb-1">No entries yet</h3>
          <p className="text-navy/60 text-sm">
            Start logging your activities from the Dashboard!
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sortedDates.map(date => {
            const dateEntries = groupedEntries[date];
            const dayTotal = dateEntries.reduce((sum, e) => sum + e.step_count, 0);
            const isExpanded = expandedDates.has(date);

            return (
              <div key={date} className="bg-white rounded-3xl shadow-[0_2px_0_#dbe8ef] overflow-hidden">
                {/* Date Header - Clickable */}
                <button
                  onClick={() => toggleDateExpand(date)}
                  className="w-full flex items-center justify-between p-4 hover:bg-gray-50 transition-colors"
                >
                  <div className="flex items-center">
                    <Calendar size={18} className="text-navy/60 mr-3" />
                    <div className="text-left">
                      <div className="font-bold text-navy">{formatDate(date)}</div>
                      <div className="text-xs text-navy/60">{dateEntries.length} {dateEntries.length === 1 ? 'entry' : 'entries'}</div>
                    </div>
                  </div>
                  <div className="flex items-center">
                    <div className="text-right mr-3">
                      <div className="font-bold text-sky-deep">{dayTotal.toLocaleString()}</div>
                      <div className="text-xs text-navy/60">steps</div>
                    </div>
                    {isExpanded ? (
                      <ChevronUp size={20} className="text-navy/60" />
                    ) : (
                      <ChevronDown size={20} className="text-navy/60" />
                    )}
                  </div>
                </button>

                {/* Entries List */}
                {isExpanded && (
                  <div className="border-t border-gray-100">
                    {dateEntries.map(entry => (
                      <div
                        key={entry.id}
                        className={`p-4 border-b border-gray-50 last:border-b-0 ${
                          editingId === entry.id ? 'bg-sky-pale' : ''
                        }`}
                      >
                        {editingId === entry.id ? (
                          // Edit Mode
                          <div className="space-y-3">
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-sm font-bold text-sky-deep">Editing Entry</span>
                              <button
                                onClick={cancelEdit}
                                className="text-navy/60 hover:text-gray-600"
                              >
                                <X size={18} />
                              </button>
                            </div>

                            {/* Steps Input */}
                            <div>
                              <label className="block text-xs font-bold text-navy/60 mb-1">Steps</label>
                              <input
                                type="number"
                                value={editSteps}
                                onChange={(e) => setEditSteps(e.target.value)}
                                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-sky outline-none"
                              />
                            </div>

                            {/* Date Input */}
                            <div>
                              <label className="block text-xs font-bold text-navy/60 mb-1">Date</label>
                              <input
                                type="date"
                                value={editDate}
                                onChange={(e) => setEditDate(e.target.value)}
                                min={CHALLENGE.start}
                                max={minDate(todayIn(), CHALLENGE.end)}
                                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-sky outline-none"
                              />
                            </div>

                            {/* Activity Type */}
                            <div>
                              <label className="block text-xs font-bold text-navy/60 mb-1">Activity Type</label>
                              <select
                                value={editActivityType}
                                onChange={(e) => setEditActivityType(e.target.value)}
                                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-sky outline-none"
                              >
                                {ACTIVITY_TYPES.map(type => (
                                  <option key={type} value={type}>{type}</option>
                                ))}
                                {/* Also allow current value if not in list (e.g., custom workouts) */}
                                {!ACTIVITY_TYPES.includes(editActivityType) && (
                                  <option value={editActivityType}>{editActivityType}</option>
                                )}
                              </select>
                            </div>

                            {/* Save/Cancel Buttons */}
                            <div className="flex gap-2 pt-2">
                              <button
                                onClick={() => handleUpdate(entry.id)}
                                disabled={isSubmitting}
                                className="flex-1 bg-sky-deep text-white py-2 rounded-lg font-bold text-sm hover:bg-navy disabled:opacity-50 flex items-center justify-center"
                              >
                                <Check size={16} className="mr-1" />
                                {isSubmitting ? 'Saving...' : 'Save Changes'}
                              </button>
                              <button
                                onClick={cancelEdit}
                                className="px-4 py-2 border border-gray-200 rounded-lg text-gray-600 text-sm hover:bg-gray-50"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : deleteConfirmId === entry.id ? (
                          // Delete Confirmation
                          <div className="bg-red-50 rounded-xl p-4">
                            <div className="flex items-start">
                              <AlertCircle className="text-red-500 mr-3 flex-shrink-0" size={20} />
                              <div className="flex-1">
                                <p className="text-sm font-bold text-red-800 mb-1">Delete this entry?</p>
                                <p className="text-xs text-red-600 mb-3">
                                  This will remove {entry.step_count.toLocaleString()} steps from your total. This cannot be undone.
                                </p>
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => handleDelete(entry.id)}
                                    disabled={isSubmitting}
                                    className="bg-red-500 text-white px-4 py-1.5 rounded-lg text-sm font-bold hover:bg-red-600 disabled:opacity-50"
                                  >
                                    {isSubmitting ? 'Deleting...' : 'Yes, Delete'}
                                  </button>
                                  <button
                                    onClick={() => setDeleteConfirmId(null)}
                                    className="px-4 py-1.5 border border-gray-200 rounded-lg text-gray-600 text-sm hover:bg-white"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : (
                          // Normal View
                          <div className="flex items-center justify-between">
                            <div className="flex items-center">
                              <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center text-lg mr-3">
                                {getActivityIcon(entry.activity_type)}
                              </div>
                              <div>
                                <div className="font-bold text-navy">
                                  {entry.step_count.toLocaleString()} steps
                                </div>
                                <div className="text-xs text-navy/60">
                                  {entry.activity_type}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => startEdit(entry)}
                                className="p-2 text-navy/60 hover:text-sky-deep hover:bg-sky-pale rounded-lg transition-colors"
                                title="Edit entry"
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                onClick={() => {
                                  setDeleteConfirmId(entry.id);
                                  setEditingId(null);
                                }}
                                className="p-2 text-navy/60 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                title="Delete entry"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyEntries;
