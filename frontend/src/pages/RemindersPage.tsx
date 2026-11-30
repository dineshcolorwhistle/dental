import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  Plus,
  Search,
  List,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
  XCircle,
  Trash2,
  Edit3,
  Eye,
  X,
  Loader2,
  AlertCircle,
  RefreshCw,
  User,
  ArrowUpDown,
  RotateCcw,
} from 'lucide-react';
import {
  reminderService,
  type ReminderItem,
  type AssignableUser,
  type CreateReminderPayload,
  type UpdateReminderPayload,
} from '../services';
import { useAuth } from '../context';
import { Pagination, SearchableSelect, RecurrencePanel } from '../components';
import toast from 'react-hot-toast';
import {
  formatDate,
  formatDateTime,
  normalizeCalendarDate,
  getTodayKeyInTz,
  getDateKeyInTz,
  isOneTimeReminderPast,
} from '../utils/dateUtils';
import { getOccurrenceKeys } from '../utils/recurrence.util';

type ViewMode = 'list' | 'calendar';
type CalendarViewMode = 'month' | 'week' | 'day';
type StatusFilter = 'ALL' | 'PENDING' | 'COMPLETED' | 'CANCELLED';
type PriorityFilter = 'ALL' | 'HIGH' | 'MEDIUM' | 'LOW';

const PRIORITY_CONFIG: Record<string, { color: string; bg: string; border: string }> = {
  LOW: { color: 'var(--success-text)', bg: 'var(--success-bg)', border: 'var(--success-border)' },
  MEDIUM: { color: 'var(--warning-text)', bg: 'var(--warning-bg)', border: 'var(--warning-border)' },
  HIGH: { color: 'var(--danger-text)', bg: 'var(--danger-bg)', border: 'var(--danger-border)' },
};

const STATUS_CONFIG: Record<string, { color: string; bg: string; border: string; icon: React.ReactNode }> = {
  PENDING: { color: 'var(--warning-text)', bg: 'var(--warning-bg)', border: 'var(--warning-border)', icon: <Clock size={12} /> },
  COMPLETED: { color: 'var(--success-text)', bg: 'var(--success-bg)', border: 'var(--success-border)', icon: <CheckCircle2 size={12} /> },
  CANCELLED: { color: 'var(--danger-text)', bg: 'var(--danger-bg)', border: 'var(--danger-border)', icon: <XCircle size={12} /> },
};

const toNoonDate = (d: Date): Date =>
  new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0));

const getLocalDateKey = (d: Date): string => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getTodayDateString = (tz?: string): string => {
  return getTodayKeyInTz(tz || 'America/Mexico_City');
};

const getMaxAllowedDate = (): string => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 3);
  return d.toISOString().slice(0, 10);
};

const getReminderOccurrences = (r: ReminderItem): string[] => {
  const startKey = (r.startDate || r.reminderDate || r.createdAt).slice(0, 10);
  let weeklyDaysList: number[] | undefined;
  if (r.weeklyDays) {
    try {
      weeklyDaysList = typeof r.weeklyDays === 'string' ? JSON.parse(r.weeklyDays) : r.weeklyDays;
    } catch {
      weeklyDaysList = undefined;
    }
  }

  const maxCount =
    r.endType === 'AFTER' && r.endAfterOccurrences
      ? r.endAfterOccurrences
      : r.endType === 'ON_DATE'
        ? 50
        : 15;

  return Array.from(
    getOccurrenceKeys(
      {
        recurrence: r.recurrence,
        startDate: startKey,
        repeatInterval: r.repeatInterval || 1,
        endType: (r.endType as 'ON_DATE' | 'AFTER' | 'NEVER') || 'NEVER',
        endDate: r.endDate ? r.endDate.slice(0, 10) : undefined,
        endAfterOccurrences: r.endAfterOccurrences ?? undefined,
        weeklyDays: weeklyDaysList,
        monthlyPattern: (r.monthlyPattern as 'DAY_OF_MONTH' | 'POSITIONAL_WEEKDAY') || undefined,
        monthlyDayOfMonth: r.monthlyDayOfMonth ?? undefined,
        monthlyWeekPosition: (r.monthlyWeekPosition as 'FIRST' | 'SECOND' | 'THIRD' | 'FOURTH' | 'LAST') || undefined,
        monthlyWeekDay: r.monthlyWeekDay ?? undefined,
      },
      0,
      maxCount,
    ),
  );
};

const getReminderCompletedCount = (r: ReminderItem, tz?: string): number => {
  if (r.recurrence === 'ONE_TIME') {
    return r.status === 'COMPLETED' ? 1 : 0;
  }
  if (r.status === 'COMPLETED') {
    return r.endAfterOccurrences || r.completedOccurrences || 0;
  }

  const userTz = tz || 'America/Mexico_City';
  const todayKey = getTodayKeyInTz(userTz);
  const lastNotifiedKey = r.lastNotifiedAt
    ? getDateKeyInTz(new Date(r.lastNotifiedAt), userTz)
    : null;

  const occurrences = getReminderOccurrences(r);
  const pastCount = occurrences.filter((k) => k < todayKey).length;
  const todayCount = occurrences.includes(todayKey) && lastNotifiedKey === todayKey ? 1 : 0;
  return Math.max(r.completedOccurrences || 0, pastCount + todayCount);
};

const getReminderDisplayDate = (r: ReminderItem, tz?: string): string => {
  if (r.recurrence === 'ONE_TIME' || r.status !== 'PENDING') {
    return r.reminderDate || '';
  }

  const userTz = tz || 'America/Mexico_City';
  const todayKey = getTodayKeyInTz(userTz);
  const lastNotifiedKey = r.lastNotifiedAt
    ? getDateKeyInTz(new Date(r.lastNotifiedAt), userTz)
    : null;

  const occurrences = getReminderOccurrences(r);
  if (occurrences.length === 0) return r.reminderDate || '';

  if (occurrences.includes(todayKey)) {
    if (lastNotifiedKey === todayKey) {
      const next = occurrences.find((k) => k > todayKey);
      return next ? `${next}T12:00:00.000Z` : r.reminderDate || '';
    }
    return `${todayKey}T12:00:00.000Z`;
  }

  const next = occurrences.find((k) => k > todayKey);
  return next ? `${next}T12:00:00.000Z` : r.reminderDate || '';
};

interface ReminderFormState {
  title: string;
  description: string;
  category: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  reminderDate: string;
  reminderTime: string;
  recurrence: 'ONE_TIME' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  assigneeIds: string[];
  repeatInterval: number;
  endType: 'ON_DATE' | 'AFTER' | 'NEVER';
  endDate: string;
  endAfterOccurrences: number;
  weeklyDays: number[];
  monthlyPattern: 'DAY_OF_MONTH' | 'POSITIONAL_WEEKDAY';
  monthlyDayOfMonth: number;
  monthlyWeekPosition: 'FIRST' | 'SECOND' | 'THIRD' | 'FOURTH' | 'LAST';
  monthlyWeekDay: number;
}

const INITIAL_FORM: ReminderFormState = {
  title: '',
  description: '',
  category: '',
  priority: 'MEDIUM',
  reminderDate: getTodayDateString(),
  reminderTime: '09:00',
  recurrence: 'ONE_TIME',
  assigneeIds: [],
  repeatInterval: 1,
  endType: 'ON_DATE',
  endDate: '',
  endAfterOccurrences: 10,
  weeklyDays: [],
  monthlyPattern: 'DAY_OF_MONTH',
  monthlyDayOfMonth: 1,
  monthlyWeekPosition: 'LAST',
  monthlyWeekDay: 1,
};

