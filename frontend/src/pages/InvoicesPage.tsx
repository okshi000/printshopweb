import { useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  format,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subMonths,
} from 'date-fns';
import {
  Plus,
  Eye,
  Printer,
  Pencil,
  Banknote,
  Search,
  FileText,
  FileClock,
  Calendar,
  Filter,
  AlertCircle,
  AlertTriangle,
  Receipt,
  Download,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Archive,
  ArchiveRestore,
  Info,
  CheckCircle2,
  RotateCcw,
  ChevronDown,
  Check,
  Layers,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Pagination } from '@/components/ui/pagination';
import { QuickPaymentDialog } from '@/components/invoices/QuickPaymentDialog';
import { customersApi, invoicesApi } from '../api';
import type { Customer, Invoice, PaginatedResponse } from '../types';
import { useAuth } from '../contexts/AuthContext';
import {
  cn,
  formatCurrency,
  formatDate,
  formatNumber,
  getStatusColor,
  getStatusLabel,
  getPaymentStatus,
  getPaymentStatusColor,
  getPaymentStatusLabel,
} from '@/lib/utils';

type InvoiceTab = 'all' | 'active' | 'delivered' | 'proforma' | 'archived';
type PaymentFilter = '' | 'unpaid_or_partial' | 'unpaid' | 'partial' | 'paid';
type DatePreset = 'all' | 'today' | 'week' | 'month' | 'last_month' | 'custom';
type SortOption =
  | 'created_at-desc'
  | 'invoice_date-desc'
  | 'remaining_amount-desc'
  | 'total-desc'
  | 'delivery_date-asc'
  | 'delivery_date-desc';

const VALID_TABS: InvoiceTab[] = ['all', 'active', 'delivered', 'proforma', 'archived'];
const VALID_PAYMENT_FILTERS: PaymentFilter[] = ['', 'unpaid_or_partial', 'unpaid', 'partial', 'paid'];

function computePresetRange(preset: DatePreset): { from?: Date; to?: Date } {
  const now = new Date();
  switch (preset) {
    case 'today':
      return { from: startOfDay(now), to: endOfDay(now) };
    case 'week':
      return {
        from: startOfWeek(now, { weekStartsOn: 6 }),
        to: endOfWeek(now, { weekStartsOn: 6 }),
      };
    case 'month':
      return { from: startOfMonth(now), to: endOfMonth(now) };
    case 'last_month': {
      const prev = subMonths(now, 1);
      return { from: startOfMonth(prev), to: endOfMonth(prev) };
    }
    case 'all':
      return {};
    default:
      return {};
  }
}

