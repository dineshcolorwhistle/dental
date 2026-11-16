import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Search,
  X,
  Loader2,
  Trash2,
  Edit2,
  DollarSign,
  Layers,
  TrendingDown,
  Eye,
  ChevronDown,
  ChevronRight,
  PieChart,
  Tag,
  FolderPlus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useAppDate } from '../hooks';
import toast from 'react-hot-toast';
import {
  expenseService,
  paymentMethodService,
  type Expense,
  type ExpenseCategory,
  type ExpenseSubcategory,
  type PaymentMethodItem,
} from '../services';
import { Pagination, DateRangePicker } from '../components';

const PAGE_SIZE = 10;
type ActiveTab = 'EXPENSES' | 'CATEGORIES';

export function ExpensesPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { formatDate: appFormatDate, formatCurrency } = useAppDate();
  const canCreate = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN';
  const canDelete = user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN';

  // State
  const [activeTab, setActiveTab] = useState<ActiveTab>('EXPENSES');
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showViewExpenseModal, setShowViewExpenseModal] = useState(false);
  const [viewingExpense, setViewingExpense] = useState<Expense | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('ALL');
  const [selectedSubcategoryFilter, setSelectedSubcategoryFilter] = useState('ALL');
  const [datePreset, setDatePreset] = useState<string>('thisMonth');
  const [showBreakdown, setShowBreakdown] = useState(false);

  // Category Subcategory Management State
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<string[]>([]);
  const [showSubcategoryModal, setShowSubcategoryModal] = useState(false);
  const [editingSubcategory, setEditingSubcategory] = useState<ExpenseSubcategory | null>(null);
  const [targetParentCategory, setTargetParentCategory] = useState<ExpenseCategory | null>(null);
  const [subcategorySaving, setSubcategorySaving] = useState(false);
  const [subcategoryForm, setSubcategoryForm] = useState({
    name: '',
    description: '',
  });
  const [showDeleteSubcategoryModal, setShowDeleteSubcategoryModal] = useState(false);
  const [subcategoryToDelete, setSubcategoryToDelete] = useState<ExpenseSubcategory | null>(null);
  const [deletingSubcategory, setDeletingSubcategory] = useState(false);
  
  const getInitialThisMonthRange = () => {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const fmt = (d: Date) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };
    return {
      start: fmt(firstDay),
      end: fmt(lastDay)
    };
  };

  const initialRange = getInitialThisMonthRange();
  const [startDateFilter, setStartDateFilter] = useState<string>(initialRange.start);
  const [endDateFilter, setEndDateFilter] = useState<string>(initialRange.end);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(0);

  // Category search & pagination
  const [categorySearchQuery, setCategorySearchQuery] = useState('');
  const [categoryCurrentPage, setCategoryCurrentPage] = useState(0);

  // Category Form Modal State
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<ExpenseCategory | null>(null);
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryForm, setCategoryForm] = useState({
    name: '',
    description: '',
  });

  // Expense Form State
  const [savingExpense, setSavingExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseForm, setExpenseForm] = useState({
    date: new Intl.DateTimeFormat('en-CA', { timeZone: user?.timezone || 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
    title: '',
    categoryId: '',
    subcategoryId: '',
    description: '',
    amount: '',
    paymentMethod: '',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Delete Modals State
  const [showDeleteExpenseModal, setShowDeleteExpenseModal] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<Expense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState(false);

  const [showDeleteCategoryModal, setShowDeleteCategoryModal] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<ExpenseCategory | null>(null);
  const [deletingCategory, setDeletingCategory] = useState(false);

  const [showCategoryInUseModal, setShowCategoryInUseModal] = useState(false);

  // Fetch initial data
  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [expensesData, categoriesData, paymentMethodsData] = await Promise.all([
        expenseService.getAllExpenses(),
        expenseService.getCategories(),
        paymentMethodService.getAll(true).catch(() => []),
      ]);
      setExpenses(expensesData);
      setCategories(categoriesData);
      setPaymentMethods(paymentMethodsData);
    } catch (err) {
      toast.error(t('common.failedLoadReference'));
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Reset pagination on filter changes
  useEffect(() => {
    setCurrentPage(0);
  }, [searchQuery, selectedCategoryFilter, selectedSubcategoryFilter, startDateFilter, endDateFilter, datePreset]);

  // When selectedCategoryFilter changes, reset selectedSubcategoryFilter to ALL
  useEffect(() => {
    setSelectedSubcategoryFilter('ALL');
  }, [selectedCategoryFilter]);

  useEffect(() => {
    setCategoryCurrentPage(0);
  }, [categorySearchQuery]);

  // Format price helper
  const formatPrice = (price: number) => {
    return formatCurrency(price);
  };

  // Format date helper – timezone-aware via useAppDate
  const formatDate = (dateString: string) => {
    if (!dateString) return '-';
    return appFormatDate(dateString, { day: 'numeric', month: 'long', year: 'numeric' });
  };

  // Available subcategories for form (based on currently selected categoryId in form)
  const availableSubcategoriesForForm = useMemo(() => {
    if (!expenseForm.categoryId) return [];
    const cat = categories.find((c) => c.id === expenseForm.categoryId);
    return cat?.subcategories || [];
  }, [categories, expenseForm.categoryId]);

  // Available subcategories for listing filter
  const availableSubcategoriesForFilter = useMemo(() => {
    if (selectedCategoryFilter === 'ALL') {
      return categories.flatMap((c) => c.subcategories || []);
    }
    const cat = categories.find((c) => c.id === selectedCategoryFilter);
    return cat?.subcategories || [];
  }, [categories, selectedCategoryFilter]);

  // Open create expense view
  const handleOpenCreateExpense = () => {
    setEditingExpense(null);
    const defaultCatId = categories[0]?.id || '';
    setExpenseForm({
      date: new Intl.DateTimeFormat('en-CA', { timeZone: user?.timezone || 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
      title: '',
      categoryId: defaultCatId,
      subcategoryId: '',
      description: '',
      amount: '',
      paymentMethod: paymentMethods[0]?.name || '',
    });
    setFormErrors({});
    setShowExpenseModal(true);
  };

  // Open view expense modal
  const handleOpenViewExpense = (expense: Expense) => {
    setViewingExpense(expense);
    setShowViewExpenseModal(true);
  };

  // Open edit expense view
  const handleOpenEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setExpenseForm({
      date: expense.date.slice(0, 10),
      title: expense.title,
      categoryId: expense.categoryId,
      subcategoryId: expense.subcategoryId || '',
      description: expense.description || '',
      amount: expense.amount.toString(),
      paymentMethod: expense.paymentMethod,
    });
    setFormErrors({});
    setShowExpenseModal(true);
  };

  // Validate expense form
  const validateExpenseForm = () => {
    const errors: Record<string, string> = {};
    if (!expenseForm.date) errors.date = t('validation.required', { defaultValue: 'Required' });
    if (!expenseForm.title.trim()) errors.title = t('validation.required', { defaultValue: 'Required' });
    if (!expenseForm.categoryId) errors.categoryId = t('validation.required', { defaultValue: 'Required' });
    if (!expenseForm.amount || parseFloat(expenseForm.amount) <= 0) errors.amount = t('validation.required', { defaultValue: 'Required' });
    if (!expenseForm.paymentMethod) errors.paymentMethod = t('validation.required', { defaultValue: 'Required' });

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Save Expense
  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateExpenseForm()) return;

    try {
      setSavingExpense(true);
      const payload = {
        title: expenseForm.title.trim(),
        description: expenseForm.description.trim() || undefined,
        amount: parseFloat(expenseForm.amount),
        date: `${expenseForm.date}T12:00:00.000Z`,
        paymentMethod: expenseForm.paymentMethod,
        categoryId: expenseForm.categoryId,
        subcategoryId: expenseForm.subcategoryId || undefined,
      };

      if (editingExpense) {
        await expenseService.updateExpense(editingExpense.id, payload);
        toast.success(t('expenses.messages.updateSuccess'));
      } else {
        await expenseService.createExpense(payload);
        toast.success(t('expenses.messages.createSuccess'));
      }

      setShowExpenseModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.failedLoadReference'));
    } finally {
      setSavingExpense(false);
    }
  };

  // Subcategory management handlers
  const handleOpenAddSubcategory = (category: ExpenseCategory) => {
    setTargetParentCategory(category);
    setEditingSubcategory(null);
    setSubcategoryForm({
      name: '',
      description: '',
    });
    setShowSubcategoryModal(true);
  };

  const handleOpenEditSubcategory = (subcategory: ExpenseSubcategory, category: ExpenseCategory) => {
    setTargetParentCategory(category);
    setEditingSubcategory(subcategory);
    setSubcategoryForm({
      name: subcategory.name,
      description: subcategory.description || '',
    });
    setShowSubcategoryModal(true);
  };

  const handleSaveSubcategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetParentCategory) return;
    if (!subcategoryForm.name.trim()) {
      toast.error(t('validation.required', { defaultValue: 'Required' }));
      return;
    }

    try {
      setSubcategorySaving(true);
      if (editingSubcategory) {
        await expenseService.updateSubcategory(editingSubcategory.id, {
          name: subcategoryForm.name.trim(),
          description: subcategoryForm.description.trim() || undefined,
        });
        toast.success(t('expenses.messages.updateSubcategorySuccess', { defaultValue: 'Subcategory updated successfully' }));
      } else {
        await expenseService.createSubcategory(targetParentCategory.id, {
          name: subcategoryForm.name.trim(),
          description: subcategoryForm.description.trim() || undefined,
        });
        toast.success(t('expenses.messages.createSubcategorySuccess', { defaultValue: 'Subcategory created successfully' }));
      }
      setShowSubcategoryModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.errorOccurred'));
    } finally {
      setSubcategorySaving(false);
    }
  };

  const handleOpenDeleteSubcategory = (subcategory: ExpenseSubcategory) => {
    setSubcategoryToDelete(subcategory);
    setShowDeleteSubcategoryModal(true);
  };

  const handleConfirmDeleteSubcategory = async () => {
    if (!subcategoryToDelete) return;
    try {
      setDeletingSubcategory(true);
      await expenseService.deleteSubcategory(subcategoryToDelete.id);
      toast.success(t('expenses.messages.deleteSubcategorySuccess', { defaultValue: 'Subcategory deleted successfully' }));
      setShowDeleteSubcategoryModal(false);
      setSubcategoryToDelete(null);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.errorOccurred'));
    } finally {
      setDeletingSubcategory(false);
    }
  };

  const toggleExpandCategory = (catId: string) => {
    setExpandedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  };

  // Open create category modal
  const handleOpenCategoryCreateModal = () => {
    setEditingCategory(null);
    setCategoryForm({ name: '', description: '' });
    setShowCategoryModal(true);
  };

  // Open edit category modal
  const handleOpenCategoryEditModal = (category: ExpenseCategory) => {
    setEditingCategory(category);
    setCategoryForm({
      name: category.name,
      description: category.description || '',
    });
    setShowCategoryModal(true);
  };

  // Save Category
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) return;

    try {
      setCategorySaving(true);
      const payload = {
        name: categoryForm.name.trim(),
        description: categoryForm.description.trim() || undefined,
      };

      if (editingCategory) {
        await expenseService.updateCategory(editingCategory.id, payload);
        toast.success(t('expenses.messages.categoryUpdateSuccess'));
      } else {
        await expenseService.createCategory(payload);
        toast.success(t('expenses.messages.categoryCreateSuccess'));
      }

      setShowCategoryModal(false);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.failedLoadReference'));
    } finally {
      setCategorySaving(false);
    }
  };

  // Open Delete Expense Modal
  const handleOpenDeleteExpense = (expense: Expense) => {
    setExpenseToDelete(expense);
    setShowDeleteExpenseModal(true);
  };

  // Confirm Delete Expense
  const handleConfirmDeleteExpense = async () => {
    if (!expenseToDelete) return;
    try {
      setDeletingExpense(true);
      await expenseService.deleteExpense(expenseToDelete.id);
      toast.success(t('expenses.messages.deleteSuccess'));
      setShowDeleteExpenseModal(false);
      setExpenseToDelete(null);
      fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('common.failedLoadReference'));
    } finally {
      setDeletingExpense(false);
    }
  };

  // Open Delete Category Modal
  const handleOpenDeleteCategory = (category: ExpenseCategory) => {
    // Check if category is assigned to any expenses
    const isAssigned = expenses.some((exp) => exp.categoryId === category.id);
    if (isAssigned) {
      setShowCategoryInUseModal(true);
      return;
    }
    setCategoryToDelete(category);
    setShowDeleteCategoryModal(true);
  };

  // Confirm Delete Category
  const handleConfirmDeleteCategory = async () => {
    if (!categoryToDelete) return;
    try {
      setDeletingCategory(true);
      await expenseService.deleteCategory(categoryToDelete.id);
      toast.success(t('expenses.messages.categoryDeleteSuccess'));
      setShowDeleteCategoryModal(false);
      setCategoryToDelete(null);
      fetchData();
    } catch (err: any) {
      setShowCategoryInUseModal(true);
    } finally {
      setDeletingCategory(false);
    }
  };

  // Filter logic
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      const matchesSearch =
        exp.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (exp.description && exp.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        exp.paymentMethod.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory =
        selectedCategoryFilter === 'ALL' || exp.categoryId === selectedCategoryFilter;

      const matchesSubcategory =
        selectedSubcategoryFilter === 'ALL' || exp.subcategoryId === selectedSubcategoryFilter;

      const expDateStr = exp.date ? exp.date.slice(0, 10) : '';
      const matchesStartDate = !startDateFilter || expDateStr >= startDateFilter;
      const matchesEndDate = !endDateFilter || expDateStr <= endDateFilter;
      const matchesDateRange = matchesStartDate && matchesEndDate;

      return matchesSearch && matchesCategory && matchesSubcategory && matchesDateRange;
    });
  }, [expenses, searchQuery, selectedCategoryFilter, selectedSubcategoryFilter, startDateFilter, endDateFilter]);

  const totalAmount = useMemo(() => {
    return filteredExpenses.reduce((sum, exp) => sum + exp.amount, 0);
  }, [filteredExpenses]);

  const averageAmount = useMemo(() => {
    if (filteredExpenses.length === 0) return 0;
    return totalAmount / filteredExpenses.length;
  }, [filteredExpenses, totalAmount]);

  // Category and Subcategory breakdown
  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, {
      categoryId: string;
      categoryName: string;
      totalAmount: number;
      count: number;
      subcategories: Map<string, { subcategoryId: string; subcategoryName: string; totalAmount: number; count: number }>;
      uncategorizedSubAmount: number;
      uncategorizedSubCount: number;
    }>();

    for (const exp of filteredExpenses) {
      const catId = exp.categoryId || 'unknown';
      const catName = exp.category?.name || t('common.uncategorized', { defaultValue: 'Uncategorized' });
      if (!map.has(catId)) {
        map.set(catId, {
          categoryId: catId,
          categoryName: catName,
          totalAmount: 0,
          count: 0,
          subcategories: new Map(),
          uncategorizedSubAmount: 0,
          uncategorizedSubCount: 0,
        });
      }
      const catEntry = map.get(catId)!;
      catEntry.totalAmount += exp.amount;
      catEntry.count += 1;

      if (exp.subcategoryId && exp.subcategory) {
        if (!catEntry.subcategories.has(exp.subcategoryId)) {
          catEntry.subcategories.set(exp.subcategoryId, {
            subcategoryId: exp.subcategoryId,
            subcategoryName: exp.subcategory.name,
            totalAmount: 0,
            count: 0,
          });
        }
        const subEntry = catEntry.subcategories.get(exp.subcategoryId)!;
        subEntry.totalAmount += exp.amount;
        subEntry.count += 1;
      } else {
        catEntry.uncategorizedSubAmount += exp.amount;
        catEntry.uncategorizedSubCount += 1;
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.totalAmount - a.totalAmount)
      .map((cat) => ({
        ...cat,
        subcategoriesList: Array.from(cat.subcategories.values()).sort((a, b) => b.totalAmount - a.totalAmount),
      }));
  }, [filteredExpenses, t]);

  const paginatedExpenses = useMemo(() => {
    const start = currentPage * PAGE_SIZE;
    return filteredExpenses.slice(start, start + PAGE_SIZE);
  }, [filteredExpenses, currentPage]);

  const filteredCategories = useMemo(() => {
    return categories.filter((cat) => {
      if (!categorySearchQuery) return true;
      const query = categorySearchQuery.toLowerCase();
      return (
        cat.name.toLowerCase().includes(query) ||
        (cat.description && cat.description.toLowerCase().includes(query))
      );
    });
  }, [categories, categorySearchQuery]);

  const paginatedCategories = useMemo(() => {
    const start = categoryCurrentPage * PAGE_SIZE;
    return filteredCategories.slice(start, start + PAGE_SIZE);
  }, [filteredCategories, categoryCurrentPage]);

  return (
    <div className="page-container" style={{ padding: 'clamp(1rem, 3vw, 2rem)', maxWidth: '1400px', margin: '0 auto' }}>
      {/* Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            {t('expenses.title')}
          </h1>
          <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            {t('expenses.subtitle')}
          </p>
        </div>

        <div className="tab-navigation" style={{ display: 'flex', gap: '0.5rem', backgroundColor: 'var(--bg-light)', padding: '0.25rem', borderRadius: '8px' }}>
          <button
            className={`btn ${activeTab === 'EXPENSES' ? 'btn--primary' : 'btn--ghost'}`}
            onClick={() => setActiveTab('EXPENSES')}
            style={{ padding: '0.5rem 1rem', borderRadius: '6px' }}
          >
            <DollarSign size={16} style={{ marginRight: '0.5rem' }} />
            {t('expenses.expensesTab')}
          </button>
          <button
            className={`btn ${activeTab === 'CATEGORIES' ? 'btn--primary' : 'btn--ghost'}`}
            onClick={() => setActiveTab('CATEGORIES')}
            style={{ padding: '0.5rem 1rem', borderRadius: '6px' }}
          >
            <Layers size={16} style={{ marginRight: '0.5rem' }} />
            {t('expenses.categoriesTab')}
          </button>
        </div>
      </header>

      {/* EXPENSES TAB */}
      {activeTab === 'EXPENSES' && (
        <div>
          {/* Action & Search Bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
            {canCreate && (
              <button className="btn btn--primary" onClick={handleOpenCreateExpense} style={{ height: '38px' }}>
                <Plus size={18} />
                <span>{t('expenses.addExpense')}</span>
              </button>
            )}

            <div className="search-input-wrap" style={{ minWidth: '260px', maxWidth: '380px', width: '100%' }}>
              <Search size={16} className="search-input__icon" />
              <input
                type="text"
                className="form-input search-input"
                placeholder={t('common.search')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: '100%', height: '38px' }}
              />
              {searchQuery && (
                <button className="search-input__clear" onClick={() => setSearchQuery('')}>
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Filters toolbar */}
          <div className="table-toolbar" style={{ gap: '1rem', marginBottom: '1.5rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="table-toolbar__filters" style={{ display: 'flex', gap: '0.875rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {/* Category Filter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  {t('expenses.fields.category')}:
                </span>
                <select
                  className="form-input"
                  value={selectedCategoryFilter}
                  onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                  style={{ height: '38px', borderRadius: '8px', minWidth: '150px' }}
                >
                  <option value="ALL">{t('common.all')}</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              {/* Subcategory Filter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  {t('expenses.fields.subcategory', { defaultValue: 'Subcategory' })}:
                </span>
                <select
                  className="form-input"
                  value={selectedSubcategoryFilter}
                  onChange={(e) => setSelectedSubcategoryFilter(e.target.value)}
                  style={{ height: '38px', borderRadius: '8px', minWidth: '150px' }}
                  disabled={availableSubcategoriesForFilter.length === 0}
                >
                  <option value="ALL">{t('common.all')}</option>
                  {availableSubcategoriesForFilter.map((sub) => (
                    <option key={sub.id} value={sub.id}>{sub.name}</option>
                  ))}
                </select>
              </div>

              {/* Date Range Picker */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                  {t('expenses.dateFilters.dateRangeLabel', { defaultValue: 'Date Range' })}:
                </span>
                <DateRangePicker
                  showLabel={false}
                  startDate={startDateFilter}
                  endDate={endDateFilter}
                  presetType={datePreset}
                  onChange={(start, end, preset) => {
                    setStartDateFilter(start);
                    setEndDateFilter(end);
                    setDatePreset(preset);
                  }}
                />
              </div>

              {/* Spend Breakdown Toggle */}
              <button
                type="button"
                className={`btn ${showBreakdown ? 'btn--primary' : 'btn--secondary'}`}
                onClick={() => setShowBreakdown((prev) => !prev)}
                style={{ height: '38px', padding: '0 1rem', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                title={t('expenses.breakdown.title', { defaultValue: 'Category & Subcategory Breakdown' })}
              >
                <PieChart size={16} />
                <span>{t('expenses.breakdown.button', { defaultValue: 'Breakdown' })}</span>
              </button>

              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setSelectedCategoryFilter('ALL');
                  setSelectedSubcategoryFilter('ALL');
                  const range = getInitialThisMonthRange();
                  setStartDateFilter(range.start);
                  setEndDateFilter(range.end);
                  setDatePreset('thisMonth');
                  setSearchQuery('');
                }}
                style={{ height: '38px', padding: '0 1.25rem', borderRadius: '8px' }}
              >
                {t('common.reset')}
              </button>
            </div>
          </div>

          {/* KPI Widgets Grid - Placed BELOW the filter section */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '1.25rem', marginBottom: '2rem' }}>
            {/* Card: Total Expenses */}
            <div style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '1.25rem',
              boxShadow: 'var(--shadow-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
            }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--danger)',
              }}>
                <DollarSign size={24} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('expenses.totalExpenses')}
                </span>
                <h3 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {formatPrice(totalAmount)}
                </h3>
              </div>
            </div>

            {/* Card: Average Expense */}
            <div style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '1.25rem',
              boxShadow: 'var(--shadow-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
            }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                backgroundColor: 'rgba(59, 130, 246, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-primary)',
              }}>
                <TrendingDown size={24} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('expenses.averageExpense')}
                </span>
                <h3 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {formatPrice(averageAmount)}
                </h3>
              </div>
            </div>

            {/* Card: Expense Count */}
            <div style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '1.25rem',
              boxShadow: 'var(--shadow-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
            }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--success)',
              }}>
                <Layers size={24} />
              </div>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {t('expenses.expenseCount')}
                </span>
                <h3 style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--text-heading)', margin: '2px 0 0 0' }}>
                  {filteredExpenses.length}
                </h3>
              </div>
            </div>
          </div>

          {/* Spend Breakdown Panel (Category & Subcategory) */}
          {showBreakdown && (
            <div style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '1.5rem',
              marginBottom: '2rem',
              boxShadow: 'var(--shadow-sm)',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <PieChart size={20} style={{ color: 'var(--primary)' }} />
                  <h3 style={{ fontSize: '1.125rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                    {t('expenses.breakdown.title', { defaultValue: 'Expense Breakdown by Category & Subcategory' })}
                  </h3>
                </div>
                <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  {t('expenses.breakdown.totalFiltered', { defaultValue: 'Total' })}: <strong style={{ color: 'var(--text-primary)' }}>{formatPrice(totalAmount)}</strong>
                </span>
              </div>

              {categoryBreakdown.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                  {t('expenses.messages.noExpenses')}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {categoryBreakdown.map((item) => {
                    const pct = totalAmount > 0 ? ((item.totalAmount / totalAmount) * 100).toFixed(1) : '0';
                    return (
                      <div
                        key={item.categoryId}
                        style={{
                          backgroundColor: 'var(--bg-light)',
                          border: '1px solid var(--border)',
                          borderRadius: '10px',
                          padding: '1rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span style={{ fontWeight: 700, fontSize: '0.9375rem', color: 'var(--text-primary)' }}>
                              {item.categoryName}
                            </span>
                            <span className="badge badge--neutral" style={{ fontSize: '0.75rem' }}>
                              {item.count} {item.count === 1 ? t('expenses.singleCount', { defaultValue: 'expense' }) : t('expenses.multipleCount', { defaultValue: 'expenses' })}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                              {pct}%
                            </span>
                            <span style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--text-primary)' }}>
                              {formatPrice(item.totalAmount)}
                            </span>
                          </div>
                        </div>

                        {/* Progress Bar */}
                        <div style={{
                          width: '100%',
                          height: '6px',
                          backgroundColor: 'var(--border)',
                          borderRadius: '3px',
                          overflow: 'hidden',
                          marginBottom: item.subcategoriesList.length > 0 || item.uncategorizedSubCount > 0 ? '0.75rem' : '0',
                        }}>
                          <div style={{
                            width: `${pct}%`,
                            height: '100%',
                            backgroundColor: 'var(--primary)',
                            borderRadius: '3px',
                          }} />
                        </div>

                        {/* Subcategory Rows */}
                        {(item.subcategoriesList.length > 0 || item.uncategorizedSubCount > 0) && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', paddingLeft: '0.75rem', borderLeft: '2px solid var(--border)' }}>
                            {item.subcategoriesList.map((sub) => {
                              const subPct = item.totalAmount > 0 ? ((sub.totalAmount / item.totalAmount) * 100).toFixed(0) : '0';
                              return (
                                <div key={sub.subcategoryId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8125rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', color: 'var(--text-secondary)' }}>
                                    <Tag size={12} style={{ opacity: 0.6 }} />
                                    <span>{sub.subcategoryName}</span>
                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>({sub.count})</span>
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{subPct}%</span>
                                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{formatPrice(sub.totalAmount)}</span>
                                  </div>
                                </div>
                              );
                            })}
                            {item.uncategorizedSubCount > 0 && (
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                                <span>{t('expenses.breakdown.noSubcategory', { defaultValue: 'Other / No subcategory' })} ({item.uncategorizedSubCount})</span>
                                <span style={{ fontWeight: 600 }}>{formatPrice(item.uncategorizedSubAmount)}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Data Table */}
          <div className="data-table-wrap" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden' }}>
            {loading ? (
              <div className="loading-state" style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
                <Loader2 size={36} className="spinner" />
              </div>
            ) : filteredExpenses.length === 0 ? (
              <div className="empty-state" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                <DollarSign size={48} style={{ margin: '0 auto 1rem', opacity: 0.5 }} />
                <p>{t('expenses.messages.noExpenses')}</p>
              </div>
            ) : (
              <>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('expenses.fields.date')}</th>
                      <th>{t('expenses.fields.title')}</th>
                      <th>{t('expenses.fields.category')}</th>
                      <th>{t('expenses.fields.amount')}</th>
                      <th>{t('expenses.fields.paymentMethod')}</th>
                      <th>{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedExpenses.map((exp) => (
                      <tr key={exp.id}>
                        <td style={{ fontWeight: 500 }}>{formatDate(exp.date)}</td>
                        <td>
                          <div className="cell-primary" style={{ fontWeight: 600 }}>{exp.title}</div>
                          {exp.description && <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{exp.description}</div>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                            <span className="badge badge--neutral" style={{ fontWeight: 500 }}>{exp.category?.name || '-'}</span>
                            {exp.subcategory && (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px',
                                fontSize: '0.75rem',
                                color: 'var(--text-secondary)',
                                backgroundColor: 'var(--bg-light)',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                border: '1px solid var(--border)',
                              }}>
                                <Tag size={10} style={{ opacity: 0.7 }} />
                                {exp.subcategory.name}
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{formatPrice(exp.amount)}</td>
                        <td>{exp.paymentMethod}</td>
                        <td>
                          <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                            <button

                              className="btn-action btn-action--primary" onClick={() => handleOpenViewExpense(exp)}
                              title={t('common.view')}
                            >
                              <Eye size={16} />
                            </button>
                            <button

                              className="btn-action btn-action--edit" onClick={() => handleOpenEditExpense(exp)}
                              title={t('common.edit')}
                            >
                              <Edit2 size={16} />
                            </button>
                            {canDelete && (
                              <button
                                className="btn-action btn-action--danger"
                                onClick={() => handleOpenDeleteExpense(exp)}
                                title={t('common.delete')}
                              >
                                <Trash2 size={16} style={{ color: 'var(--danger)' }} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination
                  currentPage={currentPage}
                  totalItems={filteredExpenses.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCurrentPage}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {activeTab === 'CATEGORIES' && (
        <div style={{ maxWidth: '900px', margin: '0 auto' }}>
          {canCreate && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
              <button className="btn btn--primary" onClick={handleOpenCategoryCreateModal}>
                <Plus size={18} />
                <span>{t('expenses.addCategory')}</span>
              </button>
            </div>
          )}

          {/* Category Toolbar */}
          <div className="table-toolbar" style={{ gap: '1rem', marginBottom: '1.5rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="search-input-wrap" style={{ flexGrow: 1 }}>
              <Search size={16} className="search-input__icon" />
              <input
                type="text"
                className="form-input search-input"
                placeholder={t('common.search')}
                value={categorySearchQuery}
                onChange={(e) => setCategorySearchQuery(e.target.value)}
                style={{ width: '100%', height: '38px' }}
              />
              {categorySearchQuery && (
                <button className="search-input__clear" onClick={() => setCategorySearchQuery('')}>
                  <X size={14} />
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setCategorySearchQuery('')}
              style={{ height: '38px', padding: '0 1.25rem', borderRadius: '8px' }}
            >
              {t('common.reset')}
            </button>
          </div>

          {/* Categories Grid Table UI */}
          <div>
            {loading ? (
              <div className="loading-state" style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
                <Loader2 size={36} className="spinner" />
              </div>
            ) : filteredCategories.length === 0 ? (
              <div className="empty-state" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-muted)' }}>
                <Layers size={48} style={{ margin: '0 auto 1rem', opacity: 0.5 }} />
                <p>{t('expenses.messages.noCategories')}</p>
              </div>
            ) : (
              <>
                <div className="data-table-wrap" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '12px', overflow: 'hidden' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ width: '40px' }}></th>
                        <th>{t('expenses.fields.categoryName')}</th>
                        <th>{t('expenses.fields.categoryDescription')}</th>
                        <th>{t('expenses.subcategories.title', { defaultValue: 'Subcategories' })}</th>
                        <th>{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedCategories.map((cat) => {
                        const isExpanded = expandedCategoryIds.includes(cat.id);
                        const subCount = cat.subcategories?.length || 0;
                        return (
                          <React.Fragment key={cat.id}>
                            <tr style={{ backgroundColor: isExpanded ? 'var(--bg-light)' : undefined }}>
                              <td>
                                <button
                                  type="button"
                                  onClick={() => toggleExpandCategory(cat.id)}
                                  className="btn-action"
                                  title={isExpanded ? t('common.collapse', { defaultValue: 'Collapse' }) : t('common.expand', { defaultValue: 'Expand' })}
                                  style={{ padding: '4px', cursor: 'pointer' }}
                                >
                                  {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                </button>
                              </td>
                              <td style={{ fontWeight: 600 }}>{cat.name}</td>
                              <td>{cat.description || '-'}</td>
                              <td>
                                <span className="badge badge--neutral" style={{ fontSize: '0.75rem' }}>
                                  {subCount} {subCount === 1 ? t('expenses.subcategories.singular', { defaultValue: 'subcategory' }) : t('expenses.subcategories.plural', { defaultValue: 'subcategories' })}
                                </span>
                              </td>
                              <td>
                                <div style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center' }}>
                                  {canCreate && (
                                    <button
                                      className="btn-action"
                                      onClick={() => handleOpenAddSubcategory(cat)}
                                      title={t('expenses.subcategories.addSubcategory', { defaultValue: 'Add Subcategory' })}
                                      style={{ color: 'var(--primary)' }}
                                    >
                                      <FolderPlus size={16} />
                                    </button>
                                  )}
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
                                      onClick={() => handleOpenDeleteCategory(cat)}
                                      title={t('common.delete')}
                                    >
                                      <Trash2 size={16} style={{ color: 'var(--danger)' }} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr style={{ backgroundColor: 'var(--bg-light)' }}>
                                <td colSpan={5} style={{ padding: '0.75rem 1rem 1.25rem 3rem' }}>
                                  <div style={{
                                    backgroundColor: 'var(--bg-surface)',
                                    border: '1px solid var(--border)',
                                    borderRadius: '8px',
                                    padding: '1rem',
                                  }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                      <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                        {t('expenses.subcategories.subcategoriesOf', { defaultValue: 'Subcategories of' })} <strong>{cat.name}</strong>
                                      </span>
                                      {canCreate && (
                                        <button
                                          type="button"
                                          className="btn btn--secondary btn--sm"
                                          onClick={() => handleOpenAddSubcategory(cat)}
                                          style={{ fontSize: '0.75rem', padding: '0.25rem 0.75rem', height: '28px' }}
                                        >
                                          <Plus size={14} />
                                          <span>{t('expenses.subcategories.addSubcategory', { defaultValue: 'Add Subcategory' })}</span>
                                        </button>
                                      )}
                                    </div>

                                    {(!cat.subcategories || cat.subcategories.length === 0) ? (
                                      <p style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                        {t('expenses.subcategories.noSubcategoriesYet', { defaultValue: 'No subcategories yet. Click "Add Subcategory" to create one.' })}
                                      </p>
                                    ) : (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                        {cat.subcategories.map((sub) => (
                                          <div
                                            key={sub.id}
                                            style={{
                                              display: 'flex',
                                              justifyContent: 'space-between',
                                              alignItems: 'center',
                                              padding: '0.5rem 0.75rem',
                                              backgroundColor: 'var(--bg-light)',
                                              border: '1px solid var(--border)',
                                              borderRadius: '6px',
                                            }}
                                          >
                                            <div>
                                              <span style={{ fontWeight: 600, fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                                                {sub.name}
                                              </span>
                                              {sub.description && (
                                                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '0.5rem' }}>
                                                  — {sub.description}
                                                </span>
                                              )}
                                            </div>
                                            <div style={{ display: 'inline-flex', gap: '0.375rem' }}>
                                              <button
                                                className="btn-action btn-action--edit"
                                                onClick={() => handleOpenEditSubcategory(sub, cat)}
                                                title={t('common.edit')}
                                                style={{ padding: '2px' }}
                                              >
                                                <Edit2 size={14} />
                                              </button>
                                              {canDelete && (
                                                <button
                                                  className="btn-action btn-action--danger"
                                                  onClick={() => handleOpenDeleteSubcategory(sub)}
                                                  title={t('common.delete')}
                                                  style={{ padding: '2px' }}
                                                >
                                                  <Trash2 size={14} style={{ color: 'var(--danger)' }} />
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  currentPage={categoryCurrentPage}
                  totalItems={filteredCategories.length}
                  pageSize={PAGE_SIZE}
                  onPageChange={setCategoryCurrentPage}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* EXPENSE FORM MODAL OVERLAY */}
      {showExpenseModal && (
        <div className="modal-overlay" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '800px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {editingExpense ? t('expenses.editExpense') : t('expenses.addExpense')}
              </h3>
              <button className="btn btn--icon btn--ghost" onClick={() => setShowExpenseModal(false)} style={{ padding: 0 }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
              {/* Row 1: Date, Title */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1.25rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                    {t('expenses.fields.date')} *
                  </label>
                  <input
                    type="date"
                    className={`form-input ${formErrors.date ? 'form-input--error' : ''}`}
                    value={expenseForm.date}
                    onChange={(e) => setExpenseForm({ ...expenseForm, date: e.target.value })}
                    required
                    style={{ width: '100%' }}
                  />
                  {formErrors.date && <span className="form-error">{formErrors.date}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                    {t('expenses.fields.title')} *
                  </label>
                  <input
                    type="text"
                    className={`form-input ${formErrors.title ? 'form-input--error' : ''}`}
                    placeholder={t('expenses.placeholders.enterTitle')}
                    value={expenseForm.title}
                    onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
                    required
                    style={{ width: '100%' }}
                  />
                  {formErrors.title && <span className="form-error">{formErrors.title}</span>}
                </div>
              </div>

              {/* Row 2: Category, Subcategory */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1.25rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                    {t('expenses.fields.category')} *
                  </label>
                  <select
                    className={`form-input ${formErrors.categoryId ? 'form-input--error' : ''}`}
                    value={expenseForm.categoryId}
                    onChange={(e) => setExpenseForm({ ...expenseForm, categoryId: e.target.value, subcategoryId: '' })}
                    required
                    style={{ width: '100%' }}
                  >
                    <option value="">{t('expenses.placeholders.selectCategory')}</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                  {formErrors.categoryId && <span className="form-error">{formErrors.categoryId}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                    {t('expenses.fields.subcategory', { defaultValue: 'Subcategory' })}
                  </label>
                  <select
                    className="form-input"
                    value={expenseForm.subcategoryId}
                    onChange={(e) => setExpenseForm({ ...expenseForm, subcategoryId: e.target.value })}
                    disabled={!expenseForm.categoryId || availableSubcategoriesForForm.length === 0}
                    style={{ width: '100%' }}
                  >
                    <option value="">
                      {!expenseForm.categoryId
                        ? t('expenses.placeholders.selectCategoryFirst', { defaultValue: 'Select category first' })
                        : availableSubcategoriesForForm.length === 0
                        ? t('expenses.placeholders.noSubcategories', { defaultValue: 'No subcategories available' })
                        : t('expenses.placeholders.selectSubcategory', { defaultValue: 'Select subcategory (optional)' })}
                    </option>
                    {availableSubcategoriesForForm.map((sub) => (
                      <option key={sub.id} value={sub.id}>{sub.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Description Textarea */}
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                  {t('expenses.fields.description')}
                </label>
                <textarea
                  className="form-input"
                  rows={3}
                  placeholder={t('expenses.placeholders.enterDescription')}
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>

              {/* Row 3: Amount, Payment Method */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '1.25rem' }}>
                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                    {t('expenses.fields.amount')} *
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <span style={{ position: 'absolute', left: '1rem', color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.875rem' }}>
                      MXN
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      className={`form-input ${formErrors.amount ? 'form-input--error' : ''}`}
                      placeholder={t('expenses.placeholders.enterAmount')}
                      value={expenseForm.amount}
                      onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                      required
                      style={{ width: '100%', paddingLeft: '3.5rem' }}
                    />
                  </div>
                  {formErrors.amount && <span className="form-error">{formErrors.amount}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                    {t('expenses.fields.paymentMethod')} *
                  </label>
                  <select
                    className={`form-input ${formErrors.paymentMethod ? 'form-input--error' : ''}`}
                    value={expenseForm.paymentMethod}
                    onChange={(e) => setExpenseForm({ ...expenseForm, paymentMethod: e.target.value })}
                    required
                    style={{ width: '100%' }}
                  >
                    {paymentMethods.length === 0 ? (
                      <option value="">{t('common.noData', { defaultValue: 'No payment methods available' })}</option>
                    ) : (
                      <>
                        {expenseForm.paymentMethod && !paymentMethods.some((pm) => pm.name === expenseForm.paymentMethod) && (
                          <option value={expenseForm.paymentMethod}>{expenseForm.paymentMethod}</option>
                        )}
                        {paymentMethods.map((pm) => (
                          <option key={pm.id} value={pm.name}>
                            {pm.name}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                  {formErrors.paymentMethod && <span className="form-error">{formErrors.paymentMethod}</span>}
                </div>
              </div>

              {/* Form Buttons */}
              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                <button type="button" className="btn btn--secondary" onClick={() => setShowExpenseModal(false)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={savingExpense}>
                  {savingExpense ? <Loader2 size={16} className="spinner" /> : null}
                  <span>{editingExpense ? t('common.saveChanges') : t('common.submit')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW EXPENSE MODAL */}
      {showViewExpenseModal && viewingExpense && (
        <div className="modal-overlay" onClick={() => setShowViewExpenseModal(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '600px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--danger)',
                }}>
                  <DollarSign size={22} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                    {t('expenses.viewExpense', { defaultValue: 'Expense Details' })}
                  </h3>
                </div>
              </div>
              <button className="btn btn--icon btn--ghost" onClick={() => setShowViewExpenseModal(false)} style={{ padding: 0 }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Header banner with Title & Amount */}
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
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                    {t('expenses.fields.title')}
                  </span>
                  <h4 style={{ margin: '0.25rem 0 0', fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {viewingExpense.title}
                  </h4>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                    {t('expenses.fields.amount')}
                  </span>
                  <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--danger)', marginTop: '0.15rem' }}>
                    {formatPrice(viewingExpense.amount)}
                  </div>
                </div>
              </div>

              {/* Details Grid */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))',
                gap: '1.25rem',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                padding: '1.25rem',
              }}>
                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('expenses.fields.date')}
                  </span>
                  <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                    {formatDate(viewingExpense.date)}
                  </p>
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('expenses.fields.category')}
                  </span>
                  <div style={{ marginTop: '0.25rem', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                    <span className="badge badge--neutral" style={{ fontWeight: 600, fontSize: '0.8125rem' }}>
                      {viewingExpense.category?.name || '-'}
                    </span>
                    {viewingExpense.subcategory && (
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '0.75rem',
                        color: 'var(--text-secondary)',
                        backgroundColor: 'var(--bg-light)',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        border: '1px solid var(--border)',
                      }}>
                        <Tag size={12} />
                        {viewingExpense.subcategory.name}
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                    {t('expenses.fields.paymentMethod')}
                  </span>
                  <div style={{ marginTop: '0.25rem' }}>
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: '3px 10px',
                      borderRadius: '6px',
                      backgroundColor: 'var(--bg-light)',
                      border: '1px solid var(--border)',
                      fontSize: '0.8125rem',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                    }}>
                      💳 {viewingExpense.paymentMethod}
                    </span>
                  </div>
                </div>

                {viewingExpense.branch && (
                  <div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                      {t('expenses.fields.branch')}
                    </span>
                    <p style={{ margin: '0.25rem 0 0', fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                      {viewingExpense.branch.name}
                    </p>
                  </div>
                )}
              </div>

              {/* Description */}
              {viewingExpense.description && (
                <div style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  padding: '1.25rem',
                }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                    {t('expenses.fields.description')}
                  </span>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                    {viewingExpense.description}
                  </p>
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setShowViewExpenseModal(false)}
              >
                {t('common.close', { defaultValue: 'Close' })}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  setShowViewExpenseModal(false);
                  handleOpenEditExpense(viewingExpense);
                }}
              >
                <Edit2 size={16} />
                <span>{t('common.edit')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CATEGORY FORM MODAL */}
      {showCategoryModal && (
        <div className="modal-overlay" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '500px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h3 style={{ fontSize: '1.125rem', fontWeight: 600 }}>
                {editingCategory ? t('expenses.editCategory') : t('expenses.addCategory')}
              </h3>
              <button className="btn btn--icon btn--ghost" onClick={() => setShowCategoryModal(false)} style={{ padding: 0 }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                  {t('expenses.fields.categoryName')} *
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder={t('expenses.placeholders.enterCategoryName')}
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                  required
                  style={{ width: '100%' }}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                  {t('expenses.fields.categoryDescription')}
                </label>
                <textarea
                  className="form-input"
                  rows={3}
                  placeholder={t('expenses.placeholders.enterCategoryDescription')}
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                  style={{ width: '100%', resize: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                <button type="button" className="btn btn--secondary" onClick={() => setShowCategoryModal(false)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={categorySaving || !categoryForm.name.trim()}>
                  {categorySaving ? <Loader2 size={16} className="spinner" /> : null}
                  <span>{editingCategory ? t('common.saveChanges') : t('common.submit')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Expense Confirm Modal */}
      {showDeleteExpenseModal && expenseToDelete && (
        <div className="modal-overlay" onClick={() => !deletingExpense && setShowDeleteExpenseModal(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '400px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 className="modal__title" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('common.delete')}</h2>
              <button className="modal__close" onClick={() => !deletingExpense && setShowDeleteExpenseModal(false)} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '0 0 1.5rem 0', overflow: 'visible' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('expenses.messages.confirmDelete')}
                <br />
                <strong style={{ color: 'var(--danger)' }}>{expenseToDelete.title}</strong>
              </p>
            </div>
            <div className="modal__footer" style={{ padding: 0, border: 'none', marginTop: 0 }}>
              <button className="btn btn--ghost" onClick={() => setShowDeleteExpenseModal(false)} disabled={deletingExpense} style={{ marginRight: '0.75rem' }}>
                {t('common.cancel')}
              </button>
              <button className="btn btn--danger" onClick={handleConfirmDeleteExpense} disabled={deletingExpense}>
                {deletingExpense ? <Loader2 size={16} className="spinner" style={{ marginRight: '0.5rem' }} /> : <Trash2 size={16} style={{ marginRight: '0.5rem' }} />}
                <span>{t('common.delete')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Category Confirm Modal */}
      {showDeleteCategoryModal && categoryToDelete && (
        <div className="modal-overlay" onClick={() => !deletingCategory && setShowDeleteCategoryModal(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '400px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 className="modal__title" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('common.delete')}</h2>
              <button className="modal__close" onClick={() => !deletingCategory && setShowDeleteCategoryModal(false)} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '0 0 1.5rem 0', overflow: 'visible' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('expenses.messages.confirmDeleteCategory')}
                <br />
                <strong style={{ color: 'var(--danger)' }}>{categoryToDelete.name}</strong>
              </p>
            </div>
            <div className="modal__footer" style={{ padding: 0, border: 'none', marginTop: 0 }}>
              <button className="btn btn--ghost" onClick={() => setShowDeleteCategoryModal(false)} disabled={deletingCategory} style={{ marginRight: '0.75rem' }}>
                {t('common.cancel')}
              </button>
              <button className="btn btn--danger" onClick={handleConfirmDeleteCategory} disabled={deletingCategory}>
                {deletingCategory ? <Loader2 size={16} className="spinner" style={{ marginRight: '0.5rem' }} /> : <Trash2 size={16} style={{ marginRight: '0.5rem' }} />}
                <span>{t('common.delete')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category In Use Warning Modal */}
      {showCategoryInUseModal && (
        <div className="modal-overlay" onClick={() => setShowCategoryInUseModal(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '400px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 className="modal__title" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--warning)' }}>{t('common.warning')}</h2>
              <button className="modal__close" onClick={() => setShowCategoryInUseModal(false)} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '0 0 1.5rem 0', overflow: 'visible' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('expenses.messages.categoryDeleteError')}
              </p>
            </div>
            <div className="modal__footer" style={{ padding: 0, border: 'none', marginTop: 0 }}>
              <button className="btn btn--primary" onClick={() => setShowCategoryInUseModal(false)}>
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subcategory Form Modal */}
      {showSubcategoryModal && targetParentCategory && (
        <div className="modal-overlay" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '500px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <div>
                <h3 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
                  {editingSubcategory
                    ? t('expenses.subcategories.editSubcategory', { defaultValue: 'Edit Subcategory' })
                    : t('expenses.subcategories.addSubcategory', { defaultValue: 'Add Subcategory' })}
                </h3>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('expenses.subcategories.parentCategory', { defaultValue: 'Category' })}: <strong>{targetParentCategory.name}</strong>
                </p>
              </div>
              <button className="btn btn--icon btn--ghost" onClick={() => setShowSubcategoryModal(false)} style={{ padding: 0 }}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSubcategory} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                  {t('expenses.subcategories.name', { defaultValue: 'Subcategory Name' })} *
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder={t('expenses.subcategories.enterName', { defaultValue: 'Enter subcategory name' })}
                  value={subcategoryForm.name}
                  onChange={(e) => setSubcategoryForm({ ...subcategoryForm, name: e.target.value })}
                  required
                  style={{ width: '100%' }}
                  autoFocus
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600, fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>
                  {t('expenses.subcategories.description', { defaultValue: 'Description (optional)' })}
                </label>
                <textarea
                  className="form-input"
                  rows={3}
                  placeholder={t('expenses.subcategories.enterDescription', { defaultValue: 'Enter subcategory description' })}
                  value={subcategoryForm.description}
                  onChange={(e) => setSubcategoryForm({ ...subcategoryForm, description: e.target.value })}
                  style={{ width: '100%', resize: 'none' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
                <button type="button" className="btn btn--secondary" onClick={() => setShowSubcategoryModal(false)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn--primary" disabled={subcategorySaving || !subcategoryForm.name.trim()}>
                  {subcategorySaving ? <Loader2 size={16} className="spinner" /> : null}
                  <span>{editingSubcategory ? t('common.saveChanges') : t('common.submit')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Subcategory Confirm Modal */}
      {showDeleteSubcategoryModal && subcategoryToDelete && (
        <div className="modal-overlay" onClick={() => !deletingSubcategory && setShowDeleteSubcategoryModal(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, padding: '1rem' }}>
          <div className="modal" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '400px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 className="modal__title" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>{t('common.delete')}</h2>
              <button className="modal__close" onClick={() => !deletingSubcategory && setShowDeleteSubcategoryModal(false)} style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div className="modal__body" style={{ padding: '0 0 1.5rem 0', overflow: 'visible' }}>
              <p style={{ margin: 0, color: 'var(--text-primary)' }}>
                {t('expenses.subcategories.confirmDelete', { defaultValue: 'Are you sure you want to delete this subcategory?' })}
                <br />
                <strong style={{ color: 'var(--danger)' }}>{subcategoryToDelete.name}</strong>
              </p>
            </div>
            <div className="modal__footer" style={{ padding: 0, border: 'none', marginTop: 0 }}>
              <button className="btn btn--ghost" onClick={() => setShowDeleteSubcategoryModal(false)} disabled={deletingSubcategory} style={{ marginRight: '0.75rem' }}>
                {t('common.cancel')}
              </button>
              <button className="btn btn--danger" onClick={handleConfirmDeleteSubcategory} disabled={deletingSubcategory}>
                {deletingSubcategory ? <Loader2 size={16} className="spinner" style={{ marginRight: '0.5rem' }} /> : <Trash2 size={16} style={{ marginRight: '0.5rem' }} />}
                <span>{t('common.delete')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
