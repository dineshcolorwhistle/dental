import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ClipboardList,
  Plus,
  Search,
  X,
  AlertCircle,
  Loader2,
  ArrowUpDown,
  Trash2,
  ChevronUp,
  ChevronDown,
  CircleDot,
  Clock,
  PlayCircle,
  ShieldCheck,
  CheckCircle2,
  FileText,
  PlusCircle,
  Eye,
  Pencil,
  Lock,
  QrCode,
  MessageCircle,
  Calendar,
  Check,
  CreditCard,
  Stethoscope,
  RotateCcw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  workOrderService,
  doctorService,
  messagingService,
  prosthesisTypeService,
  technicianService,
  branchService,
  processService,
  adminService,
  paymentMethodService,
  type WorkOrderListItem,
  type CreateWorkOrderPayload,
  type CreateWorkOrderProcessPayload,
  type DoctorListItem,
  type ProsthesisTypeListItem,
  type TechnicianListItem,
  type BranchListItem,
  type ProcessListItem,
  type AdminListItem,
  type PaymentMethodItem,
} from '../services';
import { useTranslation } from 'react-i18next';
import { useAuth, useSocket } from '../context';
import { useAppDate } from '../hooks';
import { Pagination, SearchableSelect, ViewWorkOrderModal, QRLabelModal, ToothIcon, RoleBadge } from '../components';

type StatusFilter = 'ALL' | 'CREATED' | 'ASSIGNED' | 'IN_PROGRESS' | 'INTERNAL_VERIFICATION' | 'EXTERNAL_VERIFICATION' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
  CREATED: { label: 'Created', color: '#6B7280', bg: '#F3F4F6', icon: <CircleDot size={12} /> },
  ASSIGNED: { label: 'Assigned', color: '#3B82F6', bg: '#EFF6FF', icon: <Clock size={12} /> },
  IN_PROGRESS: { label: 'In Progress', color: '#F59E0B', bg: '#FFFBEB', icon: <PlayCircle size={12} /> },
  INTERNAL_VERIFICATION: { label: 'Internal Verification', color: '#8B5CF6', bg: '#F5F3FF', icon: <ShieldCheck size={12} /> },
  EXTERNAL_VERIFICATION: { label: 'External Verification', color: '#6366F1', bg: '#EEF2FF', icon: <ShieldCheck size={12} /> },
  COMPLETED: { label: 'Completed', color: '#10B981', bg: '#ECFDF5', icon: <CheckCircle2 size={12} /> },
  FAILED: { label: 'Failed', color: '#EF4444', bg: '#FEF2F2', icon: <AlertCircle size={12} /> },
  CANCELLED: { label: 'Cancelled', color: '#F97316', bg: '#FFF3E0', icon: <X size={12} /> },
};

const PROCESS_STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; border: string; icon: React.ReactNode }> = {
  NOT_STARTED: { label: 'Not Started', color: '#64748B', bg: '#F8FAFC', border: '#E2E8F0', icon: <CircleDot size={12} /> },
  IN_PROGRESS: { label: 'In Progress', color: '#D97706', bg: '#FFFBEB', border: '#FDE68A', icon: <PlayCircle size={12} /> },
  PAUSED: { label: 'Paused', color: '#7C3AED', bg: '#F5F3FF', border: '#DDD6FE', icon: <Clock size={12} /> },
  COMPLETED: { label: 'Completed', color: '#059669', bg: '#ECFDF5', border: '#A7F3D0', icon: <CheckCircle2 size={12} /> },
  FAILED: { label: 'Failed', color: '#DC2626', bg: '#FEF2F2', border: '#FECACA', icon: <AlertCircle size={12} /> },
  CANCELLED: { label: 'Cancelled', color: '#EA580C', bg: '#FFF7ED', border: '#FED7AA', icon: <X size={12} /> },
};

interface PaymentHistoryItem {
  id?: string;
  amount: number;
  paymentMethod?: string;
  notes?: string;
  date: string;
  registeredBy?: string;
}

const parseNotesAndPayments = (notesString: string | null): { userNotes: string; payments: PaymentHistoryItem[] } => {
  if (!notesString) return { userNotes: '', payments: [] };
  const startTag = '<!-- PAYMENTS_START -->';
  const endTag = '<!-- PAYMENTS_END -->';
  const startIndex = notesString.indexOf(startTag);
  const endIndex = notesString.indexOf(endTag);
  
  if (startIndex !== -1 && endIndex !== -1) {
    const userNotes = (notesString.substring(0, startIndex) + notesString.substring(endIndex + endTag.length)).trim();
    const paymentsJson = notesString.substring(startIndex + startTag.length, endIndex).trim();
    let payments = [];
    try {
      payments = JSON.parse(paymentsJson);
    } catch (e) {
      console.error('Failed to parse payment log', e);
    }
    return { userNotes, payments };
  }
  return { userNotes: notesString.trim(), payments: [] };
};

const stringifyNotesAndPayments = (userNotes: string, payments: PaymentHistoryItem[]): string => {
  const cleanedNotes = userNotes.trim();
  if (payments.length === 0) return cleanedNotes;
  return `${cleanedNotes}\n\n<!-- PAYMENTS_START -->${JSON.stringify(payments)}<!-- PAYMENTS_END -->`;
};

interface ProcessFormItem {
  id?: string;
  tempId: string;
  processName: string;
  technicianId: string;
  sequence: number;
  isVerification: boolean;
  processType?: 'PRODUCTION' | 'INTERNAL_VERIFICATION' | 'EXTERNAL_VERIFICATION';
  status?: 'NOT_STARTED' | 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  rework?: boolean;
  reworkCount?: number;
  reworkActive?: boolean;
}

const calculateWorkOrderStatus = (
  processes: ProcessFormItem[]
): 'CREATED' | 'ASSIGNED' | 'IN_PROGRESS' | 'INTERNAL_VERIFICATION' | 'EXTERNAL_VERIFICATION' | 'COMPLETED' | 'FAILED' | 'CANCELLED' => {
  if (!processes || processes.length === 0) {
    return 'CREATED';
  }

  const sorted = [...processes].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0));

  if (sorted.some((p) => p.status === 'FAILED')) {
    return 'FAILED';
  }

  if (sorted.some((p) => p.status === 'CANCELLED')) {
    return 'CANCELLED';
  }

  if (sorted.every((p) => p.status === 'COMPLETED')) {
    return 'COMPLETED';
  }

  const inProgressProc = sorted.find(
    (p) => p.status === 'IN_PROGRESS' || p.status === 'PAUSED'
  );
  if (inProgressProc) {
    if (inProgressProc.isVerification) {
      const isExternal =
        inProgressProc.processType === 'EXTERNAL_VERIFICATION' ||
        (!inProgressProc.technicianId && inProgressProc.processType !== 'INTERNAL_VERIFICATION');
      return isExternal ? 'EXTERNAL_VERIFICATION' : 'INTERNAL_VERIFICATION';
    }
    return 'IN_PROGRESS';
  }

  const nextStep = sorted.find(
    (p) =>
      p.status !== 'COMPLETED' &&
      p.status !== 'FAILED' &&
      p.status !== 'CANCELLED'
  );

  if (nextStep && nextStep.isVerification) {
    const isExternal =
      nextStep.processType === 'EXTERNAL_VERIFICATION' ||
      (!nextStep.technicianId && nextStep.processType !== 'INTERNAL_VERIFICATION');
    return isExternal ? 'EXTERNAL_VERIFICATION' : 'INTERNAL_VERIFICATION';
  }

  const allNotStarted = sorted.every((p) => !p.status || p.status === 'NOT_STARTED');
  if (allNotStarted) {
    const allAssigned = sorted.length > 0 && sorted.every((p) => {
      const isExternal =
        p.processType === 'EXTERNAL_VERIFICATION' ||
        (p.isVerification && !p.technicianId && p.processType !== 'INTERNAL_VERIFICATION');
      if (isExternal) return true;
      return !!p.technicianId;
    });
    return allAssigned ? 'ASSIGNED' : 'CREATED';
  }

  return 'IN_PROGRESS';
};

import { NoteHistoryThread } from '../components/NoteHistoryThread';