export default function InvoicesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canCreate = hasPermission('invoices.create') || hasPermission('create invoices');
  const canEdit = hasPermission('invoices.edit') || hasPermission('edit invoices');
  const canPay = hasPermission('invoices.payment') || hasPermission('create invoice_payments');

  const rawTab = searchParams.get('tab') as InvoiceTab | null;
  const activeTab: InvoiceTab = rawTab && VALID_TABS.includes(rawTab) ? rawTab : 'active';

  const rawPayment = (searchParams.get('payment_status') || '') as PaymentFilter;
  const paymentStatusFilter: PaymentFilter = VALID_PAYMENT_FILTERS.includes(rawPayment) ? rawPayment : '';

  const invoiceStatusFilter = searchParams.get('status') || '';
  const customerFilter = searchParams.get('customer_id') || '';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [perPage, setPerPage] = useState<number>(15);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(() => searchParams.get('search') || '');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [dateField, setDateField] = useState<'invoice_date' | 'delivery_date'>('invoice_date');
  const [dateFrom, setDateFrom] = useState<Date | undefined>(undefined);
  const [dateTo, setDateTo] = useState<Date | undefined>(undefined);
  const [sortOption, setSortOption] = useState<SortOption>('created_at-desc');
  const [isExporting, setIsExporting] = useState(false);

  const [invoiceToArchive, setInvoiceToArchive] = useState<Invoice | null>(null);
  const [invoiceToUnarchive, setInvoiceToUnarchive] = useState<Invoice | null>(null);
  const [invoiceToConvert, setInvoiceToConvert] = useState<Invoice | null>(null);
  const [paymentInvoice, setPaymentInvoice] = useState<Invoice | null>(null);
  const [isActionPending, setIsActionPending] = useState(false);

  const updateUrlParams = (updates: Record<string, string | number | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(updates).forEach(([key, val]) => {
          if (val === null || val === '' || val === 'all' && key !== 'tab') {
            next.delete(key);
          } else {
            next.set(key, String(val));
          }
        });
        return next;
      },
      { replace: true }
    );
  };

  // Properly debounced search with cleanup
  useEffect(() => {
    if (searchTerm === debouncedSearch) return;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      updateUrlParams({ search: searchTerm.trim() || null, page: 1 });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  const handleTabChange = (newTab: InvoiceTab) => {
    const updates: Record<string, string | number | null> = {
      tab: newTab,
      page: 1,
    };
    if (newTab === 'delivered' || newTab === 'proforma') {
      updates.status = null;
    } else if (newTab === 'active' && invoiceStatusFilter === 'delivered') {
      updates.status = null;
    }
    if (newTab === 'proforma') {
      updates.payment_status = null;
    }
    updateUrlParams(updates);
  };

  const handleToggleAllUnpaidAndPartial = () => {
    if (activeTab === 'all' && paymentStatusFilter === 'unpaid_or_partial') {
      updateUrlParams({ payment_status: null, page: 1 });
    } else {
      updateUrlParams({
        tab: 'all',
        payment_status: 'unpaid_or_partial',
        status: null,
        page: 1,
      });
    }
  };

  const handleDatePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset === 'custom') return;
    const { from, to } = computePresetRange(preset);
    setDateFrom(from);
    setDateTo(to);
    updateUrlParams({ page: 1 });
  };

  // Statistics for live tab counts and receivable KPI cards
  const { data: statsData } = useQuery({
    queryKey: ['invoices-statistics-tab-counts'],
    queryFn: async () => {
      const res = await invoicesApi.statistics();
      return res.data;
    },
  });

  // Customers list for searchable customer filter
  const { data: customersList } = useQuery<Customer[]>({
    queryKey: ['customers-filter-list'],
    queryFn: async () => {
      const res = await customersApi.list({ all: true });
      return res.data?.data || res.data || [];
    },
    staleTime: 5 * 60 * 1000,
  });

  const customerFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'كل العملاء' },
      ...(customersList || []).map((c) => ({
        value: String(c.id),
        label: c.phone ? `${c.name} (${c.phone})` : c.name,
      })),
    ],
    [customersList]
  );

  const [sortBy, sortDirection] = sortOption.split('-');
  const formattedDateFrom = dateFrom ? format(dateFrom, 'yyyy-MM-dd') : '';
  const formattedDateTo = dateTo ? format(dateTo, 'yyyy-MM-dd') : '';

  const buildFilterParams = (targetPage: number, targetPerPage: number, includeItems = false) => {
    const params: Record<string, string | number> = {
      page: targetPage,
      per_page: targetPerPage,
      tab: activeTab,
      sort_by: sortBy,
      sort_direction: sortDirection,
    };
    if (activeTab === 'archived') params.archived = 'true';
    if (activeTab === 'proforma') params.proforma = 'true';
    if (invoiceStatusFilter && activeTab !== 'delivered' && activeTab !== 'proforma') {
      params.status = invoiceStatusFilter;
    }
    if (paymentStatusFilter && activeTab !== 'proforma') {
      params.payment_status = paymentStatusFilter;
    }
    if (customerFilter && customerFilter !== 'all') {
      params.customer_id = customerFilter;
    }
    if (debouncedSearch.trim()) {
      params.search = debouncedSearch.trim();
    }
    if (formattedDateFrom) {
      params.date_from = formattedDateFrom;
      params.date_field = dateField;
    }
    if (formattedDateTo) {
      params.date_to = formattedDateTo;
      params.date_field = dateField;
    }
    if (includeItems) {
      params.include_items = 'true';
    }
    return params;
  };

  const { data, isLoading, error } = useQuery<PaginatedResponse<Invoice>>({
    queryKey: [
      'invoices',
      page,
      perPage,
      activeTab,
      invoiceStatusFilter,
      paymentStatusFilter,
      customerFilter,
      debouncedSearch,
      formattedDateFrom,
      formattedDateTo,
      dateField,
      sortOption,
    ],
    queryFn: async () => {
      const res = await invoicesApi.list(buildFilterParams(page, perPage));
      return res.data;
    },
  });

  // Fast status update mutation
  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) => {
      const res = await invoicesApi.updateStatus(id, status);
      return { id, status, data: res.data };
    },
    onSuccess: (_, { status }) => {
      if (status === 'delivered') {
        toast.success('تم تسليم الفاتورة ونقلها لقسم "تم التسليم" بنجاح');
      } else {
        toast.success(`تم تغيير حالة الفاتورة إلى "${getStatusLabel(status)}" بنجاح`);
      }
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['kanban'] });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'فشل تحديث حالة الفاتورة');
    },
  });

  const invoices = data?.data || [];
  const summary = data?.summary;

  const rowVariants = {
    hidden: { opacity: 0, x: -20 },
    visible: { opacity: 1, x: 0 },
  };

  const hasActiveFilters = Boolean(
    invoiceStatusFilter ||
      paymentStatusFilter ||
      customerFilter ||
      dateFrom ||
      dateTo ||
      searchTerm.trim() ||
      sortOption !== 'created_at-desc'
  );

  const clearFilters = () => {
    setSearchTerm('');
    setDebouncedSearch('');
    setDatePreset('all');
    setDateField('invoice_date');
    setDateFrom(undefined);
    setDateTo(undefined);
    setSortOption('created_at-desc');
    updateUrlParams({
      status: null,
      payment_status: null,
      customer_id: null,
      search: null,
      page: 1,
    });
  };

  const handleConfirmArchive = async () => {
    if (!invoiceToArchive) return;
    try {
      setIsActionPending(true);
      await invoicesApi.archive(invoiceToArchive.id);
      toast.success(`تمت أرشفة الفاتورة ${invoiceToArchive.invoice_number} بنجاح واستبعادها من الحسابات المالية`);
      setInvoiceToArchive(null);
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'فشل أرشفة الفاتورة');
    } finally {
      setIsActionPending(false);
    }
  };

  const handleConfirmUnarchive = async () => {
    if (!invoiceToUnarchive) return;
    try {
      setIsActionPending(true);
      await invoicesApi.unarchive(invoiceToUnarchive.id);
      toast.success(`تم إلغاء أرشفة الفاتورة ${invoiceToUnarchive.invoice_number} واستعادتها للحسابات المالية بنجاح`);
      setInvoiceToUnarchive(null);
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'فشل استعادة الفاتورة');
    } finally {
      setIsActionPending(false);
    }
  };

  const handleConfirmConvertToFinal = async () => {
    if (!invoiceToConvert) return;
    try {
      setIsActionPending(true);
      const res = await invoicesApi.convertToFinal(invoiceToConvert.id);
      toast.success(res.data?.message || `تم اعتماد الفاتورة ${invoiceToConvert.invoice_number} كفاتورة نهائية بنجاح`);
      setInvoiceToConvert(null);
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['kanban'] });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'فشل اعتماد الفاتورة كفاتورة نهائية');
    } finally {
      setIsActionPending(false);
    }
  };

  const exportHeaders = [
    'رقم الفاتورة',
    'العميل',
    'التاريخ',
    'تاريخ التسليم',
    'الإجمالي',
    'المدفوع',
    'المتبقي',
    'حالة الفاتورة',
    'حالة الدفع',
    'المنتج',
    'الكمية',
    'سعر الوحدة',
  ];

  type InvoiceExportRow = {
    'رقم الفاتورة': string;
    'العميل': string;
    'التاريخ': string;
    'تاريخ التسليم': string;
    'الإجمالي': number | null;
    'المدفوع': number | null;
    'المتبقي': number | null;
    'حالة الفاتورة': string;
    'حالة الدفع': string;
    'المنتج': string;
    'الكمية': number | null;
    'سعر الوحدة': number | null;
  };

  const fetchAllFilteredInvoices = async (): Promise<Invoice[]> => {
    const firstRes = await invoicesApi.list(buildFilterParams(1, 200, true));
    const firstPage = firstRes.data;
    const initialInvoices: Invoice[] = firstPage?.data || [];
    const lastPage: number = firstPage?.last_page || 1;

    if (lastPage <= 1) return initialInvoices;

    const pages = Array.from({ length: lastPage - 1 }, (_, index) => index + 2);
    const responses = await Promise.all(
      pages.map((pageNumber) => invoicesApi.list(buildFilterParams(pageNumber, 200, true)))
    );
    return [...initialInvoices, ...responses.flatMap((res) => res.data?.data || [])];
  };

  const handleExportExcel = async () => {
    if (isExporting) return;
    setIsExporting(true);

    try {
      const exportList = await fetchAllFilteredInvoices();

      if (exportList.length === 0) {
        toast.info('لا توجد فواتير للتصدير حسب الفلاتر المحددة');
        return;
      }

      const rows: InvoiceExportRow[] = exportList.flatMap((invoice) => {
        const total = parseFloat(String(invoice.total || 0));
        const paid = parseFloat(String(invoice.paid_amount || 0));
        const remaining = Math.max(0, total - paid);
        const paymentStatus = getPaymentStatus(total, paid);
        const invoiceDate = formatDate(invoice.invoice_date || invoice.created_at);
        const deliveryDateStr = invoice.delivery_date ? formatDate(invoice.delivery_date) : 'غير محدد';
        const items = invoice.items || [];

        const invoiceRow: InvoiceExportRow = {
          'رقم الفاتورة': invoice.invoice_number,
          'العميل': invoice.customer?.name || 'عميل نقدي',
          'التاريخ': invoiceDate,
          'تاريخ التسليم': deliveryDateStr,
          'الإجمالي': total,
          'المدفوع': paid,
          'المتبقي': remaining,
          'حالة الفاتورة': getStatusLabel(invoice.status),
          'حالة الدفع': invoice.is_proforma ? 'مبدئية' : getPaymentStatusLabel(paymentStatus),
          'المنتج': '',
          'الكمية': null,
          'سعر الوحدة': null,
        };

        if (items.length === 0) {
          return [invoiceRow];
        }

        const itemRows: InvoiceExportRow[] = items.map((item) => ({
          'رقم الفاتورة': '',
          'العميل': '',
          'التاريخ': '',
          'تاريخ التسليم': '',
          'الإجمالي': null,
          'المدفوع': null,
          'المتبقي': null,
          'حالة الفاتورة': '',
          'حالة الدفع': '',
          'المنتج': item.product_name || item.description || 'منتج غير محدد',
          'الكمية': parseFloat(String(item.quantity || 0)),
          'سعر الوحدة': parseFloat(String(item.unit_price || 0)),
        }));

        return [invoiceRow, ...itemRows];
      });

      const worksheet = XLSX.utils.json_to_sheet(rows, { header: exportHeaders });
      worksheet['!cols'] = [
        { wch: 18 },
        { wch: 22 },
        { wch: 16 },
        { wch: 16 },
        { wch: 12 },
        { wch: 12 },
        { wch: 12 },
        { wch: 16 },
        { wch: 20 },
        { wch: 28 },
        { wch: 10 },
        { wch: 12 },
      ];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'الفواتير');

      const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm');
      XLSX.writeFile(workbook, `invoices_${timestamp}.xlsx`);
      toast.success(`تم تصدير ${exportList.length} فاتورة بنجاح`);
    } catch (err) {
      console.error(err);
      toast.error('فشل تصدير الفواتير');
    } finally {
      setIsExporting(false);
    }
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <AlertCircle className="h-16 w-16 text-destructive mb-4" />
        <h3 className="text-lg font-semibold mb-2">فشل تحميل الفواتير</h3>
        <p className="text-muted-foreground">حدث خطأ أثناء تحميل البيانات</p>
      </div>
    );
  }

  const isGlobalUnpaidActive = activeTab === 'all' && paymentStatusFilter === 'unpaid_or_partial';

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center">
              <Receipt className="h-5 w-5 text-white" />
            </div>
            الفواتير
          </h1>
          <p className="text-muted-foreground mt-1">
            إدارة الفواتير، متابعة التحصيل والمستحقات غير المكتملة الدفع
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={handleExportExcel}
            disabled={isExporting}
            className="gap-2"
          >
            <Download className="h-4 w-4" />
            {isExporting ? 'جاري التصدير...' : 'تصدير Excel'}
          </Button>
          {canCreate && (
            <>
              <Button
                variant="outline"
                onClick={() => navigate('/invoices/create?type=proforma')}
                className="gap-2 border-purple-300 text-purple-700 hover:bg-purple-50 dark:border-purple-800 dark:text-purple-300 dark:hover:bg-purple-950/50"
              >
                <FileClock className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                فاتورة مبدئية جديدة
              </Button>
              <Button
                onClick={() => navigate('/invoices/create')}
                className="gap-2 shadow-lg shadow-blue-500/25"
              >
                <Plus className="h-4 w-4" />
                إنشاء فاتورة
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Interactive Receivable & Invoices KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card
          role="button"
          tabIndex={0}
          onClick={handleToggleAllUnpaidAndPartial}
          onKeyDown={(e) => e.key === 'Enter' && handleToggleAllUnpaidAndPartial()}
          className={cn(
            'cursor-pointer transition-all hover:shadow-md border-rose-200/80 dark:border-rose-900/60 bg-gradient-to-br from-rose-50/80 to-amber-50/50 dark:from-rose-950/30 dark:to-amber-950/20',
            isGlobalUnpaidActive && 'ring-2 ring-rose-500 shadow-md'
          )}
        >
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                  غير مدفوعة أو غير مكتملة الدفع
                </p>
                <p className="text-2xl font-bold text-rose-700 dark:text-rose-300 mt-1">
                  {formatNumber(statsData?.outstanding_invoices_count ?? 0)}{' '}
                  <span className="text-sm font-normal">فاتورة</span>
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {formatNumber(statsData?.unpaid_invoices_count ?? 0)} غير مدفوعة •{' '}
                  {formatNumber(statsData?.partial_invoices_count ?? 0)} جزئية
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-2 pt-2 border-t border-rose-200/60 dark:border-rose-800/40 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">إجمالي المتبقي للتحصيل:</span>
              <span className="font-bold text-rose-700 dark:text-rose-300">
                {formatCurrency(Number(statsData?.outstanding_amount ?? 0))}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => handleTabChange('active')}
          onKeyDown={(e) => e.key === 'Enter' && handleTabChange('active')}
          className={cn(
            'cursor-pointer transition-all hover:shadow-md',
            activeTab === 'active' && !paymentStatusFilter && 'ring-2 ring-primary'
          )}
        >
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-muted-foreground">الفواتير النشطة</p>
                <p className="text-2xl font-bold mt-1">
                  {formatNumber(statsData?.active_invoices_count ?? 0)}
                </p>
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                  {formatNumber(statsData?.active_outstanding_count ?? 0)} غير مكتملة الدفع
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Receipt className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => handleTabChange('delivered')}
          onKeyDown={(e) => e.key === 'Enter' && handleTabChange('delivered')}
          className={cn(
            'cursor-pointer transition-all hover:shadow-md',
            activeTab === 'delivered' && !paymentStatusFilter && 'ring-2 ring-emerald-500'
          )}
        >
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-muted-foreground">تم التسليم</p>
                <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                  {formatNumber(statsData?.delivered_invoices_count ?? 0)}
                </p>
                <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                  منها {formatNumber(statsData?.delivered_outstanding_count ?? 0)} لم تكتمل دفعاتها
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-muted-foreground">ملخص النتائج الحالية</p>
                <p className="text-2xl font-bold mt-1">
                  {formatCurrency(summary?.filtered_remaining ?? 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  المتبقي في {formatNumber(summary?.filtered_count ?? data?.total ?? 0)} فاتورة مطابقة
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-slate-500/15 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                <Wallet className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border/60 gap-2 sm:gap-4 overflow-x-auto">
        <button
          type="button"
          onClick={() => handleTabChange('all')}
          className={cn(
            'flex items-center gap-2 pb-3 px-3 font-medium text-sm transition-all border-b-2 -mb-px whitespace-nowrap',
            activeTab === 'all'
              ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400 font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          <Layers className="h-4 w-4" />
          <span>كل الفواتير</span>
          {statsData?.all_invoices_count !== undefined && (
            <Badge variant="secondary" className="mr-1 text-xs font-mono">
              {statsData.all_invoices_count}
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('active')}
          className={cn(
            'flex items-center gap-2 pb-3 px-3 font-medium text-sm transition-all border-b-2 -mb-px whitespace-nowrap',
            activeTab === 'active'
              ? 'border-primary text-primary font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          <Receipt className="h-4 w-4" />
          <span>الفواتير النشطة</span>
          {statsData?.active_invoices_count !== undefined && (
            <Badge variant="secondary" className="mr-1 text-xs font-mono">
              {statsData.active_invoices_count}
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('delivered')}
          className={cn(
            'flex items-center gap-2 pb-3 px-3 font-medium text-sm transition-all border-b-2 -mb-px whitespace-nowrap',
            activeTab === 'delivered'
              ? 'border-emerald-600 text-emerald-600 dark:border-emerald-500 dark:text-emerald-400 font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>تم التسليم</span>
          {statsData?.delivered_invoices_count !== undefined && (
            <Badge
              variant="outline"
              className={cn(
                'mr-1 text-xs font-mono',
                activeTab === 'delivered'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {statsData.delivered_invoices_count}
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('proforma')}
          className={cn(
            'flex items-center gap-2 pb-3 px-3 font-medium text-sm transition-all border-b-2 -mb-px whitespace-nowrap',
            activeTab === 'proforma'
              ? 'border-purple-600 text-purple-600 dark:border-purple-400 dark:text-purple-400 font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          <FileClock className="h-4 w-4 text-purple-600 dark:text-purple-400" />
          <span>الفواتير المبدئية</span>
          {statsData?.proforma_invoices_count !== undefined && (
            <Badge
              variant="outline"
              className={cn(
                'mr-1 text-xs font-mono',
                activeTab === 'proforma'
                  ? 'bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {statsData.proforma_invoices_count}
            </Badge>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('archived')}
          className={cn(
            'flex items-center gap-2 pb-3 px-3 font-medium text-sm transition-all border-b-2 -mb-px whitespace-nowrap',
            activeTab === 'archived'
              ? 'border-amber-500 text-amber-600 dark:text-amber-400 font-semibold'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          <Archive className="h-4 w-4 text-amber-500" />
          <span>الفواتير المؤرشفة (الأرشيف)</span>
          {statsData?.archived_invoices_count !== undefined && (
            <Badge
              variant="outline"
              className={cn(
                'mr-1 text-xs font-mono',
                activeTab === 'archived'
                  ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {statsData.archived_invoices_count}
            </Badge>
          )}
        </button>
      </div>

      {activeTab === 'proforma' && (
        <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-4 text-purple-900 dark:text-purple-200 flex items-start gap-3">
          <FileClock className="h-5 w-5 mt-0.5 shrink-0 text-purple-600 dark:text-purple-400" />
          <div className="text-sm">
            <span className="font-semibold block mb-0.5">قسم الفواتير المبدئية (عروض الأسعار):</span>
            يحتوي هذا القسم على جميع الفواتير المبدئية المسجلة. هذه الفواتير لا تدخل في الحسابات المالية ولا تظهر في مراحل العمل حتى تقوم باعتمادها كفاتورة نهائية.
          </div>
        </div>
      )}

      {activeTab === 'archived' && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-800 dark:text-amber-300 flex items-start gap-3">
          <Info className="h-5 w-5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="text-sm">
            <span className="font-semibold block mb-0.5">قسم الفواتير المؤرشفة:</span>
            جميع الفواتير في هذا القسم مستبعدة كلياً من الحسابات المالية وتقارير الأرباح والمبيعات ومستحقات الديون، ومحفوظة كسجلات مرجعية فقط.
          </div>
        </div>
      )}

      {/* Enhanced Filters Panel */}
      <Card className="shadow-soft">
        <CardContent className="p-4 space-y-3">
          {/* Top Row: Search + One-Click Unpaid/Partial Toggle + Reset */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="بحث برقم الفاتورة، اسم العميل، رقم الهاتف، أو الملاحظات..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pr-10 pl-8"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setDebouncedSearch('');
                    updateUrlParams({ search: null, page: 1 });
                  }}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  title="مسح البحث"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <Button
              type="button"
              variant={isGlobalUnpaidActive ? 'default' : 'outline'}
              onClick={handleToggleAllUnpaidAndPartial}
              className={cn(
                'gap-2 shrink-0',
                isGlobalUnpaidActive
                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm'
                  : 'border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40'
              )}
            >
              <AlertTriangle className="h-4 w-4" />
              <span>كل الفواتير غير المدفوعة والغير مكتملة الدفع</span>
              <Badge
                variant="secondary"
                className={cn(
                  'font-mono text-xs',
                  isGlobalUnpaidActive && 'bg-white/20 text-white hover:bg-white/25'
                )}
              >
                {statsData?.outstanding_invoices_count ?? 0}
              </Badge>
            </Button>

            {hasActiveFilters && (
              <Button variant="ghost" onClick={clearFilters} className="gap-1.5 shrink-0 text-muted-foreground">
                <RotateCcw className="h-4 w-4" />
                إعادة ضبط
              </Button>
            )}
          </div>

          {/* Second Row: Structured Filters */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            {/* Payment Status Filter (Server-side across all pages) */}
            {activeTab !== 'proforma' && (
              <Select
                value={paymentStatusFilter || 'all'}
                onValueChange={(value) =>
                  updateUrlParams({ payment_status: value === 'all' ? null : value, page: 1 })
                }
              >
                <SelectTrigger className="h-10">
                  <Banknote className="h-4 w-4 ml-2 shrink-0 text-muted-foreground" />
                  <SelectValue placeholder="حالة الدفع" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كافة حالات الدفع</SelectItem>
                  <SelectItem value="unpaid_or_partial" className="font-semibold text-rose-600 dark:text-rose-400">
                    غير مدفوعة أو غير مكتملة الدفع
                  </SelectItem>
                  <SelectItem value="unpaid">غير مدفوعة فقط</SelectItem>
                  <SelectItem value="partial">غير مكتملة الدفع (جزئية)</SelectItem>
                  <SelectItem value="paid">مدفوعة بالكامل</SelectItem>
                </SelectContent>
              </Select>
            )}

            {/* Invoice Work Status Filter */}
            {activeTab !== 'delivered' && activeTab !== 'proforma' && (
              <Select
                value={invoiceStatusFilter || 'all'}
                onValueChange={(value) =>
                  updateUrlParams({ status: value === 'all' ? null : value, page: 1 })
                }
              >
                <SelectTrigger className="h-10">
                  <Filter className="h-4 w-4 ml-2 shrink-0 text-muted-foreground" />
                  <SelectValue placeholder="حالة الفاتورة" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كافة حالات الفاتورة</SelectItem>
                  <SelectItem value="new">جديدة</SelectItem>
                  <SelectItem value="in_progress">قيد التنفيذ</SelectItem>
                  <SelectItem value="ready">جاهزة للتسليم</SelectItem>
                  {(activeTab === 'all' || activeTab === 'archived') && (
                    <SelectItem value="delivered">تم التسليم</SelectItem>
                  )}
                  <SelectItem value="cancelled">ملغية</SelectItem>
                </SelectContent>
              </Select>
            )}

            {/* Customer Searchable Filter */}
            <SearchableSelect
              value={customerFilter || 'all'}
              onValueChange={(value) =>
                updateUrlParams({ customer_id: value === 'all' ? null : value, page: 1 })
              }
              options={customerFilterOptions}
              placeholder="تصفية حسب العميل"
              searchPlaceholder="ابحث عن عميل..."
              triggerClassName="h-10"
            />

            {/* Date Preset Filter */}
            <Select value={datePreset} onValueChange={(v) => handleDatePresetChange(v as DatePreset)}>
              <SelectTrigger className="h-10">
                <Calendar className="h-4 w-4 ml-2 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="الفترة الزمنية" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل الفترات الزمنية</SelectItem>
                <SelectItem value="today">اليوم</SelectItem>
                <SelectItem value="week">هذا الأسبوع</SelectItem>
                <SelectItem value="month">هذا الشهر</SelectItem>
                <SelectItem value="last_month">الشهر الماضي</SelectItem>
                <SelectItem value="custom">فترة مخصصة...</SelectItem>
              </SelectContent>
            </Select>

            {/* Sort Option */}
            <Select
              value={sortOption}
              onValueChange={(value) => {
                setSortOption(value as SortOption);
                updateUrlParams({ page: 1 });
              }}
            >
              <SelectTrigger className="h-10">
                <ArrowUpDown className="h-4 w-4 ml-2 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="ترتيب حسب" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="created_at-desc">الأحدث إنشاءً</SelectItem>
                <SelectItem value="invoice_date-desc">الأحدث تاريخاً</SelectItem>
                <SelectItem value="remaining_amount-desc">الأعلى مبلغاً متبقياً</SelectItem>
                <SelectItem value="total-desc">الأعلى قيمة إجمالية</SelectItem>
                <SelectItem value="delivery_date-asc">الأقرب موعد تسليم</SelectItem>
                <SelectItem value="delivery_date-desc">الأبعد موعد تسليم</SelectItem>
              </SelectContent>
            </Select>

            {/* Custom Date Pickers or Per Page */}
            <div className="flex items-center gap-2">
              <Select
                value={String(perPage)}
                onValueChange={(v) => {
                  setPerPage(Number(v));
                  updateUrlParams({ page: 1 });
                }}
              >
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="15">15 / صفحة</SelectItem>
                  <SelectItem value="25">25 / صفحة</SelectItem>
                  <SelectItem value="50">50 / صفحة</SelectItem>
                  <SelectItem value="100">100 / صفحة</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Custom / Explicit Date Pickers Row (shown when preset is custom or dates set) */}
          {(datePreset === 'custom' || dateFrom || dateTo) && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
              <Select
                value={dateField}
                onValueChange={(v) => {
                  setDateField(v as 'invoice_date' | 'delivery_date');
                  updateUrlParams({ page: 1 });
                }}
              >
                <SelectTrigger className="w-[150px] h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="invoice_date">حسب تاريخ الفاتورة</SelectItem>
                  <SelectItem value="delivery_date">حسب تاريخ التسليم</SelectItem>
                </SelectContent>
              </Select>

              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2 h-9">
                    <Calendar className="h-4 w-4" />
                    {dateFrom ? `من: ${formatDate(dateFrom)}` : 'من تاريخ'}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <CalendarComponent
                    mode="single"
                    selected={dateFrom}
                    onSelect={(d) => {
                      setDatePreset('custom');
                      setDateFrom(d);
                      updateUrlParams({ page: 1 });
                    }}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>

              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="gap-2 h-9">
                    <Calendar className="h-4 w-4" />
                    {dateTo ? `إلى: ${formatDate(dateTo)}` : 'إلى تاريخ'}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <CalendarComponent
                    mode="single"
                    selected={dateTo}
                    onSelect={(d) => {
                      setDatePreset('custom');
                      setDateTo(d);
                      updateUrlParams({ page: 1 });
                    }}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>

              {(dateFrom || dateTo) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 text-xs text-muted-foreground"
                  onClick={() => handleDatePresetChange('all')}
                >
                  <X className="h-3.5 w-3.5 ml-1" />
                  مسح التاريخ
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Content Table */}
      <Card className="shadow-soft">
        <CardHeader className="border-b border-border/50 pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-lg flex items-center gap-2 flex-wrap">
                <span>
                  {activeTab === 'archived'
                    ? 'فواتير الأرشيف (مرجع بيانات)'
                    : activeTab === 'proforma'
                      ? 'قائمة الفواتير المبدئية (عروض الأسعار)'
                      : activeTab === 'delivered'
                        ? 'فواتير تم التسليم'
                        : activeTab === 'all'
                          ? 'جميع الفواتير المعتمدة'
                          : 'قائمة الفواتير النشطة'}
                </span>
                {paymentStatusFilter === 'unpaid_or_partial' && (
                  <Badge className="bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300">
                    غير مدفوعة + غير مكتملة الدفع
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="mt-1">
                {formatNumber(data?.total ?? 0)} فاتورة مطابقة
                {customerFilter && customerFilter !== 'all' && (
                  <span className="mr-2 inline-flex items-center gap-1 text-primary font-medium">
                    <Users className="h-3.5 w-3.5" />
                    مفلترة على عميل محدد
                  </span>
                )}
              </CardDescription>
            </div>

            {/* Live Filtered Aggregates Strip */}
            {summary && activeTab !== 'proforma' && (
              <div className="flex flex-wrap items-center gap-3 text-xs bg-muted/40 border rounded-lg px-3 py-2">
                <div>
                  <span className="text-muted-foreground">الإجمالي: </span>
                  <span className="font-bold text-foreground">{formatCurrency(summary.filtered_total)}</span>
                </div>
                <span className="text-border">|</span>
                <div>
                  <span className="text-muted-foreground">المدفوع: </span>
                  <span className="font-bold text-emerald-600">{formatCurrency(summary.filtered_paid)}</span>
                </div>
                <span className="text-border">|</span>
                <div>
                  <span className="text-muted-foreground">المتبقي: </span>
                  <span className={cn('font-bold', summary.filtered_remaining > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                    {formatCurrency(summary.filtered_remaining)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-4">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-10 w-10 rounded-lg" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-1/4" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-8 w-20" />
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableHead className="font-semibold">رقم الفاتورة</TableHead>
                    <TableHead className="font-semibold">العميل</TableHead>
                    <TableHead className="font-semibold">التاريخ</TableHead>
                    <TableHead className="font-semibold">
                      <button
                        type="button"
                        onClick={() => {
                          setSortOption((prev) =>
                            prev === 'delivery_date-asc' ? 'delivery_date-desc' : 'delivery_date-asc'
                          );
                          updateUrlParams({ page: 1 });
                        }}
                        className="inline-flex items-center gap-1 hover:text-primary transition-colors"
                      >
                        <span>تاريخ التسليم</span>
                        {sortOption === 'delivery_date-asc' ? (
                          <ArrowUp className="h-3.5 w-3.5 text-orange-500" />
                        ) : sortOption === 'delivery_date-desc' ? (
                          <ArrowDown className="h-3.5 w-3.5 text-orange-500" />
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                        )}
                      </button>
                    </TableHead>
                    <TableHead className="font-semibold">الإجمالي</TableHead>
                    <TableHead className="font-semibold">المدفوع</TableHead>
                    <TableHead className="font-semibold">المتبقي</TableHead>
                    <TableHead className="font-semibold">حالة الفاتورة</TableHead>
                    <TableHead className="font-semibold">حالة الدفع</TableHead>
                    <TableHead className="font-semibold text-center">الإجراءات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <AnimatePresence mode="popLayout">
                    {invoices.map((invoice: Invoice, index: number) => {
                      const total = parseFloat(String(invoice.total || '0'));
                      const paid = parseFloat(String(invoice.paid_amount || '0'));
                      const remaining = Math.max(0, total - paid);
                      const statusColor = getStatusColor(invoice.status);
                      const paymentStatus = getPaymentStatus(total, paid);

                      return (
                        <motion.tr
                          key={invoice.id}
                          variants={rowVariants}
                          initial="hidden"
                          animate="visible"
                          exit="hidden"
                          transition={{ delay: Math.min(index * 0.02, 0.2) }}
                          className="group border-b border-border/50 hover:bg-muted/50 transition-colors"
                        >
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <div
                                className={cn(
                                  'h-10 w-10 rounded-lg flex items-center justify-center shrink-0',
                                  invoice.is_archived
                                    ? 'bg-amber-500/15 text-amber-600'
                                    : invoice.is_proforma
                                      ? 'bg-purple-500/15 text-purple-600'
                                      : invoice.status === 'delivered'
                                        ? 'bg-emerald-500/15 text-emerald-600'
                                        : 'bg-gradient-to-br from-blue-500/20 to-blue-500/10 text-blue-500'
                                )}
                              >
                                {invoice.is_archived ? (
                                  <Archive className="h-5 w-5" />
                                ) : invoice.is_proforma ? (
                                  <FileClock className="h-5 w-5" />
                                ) : invoice.status === 'delivered' ? (
                                  <CheckCircle2 className="h-5 w-5" />
                                ) : (
                                  <FileText className="h-5 w-5" />
                                )}
                              </div>
                              <div className="flex flex-col">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/invoices/${invoice.id}`)}
                                  className="font-mono font-medium text-right hover:text-primary hover:underline"
                                >
                                  {invoice.invoice_number}
                                </button>
                                {invoice.is_archived && (
                                  <Badge
                                    variant="outline"
                                    className="w-fit text-[10px] py-0 px-1.5 mt-0.5 bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/50 dark:text-amber-400"
                                  >
                                    مؤرشفة
                                  </Badge>
                                )}
                                {invoice.is_proforma && (
                                  <Badge
                                    variant="outline"
                                    className="w-fit text-[10px] py-0 px-1.5 mt-0.5 bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/50 dark:text-purple-400"
                                  >
                                    فاتورة مبدئية
                                  </Badge>
                                )}
                                {invoice.status === 'delivered' && !invoice.is_archived && !invoice.is_proforma && (
                                  <Badge
                                    variant="outline"
                                    className="w-fit text-[10px] py-0 px-1.5 mt-0.5 bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-400"
                                  >
                                    تم التسليم
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div>
                              <span className="font-medium">
                                {invoice.customer?.name || <span className="text-muted-foreground">عميل نقدي</span>}
                              </span>
                              {invoice.customer?.phone && (
                                <span className="block text-[11px] text-muted-foreground font-mono" dir="ltr">
                                  {invoice.customer.phone}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="text-sm text-muted-foreground whitespace-nowrap">
                              {formatDate(invoice.invoice_date)}
                            </span>
                          </TableCell>
                          <TableCell>
                            {invoice.delivery_date ? (
                              <span className="text-sm font-medium text-orange-600 dark:text-orange-400 whitespace-nowrap">
                                {formatDate(invoice.delivery_date)}
                              </span>
                            ) : (
                              <span className="text-sm text-muted-foreground">غير محدد</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <div>
                              <span className="font-semibold whitespace-nowrap">{formatCurrency(total)}</span>
                              {parseFloat(String(invoice.discount || 0)) > 0 && (
                                <span className="block text-[11px] text-rose-500 font-medium whitespace-nowrap">
                                  خصم: {formatCurrency(Number(invoice.discount || 0))}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="text-green-600 font-medium whitespace-nowrap">
                              {formatCurrency(paid)}
                            </span>
                          </TableCell>
                          <TableCell>
                            <span
                              className={cn(
                                'font-semibold whitespace-nowrap',
                                remaining > 0.005 ? 'text-destructive' : 'text-green-600'
                              )}
                            >
                              {formatCurrency(remaining)}
                            </span>
                          </TableCell>
                          <TableCell>
                            {invoice.is_proforma ? (
                              <Badge
                                variant="outline"
                                className="gap-1 bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/60 dark:text-purple-300 font-medium"
                              >
                                <FileClock className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                                <span>مبدئية</span>
                              </Badge>
                            ) : !invoice.is_archived && canEdit ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    disabled={updateStatusMutation.isPending}
                                    className="inline-flex items-center gap-1 group/btn focus:outline-none focus:ring-2 focus:ring-primary/20 rounded-full transition-all"
                                    title="انقر لتغيير حالة الفاتورة"
                                  >
                                    <Badge
                                      className={cn(
                                        'gap-1.5 cursor-pointer hover:shadow-sm hover:brightness-95 transition-all select-none px-2.5 py-0.5',
                                        statusColor
                                      )}
                                    >
                                      <span>{getStatusLabel(invoice.status)}</span>
                                      <ChevronDown className="h-3 w-3 opacity-60 group-hover/btn:opacity-100 transition-opacity" />
                                    </Badge>
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56">
                                  <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
                                    تغيير حالة الفاتورة
                                  </DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className={cn(
                                      'flex items-center justify-between cursor-pointer',
                                      invoice.status === 'new' && 'font-semibold bg-accent'
                                    )}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'new' })}
                                  >
                                    <span>جديدة</span>
                                    {invoice.status === 'new' && <Check className="h-4 w-4 text-primary" />}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className={cn(
                                      'flex items-center justify-between cursor-pointer',
                                      invoice.status === 'in_progress' && 'font-semibold bg-accent'
                                    )}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'in_progress' })}
                                  >
                                    <span>قيد التنفيذ</span>
                                    {invoice.status === 'in_progress' && <Check className="h-4 w-4 text-purple-600" />}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className={cn(
                                      'flex items-center justify-between cursor-pointer',
                                      invoice.status === 'ready' && 'font-semibold bg-accent'
                                    )}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'ready' })}
                                  >
                                    <span>جاهزة للتسليم</span>
                                    {invoice.status === 'ready' && <Check className="h-4 w-4 text-orange-600" />}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className={cn(
                                      'flex items-center justify-between cursor-pointer text-emerald-700 dark:text-emerald-400 font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/60',
                                      invoice.status === 'delivered' && 'bg-emerald-100 dark:bg-emerald-950 font-semibold'
                                    )}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'delivered' })}
                                  >
                                    <div className="flex items-center gap-2">
                                      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                      <span>تم التسليم (نقل لقسم المسلّمات)</span>
                                    </div>
                                    {invoice.status === 'delivered' && <Check className="h-4 w-4 text-emerald-600" />}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className={cn(
                                      'flex items-center justify-between cursor-pointer text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60',
                                      invoice.status === 'cancelled' && 'bg-accent font-semibold'
                                    )}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'cancelled' })}
                                  >
                                    <span>ملغية</span>
                                    {invoice.status === 'cancelled' && <Check className="h-4 w-4 text-rose-600" />}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : (
                              <Badge className={cn('gap-1', statusColor)}>{getStatusLabel(invoice.status)}</Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            {invoice.is_proforma ? (
                              <Badge
                                variant="secondary"
                                className="gap-1 bg-muted text-muted-foreground border-transparent text-xs"
                              >
                                غير معتمدة
                              </Badge>
                            ) : invoice.status === 'cancelled' ? (
                              <Badge variant="outline" className="gap-1 text-xs text-muted-foreground">
                                ملغية
                              </Badge>
                            ) : (
                              <Badge className={cn('gap-1 whitespace-nowrap', getPaymentStatusColor(paymentStatus))}>
                                {getPaymentStatusLabel(paymentStatus)}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center justify-center gap-1 md:opacity-80 md:group-hover:opacity-100 transition-opacity">
                              {/* Quick Deliver / Revert */}
                              {!invoice.is_archived && !invoice.is_proforma && canEdit && (
                                invoice.status !== 'delivered' && invoice.status !== 'cancelled' ? (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                                    title="تسليم الفاتورة فوراً"
                                    disabled={updateStatusMutation.isPending}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'delivered' })}
                                  >
                                    <CheckCircle2 className="h-4 w-4" />
                                  </Button>
                                ) : invoice.status === 'delivered' ? (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950"
                                    title="إلغاء التسليم وإعادة الفاتورة للنشطة"
                                    disabled={updateStatusMutation.isPending}
                                    onClick={() => updateStatusMutation.mutate({ id: invoice.id, status: 'ready' })}
                                  >
                                    <RotateCcw className="h-4 w-4" />
                                  </Button>
                                ) : null
                              )}

                              {/* Convert Proforma to Final */}
                              {invoice.is_proforma && canEdit && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-purple-600 hover:text-purple-700 hover:bg-purple-50 dark:hover:bg-purple-950"
                                  title="اعتماد كفاتورة نهائية"
                                  onClick={() => setInvoiceToConvert(invoice)}
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                              )}

                              {/* Quick Payment Modal */}
                              {!invoice.is_archived &&
                                !invoice.is_proforma &&
                                canPay &&
                                remaining > 0.005 &&
                                invoice.status !== 'cancelled' && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950"
                                    title="تسجيل دفعة سريعة"
                                    onClick={() => setPaymentInvoice(invoice)}
                                  >
                                    <Banknote className="h-4 w-4" />
                                  </Button>
                                )}

                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-primary hover:text-primary hover:bg-primary/10"
                                title="عرض التفاصيل"
                                onClick={() => navigate(`/invoices/${invoice.id}`)}
                              >
                                <Eye className="h-4 w-4" />
                              </Button>

                              {!invoice.is_archived && canEdit && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-amber-600 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950"
                                  title="تعديل"
                                  onClick={() => navigate(`/invoices/${invoice.id}/edit`)}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                              )}

                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted"
                                title="طباعة"
                                onClick={() => window.open(`/invoices/${invoice.id}/print`, '_blank')}
                              >
                                <Printer className="h-4 w-4" />
                              </Button>

                              {canEdit &&
                                !invoice.is_proforma &&
                                (invoice.is_archived ? (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950"
                                    title="إلغاء الأرشفة واستعادة للحسابات المالية"
                                    onClick={() => setInvoiceToUnarchive(invoice)}
                                  >
                                    <ArchiveRestore className="h-4 w-4" />
                                  </Button>
                                ) : (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950"
                                    title="أرشفة الفاتورة واستبعادها من المالية"
                                    onClick={() => setInvoiceToArchive(invoice)}
                                  >
                                    <Archive className="h-4 w-4" />
                                  </Button>
                                ))}
                            </div>
                          </TableCell>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                </TableBody>
              </Table>

              {/* Pagination */}
              {data && data.last_page > 1 && (
                <Pagination
                  currentPage={data.current_page}
                  totalPages={data.last_page}
                  totalItems={data.total}
                  perPage={data.per_page}
                  onPageChange={(newPage) => updateUrlParams({ page: newPage })}
                />
              )}

              {/* Empty State */}
              {invoices.length === 0 && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="flex flex-col items-center justify-center py-16 text-center"
                >
                  <div className="h-20 w-20 rounded-full bg-muted/50 flex items-center justify-center mb-4">
                    {activeTab === 'delivered' ? (
                      <CheckCircle2 className="h-10 w-10 text-emerald-500" />
                    ) : activeTab === 'archived' ? (
                      <Archive className="h-10 w-10 text-amber-500" />
                    ) : activeTab === 'proforma' ? (
                      <FileClock className="h-10 w-10 text-purple-500" />
                    ) : (
                      <Receipt className="h-10 w-10 text-muted-foreground" />
                    )}
                  </div>
                  <h3 className="text-lg font-semibold mb-2">
                    {hasActiveFilters
                      ? 'لا توجد فواتير مطابقة للفلترة'
                      : activeTab === 'delivered'
                        ? 'لا توجد فواتير مسلّمة'
                        : activeTab === 'archived'
                          ? 'لا توجد فواتير مؤرشفة'
                          : activeTab === 'proforma'
                            ? 'لا توجد فواتير مبدئية'
                            : 'لا توجد فواتير'}
                  </h3>
                  <p className="text-muted-foreground mb-4">
                    {hasActiveFilters
                      ? 'جرّب تغيير شروط البحث أو إعادة ضبط الفلاتر لعرض النتائج'
                      : 'ابدأ بإنشاء فاتورة جديدة أو مراجعة الأقسام الأخرى'}
                  </p>
                  {hasActiveFilters ? (
                    <Button variant="outline" onClick={clearFilters} className="gap-2">
                      <RotateCcw className="h-4 w-4" />
                      إعادة ضبط الفلاتر
                    </Button>
                  ) : (
                    canCreate &&
                    (activeTab === 'proforma' ? (
                      <Button
                        onClick={() => navigate('/invoices/create?type=proforma')}
                        className="bg-purple-600 hover:bg-purple-700 text-white"
                      >
                        <Plus className="h-4 w-4 ml-2" />
                        إنشاء فاتورة مبدئية
                      </Button>
                    ) : (
                      <Button onClick={() => navigate('/invoices/create')}>
                        <Plus className="h-4 w-4 ml-2" />
                        إنشاء فاتورة
                      </Button>
                    ))
                  )}
                </motion.div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quick Payment Dialog */}
      <QuickPaymentDialog invoice={paymentInvoice} onClose={() => setPaymentInvoice(null)} />

      {/* Archive Confirmation Dialog */}
      <Dialog open={!!invoiceToArchive} onOpenChange={(open) => !open && setInvoiceToArchive(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <Archive className="h-5 w-5" />
              تأكيد أرشفة الفاتورة
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2 text-foreground/80">
              <p>
                هل أنت متأكد من أرشفة الفاتورة رقم{' '}
                <span className="font-bold text-foreground">{invoiceToArchive?.invoice_number}</span>؟
              </p>
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-300">
                ⚠️ بمجرد الأرشفة، ستخرج هذه الفاتورة من كافة الحسابات المالية وتقارير الإيرادات والأرباح ومستحقات الديون، وستبقى فقط كمرجع بيانات.
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setInvoiceToArchive(null)}>
              إلغاء
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white gap-2"
              onClick={handleConfirmArchive}
              disabled={isActionPending}
            >
              <Archive className="h-4 w-4" />
              {isActionPending ? 'جاري الأرشفة...' : 'تأكيد الأرشفة'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Unarchive Confirmation Dialog */}
      <Dialog open={!!invoiceToUnarchive} onOpenChange={(open) => !open && setInvoiceToUnarchive(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary">
              <ArchiveRestore className="h-5 w-5" />
              تأكيد إلغاء الأرشفة
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2 text-foreground/80">
              <p>
                هل تريد إلغاء أرشفة الفاتورة رقم{' '}
                <span className="font-bold text-foreground">{invoiceToUnarchive?.invoice_number}</span> وإعادتها لقائمة الفواتير النشطة؟
              </p>
              <div className="rounded-lg bg-blue-500/10 border border-blue-500/20 p-3 text-xs text-blue-800 dark:text-blue-300">
                ℹ️ ستعود الفاتورة مجدداً للدخول في الحسابات المالية ومطالبات الديون والتقارير.
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setInvoiceToUnarchive(null)}>
              إلغاء
            </Button>
            <Button
              onClick={handleConfirmUnarchive}
              disabled={isActionPending}
              className="gap-2"
            >
              <ArchiveRestore className="h-4 w-4" />
              {isActionPending ? 'جاري الاستعادة...' : 'استعادة الفاتورة'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Convert Proforma to Final Confirmation Dialog */}
      <Dialog open={!!invoiceToConvert} onOpenChange={(open) => !open && setInvoiceToConvert(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-purple-600">
              <CheckCircle2 className="h-5 w-5" />
              اعتماد الفاتورة كفاتورة نهائية
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2 text-foreground/80">
              <p>
                هل أنت متأكد من اعتماد الفاتورة المبدئية رقم{' '}
                <span className="font-bold text-foreground">{invoiceToConvert?.invoice_number}</span> كفاتورة نهائية؟
              </p>
              <div className="rounded-lg bg-purple-500/10 border border-purple-500/20 p-3 text-xs text-purple-900 dark:text-purple-300 space-y-1">
                <p className="font-semibold">عند الاعتماد:</p>
                <p>• سيتم تخصيص رقم فاتورة رسمي ونقلها لقسم الفواتير النشطة.</p>
                <p>• ستدخل الفاتورة في كافة الحسابات المالية (الإيرادات، الأرباح، ديون العملاء والموردين).</p>
                <p>• سيتم إنشاء كروت مراحل العمل تلقائياً في لوحة كانبان.</p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setInvoiceToConvert(null)} disabled={isActionPending}>
              إلغاء
            </Button>
            <Button
              className="bg-purple-600 hover:bg-purple-700 text-white gap-2"
              onClick={handleConfirmConvertToFinal}
              disabled={isActionPending}
            >
              <Check className="h-4 w-4" />
              {isActionPending ? 'جاري الاعتماد...' : 'تأكيد واعتماد نهائي'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
