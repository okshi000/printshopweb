// أنواع التقارير المالية

import type { TrendInfo, TimeSeriesData } from './common.types';

// تفصيل الخزائن
export interface CashBreakdown {
  drawer: number;
  vault: number;
  bank: number;
  total_cash_on_hand: number;
  total: number;
}

// الملخص المالي
export interface FinancialSummary {
  total_revenue: number;
  subtotal_revenue?: number;
  total_discounts?: number;
  invoice_count?: number;
  average_invoice?: number;
  collected_from_invoices?: number;
  uncollected_from_invoices?: number;
  actual_cash_collected?: number;
  collection_rate?: number;
  total_cogs?: number;
  gross_profit?: number;
  gross_margin?: number;
  total_expenses?: number;
  net_profit?: number;
  profit_margin?: number;
  total_withdrawals?: number;
  net_after_withdrawals?: number;
  supplier_payments_in_period?: number;
  supplier_payables?: number;
  customer_receivables?: number;
  other_debts?: number;
  total_debts: number;
  total_cash: number;
  cash_breakdown?: CashBreakdown;
  open_custodies?: number;
  revenue_growth?: number;
  cogs_growth?: number;
  gross_profit_growth?: number;
  expenses_growth?: number;
  profit_growth?: number;
  period: string | { start: string; end: string };
  previous_period?: {
    start: string;
    end: string;
    total_revenue: number;
    total_cogs?: number;
    total_expenses?: number;
    net_profit?: number;
  };
}

// بطاقات الملخص المالي
export interface FinancialSummaryCards {
  revenue: {
    value: number;
    trend: TrendInfo;
  };
  expenses: {
    value: number;
    trend: TrendInfo;
  };
  profit: {
    value: number;
    trend: TrendInfo;
  };
  cash: {
    value: number;
    trend: TrendInfo;
  };
}

// الإيرادات حسب الفترة
export interface RevenueByPeriod extends TimeSeriesData {
  period: string;
  date: string;
  revenue: number;
  collected?: number;
  cogs?: number;
  gross_profit?: number;
  expenses?: number;
  profit?: number;
  net_profit?: number;
  margin?: number;
  invoice_count: number;
}

// تفصيل المصروفات
export interface ExpenseBreakdown {
  category: string;
  category_id: number;
  amount: number;
  percentage: number;
  count: number;
  average: number;
}

// المصروفات حسب النوع
export interface ExpenseByType {
  type_id: number;
  type_name: string;
  total_amount: number;
  expense_count: number;
  percentage: number;
  average_amount: number;
  color?: string;
}

// اتجاه المصروفات
export interface ExpenseTrend {
  period: string;
  date: string;
  amount: number;
  count: number;
  categories: ExpenseBreakdown[];
}

// تقرير الأرباح والخسائر
export interface ProfitLossReport {
  period: string | { start: string; end: string };
  start_date?: string;
  end_date?: string;
  total_revenue?: number;
  cost_of_goods_sold: number;
  gross_profit: number;
  gross_margin: number;
  operating_expenses: number | { total: number; breakdown: ExpenseBreakdown[] };
  operating_profit?: number;
  operating_margin?: number;
  net_profit: number;
  net_margin: number;
  profit_growth?: number;
  message?: string;
}

export interface CogsByTypeItem {
  cost_type: string;
  amount: number;
  internal_amount: number;
  external_amount: number;
  count: number;
  percentage: number;
}

export interface ExpenseCategoryItem {
  category: string;
  amount: number;
  count: number;
  percentage: number;
}

// قائمة الدخل التفصيلية
export interface IncomeStatement {
  period: string;
  period_range?: { start: string; end: string };
  revenue: number;
  cost_of_sales?: number;
  gross_profit?: number;
  gross_margin?: number;
  operating_expenses?: number;
  operating_income?: number;
  other_income?: number;
  other_expenses?: number;
  net_income?: number;
  net_margin?: number;
  revenue_details?: {
    gross_sales: number;
    discounts: number;
    net_revenue: number;
    invoices_count: number;
    average_invoice: number;
    collected_amount: number;
    uncollected_amount: number;
  };
  cogs_details?: {
    total: number;
    internal_costs: number;
    external_costs: number;
    by_type: CogsByTypeItem[];
  };
  expenses_details?: {
    total: number;
    by_category: ExpenseCategoryItem[];
  };
  withdrawals?: {
    total: number;
    count: number;
  };
  retained_net_income?: number;
  comparison?: {
    previous_start: string;
    previous_end: string;
    previous_revenue: number;
    previous_cogs: number;
    previous_expenses: number;
    previous_net_income: number;
    revenue_change: number;
    expenses_change: number;
    profit_change: number;
  };
  message?: string;
}

// الميزانية العمومية
export interface BalanceSheet {
  date: string;
  assets: {
    current: {
      drawer?: number;
      vault?: number;
      cash_on_hand?: number;
      bank?: number;
      cash: number;
      customer_receivables?: number;
      other_receivables?: number;
      receivables: number;
      open_custodies?: number;
      inventory?: number;
      total: number;
    };
    fixed: {
      equipment: number;
      other: number;
      total: number;
    };
    total: number;
  };
  liabilities: {
    current: {
      payables?: number;
      debts: number;
      total: number;
    };
    total: number;
  };
  equity?: {
    capital: number;
    retained_earnings: number;
    total: number;
  };
  balance_check?: boolean;
}

