export interface Customer {
  id: number;
  name: string;
  phone: string | null;
  phone2: string | null;
  whatsapp_name?: string | null;
  whatsapp_phone?: string | null;
  address: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  invoices_count?: number;
  invoices_sum_remaining_amount?: number;
  balance?: number;
}

export interface Supplier {
  id: number;
  name: string;
  type: 'printer' | 'designer' | 'service' | 'material' | 'other';
  type_label?: string;
  phone: string | null;
  email?: string | null;
  address: string | null;
  notes: string | null;
  total_debt: number;
  total_purchases?: number;
  total_paid?: number;
  balance_due?: number;
  payment_ratio?: number;
  costs_count?: number;
  invoices_count?: number;
  customers_count?: number;
  payments_count?: number;
  last_cost_date?: string | null;
  last_payment_date?: string | null;
  active_costs?: number;
  archived_costs?: number;
  delivered_costs?: number;
  pending_work_costs?: number;
  costs_on_paid_invoices?: number;
  costs_on_unpaid_invoices?: number;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface SupplierCostDetail {
  id: number;
  invoice_item_id: number;
  invoice_id: number;
  invoice_number: string;
  invoice_date: string;
  delivery_date?: string | null;
  invoice_status: string;
  is_archived: boolean;
  invoice_total: number;
  invoice_paid_amount: number;
  invoice_remaining_amount: number;
  invoice_payment_status: 'paid' | 'partial' | 'unpaid';
  customer_id: number | null;
  customer_name: string;
  customer_phone?: string | null;
  product_name: string;
  item_description?: string | null;
  quantity: number;
  unit_price: number;
  item_total_price: number;
  item_total_cost: number;
  item_profit: number;
  cost_type: string;
  amount: number;
  notes?: string | null;
  is_paid: boolean;
  covered_amount: number;
  uncovered_amount: number;
  coverage_status: 'paid' | 'partial' | 'unpaid';
  created_at: string;
}

export interface SupplierPaymentRecord {
  id: number;
  supplier_id: number;
  amount: number;
  payment_method: 'drawer' | 'vault' | 'bank' | 'cash' | string;
  method_label?: string;
  payment_date: string;
  notes?: string | null;
  settled_items?: number[];
  created_at: string;
}

export interface SupplierInvoiceSummary {
  invoice_id: number;
  invoice_number: string;
  invoice_date: string;
  invoice_status: string;
  is_archived: boolean;
  customer_id: number | null;
  customer_name: string;
  invoice_total: number;
  invoice_paid_amount: number;
  invoice_remaining_amount: number;
  invoice_payment_status: 'paid' | 'partial' | 'unpaid';
  supplier_cost_total: number;
  cost_share_percentage: number;
  items_count: number;
  cost_types: string[];
  products: string[];
  covered_amount: number;
  uncovered_amount: number;
  coverage_status: 'paid' | 'partial' | 'unpaid';
  items: SupplierCostDetail[];
}

export interface SupplierLedgerRow {
  uid: string;
  id: number;
  entry_type: 'cost' | 'payment';
  date: string;
  invoice_id: number | null;
  invoice_number: string | null;
  is_archived: boolean;
  invoice_status: string | null;
  customer_name: string | null;
  product_name: string | null;
  title: string;
  subtitle: string;
  debit: number;
  credit: number;
  running_balance: number;
  payment_method: string | null;
  method_label: string | null;
  notes?: string | null;
  coverage_status: string;
  created_at: string;
}

export interface SupplierDetailedProfile extends Supplier {
  costs: SupplierCostDetail[];
  payments: SupplierPaymentRecord[];
  invoices_summary: SupplierInvoiceSummary[];
  cost_types_breakdown: {
    cost_type: string;
    amount: number;
    count: number;
    invoices_count: number;
    covered_amount: number;
    uncovered_amount: number;
    percentage: number;
  }[];
  top_products: {
    product_name: string;
    amount: number;
    count: number;
    total_quantity: number;
    percentage: number;
  }[];
  top_customers: {
    customer_id: number | null;
    customer_name: string;
    invoices_count: number;
    supplier_cost_total: number;
    invoices_total: number;
    percentage: number;
  }[];
  payments_by_method: {
    method: string;
    label: string;
    amount: number;
    count: number;
    percentage: number;
  }[];
  monthly_activity: {
    month: string;
    label: string;
    costs: number;
    payments: number;
    net: number;
    costs_count: number;
    payments_count: number;
  }[];
  ledger: SupplierLedgerRow[];
  total_costs: number;
  paid_amount: number;
  remaining_amount: number;
  payment_ratio: number;
  analytics: {
    invoices_count: number;
    items_count: number;
    payments_count: number;
    customers_count: number;
    uncovered_items_count: number;
    covered_items_count: number;
    linked_invoices_revenue: number;
    supplier_share_of_revenue: number;
    average_cost_per_item: number;
    average_cost_per_invoice: number;
    average_payment_amount: number;
    active_costs: number;
    archived_costs: number;
    delivered_costs: number;
    pending_work_costs: number;
    costs_on_paid_invoices: number;
    costs_on_unpaid_invoices: number;
    last_cost_date: string | null;
    last_payment_date: string | null;
    first_activity_date: string | null;
    unallocated_credit: number;
  };
  treasury_balances: {
    drawer: number;
    vault: number;
    bank: number;
    total: number;
  };
}

export interface SupplierStatistics {
  total_suppliers: number;
  active_suppliers: number;
  inactive_suppliers: number;
  creditors_count: number;
  settled_suppliers_count: number;
  total_purchases: number;
  total_paid: number;
  total_debt: number;
  overall_payment_rate: number;
  total_cost_items: number;
  total_linked_invoices: number;
  total_payments_count: number;
  total_linked_revenue: number;
  average_cost_per_invoice: number;
  average_debt_per_creditor: number;
  periods: {
    today_costs: number;
    today_payments: number;
    week_costs: number;
    week_payments: number;
    month_costs: number;
    month_payments: number;
    prev_month_costs: number;
    prev_month_payments: number;
    month_costs_growth: number;
    month_payments_growth: number;
    filtered_costs: number;
    filtered_costs_count: number;
    filtered_payments: number;
    filtered_payments_count: number;
  };
  costs_status_breakdown: {
    active_costs: number;
    archived_costs: number;
    delivered_costs: number;
    in_progress_costs: number;
    ready_costs: number;
    new_costs: number;
    costs_on_paid_invoices: number;
    costs_on_partial_invoices: number;
    costs_on_unpaid_invoices: number;
  };
  by_type: {
    type: string;
    label: string;
    count: number;
    purchases: number;
    paid: number;
    debt: number;
    share_of_purchases: number;
    share_of_debt: number;
  }[];
  payments_by_method: {
    method: string;
    label: string;
    amount: number;
    count: number;
    percentage: number;
  }[];
  cost_types_breakdown: {
    cost_type: string;
    amount: number;
    count: number;
    suppliers_count: number;
    invoices_count: number;
    percentage: number;
  }[];
  top_creditors: {
    id: number;
    name: string;
    type: string;
    type_label: string;
    phone: string | null;
    total_debt: number;
    total_purchases: number;
    total_paid: number;
    payment_ratio: number;
    invoices_count: number;
    costs_count: number;
    percentage_of_debt: number;
    last_cost_date: string | null;
    last_payment_date: string | null;
  }[];
  top_by_volume: {
    id: number;
    name: string;
    type: string;
    type_label: string;
    total_purchases: number;
    total_paid: number;
    total_debt: number;
    payment_ratio: number;
    invoices_count: number;
    customers_count: number;
    percentage_of_purchases: number;
  }[];
  monthly_trend: {
    month: string;
    label: string;
    costs: number;
    payments: number;
    net_change: number;
    costs_count: number;
    payments_count: number;
  }[];
  recent_payments: {
    id: number;
    supplier_id: number;
    supplier_name: string;
    supplier_type_label: string;
    amount: number;
    payment_method: string;
    method_label: string;
    payment_date: string;
    notes: string | null;
    created_at: string;
  }[];
  recent_costs: {
    id: number;
    supplier_id: number;
    supplier_name: string;
    cost_type: string;
    amount: number;
    is_paid: boolean;
    invoice_id: number;
    invoice_number: string;
    invoice_date: string;
    invoice_status: string;
    is_archived: boolean;
    product_name: string;
    customer_name: string | null;
    created_at: string;
  }[];
  treasury_balances: {
    drawer: number;
    vault: number;
    bank: number;
    total: number;
  };
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  is_active: boolean;
  products_count?: number;
}

export interface Product {
  id: number;
  category_id: number | null;
  name: string;
  description: string | null;
  default_price: number | null;
  unit?: string;
  unit_price?: number | string;
  cost_price?: number | string;
  min_stock?: number;
  current_stock?: number;
  is_active: boolean;
  category?: Category;
}

export interface ItemCost {
  id: number;
  invoice_item_id: number;
  supplier_id: number | null;
  cost_type: string;
  amount: number;
  is_internal: boolean;
  notes: string | null;
  is_paid: boolean;
  supplier?: Supplier;
}

export interface InvoiceItem {
  id: number;
  invoice_id: number;
  product_id: number | null;
  product_name: string;
  description: string | null;
  quantity: number;
  unit_price: number;
  total_price: number;
  total_cost: number;
  profit: number;
  product?: Product;
  costs?: ItemCost[];
}

export interface InvoicePayment {
  id: number;
  invoice_id: number;
  amount: number;
  payment_method: 'cash' | 'bank';
  payment_type: 'deposit' | 'partial' | 'full';
  notes: string | null;
  created_at: string;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  customer_id: number;
  invoice_date: string;
  delivery_date: string | null;
  status: 'new' | 'in_progress' | 'ready' | 'delivered' | 'cancelled' | 'draft' | 'pending' | 'partial' | 'paid';
  is_archived?: boolean;
  archived_at?: string | null;
  is_proforma?: boolean;
  proforma_number?: string | null;
  subtotal: number;
  discount: number;
  total: number;
  total_cost: number;
  profit: number;
  paid_amount: number;
  remaining_amount: number;
  notes: string | null;
  created_at: string;
  customer?: Customer;
  items?: InvoiceItem[];
  payments?: InvoicePayment[];
}

export interface ExpenseType {
  id: number;
  name: string;
  description: string | null;
  is_active: boolean;
  expenses_count?: number;
  expenses_sum_amount?: number | string | null;
}

export interface Expense {
  id: number;
  expense_type_id: number;
  custody_id?: number | null;
  amount: number;
  description?: string | null;
  payment_method: 'drawer' | 'vault' | 'bank' | 'cash' | string;
  expense_date: string;
  notes: string | null;
  attachment?: string | null;
  attachment_url?: string | null;
  created_at?: string;
  expense_type?: ExpenseType;
  custody?: {
    id: number;
    employee_name: string;
    status: string;
  } | null;
  user?: User;
}

export interface ExpenseStatistics {
  overall_total: number;
  overall_count: number;
  today_total: number;
  today_count: number;
  week_total: number;
  week_count: number;
  month_total: number;
  month_count: number;
  prev_month_total: number;
  month_growth: number;
  filtered_total: number;
  filtered_count: number;
  filtered_average: number;
  direct_total: number;
  custody_total: number;
  by_method: {
    method: string;
    label: string;
    amount: number;
    count: number;
  }[];
  by_type: {
    type_id: number;
    type_name: string;
    amount: number;
    count: number;
    percentage: number;
  }[];
  treasury_balances: {
    drawer: number;
    vault: number;
    bank: number;
    total: number;
  };
}

export interface Withdrawal {
  id: number;
  user_id?: number;
  withdrawn_by: string;
  amount: number;
  source?: 'drawer' | 'vault' | 'bank' | 'cash' | string;
  reason?: string;
  payment_method: 'drawer' | 'vault' | 'bank' | 'cash' | string;
  withdrawal_date: string;
  notes: string | null;
  created_at?: string;
  user?: User;
}

export interface CashAccountSnapshot {
  drawer: number;
  vault: number;
  bank: number;
  total: number;
}

export interface CashLedgerReconciliation {
  is_synced: boolean;
  expected: CashAccountSnapshot;
  actual: CashAccountSnapshot;
  diff: CashAccountSnapshot;
  movements_count: number;
}

export interface CashBalance {
  drawer_balance?: number;
  vault_balance?: number;
  cash_balance: number;
  bank_balance: number;
  total_balance: number;
  open_custodies_total?: number;
  open_custodies_count?: number;
  today_in?: number;
  today_out?: number;
  ledger_reconciliation?: CashLedgerReconciliation;
  cash?: number;
  bank?: number;
}

export interface CashMovement {
  id: number;
  movement_type: string;
  type?: string;
  source: string;
  destination: string | null;
  amount: number;
  drawer_before?: number | null;
  vault_before?: number | null;
  bank_before?: number | null;
  drawer_after?: number | null;
  vault_after?: number | null;
  bank_after?: number | null;
  balances?: {
    before: CashAccountSnapshot;
    after: CashAccountSnapshot;
    delta: CashAccountSnapshot;
  };
  reference_type: string | null;
  reference_id: number | null;
  description: string | null;
  movement_date: string;
  created_at?: string;
}

export interface Custody {
  id: number;
  employee_name: string;
  user_id?: number | null;
  amount: number;
  spent_amount: number;
  returned_amount: number;
  status: 'open' | 'settled';
  source: string;
  purpose?: string | null;
  disbursed_at: string;
  settled_at?: string | null;
  expense_type_id?: number | null;
  expense_id?: number | null;
  settlement_notes?: string | null;
  receipt_attachment?: string | null;
  created_by?: number | null;
  settled_by?: number | null;
  created_at?: string;
  updated_at?: string;
  user?: { id: number; name: string; full_name?: string };
  expense_type?: { id: number; name: string };
  expense?: { id: number; amount: number; expense_date: string };
  creator?: { id: number; name: string };
  settler?: { id: number; name: string };
}

export interface InventoryItem {
  id: number;
  name: string;
  unit: string;
  current_quantity: number;
  minimum_quantity: number;
  unit_cost: number | null;
  notes: string | null;
  is_active: boolean;
}

export interface InventoryMovement {
  id: number;
  inventory_item_id: number;
  movement_type: 'in' | 'out';
  quantity: number;
  unit_cost: number | null;
  total_cost: number | null;
  movement_date: string;
  notes: string | null;
  inventory_item?: InventoryItem;
}

export interface DebtAccount {
  id: number;
  name: string;
  phone: string | null;
  notes: string | null;
  is_active: boolean;
  total_debt: number;
  total_paid: number;
  balance: number;
  debts_count?: number;
  active_debts_count?: number;
  debts?: Debt[];
  created_at: string;
  updated_at: string;
}

export interface Debt {
  id: number;
  debt_account_id: number | null;
  debt_account?: DebtAccount;
  debtor_name: string;
  source: 'cash' | 'bank';
  source_label?: string;
  description?: string;
  amount: number;
  paid_amount?: number;
  remaining_amount: number;
  status?: 'pending' | 'partial' | 'paid';
  debt_date: string;
  due_date: string | null;
  notes: string | null;
  is_paid: boolean;
  repayments?: DebtRepayment[];
}

export interface DebtRepayment {
  id: number;
  debt_id: number;
  amount: number;
  payment_method: 'cash' | 'bank';
  payment_date: string;
  notes: string | null;
}

export interface User {
  id: number;
  name: string;
  full_name: string;
  email: string;
  role: 'owner' | 'employee';
}

export interface ActivityLog {
  id: number;
  user_id: number;
  action?: string;
  action_type: string;
  entity_type?: string;
  module: string;
  record_id: number | null;
  description: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
  user?: User;
}

export interface InvoiceListSummary {
  filtered_count: number;
  filtered_total: number;
  filtered_paid: number;
  filtered_remaining: number;
  unpaid_count: number;
  partial_count: number;
  unpaid_or_partial_count: number;
  paid_count: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
  summary?: InvoiceListSummary;
}

// تصدير أنواع التقارير
export * from './reports';
