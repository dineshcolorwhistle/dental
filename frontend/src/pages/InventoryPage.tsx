import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Search,
  X,
  AlertCircle,
  Loader2,
  Trash2,
  Edit2,
  Package,
  Layers,
  XCircle,
  Eye,
  PackagePlus,
  Info,
  History,
  Clock,
  User as UserIcon,
  RotateCcw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useAuth } from '../context';
import { useAppDate } from '../hooks';
import {
  inventoryService,
  branchService,
  type InventoryItem,
  type InventoryCategory,
  type BranchListItem,
  type InventoryAuditLog,
  type InventoryAuditLogChange,
} from '../services';
import { Pagination, DateRangePicker, SearchableSelect } from '../components';

const PAGE_SIZE = 10;
type ActiveTab = 'ITEMS' | 'CATEGORIES' | 'AUDIT_LOG';

export const computeInventoryStatus = (
  currentQuantity: number,
  minQuantity: number,
  status?: string,
): string => {
  if (status === 'DISCONTINUED') {
    return 'DISCONTINUED';
  }
  if (currentQuantity <= 0) {
    return 'OUT_OF_STOCK';
  }
  if (currentQuantity <= minQuantity) {
    return 'LOW_STOCK';
  }
  return 'IN_STOCK';
};

export function InventoryPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { formatDateTime, formatDate: appFormatDate, formatCurrency } = useAppDate();
  const isAdmin = user?.role === 'ADMIN';
  const isOwner = user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN';
  const canEdit = isAdmin || isOwner;
  const canCreate = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const canDelete = isOwner;

  // State
  const [activeTab, setActiveTab] = useState<ActiveTab>('ITEMS');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [branches, setBranches] = useState<BranchListItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('ALL');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(0);

  // Category Filters
  const [categorySearchQuery, setCategorySearchQuery] = useState('');
  const [selectedCategoryStatusFilter, setSelectedCategoryStatusFilter] = useState('ALL');
  const [selectedCategoryProductTypeFilter, setSelectedCategoryProductTypeFilter] = useState('ALL');
  const [categoryCurrentPage, setCategoryCurrentPage] = useState(0);

  // Audit Log State
  const [auditLogs, setAuditLogs] = useState<InventoryAuditLog[]>([]);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [auditItemFilter, setAuditItemFilter] = useState('ALL');
  const [auditDatePreset, setAuditDatePreset] = useState('allTime');
  const [auditStartDate, setAuditStartDate] = useState('');
  const [auditEndDate, setAuditEndDate] = useState('');
  const [selectedAuditLog, setSelectedAuditLog] = useState<InventoryAuditLog | null>(null);
  const [showDiffModal, setShowDiffModal] = useState(false);

  // In-modal item audit logs
  const [viewModalTab, setViewModalTab] = useState<'OVERVIEW' | 'HISTORY'>('OVERVIEW');
  const [itemAuditLogs, setItemAuditLogs] = useState<InventoryAuditLog[]>([]);
  const [itemAuditLogsLoading, setItemAuditLogsLoading] = useState(false);

  // Modals
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<InventoryItem | null>(null);
  const [showViewItemModal, setShowViewItemModal] = useState(false);
  const [viewingItem, setViewingItem] = useState<InventoryItem | null>(null);
  const [showIncreaseModal, setShowIncreaseModal] = useState(false);
  const [stockItem, setStockItem] = useState<InventoryItem | null>(null);
  const [quantityToAdd, setQuantityToAdd] = useState<number | ''>(1);
  const [increasingStock, setIncreasingStock] = useState(false);

  // Category Form
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<InventoryCategory | null>(null);
  const [categorySaving, setCategorySaving] = useState(false);
  const [showCategoryDeleteModal, setShowCategoryDeleteModal] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<InventoryCategory | null>(null);
  const [showCategoryInUseModal, setShowCategoryInUseModal] = useState(false);
  const [categoryForm, setCategoryForm] = useState({
    name: '',
    description: '',
    status: 'active',
    productType: 'for_use',
  });

  // Item Form
  const [savingItem, setSavingItem] = useState(false);
  const [itemForm, setItemForm] = useState({
    name: '',
    sku: '',
    categoryId: '',
    status: 'IN_STOCK',
    currentQuantity: 0,
    minQuantity: 5,
    unitPrice: 0,
    brand: '',
    supplier: '',
    expiryDate: '',
    description: '',
    branchId: '',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Fetch all initial data
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const branchScope = isAdmin ? user?.branchId || undefined : undefined;

      const [itemsData, categoriesData, branchesData] = await Promise.all([
        inventoryService.getAllItems({ branchId: branchScope }),
        inventoryService.getCategories(),
        isAdmin ? Promise.resolve([]) : branchService.getAll(),
      ]);

      setItems(itemsData);
      setCategories(categoriesData);
      setBranches(branchesData.filter((b) => b.isActive));
    } catch (err) {
      toast.error(t('common.failedLoadReference'));
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user?.branchId, t]);

  useEffect(() => {
    setCurrentPage(0);
  }, [searchQuery, selectedBranchFilter, selectedCategoryFilter, selectedStatusFilter]);

  useEffect(() => {
    setCategoryCurrentPage(0);
  }, [categorySearchQuery, selectedCategoryStatusFilter, selectedCategoryProductTypeFilter]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // SKU Auto Generator
  const generateSku = () => {
    const today = new Date();
    const yyyymmdd = today.getFullYear().toString() +
      (today.getMonth() + 1).toString().padStart(2, '0') +
      today.getDate().toString().padStart(2, '0');
    const random = Math.floor(1000 + Math.random() * 9000);
    return `INV-${yyyymmdd}-${random}`;
  };

  // Open item form modal
  const handleOpenCreateModal = () => {
    setEditingItem(null);
    setItemForm({
      name: '',
      sku: generateSku(),
      categoryId: categories[0]?.id || '',
      status: computeInventoryStatus(0, 5),
      currentQuantity: 0,
      minQuantity: 5,
      unitPrice: 0,
      brand: '',
      supplier: '',
      expiryDate: '',
      description: '',
      branchId: isAdmin ? user?.branchId || '' : '',
    });
    setFormErrors({});
    setShowItemModal(true);
  };

  const handleOpenEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    const effStatus = computeInventoryStatus(item.currentQuantity, item.minQuantity, item.status);
    setItemForm({
      name: item.name,
      sku: item.sku,
      categoryId: item.categoryId,
      status: item.status === 'DISCONTINUED' ? 'DISCONTINUED' : effStatus,
      currentQuantity: item.currentQuantity,
      minQuantity: item.minQuantity,
      unitPrice: item.unitPrice,
      brand: item.brand || '',
      supplier: item.supplier || '',
      expiryDate: item.expiryDate ? new Date(item.expiryDate).toISOString().split('T')[0] : '',
      description: item.description || '',
      branchId: item.branchId || '',
    });
    setFormErrors({});
    setShowItemModal(true);
  };

  // Form input handlers
  const handleInputChange = (field: string, value: any) => {
    setItemForm((prev) => {
      const updated = {
        ...prev,
        [field]: value,
      };
      if (field === 'currentQuantity' || field === 'minQuantity') {
        if (updated.status !== 'DISCONTINUED') {
          const qty = field === 'currentQuantity' ? Number(value) : Number(updated.currentQuantity);
          const min = field === 'minQuantity' ? Number(value) : Number(updated.minQuantity);
          updated.status = computeInventoryStatus(qty, min, updated.status);
        }
      }
      return updated;
    });
  };

  // Validation
  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!itemForm.name.trim()) errors.name = t('validation.fieldRequired');
    if (!itemForm.sku.trim()) errors.sku = t('validation.fieldRequired');
    if (!itemForm.categoryId) errors.categoryId = t('validation.fieldRequired');
    if (itemForm.currentQuantity < 0) errors.currentQuantity = t('validation.invalidNumber');
    if (itemForm.minQuantity < 0) errors.minQuantity = t('validation.invalidNumber');
    if (itemForm.unitPrice < 0) errors.unitPrice = t('validation.invalidNumber');

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Save Item (Create/Update)
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    try {
      setSavingItem(true);
      const finalStatus = itemForm.status === 'DISCONTINUED'
        ? 'DISCONTINUED'
        : computeInventoryStatus(
            Number(itemForm.currentQuantity),
            Number(itemForm.minQuantity),
            itemForm.status,
          );

      const payload = {
        name: itemForm.name,
        sku: itemForm.sku,
        categoryId: itemForm.categoryId,
        status: finalStatus,
        currentQuantity: Number(itemForm.currentQuantity),
        minQuantity: Number(itemForm.minQuantity),
        unitPrice: Number(itemForm.unitPrice),
        brand: itemForm.brand || undefined,
        supplier: itemForm.supplier || undefined,
        expiryDate: itemForm.expiryDate ? new Date(itemForm.expiryDate).toISOString() : undefined,
        description: itemForm.description || undefined,
        branchId: itemForm.branchId || undefined,
      };

      if (editingItem) {
        await inventoryService.updateItem(editingItem.id, payload);
        toast.success(t('inventory.messages.updateSuccess'));
      } else {
        await inventoryService.createItem(payload);
        toast.success(t('inventory.messages.createSuccess'));
      }

      setShowItemModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.failedLoadReference'));
    } finally {
      setSavingItem(false);
    }
  };

  // Delete Item
  const handleOpenDeleteModal = (item: InventoryItem) => {
    setItemToDelete(item);
    setShowDeleteModal(true);
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    try {
      await inventoryService.deleteItem(itemToDelete.id);
      toast.success(t('inventory.messages.deleteSuccess'));
      setShowDeleteModal(false);
      setItemToDelete(null);
      fetchData();
    } catch (err) {
      toast.error(t('common.failedLoadReference'));
    }
  };

  // Create Category
  const handleOpenCategoryCreateModal = () => {
    setEditingCategory(null);
    setCategoryForm({
      name: '',
      description: '',
      status: 'active',
      productType: 'for_use',
    });
    setShowCategoryModal(true);
  };

  // Edit Category
  const handleOpenCategoryEditModal = (category: InventoryCategory) => {
    setEditingCategory(category);
    setCategoryForm({
      name: category.name,
      description: category.description || '',
      status: category.status,
      productType: category.productType,
    });
    setShowCategoryModal(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) return;

    try {
      setCategorySaving(true);
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || undefined,
        status: categoryForm.status,
        productType: categoryForm.productType,
      };

      if (editingCategory) {
        await inventoryService.updateCategory(editingCategory.id, payload);
        toast.success(t('inventory.messages.categoryUpdateSuccess', { defaultValue: 'Category updated successfully!' }));
      } else {
        await inventoryService.createCategory(payload);
        toast.success(t('inventory.messages.categoryCreateSuccess'));
      }

      setShowCategoryModal(false);
      setEditingCategory(null);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.failedLoadReference'));
    } finally {
      setCategorySaving(false);
    }
  };

  // Delete Category
  const handleOpenCategoryDeleteModal = (category: InventoryCategory) => {
    // Check if category is assigned to any inventory items
    const isAssigned = items.some((item) => item.categoryId === category.id);
    if (isAssigned) {
      setShowCategoryInUseModal(true);
      return;
    }
    setCategoryToDelete(category);
    setShowCategoryDeleteModal(true);
  };

  const handleConfirmCategoryDelete = async () => {
    if (!categoryToDelete) return;
    try {
      await inventoryService.deleteCategory(categoryToDelete.id);
      toast.success(t('inventory.messages.categoryDeleteSuccess'));
      setShowCategoryDeleteModal(false);
      setCategoryToDelete(null);
      fetchData();
    } catch (err) {
      setShowCategoryInUseModal(true);
    }
  };

  // Metrics
  const metrics = useMemo(() => {
    const total = items.length;
    const low = items.filter((item) => {
      const eff = computeInventoryStatus(item.currentQuantity, item.minQuantity, item.status);
      return eff === 'LOW_STOCK';
    }).length;
    const out = items.filter((item) => {
      const eff = computeInventoryStatus(item.currentQuantity, item.minQuantity, item.status);
      return eff === 'OUT_OF_STOCK';
    }).length;

    return { total, low, out };
  }, [items]);

  // Filtered Inventory List (Discontinued items moved to bottom)
  const filteredItems = useMemo(() => {
    const list = items.filter((item) => {
      const eff = computeInventoryStatus(item.currentQuantity, item.minQuantity, item.status);
      // Branch filter (owners only)
      if (!isAdmin && selectedBranchFilter !== 'ALL' && item.branchId !== selectedBranchFilter) return false;
      // Category filter
      if (selectedCategoryFilter !== 'ALL' && item.categoryId !== selectedCategoryFilter) return false;
      // Status filter
      if (selectedStatusFilter !== 'ALL' && eff !== selectedStatusFilter) return false;

      // Search query
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        return (
          item.name.toLowerCase().includes(query) ||
          item.sku.toLowerCase().includes(query) ||
          (item.brand && item.brand.toLowerCase().includes(query)) ||
          (item.supplier && item.supplier.toLowerCase().includes(query)) ||
          (item.category?.name && item.category.name.toLowerCase().includes(query))
        );
      }

      return true;
    });

    return list.sort((a, b) => {
      const isDiscontinuedA = a.status === 'DISCONTINUED';
      const isDiscontinuedB = b.status === 'DISCONTINUED';

      if (isDiscontinuedA && !isDiscontinuedB) return 1;
      if (!isDiscontinuedA && isDiscontinuedB) return -1;

      return 0;
    });
  }, [items, selectedBranchFilter, selectedCategoryFilter, selectedStatusFilter, searchQuery, isAdmin]);

  // Paginated Inventory List
  const paginatedItems = useMemo(() => {
    const startIndex = currentPage * PAGE_SIZE;
    return filteredItems.slice(startIndex, startIndex + PAGE_SIZE);
  }, [filteredItems, currentPage]);

  // Filtered Categories List
  const filteredCategories = useMemo(() => {
    return categories.filter((cat) => {
      // Status filter
      if (selectedCategoryStatusFilter !== 'ALL' && cat.status !== selectedCategoryStatusFilter) return false;
      // Product Type filter
      if (selectedCategoryProductTypeFilter !== 'ALL' && cat.productType !== selectedCategoryProductTypeFilter) return false;

      // Search query
      if (categorySearchQuery) {
        const query = categorySearchQuery.toLowerCase();
        return (
          cat.name.toLowerCase().includes(query) ||
          (cat.description && cat.description.toLowerCase().includes(query))
        );
      }

      return true;
    });
  }, [categories, selectedCategoryStatusFilter, selectedCategoryProductTypeFilter, categorySearchQuery]);

  const paginatedCategories = useMemo(() => {
    const start = categoryCurrentPage * PAGE_SIZE;
    return filteredCategories.slice(start, start + PAGE_SIZE);
  }, [filteredCategories, categoryCurrentPage]);

  // Format Price
  const formatPrice = (price: number) => {
    return formatCurrency(price);
  };

  // Format Date
  const formatDate = (dateString: string | null) => {
    if (!dateString) return '-';
    return appFormatDate(dateString, { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const fetchAuditLogs = useCallback(async () => {
    try {
      setAuditLogsLoading(true);
      const res = await inventoryService.getAuditLogs({
        itemId: auditItemFilter !== 'ALL' ? auditItemFilter : undefined,
        action: auditActionFilter !== 'ALL' ? auditActionFilter : undefined,
        startDate: auditDatePreset === 'allTime' ? undefined : auditStartDate || undefined,
        endDate: auditDatePreset === 'allTime' ? undefined : auditEndDate || undefined,
        search: auditSearchQuery.trim() || undefined,
        page: auditPage,
        limit: PAGE_SIZE,
      });
      setAuditLogs(res.data);
      setAuditTotal(res.total);
    } catch {
      toast.error(t('common.failedLoadReference'));
    } finally {
      setAuditLogsLoading(false);
    }
  }, [auditItemFilter, auditActionFilter, auditDatePreset, auditStartDate, auditEndDate, auditSearchQuery, auditPage, t]);

  useEffect(() => {
    if (activeTab === 'AUDIT_LOG') {
      fetchAuditLogs();
    }
  }, [activeTab, fetchAuditLogs]);

  const fetchItemAuditLogs = async (itemId: string) => {
    try {
      setItemAuditLogsLoading(true);
      const res = await inventoryService.getItemAuditLogs(itemId, { limit: 15 });
      setItemAuditLogs(res.data);
    } catch {
      setItemAuditLogs([]);
    } finally {
      setItemAuditLogsLoading(false);
    }
  };

  const handleOpenViewModal = (item: InventoryItem) => {
    setViewingItem(item);
    setViewModalTab('OVERVIEW');
    setShowViewItemModal(true);
    fetchItemAuditLogs(item.id);
  };

  const handleOpenIncreaseModal = (item: InventoryItem) => {
    setStockItem(item);
    setQuantityToAdd(1);
    setShowIncreaseModal(true);
  };

  const handleConfirmIncreaseStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockItem) return;
    const addVal = typeof quantityToAdd === 'number' ? quantityToAdd : Number(quantityToAdd);
    if (!addVal || addVal <= 0) {
      toast.error(t('validation.invalidNumber', { defaultValue: 'Please enter a valid positive number' }));
      return;
    }

    try {
      setIncreasingStock(true);
      await inventoryService.increaseStock(stockItem.id, addVal);
      toast.success(t('inventory.messages.increaseSuccess'));
      setShowIncreaseModal(false);
      setStockItem(null);
      if (viewingItem && viewingItem.id === stockItem.id) {
        const updated = await inventoryService.getItemById(stockItem.id);
        setViewingItem(updated);
        fetchItemAuditLogs(stockItem.id);
      }
      fetchData();
      if (activeTab === 'AUDIT_LOG') {
        fetchAuditLogs();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.errorOccurred'));
    } finally {
      setIncreasingStock(false);
    }
  };

  return (
    <div className="admins-page animate-fade-in">
      {/* Page Header */}
      <div className="page-header">
        <div className="page-header__left">
          <h1 className="page-header__title">{t('inventory.title')}</h1>
          <p className="page-header__subtitle">{t('inventory.description')}</p>
        </div>

        {canCreate && activeTab === 'ITEMS' && (
          <button
            type="button"
            className="btn btn--primary"
            onClick={handleOpenCreateModal}
          >
            <Plus size={18} />
            <span>{t('inventory.buttons.addItem')}</span>
          </button>
        )}

        {canCreate && activeTab === 'CATEGORIES' && (
          <button
            type="button"
            className="btn btn--primary"
            onClick={handleOpenCategoryCreateModal}
          >
            <Plus size={18} />
            <span>{t('inventory.buttons.addCategory')}</span>
          </button>
        )}
      </div>

      {/* Main Navigation Tabs */}
      <div className="ui-tabs-track" role="tablist" style={{ marginBottom: '0.25rem', alignSelf: 'flex-start' }}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ITEMS'}
          className={`ui-tab-btn ${activeTab === 'ITEMS' ? 'ui-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('ITEMS')}
        >
          <Package size={15} style={{ color: activeTab === 'ITEMS' ? 'var(--primary-text)' : 'currentColor' }} />
          <span>{t('inventory.tabs.items')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'CATEGORIES'}
          className={`ui-tab-btn ${activeTab === 'CATEGORIES' ? 'ui-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('CATEGORIES')}
        >
          <Layers size={15} style={{ color: activeTab === 'CATEGORIES' ? 'var(--primary-text)' : 'currentColor' }} />
          <span>{t('inventory.tabs.categories')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'AUDIT_LOG'}
          className={`ui-tab-btn ${activeTab === 'AUDIT_LOG' ? 'ui-tab-btn--active' : ''}`}
          onClick={() => {
            setActiveTab('AUDIT_LOG');
            setAuditPage(0);
          }}
        >
          <History size={15} style={{ color: activeTab === 'AUDIT_LOG' ? 'var(--primary-text)' : 'currentColor' }} />
          <span>{t('inventory.tabs.auditLog', { defaultValue: 'Audit Log' })}</span>
        </button>
      </div>

      {activeTab === 'ITEMS' && (
        <>
          {/* Stats */}
          <div className="tenants-page__stats">
            <div className="stat-card">
              <div className="stat-card__icon stat-card__icon--primary">
                <Package size={24} />
              </div>
              <div className="stat-card__content">
                <span className="stat-card__value">{metrics.total}</span>
                <span className="stat-card__label">{t('inventory.metrics.totalItems')}</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card__icon stat-card__icon--warning">
                <AlertCircle size={24} style={{ color: 'var(--warning)' }} />
              </div>
              <div className="stat-card__content">
                <span className="stat-card__value">{metrics.low}</span>
                <span className="stat-card__label">{t('inventory.metrics.lowStock')}</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card__icon stat-card__icon--danger">
                <XCircle size={24} style={{ color: 'var(--danger)' }} />
              </div>
              <div className="stat-card__content">
                <span className="stat-card__value">{metrics.out}</span>
                <span className="stat-card__label">{t('inventory.metrics.outOfStock')}</span>
              </div>
            </div>
          </div>

          {/* Filters Toolbar (Aligned with Reference WO Filter Design) */}
          <section className="wo-toolbar-panel">
            <div className="wo-toolbar__top">
              <div className="wo-search-box">
                <Search size={15} className="wo-search-box__icon" />
                <input
                  type="text"
                  className="wo-search-box__input"
                  placeholder={t('common.search')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button type="button" className="wo-search-box__clear" onClick={() => setSearchQuery('')}>
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="wo-toolbar__bottom">
              <div className="wo-filters-row">
                {/* Branch Filter dropdown (Owners only) */}
                {!isAdmin && branches.length > 0 && (
                  <div className="wo-filter-group">
                    <span className="wo-filter-group__label">{t('common.branch')}:</span>
                    <SearchableSelect
                      variant="filter"
                      ariaLabel={t('common.branch')}
                      options={[
                        { value: 'ALL', label: t('common.all') },
                        ...branches.map((b) => ({
                          value: b.id,
                          label: b.name,
                          searchMeta: b.code,
                        })),
                      ]}
                      value={selectedBranchFilter}
                      onChange={setSelectedBranchFilter}
                      placeholder={t('common.all')}
                    />
                  </div>
                )}

                {/* Category Filter */}
                <div className="wo-filter-group">
                  <span className="wo-filter-group__label">{t('inventory.fields.category')}:</span>
                  <SearchableSelect
                    variant="filter"
                    ariaLabel={t('inventory.fields.category')}
                    options={[
                      { value: 'ALL', label: t('common.all') },
                      ...categories.map((cat) => ({
                        value: cat.id,
                        label: cat.name,
                      })),
                    ]}
                    value={selectedCategoryFilter}
                    onChange={setSelectedCategoryFilter}
                    placeholder={t('common.all')}
                  />
                </div>

                {/* Status Filter */}
                <div className="wo-filter-group">
                  <span className="wo-filter-group__label">{t('inventory.fields.status')}:</span>
                  <SearchableSelect
                    variant="filter"
                    ariaLabel={t('inventory.fields.status')}
                    options={[
                      { value: 'ALL', label: t('common.all') },
                      { value: 'IN_STOCK', label: t('enums.inventoryStatus.IN_STOCK') },
                      { value: 'LOW_STOCK', label: t('enums.inventoryStatus.LOW_STOCK') },
                      { value: 'OUT_OF_STOCK', label: t('enums.inventoryStatus.OUT_OF_STOCK') },
                      { value: 'DISCONTINUED', label: t('enums.inventoryStatus.DISCONTINUED') },
                    ]}
                    value={selectedStatusFilter}
                    onChange={setSelectedStatusFilter}
                    placeholder={t('common.all')}
                  />
                </div>

                {(searchQuery || selectedBranchFilter !== 'ALL' || selectedCategoryFilter !== 'ALL' || selectedStatusFilter !== 'ALL') && (
                  <button
                    type="button"
                    className="wo-reset-btn"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedBranchFilter('ALL');
                      setSelectedCategoryFilter('ALL');
                      setSelectedStatusFilter('ALL');
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>{t('common.reset')}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Table */}
          {loading ? (
            <div className="table-loading">
              <Loader2 size={32} className="spinner" />
              <span>{t('common.loading')}</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state__icon">
                <Package size={48} />
              </div>
              <h3 className="empty-state__title">
                {t('inventory.messages.noItems')}
              </h3>
              <p className="empty-state__text">
                {items.length === 0
                  ? t('inventory.description')
                  : t('processesPage.adjustFilters', { defaultValue: 'Try adjusting your search or filter criteria.' })}
              </p>
              {items.length === 0 && canCreate && (
                <button className="btn btn--primary" onClick={handleOpenCreateModal}>
                  <Plus size={18} />
                  <span>{t('inventory.buttons.addItem')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('inventory.fields.name')}</th>
                      <th>{t('inventory.fields.category')}</th>
                      <th>{t('inventory.fields.currentQuantity')}</th>
                      <th>{t('inventory.fields.minQuantity')}</th>
                      <th>{t('inventory.fields.unitPrice')}</th>
                      <th>{t('inventory.fields.supplier')}</th>
                      <th>{t('inventory.fields.expiryDate')}</th>
                      <th>{t('inventory.fields.status')}</th>
                      <th>{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedItems.map((item) => {
                      const effStatus = computeInventoryStatus(item.currentQuantity, item.minQuantity, item.status);
                      const isLow = effStatus === 'LOW_STOCK';
                      const isOut = effStatus === 'OUT_OF_STOCK';

                      let statusClass = 'badge--success';
                      if (effStatus === 'LOW_STOCK') statusClass = 'badge--warning';
                      if (effStatus === 'OUT_OF_STOCK') statusClass = 'badge--danger';
                      if (effStatus === 'DISCONTINUED') statusClass = 'badge--neutral';

                      return (
                        <tr key={item.id} style={item.status === 'DISCONTINUED' ? { opacity: 0.82, backgroundColor: 'rgba(0, 0, 0, 0.02)' } : undefined}>
                          <td>
                            <div className="cell-primary" style={{ fontWeight: 600 }}>
                              {item.name}
                            </div>
                            {item.sku && (
                              <div style={{ marginTop: '2px' }}>
                                <code style={{ backgroundColor: 'var(--bg-muted)', padding: '1px 6px', borderRadius: '4px', border: '1px solid var(--border)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                  {item.sku}
                                </code>
                              </div>
                            )}
                          </td>
                          <td>{item.category?.name || '-'}</td>
                          <td style={{ fontWeight: 600, color: isOut ? 'var(--danger)' : isLow ? 'var(--warning)' : 'inherit' }}>
                            {item.currentQuantity}
                          </td>
                          <td>{item.minQuantity}</td>
                          <td>{formatPrice(item.unitPrice)}</td>
                          <td>{item.supplier || '-'}</td>
                          <td>{formatDate(item.expiryDate)}</td>
                          <td>
                            <span className={`badge ${statusClass}`}>
                              {t(`enums.inventoryStatus.${effStatus}`)}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                              <button
                                className="btn-action btn-action--primary"
                                onClick={() => handleOpenViewModal(item)}
                                title={t('common.view')}
                              >
                                <Eye size={16} />
                              </button>
                              {canEdit && (
                                <button
                                  className="btn-action btn-action--success"
                                  onClick={() => handleOpenIncreaseModal(item)}
                                  title={t('inventory.buttons.increaseStock')}
                                  style={{ color: 'var(--success, #10b981)' }}
                                >
                                  <PackagePlus size={16} />
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  className="btn-action btn-action--edit"
                                  onClick={() => handleOpenEditModal(item)}
                                  title={t('common.edit')}
                                >
                                  <Edit2 size={16} />
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  className="btn-action btn-action--danger"
                                  onClick={() => handleOpenDeleteModal(item)}
                                  title={t('common.delete')}
                                >
                                  <Trash2 size={16} style={{ color: 'var(--danger)' }} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              <Pagination
                currentPage={currentPage}
                totalItems={filteredItems.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCurrentPage}
              />
            </div>
          )}
        </>
      )}

      {activeTab === 'CATEGORIES' && (
        /* Categories Tab */
        <>
          {/* Category Toolbar (Aligned with Reference WO Filter Design) */}
          <section className="wo-toolbar-panel">
            <div className="wo-toolbar__top">
              <div className="wo-search-box">
                <Search size={15} className="wo-search-box__icon" />
                <input
                  type="text"
                  className="wo-search-box__input"
                  placeholder={t('common.search')}
                  value={categorySearchQuery}
                  onChange={(e) => setCategorySearchQuery(e.target.value)}
                />
                {categorySearchQuery && (
                  <button type="button" className="wo-search-box__clear" onClick={() => setCategorySearchQuery('')}>
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>

            <div className="wo-toolbar__bottom">
              <div className="wo-filters-row">
                {/* Product Type Filter */}
                <div className="wo-filter-group">
                  <span className="wo-filter-group__label">{t('inventory.fields.productType')}:</span>
                  <SearchableSelect
                    variant="filter"
                    ariaLabel={t('inventory.fields.productType')}
                    options={[
                      { value: 'ALL', label: t('common.all') },
                      { value: 'for_use', label: t('enums.productType.for_use') },
                      { value: 'for_sale', label: t('enums.productType.for_sale') },
                    ]}
                    value={selectedCategoryProductTypeFilter}
                    onChange={setSelectedCategoryProductTypeFilter}
                    placeholder={t('common.all')}
                  />
                </div>

                {/* Status Filter */}
                <div className="wo-filter-group">
                  <span className="wo-filter-group__label">{t('inventory.fields.categoryStatus')}:</span>
                  <SearchableSelect
                    variant="filter"
                    ariaLabel={t('inventory.fields.categoryStatus')}
                    options={[
                      { value: 'ALL', label: t('common.all') },
                      { value: 'active', label: t('enums.categoryStatus.active') },
                      { value: 'inactive', label: t('enums.categoryStatus.inactive') },
                    ]}
                    value={selectedCategoryStatusFilter}
                    onChange={setSelectedCategoryStatusFilter}
                    placeholder={t('common.all')}
                  />
                </div>

                {(categorySearchQuery || selectedCategoryStatusFilter !== 'ALL' || selectedCategoryProductTypeFilter !== 'ALL') && (
                  <button
                    type="button"
                    className="wo-reset-btn"
                    onClick={() => {
                      setCategorySearchQuery('');
                      setSelectedCategoryStatusFilter('ALL');
                      setSelectedCategoryProductTypeFilter('ALL');
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>{t('common.reset')}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Categories List */}
          {loading ? (
            <div className="table-loading">
              <Loader2 size={32} className="spinner" />
              <span>{t('common.loading')}</span>
            </div>
          ) : filteredCategories.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state__icon">
                <Layers size={48} />
              </div>
              <h3 className="empty-state__title">
                {t('inventory.messages.noCategories')}
              </h3>
              <p className="empty-state__text">
                {categories.length === 0
                  ? t('inventory.description')
                  : t('processesPage.adjustFilters', { defaultValue: 'Try adjusting your search or filter criteria.' })}
              </p>
              {categories.length === 0 && canCreate && (
                <button className="btn btn--primary" onClick={handleOpenCategoryCreateModal}>
                  <Plus size={18} />
                  <span>{t('inventory.buttons.addCategory')}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('inventory.fields.categoryName')}</th>
                    <th>{t('inventory.fields.description')}</th>
                    <th>{t('inventory.fields.productType')}</th>
                    <th>{t('inventory.fields.categoryStatus')}</th>
                    {canEdit && <th>{t('common.actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {paginatedCategories.map((cat) => (
                    <tr key={cat.id}>
                      <td style={{ fontWeight: 600 }}>{cat.name}</td>
                      <td>{cat.description || '-'}</td>
                      <td>
                        <span className={`badge ${cat.productType === 'for_sale' ? 'badge--info' : 'badge--primary'}`}>
                          {t(`enums.productType.${cat.productType}`, { defaultValue: cat.productType })}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${cat.status === 'active' ? 'badge--success' : 'badge--neutral'}`}>
                          {t(`enums.categoryStatus.${cat.status}`, { defaultValue: cat.status })}
                        </span>
                      </td>
                      {canEdit && (
                        <td>
                          <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                            <button
                              className="btn-action btn-action--edit"
                              onClick={() => handleOpenCategoryEditModal(cat)}
                              title={t('common.edit')}
                            >
                              <Edit2 size={16} />
                            </button>
                            {canDelete && (
                              <button
                                className="btn-action btn-action--danger"
                                onClick={() => handleOpenCategoryDeleteModal(cat)}
                                title={t('common.delete')}
                              >
                                <Trash2 size={16} style={{ color: 'var(--danger)' }} />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination
                currentPage={categoryCurrentPage}
                totalItems={filteredCategories.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCategoryCurrentPage}
              />
            </div>
          )}
        </>
      )}

      {/* Audit Log Tab */}
      {activeTab === 'AUDIT_LOG' && (
        <>
          {/* Audit Log Filters Toolbar */}
          <section className="wo-toolbar-panel">
            <div className="wo-toolbar__top">
              <div className="wo-search-box" style={{ flexGrow: 1, minWidth: '220px' }}>
                <Search size={15} className="wo-search-box__icon" />
                <input
                  type="text"
                  className="wo-search-box__input"
                  placeholder={t('inventory.audit.searchPlaceholder', { defaultValue: 'Search by item, SKU, user or note...' })}
                  value={auditSearchQuery}
                  onChange={(e) => {
                    setAuditSearchQuery(e.target.value);
                    setAuditPage(0);
                  }}
                />
                {auditSearchQuery && (
                  <button
                    type="button"
                    className="wo-search-box__clear"
                    onClick={() => {
                      setAuditSearchQuery('');
                      setAuditPage(0);
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="wo-toolbar__bottom">
              <div className="wo-filters-row">
                {/* Action Filter */}
                <div className="wo-filter-group">
                  <SearchableSelect
                    variant="filter"
                    ariaLabel={t('inventory.audit.allActions', { defaultValue: 'All Actions' })}
                    options={[
                      { value: 'ALL', label: t('inventory.audit.allActions', { defaultValue: 'All Actions' }) },
                      { value: 'ITEM_CREATED', label: t('inventory.audit.actionCreated', { defaultValue: 'Product Created' }) },
                      { value: 'ITEM_UPDATED', label: t('inventory.audit.actionUpdated', { defaultValue: 'Product Updated' }) },
                      { value: 'STOCK_INCREASED', label: t('inventory.audit.actionStockAdded', { defaultValue: 'Stock Added' }) },
                      { value: 'STOCK_UPDATED', label: t('inventory.audit.actionStockUpdated', { defaultValue: 'Quantity Updated' }) },
                      { value: 'ITEM_DELETED', label: t('inventory.audit.actionDeleted', { defaultValue: 'Product Deleted' }) },
                    ]}
                    value={auditActionFilter}
                    onChange={(val) => {
                      setAuditActionFilter(val);
                      setAuditPage(0);
                    }}
                    placeholder={t('inventory.audit.allActions', { defaultValue: 'All Actions' })}
                  />
                </div>

                {/* Item Filter */}
                <div className="wo-filter-group">
                  <SearchableSelect
                    variant="filter"
                    ariaLabel={t('inventory.audit.allItems', { defaultValue: 'All Items' })}
                    options={[
                      { value: 'ALL', label: t('inventory.audit.allItems', { defaultValue: 'All Items' }) },
                      ...items.map((it) => ({
                        value: it.id,
                        label: `${it.name} (${it.sku})`,
                        searchMeta: it.sku,
                      })),
                    ]}
                    value={auditItemFilter}
                    onChange={(val) => {
                      setAuditItemFilter(val);
                      setAuditPage(0);
                    }}
                    placeholder={t('inventory.audit.allItems', { defaultValue: 'All Items' })}
                  />
                </div>

                {/* Date Range Picker */}
                <div className="wo-filter-group">
                  <DateRangePicker
                    showLabel={false}
                    startDate={auditStartDate}
                    endDate={auditEndDate}
                    presetType={auditDatePreset}
                    onChange={(start, end, preset) => {
                      setAuditStartDate(start);
                      setAuditEndDate(end);
                      setAuditDatePreset(preset);
                      setAuditPage(0);
                    }}
                  />
                </div>

                {/* Reset Button */}
                {(auditSearchQuery || auditActionFilter !== 'ALL' || auditItemFilter !== 'ALL' || auditDatePreset !== 'allTime' || auditStartDate || auditEndDate) && (
                  <button
                    type="button"
                    className="wo-reset-btn"
                    onClick={() => {
                      setAuditSearchQuery('');
                      setAuditActionFilter('ALL');
                      setAuditItemFilter('ALL');
                      setAuditStartDate('');
                      setAuditEndDate('');
                      setAuditDatePreset('allTime');
                      setAuditPage(0);
                    }}
                  >
                    <RotateCcw size={13} />
                    <span>{t('common.reset', { defaultValue: 'Reset' })}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Audit Logs Table */}
          {auditLogsLoading ? (
            <div className="table-loading">
              <Loader2 size={32} className="spinner" />
              <span>{t('common.loading')}</span>
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state__icon">
                <History size={48} />
              </div>
              <h3 className="empty-state__title">
                {t('inventory.audit.noLogs', { defaultValue: 'No audit logs found for the selected criteria.' })}
              </h3>
              <p className="empty-state__text">
                {t('inventory.audit.subtitle', { defaultValue: 'Complete history of product creation, edits, and stock movements' })}
              </p>
            </div>
          ) : (
            <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('inventory.audit.date', { defaultValue: 'Date & Time' })}</th>
                      <th>{t('inventory.audit.action', { defaultValue: 'Action' })}</th>
                      <th>{t('inventory.audit.item', { defaultValue: 'Item' })}</th>
                      <th>{t('inventory.audit.stockMovement', { defaultValue: 'Stock Movement' })}</th>
                      <th>{t('inventory.audit.performedBy', { defaultValue: 'Performed By' })}</th>
                      <th>{t('inventory.audit.details', { defaultValue: 'Changes / Details' })}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => {
                      let actionBadgeClass = 'badge--neutral';
                      let actionLabel = log.action;
                      if (log.action === 'ITEM_CREATED') {
                        actionBadgeClass = 'badge--success';
                        actionLabel = t('inventory.audit.created', { defaultValue: 'Created' });
                      } else if (log.action === 'STOCK_INCREASED') {
                        actionBadgeClass = 'badge--success';
                        actionLabel = t('inventory.audit.stockAdded', { defaultValue: 'Stock Added' });
                      } else if (log.action === 'ITEM_UPDATED') {
                        actionBadgeClass = 'badge--info';
                        actionLabel = t('inventory.audit.edited', { defaultValue: 'Edited' });
                      } else if (log.action === 'STOCK_UPDATED') {
                        actionBadgeClass = 'badge--warning';
                        actionLabel = t('inventory.audit.stockUpdated', { defaultValue: 'Stock Updated' });
                      } else if (log.action === 'ITEM_DELETED') {
                        actionBadgeClass = 'badge--danger';
                        actionLabel = t('inventory.audit.deleted', { defaultValue: 'Deleted' });
                      }

                      const hasChanges = Array.isArray(log.changes) && log.changes.length > 0;
                      const hasStockChange = log.quantityChange !== null && log.quantityChange !== undefined && log.quantityChange !== 0;

                      return (
                        <tr key={log.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8125rem' }}>
                              <Clock size={14} style={{ color: 'var(--text-muted)' }} />
                              <span>{formatDateTime(log.createdAt)}</span>
                            </div>
                          </td>
                          <td>
                            <span className={`badge ${actionBadgeClass}`} style={{ fontWeight: 600 }}>
                              {actionLabel}
                            </span>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {log.itemName}
                            </div>
                            {log.itemSku && (
                              <div style={{ marginTop: '2px' }}>
                                <code style={{ backgroundColor: 'var(--bg-light)', padding: '1px 6px', borderRadius: '4px', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                  {log.itemSku}
                                </code>
                              </div>
                            )}
                          </td>
                          <td>
                            {hasStockChange ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <span style={{
                                  fontWeight: 700,
                                  color: (log.quantityChange || 0) > 0 ? 'var(--success, #10b981)' : 'var(--danger, #ef4444)',
                                  backgroundColor: (log.quantityChange || 0) > 0 ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                                  padding: '2px 8px',
                                  borderRadius: '6px',
                                  fontSize: '0.8125rem',
                                }}>
                                  {(log.quantityChange || 0) > 0 ? `+${log.quantityChange}` : log.quantityChange}
                                </span>
                                {log.quantityBefore !== null && log.quantityAfter !== null && (
                                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                    ({log.quantityBefore} → {log.quantityAfter})
                                  </span>
                                )}
                              </div>
                            ) : log.quantityAfter !== null ? (
                              <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                                {log.quantityAfter} units
                              </span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>-</span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              <div style={{
                                width: '28px',
                                height: '28px',
                                borderRadius: '50%',
                                backgroundColor: 'var(--bg-light)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--text-muted)',
                              }}>
                                <UserIcon size={14} />
                              </div>
                              <div>
                                <div style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                                  {log.userName || t('common.unknown', { defaultValue: 'System' })}
                                </div>
                                {log.userEmail && (
                                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                    {log.userEmail}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                              {hasChanges && (
                                <button
                                  type="button"
                                  className="btn btn--secondary btn--sm"
                                  onClick={() => {
                                    setSelectedAuditLog(log);
                                    setShowDiffModal(true);
                                  }}
                                  style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', borderRadius: '6px' }}
                                >
                                  {t('inventory.audit.viewChanges', {
                                    count: log.changes?.length || 0,
                                    defaultValue: `View Changes (${log.changes?.length})`,
                                  })}
                                </button>
                              )}
                              {log.notes && (
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={log.notes}>
                                  {log.notes}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <Pagination
                  currentPage={auditPage}
                  totalItems={auditTotal}
                  pageSize={PAGE_SIZE}
                  onPageChange={setAuditPage}
                />
            </div>
          )}
        </>
      )}

      {/* Item Modal (Create/Edit) */}
      {showItemModal && (
        <div className="modal-overlay" onClick={() => !savingItem && setShowItemModal(false)}>
          <div className="modal" style={{ maxWidth: '750px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <div>
                <h2 className="modal__title">
                  {editingItem ? t('inventory.buttons.editItem') : t('inventory.buttons.addItem')}
                </h2>
              </div>
              <button className="modal__close" onClick={() => !savingItem && setShowItemModal(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="modal__body">
              {/* Row 1: Item Name & SKU */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.name')} *</label>
                  <input
                    type="text"
                    className={`form-input ${formErrors.name ? 'form-input--error' : ''}`}
                    placeholder={t('inventory.placeholders.name')}
                    value={itemForm.name}
                    onChange={(e) => handleInputChange('name', e.target.value)}
                    disabled={savingItem}
                    autoFocus
                  />
                  {formErrors.name && (
                    <span className="form-error">
                      <AlertCircle size={12} /> {formErrors.name}
                    </span>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.sku')} *</label>
                  <input
                    type="text"
                    className={`form-input ${formErrors.sku ? 'form-input--error' : ''}`}
                    placeholder={t('inventory.placeholders.sku')}
                    value={itemForm.sku}
                    onChange={(e) => handleInputChange('sku', e.target.value)}
                    disabled={savingItem}
                  />
                  {formErrors.sku && (
                    <span className="form-error">
                      <AlertCircle size={12} /> {formErrors.sku}
                    </span>
                  )}
                </div>
              </div>

              {/* Row 2: Category & Status */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.category')} *</label>
                  <select
                    className={`form-input ${formErrors.categoryId ? 'form-input--error' : ''}`}
                    value={itemForm.categoryId}
                    onChange={(e) => handleInputChange('categoryId', e.target.value)}
                    disabled={savingItem}
                  >
                    <option value="" disabled>{t('inventory.placeholders.selectCategory')}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  {formErrors.categoryId && (
                    <span className="form-error">
                      <AlertCircle size={12} /> {formErrors.categoryId}
                    </span>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.status')} *</label>
                  <select
                    className={`form-input ${formErrors.status ? 'form-input--error' : ''}`}
                    value={itemForm.status === 'DISCONTINUED' ? 'DISCONTINUED' : 'AUTO'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'DISCONTINUED') {
                        handleInputChange('status', 'DISCONTINUED');
                      } else {
                        const autoVal = computeInventoryStatus(
                          Number(itemForm.currentQuantity),
                          Number(itemForm.minQuantity),
                          'IN_STOCK',
                        );
                        handleInputChange('status', autoVal);
                      }
                    }}
                    disabled={savingItem}
                  >
                    <option value="AUTO">
                      {t(`enums.inventoryStatus.${computeInventoryStatus(Number(itemForm.currentQuantity), Number(itemForm.minQuantity), itemForm.status === 'DISCONTINUED' ? 'AUTO' : itemForm.status)}`)} ({t('inventory.automatic', { defaultValue: 'Automatic' })})
                    </option>
                    <option value="DISCONTINUED">{t('enums.inventoryStatus.DISCONTINUED')}</option>
                  </select>
                </div>
              </div>

              {/* Row 3: Current Quantity, Minimum Quantity & Unit Price */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.currentQuantity')} *</label>
                  <input
                    type="number"
                    className="form-input"
                    value={itemForm.currentQuantity}
                    onChange={(e) => handleInputChange('currentQuantity', Number(e.target.value))}
                    disabled={savingItem}
                    min={0}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.minQuantity')} *</label>
                  <input
                    type="number"
                    className="form-input"
                    value={itemForm.minQuantity}
                    onChange={(e) => handleInputChange('minQuantity', Number(e.target.value))}
                    disabled={savingItem}
                    min={0}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.unitPrice')} *</label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '0.875rem', color: 'var(--text-muted)' }}>MXN</span>
                    <input
                      type="number"
                      step="0.01"
                      className="form-input"
                      style={{ paddingLeft: '3rem' }}
                      value={itemForm.unitPrice}
                      onChange={(e) => handleInputChange('unitPrice', Number(e.target.value))}
                      disabled={savingItem}
                      min={0}
                    />
                  </div>
                </div>
              </div>

              {/* Row 4: Brand, Supplier & Expiry Date */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.brand')}</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={t('inventory.placeholders.brand')}
                    value={itemForm.brand}
                    onChange={(e) => handleInputChange('brand', e.target.value)}
                    disabled={savingItem}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.supplier')}</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder={t('inventory.placeholders.supplier')}
                    value={itemForm.supplier}
                    onChange={(e) => handleInputChange('supplier', e.target.value)}
                    disabled={savingItem}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.expiryDate')}</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type="date"
                      className="form-input"
                      value={itemForm.expiryDate}
                      onChange={(e) => handleInputChange('expiryDate', e.target.value)}
                      disabled={savingItem}
                    />
                  </div>
                </div>
              </div>

              {/* Owner only: Branch Select */}
              {!isAdmin && branches.length > 0 && (
                <div className="form-group" style={{ marginBottom: '1rem' }}>
                  <label className="form-label">{t('inventory.fields.branch')}</label>
                  <select
                    className="form-input"
                    value={itemForm.branchId}
                    onChange={(e) => handleInputChange('branchId', e.target.value)}
                    disabled={savingItem}
                  >
                    <option value="">{t('common.allBranches')}</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Row 5: Description */}
              <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                <label className="form-label">{t('inventory.fields.description')}</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '80px', fontFamily: 'inherit', padding: '10px 14px' }}
                  placeholder={t('inventory.placeholders.description')}
                  value={itemForm.description}
                  onChange={(e) => handleInputChange('description', e.target.value)}
                  disabled={savingItem}
                />
              </div>

              {/* Footer */}
              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowItemModal(false)}
                  disabled={savingItem}
                >
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={savingItem}>
                  {savingItem ? (
                    <>
                      <Loader2 size={16} className="spinner" />
                      <span>{t('common.saving')}</span>
                    </>
                  ) : (
                    <span>{editingItem ? t('inventory.buttons.updateItem') : t('inventory.buttons.createItem')}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Item Modal */}
      {showViewItemModal && viewingItem && (
        <div className="modal-overlay" onClick={() => setShowViewItemModal(false)}>
          <div
            className="modal"
            style={{
              maxWidth: '640px',
              width: '90%',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal__header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--primary-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--accent-primary)',
                }}>
                  <Package size={20} />
                </div>
                <div>
                  <h2 className="modal__title" style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>
                    {t('inventory.viewItem', { defaultValue: 'Item Details' })}
                  </h2>
                </div>
              </div>
              <button className="modal__close" onClick={() => setShowViewItemModal(false)}>
                <X size={20} />
              </button>
            </div>

            {/* View Modal Tabs */}
            <div style={{ display: 'flex', gap: '0.5rem', padding: '0 1.75rem', borderBottom: '1px solid var(--border)', backgroundColor: 'var(--bg-surface)' }}>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setViewModalTab('OVERVIEW')}
                style={{
                  padding: '0.65rem 1rem',
                  borderRadius: 0,
                  borderBottom: viewModalTab === 'OVERVIEW' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                  fontWeight: viewModalTab === 'OVERVIEW' ? 700 : 500,
                  color: viewModalTab === 'OVERVIEW' ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                {t('inventory.viewItemOverview', { defaultValue: 'Overview' })}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => setViewModalTab('HISTORY')}
                style={{
                  padding: '0.65rem 1rem',
                  borderRadius: 0,
                  borderBottom: viewModalTab === 'HISTORY' ? '2px solid var(--accent-primary)' : '2px solid transparent',
                  fontWeight: viewModalTab === 'HISTORY' ? 700 : 500,
                  color: viewModalTab === 'HISTORY' ? 'var(--accent-primary)' : 'var(--text-muted)',
                }}
              >
                <History size={14} style={{ marginRight: '0.35rem' }} />
                {t('inventory.viewItemHistory', { defaultValue: 'Audit & Stock History' })}
              </button>
            </div>

            <div
              className="modal__body"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '1.25rem',
                padding: '1.25rem 1.75rem',
                overflowY: 'auto',
                flex: 1,
              }}
            >
              {viewModalTab === 'OVERVIEW' ? (
                <>
                  {/* Top Banner with Name, SKU, Status */}
              <div style={{
                padding: '1.25rem',
                borderRadius: '12px',
                backgroundColor: 'var(--bg-light)',
                border: '1px solid var(--border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '1rem',
                flexWrap: 'wrap',
              }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {viewingItem.name}
                  </h3>
                  {viewingItem.sku && (
                    <div style={{ marginTop: '0.35rem' }}>
                      <code style={{
                        backgroundColor: 'var(--bg-surface)',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        border: '1px solid var(--border)',
                        fontSize: '0.8125rem',
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                      }}>
                        {viewingItem.sku}
                      </code>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {(() => {
                    const effStatus = computeInventoryStatus(viewingItem.currentQuantity, viewingItem.minQuantity, viewingItem.status);
                    let statusClass = 'badge--success';
                    if (effStatus === 'LOW_STOCK') statusClass = 'badge--warning';
                    if (effStatus === 'OUT_OF_STOCK') statusClass = 'badge--danger';
                    if (effStatus === 'DISCONTINUED') statusClass = 'badge--neutral';

                    return (
                      <span className={`badge ${statusClass}`} style={{ fontSize: '0.8125rem', padding: '4px 10px' }}>
                        {t(`enums.inventoryStatus.${effStatus}`, { defaultValue: effStatus })}
                      </span>
                    );
                  })()}
                </div>
              </div>

              {/* Quick Metrics Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '1rem' }}>
                <div style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '10px',
                  padding: '0.875rem 1rem',
                  textAlign: 'center',
                }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                    {t('inventory.fields.currentQuantity')}
                  </span>
                  <div style={{
                    fontSize: '1.35rem',
                    fontWeight: 800,
                    marginTop: '0.25rem',
                    color: viewingItem.currentQuantity === 0 ? 'var(--danger)' : viewingItem.currentQuantity <= viewingItem.minQuantity ? 'var(--warning)' : 'var(--text-primary)',
                  }}>
                    {viewingItem.currentQuantity}
                  </div>
                </div>

                <div style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '10px',
                  padding: '0.875rem 1rem',
                  textAlign: 'center',
                }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                    {t('inventory.fields.minQuantity')}
                  </span>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--text-primary)' }}>
                    {viewingItem.minQuantity}
                  </div>
                </div>

                <div style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '10px',
                  padding: '0.875rem 1rem',
                  textAlign: 'center',
                }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                    {t('inventory.fields.unitPrice')}
                  </span>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.25rem', color: 'var(--accent-primary)' }}>
                    {formatPrice(viewingItem.unitPrice)}
                  </div>
                </div>
              </div>

              {/* Detailed Info Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
                gap: '1rem',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                padding: '1.25rem',
              }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('inventory.fields.category')}
                  </span>
                  <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                    {viewingItem.category?.name || '-'}
                    {viewingItem.category?.productType && (
                      <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                        ({t(`enums.productType.${viewingItem.category.productType}`, { defaultValue: viewingItem.category.productType })})
                      </span>
                    )}
                  </p>
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('inventory.fields.supplier')}
                  </span>
                  <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                    {viewingItem.supplier || '-'}
                  </p>
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('inventory.fields.brand')}
                  </span>
                  <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                    {viewingItem.brand || '-'}
                  </p>
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('inventory.fields.expiryDate')}
                  </span>
                  <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                    {formatDate(viewingItem.expiryDate)}
                  </p>
                </div>

                {!isAdmin && viewingItem.branch && (
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                      {t('inventory.fields.branch')}
                    </span>
                    <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                      {viewingItem.branch?.name || '-'}
                    </p>
                  </div>
                )}
              </div>

              {/* Description */}
              {viewingItem.description && (
                <div style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  padding: '1.25rem',
                }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                    {t('inventory.fields.description')}
                  </span>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                    {viewingItem.description}
                  </p>
                </div>
              )}
                </>
              ) : (
                /* History Tab inside View Item Modal */
                <div>
                  {itemAuditLogsLoading ? (
                    <div style={{ display: 'flex', justifyContent: 'center', padding: '2.5rem' }}>
                      <Loader2 size={32} className="spinner" />
                    </div>
                  ) : itemAuditLogs.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                      <History size={40} style={{ margin: '0 auto 0.75rem', opacity: 0.5 }} />
                      <p style={{ margin: 0 }}>{t('inventory.audit.noItemLogs', { defaultValue: 'No recorded activity for this product yet.' })}</p>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
                      {itemAuditLogs.map((log) => {
                        let actionBadgeClass = 'badge--neutral';
                        let actionLabel = log.action;
                        if (log.action === 'ITEM_CREATED') {
                          actionBadgeClass = 'badge--success';
                          actionLabel = t('inventory.audit.created', { defaultValue: 'Created' });
                        } else if (log.action === 'STOCK_INCREASED') {
                          actionBadgeClass = 'badge--success';
                          actionLabel = t('inventory.audit.stockAdded', { defaultValue: 'Stock Added' });
                        } else if (log.action === 'ITEM_UPDATED') {
                          actionBadgeClass = 'badge--info';
                          actionLabel = t('inventory.audit.edited', { defaultValue: 'Edited' });
                        } else if (log.action === 'STOCK_UPDATED') {
                          actionBadgeClass = 'badge--warning';
                          actionLabel = t('inventory.audit.stockUpdated', { defaultValue: 'Stock Updated' });
                        } else if (log.action === 'ITEM_DELETED') {
                          actionBadgeClass = 'badge--danger';
                          actionLabel = t('inventory.audit.deleted', { defaultValue: 'Deleted' });
                        }

                        const hasChanges = Array.isArray(log.changes) && log.changes.length > 0;
                        const hasStockChange = log.quantityChange !== null && log.quantityChange !== undefined && log.quantityChange !== 0;

                        return (
                          <div
                            key={log.id}
                            style={{
                              border: '1px solid var(--border)',
                              borderRadius: '10px',
                              padding: '0.875rem 1rem',
                              backgroundColor: 'var(--bg-surface)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.5rem',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <span className={`badge ${actionBadgeClass}`} style={{ fontWeight: 600 }}>
                                  {actionLabel}
                                </span>
                                {hasStockChange && (
                                  <span style={{
                                    fontWeight: 700,
                                    fontSize: '0.8125rem',
                                    color: (log.quantityChange || 0) > 0 ? 'var(--success, #10b981)' : 'var(--danger, #ef4444)',
                                    backgroundColor: (log.quantityChange || 0) > 0 ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                  }}>
                                    {(log.quantityChange || 0) > 0 ? `+${log.quantityChange}` : log.quantityChange}
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                <Clock size={12} />
                                <span>{formatDateTime(log.createdAt)}</span>
                              </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.8125rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-secondary)' }}>
                                <UserIcon size={13} style={{ color: 'var(--text-muted)' }} />
                                <span style={{ fontWeight: 500 }}>{log.userName || 'System'}</span>
                                {log.userEmail && <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>({log.userEmail})</span>}
                              </div>

                              {hasChanges && (
                                <button
                                  type="button"
                                  className="btn btn--secondary btn--sm"
                                  onClick={() => {
                                    setSelectedAuditLog(log);
                                    setShowDiffModal(true);
                                  }}
                                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
                                >
                                  {t('inventory.audit.viewChanges', {
                                    count: log.changes?.length || 0,
                                    defaultValue: `View Changes (${log.changes?.length})`,
                                  })}
                                </button>
                              )}
                            </div>

                            {log.notes && (
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', backgroundColor: 'var(--bg-light)', padding: '0.4rem 0.6rem', borderRadius: '6px' }}>
                                {log.notes}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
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
                margin: 0,
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setShowViewItemModal(false)}
              >
                {t('common.close', { defaultValue: 'Close' })}
              </button>
              {canEdit && (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => {
                    handleOpenIncreaseModal(viewingItem);
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', color: 'var(--success, #10b981)' }}
                >
                  <PackagePlus size={16} />
                  <span>{t('inventory.buttons.increaseStock')}</span>
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    setShowViewItemModal(false);
                    handleOpenEditModal(viewingItem);
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  <Edit2 size={16} />
                  <span>{t('common.edit')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Diff Modal */}
      {showDiffModal && selectedAuditLog && (
        <div className="modal-overlay" onClick={() => setShowDiffModal(false)}>
          <div
            className="modal"
            style={{ maxWidth: '650px', width: '90%', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal__header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--primary-light)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--accent-primary)',
                }}>
                  <History size={20} />
                </div>
                <div>
                  <h2 className="modal__title" style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>
                    {t('inventory.audit.diffTitle', { defaultValue: 'Field Changes & Details' })}
                  </h2>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    {selectedAuditLog.itemName} {selectedAuditLog.itemSku ? `(${selectedAuditLog.itemSku})` : ''}
                  </div>
                </div>
              </div>
              <button className="modal__close" onClick={() => setShowDiffModal(false)}>
                <X size={20} />
              </button>
            </div>

            <div className="modal__body" style={{ padding: '1.25rem 1.75rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Event metadata card */}
              <div style={{
                padding: '1rem',
                borderRadius: '10px',
                backgroundColor: 'var(--bg-light)',
                border: '1px solid var(--border)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: '0.75rem',
                fontSize: '0.8125rem',
              }}>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('inventory.audit.action', { defaultValue: 'Action' })}</div>
                  <div style={{ fontWeight: 600, marginTop: '2px' }}>{selectedAuditLog.action}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('inventory.audit.performedBy', { defaultValue: 'Performed By' })}</div>
                  <div style={{ fontWeight: 600, marginTop: '2px' }}>{selectedAuditLog.userName || 'System'}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('inventory.audit.date', { defaultValue: 'Date & Time' })}</div>
                  <div style={{ fontWeight: 600, marginTop: '2px' }}>{formatDateTime(selectedAuditLog.createdAt)}</div>
                </div>
                {selectedAuditLog.quantityChange !== null && selectedAuditLog.quantityChange !== undefined && (
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('inventory.audit.stockMovement', { defaultValue: 'Stock Movement' })}</div>
                    <div style={{
                      fontWeight: 700,
                      marginTop: '2px',
                      color: (selectedAuditLog.quantityChange || 0) > 0 ? 'var(--success, #10b981)' : 'var(--danger, #ef4444)',
                    }}>
                      {(selectedAuditLog.quantityChange || 0) > 0 ? `+${selectedAuditLog.quantityChange}` : selectedAuditLog.quantityChange}
                    </div>
                  </div>
                )}
              </div>

              {/* Changes comparison table */}
              {Array.isArray(selectedAuditLog.changes) && selectedAuditLog.changes.length > 0 ? (
                <div>
                  <h4 style={{ margin: '0 0 0.75rem 0', fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {t('inventory.audit.changedFields', { defaultValue: 'Modified Fields' })}
                  </h4>
                  <div style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
                    <table className="data-table" style={{ margin: 0 }}>
                      <thead>
                        <tr>
                          <th style={{ width: '30%' }}>{t('inventory.audit.field', { defaultValue: 'Field' })}</th>
                          <th style={{ width: '35%' }}>{t('inventory.audit.previousValue', { defaultValue: 'Previous Value' })}</th>
                          <th style={{ width: '35%' }}>{t('inventory.audit.newValue', { defaultValue: 'New Value' })}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedAuditLog.changes.map((change: InventoryAuditLogChange, idx: number) => (
                          <tr key={idx}>
                            <td style={{ fontWeight: 600, fontSize: '0.8125rem' }}>
                              {change.label || change.field}
                            </td>
                            <td style={{
                              backgroundColor: 'rgba(239, 68, 68, 0.05)',
                              color: 'var(--danger, #ef4444)',
                              fontSize: '0.8125rem',
                              wordBreak: 'break-word',
                            }}>
                              {change.oldValue !== null && change.oldValue !== undefined ? String(change.oldValue) : <span style={{ color: 'var(--text-muted)' }}>-</span>}
                            </td>
                            <td style={{
                              backgroundColor: 'rgba(16, 185, 129, 0.05)',
                              color: 'var(--success, #10b981)',
                              fontSize: '0.8125rem',
                              fontWeight: 600,
                              wordBreak: 'break-word',
                            }}>
                              {change.newValue !== null && change.newValue !== undefined ? String(change.newValue) : <span style={{ color: 'var(--text-muted)' }}>-</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)', fontSize: '0.875rem' }}>
                  {selectedAuditLog.notes || t('inventory.audit.noFieldDiffs', { defaultValue: 'No specific field diffs recorded for this action.' })}
                </div>
              )}
            </div>

            <div className="modal__footer" style={{ padding: '1rem 1.75rem', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn--secondary" onClick={() => setShowDiffModal(false)}>
                {t('common.close', { defaultValue: 'Close' })}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Increase Stock Modal */}
      {showIncreaseModal && stockItem && (() => {
        const addNum = typeof quantityToAdd === 'number' ? quantityToAdd : 0;
        const newTotal = stockItem.currentQuantity + addNum;
        const isDiscontinued = stockItem.status === 'DISCONTINUED';
        const projectedStatus = isDiscontinued
          ? 'DISCONTINUED'
          : computeInventoryStatus(newTotal, stockItem.minQuantity, stockItem.status);

        let projectedStatusClass = 'badge--success';
        if (projectedStatus === 'LOW_STOCK') projectedStatusClass = 'badge--warning';
        if (projectedStatus === 'OUT_OF_STOCK') projectedStatusClass = 'badge--danger';
        if (projectedStatus === 'DISCONTINUED') projectedStatusClass = 'badge--neutral';

        const quickOptions = [1, 5, 10, 25, 50, 100];

        return (
          <div className="modal-overlay" onClick={() => !increasingStock && setShowIncreaseModal(false)}>
            <div
              className="modal"
              style={{
                maxWidth: '540px',
                width: '90%',
                maxHeight: '90vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal__header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(16, 185, 129, 0.1)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--success, #10b981)',
                      flexShrink: 0,
                    }}
                  >
                    <PackagePlus size={22} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      {t('inventory.increaseModal.title')}
                    </h3>
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                      {t('inventory.increaseModal.subtitle')}
                    </p>
                  </div>
                </div>
                <button
                  className="modal__close"
                  onClick={() => setShowIncreaseModal(false)}
                  disabled={increasingStock}
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleConfirmIncreaseStock} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
                <div
                  className="modal__body"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '1.25rem',
                    padding: '1.25rem 1.75rem',
                    overflowY: 'auto',
                    flex: 1,
                  }}
                >
                  {/* Product Summary Header Card */}
                  <div
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: '12px',
                      padding: '1rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--text-primary)' }}>
                        {stockItem.name}
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        {stockItem.sku && (
                          <code style={{ backgroundColor: 'var(--bg-light)', padding: '1px 6px', borderRadius: '4px', border: '1px solid var(--border)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {stockItem.sku}
                          </code>
                        )}
                        {stockItem.category?.name && (
                          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                            • {stockItem.category.name}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', display: 'block' }}>
                        {t('inventory.increaseModal.currentQuantity')}
                      </span>
                      <span style={{ fontSize: '1.25rem', fontWeight: 800, color: stockItem.currentQuantity === 0 ? 'var(--danger)' : 'var(--text-primary)' }}>
                        {stockItem.currentQuantity}
                      </span>
                    </div>
                  </div>

                  {/* Informational notice for discontinued product */}
                  {isDiscontinued && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: '0.75rem',
                        padding: '0.875rem 1rem',
                        backgroundColor: 'var(--warning-bg)',
                        border: '1px solid var(--warning-border)',
                        borderRadius: '10px',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        lineHeight: 1.45,
                      }}
                    >
                      <Info size={18} style={{ color: 'var(--warning-text)', flexShrink: 0, marginTop: '2px' }} />
                      <div>
                        {t('inventory.increaseModal.discontinuedWarning')}
                      </div>
                    </div>
                  )}

                  {/* Quantity to Add Form Input */}
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                      {t('inventory.increaseModal.quantityToAdd')} *
                    </label>
                    <input
                      type="number"
                      className="form-input"
                      value={quantityToAdd}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === '') {
                          setQuantityToAdd('');
                        } else {
                          const parsed = parseInt(val, 10);
                          setQuantityToAdd(isNaN(parsed) ? 1 : Math.max(1, parsed));
                        }
                      }}
                      min={1}
                      step={1}
                      disabled={increasingStock}
                      placeholder="e.g. 10"
                      style={{ fontSize: '1.1rem', fontWeight: 600, padding: '0.65rem 0.85rem' }}
                      autoFocus
                    />

                    {/* Quick Add Pills */}
                    <div style={{ marginTop: '0.6rem' }}>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 500, marginRight: '0.5rem' }}>
                        {t('inventory.increaseModal.quickAdd')}:
                      </span>
                      <div style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                        {quickOptions.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => {
                              setQuantityToAdd((prev) => (typeof prev === 'number' ? prev + opt : opt));
                            }}
                            disabled={increasingStock}
                            style={{
                              padding: '2px 8px',
                              fontSize: '0.75rem',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              backgroundColor: 'var(--bg-light)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                            }}
                          >
                            +{opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Live Calculation Preview Card */}
                  <div
                    style={{
                      background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.05) 0%, rgba(37, 99, 235, 0.05) 100%)',
                      border: '1px solid rgba(16, 185, 129, 0.25)',
                      borderRadius: '12px',
                      padding: '1rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.75rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {t('inventory.increaseModal.newQuantity')}:
                      </span>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
                        <span style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                          {stockItem.currentQuantity} + {addNum} =
                        </span>
                        <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--success, #10b981)' }}>
                          {newTotal}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.5rem', borderTop: '1px dashed var(--border)' }}>
                      <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                        {t('inventory.increaseModal.projectedStatus')}:
                      </span>
                      <span className={`badge ${projectedStatusClass}`}>
                        {t(`enums.inventoryStatus.${projectedStatus}`)}
                      </span>
                    </div>
                  </div>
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
                    margin: 0,
                    flexShrink: 0,
                  }}
                >
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => setShowIncreaseModal(false)}
                    disabled={increasingStock}
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    className="btn btn--primary"
                    disabled={increasingStock || !quantityToAdd || quantityToAdd <= 0}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}
                  >
                    {increasingStock ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>{t('common.saving', { defaultValue: 'Saving...' })}</span>
                      </>
                    ) : (
                      <>
                        <PackagePlus size={16} />
                        <span>{t('inventory.increaseModal.submit')}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Delete Item Confirm Modal */}
      {showDeleteModal && itemToDelete && (
        <div className="modal-overlay" onClick={() => setShowDeleteModal(false)}>
          <div className="modal" style={{ maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h2 className="modal__title">{t('inventory.buttons.deleteItem')}</h2>
              <button className="modal__close" onClick={() => setShowDeleteModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1rem 1.75rem' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('inventory.messages.confirmDelete')}
                <br />
                <strong style={{ color: 'var(--danger)' }}>{itemToDelete.name} ({itemToDelete.sku})</strong>
              </p>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.75rem' }}>
              <button className="btn btn--ghost" onClick={() => setShowDeleteModal(false)}>
                {t('common.cancel')}
              </button>
              <button className="btn btn--danger" onClick={handleConfirmDelete}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Category Confirm Modal */}
      {showCategoryDeleteModal && categoryToDelete && (
        <div className="modal-overlay" onClick={() => setShowCategoryDeleteModal(false)}>
          <div className="modal" style={{ maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h2 className="modal__title">{t('common.delete')}</h2>
              <button className="modal__close" onClick={() => setShowCategoryDeleteModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1rem 1.75rem' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('inventory.messages.confirmDeleteCategory')}
                <br />
                <strong style={{ color: 'var(--danger)' }}>{categoryToDelete.name}</strong>
              </p>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.75rem' }}>
              <button className="btn btn--ghost" onClick={() => setShowCategoryDeleteModal(false)}>
                {t('common.cancel')}
              </button>
              <button className="btn btn--danger" onClick={handleConfirmCategoryDelete}>
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category In Use Warning Modal */}
      {showCategoryInUseModal && (
        <div className="modal-overlay" onClick={() => setShowCategoryInUseModal(false)}>
          <div className="modal" style={{ maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h2 className="modal__title" style={{ color: 'var(--warning)' }}>{t('common.warning')}</h2>
              <button className="modal__close" onClick={() => setShowCategoryInUseModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '1rem 1.75rem' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('inventory.messages.categoryDeleteError')}
              </p>
            </div>
            <div className="modal__footer" style={{ padding: '1rem 1.75rem' }}>
              <button className="btn btn--primary" onClick={() => setShowCategoryInUseModal(false)}>
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Category Modal */}
      {showCategoryModal && (
        <div className="modal-overlay" onClick={() => !categorySaving && setShowCategoryModal(false)}>
          <div className="modal" style={{ maxWidth: '500px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h2 className="modal__title">
                {editingCategory ? t('common.edit') : t('inventory.buttons.addCategory')}
              </h2>
              <button className="modal__close" onClick={() => !categorySaving && setShowCategoryModal(false)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleSaveCategory} className="modal__body">
              {/* Name */}
              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label className="form-label">{t('inventory.fields.categoryName')} *</label>
                <input
                  type="text"
                  className="form-input"
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm(prev => ({ ...prev, name: e.target.value }))}
                  disabled={categorySaving}
                  placeholder={t('inventory.placeholders.categoryName')}
                  autoFocus
                  required
                />
              </div>

              {/* Status & Product Type */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.productType')} *</label>
                  <select
                    className="form-input"
                    value={categoryForm.productType}
                    onChange={(e) => setCategoryForm(prev => ({ ...prev, productType: e.target.value }))}
                    disabled={categorySaving}
                  >
                    <option value="for_use">{t('enums.productType.for_use')}</option>
                    <option value="for_sale">{t('enums.productType.for_sale')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">{t('inventory.fields.categoryStatus')} *</label>
                  <select
                    className="form-input"
                    value={categoryForm.status}
                    onChange={(e) => setCategoryForm(prev => ({ ...prev, status: e.target.value }))}
                    disabled={categorySaving}
                  >
                    <option value="active">{t('enums.categoryStatus.active')}</option>
                    <option value="inactive">{t('enums.categoryStatus.inactive')}</option>
                  </select>
                </div>
              </div>

              {/* Description */}
              <div className="form-group" style={{ marginBottom: '1.5rem' }}>
                <label className="form-label">{t('inventory.fields.categoryDescription')}</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '80px', fontFamily: 'inherit', padding: '10px 14px' }}
                  placeholder={t('inventory.placeholders.categoryDescription')}
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm(prev => ({ ...prev, description: e.target.value }))}
                  disabled={categorySaving}
                />
              </div>

              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowCategoryModal(false)}
                  disabled={categorySaving}
                >
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={categorySaving || !categoryForm.name.trim()}>
                  {categorySaving ? (
                    <>
                      <Loader2 size={16} className="spinner" />
                      <span>{t('common.saving')}</span>
                    </>
                  ) : (
                    <span>{t('common.save')}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
