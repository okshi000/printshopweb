import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000/api';

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
  withCredentials: true,
});

// Add token to requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle 401 errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;

// Auth API
export const authApi = {
  login: (loginOrEmail: string, password: string) => 
    api.post('/login', { login: loginOrEmail, email: loginOrEmail, password }),
  logout: () => api.post('/logout'),
  me: () => api.get('/me'),
};

// Dashboard API
export const dashboardApi = {
  index: () => api.get('/dashboard'),
  stats: () => api.get('/dashboard'),
  charts: (days?: number) => api.get('/dashboard/charts', { params: { days } }),
};

// Customers API
export const customersApi = {
  list: (params?: Record<string, unknown>) => api.get('/customers', { params }),
  get: (id: number) => api.get(`/customers/${id}`),
  getById: (id: number) => api.get(`/customers/${id}`),
  create: (data: Record<string, unknown>) => api.post('/customers', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/customers/${id}`, data),
  delete: (id: number) => api.delete(`/customers/${id}`),
  transactions: (id: number) => api.get(`/customers/${id}/transactions`),
};

// Suppliers API
export const suppliersApi = {
  list: (params?: Record<string, unknown>) => api.get('/suppliers', { params }),
  statistics: (params?: Record<string, unknown>) => api.get('/suppliers/statistics', { params }),
  export: (params?: Record<string, unknown>) =>
    api.get('/suppliers/export', { params, responseType: 'blob' }),
  get: (id: number) => api.get(`/suppliers/${id}`),
  getById: (id: number) => api.get(`/suppliers/${id}`),
  create: (data: Record<string, unknown>) => api.post('/suppliers', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/suppliers/${id}`, data),
  delete: (id: number) => api.delete(`/suppliers/${id}`),
  addPayment: (id: number, data: Record<string, unknown>) => api.post(`/suppliers/${id}/payments`, data),
  updatePayment: (id: number, paymentId: number, data: Record<string, unknown>) =>
    api.put(`/suppliers/${id}/payments/${paymentId}`, data),
  deletePayment: (id: number, paymentId: number) =>
    api.delete(`/suppliers/${id}/payments/${paymentId}`),
  transactions: (id: number) => api.get(`/suppliers/${id}/transactions`),
  exportStatement: (id: number) =>
    api.get(`/suppliers/${id}/export`, { responseType: 'blob' }),
};

// Products API
export const productsApi = {
  list: (params?: Record<string, unknown>) => api.get('/products', { params }),
  get: (id: number) => api.get(`/products/${id}`),
  create: (data: Record<string, unknown>) => api.post('/products', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/products/${id}`, data),
  delete: (id: number) => api.delete(`/products/${id}`),
};

// Categories API
export const categoriesApi = {
  list: (params?: Record<string, unknown>) => api.get('/categories', { params }),
  create: (data: Record<string, unknown>) => api.post('/categories', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/categories/${id}`, data),
  delete: (id: number) => api.delete(`/categories/${id}`),
};