export function RemindersPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();

  const isAdmin = user?.role === 'ADMIN';
  const isOwner = user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN';
  const canCreate = isAdmin;
  const canEdit = isAdmin;
  const canDelete = isOwner;

  // Data
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [loading, setLoading] = useState(true);

  // Views & Pagination
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>('month');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [currentPage, setCurrentPage] = useState(0);
  const PAGE_SIZE = 10;

  // Sorting
  const [sortField, setSortField] = useState<'title' | 'reminderDate' | 'priority' | 'status' | 'createdAt'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPriority, setFilterPriority] = useState<PriorityFilter>('ALL');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('ALL');

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showViewModal, setShowViewModal] = useState(false);
  const [editingReminder, setEditingReminder] = useState<ReminderItem | null>(null);
  const [deletingReminder, setDeletingReminder] = useState<ReminderItem | null>(null);
  const [viewingReminder, setViewingReminder] = useState<ReminderItem | null>(null);
  const [stoppingReminder, setStoppingReminder] = useState<ReminderItem | null>(null);
  const [stopping, setStopping] = useState(false);

  // Day View Modal for Calendar
  const [dayModal, setDayModal] = useState<{ isOpen: boolean; date: Date | null; reminders: ReminderItem[] }>({
    isOpen: false,
    date: null,
    reminders: [],
  });

  // Form State
  const [form, setForm] = useState<ReminderFormState>(INITIAL_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Reset page when filter changes
  useEffect(() => {
    setCurrentPage(0);
  }, [searchTerm, filterPriority, filterStatus]);

  // ─── Data Fetching ──────────────────────────
  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [remindersData, usersData] = await Promise.all([
        reminderService.getAll(),
        isAdmin ? reminderService.getAssignableUsers() : Promise.resolve([]),
      ]);
      setReminders(remindersData);
      setAssignableUsers(usersData);
    } catch {
      toast.error(t('reminders.loadError', { defaultValue: 'Failed to load reminders' }));
    } finally {
      setLoading(false);
    }
  }, [t, isAdmin]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // ─── Stats Calculation ──────────────────────
  const stats = useMemo(() => {
    return {
      total: reminders.length,
      pending: reminders.filter((r) => r.status === 'PENDING').length,
      completed: reminders.filter((r) => r.status === 'COMPLETED').length,
      highPriority: reminders.filter((r) => r.priority === 'HIGH' && r.status === 'PENDING').length,
    };
  }, [reminders]);

  // ─── Sorting & Filtering ────────────────────
  const filteredReminders = useMemo(() => {
    const priorityWeight: Record<string, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    const statusWeight: Record<string, number> = { PENDING: 1, COMPLETED: 2, CANCELLED: 3 };

    return reminders
      .filter((r) => {
        if (searchTerm) {
          const q = searchTerm.toLowerCase();
          const matchTitle = r.title.toLowerCase().includes(q);
          const matchCategory = r.category?.toLowerCase().includes(q);
          const matchDesc = r.description?.toLowerCase().includes(q);
          if (!matchTitle && !matchCategory && !matchDesc) return false;
        }
        if (filterPriority !== 'ALL' && r.priority !== filterPriority) return false;
        if (filterStatus !== 'ALL' && r.status !== filterStatus) return false;
        return true;
      })
      .sort((a, b) => {
        const mul = sortDir === 'asc' ? 1 : -1;
        if (sortField === 'title') return mul * a.title.localeCompare(b.title);
        if (sortField === 'priority') return mul * (priorityWeight[a.priority] - priorityWeight[b.priority]);
        if (sortField === 'status') return mul * (statusWeight[a.status] - statusWeight[b.status]);
        if (sortField === 'reminderDate') {
          const timeA = a.reminderDate ? new Date(a.reminderDate).getTime() : 0;
          const timeB = b.reminderDate ? new Date(b.reminderDate).getTime() : 0;
          return mul * (timeA - timeB);
        }
        return mul * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      });
  }, [reminders, searchTerm, filterPriority, filterStatus, sortField, sortDir]);

  const paginatedReminders = useMemo(() => {
    return filteredReminders.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  }, [filteredReminders, currentPage]);

  const toggleSort = (field: 'title' | 'reminderDate' | 'priority' | 'status' | 'createdAt') => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  // Options for SearchableSelect Assignees
  const assigneeOptions = useMemo(() => {
    return assignableUsers.map((u) => ({
      value: u.id,
      label: `${u.firstName} ${u.lastName} (${u.role})`,
    }));
  }, [assignableUsers]);

  // ─── Calendar Grid Computation ──────────────
  const monthGridDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - startDate.getDay());

    const endDate = new Date(lastDay);
    endDate.setDate(endDate.getDate() + (6 - endDate.getDay()));

    const days: { date: Date; isCurrentMonth: boolean }[] = [];
    const current = new Date(startDate);
    while (current <= endDate) {
      days.push({
        date: new Date(current),
        isCurrentMonth: current.getMonth() === month,
      });
      current.setDate(current.getDate() + 1);
    }
    return days;
  }, [currentDate]);

  const weekGridDays = useMemo(() => {
    const startOfWeek = new Date(currentDate);
    startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
    const days: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek);
      d.setDate(d.getDate() + i);
      days.push(d);
    }
    return days;
  }, [currentDate]);

  const remindersByDate = useMemo(() => {
    const map: Record<string, ReminderItem[]> = {};

    filteredReminders.forEach((r) => {
      const startDateStr = r.reminderDate
        ? r.reminderDate.slice(0, 10)
        : new Date(r.createdAt).toISOString().slice(0, 10);
      const endDateStr = r.endDate ? r.endDate.slice(0, 10) : undefined;

      let weeklyDaysList: number[] | undefined;
      if (r.weeklyDays) {
        try {
          weeklyDaysList = typeof r.weeklyDays === 'string' ? JSON.parse(r.weeklyDays) : r.weeklyDays;
        } catch {
          weeklyDaysList = undefined;
        }
      }

      const keys = getOccurrenceKeys(
        {
          recurrence: r.recurrence,
          startDate: startDateStr,
          repeatInterval: r.repeatInterval || 1,
          endType: (r.endType as 'ON_DATE' | 'AFTER' | 'NEVER') || 'NEVER',
          endDate: endDateStr,
          endAfterOccurrences: r.endAfterOccurrences ?? undefined,
          weeklyDays: weeklyDaysList,
          monthlyPattern: (r.monthlyPattern as 'DAY_OF_MONTH' | 'POSITIONAL_WEEKDAY') || undefined,
          monthlyDayOfMonth: r.monthlyDayOfMonth ?? undefined,
          monthlyWeekPosition: (r.monthlyWeekPosition as 'FIRST' | 'SECOND' | 'THIRD' | 'FOURTH' | 'LAST') || undefined,
          monthlyWeekDay: r.monthlyWeekDay ?? undefined,
        },
        r.completedOccurrences || 0,
      );

      keys.forEach((key) => {
        if (!map[key]) map[key] = [];
        if (!map[key].some((item) => item.id === r.id)) {
          map[key].push(r);
        }
      });
    });

    return map;
  }, [filteredReminders]);

  // ─── Form Handlers & Validation ──────────────
  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    const todayStr = getTodayDateString(user?.timezone);
    const maxDateStr = getMaxAllowedDate();

    if (!form.title.trim()) {
      errors.title = t('reminders.validation.titleRequired', { defaultValue: 'Title is required' });
    }
    if (!form.reminderTime.trim()) {
      errors.reminderTime = t('reminders.validation.timeRequired', { defaultValue: 'Time is required' });
    }

    if (form.recurrence === 'ONE_TIME') {
      if (!form.reminderDate) {
        errors.reminderDate = t('reminders.validation.dateRequired', { defaultValue: 'Date is required for one-time reminders' });
      } else if (form.reminderDate < todayStr) {
        errors.reminderDate = t('reminders.validation.pastDateNotAllowed', { defaultValue: 'Reminder date cannot be in the past' });
      } else if (form.reminderDate > maxDateStr) {
        errors.reminderDate = t('reminders.validation.maxDateExceeded', { defaultValue: 'Date cannot be beyond 3 years from today' });
      }
    } else {
      if (!form.reminderDate) {
        errors.reminderDate = t('reminders.validation.startDateRequired', { defaultValue: 'Start date is required for recurring reminders' });
      } else if (form.reminderDate < todayStr) {
        errors.reminderDate = t('reminders.validation.pastDateNotAllowed', { defaultValue: 'Start date cannot be in the past' });
      } else if (form.reminderDate > maxDateStr) {
        errors.reminderDate = t('reminders.validation.maxDateExceeded', { defaultValue: 'Date cannot be beyond 3 years from today' });
      }

      if (!form.repeatInterval || form.repeatInterval < 1) {
        errors.repeatInterval = t('reminders.validation.repeatIntervalMin', { defaultValue: 'Repeat interval must be at least 1' });
      }

      if (form.recurrence === 'WEEKLY') {
        if (!form.weeklyDays || form.weeklyDays.length === 0) {
          errors.weeklyDays = t('reminders.validation.weeklyDaysRequired', { defaultValue: 'Select at least one day of the week' });
        }
      }

      if (form.recurrence === 'MONTHLY') {
        if (form.monthlyPattern === 'DAY_OF_MONTH') {
          if (!form.monthlyDayOfMonth || form.monthlyDayOfMonth < 1 || form.monthlyDayOfMonth > 31) {
            errors.monthlyDayOfMonth = t('reminders.validation.monthlyDayRange', { defaultValue: 'Day must be between 1 and 31' });
          }
        } else if (form.monthlyPattern === 'POSITIONAL_WEEKDAY') {
          if (!form.monthlyWeekPosition) {
            errors.monthlyWeekPosition = t('reminders.validation.monthlyPositionRequired', { defaultValue: 'Week position is required' });
          }
          if (form.monthlyWeekDay === undefined || form.monthlyWeekDay === null) {
            errors.monthlyWeekDay = t('reminders.validation.monthlyWeekdayRequired', { defaultValue: 'Weekday is required' });
          }
        }
      }

      if (form.endType === 'ON_DATE') {
        if (!form.endDate) {
          errors.endDate = t('reminders.validation.endDateRequired', { defaultValue: 'End date is required when ending on a date' });
        } else if (form.reminderDate && form.endDate < form.reminderDate) {
          errors.endDate = t('reminders.validation.endDateBeforeStart', { defaultValue: 'End date must not be before start date' });
        } else if (form.endDate < todayStr) {
          errors.endDate = t('reminders.validation.pastDateNotAllowed', { defaultValue: 'End date cannot be in the past' });
        } else if (form.endDate > maxDateStr) {
          errors.endDate = t('reminders.validation.maxDateExceeded', { defaultValue: 'End date cannot be beyond 3 years from today' });
        }
      } else if (form.endType === 'AFTER') {
        if (!form.endAfterOccurrences || form.endAfterOccurrences < 1) {
          errors.endAfterOccurrences = t('reminders.validation.occurrencesMin', { defaultValue: 'Occurrences must be at least 1' });
        } else if (form.endAfterOccurrences > 365) {
          errors.endAfterOccurrences = t('reminders.validation.occurrencesMax', { defaultValue: 'Maximum 365 occurrences allowed' });
        }
      }
    }

    // MANDATORY ASSIGNEE VALIDATION (MIN 1)
    if (form.assigneeIds.length === 0) {
      errors.assigneeIds = t('reminders.validation.assigneeRequired', { defaultValue: 'At least 1 assignee is required' });
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setSaving(true);
    try {
      const payload: CreateReminderPayload = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        category: form.category.trim() || undefined,
        priority: form.priority,
        reminderTime: form.reminderTime.slice(0, 5),
        recurrence: form.recurrence,
        assigneeIds: form.assigneeIds,
      };

      if (form.reminderDate) {
        payload.reminderDate = `${form.reminderDate.slice(0, 10)}T12:00:00.000Z`;
      }

      if (form.recurrence !== 'ONE_TIME') {
        payload.repeatInterval = form.repeatInterval;
        payload.endType = form.endType;
        if (form.endType === 'ON_DATE' && form.endDate) {
          payload.endDate = `${form.endDate.slice(0, 10)}T12:00:00.000Z`;
        }
        if (form.endType === 'AFTER') {
          payload.endAfterOccurrences = form.endAfterOccurrences;
        }
        if (form.recurrence === 'WEEKLY') {
          payload.weeklyDays = form.weeklyDays;
        }
        if (form.recurrence === 'MONTHLY') {
          payload.monthlyPattern = form.monthlyPattern;
          if (form.monthlyPattern === 'DAY_OF_MONTH') {
            payload.monthlyDayOfMonth = form.monthlyDayOfMonth;
          } else {
            payload.monthlyWeekPosition = form.monthlyWeekPosition;
            payload.monthlyWeekDay = form.monthlyWeekDay;
          }
        }
      }

      await reminderService.create(payload);
      toast.success(t('reminders.createSuccess', { defaultValue: 'Reminder created successfully!' }));
      setShowCreateModal(false);
      setForm(INITIAL_FORM);
      setFormErrors({});
      fetchData();
    } catch (err: any) {
      const msg = err?.response?.data?.message || t('reminders.createError', { defaultValue: 'Failed to create reminder' });
      toast.error(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReminder || !validateForm()) return;

    setSaving(true);
    try {
      const payload: UpdateReminderPayload = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        category: form.category.trim() || undefined,
        priority: form.priority,
        reminderTime: form.reminderTime.slice(0, 5),
        recurrence: form.recurrence,
        assigneeIds: form.assigneeIds,
      };

      if (form.reminderDate) {
        payload.reminderDate = `${form.reminderDate.slice(0, 10)}T12:00:00.000Z`;
      }

      if (form.recurrence !== 'ONE_TIME') {
        payload.repeatInterval = form.repeatInterval;
        payload.endType = form.endType;
        if (form.endType === 'ON_DATE' && form.endDate) {
          payload.endDate = `${form.endDate.slice(0, 10)}T12:00:00.000Z`;
        } else {
          payload.endDate = undefined;
        }
        if (form.endType === 'AFTER') {
          payload.endAfterOccurrences = form.endAfterOccurrences;
        }
        if (form.recurrence === 'WEEKLY') {
          payload.weeklyDays = form.weeklyDays;
        }
        if (form.recurrence === 'MONTHLY') {
          payload.monthlyPattern = form.monthlyPattern;
          if (form.monthlyPattern === 'DAY_OF_MONTH') {
            payload.monthlyDayOfMonth = form.monthlyDayOfMonth;
          } else {
            payload.monthlyWeekPosition = form.monthlyWeekPosition;
            payload.monthlyWeekDay = form.monthlyWeekDay;
          }
        }
      }

      await reminderService.update(editingReminder.id, payload);
      toast.success(t('reminders.updateSuccess', { defaultValue: 'Reminder updated successfully!' }));
      setShowEditModal(false);
      setEditingReminder(null);
      setForm(INITIAL_FORM);
      setFormErrors({});
      fetchData();
    } catch (err: any) {
      const msg = err?.response?.data?.message || t('reminders.updateError', { defaultValue: 'Failed to update reminder' });
      toast.error(Array.isArray(msg) ? msg[0] : msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingReminder) return;
    setDeleting(true);
    try {
      await reminderService.delete(deletingReminder.id);
      toast.success(t('reminders.deleteSuccess', { defaultValue: 'Reminder deleted successfully!' }));
      setShowDeleteModal(false);
      setDeletingReminder(null);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('reminders.deleteError', { defaultValue: 'Failed to delete reminder' }));
    } finally {
      setDeleting(false);
    }
  };

  const handleStopReminder = async () => {
    if (!stoppingReminder) return;
    setStopping(true);
    try {
      await reminderService.updateStatus(stoppingReminder.id, 'CANCELLED');
      toast.success(
        stoppingReminder.recurrence !== 'ONE_TIME'
          ? t('reminders.stopRecurrence.success', { defaultValue: 'Recurrence stopped successfully.' })
          : t('reminders.cancelReminder.success', { defaultValue: 'Reminder cancelled.' }),
      );
      setStoppingReminder(null);
      fetchData();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          t('reminders.statusUpdateError', { defaultValue: 'Failed to update reminder status' }),
      );
    } finally {
      setStopping(false);
    }
  };

  const openCreateModal = (presetDate?: string | Date) => {
    const todayStr = getTodayDateString(user?.timezone);
    let targetDateStr = todayStr;
    let targetDateObj = normalizeCalendarDate(todayStr);

    if (presetDate) {
      if (typeof presetDate === 'string') {
        targetDateStr = presetDate.slice(0, 10);
        targetDateObj = normalizeCalendarDate(presetDate);
      } else {
        targetDateStr = getLocalDateKey(presetDate);
        targetDateObj = presetDate;
      }

      if (targetDateStr < todayStr) {
        toast.error(t('reminders.validation.pastDateNotAllowed', { defaultValue: 'Reminder date cannot be in the past' }));
        return;
      }
    }

    const dayOfWeek = targetDateObj.getDay();
    const dayOfMonth = targetDateObj.getDate();

    setForm({
      ...INITIAL_FORM,
      reminderDate: targetDateStr,
      weeklyDays: [dayOfWeek],
      monthlyDayOfMonth: dayOfMonth,
    });
    setFormErrors({});
    setShowCreateModal(true);
  };

  const openEditModal = (reminder: ReminderItem) => {
    if (reminder.status !== 'PENDING') {
      toast.error(t('reminders.readOnlyNotice', { defaultValue: 'Completed or cancelled reminders cannot be edited.' }));
      return;
    }
    setEditingReminder(reminder);
    let parsedWeeklyDays: number[] = [];
    if (reminder.weeklyDays) {
      try {
        parsedWeeklyDays = typeof reminder.weeklyDays === 'string' ? JSON.parse(reminder.weeklyDays) : reminder.weeklyDays;
      } catch {
        parsedWeeklyDays = [];
      }
    }
    setForm({
      title: reminder.title,
      description: reminder.description || '',
      category: reminder.category || '',
      priority: reminder.priority,
      reminderDate: reminder.reminderDate
        ? reminder.reminderDate.slice(0, 10)
        : getTodayDateString(user?.timezone),
      reminderTime: reminder.reminderTime,
      recurrence: reminder.recurrence,
      assigneeIds: reminder.assignees.map((a) => a.user.id),
      repeatInterval: reminder.repeatInterval || 1,
      endType: (reminder.endType as any) || 'NEVER',
      endDate: reminder.endDate ? reminder.endDate.slice(0, 10) : '',
      endAfterOccurrences: reminder.endAfterOccurrences || 10,
      weeklyDays: parsedWeeklyDays,
      monthlyPattern: (reminder.monthlyPattern as any) || 'DAY_OF_MONTH',
      monthlyDayOfMonth: reminder.monthlyDayOfMonth || 1,
      monthlyWeekPosition: (reminder.monthlyWeekPosition as any) || 'LAST',
      monthlyWeekDay: reminder.monthlyWeekDay ?? 1,
    });
    setFormErrors({});
    setShowEditModal(true);
  };

  const openViewModal = (reminder: ReminderItem) => {
    setViewingReminder(reminder);
    setShowViewModal(true);
  };

  const openDeleteModal = (reminder: ReminderItem) => {
    setDeletingReminder(reminder);
    setShowDeleteModal(true);
  };

  const removeAssignee = (userId: string) => {
    setForm((prev) => ({
      ...prev,
      assigneeIds: prev.assigneeIds.filter((id) => id !== userId),
    }));
  };

  const addAssignee = (userId: string) => {
    if (!userId || form.assigneeIds.includes(userId)) return;
    setForm((prev) => ({
      ...prev,
      assigneeIds: [...prev.assigneeIds, userId],
    }));
    // Clear assignee validation error if present
    setFormErrors((prev) => ({ ...prev, assigneeIds: '' }));
  };

  // ─── Calendar Navigation ──────────────────
  const navigateCalendar = (dir: number) => {
    const d = new Date(currentDate);
    if (calendarViewMode === 'month') {
      d.setMonth(d.getMonth() + dir);
    } else if (calendarViewMode === 'week') {
      d.setDate(d.getDate() + dir * 7);
    } else {
      d.setDate(d.getDate() + dir);
    }
    setCurrentDate(d);
  };

  const calendarTitle = calendarViewMode === 'day'
    ? formatDate(toNoonDate(currentDate), i18n.language, user?.timezone, { day: 'numeric', month: 'long', year: 'numeric' })
    : formatDate(toNoonDate(currentDate), i18n.language, user?.timezone, { month: 'long', year: 'numeric', day: undefined });
  const todayKeyStr = getTodayDateString(user?.timezone);

  const dayNames = useMemo(() => {
    const date = new Date(2026, 7, 2); // A Sunday
    const names: string[] = [];
    for (let i = 0; i < 7; i++) {
      names.push(formatDate(toNoonDate(date), i18n.language, user?.timezone, { weekday: 'short', day: undefined, month: undefined, year: undefined }));
      date.setDate(date.getDate() + 1);
    }
    return names;
  }, [i18n.language, user?.timezone]);

  // Selected assignees objects for rendering badge chips
  const selectedAssignees = useMemo(() => {
    return assignableUsers.filter((u) => form.assigneeIds.includes(u.id));
  }, [assignableUsers, form.assigneeIds]);

  // Options available for search dropdown (excluding already selected)
  const availableAssigneeOptions = useMemo(() => {
    return assigneeOptions.filter((opt) => !form.assigneeIds.includes(opt.value));
  }, [assigneeOptions, form.assigneeIds]);

  // Breakdown of occurrences for the reminder currently opened in View Modal
  const viewingOccurrencesList = useMemo(() => {
    if (!viewingReminder || viewingReminder.recurrence === 'ONE_TIME') return [];

    const startDateStr = (viewingReminder.startDate || viewingReminder.reminderDate || viewingReminder.createdAt).slice(0, 10);
    const endDateStr = viewingReminder.endDate ? viewingReminder.endDate.slice(0, 10) : undefined;

    let weeklyDaysList: number[] | undefined;
    if (viewingReminder.weeklyDays) {
      try {
        weeklyDaysList = typeof viewingReminder.weeklyDays === 'string' ? JSON.parse(viewingReminder.weeklyDays) : viewingReminder.weeklyDays;
      } catch {
        weeklyDaysList = undefined;
      }
    }

    const maxCountToGenerate =
      viewingReminder.endType === 'AFTER' && viewingReminder.endAfterOccurrences
        ? viewingReminder.endAfterOccurrences
        : viewingReminder.endType === 'ON_DATE'
          ? 50
          : 15;

    const keys = Array.from(
      getOccurrenceKeys(
        {
          recurrence: viewingReminder.recurrence,
          startDate: startDateStr,
          repeatInterval: viewingReminder.repeatInterval || 1,
          endType: (viewingReminder.endType as 'ON_DATE' | 'AFTER' | 'NEVER') || 'NEVER',
          endDate: endDateStr,
          endAfterOccurrences: viewingReminder.endAfterOccurrences ?? undefined,
          weeklyDays: weeklyDaysList,
          monthlyPattern: (viewingReminder.monthlyPattern as 'DAY_OF_MONTH' | 'POSITIONAL_WEEKDAY') || undefined,
          monthlyDayOfMonth: viewingReminder.monthlyDayOfMonth ?? undefined,
          monthlyWeekPosition: (viewingReminder.monthlyWeekPosition as 'FIRST' | 'SECOND' | 'THIRD' | 'FOURTH' | 'LAST') || undefined,
          monthlyWeekDay: viewingReminder.monthlyWeekDay ?? undefined,
        },
        0, // compute full series from start to show complete history
        maxCountToGenerate,
      ),
    );

    const tz = user?.timezone || 'America/Mexico_City';
    const todayKey = getTodayKeyInTz(tz);
    const lastNotifiedKey = viewingReminder.lastNotifiedAt
      ? getDateKeyInTz(new Date(viewingReminder.lastNotifiedAt), tz)
      : null;

    let currentDueIndex = -1;
    if (viewingReminder.status === 'PENDING') {
      const todayIndex = keys.findIndex((k) => k === todayKey);
      if (todayIndex !== -1) {
        if (lastNotifiedKey === todayKey) {
          currentDueIndex = keys.findIndex((k) => k > todayKey);
        } else {
          currentDueIndex = todayIndex;
        }
      } else {
        currentDueIndex = keys.findIndex((k) => k > todayKey);
      }
    }

    return keys.map((key, index) => {
      let status: 'COMPLETED' | 'CURRENT' | 'UPCOMING' | 'CANCELLED';

      if (viewingReminder.status === 'CANCELLED') {
        if (key < todayKey || (lastNotifiedKey && key <= lastNotifiedKey)) {
          status = 'COMPLETED';
        } else {
          status = 'CANCELLED';
        }
      } else if (viewingReminder.status === 'COMPLETED') {
        status = 'COMPLETED';
      } else {
        // PENDING: All previous reminder dates are marked as completed
        if (key < todayKey) {
          status = 'COMPLETED';
        } else if (key === todayKey) {
          // Today's reminder date: completed once notification is sent
          if (lastNotifiedKey === todayKey) {
            status = 'COMPLETED';
          } else {
            status = 'CURRENT';
          }
        } else {
          // Future occurrence
          if (index === currentDueIndex) {
            status = 'CURRENT';
          } else {
            status = 'UPCOMING';
          }
        }
      }

      return {
        number: index + 1,
        dateKey: key,
        status,
      };
    });
  }, [viewingReminder, user?.timezone]);

  const viewingCompletedCount = useMemo(() => {
    return viewingOccurrencesList.filter((occ) => occ.status === 'COMPLETED').length;
  }, [viewingOccurrencesList]);

  // Helper to format human-readable recurrence summary
  const formatRecurrenceSummary = (r: ReminderItem): string => {
    if (r.recurrence === 'ONE_TIME') {
      return t('enums.reminderRecurrence.ONE_TIME', { defaultValue: 'One time' });
    }

    const interval = r.repeatInterval || 1;
    let patternText = '';

    if (r.recurrence === 'DAILY') {
      patternText = t('reminders.recurrenceSummary.everyDay', { interval, defaultValue: `Every ${interval} day(s)` });
    } else if (r.recurrence === 'WEEKLY') {
      let days: number[] = [];
      if (r.weeklyDays) {
        try {
          days = typeof r.weeklyDays === 'string' ? JSON.parse(r.weeklyDays) : r.weeklyDays;
        } catch {
          days = [];
        }
      }
      const weekdayLabels = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
      const daysStr = days.map((d) => t(`reminders.recurrencePanel.weekdays.${weekdayLabels[d]}`)).join(', ');
      patternText = t('reminders.recurrenceSummary.everyWeek', { interval, days: daysStr || '—', defaultValue: `Every ${interval} week(s) on ${daysStr}` });
    } else if (r.recurrence === 'MONTHLY') {
      if (r.monthlyPattern === 'POSITIONAL_WEEKDAY') {
        const pos = r.monthlyWeekPosition ? t(`reminders.recurrencePanel.monthPositions.${r.monthlyWeekPosition}`) : '';
        const wday = r.monthlyWeekDay != null ? t(`reminders.recurrencePanel.weekdayNames.${r.monthlyWeekDay}`) : '';
        patternText = t('reminders.recurrenceSummary.everyMonthPosition', { interval, position: pos, weekday: wday, defaultValue: `Every ${interval} month(s) on the ${pos} ${wday}` });
      } else {
        const day = r.monthlyDayOfMonth || (r.reminderDate ? new Date(r.reminderDate).getUTCDate() : 1);
        patternText = t('reminders.recurrenceSummary.everyMonthDay', { interval, day, defaultValue: `Every ${interval} month(s) on day ${day}` });
      }
    } else if (r.recurrence === 'YEARLY') {
      patternText = t('reminders.recurrenceSummary.everyYear', { interval, defaultValue: `Every ${interval} year(s)` });
    }

    let endText = '';
    if (r.endType === 'ON_DATE' && r.endDate) {
      endText = t('reminders.recurrenceSummary.endsOnDate', {
        date: formatDate(r.endDate, i18n.language, user?.timezone),
        defaultValue: `Ends on ${r.endDate.slice(0, 10)}`,
      });
    } else if (r.endType === 'AFTER' && r.endAfterOccurrences) {
      const completed = r.completedOccurrences || 0;
      const total = r.endAfterOccurrences;
      const remaining = Math.max(0, total - completed);
      endText = `${t('reminders.recurrenceSummary.endsAfter', {
        count: total,
        defaultValue: `Ends after ${total} occurrences`,
      })} (${completed}/${total} ${t('common.done', { defaultValue: 'done' })} · ${remaining} ${t('reminders.remaining', { defaultValue: 'left' })})`;
    } else {
      endText = t('reminders.recurrenceSummary.neverEnds', { defaultValue: 'Never ends' });
    }

    return `${patternText} · ${endText}`;
  };

  // ─── Render Modal Form Fields ─────────────
  const renderFormFields = (onSubmit: (e: React.FormEvent) => void, isEdit: boolean) => (
    <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
      <div className="modal__body" style={{ flex: 1, overflowY: 'auto' }}>
        {/* Row 1: Title + Priority */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1rem' }}>
          <div className="form-group" style={{ minWidth: 0 }}>
            <label className="form-label" htmlFor="input-reminder-title">
              {t('reminders.fields.title', { defaultValue: 'Title' })} *
            </label>
            <input
              id="input-reminder-title"
              className={`form-input ${formErrors.title ? 'form-input--error' : ''}`}
              type="text"
              placeholder={t('reminders.fields.titlePlaceholder', { defaultValue: 'Enter reminder title' })}
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              disabled={saving}
              autoFocus
            />
            {formErrors.title && (
              <span className="form-error">
                <AlertCircle size={12} /> {formErrors.title}
              </span>
            )}
          </div>
          <div className="form-group" style={{ minWidth: 0 }}>
            <label className="form-label" htmlFor="select-reminder-priority">
              {t('reminders.fields.priority', { defaultValue: 'Priority' })}
            </label>
            <select
              id="select-reminder-priority"
              className="form-input"
              value={form.priority}
              onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value as any }))}
              disabled={saving}
            >
              <option value="LOW">{t('enums.reminderPriority.LOW', { defaultValue: 'Low' })}</option>
              <option value="MEDIUM">{t('enums.reminderPriority.MEDIUM', { defaultValue: 'Medium' })}</option>
              <option value="HIGH">{t('enums.reminderPriority.HIGH', { defaultValue: 'High' })}</option>
            </select>
          </div>
        </div>

        {/* Row 2: Category */}
        <div className="form-group" style={{ marginTop: '1rem' }}>
          <label className="form-label" htmlFor="input-reminder-category">
            {t('reminders.fields.category', { defaultValue: 'Category' })}
          </label>
          <input
            id="input-reminder-category"
            className="form-input"
            type="text"
            placeholder={t('reminders.fields.categoryPlaceholder', { defaultValue: 'e.g. Cleaning, Inventory' })}
            value={form.category}
            onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
            disabled={saving}
          />
        </div>

        {/* Row 3: Assigned To + Recurrence (Side by Side matching screenshots) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '1rem', marginTop: '1rem' }}>
          <div className="form-group" style={{ minWidth: 0 }}>
            <label className="form-label" htmlFor="select-reminder-assignees">
              {t('reminders.fields.assignedTo', { defaultValue: 'Assigned To' })} *
            </label>

            {/* Selected Assignees Badges */}
            {selectedAssignees.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                {selectedAssignees.map((u) => (
                  <span
                    key={u.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 10px',
                      borderRadius: '20px',
                      fontSize: '0.8125rem',
                      fontWeight: 500,
                      backgroundColor: 'var(--primary-light)',
                      color: 'var(--primary-text)',
                      border: '1px solid rgba(37, 99, 235, 0.25)',
                    }}
                  >
                    <User size={13} />
                    <span>{u.firstName} {u.lastName} ({u.role})</span>
                    <button
                      type="button"
                      onClick={() => removeAssignee(u.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        color: 'inherit',
                        marginLeft: '2px',
                      }}
                      title={t('common.remove', { defaultValue: 'Remove' })}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Searchable Select Input */}
            <SearchableSelect
              id="select-reminder-assignees"
              options={availableAssigneeOptions}
              value=""
              onChange={addAssignee}
              error={!!formErrors.assigneeIds}
              placeholder={
                availableAssigneeOptions.length === 0 && selectedAssignees.length > 0
                  ? t('reminders.fields.allUsersSelected', { defaultValue: 'All users selected' })
                  : t('reminders.fields.assignedToPlaceholder', { defaultValue: 'Search and select users to assign...' })
              }
              disabled={saving || availableAssigneeOptions.length === 0}
            />
            {formErrors.assigneeIds && (
              <span className="form-error" style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <AlertCircle size={12} /> {formErrors.assigneeIds}
              </span>
            )}
          </div>

          <div className="form-group" style={{ minWidth: 0 }}>
            <label className="form-label" htmlFor="select-reminder-recurrence">
              {t('reminders.fields.recurrence', { defaultValue: 'Recurrence' })}
            </label>
            <select
              id="select-reminder-recurrence"
              className="form-input"
              value={form.recurrence}
              onChange={(e) => setForm((p) => ({ ...p, recurrence: e.target.value as any }))}
              disabled={saving}
            >
              <option value="ONE_TIME">{t('enums.reminderRecurrence.ONE_TIME', { defaultValue: 'One Time' })}</option>
              <option value="DAILY">{t('enums.reminderRecurrence.DAILY', { defaultValue: 'Daily' })}</option>
              <option value="WEEKLY">{t('enums.reminderRecurrence.WEEKLY', { defaultValue: 'Weekly' })}</option>
              <option value="MONTHLY">{t('enums.reminderRecurrence.MONTHLY', { defaultValue: 'Monthly' })}</option>
              <option value="YEARLY">{t('enums.reminderRecurrence.YEARLY', { defaultValue: 'Yearly' })}</option>
            </select>
          </div>
        </div>

        {/* Row 4: Date & Time */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1rem', marginTop: '1rem' }}>
          <div className="form-group">
            <label className="form-label" htmlFor="input-reminder-date">
              {form.recurrence === 'ONE_TIME'
                ? t('reminders.fields.reminderDate', { defaultValue: 'Reminder Date' })
                : t('reminders.recurrencePanel.startDate', { defaultValue: 'Start Date' })} *
            </label>
            <input
              id="input-reminder-date"
              className={`form-input ${formErrors.reminderDate ? 'form-input--error' : ''}`}
              type="date"
              min={getTodayDateString(user?.timezone)}
              max={getMaxAllowedDate()}
              value={form.reminderDate}
              onChange={(e) => setForm((p) => ({ ...p, reminderDate: e.target.value }))}
              disabled={saving}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {t('reminders.recurrencePanel.startDateHint', { defaultValue: 'Choose a date within the next 3 years.' })}
            </span>
            {formErrors.reminderDate && (
              <span className="form-error">
                <AlertCircle size={12} /> {formErrors.reminderDate}
              </span>
            )}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="input-reminder-time">
              {t('reminders.fields.reminderTime', { defaultValue: 'Reminder Time' })} *
            </label>
            <input
              id="input-reminder-time"
              className={`form-input ${formErrors.reminderTime ? 'form-input--error' : ''}`}
              type="time"
              value={form.reminderTime}
              onChange={(e) => setForm((p) => ({ ...p, reminderTime: e.target.value }))}
              disabled={saving}
            />
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {t('reminders.fields.timeHelperText', { defaultValue: 'You will be notified 2 hours before the scheduled time.' })}
            </span>
            {formErrors.reminderTime && (
              <span className="form-error">
                <AlertCircle size={12} /> {formErrors.reminderTime}
              </span>
            )}
          </div>
        </div>

        {/* Row 5: Recurrence Configuration Panel (Only shown when not ONE_TIME) */}
        {form.recurrence !== 'ONE_TIME' && (
          <RecurrencePanel
            recurrence={form.recurrence}
            repeatInterval={form.repeatInterval}
            endType={form.endType}
            endDate={form.endDate}
            endAfterOccurrences={form.endAfterOccurrences}
            weeklyDays={form.weeklyDays}
            monthlyPattern={form.monthlyPattern}
            monthlyDayOfMonth={form.monthlyDayOfMonth}
            monthlyWeekPosition={form.monthlyWeekPosition}
            monthlyWeekDay={form.monthlyWeekDay}
            errors={formErrors}
            disabled={saving}
            minDate={form.reminderDate || getTodayDateString(user?.timezone)}
            maxDate={getMaxAllowedDate()}
            onChange={(field, val) => {
              setForm((prev) => ({ ...prev, [field]: val }));
              if (formErrors[field]) {
                setFormErrors((prev) => ({ ...prev, [field]: '' }));
              }
            }}
          />
        )}

        {/* Row 6: Description */}
        <div className="form-group" style={{ marginTop: '1rem' }}>
          <label className="form-label" htmlFor="input-reminder-desc">
            {t('reminders.fields.description', { defaultValue: 'Description' })}
          </label>
          <textarea
            id="input-reminder-desc"
            className="form-input"
            rows={3}
            placeholder={t('reminders.fields.descriptionPlaceholder', { defaultValue: 'Optional details...' })}
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            disabled={saving}
          />
        </div>
      </div>

      {/* Modal Footer */}
      <div className="modal__footer" style={{ padding: '1rem 1.75rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', backgroundColor: 'var(--bg-surface)', marginTop: 0 }}>
        <button
          type="button"
          className="btn btn--outline"
          onClick={() => (isEdit ? setShowEditModal(false) : setShowCreateModal(false))}
          disabled={saving}
        >
          {t('common.cancel', { defaultValue: 'Cancel' })}
        </button>
        <button type="submit" className="btn btn--primary" disabled={saving}>
          {saving ? (
            <>
              <Loader2 size={16} className="spinner" />
              <span>{t('common.saving', { defaultValue: 'Saving...' })}</span>
            </>
          ) : (
            <span>{isEdit ? t('common.saveChanges', { defaultValue: 'Save Changes' }) : t('common.create', { defaultValue: 'Create' })}</span>
          )}
        </button>
      </div>
    </form>
  );

  return (
    <div className="admins-page" style={{ gap: '1.25rem' }}>
      {/* Page Header */}
      <div className="page-header">
        <div className="page-header__left">
          {viewMode === 'calendar' ? (
            <>
              <h1 className="page-header__title" style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                <CalendarIcon size={26} style={{ color: 'var(--primary-text)' }} />
                {t('reminders.calendarView', { defaultValue: 'Reminders Calendar' })}
              </h1>
              <p className="page-header__subtitle">{t('reminders.calendarSubtitle', { defaultValue: 'Overview of reminders scheduled by date' })}</p>
            </>
          ) : (
            <>
              <h1 className="page-header__title">{t('reminders.title', { defaultValue: 'Reminders' })}</h1>
              <p className="page-header__subtitle">{t('reminders.subtitle', { defaultValue: 'Manage reminders and follow-ups for your team' })}</p>
            </>
          )}
        </div>

        {/* Action Controls & Navigation */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {viewMode === 'calendar' ? (
            <>
              {/* List View Toggle Button */}
              <button
                onClick={() => setViewMode('list')}
                className="btn btn--outline"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', height: '38px' }}
              >
                <List size={16} />
                <span>{t('reminders.listView', { defaultValue: 'List View' })}</span>
              </button>

              {/* Today Button */}
              <button
                onClick={() => setCurrentDate(new Date())}
                className="btn btn--outline"
                style={{ height: '38px' }}
              >
                {t('reminders.calendar.today', { defaultValue: 'Today' })}
              </button>

              {/* Month/Week Navigation Controls */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', border: '1px solid var(--border)', borderRadius: '8px', padding: '2px', backgroundColor: 'var(--bg-surface)' }}>
                <button
                  onClick={() => navigateCalendar(-1)}
                  className="btn-action"
                  style={{ padding: '6px', height: '32px', width: '32px' }}
                  title={t('reminders.calendar.previous', { defaultValue: 'Previous' })}
                >
                  <ChevronLeft size={18} />
                </button>

                <span style={{ fontWeight: 600, fontSize: '0.875rem', padding: '0 0.75rem', textTransform: 'capitalize', color: 'var(--text-primary)', minWidth: '130px', textAlign: 'center' }}>
                  {calendarTitle}
                </span>

                <button
                  onClick={() => navigateCalendar(1)}
                  className="btn-action"
                  style={{ padding: '6px', height: '32px', width: '32px' }}
                  title={t('reminders.calendar.next', { defaultValue: 'Next' })}
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              {/* Month/Week/Day View Mode Switcher */}
              <div style={{ display: 'flex', gap: '2px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)', borderRadius: '8px', padding: '2px' }}>
                {(['month', 'week', 'day'] as CalendarViewMode[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setCalendarViewMode(mode)}
                    style={{
                      padding: '6px 12px',
                      fontSize: '0.8125rem',
                      fontWeight: calendarViewMode === mode ? 600 : 500,
                      border: 'none',
                      borderRadius: '6px',
                      backgroundColor: calendarViewMode === mode ? 'var(--bg-surface)' : 'transparent',
                      color: calendarViewMode === mode ? 'var(--primary-text)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                      boxShadow: calendarViewMode === mode ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                      transition: 'all 0.15s ease',
                      textTransform: 'capitalize',
                    }}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <button
              onClick={() => setViewMode('calendar')}
              className="btn btn--outline"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', height: '38px' }}
            >
              <CalendarIcon size={16} />
              <span>{t('reminders.calendarView', { defaultValue: 'Calendar View' })}</span>
            </button>
          )}

          {canCreate && (
            <button id="btn-add-reminder" className="btn btn--primary" style={{ height: '38px' }} onClick={() => openCreateModal()}>
              <Plus size={18} />
              <span>{t('reminders.createReminder', { defaultValue: 'New Reminder' })}</span>
            </button>
          )}
        </div>
      </div>

      {/* Stats Cards — ONLY shown in List View */}
      {viewMode === 'list' && (
        <div className="tenants-page__stats">
          <div className="stat-card">
            <div className="stat-card__icon stat-card__icon--primary">
              <Bell size={24} />
            </div>
            <div className="stat-card__content">
              <span className="stat-card__value">{stats.total}</span>
              <span className="stat-card__label">{t('common.total', { defaultValue: 'Total Reminders' })}</span>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card__icon stat-card__icon--warning">
              <Clock size={24} />
            </div>
            <div className="stat-card__content">
              <span className="stat-card__value">{stats.pending}</span>
              <span className="stat-card__label">{t('enums.reminderStatus.PENDING', { defaultValue: 'Pending' })}</span>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card__icon stat-card__icon--success">
              <CheckCircle2 size={24} />
            </div>
            <div className="stat-card__content">
              <span className="stat-card__value">{stats.completed}</span>
              <span className="stat-card__label">{t('enums.reminderStatus.COMPLETED', { defaultValue: 'Completed' })}</span>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-card__icon stat-card__icon--danger">
              <AlertCircle size={24} />
            </div>
            <div className="stat-card__content">
              <span className="stat-card__value">{stats.highPriority}</span>
              <span className="stat-card__label">{t('enums.reminderPriority.HIGH', { defaultValue: 'High Priority' })}</span>
            </div>
          </div>
        </div>
      )}

      {/* Table & Filter Toolbar */}
      <div className="wo-toolbar-panel">
        <div className="wo-toolbar__top">
          <div className="wo-search-box" style={{ flexGrow: 1, minWidth: '240px' }}>
            <Search size={15} className="wo-search-box__icon" />
            <input
              id="input-reminder-search"
              type="text"
              className="wo-search-box__input"
              placeholder={t('reminders.filters.searchPlaceholder', { defaultValue: 'Search by title, category...' })}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                className="wo-search-box__clear"
                onClick={() => setSearchTerm('')}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="wo-toolbar__bottom">
          <div className="wo-filters-row">
            {/* Status Filter */}
            <div className="wo-filter-group">
              <SearchableSelect
                variant="filter"
                ariaLabel={t('common.status')}
                options={[
                  { value: 'ALL', label: t('reminders.filters.allStatuses', { defaultValue: 'All Statuses' }) },
                  { value: 'PENDING', label: t('enums.reminderStatus.PENDING', { defaultValue: 'Pending' }) },
                  { value: 'COMPLETED', label: t('enums.reminderStatus.COMPLETED', { defaultValue: 'Completed' }) },
                  { value: 'CANCELLED', label: t('enums.reminderStatus.CANCELLED', { defaultValue: 'Cancelled' }) },
                ]}
                value={filterStatus}
                onChange={(val) => setFilterStatus(val as StatusFilter)}
                placeholder={t('reminders.filters.allStatuses', { defaultValue: 'All Statuses' })}
              />
            </div>

            {/* Priority Filter */}
            <div className="wo-filter-group">
              <SearchableSelect
                variant="filter"
                ariaLabel={t('reminders.fields.priority', { defaultValue: 'Priority' })}
                options={[
                  { value: 'ALL', label: t('reminders.filters.allPriorities', { defaultValue: 'All Priorities' }) },
                  { value: 'HIGH', label: t('enums.reminderPriority.HIGH', { defaultValue: 'High Priority' }) },
                  { value: 'MEDIUM', label: t('enums.reminderPriority.MEDIUM', { defaultValue: 'Medium Priority' }) },
                  { value: 'LOW', label: t('enums.reminderPriority.LOW', { defaultValue: 'Low Priority' }) },
                ]}
                value={filterPriority}
                onChange={(val) => setFilterPriority(val as PriorityFilter)}
                placeholder={t('reminders.filters.allPriorities', { defaultValue: 'All Priorities' })}
              />
            </div>

            {(searchTerm || filterStatus !== 'ALL' || filterPriority !== 'ALL') && (
              <button
                type="button"
                className="wo-reset-btn"
                onClick={() => {
                  setSearchTerm('');
                  setFilterStatus('ALL');
                  setFilterPriority('ALL');
                }}
              >
                <RotateCcw size={13} />
                <span>{t('common.reset', { defaultValue: 'Reset' })}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div className="table-loading">
          <Loader2 size={32} className="spinner" />
          <span>{t('common.loading', { defaultValue: 'Loading reminders...' })}</span>
        </div>
      ) : viewMode === 'list' ? (
        /* ─── LIST VIEW ─── */
        filteredReminders.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state__icon" style={{ backgroundColor: 'var(--accent-primary-light)' }}>
              <Bell size={48} style={{ color: 'var(--accent-primary)' }} />
            </div>
            <h3 className="empty-state__title">
              {reminders.length === 0
                ? t('reminders.empty.title', { defaultValue: 'No reminders yet' })
                : t('common.noResults', { defaultValue: 'No matching reminders' })}
            </h3>
            <p className="empty-state__text">
              {reminders.length === 0
                ? t('reminders.empty.description', { defaultValue: 'Create your first reminder to track tasks and follow-ups.' })
                : t('processesPage.adjustFilters', { defaultValue: 'Try adjusting your search or filter criteria.' })}
            </p>
            {reminders.length === 0 && canCreate && (
              <button className="btn btn--primary" onClick={() => openCreateModal()}>
                <Plus size={18} />
                <span>{t('reminders.createReminder', { defaultValue: 'New Reminder' })}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="data-table-wrap">
            <div className="data-table-scroll">
              <table className="data-table" id="reminders-table">
              <thead>
                <tr>
                  <th>
                    <button className="th-sort" onClick={() => toggleSort('title')}>
                      {t('reminders.fields.title', { defaultValue: 'Title' })} <ArrowUpDown size={14} />
                    </button>
                  </th>
                  <th>
                    <button className="th-sort" onClick={() => toggleSort('priority')}>
                      {t('reminders.fields.priority', { defaultValue: 'Priority' })} <ArrowUpDown size={14} />
                    </button>
                  </th>
                  <th>
                    <button className="th-sort" onClick={() => toggleSort('reminderDate')}>
                      {t('reminders.fields.reminderDate', { defaultValue: 'Date & Time' })} <ArrowUpDown size={14} />
                    </button>
                  </th>
                  <th>{t('reminders.fields.recurrence', { defaultValue: 'Recurrence' })}</th>
                  <th>{t('reminders.fields.assignedTo', { defaultValue: 'Assigned To' })}</th>
                  <th>
                    <button className="th-sort" onClick={() => toggleSort('status')}>
                      {t('common.status', { defaultValue: 'Status' })} <ArrowUpDown size={14} />
                    </button>
                  </th>
                  <th>{t('common.actions', { defaultValue: 'Actions' })}</th>
                </tr>
              </thead>
              <tbody>
                {paginatedReminders.map((r) => {
                  const pConfig = PRIORITY_CONFIG[r.priority] || PRIORITY_CONFIG.MEDIUM;
                  const sConfig = STATUS_CONFIG[r.status] || STATUS_CONFIG.PENDING;
                  const assigneeNamesList = r.assignees
                    .map((a) => `👤 ${a.user.firstName} ${a.user.lastName} (${a.user.role})`)
                    .join('\n');

                  return (
                    <tr key={r.id}>
                      <td>
                        <div className="cell-primary">
                          <div
                            className="cell-avatar"
                            style={{
                              background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))',
                              fontSize: '0.6rem',
                            }}
                          >
                            <Bell size={14} />
                          </div>
                          <div>
                            <span
                              className="cell-primary__name"
                              style={{ fontWeight: 600, cursor: 'pointer', color: 'var(--primary-text)' }}
                              onClick={() => openViewModal(r)}
                              title={t('reminders.viewDetails', { defaultValue: 'View Details' })}
                            >
                              {r.title}
                            </span>
                            {r.category && (
                              <span
                                style={{
                                  fontSize: '0.6875rem',
                                  fontWeight: 500,
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  backgroundColor: 'var(--bg-muted)',
                                  color: 'var(--text-secondary)',
                                  marginLeft: '8px',
                                }}
                              >
                                {r.category}
                              </span>
                            )}
                            {r.description && (
                              <p
                                style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}
                                title={r.description.length > 50 ? r.description : undefined}
                              >
                                {r.description.length > 50 ? `${r.description.slice(0, 50)}...` : r.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: pConfig.color,
                            backgroundColor: pConfig.bg,
                            border: `1px solid ${pConfig.border}`,
                          }}
                        >
                          {t(`enums.reminderPriority.${r.priority}`, { defaultValue: r.priority })}
                        </span>
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem' }}>
                          <Clock size={14} style={{ color: 'var(--text-muted)' }} />
                          <span>
                            {getReminderDisplayDate(r, user?.timezone)
                              ? formatDate(getReminderDisplayDate(r, user?.timezone), i18n.language, user?.timezone)
                              : '—'}
                            {' '}
                            <strong style={{ fontWeight: 600 }}>{r.reminderTime}</strong>
                          </span>
                        </div>
                      </td>

                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '0.75rem',
                              color: 'var(--text-secondary)',
                              fontWeight: 600,
                            }}
                          >
                            <RefreshCw size={12} />
                            {t(`enums.reminderRecurrence.${r.recurrence}`, { defaultValue: r.recurrence })}
                          </span>
                          {r.recurrence !== 'ONE_TIME' && (
                            r.endType === 'AFTER' && r.endAfterOccurrences ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '0.6875rem',
                                  fontWeight: 600,
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  backgroundColor: getReminderCompletedCount(r, user?.timezone) >= r.endAfterOccurrences ? 'rgba(16, 185, 129, 0.12)' : 'var(--primary-light)',
                                  color: getReminderCompletedCount(r, user?.timezone) >= r.endAfterOccurrences ? '#059669' : 'var(--primary-text)',
                                  border: `1px solid ${getReminderCompletedCount(r, user?.timezone) >= r.endAfterOccurrences ? 'rgba(16, 185, 129, 0.25)' : 'rgba(37, 99, 235, 0.22)'}`,
                                }}
                                title={`${getReminderCompletedCount(r, user?.timezone)} of ${r.endAfterOccurrences} occurrences completed`}
                              >
                                {getReminderCompletedCount(r, user?.timezone)}/{r.endAfterOccurrences} {t('common.done', { defaultValue: 'done' })}
                              </span>
                            ) : r.endType === 'ON_DATE' && r.endDate ? (
                              <span
                                style={{
                                  fontSize: '0.6875rem',
                                  color: 'var(--text-muted)',
                                  fontWeight: 500,
                                }}
                              >
                                {t('reminders.ends', { defaultValue: 'Ends' })} {formatDate(r.endDate, i18n.language, user?.timezone)}
                              </span>
                            ) : null
                          )}
                        </div>
                      </td>

                      {/* ASSIGNED TO: COUNT BADGE WITH SIDEBAR STYLED TOOLTIP SHOWING NAMES */}
                      <td>
                        {r.assignees.length === 0 ? (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>—</span>
                        ) : (
                          <span
                            data-tooltip-top={assigneeNamesList}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '4px 10px',
                              borderRadius: '16px',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              backgroundColor: 'var(--primary-light)',
                              color: 'var(--primary-text)',
                              border: '1px solid rgba(37, 99, 235, 0.25)',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <User size={13} />
                            <span>
                              {r.assignees.length} {r.assignees.length === 1 ? t('reminders.assignedOne', { defaultValue: 'Assigned' }) : t('reminders.assignedMany', { defaultValue: 'Assigned' })}
                            </span>
                          </span>
                        )}
                      </td>

                      <td>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: sConfig.color,
                            backgroundColor: sConfig.bg,
                            border: `1px solid ${sConfig.border}`,
                          }}
                        >
                          {sConfig.icon}
                          {t(`enums.reminderStatus.${r.status}`, { defaultValue: r.status })}
                        </span>
                      </td>

                      {/* ACTIONS: VIEW DETAILS (ALL), EDIT (PENDING ONLY), STOP/CANCEL (PENDING ONLY), DELETE (OWNER) */}
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <button
                            className="btn-action btn-action--primary"
                            title={t('reminders.viewDetails', { defaultValue: 'View Details' })}
                            onClick={() => openViewModal(r)}
                          >
                            <Eye size={14} />
                            <span>{t('common.view', { defaultValue: 'View' })}</span>
                          </button>
                          {canEdit && r.status === 'PENDING' && (
                            <button
                              className="btn-action btn-action--edit"
                              title={t('common.edit', { defaultValue: 'Edit' })}
                              onClick={() => openEditModal(r)}
                            >
                              <Edit3 size={14} />
                              <span>{t('common.edit', { defaultValue: 'Edit' })}</span>
                            </button>
                          )}
                          {isAdmin && r.status === 'PENDING' && (
                            r.recurrence !== 'ONE_TIME' ? (
                              <button
                                className="btn-action btn-action--danger"
                                title={t('reminders.stopRecurrence.title', { defaultValue: 'Stop Recurrence' })}
                                onClick={() => setStoppingReminder(r)}
                              >
                                <XCircle size={14} />
                                <span>{t('reminders.actions.stopRecurrence', { defaultValue: 'Stop Recurrence' })}</span>
                              </button>
                            ) : (
                              !isOneTimeReminderPast(r, user?.timezone) && (
                                <button
                                  className="btn-action btn-action--danger"
                                  title={t('reminders.cancelReminder.title', { defaultValue: 'Cancel Reminder' })}
                                  onClick={() => setStoppingReminder(r)}
                                >
                                  <XCircle size={14} />
                                  <span>{t('common.cancel', { defaultValue: 'Cancel' })}</span>
                                </button>
                              )
                            )
                          )}
                          {canDelete && (
                            <button
                              className="btn-action btn-action--danger"
                              title={t('common.delete', { defaultValue: 'Delete' })}
                              onClick={() => openDeleteModal(r)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            <Pagination
              currentPage={currentPage}
              totalItems={filteredReminders.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCurrentPage}
            />
          </div>
        )
      ) : (
        /* ─── CALENDAR VIEW ─── */
        <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border)', overflow: 'hidden' }}>
          {/* Month Mode View */}
          {calendarViewMode === 'month' && (
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <div style={{ minWidth: '700px' }}>
                {/* Day Headers */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', backgroundColor: 'var(--bg-muted)', borderBottom: '1px solid var(--border)' }}>
                {dayNames.map((dName, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: '0.625rem',
                      textAlign: 'center',
                      fontWeight: 600,
                      fontSize: '0.75rem',
                      color: 'var(--text-secondary)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em',
                    }}
                  >
                    {dName}
                  </div>
                ))}
              </div>

              {/* Month Grid Cells */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gridAutoRows: 'minmax(120px, auto)' }}>
                {monthGridDays.map((cell, idx) => {
                  const dateKey = getLocalDateKey(cell.date);
                  const isToday = dateKey === todayKeyStr;
                  const isPast = dateKey < todayKeyStr;
                  const dayReminders = remindersByDate[dateKey] || [];
                  const displayReminders = dayReminders.slice(0, 3);
                  const extraCount = dayReminders.length - 3;

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        if (!isPast && canCreate) {
                          openCreateModal(cell.date);
                        }
                      }}
                      style={{
                        padding: '0.5rem',
                        borderRight: (idx + 1) % 7 === 0 ? 'none' : '1px solid var(--border)',
                        borderBottom: '1px solid var(--border)',
                        backgroundColor: isToday
                          ? 'rgba(37, 99, 235, 0.05)'
                          : isPast
                            ? cell.isCurrentMonth
                              ? 'rgba(0, 0, 0, 0.02)'
                              : 'var(--bg-muted)'
                            : cell.isCurrentMonth
                              ? 'var(--bg-surface)'
                              : 'var(--bg-muted)',
                        opacity: isPast ? (cell.isCurrentMonth ? 0.65 : 0.4) : cell.isCurrentMonth ? 1 : 0.5,
                        minHeight: '120px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.375rem',
                        cursor: !isPast && canCreate ? 'pointer' : 'default',
                        transition: 'background-color 0.15s ease',
                      }}
                      title={
                        isPast
                          ? t('reminders.calendar.pastDateTooltip', { defaultValue: 'Past date — reminders cannot be scheduled' })
                          : canCreate
                            ? t('reminders.calendar.clickToCreate', { defaultValue: 'Click to create reminder for this date' })
                            : undefined
                      }
                    >
                      {/* Cell Day Header */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span
                          style={{
                            fontSize: '0.8125rem',
                            fontWeight: isToday ? 700 : 500,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '26px',
                            height: '26px',
                            borderRadius: '50%',
                            backgroundColor: isToday ? 'var(--primary)' : 'transparent',
                            color: isToday ? '#FFFFFF' : 'var(--text-primary)',
                            boxShadow: isToday ? '0 2px 6px var(--primary-glow)' : 'none',
                          }}
                        >
                          {cell.date.getDate()}
                        </span>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          {dayReminders.length > 0 && (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                setDayModal({ isOpen: true, date: cell.date, reminders: dayReminders });
                              }}
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: 'var(--primary-text)',
                                cursor: 'pointer',
                                padding: '1px 6px',
                                borderRadius: '10px',
                                backgroundColor: 'rgba(37, 99, 235, 0.12)',
                                border: '1px solid rgba(37, 99, 235, 0.22)',
                              }}
                              title={t('reminders.calendar.remindersCount', { count: dayReminders.length })}
                            >
                              {dayReminders.length}
                            </span>
                          )}
                          {!isPast && canCreate && (
                            <button
                              type="button"
                              className="btn-action"
                              style={{
                                width: '22px',
                                height: '22px',
                                padding: 0,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: '50%',
                                color: 'var(--primary-text)',
                                backgroundColor: 'var(--primary-light)',
                                border: '1px solid rgba(37, 99, 235, 0.22)',
                                cursor: 'pointer',
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                openCreateModal(cell.date);
                              }}
                              title={t('reminders.calendar.addReminderForDate', { defaultValue: 'Add reminder for this date' })}
                            >
                              <Plus size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Reminder Item Chips */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', flex: 1 }}>
                        {displayReminders.map((rem) => {
                          const pConfig = PRIORITY_CONFIG[rem.priority] || PRIORITY_CONFIG.MEDIUM;
                          const sConfig = STATUS_CONFIG[rem.status] || STATUS_CONFIG.PENDING;
                          return (
                            <div
                              key={rem.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                openViewModal(rem);
                              }}
                              style={{
                                padding: '4px 6px',
                                borderRadius: '5px',
                                backgroundColor: pConfig.bg,
                                borderLeft: `3px solid ${pConfig.color}`,
                                borderTop: `1px solid ${pConfig.border}`,
                                borderRight: `1px solid ${pConfig.border}`,
                                borderBottom: `1px solid ${pConfig.border}`,
                                cursor: 'pointer',
                                fontSize: '0.75rem',
                                color: 'var(--text-primary)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '2px',
                                transition: 'transform 0.12s ease, box-shadow 0.12s ease',
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.transform = 'translateY(-1px)';
                                e.currentTarget.style.boxShadow = '0 2px 6px rgba(0,0,0,0.06)';
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.boxShadow = 'none';
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600 }}>
                                <span style={{ fontSize: '0.75rem', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                                  {rem.title}
                                </span>
                                <span style={{ color: sConfig.color, display: 'flex', alignItems: 'center' }}>
                                  {sConfig.icon}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)' }}>
                                ⏰ {rem.reminderTime}
                              </div>
                            </div>
                          );
                        })}

                        {extraCount > 0 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDayModal({ isOpen: true, date: cell.date, reminders: dayReminders });
                            }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--primary-text)',
                              fontSize: '0.7188rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              textAlign: 'left',
                              padding: '2px 4px',
                            }}
                          >
                            + {extraCount} {t('common.more', { defaultValue: 'more' })}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          )}

          {/* Week Mode View */}
          {calendarViewMode === 'week' && (
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <div style={{ minWidth: '700px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', backgroundColor: 'var(--bg-muted)', borderBottom: '1px solid var(--border)' }}>
                {weekGridDays.map((wDate, idx) => {
                  const dateKey = getLocalDateKey(wDate);
                  const isToday = dateKey === todayKeyStr;
                  const isPast = dateKey < todayKeyStr;
                  const dayName = formatDate(toNoonDate(wDate), i18n.language, user?.timezone, { weekday: 'short', day: undefined, month: undefined, year: undefined });

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        if (!isPast && canCreate) {
                          openCreateModal(wDate);
                        }
                      }}
                      style={{
                        padding: '0.75rem',
                        textAlign: 'center',
                        borderRight: idx === 6 ? 'none' : '1px solid var(--border)',
                        backgroundColor: isToday ? 'rgba(37, 99, 235, 0.08)' : isPast ? 'rgba(0,0,0,0.02)' : 'transparent',
                        opacity: isPast ? 0.7 : 1,
                        cursor: !isPast && canCreate ? 'pointer' : 'default',
                      }}
                      title={!isPast && canCreate ? t('reminders.calendar.clickToCreate', { defaultValue: 'Click to create reminder for this date' }) : undefined}
                    >
                      <div style={{ fontSize: '0.7188rem', color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 600 }}>{dayName}</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 700, color: isToday ? 'var(--primary-text)' : 'var(--text-primary)', marginTop: '2px' }}>{wDate.getDate()}</div>
                      {!isPast && canCreate && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            marginTop: '4px',
                            padding: '2px 8px',
                            borderRadius: '10px',
                            fontSize: '0.6875rem',
                            fontWeight: 600,
                            backgroundColor: 'var(--primary-light)',
                            color: 'var(--primary-text)',
                          }}
                        >
                          <Plus size={11} /> {t('common.add', { defaultValue: 'Add' })}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', minHeight: '400px' }}>
                {weekGridDays.map((wDate, idx) => {
                  const dateKey = getLocalDateKey(wDate);
                  const isPast = dateKey < todayKeyStr;
                  const dayReminders = remindersByDate[dateKey] || [];

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        if (!isPast && canCreate) {
                          openCreateModal(wDate);
                        }
                      }}
                      style={{
                        padding: '0.5rem',
                        borderRight: idx === 6 ? 'none' : '1px solid var(--border)',
                        backgroundColor: isPast ? 'rgba(0, 0, 0, 0.015)' : 'transparent',
                        opacity: isPast ? 0.7 : 1,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.5rem',
                        cursor: !isPast && canCreate ? 'pointer' : 'default',
                      }}
                      title={!isPast && canCreate ? t('reminders.calendar.clickToCreate', { defaultValue: 'Click to create reminder for this date' }) : undefined}
                    >
                      {dayReminders.length === 0 ? (
                        <div style={{ padding: '2rem 0.5rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                          {!isPast && canCreate ? (
                            <span style={{ color: 'var(--primary-text)', fontWeight: 500, fontSize: '0.75rem' }}>
                              + {t('reminders.calendar.clickToAdd', { defaultValue: 'Click to add' })}
                            </span>
                          ) : (
                            '—'
                          )}
                        </div>
                      ) : (
                        <>
                          {dayReminders.map((rem) => {
                            const pConfig = PRIORITY_CONFIG[rem.priority] || PRIORITY_CONFIG.MEDIUM;
                            const sConfig = STATUS_CONFIG[rem.status] || STATUS_CONFIG.PENDING;
                            return (
                              <div
                                key={rem.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openViewModal(rem);
                                }}
                                style={{
                                  padding: '6px 8px',
                                  borderRadius: '6px',
                                  backgroundColor: pConfig.bg,
                                  borderLeft: `3px solid ${pConfig.color}`,
                                  borderTop: `1px solid ${pConfig.border}`,
                                  borderRight: `1px solid ${pConfig.border}`,
                                  borderBottom: `1px solid ${pConfig.border}`,
                                  cursor: 'pointer',
                                  fontSize: '0.75rem',
                                }}
                              >
                                <div style={{ fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <span>{rem.title}</span>
                                  <span style={{ color: sConfig.color }}>{sConfig.icon}</span>
                                </div>
                                <div style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                  ⏰ {rem.reminderTime}
                                </div>
                              </div>
                            );
                          })}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          )}

          {/* Day Mode View */}
          {calendarViewMode === 'day' && (
            <div style={{ padding: '1.5rem' }}>
              {(() => {
                const dateKey = getLocalDateKey(currentDate);
                const isPast = dateKey < todayKeyStr;
                const dayReminders = remindersByDate[dateKey] || [];

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    {/* Day View Top Header & Action Row */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', borderBottom: '1px solid var(--border)', paddingBottom: '1rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: dateKey === todayKeyStr ? 'var(--primary)' : 'var(--bg-muted)', color: dateKey === todayKeyStr ? '#FFFFFF' : 'var(--text-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1rem' }}>
                          {currentDate.getDate()}
                        </div>
                        <div>
                          <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {formatDate(toNoonDate(currentDate), i18n.language, user?.timezone, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                          </h3>
                          <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                            {t('reminders.calendar.remindersCount', { count: dayReminders.length })}
                          </span>
                        </div>
                      </div>

                      <div>
                        {isPast ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '20px', fontSize: '0.8125rem', fontWeight: 500, backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
                            <AlertCircle size={14} />
                            {t('reminders.calendar.pastDayNotice', { defaultValue: 'Past date — reminders cannot be scheduled for past dates' })}
                          </span>
                        ) : canCreate ? (
                          <button
                            className="btn btn--primary"
                            onClick={() => openCreateModal(currentDate)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                          >
                            <Plus size={16} />
                            <span>{t('reminders.calendar.addForThisDay', { defaultValue: 'Add Reminder for this Day' })}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {/* Reminders Cards or Empty State */}
                    {dayReminders.length === 0 ? (
                      <div style={{ padding: '3.5rem 2rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        <CalendarIcon size={44} style={{ opacity: 0.3, marginBottom: '0.75rem' }} />
                        <p style={{ margin: '0 0 1rem 0', fontSize: '0.9375rem', fontWeight: 500 }}>
                          {isPast
                            ? t('reminders.calendar.noRemindersPast', { defaultValue: 'No reminders recorded for this past date.' })
                            : t('reminders.calendar.noReminders', { defaultValue: 'No reminders scheduled for this date.' })}
                        </p>
                        {!isPast && canCreate && (
                          <button className="btn btn--primary" onClick={() => openCreateModal(currentDate)}>
                            <Plus size={16} />
                            <span>{t('reminders.calendar.addForThisDay', { defaultValue: 'Add Reminder for this Day' })}</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
                        {dayReminders.map((rem) => {
                          const pConfig = PRIORITY_CONFIG[rem.priority] || PRIORITY_CONFIG.MEDIUM;
                          const sConfig = STATUS_CONFIG[rem.status] || STATUS_CONFIG.PENDING;
                          return (
                            <div
                              key={rem.id}
                              onClick={() => openViewModal(rem)}
                              style={{
                                padding: '1.125rem',
                                borderRadius: '10px',
                                backgroundColor: pConfig.bg,
                                borderLeft: `5px solid ${pConfig.color}`,
                                borderTop: `1px solid ${pConfig.border}`,
                                borderRight: `1px solid ${pConfig.border}`,
                                borderBottom: `1px solid ${pConfig.border}`,
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.625rem',
                                transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                              }}
                              onMouseEnter={(e) => {
                                e.currentTarget.style.transform = 'translateY(-2px)';
                                e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.06)';
                              }}
                              onMouseLeave={(e) => {
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.boxShadow = 'none';
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <span style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-primary)' }}>{rem.title}</span>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.375rem',
                                    fontSize: '0.75rem',
                                    fontWeight: 600,
                                    color: sConfig.color,
                                    padding: '3px 9px',
                                    borderRadius: '12px',
                                    backgroundColor: 'rgba(255,255,255,0.85)',
                                  }}
                                >
                                  {sConfig.icon}
                                  {t(`enums.reminderStatus.${rem.status}`, { defaultValue: rem.status })}
                                </span>
                              </div>

                              {rem.category && (
                                <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                                  🏷️ {rem.category}
                                </div>
                              )}

                              <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                                ⏰ <strong>{rem.reminderTime}</strong>
                              </div>

                              {rem.description && (
                                <p
                                  style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', margin: 0 }}
                                  title={rem.description.length > 50 ? rem.description : undefined}
                                >
                                  {rem.description.length > 50 ? `${rem.description.slice(0, 50)}...` : rem.description}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* ─── CREATE MODAL ─── */}
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}>
            <div className="modal__header">
              <h3 className="modal__title">{t('reminders.createReminder', { defaultValue: 'New Reminder' })}</h3>
              <button className="modal__close" onClick={() => setShowCreateModal(false)}>
                <X size={18} />
              </button>
            </div>
            {renderFormFields(handleCreate, false)}
          </div>
        </div>
      )}

      {/* ─── EDIT MODAL ─── */}
      {showEditModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}>
            <div className="modal__header">
              <h3 className="modal__title">{t('reminders.editReminder', { defaultValue: 'Edit Reminder' })}</h3>
              <button className="modal__close" onClick={() => setShowEditModal(false)}>
                <X size={18} />
              </button>
            </div>
            {renderFormFields(handleEdit, true)}
          </div>
        </div>
      )}

      {/* ─── VIEW MODAL (ADMIN & OWNER) ─── */}
      {showViewModal && viewingReminder && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}>
            <div className="modal__header">
              <h3 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Eye size={20} style={{ color: 'var(--primary-text)' }} />
                {t('reminders.viewReminder', { defaultValue: 'Reminder Details' })}
              </h3>
              <button className="modal__close" onClick={() => setShowViewModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="modal__body" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Header Info Banner */}
              <div style={{ padding: '1rem', borderRadius: '10px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {viewingReminder.title}
                  </h4>
                  {viewingReminder.category && (
                    <span style={{ fontSize: '0.75rem', fontWeight: 600, padding: '2px 8px', borderRadius: '4px', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', display: 'inline-block', marginTop: '4px' }}>
                      🏷️ {viewingReminder.category}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {/* Priority Badge */}
                  <span style={{ padding: '3px 10px', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, color: PRIORITY_CONFIG[viewingReminder.priority]?.color, backgroundColor: PRIORITY_CONFIG[viewingReminder.priority]?.bg, border: `1px solid ${PRIORITY_CONFIG[viewingReminder.priority]?.border}` }}>
                    {t(`enums.reminderPriority.${viewingReminder.priority}`, { defaultValue: viewingReminder.priority })}
                  </span>
                  {/* Status Badge */}
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 10px', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, color: STATUS_CONFIG[viewingReminder.status]?.color, backgroundColor: STATUS_CONFIG[viewingReminder.status]?.bg, border: `1px solid ${STATUS_CONFIG[viewingReminder.status]?.border}` }}>
                    {STATUS_CONFIG[viewingReminder.status]?.icon}
                    {t(`enums.reminderStatus.${viewingReminder.status}`, { defaultValue: viewingReminder.status })}
                  </span>
                </div>
              </div>

              {/* Details Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1rem' }}>
                <div style={{ padding: '0.875rem', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                    📅 {viewingReminder.recurrence === 'ONE_TIME' ? t('reminders.fields.reminderDate', { defaultValue: 'Reminder Date' }) : t('reminders.recurrencePanel.startDate', { defaultValue: 'Start Date' })}
                  </span>
                  <p style={{ margin: 0, fontWeight: 500 }}>
                    {(viewingReminder.startDate || viewingReminder.reminderDate) ? formatDate(viewingReminder.startDate || viewingReminder.reminderDate, i18n.language, user?.timezone, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                  </p>
                </div>

                <div style={{ padding: '0.875rem', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                    ⏰ {t('reminders.fields.reminderTime', { defaultValue: 'Reminder Time' })}
                  </span>
                  <strong style={{ fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                    {viewingReminder.reminderTime}
                  </strong>
                </div>

                <div style={{ padding: '0.875rem', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)', gridColumn: viewingReminder.recurrence !== 'ONE_TIME' ? '1 / -1' : undefined }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>
                    🔄 {t('reminders.fields.recurrence', { defaultValue: 'Recurrence' })}
                  </span>
                  <strong style={{ fontSize: '0.875rem', color: 'var(--text-primary)', display: 'block' }}>
                    {formatRecurrenceSummary(viewingReminder)}
                  </strong>
                  {viewingReminder.endType === 'AFTER' && viewingReminder.endAfterOccurrences && (
                    <div style={{ marginTop: '0.625rem', paddingTop: '0.625rem', borderTop: '1px dashed var(--border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '4px', fontWeight: 500 }}>
                        <span>{t('reminders.occurrenceProgress', { defaultValue: 'Occurrence Progress' })}</span>
                        <strong style={{ color: viewingCompletedCount >= viewingReminder.endAfterOccurrences ? '#059669' : 'var(--primary-text)' }}>
                          {viewingCompletedCount} / {viewingReminder.endAfterOccurrences} {t('common.done', { defaultValue: 'done' })}
                        </strong>
                      </div>
                      <div style={{ width: '100%', height: '6px', borderRadius: '4px', backgroundColor: 'var(--bg-muted)', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(100, Math.round((viewingCompletedCount / viewingReminder.endAfterOccurrences) * 100))}%`,
                            height: '100%',
                            backgroundColor: viewingCompletedCount >= viewingReminder.endAfterOccurrences ? '#10B981' : 'var(--primary)',
                            borderRadius: '4px',
                            transition: 'width 0.3s ease',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ padding: '0.875rem', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                    🏢 {t('common.branch', { defaultValue: 'Branch' })}
                  </span>
                  <strong style={{ fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                    {viewingReminder.branch?.name || '—'}
                  </strong>
                </div>

                <div style={{ padding: '0.875rem', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                    👤 {t('reminders.createdBy', { defaultValue: 'Created By' })}
                  </span>
                  <strong style={{ fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                    {viewingReminder.createdBy ? `${viewingReminder.createdBy.firstName} ${viewingReminder.createdBy.lastName} (${viewingReminder.createdBy.role})` : '—'}
                  </strong>
                </div>

                <div style={{ padding: '0.875rem', borderRadius: '8px', border: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '2px' }}>
                    ⏰ {t('reminders.lastNotified', { defaultValue: 'Last Notified' })}
                  </span>
                  <p style={{ margin: 0, fontWeight: 500 }}>
                    {viewingReminder.lastNotifiedAt ? formatDateTime(viewingReminder.lastNotifiedAt, i18n.language, user?.timezone) : t('reminders.notNotifiedYet', { defaultValue: 'Not notified yet' })}
                  </p>
                </div>
              </div>

              {/* Description Section */}
              {viewingReminder.description && (
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    {t('reminders.fields.description', { defaultValue: 'Description' })}
                  </label>
                  <div style={{ padding: '0.875rem', borderRadius: '8px', backgroundColor: 'var(--bg-muted)', border: '1px solid var(--border)', fontSize: '0.875rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                    {viewingReminder.description}
                  </div>
                </div>
              )}

              {/* Assigned Team Members Section */}
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
                  <User size={15} />
                  {t('reminders.assignedTeamMembers', { defaultValue: 'Assigned Team Members' })} ({viewingReminder.assignees.length})
                </label>
                {viewingReminder.assignees.length === 0 ? (
                  <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', margin: 0 }}>—</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '0.5rem', marginTop: '0.5rem' }}>
                    {viewingReminder.assignees.map((a) => (
                      <div
                        key={a.id}
                        style={{
                          padding: '0.625rem 0.875rem',
                          borderRadius: '8px',
                          backgroundColor: 'rgba(37, 99, 235, 0.08)',
                          border: '1px solid rgba(37, 99, 235, 0.22)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.625rem',
                        }}
                      >
                        <div style={{ width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--primary)', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8125rem' }}>
                          {a.user.firstName[0]}
                        </div>
                        <div>
                          <strong style={{ display: 'block', fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                            {a.user.firstName} {a.user.lastName}
                          </strong>
                          <span style={{ fontSize: '0.7188rem', color: 'var(--text-secondary)' }}>
                            {a.user.email} • {a.user.role}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Occurrence Breakdown Report (for recurring reminders) */}
              {viewingReminder.recurrence !== 'ONE_TIME' && viewingOccurrencesList.length > 0 && (
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <label className="form-label" style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.375rem', margin: 0 }}>
                      <CalendarIcon size={15} />
                      {t('reminders.occurrenceBreakdown.title', { defaultValue: 'Occurrence Schedule & Breakdown' })}
                    </label>
                    {viewingReminder.endType === 'AFTER' && viewingReminder.endAfterOccurrences && (
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        {t('reminders.occurrenceBreakdown.totalOccurrences', {
                          completed: viewingCompletedCount,
                          total: viewingReminder.endAfterOccurrences,
                          defaultValue: `${viewingCompletedCount} of ${viewingReminder.endAfterOccurrences} completed`,
                        })}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      borderRadius: '8px',
                      border: '1px solid var(--border)',
                      backgroundColor: 'var(--bg-muted)',
                      maxHeight: '220px',
                      overflowY: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      padding: '0.5rem',
                    }}
                  >
                    {viewingOccurrencesList.map((occ) => {
                      const isDone = occ.status === 'COMPLETED';
                      const isCurrent = occ.status === 'CURRENT';
                      const isCancelled = occ.status === 'CANCELLED';

                      return (
                        <div
                          key={occ.number}
                          style={{
                            padding: '0.5rem 0.75rem',
                            borderRadius: '6px',
                            backgroundColor: isCurrent
                              ? 'rgba(37, 99, 235, 0.08)'
                              : isDone
                                ? 'rgba(16, 185, 129, 0.06)'
                                : 'var(--bg-surface)',
                            border: `1px solid ${
                              isCurrent
                                ? 'rgba(37, 99, 235, 0.3)'
                                : isDone
                                  ? 'rgba(16, 185, 129, 0.25)'
                                  : 'var(--border)'
                            }`,
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'background-color 0.15s ease',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                            <span
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.6875rem',
                                fontWeight: 700,
                                backgroundColor: isDone
                                  ? '#10B981'
                                  : isCurrent
                                    ? 'var(--primary)'
                                    : 'var(--bg-muted)',
                                color: isDone || isCurrent ? '#FFFFFF' : 'var(--text-secondary)',
                                border: isDone || isCurrent ? 'none' : '1px solid var(--border)',
                              }}
                            >
                              #{occ.number}
                            </span>
                            <div>
                              <strong style={{ fontSize: '0.8125rem', color: isDone ? 'var(--text-secondary)' : 'var(--text-primary)', textDecoration: isDone ? 'line-through' : 'none' }}>
                                {formatDate(occ.dateKey, i18n.language, user?.timezone, {
                                  weekday: 'short',
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                })}
                              </strong>
                              <span style={{ fontSize: '0.7188rem', color: 'var(--text-muted)', marginLeft: '6px' }}>
                                ⏰ {viewingReminder.reminderTime}
                              </span>
                            </div>
                          </div>

                          <div>
                            {isDone ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '0.6875rem',
                                  fontWeight: 600,
                                  backgroundColor: 'rgba(16, 185, 129, 0.15)',
                                  color: '#059669',
                                  border: '1px solid rgba(16, 185, 129, 0.3)',
                                }}
                              >
                                <CheckCircle2 size={12} />
                                {t('reminders.occurrenceBreakdown.completed', { defaultValue: 'Completed' })}
                              </span>
                            ) : isCurrent ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '0.6875rem',
                                  fontWeight: 600,
                                  backgroundColor: 'var(--primary-light)',
                                  color: 'var(--primary-text)',
                                  border: '1px solid rgba(37, 99, 235, 0.3)',
                                }}
                              >
                                <Clock size={12} />
                                {t('reminders.occurrenceBreakdown.currentDue', { defaultValue: 'Current Due' })}
                              </span>
                            ) : isCancelled ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '0.6875rem',
                                  fontWeight: 600,
                                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                                  color: '#DC2626',
                                  border: '1px solid rgba(239, 68, 68, 0.25)',
                                }}
                              >
                                <XCircle size={12} />
                                {t('reminders.occurrenceBreakdown.cancelled', { defaultValue: 'Cancelled' })}
                              </span>
                            ) : (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '0.6875rem',
                                  fontWeight: 500,
                                  backgroundColor: 'var(--bg-surface)',
                                  color: 'var(--text-muted)',
                                  border: '1px solid var(--border)',
                                }}
                              >
                                <CalendarIcon size={12} />
                                {t('reminders.occurrenceBreakdown.upcoming', { defaultValue: 'Upcoming' })}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {viewingReminder.endType === 'NEVER' && (
                      <div style={{ padding: '4px 8px', textAlign: 'center', fontSize: '0.6875rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        {t('reminders.occurrenceBreakdown.showingNext', { count: 15, defaultValue: 'Showing next 15 occurrences (series repeats indefinitely)' })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="modal__footer" style={{ padding: '1rem 1.75rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', backgroundColor: 'var(--bg-surface)', marginTop: 0 }}>
              <button className="btn btn--outline" onClick={() => setShowViewModal(false)}>
                {t('common.close', { defaultValue: 'Close' })}
              </button>
              {canEdit && viewingReminder.status === 'PENDING' && (
                <button
                  className="btn btn--primary"
                  onClick={() => {
                    setShowViewModal(false);
                    openEditModal(viewingReminder);
                  }}
                >
                  <Edit3 size={15} />
                  <span>{t('common.edit', { defaultValue: 'Edit' })}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── DELETE MODAL ─── */}
      {showDeleteModal && deletingReminder && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '440px', display: 'flex', flexDirection: 'column' }}>
            <div className="modal__header">
              <h3 className="modal__title">{t('reminders.confirmDelete.title', { defaultValue: 'Delete Reminder' })}</h3>
              <button className="modal__close" onClick={() => setShowDeleteModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal__body">
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                {t('reminders.confirmDelete.message', { defaultValue: 'Are you sure you want to delete this reminder?' })}
              </p>
              <div style={{ marginTop: '0.75rem', padding: '0.75rem', backgroundColor: 'var(--bg-muted)', borderRadius: '6px' }}>
                <strong style={{ display: 'block', fontSize: '0.875rem' }}>{deletingReminder.title}</strong>
                {deletingReminder.category && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{deletingReminder.category}</span>
                )}
              </div>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.75rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', backgroundColor: 'var(--bg-surface)', marginTop: 0 }}>
              <button className="btn btn--outline" onClick={() => setShowDeleteModal(false)} disabled={deleting}>
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </button>
              <button className="btn btn--danger" onClick={handleDelete} disabled={deleting}>
                {deleting ? (
                  <>
                    <Loader2 size={16} className="spinner" />
                    <span>{t('common.deleting', { defaultValue: 'Deleting...' })}</span>
                  </>
                ) : (
                  <span>{t('common.delete', { defaultValue: 'Delete' })}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── STOP RECURRENCE / CANCEL MODAL ─── */}
      {stoppingReminder && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '440px', display: 'flex', flexDirection: 'column' }}>
            <div className="modal__header">
              <h3 className="modal__title">
                {stoppingReminder.recurrence !== 'ONE_TIME'
                  ? t('reminders.stopRecurrence.title', { defaultValue: 'Stop Recurrence' })
                  : t('reminders.cancelReminder.title', { defaultValue: 'Cancel Reminder' })}
              </h3>
              <button
                className="modal__close"
                onClick={() => setStoppingReminder(null)}
                disabled={stopping}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1.25rem 1.75rem' }}>
              <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {stoppingReminder.recurrence !== 'ONE_TIME'
                  ? t('reminders.stopRecurrence.confirmMessage', {
                      title: stoppingReminder.title,
                      defaultValue: `Are you sure you want to stop the recurrence for "${stoppingReminder.title}"? Upcoming scheduled notifications will be stopped and status will be updated to Cancelled.`,
                    })
                  : t('reminders.cancelReminder.confirmMessage', {
                      title: stoppingReminder.title,
                      defaultValue: `Are you sure you want to cancel the reminder "${stoppingReminder.title}"? No notifications will be sent and status will be updated to Cancelled.`,
                    })}
              </p>
            </div>
            <div
              className="modal__footer"
              style={{
                padding: '1rem 1.75rem',
                borderTop: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '0.75rem',
                backgroundColor: 'var(--bg-surface)',
                marginTop: 0,
              }}
            >
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setStoppingReminder(null)}
                disabled={stopping}
              >
                {t('common.cancel', { defaultValue: 'Cancel' })}
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={handleStopReminder}
                disabled={stopping}
              >
                {stopping ? (
                  <>
                    <Loader2 size={16} className="spinner" />
                    <span>{t('common.processing', { defaultValue: 'Processing...' })}</span>
                  </>
                ) : (
                  <span>
                    {stoppingReminder.recurrence !== 'ONE_TIME'
                      ? t('reminders.stopRecurrence.action', { defaultValue: 'Stop Recurrence' })
                      : t('reminders.cancelReminder.action', { defaultValue: 'Cancel Reminder' })}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── DAY DETAIL MODAL ─── */}
      {dayModal.isOpen && dayModal.date && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '540px', display: 'flex', flexDirection: 'column', maxHeight: '85vh' }}>
            <div className="modal__header">
              <div>
                <h3 className="modal__title">
                  {t('reminders.calendar.titleDate', { defaultValue: 'Reminders for' })}{' '}
                  {formatDate(toNoonDate(dayModal.date), i18n.language, user?.timezone, { day: 'numeric', month: 'long', year: 'numeric' })}
                </h3>
                {getLocalDateKey(dayModal.date) < todayKeyStr && (
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '2px' }}>
                    {t('reminders.calendar.pastDate', { defaultValue: 'Past Date' })}
                  </span>
                )}
              </div>
              <button className="modal__close" onClick={() => setDayModal({ isOpen: false, date: null, reminders: [] })}>
                <X size={18} />
              </button>
            </div>
            <div className="modal__body" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {dayModal.reminders.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                  {t('reminders.calendar.noReminders', { defaultValue: 'No reminders on this date' })}
                </div>
              ) : (
                dayModal.reminders.map((rem) => {
                  const pConfig = PRIORITY_CONFIG[rem.priority] || PRIORITY_CONFIG.MEDIUM;
                  const sConfig = STATUS_CONFIG[rem.status] || STATUS_CONFIG.PENDING;
                  return (
                    <div
                      key={rem.id}
                      style={{
                        padding: '0.75rem',
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-muted)',
                        borderLeft: `4px solid ${pConfig.color}`,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{rem.title}</div>
                        {rem.category && (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{rem.category} • </span>
                        )}
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>⏰ {rem.reminderTime}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: sConfig.color }}>
                          {t(`enums.reminderStatus.${rem.status}`, { defaultValue: rem.status })}
                        </span>
                        <button
                          className="btn-action"
                          onClick={() => {
                            setDayModal({ isOpen: false, date: null, reminders: [] });
                            openViewModal(rem);
                          }}
                          title={t('reminders.viewDetails', { defaultValue: 'View Details' })}
                        >
                          <Eye size={16} />
                        </button>
                        {canEdit && (
                          <button
                            className="btn-action btn-action--edit"
                            onClick={() => {
                              setDayModal({ isOpen: false, date: null, reminders: [] });
                              openEditModal(rem);
                            }}
                            title={t('common.edit', { defaultValue: 'Edit' })}
                          >
                            <Edit3 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.75rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-surface)', marginTop: 0 }}>
              <div>
                {getLocalDateKey(dayModal.date) >= todayKeyStr && canCreate && (
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => {
                      const targetDate = dayModal.date;
                      setDayModal({ isOpen: false, date: null, reminders: [] });
                      if (targetDate) openCreateModal(targetDate);
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem' }}
                  >
                    <Plus size={14} />
                    <span>{t('reminders.createReminder', { defaultValue: 'New Reminder' })}</span>
                  </button>
                )}
              </div>
              <button className="btn btn--outline" onClick={() => setDayModal({ isOpen: false, date: null, reminders: [] })}>
                {t('common.close', { defaultValue: 'Close' })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