export interface PaymentMethodStat {
  method: string;
  label: string;
  amount: number;
  count: number;
}

export interface UnpaidInvoiceItem {
  id: number;
  invoice_number: string;
  customer_name: string;
  invoice_date: string;
  total: number;
  paid_amount: number;
  remaining_amount: number;
  status: string;
}

export interface SupplierDebtItem {
  id: number;
  name: string;
  type?: string;
  phone?: string;
  total_debt: number;
}

export interface WithdrawalReportItem {
  id: number;
  withdrawn_by: string;
  amount: number;
  payment_method: string;
  withdrawal_date: string;
  notes?: string;
}

// مؤشرات الأداء المالي والذمم
export interface FinancialKPIs {
  collection_rate: number;
  average_invoice_value: number;
  current_ratio: number;
  quick_ratio: number;
  gross_profit_margin?: number;
  net_profit_margin?: number;
  operating_expense_ratio?: number;
  cogs_ratio?: number;
  collections_by_method: PaymentMethodStat[];
  expenses_by_method?: PaymentMethodStat[];
  top_unpaid_invoices: UnpaidInvoiceItem[];
  top_supplier_debts?: SupplierDebtItem[];
  withdrawals_list?: WithdrawalReportItem[];
  custodies_summary: {
    open_count: number;
    open_amount: number;
    settled_in_period_count: number;
    settled_in_period_spent: number;
  };
}

// بيانات الرسم البياني المالي
export interface FinancialChartData {
  labels: string[];
  datasets: {
    revenue: number[];
    expenses: number[];
    profit: number[];
  };
}

// فلاتر ربحية الفواتير
export interface InvoiceProfitabilityFilters {
  all_time?: boolean;
  start_date?: string;
  end_date?: string;
  search?: string;
  status?: string;
  payment_status?: 'all' | 'paid' | 'partial' | 'unpaid';
  profit_status?: 'all' | 'profitable' | 'loss' | 'zero_cost' | 'high_margin' | 'low_margin';
  include_archived?: boolean;
  sort_by?: 'invoice_date' | 'total' | 'total_cost' | 'profit' | 'profit_margin' | 'remaining_amount';
  sort_dir?: 'asc' | 'desc';
  group_by?: 'auto' | 'daily' | 'weekly' | 'monthly';
  excluded_ids?: string;
}

export interface InvoiceCostDetail {
  id: number;
  cost_type: string;
  amount: number;
  is_internal: boolean;
  supplier_name?: string | null;
  is_paid: boolean;
  notes?: string | null;
}

export interface InvoiceItemBreakdown {
  id: number;
  product_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  total_cost: number;
  profit: number;
  profit_margin: number;
  costs: InvoiceCostDetail[];
}

export interface InvoiceProfitabilityItem {
  id: number;
  invoice_number: string;
  invoice_date: string;
  period_key?: string | null;
  customer_id: number;
  customer_name: string;
  customer_phone?: string;
  status: string;
  is_archived: boolean;
  subtotal: number;
  discount: number;
  total: number;
  total_cost: number;
  internal_cost: number;
  external_cost: number;
  profit: number;
  profit_margin: number;
  paid_amount: number;
  remaining_amount: number;
  payment_status: 'paid' | 'partial' | 'unpaid';
  items_count: number;
  items_breakdown: InvoiceItemBreakdown[];
}

export interface InvoiceProfitabilityHighlight {
  id: number;
  invoice_number: string;
  customer_name: string;
  invoice_date: string;
  total: number;
  total_cost: number;
  profit: number;
  profit_margin: number;
}

export interface InvoiceProfitabilityStats {
  total_invoices: number;
  total_revenue: number;
  total_subtotal: number;
  total_discounts: number;
  total_costs: number;
  total_internal_costs: number;
  total_external_costs: number;
  total_profit: number;
  overall_profit_margin: number;
  with_cost_margin: number;
  with_cost_count: number;
  cost_coverage_rate: number;
  average_profit_per_invoice: number;
  average_invoice_value: number;
  total_paid: number;
  total_remaining: number;
  profitable_count: number;
  loss_count: number;
  zero_cost_count: number;
  high_margin_count: number;
  low_margin_count: number;
  highest_profit_invoice: InvoiceProfitabilityHighlight | null;
  highest_margin_invoice: InvoiceProfitabilityHighlight | null;
  lowest_profit_invoice: InvoiceProfitabilityHighlight | null;
}

export interface InvoiceProfitabilityPeriodRow {
  period: string;
  invoices_count: number;
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
}

export interface InvoiceProfitabilityResponse {
  filters: {
    all_time: boolean;
    start_date: string | null;
    end_date: string | null;
    group_by: string;
  };
  stats: InvoiceProfitabilityStats;
  period_breakdown: InvoiceProfitabilityPeriodRow[];
  invoices: InvoiceProfitabilityItem[];
}