// Invoices API
export const invoicesApi = {
  list: (params?: Record<string, unknown>) => api.get('/invoices', { params }),
  get: (id: number) => api.get(`/invoices/${id}`),
  getById: (id: number) => api.get(`/invoices/${id}`),
  create: (data: Record<string, unknown>) => api.post('/invoices', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/invoices/${id}`, data),
  delete: (id: number) => api.delete(`/invoices/${id}`),
  updateStatus: (id: number, status: string) => api.patch(`/invoices/${id}/status`, { status }),
  addPayment: (id: number, data: Record<string, unknown>) => api.post(`/invoices/${id}/payments`, data),
  archive: (id: number) => api.post(`/invoices/${id}/archive`),
  unarchive: (id: number) => api.post(`/invoices/${id}/unarchive`),
  convertToFinal: (id: number) => api.post(`/invoices/${id}/convert-to-final`),
  statistics: (params?: Record<string, unknown>) => api.get('/invoices-statistics', { params }),
};

// Expenses API
export const expensesApi = {
  list: (params?: Record<string, unknown>) => api.get('/expenses', { params }),
  statistics: (params?: Record<string, unknown>) => api.get('/expenses/statistics', { params }),
  export: (params?: Record<string, unknown>) =>
    api.get('/expenses/export', { params, responseType: 'blob' }),
  create: (data: FormData | Record<string, unknown>) => {
    if (data instanceof FormData) {
      return api.post('/expenses', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post('/expenses', data);
  },
  update: (id: number, data: FormData | Record<string, unknown>) => {
    if (data instanceof FormData) {
      data.append('_method', 'PUT');
      return api.post(`/expenses/${id}`, data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.put(`/expenses/${id}`, data);
  },
  delete: (id: number) => api.delete(`/expenses/${id}`),
  types: () => api.get('/expense-types'),
  createType: (data: Record<string, unknown>) => api.post('/expense-types', data),
  updateType: (id: number, data: Record<string, unknown>) => api.put(`/expense-types/${id}`, data),
  deleteType: (id: number) => api.delete(`/expense-types/${id}`),
};

// Withdrawals API
export const withdrawalsApi = {
  list: (params?: Record<string, unknown>) => api.get('/withdrawals', { params }),
  create: (data: Record<string, unknown>) => api.post('/withdrawals', data),
  delete: (id: number) => api.delete(`/withdrawals/${id}`),
};

// Cash API
export const cashApi = {
  balance: () => api.get('/cash/balance'),
  movements: (params?: Record<string, unknown>) => api.get('/cash/movements', { params }),
  exportMovements: (params?: Record<string, unknown>) =>
    api.get('/cash/movements/export', { params, responseType: 'blob' }),
  transfer: (data: Record<string, unknown>) => api.post('/cash/transfer', data),
  setInitial: (data: Record<string, unknown>) => api.post('/cash/set-initial', data),
  adjust: (data: Record<string, unknown>) => api.post('/cash/adjust', data),
};

// Custodies API (العُهد)
export const custodiesApi = {
  list: (params?: Record<string, unknown>) => api.get('/custodies', { params }),
  create: (data: Record<string, unknown>) => api.post('/custodies', data),
  settle: (id: number, data: FormData | Record<string, unknown>) => {
    if (data instanceof FormData) {
      return api.post(`/custodies/${id}/settle`, data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post(`/custodies/${id}/settle`, data);
  },
  delete: (id: number) => api.delete(`/custodies/${id}`),
};

// Inventory API
export const inventoryApi = {
  list: (params?: Record<string, unknown>) => api.get('/inventory', { params }),
  get: (id: number) => api.get(`/inventory/${id}`),
  create: (data: Record<string, unknown>) => api.post('/inventory', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/inventory/${id}`, data),
  delete: (id: number) => api.delete(`/inventory/${id}`),
  addStock: (id: number, data: Record<string, unknown>) => api.post(`/inventory/${id}/add-stock`, data),
  removeStock: (id: number, data: Record<string, unknown>) => api.post(`/inventory/${id}/remove-stock`, data),
  movements: (params?: Record<string, unknown>) => api.get('/inventory-movements', { params }),
  addMovement: (data: Record<string, unknown>) => api.post('/inventory-movements', data),
};

// Debts API
export const debtsApi = {
  list: (params?: Record<string, unknown>) => api.get('/debts', { params }),
  get: (id: number) => api.get(`/debts/${id}`),
  create: (data: Record<string, unknown>) => api.post('/debts', data),
  delete: (id: number) => api.delete(`/debts/${id}`),
  repay: (id: number, data: Record<string, unknown>) => api.post(`/debts/${id}/repay`, data),
};

// Debt Accounts API
export const debtAccountsApi = {
  list: (params?: Record<string, unknown>) => api.get('/debt-accounts', { params }),
  all: () => api.get('/debt-accounts-all'),
  get: (id: number) => api.get(`/debt-accounts/${id}`),
  create: (data: Record<string, unknown>) => api.post('/debt-accounts', data),
  update: (id: number, data: Record<string, unknown>) => api.put(`/debt-accounts/${id}`, data),
  delete: (id: number) => api.delete(`/debt-accounts/${id}`),
};

// Activity Log API
export const activityApi = {
  list: (params?: Record<string, unknown>) => api.get('/activity-logs', { params }),
  get: (id: number) => api.get(`/activity-logs/${id}`),
};

// Reports API
export const reportsApi = {
  incomeStatement: (params?: Record<string, unknown>) => api.get('/reports/income-statement', { params }),
  balanceSheet: () => api.get('/reports/balance-sheet'),
  cashFlow: (params?: Record<string, unknown>) => api.get('/reports/cash-flow', { params }),
  salesByCustomer: (params?: Record<string, unknown>) => api.get('/reports/sales-by-customer', { params }),
  salesByProduct: (params?: Record<string, unknown>) => api.get('/reports/sales-by-product', { params }),
  getStats: (params?: Record<string, unknown>) => api.get('/reports/stats', { params }),
  getSalesChart: (params?: Record<string, unknown>) => api.get('/reports/sales-chart', { params }),
  getTopProducts: (params?: Record<string, unknown>) => api.get('/reports/top-products', { params }),
  getExpensesChart: (params?: Record<string, unknown>) => api.get('/reports/expenses-chart', { params }),
};