export function WorkOrdersPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { formatDateTime: appFormatDateTime, formatDate: appFormatDate, formatCurrency } = useAppDate();
  const { socket, isConnected } = useSocket();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'ADMIN';
  const isOwner = user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN';
  const canDelete = isOwner;
  const canCreate = isAdmin;
  const canEdit = isAdmin;

  const [workOrders, setWorkOrders] = useState<WorkOrderListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [compactView, setCompactView] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<StatusFilter>('ALL');
  type PaymentStatusFilter = 'ALL' | 'PAID' | 'PARTIAL' | 'UNPAID';
  const [selectedPaymentFilter, setSelectedPaymentFilter] = useState<PaymentStatusFilter>('ALL');
  const [quickPayWO, setQuickPayWO] = useState<WorkOrderListItem | null>(null);
  const [quickPaying, setQuickPaying] = useState(false);
  const [branches, setBranches] = useState<BranchListItem[]>([]);
  const [unreadChatCounts, setUnreadChatCounts] = useState<Record<string, number>>({});
  const [onlyUnreadFilter, setOnlyUnreadFilter] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const PAGE_SIZE = 10;

  const unreadWOCount = useMemo(() => {
    return Object.values(unreadChatCounts).filter((count) => count > 0).length;
  }, [unreadChatCounts]);

  const workOrdersRef = useRef<WorkOrderListItem[]>([]);
  useEffect(() => {
    workOrdersRef.current = workOrders;
  }, [workOrders]);

  useEffect(() => { setCurrentPage(0); }, [search, selectedBranchFilter, selectedStatusFilter, selectedPaymentFilter, onlyUnreadFilter]);

  const [sortField, setSortField] = useState<'folioNumber' | 'patient' | 'createdAt'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [saving, setSaving] = useState(false);

  // Delete modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [woToDelete, setWoToDelete] = useState<WorkOrderListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // View modal
  const [showViewModal, setShowViewModal] = useState(false);
  const [selectedWO, setSelectedWO] = useState<WorkOrderListItem | null>(null);
  const [viewModalInitialTab, setViewModalInitialTab] = useState<'general' | 'chat'>('general');

  useEffect(() => {
    const selectWoId = searchParams.get('selectWo');
    if (selectWoId && !showViewModal) {
      const found = workOrders.find((w) => w.id === selectWoId);
      if (found) {
        setSelectedWO(found);
        setShowViewModal(true);
        setSearchParams(
          (params) => {
            const next = new URLSearchParams(params);
            next.delete('selectWo');
            return next;
          },
          { replace: true }
        );
      } else if (!loading) {
        workOrderService
          .getById(selectWoId)
          .then((wo) => {
            if (wo) {
              setSelectedWO(wo);
              setShowViewModal(true);
              setSearchParams(
                (params) => {
                  const next = new URLSearchParams(params);
                  next.delete('selectWo');
                  return next;
                },
                { replace: true }
              );
            }
          })
          .catch(() => {
            // Ignore if not found
          });
      }
    }
  }, [searchParams, setSearchParams, workOrders, loading, showViewModal]);

  // Edit modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingWO, setEditingWO] = useState<WorkOrderListItem | null>(null);
  const [isReworkFlow, setIsReworkFlow] = useState<boolean>(false);
  const [reworkVerificationProcessId, setReworkVerificationProcessId] = useState<string | null>(null);

  // QR modal
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrWO, setQrWO] = useState<WorkOrderListItem | null>(null);

  // Reference data for create form
  const [doctors, setDoctors] = useState<DoctorListItem[]>([]);
  const [prosthesisTypes, setProsthesisTypes] = useState<ProsthesisTypeListItem[]>([]);
  const [technicians, setTechnicians] = useState<TechnicianListItem[]>([]);
  const [availableProcesses, setAvailableProcesses] = useState<ProcessListItem[]>([]);
  const [admins, setAdmins] = useState<AdminListItem[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);

  // Edit modal payment history state
  const [editPayments, setEditPayments] = useState<PaymentHistoryItem[]>([]);
  const [initialBasePayment, setInitialBasePayment] = useState<number>(0);
  const [addPayAmount, setAddPayAmount] = useState<string>('');
  const [addPayMethod, setAddPayMethod] = useState<string>('');
  const [addPayNotes, setAddPayNotes] = useState<string>('');

  // Create modal payment history state
  const [createPayments, setCreatePayments] = useState<PaymentHistoryItem[]>([]);
  const [createAddPayAmount, setCreateAddPayAmount] = useState<string>('');
  const [createAddPayMethod, setCreateAddPayMethod] = useState<string>('');
  const [createAddPayNotes, setCreateAddPayNotes] = useState<string>('');

  // Form state
  const [form, setForm] = useState({
    doctorId: '',
    patient: '',
    boxNumber: '',
    fileNumber: '',
    prosthesisTypeId: '',
    specification: '',
    color: '',
    notes: '',
    deliveryDate: '',
    totalQuote: '0',
    initialPayment: '',
    paymentReferenceNumber: '',
    paymentReferenceNumbers: [] as string[],
    branchId: '',
  });
  const [refInput, setRefInput] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [processList, setProcessList] = useState<ProcessFormItem[]>([]);
  const [processesModified, setProcessesModified] = useState(false);
  const [generatedFolio, setGeneratedFolio] = useState('');

  // Tab Wizard States
  const [modalTab, setModalTab] = useState<'details' | 'processes' | 'payments'>('details');
  const currentWOStatus = useMemo(() => {
    if (!editingWO) return 'CREATED';
    if (editingWO.status === 'CREATED') return 'CREATED';
    return calculateWorkOrderStatus(processList);
  }, [editingWO, processList]);
  const currentProcessIdx = useMemo(() => {
    if (!processList || processList.length === 0) return -1;
    if (currentWOStatus === 'COMPLETED' || currentWOStatus === 'FAILED' || currentWOStatus === 'CANCELLED') {
      return -1;
    }
    const inProgIdx = processList.findIndex((p) => p.status === 'IN_PROGRESS' || p.status === 'PAUSED');
    if (inProgIdx !== -1) return inProgIdx;

    if (currentWOStatus !== 'CREATED') {
      const nextIdx = processList.findIndex(
        (p) => p.status !== 'COMPLETED' && p.status !== 'FAILED' && p.status !== 'CANCELLED'
      );
      if (nextIdx !== -1) return nextIdx;
    }
    return -1;
  }, [processList, currentWOStatus]);
  const [showConfirmPopup, setShowConfirmPopup] = useState(false);
  const [pendingAction, setPendingAction] = useState<'CREATE_ASSIGN' | 'EDIT_ASSIGN' | null>(null);

  const handleAddNote = async (content: string) => {
    if (!editingWO) return;
    const newNote = await workOrderService.addNote(editingWO.id, content);
    setEditingWO((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        notesList: [...(prev.notesList || []), newNote],
      };
    });
    setWorkOrders((prev) =>
      prev.map((wo) =>
        wo.id === editingWO.id
          ? { ...wo, notesList: [...(wo.notesList || []), newNote] }
          : wo
      )
    );
  };

  const handleAddPaymentRef = () => {
    if (!refInput.trim()) return;
    setForm(prev => ({
      ...prev,
      paymentReferenceNumbers: [...prev.paymentReferenceNumbers, refInput.trim()]
    }));
    setRefInput('');
  };

  const handleRemovePaymentRef = (indexToRemove: number) => {
    setForm(prev => ({
      ...prev,
      paymentReferenceNumbers: prev.paymentReferenceNumbers.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  const handleUpdateNote = async (noteId: string, content: string) => {
    if (!editingWO) return;
    const updatedNote = await workOrderService.updateNote(editingWO.id, noteId, content);
    setEditingWO((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        notesList: (prev.notesList || []).map((n) => (n.id === noteId ? updatedNote : n)),
      };
    });
    setWorkOrders((prev) =>
      prev.map((wo) =>
        wo.id === editingWO.id
          ? {
              ...wo,
              notesList: (wo.notesList || []).map((n) => (n.id === noteId ? updatedNote : n)),
            }
          : wo
      )
    );
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!editingWO) return;
    await workOrderService.deleteNote(editingWO.id, noteId);
    setEditingWO((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        notesList: (prev.notesList || []).filter((n) => n.id !== noteId),
      };
    });
    setWorkOrders((prev) =>
      prev.map((wo) =>
        wo.id === editingWO.id
          ? {
              ...wo,
              notesList: (wo.notesList || []).filter((n) => n.id !== noteId),
            }
          : wo
      )
    );
  };

  // Add process inline
  const [showAddProcess, setShowAddProcess] = useState(false);
  const [newProcessId, setNewProcessId] = useState('');
  const [newProcessName, setNewProcessName] = useState('');
  const [newProcessTechnicianId, setNewProcessTechnicianId] = useState('');

  // ─── Data Fetching ───────────────────────────
  const fetchData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const branchScope = isAdmin ? user?.branchId || undefined : undefined;
      const [woData, branchData, chatCounts] = await Promise.all([
        workOrderService.getAll(branchScope),
        (isAdmin ? Promise.resolve([]) : branchService.getAll()).catch(() => []),
        messagingService.getWorkOrderUnreadCounts().catch(() => ({})),
      ]);
      setWorkOrders(woData);
      setBranches(branchData.filter((b) => b.isActive));
      setUnreadChatCounts(chatCounts);
    } catch (err) {
      toast.error(t('workOrders.failedLoad', { defaultValue: 'Failed to load work orders' }));
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [isAdmin, user?.branchId, t]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!socket) return;

    const handleSocketUpdate = () => {
      fetchData(true);
    };

    const handleMessageReceived = (msg: any) => {
      if (msg.conversation?.workOrderId) {
        const woId = msg.conversation.workOrderId;
        setUnreadChatCounts((prev) => ({
          ...prev,
          [woId]: (prev[woId] || 0) + 1,
        }));

        const targetWO = workOrdersRef.current.find((w) => w.id === woId);
        const folio = targetWO?.folioNumber || 'Work Order';
        const patient = targetWO?.patient ? ` (${targetWO.patient})` : '';

        toast(
          (tToast) => (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <MessageCircle size={18} style={{ color: '#8B5CF6', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-heading, #1E293B)' }}>
                    {t('workOrderChat.newMessage', { defaultValue: 'New Message' })}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #64748B)' }}>
                    {folio}{patient}
                  </div>
                </div>
              </div>
              <button
                className="btn btn--sm btn--primary"
                style={{ padding: '0.25rem 0.65rem', fontSize: '0.75rem' }}
                onClick={() => {
                  toast.dismiss(tToast.id);
                  if (targetWO) {
                    setSelectedWO(targetWO);
                    setViewModalInitialTab('chat');
                    setShowViewModal(true);
                    setUnreadChatCounts((prev) => ({ ...prev, [woId]: 0 }));
                  }
                }}
              >
                {t('common.view', { defaultValue: 'Open' })}
              </button>
            </div>
          ),
          { duration: 6000, id: `wo-msg-${woId}` }
        );
      }
    };

    socket.on('work_order_created', handleSocketUpdate);
    socket.on('work_order_updated', handleSocketUpdate);
    socket.on('message_received', handleMessageReceived);

    return () => {
      socket.off('work_order_created', handleSocketUpdate);
      socket.off('work_order_updated', handleSocketUpdate);
      socket.off('message_received', handleMessageReceived);
    };
  }, [socket, fetchData, t]);

  useEffect(() => {
    if (isConnected) {
      fetchData(true);
    }
  }, [isConnected, fetchData]);

  useEffect(() => {
    if (location.state?.editWorkOrderId) {
      const targetWoId = location.state.editWorkOrderId;
      const targetTab = location.state.activeTab || 'details';
      const isRework = !!location.state.isReworkFlow || targetTab === 'processes';
      const reworkVerificationId = location.state.reworkVerificationProcessId || null;
      
      const openEditFromState = async () => {
        try {
          const wo = await workOrderService.getById(targetWoId);
          if (wo) {
            if (wo.status === 'COMPLETED') {
              toast.error(t('workOrders.completedCannotEdit', { defaultValue: 'Completed work orders cannot be modified' }));
            } else {
              await handleEditOpen(wo);
            }
            if (isRework) {
              setIsReworkFlow(true);
            }
            if (reworkVerificationId) {
              setReworkVerificationProcessId(reworkVerificationId);
            }
            if (targetTab === 'processes') {
              setModalTab('processes');
            }
          }
        } catch (e) {
          console.error('Failed to auto-open edit modal from state', e);
        }
        // Clear state so it doesn't trigger on reload
        navigate(location.pathname, { replace: true, state: {} });
      };

      openEditFromState();
    }
  }, [location.state, navigate]);



  const loadReferenceData = useCallback(async () => {
    try {
      const branchScope = isAdmin ? user?.branchId || undefined : undefined;
      const [doctorData, ptData, techData, processData, adminData, pmData] = await Promise.all([
        doctorService.getAll(branchScope),
        prosthesisTypeService.getAll(),
        technicianService.getAll(branchScope, true),
        processService.getAll(branchScope),
        adminService.getAll(branchScope),
        paymentMethodService.getAll(true).catch(() => []),
      ]);
      setDoctors(doctorData.filter((d) => d.isActive));
      setProsthesisTypes(ptData);
      setTechnicians(techData.filter((t) => t.status === 'ACTIVE'));
      setAvailableProcesses(processData);
      setAdmins(adminData.filter((a) => a.status === 'ACTIVE'));
      setPaymentMethods(pmData);
    } catch (err) {
      toast.error(t('common.failedLoadReference', { defaultValue: 'Failed to load reference data' }));
      console.error(err);
    }
  }, [isAdmin, user?.branchId, t]);

  // ─── Filtering & Sorting ───────────────────────
  const filtered = workOrders
    .filter((wo) => {
      if (onlyUnreadFilter && !(unreadChatCounts[wo.id] > 0)) return false;
      if (!isAdmin && selectedBranchFilter !== 'ALL' && wo.branchId !== selectedBranchFilter) return false;
      if (selectedStatusFilter !== 'ALL' && wo.status !== selectedStatusFilter) return false;
      if (selectedPaymentFilter !== 'ALL') {
        const q = wo.totalQuote || 0;
        const p = wo.initialPayment || 0;
        if (selectedPaymentFilter === 'PAID') {
          if (!(q > 0 && p >= q)) return false;
        } else if (selectedPaymentFilter === 'PARTIAL') {
          if (!(p > 0 && p < q)) return false;
        } else if (selectedPaymentFilter === 'UNPAID') {
          if (!(q > 0 && (!p || p === 0))) return false;
        }
      }
      if (search) {
        const q = search.toLowerCase();
        return (
          (wo.folioNumber && wo.folioNumber.toLowerCase().includes(q)) ||
          (wo.patient && wo.patient.toLowerCase().includes(q)) ||
          (wo.doctor?.name && wo.doctor.name.toLowerCase().includes(q)) ||
          (wo.prosthesisType?.name && wo.prosthesisType.name.toLowerCase().includes(q)) ||
          (wo.boxNumber && wo.boxNumber.toLowerCase().includes(q))
        );
      }
      return true;
    })
    .sort((a, b) => {
      if (onlyUnreadFilter) {
        const unreadA = unreadChatCounts[a.id] || 0;
        const unreadB = unreadChatCounts[b.id] || 0;
        if (unreadA !== unreadB) return unreadB - unreadA;
      }
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'folioNumber') return mul * (a.folioNumber || '').localeCompare(b.folioNumber || '');
      if (sortField === 'patient') return mul * (a.patient || '').localeCompare(b.patient || '');
      return mul * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    });

  const paginated = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  // ─── Stats & Filter Helpers ─────────────────
  const statusCounts = useMemo<Record<StatusFilter, number>>(
    () => ({
      ALL: workOrders.length,
      CREATED: workOrders.filter((wo) => wo.status === 'CREATED').length,
      ASSIGNED: workOrders.filter((wo) => wo.status === 'ASSIGNED').length,
      IN_PROGRESS: workOrders.filter((wo) => wo.status === 'IN_PROGRESS').length,
      INTERNAL_VERIFICATION: workOrders.filter((wo) => wo.status === 'INTERNAL_VERIFICATION').length,
      EXTERNAL_VERIFICATION: workOrders.filter((wo) => wo.status === 'EXTERNAL_VERIFICATION').length,
      COMPLETED: workOrders.filter((wo) => wo.status === 'COMPLETED').length,
      FAILED: workOrders.filter((wo) => wo.status === 'FAILED').length,
      CANCELLED: workOrders.filter((wo) => wo.status === 'CANCELLED').length,
    }),
    [workOrders],
  );

  const stats = {
    total: statusCounts.ALL,
    created: statusCounts.CREATED,
    assigned: statusCounts.ASSIGNED,
    inProgress: statusCounts.IN_PROGRESS,
    completed: statusCounts.COMPLETED,
    inVerification: statusCounts.INTERNAL_VERIFICATION + statusCounts.EXTERNAL_VERIFICATION,
  };

  const hasActiveFilters =
    Boolean(search.trim()) ||
    selectedBranchFilter !== 'ALL' ||
    selectedStatusFilter !== 'ALL' ||
    selectedPaymentFilter !== 'ALL' ||
    onlyUnreadFilter;

  const resetFilters = () => {
    setSearch('');
    setSelectedBranchFilter('ALL');
    setSelectedStatusFilter('ALL');
    setSelectedPaymentFilter('ALL');
    setOnlyUnreadFilter(false);
    setCurrentPage(0);
  };



  // ─── Form Handling ──────────────────────────
  const validateTab1Details = (): boolean => {
    const errors: Record<string, string> = {};
    if (!form.doctorId) errors.doctorId = t('validation.fieldRequired', { defaultValue: 'Doctor is required' });
    if (!form.patient.trim()) errors.patient = t('validation.fieldRequired', { defaultValue: 'Patient name is required' });
    if (!form.prosthesisTypeId) errors.prosthesisTypeId = t('validation.fieldRequired', { defaultValue: 'Prosthesis type is required' });
    if (!isAdmin && branches.length > 0 && !form.branchId) errors.branchId = t('validation.fieldRequired', { defaultValue: 'Branch is required' });
    if (isAdmin && !form.specification.trim()) errors.specification = t('validation.fieldRequired', { defaultValue: 'Specification is required' });
    if (!form.color.trim()) errors.color = t('validation.fieldRequired', { defaultValue: 'Color is required' });

    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.doctorId;
      delete next.patient;
      delete next.prosthesisTypeId;
      delete next.branchId;
      delete next.specification;
      delete next.color;
      return { ...next, ...errors };
    });
    return Object.keys(errors).length === 0;
  };

  const validateTab2Processes = (isAssigning = false): boolean => {
    const errors: Record<string, string> = {};
    if (processList.length === 0) {
      errors.processes = t('workOrders.validationProcessStepRequired', { defaultValue: 'At least one process step is required' });
    } else if (isAssigning) {
      const unassignedStep = processList.find((p) => {
        const isExternal =
          p.processType === 'EXTERNAL_VERIFICATION' ||
          (p.isVerification && !p.technicianId && p.processType !== 'INTERNAL_VERIFICATION');
        if (isExternal) {
          return !form.doctorId;
        }
        return !p.technicianId;
      });
      if (unassignedStep) {
        errors.processes = t('workOrders.validationAllStepsAssigned', {
          defaultValue: `All process steps must be assigned before assigning. Step "${unassignedStep.processName}" is not assigned.`,
        });
      }
    }
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.processes;
      return { ...next, ...errors };
    });
    return Object.keys(errors).length === 0;
  };

  const validateTab3Payments = (): boolean => {
    const errors: Record<string, string> = {};
    if (!form.totalQuote.trim()) {
      errors.totalQuote = t('validation.fieldRequired', { defaultValue: 'Total quote is required' });
    } else if (parseFloat(form.totalQuote) < 0) {
      errors.totalQuote = t('workOrders.validationQuoteNonNegative', { defaultValue: 'Total quote cannot be negative' });
    }
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.totalQuote;
      return { ...next, ...errors };
    });
    return Object.keys(errors).length === 0;
  };

  const validateForm = (checkProcesses = true, isAssigning = false): boolean => {
    const tab1Valid = validateTab1Details();
    if (!tab1Valid) {
      setModalTab('details');
      return false;
    }
    const tab2Valid = checkProcesses ? validateTab2Processes(isAssigning) : true;
    if (!tab2Valid) {
      setModalTab('processes');
      return false;
    }
    const tab3Valid = validateTab3Payments();
    if (!tab3Valid) {
      setModalTab('payments');
      return false;
    }
    return true;
  };

  const handleCreateOpen = async () => {
    if (!canCreate) return;
    await loadReferenceData();
    const branchId = isAdmin ? user?.branchId || '' : '';
    setForm({
      doctorId: '',
      patient: '',
      boxNumber: '',
      fileNumber: '',
      prosthesisTypeId: '',
      specification: '',
      color: '',
      notes: '',
      deliveryDate: '',
      totalQuote: '0',
      initialPayment: '',
      paymentReferenceNumber: '',
      paymentReferenceNumbers: [],
      branchId,
    });
    setRefInput('');
    setProcessList([]);
    setCreatePayments([]);
    setCreateAddPayAmount('');
    setCreateAddPayMethod(paymentMethods[0]?.name || 'Cash');
    setCreateAddPayNotes('');
    setFormErrors({});
    setShowAddProcess(false);
    setNewProcessId('');
    setNewProcessName('');
    setNewProcessTechnicianId('');
    setGeneratedFolio('');
    setModalTab('details');

    // Fetch the next folio number!
    if (branchId) {
      try {
        const { folioNumber } = await workOrderService.getNextFolioNumber(branchId);
        setGeneratedFolio(folioNumber);
      } catch (err) {
        console.error('Failed to generate folio number:', err);
      }
    }

    setShowCreateModal(true);
  };

  const handleProsthesisTypeChange = async (ptId: string) => {
    if (showEditModal && editingWO && editingWO.status !== 'CREATED') return;
    const selectedPt = prosthesisTypes.find((p) => p.id === ptId);
    const ptPrice = selectedPt?.price != null 
      ? selectedPt.price.toString() 
      : ((selectedPt as any)?.basePrice != null ? (selectedPt as any).basePrice.toString() : '0');
    setForm((prev) => ({
      ...prev,
      prosthesisTypeId: ptId,
      totalQuote: ptPrice,
    }));
    if (formErrors.prosthesisTypeId) setFormErrors((prev) => ({ ...prev, prosthesisTypeId: '' }));
    if (formErrors.totalQuote) setFormErrors((prev) => ({ ...prev, totalQuote: '' }));

    try {
      // Load processes for this prosthesis type in sequence order
      const assignments = await prosthesisTypeService.getProcesses(ptId);

      const items: ProcessFormItem[] = assignments.map((assign, idx) => {
        const proc = assign.process as any;
        const processType: 'PRODUCTION' | 'INTERNAL_VERIFICATION' | 'EXTERNAL_VERIFICATION' =
          proc?.type || (proc?.name?.toLowerCase().includes('external') ? 'EXTERNAL_VERIFICATION' : proc?.name?.toLowerCase().includes('verification') ? 'INTERNAL_VERIFICATION' : 'PRODUCTION');
        const isVerification = processType === 'INTERNAL_VERIFICATION' || processType === 'EXTERNAL_VERIFICATION';
        const isExternal = processType === 'EXTERNAL_VERIFICATION';

        let defaultTechId = proc.defaultTechnicianId || '';
        if (processType === 'INTERNAL_VERIFICATION' && !defaultTechId) {
          defaultTechId = admins[0]?.id || '';
        } else if (processType === 'PRODUCTION' && !defaultTechId) {
          defaultTechId = technicians[0]?.id || '';
        }

        return {
          tempId: `proc-${Date.now()}-${idx}`,
          processName: proc.name,
          technicianId: isExternal ? (form.doctorId || '') : defaultTechId,
          sequence: assign.sequence,
          isVerification,
          processType,
          status: 'NOT_STARTED',
        };
      });

      setProcessesModified(true);
      setProcessList(items);
    } catch (err) {
      toast.error(t('workOrders.failedLoadProcesses', { defaultValue: 'Failed to load processes for the selected prosthesis type' }));
      console.error(err);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (formErrors[field]) setFormErrors((prev) => ({ ...prev, [field]: '' }));

    if (field === 'doctorId') {
      // Automatically assign selected doctor to external verification steps
      setProcessList((prev) =>
        prev.map((p) => {
          if (p.processType === 'EXTERNAL_VERIFICATION' || (p.isVerification && (!p.technicianId || p.processName.toLowerCase().includes('external')))) {
            return { ...p, technicianId: value };
          }
          return p;
        })
      );
    }
  };

  // ─── Process List Manipulation ──────────────────
  const moveProcess = (index: number, direction: 'up' | 'down') => {
    setProcessesModified(true);
    const newList = [...processList];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newList.length) return;
    [newList[index], newList[targetIndex]] = [newList[targetIndex], newList[index]];
    setProcessList(newList.map((p, i) => ({ ...p, sequence: i })));
  };

  const removeProcess = (index: number) => {
    setProcessesModified(true);
    const newList = processList.filter((_, i) => i !== index);
    setProcessList(newList.map((p, i) => ({ ...p, sequence: i })));
  };

  const updateProcessTechnician = (index: number, techId: string) => {
    setProcessesModified(true);
    setProcessList((prev) =>
      prev.map((p, i) => {
        if (i === index) {
          return { ...p, technicianId: techId };
        }
        return p;
      }),
    );
  };

  const handleAvailableProcessChange = (procId: string) => {
    setNewProcessId(procId);
    const proc = availableProcesses.find((p) => p.id === procId);
    if (proc) {
      setNewProcessName(proc.name);
      const isExternal = proc.type === 'EXTERNAL_VERIFICATION' || proc.name.toLowerCase().includes('external');
      const isInternal = proc.type === 'INTERNAL_VERIFICATION' || proc.name.toLowerCase().includes('verification');

      if (isExternal) {
        setNewProcessTechnicianId(form.doctorId || '');
      } else if (isInternal) {
        setNewProcessTechnicianId(proc.defaultTechnicianId || (admins[0]?.id || ''));
      } else {
        setNewProcessTechnicianId(proc.defaultTechnicianId || (technicians[0]?.id || ''));
      }
    } else {
      setNewProcessName('');
      setNewProcessTechnicianId('');
    }
  };

  const updateProcessStatus = (index: number, status: 'NOT_STARTED' | 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED' | 'FAILED' | 'CANCELLED') => {
    setProcessesModified(true);
    setProcessList((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], status };
      // Condition 2 & 4: If step index is not COMPLETED or FAILED, subsequent steps cannot remain active/completed
      if (status !== 'COMPLETED' && status !== 'FAILED') {
        for (let j = index + 1; j < next.length; j++) {
          if (next[j].status && next[j].status !== 'NOT_STARTED') {
            next[j] = { ...next[j], status: 'NOT_STARTED' };
          }
        }
      }
      return next;
    });
  };

  const handleAddProcess = () => {
    if (!newProcessName.trim()) {
      toast.error(t('workOrders.validationProcessRequired', { defaultValue: 'Process selection is required' }));
      return;
    }
    const proc = availableProcesses.find((p) => p.id === newProcessId);
    const processType: 'PRODUCTION' | 'INTERNAL_VERIFICATION' | 'EXTERNAL_VERIFICATION' =
      proc?.type || 'PRODUCTION';
    const isVerification = processType === 'INTERNAL_VERIFICATION' || processType === 'EXTERNAL_VERIFICATION';
    const isExternal = processType === 'EXTERNAL_VERIFICATION';

    if (!isExternal && !newProcessTechnicianId) {
      toast.error(t('workOrders.validationTechRequired', { defaultValue: 'Technician assignment is required' }));
      return;
    }

    const newItem: ProcessFormItem = {
      tempId: `proc-${Date.now()}`,
      processName: newProcessName.trim(),
      technicianId: isExternal ? (form.doctorId || '') : newProcessTechnicianId,
      sequence: processList.length,
      isVerification,
      processType,
      status: 'NOT_STARTED',
    };
    setProcessesModified(true);
    setProcessList((prev) => [...prev, newItem]);
    setNewProcessId('');
    setNewProcessName('');
    setNewProcessTechnicianId('');
    setShowAddProcess(false);
  };

  // ─── Submit ──────────────────────────
  const handleSubmit = async (action: 'create' | 'createAndAssign', skipConfirm = false) => {
    const isAssign = action === 'createAndAssign';
    if (!validateForm(true, isAssign)) return;

    if (isAssign && !skipConfirm) {
      setPendingAction('CREATE_ASSIGN');
      setShowConfirmPopup(true);
      return;
    }

    try {
      setSaving(true);
      const processes: CreateWorkOrderProcessPayload[] = processList.map((p) => {
        const isExternal = p.processType === 'EXTERNAL_VERIFICATION' || (p.isVerification && (!p.technicianId || p.technicianId === form.doctorId));
        return {
          processName: p.processName,
          technicianId: isExternal ? undefined : (p.technicianId || undefined),
          sequence: p.sequence,
          isVerification: p.isVerification,
          status: p.status || 'NOT_STARTED',
        };
      });

      let finalCreatePayments = [...createPayments];
      const pendingCreateAmt = parseFloat(createAddPayAmount);
      const quoteVal = form.totalQuote !== '' ? parseFloat(form.totalQuote) : 0;
      const alreadyPaid = finalCreatePayments.reduce((acc, p) => acc + (p.amount || 0), 0);
      const balance = Math.max(0, quoteVal - alreadyPaid);

      if (!isNaN(pendingCreateAmt) && pendingCreateAmt > 0 && pendingCreateAmt <= balance) {
        finalCreatePayments.push({
          id: `pay-${Date.now()}`,
          amount: pendingCreateAmt,
          paymentMethod: createAddPayMethod || (paymentMethods[0]?.name || 'Cash'),
          notes: createAddPayNotes.trim(),
          date: new Date().toISOString(),
          registeredBy: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || undefined,
        });
      }

      const totalPaid = finalCreatePayments.reduce((acc, p) => acc + (p.amount || 0), 0);
      const serializedNotes = stringifyNotesAndPayments(form.notes, finalCreatePayments);

      const payload: CreateWorkOrderPayload = {
        doctorId: form.doctorId,
        patient: form.patient.trim() || undefined,
        boxNumber: form.boxNumber || undefined,
        fileNumber: form.fileNumber || undefined,
        prosthesisTypeId: form.prosthesisTypeId,
        specification: isAdmin ? form.specification || undefined : undefined,
        color: form.color,
        notes: serializedNotes || undefined,
        deliveryDate: form.deliveryDate || undefined,
        totalQuote: quoteVal,
        initialPayment: totalPaid > 0 ? totalPaid : undefined,
        paymentReferenceNumber: form.paymentReferenceNumbers[0] || undefined,
        paymentReferenceNumbers: form.paymentReferenceNumbers,
        branchId: form.branchId || undefined,
        action,
        processes,
      };

      await workOrderService.create(payload);
      toast.success(
        action === 'createAndAssign'
          ? t('workOrders.createAndAssignSuccess', { defaultValue: 'Work order created and assigned!' })
          : t('workOrders.createSuccess', { defaultValue: 'Work order created successfully!' }),
      );
      setShowCreateModal(false);
      await fetchData();
    } catch (err: any) {
      const message = err?.response?.data?.message || t('workOrders.failedCreate', { defaultValue: 'Failed to create work order' });
      toast.error(Array.isArray(message) ? message[0] : message);
    } finally {
      setSaving(false);
    }
  };

  // ─── View ────────────────────────────
  const handleViewOpen = (wo: WorkOrderListItem) => {
    setSelectedWO(wo);
    setViewModalInitialTab('general');
    setShowViewModal(true);
  };

  // ─── Edit ────────────────────────────
  const handleEditOpen = async (wo: WorkOrderListItem) => {
    if (!canEdit || wo.status === 'COMPLETED') {
      if (wo.status === 'COMPLETED') {
        toast.error(t('workOrders.completedCannotEdit', { defaultValue: 'Completed work orders cannot be modified' }));
      }
      return;
    }
    await loadReferenceData();
    let freshWO = wo;
    try {
      freshWO = await workOrderService.getById(wo.id);
    } catch (e) {
      console.warn('Could not fetch fresh work order, using table item', e);
    }
    if (freshWO.status === 'COMPLETED') {
      toast.error(t('workOrders.completedCannotEdit', { defaultValue: 'Completed work orders cannot be modified' }));
      return;
    }
    setEditingWO(freshWO);
    const { userNotes, payments } = parseNotesAndPayments(freshWO.notes);
    const existingRefs = freshWO.paymentReferenceNumbers && freshWO.paymentReferenceNumbers.length > 0
      ? freshWO.paymentReferenceNumbers
      : (freshWO.paymentReferenceNumber ? [freshWO.paymentReferenceNumber] : []);
    setForm({
      doctorId: freshWO.doctorId,
      patient: freshWO.patient || '',
      boxNumber: freshWO.boxNumber || '',
      fileNumber: freshWO.fileNumber || '',
      prosthesisTypeId: freshWO.prosthesisTypeId,
      specification: freshWO.specification || '',
      color: freshWO.color || '',
      notes: userNotes,
      deliveryDate: freshWO.deliveryDate ? new Date(freshWO.deliveryDate).toISOString().split('T')[0] : '',
      totalQuote: freshWO.totalQuote != null ? freshWO.totalQuote.toString() : '0',
      initialPayment: freshWO.initialPayment != null ? freshWO.initialPayment.toString() : '',
      paymentReferenceNumber: freshWO.paymentReferenceNumber || '',
      paymentReferenceNumbers: existingRefs,
      branchId: freshWO.branchId || '',
    });
    setRefInput('');
    
    setModalTab('details');
    setIsReworkFlow(false);
    setReworkVerificationProcessId(null);
    setNewProcessId('');
    setProcessesModified(false);

    // Setup payments state
    setEditPayments(payments);
    const legacyInitial = freshWO.initialPayment || 0;
    const sumHistory = payments.reduce((acc, p) => acc + (p.amount || 0), 0);
    const basePaid = Math.max(0, legacyInitial - sumHistory);
    setInitialBasePayment(basePaid);
    setAddPayAmount('');
    setAddPayMethod(paymentMethods[0]?.name || 'Cash');
    setAddPayNotes('');

    // Populate existing process steps and verification steps
    const items: ProcessFormItem[] = (freshWO.processes || []).map((p, idx) => {
      const isExternal = p.isVerification
        ? !p.technicianId
        : (p.processName?.toLowerCase().includes('external') || (!p.technicianId && p.processName?.toLowerCase().includes('verification')));
      const isInternal = p.isVerification
        ? !!p.technicianId
        : (!isExternal && p.processName?.toLowerCase().includes('verification'));
      const isVerification = p.isVerification || isExternal || isInternal;
      const processType: 'PRODUCTION' | 'INTERNAL_VERIFICATION' | 'EXTERNAL_VERIFICATION' =
        isExternal ? 'EXTERNAL_VERIFICATION' : isInternal ? 'INTERNAL_VERIFICATION' : 'PRODUCTION';

      return {
        id: p.id,
        tempId: p.id || `proc-edit-${Date.now()}-${idx}`,
        processName: p.processName,
        technicianId: isExternal ? '' : (p.technicianId || (isInternal ? (admins[0]?.id || '') : '')),
        sequence: p.sequence,
        isVerification,
        processType,
        status: p.status,
        rework: (p as any).reworkActive || false,
        reworkCount: (p as any).reworkCount || 0,
        reworkActive: (p as any).reworkActive || false,
      };
    });
    setProcessList(items);
    
    setFormErrors({});
    setShowEditModal(true);
  };

  const handleCloseEditModal = () => {
    if (saving) return;
    setShowEditModal(false);
    setIsReworkFlow(false);
    setReworkVerificationProcessId(null);
  };

  const handleAddEditPayment = () => {
    const amt = parseFloat(addPayAmount);
    const quote = parseFloat(form.totalQuote) || 0;
    const currentTotalPaid = initialBasePayment + editPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
    const balance = Math.max(0, quote - currentTotalPaid);

    if (isNaN(amt) || amt <= 0) {
      toast.error(t('financePage.invalidAmount', { defaultValue: 'Please enter a valid payment amount' }));
      return;
    }
    if (amt > balance) {
      toast.error(t('financePage.amountExceedsBalance', { balance: balance.toLocaleString('es-MX'), defaultValue: `Amount cannot exceed balance of $${balance}` }));
      return;
    }

    const newPayment: PaymentHistoryItem = {
      id: `pay-${Date.now()}`,
      amount: amt,
      paymentMethod: addPayMethod || (paymentMethods[0]?.name || 'Cash'),
      notes: addPayNotes.trim(),
      date: new Date().toISOString(),
      registeredBy: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || undefined,
    };

    setEditPayments((prev) => [...prev, newPayment]);
    setAddPayAmount('');
    setAddPayNotes('');
    toast.success(t('financePage.fundAdded', { defaultValue: 'Payment recorded' }));
  };

  const handleRemoveEditPayment = (idx: number) => {
    setEditPayments((prev) => prev.filter((_, i) => i !== idx));
    toast.success(t('common.deleted', { defaultValue: 'Payment entry removed' }));
  };

  const handleAddCreatePayment = () => {
    const amt = parseFloat(createAddPayAmount);
    const quote = parseFloat(form.totalQuote) || 0;
    const currentTotalPaid = createPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
    const balance = Math.max(0, quote - currentTotalPaid);

    if (isNaN(amt) || amt <= 0) {
      toast.error(t('financePage.invalidAmount', { defaultValue: 'Please enter a valid payment amount' }));
      return;
    }
    if (amt > balance) {
      toast.error(t('financePage.amountExceedsBalance', { balance: balance.toLocaleString('es-MX'), defaultValue: `Amount cannot exceed balance of $${balance}` }));
      return;
    }

    const newPayment: PaymentHistoryItem = {
      id: `pay-${Date.now()}`,
      amount: amt,
      paymentMethod: createAddPayMethod || (paymentMethods[0]?.name || 'Cash'),
      notes: createAddPayNotes.trim(),
      date: new Date().toISOString(),
      registeredBy: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || undefined,
    };

    setCreatePayments((prev) => [...prev, newPayment]);
    setCreateAddPayAmount('');
    setCreateAddPayNotes('');
    toast.success(t('financePage.fundAdded', { defaultValue: 'Payment recorded' }));
  };

  const handleRemoveCreatePayment = (idx: number) => {
    setCreatePayments((prev) => prev.filter((_, i) => i !== idx));
    toast.success(t('common.deleted', { defaultValue: 'Payment entry removed' }));
  };

  const handleEditSubmit = async (isAssign = true, skipConfirm = false) => {
    if (!canEdit || !editingWO || editingWO.status === 'COMPLETED') {
      if (editingWO?.status === 'COMPLETED') {
        toast.error(t('workOrders.completedCannotEdit', { defaultValue: 'Completed work orders cannot be modified' }));
      }
      return;
    }
    if (!validateForm(true, isAssign)) return;

    if (isAssign && editingWO.status === 'CREATED' && !skipConfirm) {
      setPendingAction('EDIT_ASSIGN');
      setShowConfirmPopup(true);
      return;
    }

    try {
      setSaving(true);

      // If this is a rework flow from verification, finalize verification with rework first
      if (isReworkFlow && reworkVerificationProcessId) {
        const reworkProcessNames = processList
          .filter((p) => p.rework && !p.isVerification)
          .map((p) => p.processName);

        if (reworkProcessNames.length === 0) {
          toast.error(t('workOrders.selectReworkProcessError', { defaultValue: 'Please select at least one process step to mark for rework.' }));
          setSaving(false);
          return;
        }

        await workOrderService.endVerification(
          editingWO.id,
          reworkVerificationProcessId,
          'REWORK',
          reworkProcessNames,
        );
      }

      let currentPayments = [...editPayments];
      const pendingAmt = parseFloat(addPayAmount);
      const currentQuote = form.totalQuote !== '' ? parseFloat(form.totalQuote) : 0;
      const currentTotalPaid = initialBasePayment + currentPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
      const currentBalance = Math.max(0, currentQuote - currentTotalPaid);

      if (!isNaN(pendingAmt) && pendingAmt > 0 && pendingAmt <= currentBalance) {
        currentPayments.push({
          id: `pay-${Date.now()}`,
          amount: pendingAmt,
          paymentMethod: addPayMethod || (paymentMethods[0]?.name || 'Cash'),
          notes: addPayNotes.trim(),
          date: new Date().toISOString(),
          registeredBy: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || undefined,
        });
      }

      const finalTotalPaid = initialBasePayment + currentPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
      const updatedNotes = stringifyNotesAndPayments(form.notes, currentPayments);

      const payload: any = {
        doctorId: form.doctorId,
        patient: form.patient.trim() || undefined,
        boxNumber: form.boxNumber || undefined,
        fileNumber: form.fileNumber || undefined,
        prosthesisTypeId: form.prosthesisTypeId,
        specification: form.specification || undefined,
        color: form.color || undefined,
        notes: updatedNotes || undefined,
        deliveryDate: form.deliveryDate || undefined,
        totalQuote: currentQuote,
        initialPayment: finalTotalPaid,
        paymentReferenceNumber: form.paymentReferenceNumbers[0] || undefined,
        paymentReferenceNumbers: form.paymentReferenceNumbers,
        ...(isAssign && editingWO.status === 'CREATED' ? { status: 'ASSIGNED' } : {}),
      };

      // Only attach processes if they were explicitly modified, in rework flow (without verification id), or assigning a CREATED work order
      const isAssigningCreated = isAssign && editingWO.status === 'CREATED';
      const shouldIncludeProcesses = reworkVerificationProcessId
        ? false
        : (processesModified || isReworkFlow || isAssigningCreated);

      if (shouldIncludeProcesses) {
        payload.processes = processList.map((p) => {
          const isExternal =
            p.processType === 'EXTERNAL_VERIFICATION' ||
            (p.isVerification && (!p.technicianId || p.technicianId === form.doctorId));
          return {
            id: p.id || undefined,
            processName: p.processName,
            technicianId: isExternal ? undefined : (p.technicianId || undefined),
            sequence: p.sequence,
            isVerification: p.isVerification,
            status: p.status || 'NOT_STARTED',
            rework: p.rework || false,
          };
        });
      }

      await workOrderService.update(editingWO.id, payload);
      toast.success(isAssign ? t('workOrders.assignSuccess', { defaultValue: 'Work order processes assigned successfully!' }) : t('workOrders.updateSuccess', { defaultValue: 'Work order updated successfully!' }));
      handleCloseEditModal();
      await fetchData();
    } catch (err: any) {
      const message = err?.response?.data?.message || t('workOrders.failedUpdate', { defaultValue: 'Failed to update work order' });
      toast.error(Array.isArray(message) ? message[0] : message);
    } finally {
      setSaving(false);
    }
  };

  // ─── Delete ──────────────────────────
  const confirmDelete = (wo: WorkOrderListItem) => {
    if (!canDelete) return;
    setWoToDelete(wo);
    setDeleteModalOpen(true);
  };

  const handleDelete = async () => {
    if (!canDelete || !woToDelete) return;
    try {
      setDeleting(true);
      await workOrderService.delete(woToDelete.id);
      toast.success(t('workOrders.deleteSuccess', { defaultValue: 'Work order deleted successfully' }));
      setDeleteModalOpen(false);
      setWoToDelete(null);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('workOrders.failedDelete', { defaultValue: 'Failed to delete work order' }));
    } finally {
      setDeleting(false);
    }
  };

  const handleQuickPayConfirm = async () => {
    if (!quickPayWO) return;
    const quote = quickPayWO.totalQuote || 0;
    const currentPaid = quickPayWO.initialPayment || 0;
    const balance = Math.max(0, quote - currentPaid);
    if (balance <= 0) {
      setQuickPayWO(null);
      return;
    }

    try {
      setQuickPaying(true);
      const { userNotes, payments } = parseNotesAndPayments(quickPayWO.notes);
      const newPayments = [
        ...payments,
        {
          amount: balance,
          notes: 'Full payment settlement',
          date: new Date().toISOString(),
        },
      ];
      const serializedNotes = stringifyNotesAndPayments(userNotes, newPayments);

      await workOrderService.update(quickPayWO.id, {
        initialPayment: quote,
        notes: serializedNotes,
      });

      setWorkOrders((prev) =>
        prev.map((w) =>
          w.id === quickPayWO.id
            ? { ...w, initialPayment: quote, notes: serializedNotes }
            : w,
        ),
      );
      toast.success(t('workOrders.markAsPaidSuccess'));
      setQuickPayWO(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('workOrders.markAsPaidError'));
    } finally {
      setQuickPaying(false);
    }
  };

  const toggleSort = (field: 'folioNumber' | 'patient' | 'createdAt') => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const totalForPct = Math.max(1, stats.total);
  const assignedPct = Math.round((stats.assigned / totalForPct) * 100);
  const completedPct = Math.round((stats.completed / totalForPct) * 100);

  return (
    <div className="wo-container animate-fade-in">
      {/* Floating Hero Header */}
      <header className="wo-hero">
        <div className="wo-hero__left">
          <div className="wo-hero__title-row">
            <h1 className="wo-hero__title">{t('workOrders.title', { defaultValue: 'Work Orders' })}</h1>
            <span className={`wo-hero__live-pill ${isConnected ? 'wo-hero__live-pill--on' : 'wo-hero__live-pill--off'}`}>
              <span className="wo-hero__live-dot" aria-hidden="true" />
              {isConnected
                ? t('workOrders.liveCore', { defaultValue: 'Live Production Core' })
                : t('workOrders.syncOffline', { defaultValue: 'Offline' })}
            </span>
          </div>
          <p className="wo-hero__subtitle">
            {t('workOrders.subtitle', { defaultValue: 'Manage dental lab work orders and workflows' })}
          </p>
        </div>

        <div className="wo-hero__actions">
          <button
            type="button"
            className="wo-btn-calendar"
            onClick={() => navigate('/calendar')}
          >
            <Calendar size={16} />
            <span>{t('calendar.calendarView', { defaultValue: 'Calendar View' })}</span>
          </button>
          {canCreate && (
            <button
              type="button"
              id="btn-add-work-order"
              className="wo-btn-cta"
              onClick={handleCreateOpen}
            >
              <Plus size={16} strokeWidth={2.25} />
              <span>{t('workOrders.newWorkOrder', { defaultValue: 'New Work Order' })}</span>
              <span className="wo-btn-cta__badge">{stats.total}</span>
            </button>
          )}
        </div>
      </header>

      {/* 4 KPI Cards Row (Urgent/Overdue Removed per Plan) */}
      <div className="wo-kpi-grid">
        <div className="wo-kpi-card">
          <div className="wo-kpi-card__top">
            <span className="wo-kpi-card__label">
              {t('workOrders.totalOrders', { defaultValue: 'Total Orders' })}
            </span>
            <div className="wo-kpi-card__icon wo-kpi-card__icon--blue">
              <ClipboardList size={16} />
            </div>
          </div>
          <div className="wo-kpi-card__main">
            <span className="wo-kpi-card__value">{stats.total}</span>
            <span className="wo-kpi-chip wo-kpi-chip--blue">
              {t('enums.workOrderStatus.CREATED')}: {stats.created}
            </span>
          </div>
          <div className="wo-kpi-card__footer">
            <span>{t('enums.workOrderStatus.IN_PROGRESS')}</span>
            <strong>{stats.assigned + stats.inProgress}</strong>
          </div>
        </div>

        <div className="wo-kpi-card">
          <div className="wo-kpi-card__top">
            <span className="wo-kpi-card__label">{t('enums.workOrderStatus.ASSIGNED')}</span>
            <div className="wo-kpi-card__icon wo-kpi-card__icon--indigo">
              <Clock size={16} />
            </div>
          </div>
          <div className="wo-kpi-card__main">
            <span className="wo-kpi-card__value">{stats.assigned}</span>
            <span className="wo-kpi-chip wo-kpi-chip--indigo">
              {t('workOrders.ofTotalOrders', { pct: assignedPct, defaultValue: `${assignedPct}% of total` })}
            </span>
          </div>
          <div className="wo-kpi-card__footer">
            <span>
              {t('workOrders.readyToAssign', {
                count: stats.created,
                defaultValue: `${stats.created} awaiting assign`,
              })}
            </span>
          </div>
        </div>

        <div className="wo-kpi-card">
          <div className="wo-kpi-card__top">
            <span className="wo-kpi-card__label">{t('enums.workOrderStatus.IN_PROGRESS')}</span>
            <div className="wo-kpi-card__icon wo-kpi-card__icon--amber">
              <PlayCircle size={16} />
            </div>
          </div>
          <div className="wo-kpi-card__main">
            <span className="wo-kpi-card__value">{stats.inProgress}</span>
            <span className="wo-kpi-chip wo-kpi-chip--amber">
              {t('enums.workOrderStatus.IN_PROGRESS')}
            </span>
          </div>
          <div className="wo-kpi-card__footer">
            <span>
              {t('workOrders.inVerification', {
                count: stats.inVerification,
                defaultValue: `${stats.inVerification} in verification`,
              })}
            </span>
          </div>
        </div>

        <div className="wo-kpi-card">
          <div className="wo-kpi-card__top">
            <span className="wo-kpi-card__label">{t('enums.workOrderStatus.COMPLETED')}</span>
            <div className="wo-kpi-card__icon wo-kpi-card__icon--emerald">
              <CheckCircle2 size={16} />
            </div>
          </div>
          <div className="wo-kpi-card__main">
            <span className="wo-kpi-card__value">{stats.completed}</span>
            <span className="wo-kpi-chip wo-kpi-chip--emerald">
              {t('workOrders.completionRate', { pct: completedPct, defaultValue: `${completedPct}% completed` })}
            </span>
          </div>
          <div className="wo-kpi-card__footer">
            <span>{t('enums.workOrderStatus.FAILED')}: <strong>{statusCounts.FAILED}</strong></span>
            <span>{t('enums.workOrderStatus.CANCELLED')}: <strong>{statusCounts.CANCELLED}</strong></span>
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <section className="wo-toolbar-panel">
        <div className="wo-toolbar__top">
          <div className="wo-search-box">
            <Search size={15} className="wo-search-box__icon" />
            <input
              id="input-wo-search"
              type="text"
              className="wo-search-box__input"
              placeholder={t('workOrders.searchPlaceholder', { defaultValue: 'Search by folio, patient, doctor...' })}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button type="button" className="wo-search-box__clear" onClick={() => setSearch('')}>
                <X size={14} />
              </button>
            )}
          </div>

          <div className="wo-toolbar__top-right">
            <button
              type="button"
              className={`wo-unread-btn ${
                onlyUnreadFilter
                  ? 'wo-unread-btn--active'
                  : unreadWOCount > 0
                    ? 'wo-unread-btn--has-unread'
                    : ''
              }`}
              onClick={() => {
                setOnlyUnreadFilter((prev) => !prev);
                setCurrentPage(0);
              }}
              title={t('workOrders.filterUnreadChats', { defaultValue: 'Filter by Work Orders with unread messages' })}
            >
              <MessageCircle size={15} />
              <span>{t('workOrders.unreadChats', { defaultValue: 'Unread Chats' })}</span>
              {unreadWOCount > 0 && <span className="wo-unread-btn__badge">{unreadWOCount}</span>}
            </button>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="wo-status-pills">
          {(
            [
              'ALL',
              'CREATED',
              'ASSIGNED',
              'IN_PROGRESS',
              'INTERNAL_VERIFICATION',
              'EXTERNAL_VERIFICATION',
              'COMPLETED',
              'FAILED',
              'CANCELLED',
            ] as StatusFilter[]
          ).map((s) => (
            <button
              key={s}
              type="button"
              className={`wo-status-pill ${selectedStatusFilter === s ? 'wo-status-pill--active' : ''}`}
              onClick={() => setSelectedStatusFilter(s)}
            >
              <span>
                {s === 'ALL'
                  ? t('workOrders.allOrdersTab', { defaultValue: 'All Orders' })
                  : t(`enums.workOrderStatus.${s}`, { defaultValue: s })}
              </span>
              <span className="wo-status-pill__count">{statusCounts[s]}</span>
            </button>
          ))}
        </div>

        {/* Dropdown Filters, Reset & Row Density */}
        <div className="wo-toolbar__bottom">
          <div className="wo-filters-row">
            {isOwner && branches.length > 0 && (
              <div className="wo-filter-group">
                <span className="wo-filter-group__label">{t('common.branch')}:</span>
                <select
                  className="wo-select"
                  value={selectedBranchFilter}
                  onChange={(e) => setSelectedBranchFilter(e.target.value)}
                >
                  <option value="ALL">{t('common.allBranches')}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="wo-filter-group">
              <span className="wo-filter-group__label">
                {t('workOrders.filterByPayment', { defaultValue: 'Payment' })}:
              </span>
              <select
                className="wo-select"
                value={selectedPaymentFilter}
                onChange={(e) => setSelectedPaymentFilter(e.target.value as PaymentStatusFilter)}
              >
                <option value="ALL">{t('workOrders.allPayments', { defaultValue: 'All Payments' })}</option>
                <option value="PAID">{t('financePage.paidInFull', { defaultValue: 'Paid in Full' })}</option>
                <option value="PARTIAL">{t('financePage.partiallyPaid', { defaultValue: 'Partially Paid' })}</option>
                <option value="UNPAID">{t('financePage.unpaid', { defaultValue: 'Unpaid' })}</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button type="button" className="wo-reset-btn" onClick={resetFilters}>
                <RotateCcw size={13} />
                <span>{t('workOrders.resetFilters', { defaultValue: 'Reset' })}</span>
              </button>
            )}
          </div>

          <div className="wo-density-switch" role="group">
            <button
              type="button"
              className={`wo-density-switch__btn ${!compactView ? 'wo-density-switch__btn--active' : ''}`}
              onClick={() => setCompactView(false)}
            >
              {t('workOrders.standardDensity', { defaultValue: 'Standard' })}
            </button>
            <button
              type="button"
              className={`wo-density-switch__btn ${compactView ? 'wo-density-switch__btn--active' : ''}`}
              onClick={() => setCompactView(true)}
            >
              {t('workOrders.compactDensity', { defaultValue: 'Compact' })}
            </button>
          </div>
        </div>
      </section>

      {/* Work Orders Table (All Existing Columns & Action Icons, Zero Horizontal Scroll on Desktop) */}
      {loading ? (
        <div className="table-loading">
          <Loader2 size={32} className="spinner" />
          <span>{t('workOrders.loading', { defaultValue: 'Loading work orders...' })}</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__icon" style={{ backgroundColor: 'var(--accent-primary-light)' }}>
            <ClipboardList size={48} style={{ color: 'var(--accent-primary)' }} />
          </div>
          <h3 className="empty-state__title">
            {workOrders.length === 0
              ? t('workOrders.noWorkOrders', { defaultValue: 'No work orders yet' })
              : onlyUnreadFilter
                ? t('workOrders.noUnreadChats', { defaultValue: 'No unread messages' })
                : t('workOrders.noMatching', { defaultValue: 'No matching work orders' })}
          </h3>
          <p className="empty-state__text">
            {workOrders.length === 0
              ? t('workOrders.createDesc', { defaultValue: 'Create your first work order to start managing lab workflows.' })
              : onlyUnreadFilter
                ? t('workOrders.noUnreadChatsDesc', { defaultValue: 'All work orders are up to date with no pending unread messages.' })
                : t('processesPage.adjustFilters', { defaultValue: 'Try adjusting your search or filter criteria.' })}
          </p>
          {onlyUnreadFilter && (
            <button type="button" className="btn btn--outline" onClick={() => setOnlyUnreadFilter(false)}>
              {t('common.viewAll', { defaultValue: 'View All Work Orders' })}
            </button>
          )}
          {workOrders.length === 0 && canCreate && (
            <button type="button" className="wo-btn-cta" onClick={handleCreateOpen}>
              <Plus size={16} />
              <span>{t('workOrders.newWorkOrder', { defaultValue: 'New Work Order' })}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="wo-table-wrap">
          <div className="wo-table-scroll">
            <table className={`wo-table ${compactView ? 'wo-table--compact' : ''}`} id="work-orders-table">
              <colgroup>
                {isOwner ? (
                  <>
                    <col style={{ width: 'calc((100% - 162px) * 0.16)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.11)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.13)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.09)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.09)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.10)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.11)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.12)' }} />
                    <col style={{ width: 'calc((100% - 162px) * 0.09)' }} />
                    <col style={{ width: '162px' }} />
                  </>
                ) : (
                  <>
                    <col style={{ width: 'calc((100% - 190px) * 0.18)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.13)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.15)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.10)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.11)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.12)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.12)' }} />
                    <col style={{ width: 'calc((100% - 190px) * 0.09)' }} />
                    <col style={{ width: '190px' }} />
                  </>
                )}
              </colgroup>
              <thead>
                <tr>
                  <th>
                    <button type="button" className="th-sort" onClick={() => toggleSort('folioNumber')}>
                      {t('workOrders.folioNumber', { defaultValue: 'Folio #' })} <ArrowUpDown size={12} />
                    </button>
                  </th>
                  <th>
                    <button type="button" className="th-sort" onClick={() => toggleSort('patient')}>
                      {t('workOrders.patient')} <ArrowUpDown size={12} />
                    </button>
                  </th>
                  <th>{t('workOrders.doctor', { defaultValue: 'Doctor' })}</th>
                  {isOwner && <th>{t('common.branch')}</th>}
                  <th>{t('finance.quoted')}</th>
                  <th>{t('workOrders.filterByPayment', { defaultValue: 'Payment' })}</th>
                  <th>{t('workOrders.createdBy', { defaultValue: 'Created By' })}</th>
                  <th>{t('common.status')}</th>
                  <th>
                    <button type="button" className="th-sort" onClick={() => toggleSort('createdAt')}>
                      {t('common.created')} <ArrowUpDown size={12} />
                    </button>
                  </th>
                  <th style={{ textAlign: 'right' }}>{t('workOrders.actions', { defaultValue: 'Actions' })}</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((wo) => {
                  const sc = STATUS_CONFIG[wo.status] || STATUS_CONFIG.CREATED;
                  const quote = wo.totalQuote || 0;
                  const paid = wo.initialPayment || 0;
                  const balance = Math.max(0, quote - paid);
                  const isPaid = quote > 0 && paid >= quote;
                  const isPartial = paid > 0 && paid < quote;
                  const isUnpaid = quote > 0 && (!paid || paid === 0);

                  return (
                    <tr key={wo.id}>
                      <td>
                        <div className="wo-folio-cell">
                          <div className="wo-folio-avatar" aria-hidden="true">
                            <FileText size={13} />
                          </div>
                          <div className="wo-folio-info">
                            <div className="wo-folio-top">
                              <span className="wo-folio-code">{wo.folioNumber}</span>
                              <span className={`wo-origin-tag ${wo.isExternal ? 'wo-origin-tag--ext' : 'wo-origin-tag--int'}`}>
                                {wo.isExternal ? t('workOrders.external') : t('workOrders.internal')}
                              </span>
                            </div>
                            {wo.boxNumber && (
                              <span className="wo-cell-sub">
                                {t('workOrders.boxNumber', { defaultValue: 'Box' })}: {wo.boxNumber}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td>
                        <span className="wo-cell-main">{wo.patient || '—'}</span>
                        {wo.prosthesisType?.name && (
                          <span className="wo-cell-sub">{wo.prosthesisType.name}</span>
                        )}
                      </td>

                      <td>
                        {wo.doctor ? (
                          <div>
                            <span className="wo-cell-main">{wo.doctor.name}</span>
                            {wo.doctor.clinicName && <span className="wo-cell-sub">{wo.doctor.clinicName}</span>}
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      {isOwner && (
                        <td>
                          {wo.branch ? (
                            <span className="wo-cell-main">{wo.branch.name}</span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      )}

                      <td style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {wo.totalQuote != null ? (
                          <span className="wo-cell-main">{formatCurrency(wo.totalQuote)}</span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td>
                        {isPaid ? (
                          <span className="wo-pay-pill wo-pay-pill--paid" title={t('financePage.paidInFull')}>
                            <Check size={11} strokeWidth={2.5} />
                            <span>{t('financePage.paidInFull', { defaultValue: 'Paid' })}</span>
                          </span>
                        ) : isPartial ? (
                          <div>
                            <span className="wo-pay-pill wo-pay-pill--partial">
                              {t('financePage.partiallyPaid', { defaultValue: 'Partial' })}
                            </span>
                            <span className="wo-pay-balance">-{formatCurrency(balance)}</span>
                          </div>
                        ) : isUnpaid ? (
                          <span className="wo-pay-pill wo-pay-pill--unpaid">
                            {t('financePage.unpaid', { defaultValue: 'Unpaid' })}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td>
                        {wo.createdBy ? (
                          <div>
                            <span className="wo-cell-main">
                              {wo.createdBy.firstName} {wo.createdBy.lastName}
                            </span>
                            <span className="wo-cell-sub">
                              {t(`enums.userRole.${wo.createdBy.role}`, { defaultValue: wo.createdBy.role })}
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>

                      <td>
                        <span className={`wo-badge wo-badge--${wo.status}`}>
                          {sc.icon}
                          <span>{t(`enums.workOrderStatus.${wo.status}`, { defaultValue: sc.label })}</span>
                        </span>
                      </td>

                      <td>
                        <span className="cell-date" style={{ fontSize: '0.75rem' }}>
                          {appFormatDate(wo.createdAt, {
                            day: 'numeric',
                            month: 'short',
                            year: '2-digit',
                          })}
                        </span>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <div className="wo-actions-row">
                          <button
                            type="button"
                            className="wo-act-btn wo-act-btn--view"
                            onClick={() => handleViewOpen(wo)}
                            title={t('workOrders.viewWorkOrder', { defaultValue: 'View Work Order' })}
                          >
                            <Eye size={13} />
                          </button>
                          {(user?.role === 'OWNER' || user?.role === 'ADMIN') && (
                            <button
                              type="button"
                              className="wo-act-btn wo-act-btn--tooth"
                              onClick={() => navigate(`/work-orders/${wo.id}/odontogram`)}
                              title={t('odontogram.actionTitle', { defaultValue: 'Odontogram' })}
                            >
                              <ToothIcon size={13} />
                            </button>
                          )}
                          {user?.role !== 'OWNER' && (
                            <button
                              type="button"
                              className="wo-act-btn wo-act-btn--chat"
                              onClick={() => {
                                setSelectedWO(wo);
                                setViewModalInitialTab('chat');
                                setShowViewModal(true);
                                setUnreadChatCounts((prev) => ({
                                  ...prev,
                                  [wo.id]: 0,
                                }));
                              }}
                              title={t('workOrderChat.title')}
                            >
                              <MessageCircle size={13} />
                              {unreadChatCounts[wo.id] > 0 && <span className="wo-act-btn__dot" />}
                            </button>
                          )}
                          <button
                            type="button"
                            className="wo-act-btn wo-act-btn--qr"
                            onClick={() => {
                              setQrWO(wo);
                              setShowQrModal(true);
                            }}
                            title={t('workOrders.printQRLabel', { defaultValue: 'Print QR Label' })}
                          >
                            <QrCode size={13} />
                          </button>
                          {canEdit && (wo.totalQuote || 0) > 0 && (wo.initialPayment || 0) < (wo.totalQuote || 0) && (
                            <button
                              type="button"
                              className="wo-act-btn wo-act-btn--pay"
                              onClick={() => setQuickPayWO(wo)}
                              title={t('workOrders.markAsPaid', { defaultValue: 'Mark as Paid' })}
                            >
                              <CreditCard size={13} />
                            </button>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              className="wo-act-btn wo-act-btn--edit"
                              onClick={() => {
                                if (wo.status !== 'COMPLETED') {
                                  handleEditOpen(wo);
                                }
                              }}
                              disabled={wo.status === 'COMPLETED'}
                              title={
                                wo.status === 'COMPLETED'
                                  ? t('workOrders.completedCannotEdit', {
                                      defaultValue: 'Completed work orders cannot be modified',
                                    })
                                  : t('workOrders.editWorkOrder')
                              }
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              className="wo-act-btn wo-act-btn--delete"
                              onClick={() => confirmDelete(wo)}
                              title={t('workOrders.deleteConfirm')}
                            >
                              <Trash2 size={13} />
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
            totalItems={filtered.length}
            pageSize={PAGE_SIZE}
            onPageChange={setCurrentPage}
          />
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowCreateModal(false)}>
          <div className="modal modal--xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <div>
                <h2 className="modal__title">{t('workOrders.newWorkOrder')}</h2>
                <p className="modal__subtitle">{t('workOrders.createWorkOrderSubtitle', { defaultValue: 'Create a new dental lab work order' })}</p>
              </div>
              <button
                className="modal__close"
                onClick={() => !saving && setShowCreateModal(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Tabs navigation */}
            <div style={{ padding: '0 1.75rem', marginTop: '1rem' }}>
              <div className="modal-tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '1.5rem' }}>
                <button
                  type="button"
                  className={`modal-tab-btn ${modalTab === 'details' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => setModalTab('details')}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: modalTab === 'details' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: modalTab === 'details' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrders.tabs.basicDetails', { defaultValue: '1. Order Details' })}
                </button>
                <button
                  type="button"
                  className={`modal-tab-btn ${modalTab === 'processes' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => {
                    if (validateTab1Details()) {
                      setModalTab('processes');
                    }
                  }}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: modalTab === 'processes' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: modalTab === 'processes' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <span>{t('workOrders.tabs.processSteps', { defaultValue: '2. Process Steps' })}</span>
                  {processList.length > 0 && (
                    <span style={{
                      fontSize: '0.75rem',
                      backgroundColor: 'rgba(59, 130, 246, 0.1)',
                      color: 'var(--accent-primary, #3B82F6)',
                      padding: '1px 6px',
                      borderRadius: '10px',
                      fontWeight: 700
                    }}>
                      {processList.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className={`modal-tab-btn ${modalTab === 'payments' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => {
                    if (validateTab1Details()) {
                      setModalTab('payments');
                    }
                  }}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: modalTab === 'payments' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: modalTab === 'payments' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrders.tabs.payments', { defaultValue: '3. Payments' })}
                </button>
              </div>
            </div>

            <div className="modal__body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
              {modalTab === 'details' ? (
                <>
                  {/* Row 1: Doctor + Patient */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor="select-wo-doctor">{t('workOrders.doctor', { defaultValue: 'Doctor' })} *</label>
                      <SearchableSelect
                        id="select-wo-doctor"
                        options={doctors.map((d) => ({
                          value: d.id,
                          label: `${d.name}${d.clinicName ? ` — ${d.clinicName}` : ''}`,
                        }))}
                        value={form.doctorId}
                        onChange={(val) => handleInputChange('doctorId', val)}
                        disabled={saving}
                        placeholder={t('doctors.selectDoctor', { defaultValue: 'Select a doctor' })}
                        error={!!formErrors.doctorId}
                      />
                      {formErrors.doctorId && (
                        <span className="form-error"><AlertCircle size={12} /> {formErrors.doctorId}</span>
                      )}
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="input-wo-patient">{t('workOrders.patient')}</label>
                      <input
                        id="input-wo-patient"
                        className="form-input"
                        type="text"
                        placeholder={t('workOrders.patientPlaceholder', { defaultValue: 'e.g., John Doe' })}
                        value={form.patient}
                        onChange={(e) => handleInputChange('patient', e.target.value)}
                        disabled={saving}
                      />
                    </div>
                  </div>

                  {/* Row 2: Folio Number + File Number + Box Number + Delivery Date */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor="input-wo-folio">{t('workOrders.folioNumber', { defaultValue: 'Folio Number' })}</label>
                      <input
                        id="input-wo-folio"
                        className="form-input"
                        type="text"
                        value={generatedFolio || t('workOrders.generating', { defaultValue: 'Generating...' })}
                        disabled
                        style={{ backgroundColor: 'var(--bg-muted, #F3F4F6)', cursor: 'not-allowed', fontStyle: 'italic', fontWeight: 600 }}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="input-wo-file">{t('workOrders.fileNumber', { defaultValue: 'File Number' })}</label>
                      <input
                        id="input-wo-file"
                        className="form-input"
                        type="text"
                        placeholder={t('workOrders.fileNumberPlaceholder', { defaultValue: 'e.g., FILE-101' })}
                        value={form.fileNumber}
                        onChange={(e) => handleInputChange('fileNumber', e.target.value)}
                        disabled={saving}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="input-wo-box">{t('workOrders.boxNumber', { defaultValue: 'Box Number' })}</label>
                      <input
                        id="input-wo-box"
                        className="form-input"
                        type="text"
                        placeholder={t('workOrders.boxNumberPlaceholder', { defaultValue: 'e.g., BOX-42' })}
                        value={form.boxNumber}
                        onChange={(e) => handleInputChange('boxNumber', e.target.value)}
                        disabled={saving}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="input-wo-delivery-date">{t('workOrders.deliveryDate', { defaultValue: 'Delivery Date' })}</label>
                      <input
                        id="input-wo-delivery-date"
                        className="form-input"
                        type="date"
                        value={form.deliveryDate}
                        onChange={(e) => handleInputChange('deliveryDate', e.target.value)}
                        disabled={saving}
                      />
                    </div>
                  </div>

                  {/* Row 3: Prosthesis Type */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="select-wo-prosthesis">{t('workOrders.prosthesisType')} *</label>
                    <SearchableSelect
                      id="select-wo-prosthesis"
                      options={prosthesisTypes.map((pt) => ({
                        value: pt.id,
                        label: pt.name,
                      }))}
                      value={form.prosthesisTypeId}
                      onChange={handleProsthesisTypeChange}
                      disabled={saving}
                      placeholder={t('workOrders.selectProsthesisType', { defaultValue: 'Select prosthesis type' })}
                      error={!!formErrors.prosthesisTypeId}
                    />
                    {formErrors.prosthesisTypeId && (
                      <span className="form-error"><AlertCircle size={12} /> {formErrors.prosthesisTypeId}</span>
                    )}
                  </div>

                  {/* Specification (Admin only) */}
                  {isAdmin && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="input-wo-spec">{t('workOrders.specification', { defaultValue: 'Specification' })} *</label>
                      <textarea
                        id="input-wo-spec"
                        className={`form-input ${formErrors.specification ? 'form-input--error' : ''}`}
                        style={{ minHeight: '60px', fontFamily: 'inherit', padding: '10px 14px' }}
                        placeholder={t('workOrders.specificationPlaceholder', { defaultValue: 'Color, shade, units, material details...' })}
                        value={form.specification}
                        onChange={(e) => handleInputChange('specification', e.target.value)}
                        disabled={saving}
                      />
                      {formErrors.specification && (
                        <span className="form-error"><AlertCircle size={12} /> {formErrors.specification}</span>
                      )}
                    </div>
                  )}

                  {/* Color (Mandatory) */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="input-wo-color">{t('workOrders.color', { defaultValue: 'Color' })} *</label>
                    <input
                      id="input-wo-color"
                      className={`form-input ${formErrors.color ? 'form-input--error' : ''}`}
                      type="text"
                      placeholder={t('workOrders.colorPlaceholder', { defaultValue: 'e.g., A1, A2, B1...' })}
                      value={form.color}
                      onChange={(e) => handleInputChange('color', e.target.value)}
                      disabled={saving}
                    />
                    {formErrors.color && (
                      <span className="form-error"><AlertCircle size={12} /> {formErrors.color}</span>
                    )}
                  </div>

                  {/* Notes */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="input-wo-notes">{t('workOrders.notes', { defaultValue: 'Notes' })}</label>
                    <textarea
                      id="input-wo-notes"
                      className="form-input"
                      style={{ minHeight: '60px', fontFamily: 'inherit', padding: '10px 14px' }}
                      placeholder={t('workOrders.notesPlaceholder', { defaultValue: 'Additional notes or instructions...' })}
                      value={form.notes}
                      onChange={(e) => handleInputChange('notes', e.target.value)}
                      disabled={saving}
                    />
                  </div>

                  {/* Branch select (Owner only) */}
                  {isOwner && branches.length > 0 && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="select-wo-branch">{t('common.branch')} *</label>
                      <SearchableSelect
                        id="select-wo-branch"
                        options={branches.map((b) => ({
                          value: b.id,
                          label: `${b.name} (${b.code})`,
                        }))}
                        value={form.branchId}
                        onChange={(val) => handleInputChange('branchId', val)}
                        disabled={saving}
                        placeholder={t('branches.selectBranch', { defaultValue: 'Select a branch' })}
                        error={!!formErrors.branchId}
                      />
                      {formErrors.branchId && (
                        <span className="form-error"><AlertCircle size={12} /> {formErrors.branchId}</span>
                      )}
                    </div>
                  )}
                </>
              ) : modalTab === 'payments' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  {(() => {
                    const quote = parseFloat(form.totalQuote) || 0;
                    const totalReceived = createPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
                    const balance = Math.max(0, quote - totalReceived);
                    const isPaidComplete = quote > 0 && totalReceived >= quote;

                    return (
                      <>
                        {/* 1. Total Quote Configuration & Payment Reference Numbers */}
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 2fr',
                          gap: '1rem',
                          padding: '1rem 1.25rem',
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: '12px',
                        }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" htmlFor="input-wo-quote">
                              {t('workOrders.totalQuote', { defaultValue: 'Total Quote' })} ({i18n.language?.startsWith('es') ? '$' : '₹'}) *
                            </label>
                            <input
                              id="input-wo-quote"
                              className={`form-input ${formErrors.totalQuote ? 'form-input--error' : ''}`}
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder={t('workOrders.quotePlaceholder', { defaultValue: 'e.g., 5000' })}
                              value={form.totalQuote}
                              onChange={(e) => handleInputChange('totalQuote', e.target.value)}
                              disabled={saving}
                            />
                            {formErrors.totalQuote && (
                              <span className="form-error"><AlertCircle size={12} /> {formErrors.totalQuote}</span>
                            )}
                          </div>

                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" htmlFor="input-wo-pay-ref">
                              {t('workOrders.paymentReferenceNumbers', { defaultValue: 'Payment Reference Numbers' })}
                            </label>
                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                              <input
                                id="input-wo-pay-ref"
                                className="form-input"
                                type="text"
                                placeholder={t('workOrders.paymentReferenceNumberPlaceholder', { defaultValue: 'Type reference number and click Add (e.g., REF-98765)' })}
                                value={refInput}
                                onChange={(e) => setRefInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddPaymentRef();
                                  }
                                }}
                                disabled={saving}
                              />
                              <button
                                type="button"
                                className="btn btn--secondary"
                                onClick={handleAddPaymentRef}
                                disabled={saving || !refInput.trim()}
                                style={{ whiteSpace: 'nowrap' }}
                              >
                                <Plus size={16} />
                                <span>{t('workOrders.addPaymentRef', { defaultValue: 'Add Reference' })}</span>
                              </button>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                              {form.paymentReferenceNumbers.map((ref, idx) => (
                                <span
                                  key={idx}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.375rem',
                                    backgroundColor: 'var(--bg-overlay, #f1f5f9)',
                                    border: '1px solid var(--border)',
                                    padding: '0.25rem 0.625rem',
                                    borderRadius: '9999px',
                                    fontSize: '0.8125rem',
                                    fontWeight: 600,
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {ref}
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePaymentRef(idx)}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', color: 'var(--text-muted)' }}
                                  >
                                    <X size={14} />
                                  </button>
                                </span>
                              ))}
                              {form.paymentReferenceNumbers.length === 0 && (
                                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                  {t('workOrders.noPaymentRefs', { defaultValue: 'No reference numbers added' })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 2. Add Payment Section */}
                        {isAdmin && (
                          <div style={{
                            backgroundColor: 'var(--bg-overlay, #F8FAFC)',
                            border: '1px solid var(--border)',
                            borderRadius: '12px',
                            padding: '1.25rem',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '1rem',
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <CreditCard size={16} style={{ color: 'var(--accent-primary)' }} />
                                <span>{t('workOrders.recordNewPayment', { defaultValue: 'Record New Payment' })}</span>
                              </h4>
                              {isPaidComplete && (
                                <span style={{ fontSize: '0.75rem', color: 'var(--success)', fontWeight: 600 }}>
                                  {t('financePage.fullyPaidNotice', { defaultValue: 'Fully Paid' })}
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto', gap: '0.875rem', alignItems: 'flex-end' }}>
                              <div className="form-group" style={{ margin: 0 }}>
                                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                  {t('financePage.paymentAmount', { defaultValue: 'Payment Amount' })} ({i18n.language?.startsWith('es') ? '$' : '₹'}) *
                                </label>
                                <input
                                  type="number"
                                  className="form-input"
                                  placeholder={t('workOrders.quotePlaceholder', { defaultValue: 'e.g. 1000' })}
                                  min="0.01"
                                  max={balance}
                                  step="0.01"
                                  value={createAddPayAmount}
                                  onChange={(e) => setCreateAddPayAmount(e.target.value)}
                                  disabled={saving || isPaidComplete}
                                  style={{ height: '38px', fontSize: '0.875rem' }}
                                />
                              </div>

                              <div className="form-group" style={{ margin: 0 }}>
                                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                  {t('paymentMethods.method', { defaultValue: 'Payment Method' })} *
                                </label>
                                <select
                                  className="form-input"
                                  value={createAddPayMethod || (paymentMethods[0]?.name || 'Cash')}
                                  onChange={(e) => setCreateAddPayMethod(e.target.value)}
                                  disabled={saving || isPaidComplete}
                                  style={{ height: '38px', fontSize: '0.875rem', fontWeight: 600 }}
                                >
                                  {paymentMethods.length > 0 ? (
                                    paymentMethods.map((pm) => (
                                      <option key={pm.id} value={pm.name}>{pm.name}</option>
                                    ))
                                  ) : (
                                    <>
                                      <option value="Cash">{t('paymentMethods.defaultCash', { defaultValue: 'Cash' })}</option>
                                      <option value="Credit Card">{t('paymentMethods.defaultCreditCard', { defaultValue: 'Credit Card' })}</option>
                                      <option value="Debit Card">{t('paymentMethods.defaultDebitCard', { defaultValue: 'Debit Card' })}</option>
                                      <option value="Bank Transfer">{t('paymentMethods.defaultBankTransfer', { defaultValue: 'Bank Transfer' })}</option>
                                      <option value="Check">{t('paymentMethods.defaultCheck', { defaultValue: 'Check' })}</option>
                                    </>
                                  )}
                                </select>
                              </div>

                              <div className="form-group" style={{ margin: 0 }}>
                                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                  {t('financePage.paymentNotes', { defaultValue: 'Notes' })}
                                </label>
                                <input
                                  type="text"
                                  className="form-input"
                                  placeholder={t('financePage.paymentNotesPlaceholder', { defaultValue: 'e.g. Initial deposit receipt...' })}
                                  value={createAddPayNotes}
                                  onChange={(e) => setCreateAddPayNotes(e.target.value)}
                                  disabled={saving || isPaidComplete}
                                  style={{ height: '38px', fontSize: '0.875rem' }}
                                />
                              </div>

                              <button
                                type="button"
                                className="btn btn--primary"
                                style={{ height: '38px', backgroundColor: 'var(--success, #10B981)', borderColor: 'var(--success, #10B981)', whiteSpace: 'nowrap' }}
                                onClick={handleAddCreatePayment}
                                disabled={saving || isPaidComplete || !createAddPayAmount || parseFloat(createAddPayAmount) <= 0}
                              >
                                <PlusCircle size={16} />
                                <span>{t('financePage.recordPayment', { defaultValue: 'Record Payment' })}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* 3. Payment Transactions History Table */}
                        <div style={{
                          border: '1px solid var(--border)',
                          borderRadius: '12px',
                          overflow: 'hidden',
                          backgroundColor: 'var(--bg-surface)',
                        }}>
                          <div style={{
                            padding: '0.875rem 1.25rem',
                            borderBottom: '1px solid var(--border)',
                            backgroundColor: 'rgba(111, 174, 217, 0.04)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                              {t('workOrders.paymentTransactions', { defaultValue: 'Payment Transactions' })}
                            </span>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                              {createPayments.length} {t('common.entries', { defaultValue: 'entries' })}
                            </span>
                          </div>

                          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                            <thead>
                              <tr style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'var(--bg-overlay, #f8fafc)' }}>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('financePage.paymentDate', { defaultValue: 'Date' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrders.receivedAmount', { defaultValue: 'Amount' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('paymentMethods.method', { defaultValue: 'Method' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrders.notes', { defaultValue: 'Notes' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('common.status', { defaultValue: 'Status' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600, textAlign: 'center' }}>{t('common.actions', { defaultValue: 'Action' })}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {createPayments.map((payment, pidx) => (
                                <tr key={payment.id || pidx} style={{
                                  borderBottom: pidx < createPayments.length - 1 ? '1px solid var(--border)' : 'none',
                                }}>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
                                    {appFormatDateTime(payment.date)}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {formatCurrency(payment.amount)}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '2px 8px',
                                      borderRadius: '4px',
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      backgroundColor: 'rgba(59, 130, 246, 0.08)',
                                      color: 'var(--accent-primary, #3B82F6)',
                                    }}>
                                      {payment.paymentMethod || t('paymentMethods.defaultCash', { defaultValue: 'Cash' })}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                                    {payment.notes || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('workOrders.noSpecifications', { defaultValue: 'None' })}</span>}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '2px 8px',
                                      borderRadius: '100px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      color: 'var(--success, #10B981)',
                                      backgroundColor: 'var(--success-bg, rgba(16, 185, 129, 0.08))',
                                    }}>
                                      {t('financePage.settled', { defaultValue: 'Settled' })}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                                    <button
                                      type="button"
                                      className="btn btn--ghost btn--sm"
                                      style={{ color: '#EF4444', padding: '4px' }}
                                      onClick={() => handleRemoveCreatePayment(pidx)}
                                      title={t('common.delete', { defaultValue: 'Delete' })}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </td>
                                </tr>
                              ))}

                              {createPayments.length === 0 && (
                                <tr>
                                  <td colSpan={6} style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                                    {t('financePage.noPaymentsYet', { defaultValue: 'No payments have been recorded yet.' })}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                /* Tab 2: Process assignment only */
                <div className="wo-process-section" style={{ margin: 0, border: 'none', background: 'transparent', padding: 0 }}>
                  <div className="wo-process-section__header" style={{ marginBottom: '1rem' }}>
                    <h3 className="wo-process-section__title">
                      {t('workOrders.processStepsAssignment', { defaultValue: 'Process Steps Assignment' })}
                      {processList.length > 0 && (
                        <span className="wo-process-section__count">{processList.length}</span>
                      )}
                    </h3>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => {
                          setShowAddProcess(true);
                          setNewProcessId('');
                          setNewProcessName('');
                          setNewProcessTechnicianId('');
                        }}
                        disabled={saving || showAddProcess}
                      >
                        <PlusCircle size={14} />
                        <span>{t('workOrders.addProcess', { defaultValue: 'Add Process' })}</span>
                      </button>
                    </div>
                  </div>

                  {formErrors.processes && (
                    <span className="form-error" style={{ marginBottom: '0.75rem', display: 'block' }}>
                      <AlertCircle size={12} /> {formErrors.processes}
                    </span>
                  )}

                  {processList.length === 0 && !showAddProcess ? (
                    <div className="wo-process-empty" style={{ border: '1px dashed var(--border)', borderRadius: '8px' }}>
                      <FileText size={24} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
                      <span>{t('workOrders.noProcessesLoaded', { defaultValue: 'No processes loaded yet. Choose prosthesis type in details or add processes.' })}</span>
                    </div>
                  ) : (
                    <div className="wo-process-list">
                      {processList.map((proc, idx) => {
                        const isExternal =
                          proc.processType === 'EXTERNAL_VERIFICATION' ||
                          (proc.isVerification && !proc.technicianId && proc.processType !== 'INTERNAL_VERIFICATION');
                        const isInternal =
                          proc.processType === 'INTERNAL_VERIFICATION' || (proc.isVerification && !isExternal);

                        return (
                          <div
                            key={proc.tempId}
                            className={`wo-process-item ${isExternal ? 'wo-process-item--external-verification' : isInternal ? 'wo-process-item--internal-verification' : ''}`}
                          >
                          <div className="wo-process-item__order">
                            <span className="wo-process-item__number">{idx + 1}</span>
                          </div>

                          <div className="wo-process-item__name" style={{ flex: '1', minWidth: '120px', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {proc.processName}
                            </span>
                            {isInternal && (
                              <span className="wo-process-item__tag" style={{
                                backgroundColor: '#F5F3FF',
                                color: '#7C3AED',
                                border: '1px solid #DDD6FE',
                                marginLeft: '0.5rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                <ShieldCheck size={11} />
                                {t('enums.processType.INTERNAL_VERIFICATION', { defaultValue: 'Internal Verification' })}
                              </span>
                            )}
                            {isExternal && (
                              <span className="wo-process-item__tag" style={{
                                backgroundColor: '#ECFDF5',
                                color: '#059669',
                                border: '1px solid #A7F3D0',
                                marginLeft: '0.5rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                              }}>
                                <Stethoscope size={11} />
                                {t('enums.processType.EXTERNAL_VERIFICATION', { defaultValue: 'External Verification' })}
                              </span>
                            )}
                          </div>

                          {/* Technician Assignment */}
                          <div className="wo-process-item__technician" style={{ width: '200px' }}>
                            {(() => {
                              const isExternal = proc.processType === 'EXTERNAL_VERIFICATION' || (proc.isVerification && !proc.technicianId && proc.processType !== 'INTERNAL_VERIFICATION');
                              const isInternal = proc.processType === 'INTERNAL_VERIFICATION' || (proc.isVerification && !isExternal);

                              if (isExternal) {
                                return (
                                  <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    height: '32px',
                                    fontSize: '0.75rem',
                                    color: 'var(--accent-primary)',
                                    fontWeight: 700,
                                    padding: '0 0.5rem',
                                    backgroundColor: 'var(--bg-muted, #F3F4F6)',
                                    borderRadius: '6px',
                                    border: '1px solid var(--border)'
                                  }}>
                                    {(() => {
                                      const selectedDoc = doctors.find((d) => d.id === form.doctorId);
                                      return selectedDoc ? selectedDoc.name : t('doctors.selectedDoctor', { defaultValue: 'Selected Doctor' });
                                    })()}
                                  </div>
                                );
                              }

                              return (
                                <SearchableSelect
                                  id={`select-proc-tech-${proc.tempId}`}
                                  options={(() => {
                                    const map = new Map<string, any>();
                                    [...technicians, ...admins].forEach((u) => { if (u?.id) map.set(u.id, u); });
                                    const list = Array.from(map.values());
                                    let filteredList = isInternal ? (admins.length > 0 ? admins : list) : list;
                                    if (proc.technicianId && !filteredList.some((u) => u.id === proc.technicianId)) {
                                      const foundUser = map.get(proc.technicianId);
                                      if (foundUser) filteredList = [foundUser, ...filteredList];
                                    }
                                    return filteredList.map((u) => {
                                      const isUserAdmin = u.role ? (u.role === 'ADMIN' || u.role === 'OWNER' || u.role === 'SUPER_ADMIN') : admins.some((a) => a.id === u.id);
                                      const userRole = u.role || (isUserAdmin ? 'ADMIN' : 'TECHNICIAN');
                                      return {
                                        value: u.id,
                                        label: `${u.firstName} ${u.lastName}`,
                                        badge: <RoleBadge role={userRole} />,
                                        searchMeta: `${userRole} ${isUserAdmin ? 'admin' : 'technician'}`,
                                      };
                                    });
                                  })()}
                                  value={proc.technicianId}
                                  onChange={(val) => updateProcessTechnician(idx, val)}
                                  disabled={saving}
                                  placeholder={isInternal ? t('workOrders.selectAdmin', { defaultValue: 'Select admin' }) : t('workOrders.selectTechnician', { defaultValue: 'Select technician' })}
                                />
                              );
                            })()}
                          </div>

                          {/* Process Status selection (Disabled in Create WO because WO is in CREATED status) */}
                          <div
                            className="wo-process-item__status"
                            style={{ width: '150px' }}
                            title={t('workOrders.statusLockedCreated', { defaultValue: 'Process status cannot be changed when Work Order is in Created status' })}
                          >
                            <SearchableSelect
                              id={`select-proc-status-${proc.tempId}`}
                              options={[
                                { value: 'NOT_STARTED', label: t('enums.processStatus.NOT_STARTED', { defaultValue: 'Not Started' }) },
                                { value: 'IN_PROGRESS', label: t('enums.processStatus.IN_PROGRESS', { defaultValue: 'In Progress' }) },
                                { value: 'PAUSED', label: t('enums.processStatus.PAUSED', { defaultValue: 'Paused' }) },
                                { value: 'COMPLETED', label: t('enums.processStatus.COMPLETED', { defaultValue: 'Completed' }) },
                                { value: 'FAILED', label: t('enums.processStatus.FAILED', { defaultValue: 'Failed' }) },
                                { value: 'CANCELLED', label: t('enums.processStatus.CANCELLED', { defaultValue: 'Cancelled' }) },
                              ]}
                              value={proc.status || 'NOT_STARTED'}
                              onChange={(val) => updateProcessStatus(idx, val as any)}
                              disabled={true}
                              placeholder={t('common.selectStatus', { defaultValue: 'Select status' })}
                            />
                          </div>

                          <div className="wo-process-item__actions">
                            <button
                              type="button"
                              className="wo-process-item__btn"
                              onClick={() => moveProcess(idx, 'up')}
                              disabled={idx === 0 || saving}
                              title={t('common.moveUp', { defaultValue: 'Move up' })}
                            >
                              <ChevronUp size={14} />
                            </button>
                            <button
                              type="button"
                              className="wo-process-item__btn"
                              onClick={() => moveProcess(idx, 'down')}
                              disabled={idx === processList.length - 1 || saving}
                              title={t('common.moveDown', { defaultValue: 'Move down' })}
                            >
                              <ChevronDown size={14} />
                            </button>
                            <button
                              type="button"
                              className="wo-process-item__btn wo-process-item__btn--danger"
                              onClick={() => removeProcess(idx)}
                              disabled={saving}
                              title={t('common.remove')}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  )}

                  {/* Inline Add Process Form */}
                  {showAddProcess && (
                    <div className="wo-process-add" style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '6px', background: 'var(--bg-muted, #F3F4F6)' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', width: '100%', flexWrap: 'wrap', alignItems: 'center' }}>
                        <div style={{ flex: 1, minWidth: '220px' }}>
                          <SearchableSelect
                            id="select-add-process-master"
                            options={availableProcesses.map((p) => {
                              let typeLabel = '';
                              if (p.type === 'INTERNAL_VERIFICATION') {
                                typeLabel = ` [${t('enums.processType.INTERNAL_VERIFICATION', { defaultValue: 'Internal Verification' })}]`;
                              } else if (p.type === 'EXTERNAL_VERIFICATION') {
                                typeLabel = ` [${t('enums.processType.EXTERNAL_VERIFICATION', { defaultValue: 'External Verification' })}]`;
                              } else if (p.processArea) {
                                typeLabel = ` (${p.processArea})`;
                              }
                              return {
                                value: p.id,
                                label: `${p.name}${typeLabel}`,
                              };
                            })}
                            value={newProcessId}
                            onChange={handleAvailableProcessChange}
                            disabled={saving}
                            placeholder={t('workOrders.selectProcess', { defaultValue: 'Select process...' })}
                          />
                        </div>
                        <div style={{ flex: 1, minWidth: '180px' }}>
                          {(() => {
                            const selectedProc = availableProcesses.find((p) => p.id === newProcessId);
                            const isExternal = selectedProc ? (selectedProc.type === 'EXTERNAL_VERIFICATION' || selectedProc.name.toLowerCase().includes('external')) : false;
                            const isInternal = selectedProc ? (selectedProc.type === 'INTERNAL_VERIFICATION' || selectedProc.name.toLowerCase().includes('verification')) : false;

                            if (isExternal) {
                              const selectedDoc = doctors.find((d) => d.id === form.doctorId);
                              return (
                                <div style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  height: '38px',
                                  fontSize: '0.8125rem',
                                  color: 'var(--accent-primary)',
                                  fontWeight: 700,
                                  padding: '0 0.75rem',
                                  backgroundColor: 'var(--bg-muted, #F3F4F6)',
                                  borderRadius: '6px',
                                  border: '1px solid var(--border)'
                                }}>
                                  {selectedDoc ? selectedDoc.name : t('doctors.selectedDoctor', { defaultValue: 'Selected Doctor' })}
                                </div>
                              );
                            }

                            const map = new Map<string, any>();
                            [...technicians, ...admins].forEach((u) => { if (u?.id) map.set(u.id, u); });
                            const list = Array.from(map.values());
                            const filteredList = isInternal ? (admins.length > 0 ? admins : list) : list;

                            return (
                              <SearchableSelect
                                id="select-add-process-tech"
                                options={filteredList.map((tech) => {
                                  const isUserAdmin = tech.role ? (tech.role === 'ADMIN' || tech.role === 'OWNER' || tech.role === 'SUPER_ADMIN') : admins.some((a) => a.id === tech.id);
                                  const userRole = tech.role || (isUserAdmin ? 'ADMIN' : 'TECHNICIAN');
                                  return {
                                    value: tech.id,
                                    label: `${tech.firstName} ${tech.lastName}`,
                                    badge: <RoleBadge role={userRole} />,
                                    searchMeta: `${userRole} ${isUserAdmin ? 'admin' : 'technician'}`,
                                  };
                                })}
                                value={newProcessTechnicianId}
                                onChange={setNewProcessTechnicianId}
                                disabled={saving}
                                placeholder={isInternal ? t('workOrders.selectAdmin', { defaultValue: 'Select admin' }) : t('workOrders.selectTechnician', { defaultValue: 'Select technician' })}
                              />
                            );
                          })()}
                        </div>
                        <button type="button" className="btn btn--primary btn--sm" onClick={handleAddProcess}>
                          {t('common.add')}
                        </button>
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setShowAddProcess(false); setNewProcessId(''); setNewProcessName(''); setNewProcessTechnicianId(''); }}>
                          {t('common.cancel')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Buttons available in all tabs */}
            <div className="modal__footer" style={{ borderTop: '1px solid var(--border)', padding: '1rem 1.75rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setShowCreateModal(false)}
                disabled={saving}
              >
                {t('common.cancel')}
              </button>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  id="btn-wo-create"
                  type="button"
                  className="btn btn--outline"
                  onClick={() => handleSubmit('create')}
                  disabled={saving}
                >
                  {saving ? (
                    <><Loader2 size={16} className="spinner" /><span>{t('common.saving', { defaultValue: 'Saving...' })}</span></>
                  ) : (
                    <span>{t('common.save')}</span>
                  )}
                </button>
                <button
                  id="btn-wo-create-assign"
                  type="button"
                  className="btn btn--primary"
                  onClick={() => handleSubmit('createAndAssign')}
                  disabled={saving}
                >
                  {saving ? (
                    <><Loader2 size={16} className="spinner" /><span>{t('common.saving', { defaultValue: 'Saving...' })}</span></>
                  ) : (
                    <span>{t('workOrders.saveAndAssign', { defaultValue: 'Save & Assign' })}</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModalOpen && woToDelete && (
        <div className="modal-overlay" onClick={() => !deleting && setDeleteModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <div>
                <h2 className="modal__title">{t('workOrders.deleteTitle', { defaultValue: 'Delete Work Order' })}</h2>
                <p className="modal__subtitle">
                  {t('workOrders.deleteConfirmText', { folio: woToDelete.folioNumber, defaultValue: `Are you sure you want to delete work order ${woToDelete.folioNumber}?` })}
                </p>
              </div>
              <button
                className="modal__close"
                onClick={() => !deleting && setDeleteModalOpen(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal__body">
              <div style={{
                padding: '1rem',
                borderRadius: '10px',
                backgroundColor: 'var(--danger-bg)',
                border: '1px solid var(--danger-border)',
                fontSize: '0.875rem',
                color: 'var(--danger-text)',
              }}>
                <strong>{t('common.warning', { defaultValue: 'Warning' })}:</strong> {t('workOrders.deleteWarningText', { defaultValue: 'This action cannot be undone. All process steps and data associated with this work order will be permanently removed.' })}
              </div>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.75rem' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setDeleteModalOpen(false)}
                disabled={deleting}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={handleDelete}
                disabled={deleting}
              >
                {deleting ? (
                  <><Loader2 size={16} className="spinner" /><span>{t('common.deleting', { defaultValue: 'Deleting...' })}</span></>
                ) : (
                  <><Trash2 size={16} /><span>{t('common.delete')}</span></>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Modal */}
      <ViewWorkOrderModal
        isOpen={showViewModal}
        onClose={() => {
          setShowViewModal(false);
          if (selectedWO?.id) {
            setUnreadChatCounts((prev) => ({
              ...prev,
              [selectedWO.id]: 0,
            }));
          }
        }}
        workOrderId={selectedWO?.id || null}
        initialTab={viewModalInitialTab}
        onUpdate={(updatedWO) => {
          if (updatedWO) {
            setWorkOrders((prev) =>
              prev.map((wo) =>
                wo.id === updatedWO.id
                  ? {
                       ...wo,
                       initialPayment: updatedWO.initialPayment,
                       notes: updatedWO.notes,
                       status: updatedWO.status,
                     }
                  : wo
              )
            );
          }
          fetchData();
        }}
      />

      {/* Edit Modal */}
      {showEditModal && editingWO && (
        <div className="modal-overlay" onClick={handleCloseEditModal}>
          <div className="modal modal--xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div>
                <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span>{t('workOrders.editTitleWithFolio', { folio: editingWO.folioNumber, defaultValue: `#${editingWO.folioNumber} – Edit` })}</span>
                </h2>
                <p className="modal__subtitle">{t('workOrders.editSubtitle', { folio: editingWO.folioNumber, defaultValue: 'Edit existing dental lab work order details' })}</p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.125rem' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.375rem',
                    padding: '4px 12px',
                    borderRadius: '8px',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    color: (STATUS_CONFIG[currentWOStatus] || STATUS_CONFIG.CREATED).color,
                    backgroundColor: (STATUS_CONFIG[currentWOStatus] || STATUS_CONFIG.CREATED).bg,
                    border: `1px solid ${(STATUS_CONFIG[currentWOStatus] || STATUS_CONFIG.CREATED).color}30`,
                  }}
                  title={t('workOrders.statusCalculatedTooltip', { defaultValue: 'Status is calculated automatically based on the process steps workflow and cannot be manually modified.' })}
                >
                  {(STATUS_CONFIG[currentWOStatus] || STATUS_CONFIG.CREATED).icon}
                  <span>{t(`enums.workOrderStatus.${currentWOStatus}`, { defaultValue: (STATUS_CONFIG[currentWOStatus] || STATUS_CONFIG.CREATED).label })}</span>
                </span>
                <button
                  className="modal__close"
                  onClick={handleCloseEditModal}
                  aria-label="Close"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Tabs navigation */}
            <div style={{ padding: '0 1.75rem', marginTop: '1rem' }}>
              <div className="modal-tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border)', gap: '1.5rem' }}>
                <button
                  type="button"
                  className={`modal-tab-btn ${modalTab === 'details' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => setModalTab('details')}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: modalTab === 'details' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: modalTab === 'details' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrders.tabs.basicDetails', { defaultValue: '1. Order Details' })}
                </button>
                <button
                  type="button"
                  className={`modal-tab-btn ${modalTab === 'processes' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => {
                    if (validateTab1Details()) {
                      setModalTab('processes');
                    }
                  }}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: modalTab === 'processes' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: modalTab === 'processes' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <span>{t('workOrders.tabs.processSteps', { defaultValue: '2. Process Steps' })}</span>
                  {processList.length > 0 && (
                    <span style={{
                      fontSize: '0.75rem',
                      backgroundColor: 'rgba(59, 130, 246, 0.1)',
                      color: 'var(--accent-primary, #3B82F6)',
                      padding: '1px 6px',
                      borderRadius: '10px',
                      fontWeight: 700
                    }}>
                      {processList.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  className={`modal-tab-btn ${modalTab === 'payments' ? 'modal-tab-btn--active' : ''}`}
                  onClick={() => {
                    if (validateTab1Details()) {
                      setModalTab('payments');
                    }
                  }}
                  style={{
                    padding: '0.75rem 0.5rem',
                    fontWeight: 600,
                    border: 'none',
                    borderBottom: modalTab === 'payments' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                    color: modalTab === 'payments' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                    backgroundColor: 'transparent',
                    cursor: 'pointer',
                    fontSize: '0.875rem'
                  }}
                >
                  {t('workOrders.tabs.payments', { defaultValue: '3. Payments' })}
                </button>
              </div>
            </div>

            <div className="modal__body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
              {modalTab === 'details' ? (
                <>
                  {/* Row 1: Doctor + Patient (Non-editable) */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-doctor">{t('workOrders.doctor', { defaultValue: 'Doctor' })}</label>
                      <SearchableSelect
                        id="edit-wo-doctor"
                        options={doctors.map((d) => ({
                          value: d.id,
                          label: `${d.name}${d.clinicName ? ` — ${d.clinicName}` : ''}`,
                        }))}
                        value={form.doctorId}
                        onChange={(val) => handleInputChange('doctorId', val)}
                        disabled={true}
                        style={{ backgroundColor: 'var(--bg-muted, #F3F4F6)', cursor: 'not-allowed' }}
                        placeholder={t('doctors.selectDoctor', { defaultValue: 'Select a doctor' })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-patient">{t('workOrders.patient')}</label>
                      <input
                        id="edit-wo-patient"
                        className={`form-input ${formErrors.patient ? 'input-error' : ''}`}
                        type="text"
                        placeholder={t('workOrders.patientPlaceholder', { defaultValue: 'e.g., John Doe' })}
                        value={form.patient}
                        onChange={(e) => handleInputChange('patient', e.target.value)}
                        disabled={!canEdit || saving}
                        style={!canEdit ? { backgroundColor: 'var(--bg-muted, #F3F4F6)', cursor: 'not-allowed' } : undefined}
                      />
                      {formErrors.patient && (
                        <span className="error-text" style={{ color: 'var(--danger, #EF4444)', fontSize: '0.75rem', marginTop: '0.25rem', display: 'block' }}>
                          {formErrors.patient}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Folio Number + File Number + Box Number + Delivery Date */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '1rem' }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-folio">{t('workOrders.folioNumber', { defaultValue: 'Folio Number' })}</label>
                      <input
                        id="edit-wo-folio"
                        className="form-input"
                        type="text"
                        value={editingWO.folioNumber}
                        disabled
                        style={{ backgroundColor: 'var(--bg-muted, #F3F4F6)', cursor: 'not-allowed', fontStyle: 'italic', fontWeight: 600 }}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-file">{t('workOrders.fileNumber', { defaultValue: 'File Number' })}</label>
                      <input
                        id="edit-wo-file"
                        className="form-input"
                        type="text"
                        placeholder={t('workOrders.fileNumberPlaceholder', { defaultValue: 'e.g., FILE-101' })}
                        value={form.fileNumber}
                        onChange={(e) => handleInputChange('fileNumber', e.target.value)}
                        disabled={saving}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-box">{t('workOrders.boxNumber', { defaultValue: 'Box Number' })}</label>
                      <input
                        id="edit-wo-box"
                        className="form-input"
                        type="text"
                        placeholder={t('workOrders.boxNumberPlaceholder', { defaultValue: 'e.g., BOX-42' })}
                        value={form.boxNumber}
                        onChange={(e) => handleInputChange('boxNumber', e.target.value)}
                        disabled={saving}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-delivery-date">{t('workOrders.deliveryDate', { defaultValue: 'Delivery Date' })}</label>
                      <input
                        id="edit-wo-delivery-date"
                        className="form-input"
                        type="date"
                        value={form.deliveryDate}
                        onChange={(e) => handleInputChange('deliveryDate', e.target.value)}
                        disabled={saving}
                      />
                    </div>
                  </div>

                  {/* Row 3: Prosthesis Type (Non-editable) */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="edit-wo-prosthesis">{t('workOrders.prosthesisType')}</label>
                    <SearchableSelect
                      id="edit-wo-prosthesis"
                      options={prosthesisTypes.map((pt) => ({
                        value: pt.id,
                        label: pt.name,
                      }))}
                      value={form.prosthesisTypeId}
                      onChange={handleProsthesisTypeChange}
                      disabled={true}
                      style={{ backgroundColor: 'var(--bg-muted, #F3F4F6)', cursor: 'not-allowed' }}
                      placeholder={t('workOrders.selectProsthesisType', { defaultValue: 'Select prosthesis type' })}
                    />
                  </div>

                  {/* Specification (Admin only) */}
                  {isAdmin && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="edit-wo-spec">{t('workOrders.specification', { defaultValue: 'Specification' })} *</label>
                      <textarea
                        id="edit-wo-spec"
                        className={`form-input ${formErrors.specification ? 'form-input--error' : ''}`}
                        style={{ minHeight: '60px', fontFamily: 'inherit', padding: '10px 14px' }}
                        placeholder={t('workOrders.specificationPlaceholder', { defaultValue: 'Color, shade, units, material details...' })}
                        value={form.specification}
                        onChange={(e) => handleInputChange('specification', e.target.value)}
                        disabled={saving}
                      />
                      {formErrors.specification && (
                        <span className="form-error"><AlertCircle size={12} /> {formErrors.specification}</span>
                      )}
                    </div>
                  )}

                  {/* Color (Mandatory) */}
                  <div className="form-group">
                    <label className="form-label" htmlFor="edit-wo-color">{t('workOrders.color', { defaultValue: 'Color' })} *</label>
                    <input
                      id="edit-wo-color"
                      className={`form-input ${formErrors.color ? 'form-input--error' : ''}`}
                      type="text"
                      placeholder={t('workOrders.colorPlaceholder', { defaultValue: 'e.g., A1, A2, B1...' })}
                      value={form.color}
                      onChange={(e) => handleInputChange('color', e.target.value)}
                      disabled={saving}
                    />
                    {formErrors.color && (
                      <span className="form-error"><AlertCircle size={12} /> {formErrors.color}</span>
                    )}
                  </div>

                  {/* Note History Thread */}
                  <NoteHistoryThread
                    notesList={editingWO.notesList || []}
                    currentUserId={user?.id || ''}
                    userRole={user?.role || ''}
                    onAddNote={handleAddNote}
                    onUpdateNote={handleUpdateNote}
                    onDeleteNote={handleDeleteNote}
                  />

                  {/* Branch select (Owner only) */}
                  {isOwner && branches.length > 0 && (
                    <div className="form-group" style={{ marginTop: '0.75rem' }}>
                      <label className="form-label" htmlFor="edit-wo-branch">{t('common.branch')} *</label>
                      <SearchableSelect
                        id="edit-wo-branch"
                        options={branches.map((b) => ({
                          value: b.id,
                          label: `${b.name} (${b.code})`,
                        }))}
                        value={form.branchId}
                        onChange={(val) => handleInputChange('branchId', val)}
                        disabled={saving}
                        placeholder={t('branches.selectBranch', { defaultValue: 'Select a branch' })}
                        error={!!formErrors.branchId}
                      />
                      {formErrors.branchId && (
                        <span className="form-error"><AlertCircle size={12} /> {formErrors.branchId}</span>
                      )}
                    </div>
                  )}
                </>
              ) : modalTab === 'payments' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  {(() => {
                    const quote = parseFloat(form.totalQuote) || 0;
                    const totalReceived = initialBasePayment + editPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
                    const balance = Math.max(0, quote - totalReceived);
                    const isPaidComplete = quote > 0 && totalReceived >= quote;

                    return (
                      <>
                        {/* 1. Total Quote Configuration & Payment Reference Numbers */}
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: '1fr 2fr',
                          gap: '1rem',
                          padding: '1rem 1.25rem',
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border)',
                          borderRadius: '12px',
                        }}>
                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" htmlFor="edit-wo-quote">
                              {t('workOrders.totalQuote', { defaultValue: 'Total Quote' })} ({i18n.language?.startsWith('es') ? '$' : '₹'}) *
                            </label>
                            <input
                              id="edit-wo-quote"
                              className={`form-input ${formErrors.totalQuote ? 'form-input--error' : ''}`}
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder={t('workOrders.quotePlaceholder', { defaultValue: 'e.g., 5000' })}
                              value={form.totalQuote}
                              onChange={(e) => handleInputChange('totalQuote', e.target.value)}
                              disabled={saving}
                            />
                            {formErrors.totalQuote && (
                              <span className="form-error"><AlertCircle size={12} /> {formErrors.totalQuote}</span>
                            )}
                          </div>

                          <div className="form-group" style={{ margin: 0 }}>
                            <label className="form-label" htmlFor="edit-wo-pay-ref">
                              {t('workOrders.paymentReferenceNumbers', { defaultValue: 'Payment Reference Numbers' })}
                            </label>
                            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                              <input
                                id="edit-wo-pay-ref"
                                className="form-input"
                                type="text"
                                placeholder={t('workOrders.paymentReferenceNumberPlaceholder', { defaultValue: 'Type reference number and click Add (e.g., REF-98765)' })}
                                value={refInput}
                                onChange={(e) => setRefInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddPaymentRef();
                                  }
                                }}
                                disabled={saving}
                              />
                              <button
                                type="button"
                                className="btn btn--secondary"
                                onClick={handleAddPaymentRef}
                                disabled={saving || !refInput.trim()}
                                style={{ whiteSpace: 'nowrap' }}
                              >
                                <Plus size={16} />
                                <span>{t('workOrders.addPaymentRef', { defaultValue: 'Add Reference' })}</span>
                              </button>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                              {form.paymentReferenceNumbers.map((ref, idx) => (
                                <span
                                  key={idx}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.375rem',
                                    backgroundColor: 'var(--bg-overlay, #f1f5f9)',
                                    border: '1px solid var(--border)',
                                    padding: '0.25rem 0.625rem',
                                    borderRadius: '9999px',
                                    fontSize: '0.8125rem',
                                    fontWeight: 600,
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {ref}
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePaymentRef(idx)}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', color: 'var(--text-muted)' }}
                                  >
                                    <X size={14} />
                                  </button>
                                </span>
                              ))}
                              {form.paymentReferenceNumbers.length === 0 && (
                                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                  {t('workOrders.noPaymentRefs', { defaultValue: 'No reference numbers added' })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 3. Add Payment Section */}
                        {isAdmin && (
                          <div style={{
                            backgroundColor: 'var(--bg-overlay, #F8FAFC)',
                            border: '1px solid var(--border)',
                            borderRadius: '12px',
                            padding: '1.25rem',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '1rem',
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <CreditCard size={16} style={{ color: 'var(--accent-primary)' }} />
                                <span>{t('workOrders.recordNewPayment', { defaultValue: 'Record New Payment' })}</span>
                              </h4>
                              {isPaidComplete && (
                                <span style={{ fontSize: '0.75rem', color: 'var(--success)', fontWeight: 600 }}>
                                  {t('financePage.fullyPaidNotice', { defaultValue: 'Fully Paid' })}
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto', gap: '0.875rem', alignItems: 'flex-end' }}>
                              <div className="form-group" style={{ margin: 0 }}>
                                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                  {t('financePage.paymentAmount', { defaultValue: 'Payment Amount' })} ({i18n.language?.startsWith('es') ? '$' : '₹'}) *
                                </label>
                                <input
                                  type="number"
                                  className="form-input"
                                  placeholder={t('workOrders.quotePlaceholder', { defaultValue: 'e.g. 1000' })}
                                  min="0.01"
                                  max={balance}
                                  step="0.01"
                                  value={addPayAmount}
                                  onChange={(e) => setAddPayAmount(e.target.value)}
                                  disabled={saving || isPaidComplete}
                                  style={{ height: '38px', fontSize: '0.875rem' }}
                                />
                              </div>

                              <div className="form-group" style={{ margin: 0 }}>
                                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                  {t('paymentMethods.method', { defaultValue: 'Payment Method' })} *
                                </label>
                                <select
                                  className="form-input"
                                  value={addPayMethod || (paymentMethods[0]?.name || 'Cash')}
                                  onChange={(e) => setAddPayMethod(e.target.value)}
                                  disabled={saving || isPaidComplete}
                                  style={{ height: '38px', fontSize: '0.875rem', fontWeight: 600 }}
                                >
                                  {paymentMethods.length > 0 ? (
                                    paymentMethods.map((pm) => (
                                      <option key={pm.id} value={pm.name}>{pm.name}</option>
                                    ))
                                  ) : (
                                    <>
                                      <option value="Cash">{t('paymentMethods.defaultCash', { defaultValue: 'Cash' })}</option>
                                      <option value="Credit Card">{t('paymentMethods.defaultCreditCard', { defaultValue: 'Credit Card' })}</option>
                                      <option value="Debit Card">{t('paymentMethods.defaultDebitCard', { defaultValue: 'Debit Card' })}</option>
                                      <option value="Bank Transfer">{t('paymentMethods.defaultBankTransfer', { defaultValue: 'Bank Transfer' })}</option>
                                      <option value="Check">{t('paymentMethods.defaultCheck', { defaultValue: 'Check' })}</option>
                                    </>
                                  )}
                                </select>
                              </div>

                              <div className="form-group" style={{ margin: 0 }}>
                                <label className="form-label" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                  {t('financePage.paymentNotes', { defaultValue: 'Notes' })}
                                </label>
                                <input
                                  type="text"
                                  className="form-input"
                                  placeholder={t('financePage.paymentNotesPlaceholder', { defaultValue: 'e.g. Installment notes, receipt no...' })}
                                  value={addPayNotes}
                                  onChange={(e) => setAddPayNotes(e.target.value)}
                                  disabled={saving || isPaidComplete}
                                  style={{ height: '38px', fontSize: '0.875rem' }}
                                />
                              </div>

                              <button
                                type="button"
                                className="btn btn--primary"
                                style={{ height: '38px', backgroundColor: 'var(--success, #10B981)', borderColor: 'var(--success, #10B981)', whiteSpace: 'nowrap' }}
                                onClick={handleAddEditPayment}
                                disabled={saving || isPaidComplete || !addPayAmount || parseFloat(addPayAmount) <= 0}
                              >
                                <PlusCircle size={16} />
                                <span>{t('financePage.recordPayment', { defaultValue: 'Record Payment' })}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* 4. Payment Transactions History Table */}
                        <div style={{
                          border: '1px solid var(--border)',
                          borderRadius: '12px',
                          overflow: 'hidden',
                          backgroundColor: 'var(--bg-surface)',
                        }}>
                          <div style={{
                            padding: '0.875rem 1.25rem',
                            borderBottom: '1px solid var(--border)',
                            backgroundColor: 'rgba(111, 174, 217, 0.04)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                              {t('workOrders.paymentTransactions', { defaultValue: 'Payment Transactions' })}
                            </span>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                              {(initialBasePayment > 0 ? 1 : 0) + editPayments.length} {t('common.entries', { defaultValue: 'entries' })}
                            </span>
                          </div>

                          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
                            <thead>
                              <tr style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'var(--bg-overlay, #f8fafc)' }}>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('financePage.paymentDate', { defaultValue: 'Date' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrders.receivedAmount', { defaultValue: 'Amount' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('paymentMethods.method', { defaultValue: 'Method' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('workOrders.notes', { defaultValue: 'Notes' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600 }}>{t('common.status', { defaultValue: 'Status' })}</th>
                                <th style={{ padding: '0.75rem 1rem', color: 'var(--text-muted)', fontWeight: 600, textAlign: 'center' }}>{t('common.actions', { defaultValue: 'Action' })}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {/* Initial Payment Row (if any base paid existed) */}
                              {initialBasePayment > 0 && (
                                <tr style={{ borderBottom: editPayments.length > 0 ? '1px solid var(--border)' : 'none' }}>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
                                    {appFormatDateTime(editingWO.createdAt)}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {formatCurrency(initialBasePayment)}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '2px 8px',
                                      borderRadius: '4px',
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      backgroundColor: 'var(--bg-overlay, #f1f5f9)',
                                      color: 'var(--text-secondary)',
                                    }}>
                                      {t('workOrders.initialDeposit', { defaultValue: 'Initial Deposit' })}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                                    {t('workOrders.initialPaymentRegistered', { defaultValue: 'Initial payment registered' })}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '2px 8px',
                                      borderRadius: '100px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      color: 'var(--success, #10B981)',
                                      backgroundColor: 'var(--success-bg, rgba(16, 185, 129, 0.08))',
                                    }}>
                                      {t('financePage.settled', { defaultValue: 'Settled' })}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                                    -
                                  </td>
                                </tr>
                              )}

                              {/* Dynamic installments rows */}
                              {editPayments.map((payment, pidx) => (
                                <tr key={payment.id || pidx} style={{
                                  borderBottom: pidx < editPayments.length - 1 ? '1px solid var(--border)' : 'none',
                                }}>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
                                    {appFormatDateTime(payment.date)}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                    {formatCurrency(payment.amount)}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '2px 8px',
                                      borderRadius: '4px',
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      backgroundColor: 'rgba(59, 130, 246, 0.08)',
                                      color: 'var(--accent-primary, #3B82F6)',
                                    }}>
                                      {payment.paymentMethod || t('paymentMethods.defaultCash', { defaultValue: 'Cash' })}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', color: 'var(--text-primary)', fontWeight: 500 }}>
                                    {payment.notes || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('workOrders.noSpecifications', { defaultValue: 'None' })}</span>}
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      padding: '2px 8px',
                                      borderRadius: '100px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      color: 'var(--success, #10B981)',
                                      backgroundColor: 'var(--success-bg, rgba(16, 185, 129, 0.08))',
                                    }}>
                                      {t('financePage.settled', { defaultValue: 'Settled' })}
                                    </span>
                                  </td>
                                  <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                                    <button
                                      type="button"
                                      className="btn btn--ghost btn--sm"
                                      style={{ color: '#EF4444', padding: '4px' }}
                                      onClick={() => handleRemoveEditPayment(pidx)}
                                      title={t('common.delete', { defaultValue: 'Delete' })}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </td>
                                </tr>
                              ))}

                              {initialBasePayment === 0 && editPayments.length === 0 && (
                                <tr>
                                  <td colSpan={6} style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                                    {t('financePage.noPaymentsYet', { defaultValue: 'No payments have been recorded yet.' })}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    );
                  })()}
                </div>
              ) : (
                /* Tab 2: Process Steps Assignment */
                <div className="wo-process-section" style={{ margin: 0, border: 'none', background: 'transparent', padding: 0 }}>
                  {(() => {
                    const hasStartedSteps = processList.some((p) => p.status && p.status !== 'NOT_STARTED');
                    return (
                      <>
                        {hasStartedSteps && (
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem',
                            padding: '0.75rem 1rem',
                            borderRadius: '8px',
                            backgroundColor: 'rgba(59, 130, 246, 0.08)',
                            border: '1px solid rgba(59, 130, 246, 0.2)',
                            fontSize: '0.8125rem',
                            color: 'var(--accent-primary, #3B82F6)',
                            marginBottom: '1rem'
                          }}>
                            <Lock size={15} />
                            <span><strong>{t('workOrders.workflowStepsLockedTitle', { defaultValue: 'Workflow Steps Locked:' })}</strong> {t('workOrders.workflowStepsLockedDesc', { defaultValue: 'Some steps have already started. You cannot modify, reorder, or delete started steps, but you can still manage, reorder, delete, or assign unstarted steps, and add new ones.' })}</span>
                          </div>
                        )}
                        <div className="wo-process-section__header" style={{ marginBottom: '1rem' }}>
                          <h3 className="wo-process-section__title">
                            {t('workOrders.processStepsAssignment', { defaultValue: 'Process Steps Assignment' })}
                            {processList.length > 0 && (
                              <span className="wo-process-section__count">{processList.length}</span>
                            )}
                          </h3>
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => {
                                setShowAddProcess(true);
                                setNewProcessId('');
                                setNewProcessName('');
                                setNewProcessTechnicianId('');
                              }}
                              disabled={saving || showAddProcess}
                            >
                              <PlusCircle size={14} />
                              <span>{t('workOrders.addProcess', { defaultValue: 'Add Process' })}</span>
                            </button>
                          </div>
                        </div>

                        {/* Rework Flow Guidance Banner (Shown only when opened from verification rework outcome) */}
                        {isReworkFlow && (
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            padding: '0.625rem 0.875rem',
                            backgroundColor: 'rgba(239, 68, 68, 0.08)',
                            border: '1px solid rgba(239, 68, 68, 0.2)',
                            borderRadius: '8px',
                            color: '#DC2626',
                            fontSize: '0.8125rem',
                            fontWeight: 600,
                            marginBottom: '1rem',
                          }}>
                            <AlertCircle size={16} />
                            <span>{t('workOrders.reworkFlowBanner', { defaultValue: 'Verification ended in Rework. Select the completed process steps to mark for rework.' })}</span>
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {formErrors.processes && (
                    <span className="form-error" style={{ marginBottom: '0.75rem', display: 'block' }}>
                      <AlertCircle size={12} /> {formErrors.processes}
                    </span>
                  )}

                  {processList.length === 0 && !showAddProcess ? (
                    <div className="wo-process-empty" style={{ border: '1px dashed var(--border)', borderRadius: '8px' }}>
                      <FileText size={24} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
                      <span>{t('workOrders.noProcessesLoaded', { defaultValue: 'No processes loaded yet. Choose prosthesis type in details or add processes.' })}</span>
                    </div>
                  ) : (
                    <div className="wo-process-list">
                      {processList.map((proc, idx) => {
                        const isStepStarted = proc.status && proc.status !== 'NOT_STARTED';
                        const isStepNotStarted = !proc.status || proc.status === 'NOT_STARTED';
                        const isCurrent = idx === currentProcessIdx;
                        const canMoveUp = idx > 0 && !isStepStarted && !(processList[idx - 1].status && processList[idx - 1].status !== 'NOT_STARTED');
                        const canMoveDown = idx < processList.length - 1 && !isStepStarted && !(processList[idx + 1].status && processList[idx + 1].status !== 'NOT_STARTED');
                        const canRemove = !isStepStarted;
                        const isExternal =
                          proc.processType === 'EXTERNAL_VERIFICATION' ||
                          (proc.isVerification && !proc.technicianId && proc.processType !== 'INTERNAL_VERIFICATION');
                        const isInternal =
                          proc.processType === 'INTERNAL_VERIFICATION' || (proc.isVerification && !isExternal);

                        return (
                          <div
                            key={proc.tempId}
                            className={`wo-process-item ${isExternal ? 'wo-process-item--external-verification' : isInternal ? 'wo-process-item--internal-verification' : ''} ${isCurrent ? 'wo-process-item--current' : ''}`}
                          >
                            <div className="wo-process-item__order">
                              <span className="wo-process-item__number">{idx + 1}</span>
                            </div>

                            <div className="wo-process-item__name" style={{ flex: '1', minWidth: '120px', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {proc.processName}
                              </span>
                              {isCurrent && (
                                <span
                                  style={{
                                    fontSize: '0.6875rem',
                                    fontWeight: 700,
                                    padding: '2px 8px',
                                    borderRadius: '12px',
                                    backgroundColor: 'rgba(59, 130, 246, 0.12)',
                                    color: 'var(--accent-primary, #3B82F6)',
                                    border: '1px solid rgba(59, 130, 246, 0.25)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    flexShrink: 0,
                                    letterSpacing: '0.02em',
                                  }}
                                >
                                  <span
                                    style={{
                                      width: '6px',
                                      height: '6px',
                                      borderRadius: '50%',
                                      backgroundColor: 'var(--accent-primary, #3B82F6)',
                                      display: 'inline-block',
                                    }}
                                  />
                                  {t('workOrders.currentProcess', { defaultValue: 'Current' })}
                                </span>
                              )}
                              {isInternal && (
                                <span className="wo-process-item__tag" style={{
                                  backgroundColor: '#F5F3FF',
                                  color: '#7C3AED',
                                  border: '1px solid #DDD6FE',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                }}>
                                  <ShieldCheck size={11} />
                                  {t('enums.processType.INTERNAL_VERIFICATION', { defaultValue: 'Internal Verification' })}
                                </span>
                              )}
                              {isExternal && (
                                <span className="wo-process-item__tag" style={{
                                  backgroundColor: '#ECFDF5',
                                  color: '#059669',
                                  border: '1px solid #A7F3D0',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '3px',
                                }}>
                                  <Stethoscope size={11} />
                                  {t('enums.processType.EXTERNAL_VERIFICATION', { defaultValue: 'External Verification' })}
                                </span>
                              )}
                              {isReworkFlow && currentWOStatus !== 'COMPLETED' && (proc.status === 'COMPLETED' || proc.reworkActive || proc.rework) && !proc.isVerification && (
                                <label style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.375rem',
                                  fontSize: '0.75rem',
                                  color: '#EF4444',
                                  cursor: 'pointer',
                                  backgroundColor: 'rgba(239, 68, 68, 0.08)',
                                  padding: '2px 8px',
                                  borderRadius: '4px',
                                  border: '1px solid rgba(239, 68, 68, 0.15)',
                                  marginLeft: 'auto',
                                  fontWeight: 700
                                }}>
                                  <input
                                    type="checkbox"
                                    checked={!!proc.rework}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setProcessesModified(true);
                                      setProcessList((prev) =>
                                        prev.map((p, i) => (i === idx ? {
                                          ...p,
                                          rework: checked,
                                          status: checked ? 'NOT_STARTED' : ((p as any).id ? 'COMPLETED' : p.status),
                                        } : p))
                                      );
                                    }}
                                    style={{
                                      width: '13px',
                                      height: '13px',
                                      cursor: 'pointer',
                                      accentColor: '#EF4444'
                                    }}
                                  />
                                  <span>{t('workOrders.rework', { defaultValue: 'Rework' })}</span>
                                </label>
                              )}
                            </div>

                            {/* Technician Assignment */}
                            <div className="wo-process-item__technician" style={{ width: '200px' }}>
                              {(() => {
                                const isExternal = proc.processType === 'EXTERNAL_VERIFICATION' || (proc.isVerification && !proc.technicianId && proc.processType !== 'INTERNAL_VERIFICATION');
                                const isInternal = proc.processType === 'INTERNAL_VERIFICATION' || (proc.isVerification && !isExternal);

                                if (isExternal) {
                                  return (
                                    <div style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      height: '32px',
                                      fontSize: '0.75rem',
                                      color: 'var(--accent-primary)',
                                      fontWeight: 700,
                                      padding: '0 0.5rem',
                                      backgroundColor: 'var(--bg-muted, #F3F4F6)',
                                      borderRadius: '6px',
                                      border: '1px solid var(--border)'
                                    }}>
                                      {(() => {
                                        const selectedDoc = doctors.find((d) => d.id === form.doctorId);
                                        return selectedDoc ? selectedDoc.name : t('doctors.selectedDoctor', { defaultValue: 'Selected Doctor' });
                                      })()}
                                    </div>
                                  );
                                }

                                return (
                                  <SearchableSelect
                                    id={`select-edit-proc-tech-${proc.tempId}`}
                                    options={(() => {
                                      const map = new Map<string, any>();
                                      [...technicians, ...admins].forEach((u) => { if (u?.id) map.set(u.id, u); });
                                      const list = Array.from(map.values());
                                      let filteredList = isInternal ? (admins.length > 0 ? admins : list) : list;
                                      if (proc.technicianId && !filteredList.some((u) => u.id === proc.technicianId)) {
                                        const foundUser = map.get(proc.technicianId);
                                        if (foundUser) filteredList = [foundUser, ...filteredList];
                                      }
                                      return filteredList.map((u) => {
                                        const isUserAdmin = u.role ? (u.role === 'ADMIN' || u.role === 'OWNER' || u.role === 'SUPER_ADMIN') : admins.some((a) => a.id === u.id);
                                        const userRole = u.role || (isUserAdmin ? 'ADMIN' : 'TECHNICIAN');
                                        return {
                                          value: u.id,
                                          label: `${u.firstName} ${u.lastName}`,
                                          badge: <RoleBadge role={userRole} />,
                                          searchMeta: `${userRole} ${isUserAdmin ? 'admin' : 'technician'}`,
                                        };
                                      });
                                    })()}
                                    value={proc.technicianId}
                                    onChange={(val) => updateProcessTechnician(idx, val)}
                                    disabled={saving || !isStepNotStarted}
                                    style={!isStepNotStarted ? { backgroundColor: 'var(--bg-muted, #F3F4F6)', cursor: 'not-allowed' } : undefined}
                                    placeholder={isInternal ? t('workOrders.selectAdmin', { defaultValue: 'Select admin' }) : t('workOrders.selectTechnician', { defaultValue: 'Select technician' })}
                                  />
                                );
                              })()}
                            </div>

                            {/* Process Status (View-only, non-editable) */}
                            <div
                              className="wo-process-item__status"
                              style={{ width: '150px', display: 'flex', alignItems: 'center' }}
                            >
                              {(() => {
                                const s = proc.status || 'NOT_STARTED';
                                const cfg = PROCESS_STATUS_CONFIG[s] || PROCESS_STATUS_CONFIG.NOT_STARTED;
                                return (
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '0.375rem',
                                      padding: '6px 12px',
                                      borderRadius: '6px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      color: cfg.color,
                                      backgroundColor: cfg.bg,
                                      border: `1px solid ${cfg.border}`,
                                      width: '100%',
                                      justifyContent: 'center',
                                      userSelect: 'none',
                                    }}
                                  >
                                    {cfg.icon}
                                    <span>{t(`enums.processStatus.${s}`, { defaultValue: cfg.label })}</span>
                                  </span>
                                );
                              })()}
                            </div>

                            <div className="wo-process-item__actions">
                              <button
                                type="button"
                                className="wo-process-item__btn"
                                onClick={() => moveProcess(idx, 'up')}
                                disabled={saving || !canMoveUp}
                                title="Move up"
                              >
                                <ChevronUp size={14} />
                              </button>
                              <button
                                type="button"
                                className="wo-process-item__btn"
                                onClick={() => moveProcess(idx, 'down')}
                                disabled={saving || !canMoveDown}
                                title="Move down"
                              >
                                <ChevronDown size={14} />
                              </button>
                              <button
                                type="button"
                                className="wo-process-item__btn wo-process-item__btn--danger"
                                onClick={() => removeProcess(idx)}
                                disabled={saving || !canRemove}
                                title="Remove"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Inline Add Process Form */}
                  {showAddProcess && (
                    <div className="wo-process-add" style={{ padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '6px', background: 'var(--bg-muted, #F3F4F6)' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', width: '100%', flexWrap: 'wrap', alignItems: 'center' }}>
                        <div style={{ flex: 1, minWidth: '220px' }}>
                          <SearchableSelect
                            id="select-edit-add-process-master"
                            options={availableProcesses.map((p) => {
                              let typeLabel = '';
                              if (p.type === 'INTERNAL_VERIFICATION') {
                                typeLabel = ` [${t('enums.processType.INTERNAL_VERIFICATION', { defaultValue: 'Internal Verification' })}]`;
                              } else if (p.type === 'EXTERNAL_VERIFICATION') {
                                typeLabel = ` [${t('enums.processType.EXTERNAL_VERIFICATION', { defaultValue: 'External Verification' })}]`;
                              } else if (p.processArea) {
                                typeLabel = ` (${p.processArea})`;
                              }
                              return {
                                value: p.id,
                                label: `${p.name}${typeLabel}`,
                              };
                            })}
                            value={newProcessId}
                            onChange={handleAvailableProcessChange}
                            disabled={saving}
                            placeholder={t('workOrders.selectProcess', { defaultValue: 'Select process...' })}
                          />
                        </div>
                        <div style={{ flex: 1, minWidth: '180px' }}>
                          {(() => {
                            const selectedProc = availableProcesses.find((p) => p.id === newProcessId);
                            const isExternal = selectedProc ? (selectedProc.type === 'EXTERNAL_VERIFICATION' || selectedProc.name.toLowerCase().includes('external')) : false;
                            const isInternal = selectedProc ? (selectedProc.type === 'INTERNAL_VERIFICATION' || selectedProc.name.toLowerCase().includes('verification')) : false;

                            if (isExternal) {
                              const selectedDoc = doctors.find((d) => d.id === form.doctorId);
                              return (
                                <div style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  height: '38px',
                                  fontSize: '0.8125rem',
                                  color: 'var(--accent-primary)',
                                  fontWeight: 700,
                                  padding: '0 0.75rem',
                                  backgroundColor: 'var(--bg-muted, #F3F4F6)',
                                  borderRadius: '6px',
                                  border: '1px solid var(--border)'
                                }}>
                                  {selectedDoc ? selectedDoc.name : t('doctors.selectedDoctor', { defaultValue: 'Selected Doctor' })}
                                </div>
                              );
                            }

                            const map = new Map<string, any>();
                            [...technicians, ...admins].forEach((u) => { if (u?.id) map.set(u.id, u); });
                            const list = Array.from(map.values());
                            const filteredList = isInternal ? (admins.length > 0 ? admins : list) : list;

                            return (
                              <SearchableSelect
                                id="select-edit-add-process-tech"
                                options={filteredList.map((u) => {
                                  const isUserAdmin = u.role ? (u.role === 'ADMIN' || u.role === 'OWNER' || u.role === 'SUPER_ADMIN') : admins.some((a) => a.id === u.id);
                                  const userRole = u.role || (isUserAdmin ? 'ADMIN' : 'TECHNICIAN');
                                  return {
                                    value: u.id,
                                    label: `${u.firstName} ${u.lastName}`,
                                    badge: <RoleBadge role={userRole} />,
                                    searchMeta: `${userRole} ${isUserAdmin ? 'admin' : 'technician'}`,
                                  };
                                })}
                                value={newProcessTechnicianId}
                                onChange={setNewProcessTechnicianId}
                                disabled={saving}
                                placeholder={isInternal ? t('workOrders.selectAdmin', { defaultValue: 'Select admin' }) : t('workOrders.selectTechnician', { defaultValue: 'Select technician' })}
                              />
                            );
                          })()}
                        </div>
                        <button type="button" className="btn btn--primary btn--sm" onClick={handleAddProcess}>
                          {t('common.add')}
                        </button>
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setShowAddProcess(false); setNewProcessId(''); setNewProcessName(''); setNewProcessTechnicianId(''); }}>
                          {t('common.cancel')}
                        </button>
                      </div>
                    </div>
                  )}



                </div>
              )}
            </div>

            {/* Footer Buttons available in all tabs */}
            <div className="modal__footer" style={{ borderTop: '1px solid var(--border)', padding: '1rem 1.75rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={handleCloseEditModal}
                disabled={saving}
              >
                {t('common.cancel')}
              </button>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  id="btn-wo-edit-save"
                  type="button"
                  className={editingWO.status === 'CREATED' ? 'btn btn--outline' : 'btn btn--primary'}
                  onClick={() => handleEditSubmit(false)}
                  disabled={saving}
                >
                  {saving ? (
                    <><Loader2 size={16} className="spinner" /><span>{t('common.saving', { defaultValue: 'Saving...' })}</span></>
                  ) : (
                    <span>{t('common.save')}</span>
                  )}
                </button>
                {editingWO.status === 'CREATED' && (
                  <button
                    id="btn-wo-edit-save-assign"
                    type="button"
                    className="btn btn--primary"
                    onClick={() => handleEditSubmit(true)}
                    disabled={saving}
                  >
                    {saving ? (
                      <><Loader2 size={16} className="spinner" /><span>{t('common.saving', { defaultValue: 'Saving...' })}</span></>
                    ) : (
                      <span>{t('workOrders.saveAndAssign', { defaultValue: 'Save & Assign' })}</span>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Visual Confirmation Dialog for Assignment */}
      {showConfirmPopup && (
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setShowConfirmPopup(false)}>
          <div className="modal" style={{ maxWidth: '480px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border)' }}>
              <div>
                <h2 className="modal__title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--accent-primary, #3B82F6)' }}>
                  <ShieldCheck size={20} />
                  <span>{t('workOrders.confirmAssignmentTitle', { defaultValue: 'Confirm Assignment' })}</span>
                </h2>
                <p className="modal__subtitle">{t('workOrders.confirmAssignmentSubtitle', { defaultValue: 'Activate workflow and lock structure' })}</p>
              </div>
              <button
                className="modal__close"
                onClick={() => setShowConfirmPopup(false)}
                aria-label={t('common.close')}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1.5rem' }}>
              <p style={{ margin: '0 0 1rem 0', fontSize: '0.875rem', lineHeight: '1.5', color: 'var(--text-primary)' }}>
                {t('workOrders.confirmAssignmentBody', { defaultValue: 'Are you sure you want to assign these processes and activate this Work Order?' })}
              </p>
              <div style={{
                padding: '0.75rem 1rem',
                borderRadius: '8px',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.2)',
                fontSize: '0.75rem',
                color: '#D97706',
                lineHeight: '1.4'
              }}>
                <strong>{t('common.warning', { defaultValue: 'Warning' })}:</strong> {t('workOrders.confirmAssignmentWarning', { defaultValue: 'Activating this Work Order locks the process sequence structure. You will not be able to add, delete, or reorder steps afterwards. The first technician in the sequence will receive an instant notification.' })}
              </div>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.5rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setShowConfirmPopup(false)}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={async () => {
                  setShowConfirmPopup(false);
                  if (pendingAction === 'CREATE_ASSIGN') {
                    await handleSubmit('createAndAssign', true);
                  } else if (pendingAction === 'EDIT_ASSIGN') {
                    await handleEditSubmit(true, true);
                  }
                  setPendingAction(null);
                }}
              >
                {t('workOrders.confirmAndActivate', { defaultValue: 'Confirm & Activate' })}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Pay Confirmation Modal */}
      {quickPayWO && (
        <div className="modal-overlay" onClick={() => !quickPaying && setQuickPayWO(null)}>
          <div className="modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  backgroundColor: 'var(--success-bg, rgba(16, 185, 129, 0.1))',
                  color: 'var(--success, #10B981)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <CreditCard size={18} />
                </div>
                <h3 className="modal__title" style={{ fontSize: '1.125rem' }}>
                  {t('workOrders.markAsPaidTitle', { defaultValue: 'Mark Work Order as Paid' })}
                </h3>
              </div>
              <button
                type="button"
                className="modal__close"
                onClick={() => !quickPaying && setQuickPayWO(null)}
                disabled={quickPaying}
                aria-label={t('common.close', { defaultValue: 'Close' })}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {t('workOrders.markAsPaidConfirm', {
                  folioNumber: quickPayWO.folioNumber,
                  amount: formatCurrency((quickPayWO.totalQuote || 0) - (quickPayWO.initialPayment || 0)),
                  defaultValue: `Are you sure you want to mark work order ${quickPayWO.folioNumber} as fully paid? This will register a payment of ${formatCurrency((quickPayWO.totalQuote || 0) - (quickPayWO.initialPayment || 0))} and settle the balance.`,
                })}
              </p>

              <div style={{
                backgroundColor: 'var(--bg-overlay, rgba(148, 163, 184, 0.06))',
                border: '1px solid var(--border)',
                borderRadius: '8px',
                padding: '0.875rem 1rem',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '0.625rem',
                fontSize: '0.8125rem',
              }}>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('workOrders.patient')}</div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{quickPayWO.patient || '—'}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('workOrders.doctor')}</div>
                  <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{quickPayWO.doctor?.name || '—'}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('finance.quoted')}</div>
                  <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{formatCurrency(quickPayWO.totalQuote || 0)}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('workOrders.pending')}</div>
                  <div style={{ fontWeight: 700, color: 'var(--danger)' }}>
                    {formatCurrency((quickPayWO.totalQuote || 0) - (quickPayWO.initialPayment || 0))}
                  </div>
                </div>
              </div>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.5rem', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border)' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setQuickPayWO(null)}
                disabled={quickPaying}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                style={{ backgroundColor: 'var(--success, #10B981)', borderColor: 'var(--success, #10B981)' }}
                onClick={handleQuickPayConfirm}
                disabled={quickPaying}
              >
                {quickPaying ? (
                  <><Loader2 size={16} className="spinner" /><span>{t('common.saving')}</span></>
                ) : (
                  <><Check size={16} /><span>{t('workOrders.markAsPaid')}</span></>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable QR Modal */}
      <QRLabelModal
        isOpen={showQrModal}
        onClose={() => {
          setShowQrModal(false);
          setQrWO(null);
        }}
        workOrder={qrWO}
      />
    </div>
  );
}