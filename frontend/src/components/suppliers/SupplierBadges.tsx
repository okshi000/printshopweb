import { Building2, Inbox, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  COVERAGE_STATUS_MAP,
  INVOICE_STATUS_MAP,
  SUPPLIER_TYPES,
  normalizePaymentMethod,
} from './supplierConstants';

export function SupplierTypeBadge({ type, label }: { type?: string; label?: string }) {
  const cfg = SUPPLIER_TYPES[type || 'other'] ?? SUPPLIER_TYPES.other;
  return (
    <Badge variant="outline" className={`font-medium ${cfg.color}`}>
      {label || cfg.label}
    </Badge>
  );
}

export function PaymentMethodBadge({ method }: { method?: string | null }) {
  const norm = normalizePaymentMethod(method);
  if (norm === 'vault') {
    return (
      <Badge variant="outline" className="border-purple-500/60 text-purple-700 bg-purple-50 dark:bg-purple-950/30 dark:text-purple-300">
        <ShieldCheck className="h-3 w-3 ml-1" /> الخزينة الرئيسية
      </Badge>
    );
  }
  if (norm === 'bank') {
    return (
      <Badge variant="outline" className="border-blue-500/60 text-blue-700 bg-blue-50 dark:bg-blue-950/30 dark:text-blue-300">
        <Building2 className="h-3 w-3 ml-1" /> حساب المصرف
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-emerald-500/60 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 dark:text-emerald-300">
      <Inbox className="h-3 w-3 ml-1" /> درج المكتب
    </Badge>
  );
}

export function InvoiceStatusBadge({ status, isArchived }: { status?: string | null; isArchived?: boolean }) {
  const cfg = INVOICE_STATUS_MAP[status || 'new'] ?? { label: status || '-', color: 'bg-muted text-foreground' };
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      <Badge variant="secondary" className={`text-[11px] font-medium ${cfg.color}`}>
        {cfg.label}
      </Badge>
      {isArchived && (
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-amber-400 text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300">
          مؤرشفة
        </Badge>
      )}
    </span>
  );
}

export function CoverageBadge({ status }: { status?: string }) {
  const cfg = COVERAGE_STATUS_MAP[status || 'unpaid'] ?? COVERAGE_STATUS_MAP.unpaid;
  return (
    <Badge variant="secondary" className={`text-[11px] font-medium ${cfg.color}`}>
      {cfg.label}
    </Badge>
  );
}
