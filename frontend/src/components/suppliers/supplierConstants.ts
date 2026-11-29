import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export const SUPPLIER_TYPES: Record<string, { label: string; color: string }> = {
  printer: {
    label: 'مطبعة',
    color: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
  },
  designer: {
    label: 'مصمم',
    color: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
  },
  service: {
    label: 'خدمات',
    color: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  },
  material: {
    label: 'مواد خام',
    color: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  other: {
    label: 'أخرى',
    color: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700',
  },
};

export const INVOICE_STATUS_MAP: Record<string, { label: string; color: string }> = {
  new: { label: 'جديدة', color: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  in_progress: { label: 'قيد التنفيذ', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  ready: { label: 'جاهزة', color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300' },
  delivered: { label: 'مسلمة', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  cancelled: { label: 'ملغاة', color: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' },
};

export const COVERAGE_STATUS_MAP: Record<string, { label: string; color: string }> = {
  paid: { label: 'مغطاة بالكامل', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' },
  partial: { label: 'مغطاة جزئياً', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
  unpaid: { label: 'مستحقة', color: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300' },
};

export const CUSTOMER_PAY_STATUS_MAP: Record<string, { label: string; color: string }> = {
  paid: { label: 'محصلة من العميل', color: 'text-emerald-600 dark:text-emerald-400' },
  partial: { label: 'تحصيل جزئي', color: 'text-amber-600 dark:text-amber-400' },
  unpaid: { label: 'غير محصلة بعد', color: 'text-rose-600 dark:text-rose-400' },
};

export function normalizePaymentMethod(method?: string | null): 'drawer' | 'vault' | 'bank' {
  if (!method || method === 'cash' || method === 'drawer') return 'drawer';
  if (method === 'vault') return 'vault';
  if (method === 'bank') return 'bank';
  return 'drawer';
}

export function getPaymentMethodLabel(method?: string | null): string {
  switch (normalizePaymentMethod(method)) {
    case 'vault':
      return 'الخزينة الرئيسية';
    case 'bank':
      return 'حساب المصرف';
    case 'drawer':
    default:
      return 'درج المكتب';
  }
}

export function safeFormatDate(dateStr: string | null | undefined, pattern = 'dd/MM/yyyy'): string {
  if (!dateStr) return '-';
  try {
    const clean = dateStr.includes('T') ? dateStr : `${dateStr}T12:00:00`;
    const d = new Date(clean);
    if (isNaN(d.getTime())) return '-';
    return format(d, pattern, { locale: ar });
  } catch {
    return '-';
  }
}

export function getErrorMessage(error: unknown, fallback: string): string {
  const err = error as { response?: { data?: { message?: string } } };
  return err?.response?.data?.message || fallback;
}