// Accountant API
export const accountantApi = {
  getDashboardStats: (params?: Record<string, unknown>) => api.get('/accountant/dashboard', { params }),
  getRevenueChart: (params?: Record<string, unknown>) => api.get('/accountant/revenue-chart', { params }),
  getExpenseChart: (params?: Record<string, unknown>) => api.get('/accountant/expense-chart', { params }),
  getIncomeStatement: (params?: Record<string, unknown>) => api.get('/accountant/income-statement', { params }),
  getBalanceSheet: (params?: Record<string, unknown>) => api.get('/accountant/balance-sheet', { params }),
  getAnalytics: (params?: Record<string, unknown>) => api.get('/accountant/analytics', { params }),
  getFinancialHealth: (params?: Record<string, unknown>) => api.get('/accountant/health', { params }),
};

// Kanban API
export interface KanbanCardItem {
  id: number;
  invoice_id: number;
  invoice_item_id: number | null;
  item_name: string;
  description: string | null;
  quantity: number;
  status: string;
  sort_order: number;
  notes: string | null;
  assigned_to: number | null;
  assigned_user?: { id: number; name: string; full_name?: string } | null;
  delivered_at: string | null;
  created_at: string;
  invoice_number?: string;
  customer_name?: string;
  customer_id?: number;
  delivery_date?: string | null;
  is_overdue: boolean;
  is_today: boolean;
  is_tomorrow: boolean;
  days_left: number | null;
  completion_stats: {
    total_items: number;
    in_office_count: number;
    delivered_count: number;
    ready_count: number;
    is_all_in_office: boolean;
    is_all_ready: boolean;
    is_all_delivered: boolean;
    completion_text: string;
  };
}

export interface KanbanColumnItem {
  id: number;
  key: string;
  title: string;
  color: string;
  icon: string;
  sort_order: number;
  is_initial: boolean;
  is_final: boolean;
  cards_count?: number;
}

export interface KanbanBoardResponse {
  columns_config: KanbanColumnItem[];
  stages: Record<string, string>;
  columns: Record<string, KanbanCardItem[]>;
  counts: Record<string, number> & {
    total: number;
    overdue: number;
  };
  customers: Array<{ id: number; name: string }>;
}

export const kanbanApi = {
  getBoard: (params?: Record<string, unknown>) => api.get<KanbanBoardResponse>('/kanban', { params }),
  updateCard: (id: number, data: { status: string; sort_order?: number; notes?: string; assigned_to?: number | null }) =>
    api.patch<{ message: string; card: KanbanCardItem }>(`/kanban/cards/${id}`, data),
  batchDeliver: (invoiceId: number) => api.post<{ message: string }>(`/kanban/invoices/${invoiceId}/batch-deliver`),
  syncMissing: () => api.post<{ message: string; synced_count: number }>('/kanban/sync'),
  getColumns: () => api.get<KanbanColumnItem[]>('/kanban/columns'),
  createColumn: (data: { title: string; key?: string; color?: string; icon?: string; is_initial?: boolean; is_final?: boolean }) =>
    api.post<{ message: string; column: KanbanColumnItem }>('/kanban/columns', data),
  updateColumn: (id: number, data: Partial<{ title: string; color: string; icon: string; is_initial: boolean; is_final: boolean; sort_order: number }>) =>
    api.put<{ message: string; column: KanbanColumnItem }>(`/kanban/columns/${id}`, data),
  deleteColumn: (id: number, fallbackColumnKey?: string) =>
    api.delete<{ message: string }>(`/kanban/columns/${id}`, { data: { fallback_column_key: fallbackColumnKey } }),
  reorderColumns: (columnIds: number[]) =>
    api.post<{ message: string; columns: KanbanColumnItem[] }>('/kanban/columns/reorder', { column_ids: columnIds }),
};

export const usersApi = {
  list: (params?: Record<string, unknown>) => api.get('/users', { params }),
};

// تصدير APIs التقارير
export * from './reports';
