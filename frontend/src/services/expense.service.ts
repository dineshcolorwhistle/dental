import api from './api';

export interface ExpenseSubcategory {
  id: string;
  tenantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  category?: {
    id: string;
    name: string;
  };
}

export interface ExpenseCategory {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  subcategories?: ExpenseSubcategory[];
}

export interface Expense {
  id: string;
  tenantId: string;
  branchId: string | null;
  categoryId: string;
  subcategoryId?: string | null;
  title: string;
  description: string | null;
  amount: number;
  date: string;
  paymentMethod: string;
  createdAt: string;
  updatedAt: string;
  category: ExpenseCategory;
  subcategory?: ExpenseSubcategory | null;
  branch?: {
    id: string;
    name: string;
  } | null;
}

export interface CreateExpensePayload {
  title: string;
  description?: string;
  amount: number;
  date: string;
  paymentMethod: string;
  categoryId: string;
  subcategoryId?: string | null;
  branchId?: string;
}

export interface CreateExpenseCategoryPayload {
  name: string;
  description?: string;
}

export interface CreateExpenseSubcategoryPayload {
  name: string;
  description?: string;
}

export interface ExpenseSummarySubcategoryItem {
  id: string | null;
  name: string;
  totalAmount: number;
  count: number;
  percentage: number;
}

export interface ExpenseSummaryCategoryItem {
  id: string;
  name: string;
  totalAmount: number;
  count: number;
  percentage: number;
  subcategories: ExpenseSummarySubcategoryItem[];
}

export interface ExpenseSummaryResponse {
  totalAmount: number;
  totalCount: number;
  categories: ExpenseSummaryCategoryItem[];
}

export const expenseService = {
  // Categories
  getCategories: async (): Promise<ExpenseCategory[]> => {
    const response = await api.get<ExpenseCategory[]>('/expenses/categories');
    return response.data;
  },

  createCategory: async (payload: CreateExpenseCategoryPayload): Promise<ExpenseCategory> => {
    const response = await api.post<ExpenseCategory>('/expenses/categories', payload);
    return response.data;
  },

  updateCategory: async (id: string, payload: CreateExpenseCategoryPayload): Promise<ExpenseCategory> => {
    const response = await api.patch<ExpenseCategory>(`/expenses/categories/${id}`, payload);
    return response.data;
  },

  deleteCategory: async (id: string): Promise<void> => {
    await api.delete(`/expenses/categories/${id}`);
  },

  // Subcategories
  getSubcategories: async (categoryId?: string): Promise<ExpenseSubcategory[]> => {
    const params = categoryId && categoryId !== 'ALL' ? { categoryId } : undefined;
    const response = await api.get<ExpenseSubcategory[]>('/expenses/subcategories', { params });
    return response.data;
  },

  getCategorySubcategories: async (categoryId: string): Promise<ExpenseSubcategory[]> => {
    const response = await api.get<ExpenseSubcategory[]>(`/expenses/categories/${categoryId}/subcategories`);
    return response.data;
  },

  createSubcategory: async (
    categoryId: string,
    payload: CreateExpenseSubcategoryPayload,
  ): Promise<ExpenseSubcategory> => {
    const response = await api.post<ExpenseSubcategory>(
      `/expenses/categories/${categoryId}/subcategories`,
      payload,
    );
    return response.data;
  },

  updateSubcategory: async (
    id: string,
    payload: CreateExpenseSubcategoryPayload,
  ): Promise<ExpenseSubcategory> => {
    const response = await api.patch<ExpenseSubcategory>(`/expenses/subcategories/${id}`, payload);
    return response.data;
  },

  deleteSubcategory: async (id: string): Promise<void> => {
    await api.delete(`/expenses/subcategories/${id}`);
  },

  // Expenses
  getAllExpenses: async (filters?: {
    branchId?: string;
    categoryId?: string;
    subcategoryId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }): Promise<Expense[]> => {
    const params = {
      ...(filters?.branchId && filters.branchId !== 'ALL' && { branchId: filters.branchId }),
      ...(filters?.categoryId && filters.categoryId !== 'ALL' && { categoryId: filters.categoryId }),
      ...(filters?.subcategoryId && filters.subcategoryId !== 'ALL' && { subcategoryId: filters.subcategoryId }),
      ...(filters?.startDate && { startDate: filters.startDate }),
      ...(filters?.endDate && { endDate: filters.endDate }),
      ...(filters?.search && { search: filters.search }),
    };
    const response = await api.get<Expense[]>('/expenses', { params });
    return response.data;
  },

  getSummary: async (filters?: {
    branchId?: string;
    categoryId?: string;
    subcategoryId?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<ExpenseSummaryResponse> => {
    const params = {
      ...(filters?.branchId && filters.branchId !== 'ALL' && { branchId: filters.branchId }),
      ...(filters?.categoryId && filters.categoryId !== 'ALL' && { categoryId: filters.categoryId }),
      ...(filters?.subcategoryId && filters.subcategoryId !== 'ALL' && { subcategoryId: filters.subcategoryId }),
      ...(filters?.startDate && { startDate: filters.startDate }),
      ...(filters?.endDate && { endDate: filters.endDate }),
    };
    const response = await api.get<ExpenseSummaryResponse>('/expenses/summary', { params });
    return response.data;
  },

  createExpense: async (payload: CreateExpensePayload): Promise<Expense> => {
    const response = await api.post<Expense>('/expenses', payload);
    return response.data;
  },

  updateExpense: async (id: string, payload: CreateExpensePayload): Promise<Expense> => {
    const response = await api.patch<Expense>(`/expenses/${id}`, payload);
    return response.data;
  },

  deleteExpense: async (id: string): Promise<void> => {
    await api.delete(`/expenses/${id}`);
  },
};
