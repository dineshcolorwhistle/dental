import api from './api';

export interface InventoryCategory {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  status: string;
  productType: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryItem {
  id: string;
  tenantId: string;
  branchId: string | null;
  name: string;
  sku: string;
  categoryId: string;
  status: string;
  currentQuantity: number;
  minQuantity: number;
  unitPrice: number;
  brand: string | null;
  supplier: string | null;
  expiryDate: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  category: InventoryCategory;
  branch?: {
    id: string;
    name: string;
  } | null;
}

export interface CreateInventoryPayload {
  name: string;
  sku: string;
  categoryId: string;
  status: string;
  currentQuantity: number;
  minQuantity: number;
  unitPrice: number;
  brand?: string;
  supplier?: string;
  expiryDate?: string;
  description?: string;
  branchId?: string;
}

export interface UpdateInventoryPayload {
  name?: string;
  sku?: string;
  categoryId?: string;
  status?: string;
  currentQuantity?: number;
  minQuantity?: number;
  unitPrice?: number;
  brand?: string;
  supplier?: string;
  expiryDate?: string;
  description?: string;
  branchId?: string;
}

export interface InventoryAuditLogChange {
  field: string;
  label: string;
  oldValue: any;
  newValue: any;
}

export interface InventoryAuditLog {
  id: string;
  tenantId: string;
  itemId: string | null;
  itemName: string;
  itemSku: string | null;
  action: 'ITEM_CREATED' | 'ITEM_UPDATED' | 'STOCK_UPDATED' | 'STOCK_INCREASED' | 'ITEM_DELETED' | string;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  changes: InventoryAuditLogChange[] | null;
  quantityBefore: number | null;
  quantityAfter: number | null;
  quantityChange: number | null;
  notes: string | null;
  createdAt: string;
  item?: {
    id: string;
    name: string;
    sku: string;
    status: string;
    currentQuantity: number;
    category?: { id: string; name: string };
  } | null;
}

export interface InventoryAuditLogResponse {
  data: InventoryAuditLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const inventoryService = {
  // Categories
  getCategories: async (): Promise<InventoryCategory[]> => {
    const response = await api.get<InventoryCategory[]>('/inventory/categories');
    return response.data;
  },

  createCategory: async (payload: { name: string; description?: string; status?: string; productType?: string }): Promise<InventoryCategory> => {
    const response = await api.post<InventoryCategory>('/inventory/categories', payload);
    return response.data;
  },

  updateCategory: async (id: string, payload: { name: string; description?: string; status?: string; productType?: string }): Promise<InventoryCategory> => {
    const response = await api.patch<InventoryCategory>(`/inventory/categories/${id}`, payload);
    return response.data;
  },

  deleteCategory: async (id: string): Promise<void> => {
    await api.delete(`/inventory/categories/${id}`);
  },

  // Items
  getAllItems: async (filters?: {
    branchId?: string;
    categoryId?: string;
    status?: string;
  }): Promise<InventoryItem[]> => {
    const params = {
      ...(filters?.branchId && filters.branchId !== 'ALL' && { branchId: filters.branchId }),
      ...(filters?.categoryId && filters.categoryId !== 'ALL' && { categoryId: filters.categoryId }),
      ...(filters?.status && filters.status !== 'ALL' && { status: filters.status }),
    };
    const response = await api.get<InventoryItem[]>('/inventory', { params });
    return response.data;
  },

  getItemById: async (id: string): Promise<InventoryItem> => {
    const response = await api.get<InventoryItem>(`/inventory/${id}`);
    return response.data;
  },

  createItem: async (payload: CreateInventoryPayload): Promise<InventoryItem> => {
    const response = await api.post<InventoryItem>('/inventory', payload);
    return response.data;
  },

  updateItem: async (id: string, payload: UpdateInventoryPayload): Promise<InventoryItem> => {
    const response = await api.patch<InventoryItem>(`/inventory/${id}`, payload);
    return response.data;
  },

  increaseStock: async (id: string, quantityToAdd: number): Promise<InventoryItem> => {
    const response = await api.patch<InventoryItem>(`/inventory/${id}/increase-stock`, { quantityToAdd });
    return response.data;
  },

  deleteItem: async (id: string): Promise<void> => {
    await api.delete(`/inventory/${id}`);
  },

  // Audit Logs
  getAuditLogs: async (filters?: {
    itemId?: string;
    action?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<InventoryAuditLogResponse> => {
    const params = {
      ...(filters?.itemId && filters.itemId !== 'ALL' && { itemId: filters.itemId }),
      ...(filters?.action && filters.action !== 'ALL' && { action: filters.action }),
      ...(filters?.startDate && { startDate: filters.startDate }),
      ...(filters?.endDate && { endDate: filters.endDate }),
      ...(filters?.search && { search: filters.search }),
      ...(filters?.page !== undefined && { page: filters.page }),
      ...(filters?.limit !== undefined && { limit: filters.limit }),
    };
    const response = await api.get<InventoryAuditLogResponse>('/inventory/audit-logs', { params });
    return response.data;
  },

  getItemAuditLogs: async (
    itemId: string,
    filters?: {
      action?: string;
      startDate?: string;
      endDate?: string;
      page?: number;
      limit?: number;
    },
  ): Promise<InventoryAuditLogResponse> => {
    const params = {
      ...(filters?.action && filters.action !== 'ALL' && { action: filters.action }),
      ...(filters?.startDate && { startDate: filters.startDate }),
      ...(filters?.endDate && { endDate: filters.endDate }),
      ...(filters?.page !== undefined && { page: filters.page }),
      ...(filters?.limit !== undefined && { limit: filters.limit }),
    };
    const response = await api.get<InventoryAuditLogResponse>(`/inventory/${itemId}/audit-logs`, { params });
    return response.data;
  },
};
