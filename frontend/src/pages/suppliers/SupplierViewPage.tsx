import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import { useReactToPrint } from 'react-to-print';
import { format } from 'date-fns';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  ArrowRight,
  Building2,
  Phone,
  MapPin,
  Calendar,
  Edit,
  FileText,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Loader2,
  Printer,
  Download,
  Search,
  Trash2,
  Pencil,
  Layers,
  Users,
  BarChart3,
  Receipt,
  MessageCircle,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency, fadeInUp, staggerContainer } from '@/lib/utils';
import { suppliersApi } from '../../api';
import type { SupplierDetailedProfile, SupplierPaymentRecord } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import SupplierFormDialog from '@/components/suppliers/SupplierFormDialog';
import SupplierPaymentDialog from '@/components/suppliers/SupplierPaymentDialog';
import {
  CoverageBadge,
  InvoiceStatusBadge,
  PaymentMethodBadge,
  SupplierTypeBadge,
} from '@/components/suppliers/SupplierBadges';
import {
  CUSTOMER_PAY_STATUS_MAP,
  getErrorMessage,
  safeFormatDate,
} from '@/components/suppliers/supplierConstants';

export default function SupplierViewPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const printRef = useRef<HTMLDivElement>(null);

  const canEdit = hasPermission('suppliers.edit') || hasPermission('edit suppliers');
  const canPay = hasPermission('suppliers.payment') || hasPermission('payment suppliers');

  const [activeTab, setActiveTab] = useState('ledger');

  // Modals
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<SupplierPaymentRecord | null>(null);
  const [deletingPayment, setDeletingPayment] = useState<SupplierPaymentRecord | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // Filters for Ledger tab
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'all' | 'cost' | 'payment'>('all');

  // Filters for Costs tab
  const [costSearch, setCostSearch] = useState('');
  const [costCoverageFilter, setCostCoverageFilter] = useState<'all' | 'uncovered' | 'paid'>('all');
  const [costStatusFilter, setCostStatusFilter] = useState<string>('all');

  const { data: supplier, isLoading, error } = useQuery<SupplierDetailedProfile>({
    queryKey: ['supplier', id],
    queryFn: async () => {
      const res = await suppliersApi.getById(Number(id));
      return res.data.data || res.data;
    },
    enabled: !!id,
  });

  const handlePrintStatement = useReactToPrint({
    contentRef: printRef,
    documentTitle: supplier ? `كشف-حساب-${supplier.name}` : 'كشف-حساب-مورد',
  });

  const deletePaymentMutation = useMutation({
    mutationFn: (paymentId: number) => suppliersApi.deletePayment(Number(id), paymentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['supplier', id] });
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      queryClient.invalidateQueries({ queryKey: ['suppliers-statistics'] });
      queryClient.invalidateQueries({ queryKey: ['cash'] });
      queryClient.invalidateQueries({ queryKey: ['cash-balance'] });
      queryClient.invalidateQueries({ queryKey: ['cash-movements'] });
      setDeletingPayment(null);
      toast.success('تم حذف الدفعة وإرجاع المبلغ للخزينة بنجاح');
    },
    onError: (err) => toast.error(getErrorMessage(err, 'فشل حذف الدفعة')),
  });

  const handleExportStatement = async () => {
    if (!supplier) return;
    try {
      setIsExporting(true);
      const res = await suppliersApi.exportStatement(supplier.id);
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data as BlobPart]);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `supplier_${supplier.id}_statement_${format(new Date(), 'yyyy-MM-dd')}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success('تم تصدير كشف الحساب بنجاح');
    } catch {
      toast.error('فشل تصدير كشف الحساب');
    } finally {
      setIsExporting(false);
    }
  };

  // Filtered Ledger Rows
  const filteredLedger = useMemo(() => {
    const rows = supplier?.ledger || [];
    return rows.filter((row) => {
      if (ledgerTypeFilter !== 'all' && row.entry_type !== ledgerTypeFilter) return false;
      if (ledgerSearch.trim()) {
        const q = ledgerSearch.trim().toLowerCase();
        const hay = [
          row.invoice_number,
          row.title,
          row.subtitle,
          row.customer_name,
          row.product_name,
          row.method_label,
          row.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [supplier?.ledger, ledgerTypeFilter, ledgerSearch]);

  // Filtered Detailed Costs
  const filteredCosts = useMemo(() => {
    const rows = supplier?.costs || [];
    return rows.filter((c) => {
      if (costCoverageFilter === 'uncovered' && c.coverage_status === 'paid') return false;
      if (costCoverageFilter === 'paid' && c.coverage_status !== 'paid') return false;
      if (costStatusFilter === 'archived' && !c.is_archived) return false;
      if (costStatusFilter === 'active' && c.is_archived) return false;
      if (
        ['new', 'in_progress', 'ready', 'delivered'].includes(costStatusFilter) &&
        c.invoice_status !== costStatusFilter
      ) {
        return false;
      }
      if (costSearch.trim()) {
        const q = costSearch.trim().toLowerCase();
        const hay = [
          c.invoice_number,
          c.customer_name,
          c.product_name,
          c.cost_type,
          c.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [supplier?.costs, costCoverageFilter, costStatusFilter, costSearch]);

  const filteredCostsStats = useMemo(() => {
    const total = filteredCosts.reduce((s, c) => s + Number(c.amount || 0), 0);
    const uncovered = filteredCosts.reduce((s, c) => s + Number(c.uncovered_amount || 0), 0);
    return { count: filteredCosts.length, total, uncovered };
  }, [filteredCosts]);

  if (isLoading) {
    return (
      <div className="space-y-6" dir="rtl">
        <div className="flex items-center gap-4">
          <Skeleton className="h-16 w-16 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }

  if (error || !supplier) {
    return (
      <div className="flex h-96 items-center justify-center" dir="rtl">
        <div className="text-center">
          <AlertCircle className="mx-auto h-12 w-12 text-red-500" />
          <h2 className="mt-4 text-xl font-bold">المورد غير موجود</h2>
          <Button className="mt-4" onClick={() => navigate('/suppliers')}>
            العودة لدليل الموردين
          </Button>
        </div>
      </div>
    );
  }

  const initials = supplier.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .substring(0, 2);
  const analytics = supplier.analytics;
  const cleanPhone = supplier.phone ? supplier.phone.replace(/[^0-9]/g, '') : '';
  const whatsappPhone = cleanPhone.startsWith('0') ? `218${cleanPhone.slice(1)}` : cleanPhone;

  return (
    <motion.div
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-6"
      dir="rtl"
    >
      {/* Header */}
      <motion.div
        variants={fadeInUp}
        className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex items-start sm:items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/suppliers')} title="رجوع">
            <ArrowRight className="h-5 w-5" />
          </Button>
          <Avatar className="h-16 w-16 text-xl shadow-md shrink-0">
            <AvatarFallback className="bg-gradient-to-br from-orange-500 to-red-600 text-white font-bold">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-bold">{supplier.name}</h1>
              <SupplierTypeBadge type={supplier.type} label={supplier.type_label} />
              {!supplier.is_active && (
                <Badge variant="secondary">غير نشط</Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                مسجل منذ {safeFormatDate(supplier.created_at, 'MMMM yyyy')}
              </span>
              {supplier.phone && (
                <a
                  href={`tel:${supplier.phone}`}
                  className="flex items-center gap-1 font-mono hover:text-foreground"
                >
                  <Phone className="h-3.5 w-3.5" />
                  {supplier.phone}
                </a>
              )}
              {supplier.address && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {supplier.address}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {cleanPhone && (
            <a
              href={`https://wa.me/${whatsappPhone}`}
              target="_blank"
              rel="noreferrer"
            >
              <Button variant="outline" size="sm" className="gap-1.5 text-emerald-600 border-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30">
                <MessageCircle className="h-4 w-4" /> واتساب
              </Button>
            </a>
          )}
          <Button variant="outline" size="sm" onClick={() => handlePrintStatement()} className="gap-1.5">
            <Printer className="h-4 w-4" /> طباعة كشف الحساب
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportStatement}
            disabled={isExporting}
            className="gap-1.5"
          >
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            تصدير CSV
          </Button>
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setEditModalOpen(true)}
            >
              <Edit className="h-4 w-4" /> تعديل البيانات
            </Button>
          )}
          {canPay && (
            <Button
              size="sm"
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20"
              onClick={() => {
                setEditingPayment(null);
                setPaymentModalOpen(true);
              }}
              disabled={supplier.remaining_amount <= 0}
            >
              <CreditCard className="h-4 w-4" /> تسجيل دفعة
            </Button>
          )}
        </div>
      </motion.div>

      {/* Supplier Notes Alert if present */}
      {supplier.notes && (
        <Card className="bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900">
          <CardContent className="py-3 px-4 text-sm flex items-start gap-2">
            <FileText className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-amber-900 dark:text-amber-300">ملاحظات المورد: </span>
              <span className="text-muted-foreground">{supplier.notes}</span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Top 4 Executive KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-r-4 border-r-orange-500 shadow-soft">
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">إجمالي التكاليف المسجلة</p>
                <p className="text-2xl font-bold font-mono text-orange-600 mt-1">
                  {formatCurrency(supplier.total_costs)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-600">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-xs text-muted-foreground">
              <span><strong>{analytics?.invoices_count ?? 0}</strong> فاتورة • <strong>{analytics?.items_count ?? 0}</strong> بند</span>
              <span>متوسط/فاتورة: <strong className="font-mono text-foreground">{formatCurrency(analytics?.average_cost_per_invoice ?? 0)}</strong></span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-r-4 border-r-emerald-500 shadow-soft">
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">إجمالي المدفوعات للمورد</p>
                <p className="text-2xl font-bold font-mono text-emerald-600 mt-1">
                  {formatCurrency(supplier.paid_amount)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">نسبة السداد ({analytics?.payments_count ?? 0} دفعة)</span>
                <span className="font-bold text-emerald-600">{supplier.payment_ratio ?? 0}%</span>
              </div>
              <Progress value={supplier.payment_ratio ?? 0} className="h-1.5" />
            </div>
          </CardContent>
        </Card>

        <Card className={`border-r-4 shadow-soft ${supplier.remaining_amount > 0.009 ? 'border-r-red-500' : 'border-r-emerald-600'}`}>
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">الرصيد المستحق المتبقي</p>
                <p
                  className={`text-2xl font-bold font-mono mt-1 ${
                    supplier.remaining_amount > 0.009 ? 'text-red-600' : 'text-emerald-600'
                  }`}
                >
                  {formatCurrency(supplier.remaining_amount)}
                </p>
              </div>
              <div
                className={`h-10 w-10 rounded-xl flex items-center justify-center ${
                  supplier.remaining_amount > 0.009
                    ? 'bg-red-500/10 text-red-600'
                    : 'bg-emerald-500/10 text-emerald-600'
                }`}
              >
                <Clock className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-xs text-muted-foreground">
              <span>بنود مستحقة: <strong className="text-red-600">{analytics?.uncovered_items_count ?? 0}</strong></span>
              <span>مغطاة: <strong className="text-emerald-600">{analytics?.covered_items_count ?? 0}</strong></span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-r-4 border-r-blue-500 shadow-soft">
          <CardContent className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground font-medium">مبيعات الفواتير المرتبطة</p>
                <p className="text-2xl font-bold font-mono text-blue-600 mt-1">
                  {formatCurrency(analytics?.linked_invoices_revenue ?? 0)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-600">
                <Users className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-xs text-muted-foreground">
              <span>العملاء: <strong className="text-foreground">{analytics?.customers_count ?? 0}</strong></span>
              <span>حصة المورد: <strong className="text-foreground">{analytics?.supplier_share_of_revenue ?? 0}%</strong> من المبيعات</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sub-analytics Row: Operational Status + Customer Collection + Payment Methods */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="shadow-soft">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">تصنيف التكاليف حسب حالة الفواتير</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">فواتير نشطة:</span>
              <span className="font-mono font-semibold">{formatCurrency(analytics?.active_costs ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">فواتير مؤرشفة:</span>
              <span className="font-mono font-semibold text-amber-600">{formatCurrency(analytics?.archived_costs ?? 0)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t">
              <span className="text-muted-foreground">أعمال مسلّمة للعملاء:</span>
              <span className="font-mono font-semibold text-emerald-600">{formatCurrency(analytics?.delivered_costs ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">أعمال جارية / جديدة:</span>
              <span className="font-mono font-semibold text-sky-600">{formatCurrency(analytics?.pending_work_costs ?? 0)}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-soft">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">علاقة التكاليف بتحصيل العملاء</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">تكاليف فواتير محصّلة من العميل:</span>
              <span className="font-mono font-semibold text-emerald-600">
                {formatCurrency(analytics?.costs_on_paid_invoices ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">تكاليف فواتير لم تُحصّل بالكامل:</span>
              <span className="font-mono font-semibold text-rose-600">
                {formatCurrency(analytics?.costs_on_unpaid_invoices ?? 0)}
              </span>
            </div>
            <div className="flex justify-between pt-1.5 border-t">
              <span className="text-muted-foreground">تاريخ آخر تكلفة عمل:</span>
              <span className="font-medium">{safeFormatDate(analytics?.last_cost_date)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">تاريخ آخر دفعة سداد:</span>
              <span className="font-medium">{safeFormatDate(analytics?.last_payment_date)}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-soft">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">توزيع المدفوعات حسب حساب الدفع</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {supplier.payments_by_method?.map((pm) => (
              <div key={pm.method} className="space-y-1">
                <div className="flex items-center justify-between">
                  <PaymentMethodBadge method={pm.method} />
                  <span className="font-mono font-semibold">
                    {formatCurrency(pm.amount)} <span className="text-muted-foreground">({pm.count})</span>
                  </span>
                </div>
                <Progress value={pm.percentage} className="h-1" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* Deep Detail Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="ledger" className="gap-1.5">
            <Receipt className="h-4 w-4" />
            <span>كشف الحساب ({supplier.ledger?.length ?? 0})</span>
          </TabsTrigger>
          <TabsTrigger value="costs" className="gap-1.5">
            <Layers className="h-4 w-4" />
            <span>بنود التكاليف التفصيلية ({supplier.costs?.length ?? 0})</span>
          </TabsTrigger>
          <TabsTrigger value="invoices" className="gap-1.5">
            <FileText className="h-4 w-4" />
            <span>الفواتير المرتبطة ({supplier.invoices_summary?.length ?? 0})</span>
          </TabsTrigger>
          <TabsTrigger value="payments" className="gap-1.5">
            <CreditCard className="h-4 w-4" />
            <span>سجل الدفعات ({supplier.payments?.length ?? 0})</span>
          </TabsTrigger>
          <TabsTrigger value="analytics" className="gap-1.5">
            <BarChart3 className="h-4 w-4" />
            <span>إحصائيات وتفاصيل المورد</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: LEDGER / ACCOUNT STATEMENT */}
        <TabsContent value="ledger" className="space-y-4">
          <Card className="shadow-soft">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base">كشف الحساب التراكمي للمورد</CardTitle>
                  <CardDescription>سجل زمني موحد لجميع التكاليف المستحقة والدفعات المسددة مع الرصيد بعد كل حركة</CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-56">
                    <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="بحث في كشف الحساب..."
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      className="h-8 pr-8 text-xs"
                    />
                  </div>
                  <Select value={ledgerTypeFilter} onValueChange={(v) => setLedgerTypeFilter(v as 'all' | 'cost' | 'payment')}>
                    <SelectTrigger className="h-8 w-36 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">جميع الحركات</SelectItem>
                      <SelectItem value="cost">التكاليف فقط</SelectItem>
                      <SelectItem value="payment">الدفعات فقط</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {filteredLedger.length === 0 ? (
                <p className="text-center text-muted-foreground py-12 text-sm">لا توجد حركات مطابقة</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>التاريخ</TableHead>
                        <TableHead>نوع الحركة</TableHead>
                        <TableHead>المرجع / الفاتورة</TableHead>
                        <TableHead>البيان والتفاصيل</TableHead>
                        <TableHead className="text-left">مدين (للمورد)</TableHead>
                        <TableHead className="text-left">دائن (سداد)</TableHead>
                        <TableHead className="text-left">الرصيد التراكمي</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLedger.map((row) => (
                        <TableRow key={row.uid} className="hover:bg-muted/40">
                          <TableCell className="text-xs whitespace-nowrap">
                            {safeFormatDate(row.date)}
                          </TableCell>
                          <TableCell>
                            {row.entry_type === 'cost' ? (
                              <Badge variant="outline" className="border-orange-400 text-orange-700 bg-orange-50 dark:bg-orange-950/30 dark:text-orange-300">
                                تكلفة عمل
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="border-emerald-400 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 dark:text-emerald-300">
                                دفعة سداد
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            {row.entry_type === 'cost' && row.invoice_id ? (
                              <button
                                type="button"
                                onClick={() => navigate(`/invoices/${row.invoice_id}`)}
                                className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-primary hover:underline"
                              >
                                #{row.invoice_number}
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            ) : (
                              <PaymentMethodBadge method={row.payment_method} />
                            )}
                            {row.is_archived && (
                              <Badge variant="outline" className="mr-1 text-[10px] px-1 py-0 h-4 border-amber-400 text-amber-700">
                                مؤرشفة
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <p className="text-sm font-medium">{row.title}</p>
                            <p className="text-xs text-muted-foreground">{row.subtitle}</p>
                            {row.notes && row.entry_type === 'cost' && (
                              <p className="text-[11px] text-amber-600 mt-0.5">ملاحظة: {row.notes}</p>
                            )}
                          </TableCell>
                          <TableCell className="text-left font-mono text-sm font-medium text-orange-600">
                            {row.debit > 0 ? `+${formatCurrency(row.debit)}` : '-'}
                          </TableCell>
                          <TableCell className="text-left font-mono text-sm font-medium text-emerald-600">
                            {row.credit > 0 ? `-${formatCurrency(row.credit)}` : '-'}
                          </TableCell>
                          <TableCell className="text-left">
                            <span
                              className={`font-mono font-bold text-sm ${
                                row.running_balance > 0.009 ? 'text-red-600' : 'text-emerald-600'
                              }`}
                            >
                              {formatCurrency(row.running_balance)}
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: DETAILED COST ITEMS */}
        <TabsContent value="costs" className="space-y-4">
          <Card className="shadow-soft">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative w-full sm:w-64">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="بحث برقم الفاتورة، الزبون، المنتج..."
                    value={costSearch}
                    onChange={(e) => setCostSearch(e.target.value)}
                    className="pr-9 h-9"
                  />
                </div>
                <Select value={costCoverageFilter} onValueChange={(v) => setCostCoverageFilter(v as 'all' | 'uncovered' | 'paid')}>
                  <SelectTrigger className="w-44 h-9">
                    <SelectValue placeholder="حالة التغطية" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">جميع البنود</SelectItem>
                    <SelectItem value="uncovered">المستحقة / غير المغطاة</SelectItem>
                    <SelectItem value="paid">المغطاة بالدفعات</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={costStatusFilter} onValueChange={setCostStatusFilter}>
                  <SelectTrigger className="w-44 h-9">
                    <SelectValue placeholder="حالة الفاتورة" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل حالات الفواتير</SelectItem>
                    <SelectItem value="active">فواتير نشطة فقط</SelectItem>
                    <SelectItem value="archived">فواتير مؤرشفة فقط</SelectItem>
                    <SelectItem value="delivered">مسلّمة</SelectItem>
                    <SelectItem value="in_progress">قيد التنفيذ</SelectItem>
                    <SelectItem value="ready">جاهزة</SelectItem>
                    <SelectItem value="new">جديدة</SelectItem>
                  </SelectContent>
                </Select>
                {(costSearch || costCoverageFilter !== 'all' || costStatusFilter !== 'all') && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCostSearch('');
                      setCostCoverageFilter('all');
                      setCostStatusFilter('all');
                    }}
                    className="gap-1 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> إعادة ضبط
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-4 text-xs sm:text-sm bg-muted/50 px-3 py-1.5 rounded-lg">
                <span>البنود: <strong>{filteredCostsStats.count}</strong></span>
                <span>الإجمالي: <strong className="font-mono text-orange-600">{formatCurrency(filteredCostsStats.total)}</strong></span>
                <span>المستحق: <strong className="font-mono text-red-600">{formatCurrency(filteredCostsStats.uncovered)}</strong></span>
              </div>
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardContent className="p-0">
              {filteredCosts.length === 0 ? (
                <p className="text-center text-muted-foreground py-12 text-sm">لا توجد بنود تكلفة مطابقة</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>الفاتورة والحالة</TableHead>
                        <TableHead>العميل وتحصيله</TableHead>
                        <TableHead>المنتج والكمية</TableHead>
                        <TableHead>نوع التكلفة</TableHead>
                        <TableHead>حالة التغطية</TableHead>
                        <TableHead className="text-left">التكلفة / المتبقي</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredCosts.map((cost) => {
                        const custPay =
                          CUSTOMER_PAY_STATUS_MAP[cost.invoice_payment_status] ??
                          CUSTOMER_PAY_STATUS_MAP.unpaid;
                        return (
                          <TableRow key={cost.id} className="hover:bg-muted/40">
                            <TableCell>
                              <button
                                type="button"
                                onClick={() => navigate(`/invoices/${cost.invoice_id}`)}
                                className="font-mono text-sm font-semibold text-primary hover:underline flex items-center gap-1"
                              >
                                #{cost.invoice_number} <ArrowUpRight className="h-3.5 w-3.5" />
                              </button>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="text-[11px] text-muted-foreground">
                                  {safeFormatDate(cost.invoice_date)}
                                </span>
                                <InvoiceStatusBadge status={cost.invoice_status} isArchived={cost.is_archived} />
                              </div>
                            </TableCell>

                            <TableCell>
                              {cost.customer_id ? (
                                <button
                                  type="button"
                                  onClick={() => navigate(`/customers/${cost.customer_id}`)}
                                  className="font-medium text-sm hover:text-primary text-right"
                                >
                                  {cost.customer_name}
                                </button>
                              ) : (
                                <span className="text-sm">{cost.customer_name}</span>
                              )}
                              <p className={`text-[11px] mt-0.5 ${custPay.color}`}>
                                {custPay.label}
                              </p>
                            </TableCell>

                            <TableCell>
                              <p className="font-medium text-sm">{cost.product_name}</p>
                              <p className="text-xs text-muted-foreground">
                                كمية: <span className="font-mono">{cost.quantity}</span> • سعر البند:{' '}
                                <span className="font-mono">{formatCurrency(cost.item_total_price)}</span>
                              </p>
                            </TableCell>

                            <TableCell>
                              <Badge variant="outline" className="font-medium">
                                {cost.cost_type}
                              </Badge>
                              {cost.notes && (
                                <p className="text-[11px] text-muted-foreground mt-1 max-w-[180px] truncate">
                                  {cost.notes}
                                </p>
                              )}
                            </TableCell>

                            <TableCell>
                              <CoverageBadge status={cost.coverage_status} />
                              {cost.coverage_status === 'partial' && (
                                <p className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                                  مدفوع: {formatCurrency(cost.covered_amount)}
                                </p>
                              )}
                            </TableCell>

                            <TableCell className="text-left">
                              <p className="font-mono font-bold text-sm text-foreground">
                                {formatCurrency(cost.amount)}
                              </p>
                              {cost.uncovered_amount > 0.009 && cost.uncovered_amount < cost.amount && (
                                <p className="text-[11px] font-mono text-red-600">
                                  متبقي: {formatCurrency(cost.uncovered_amount)}
                                </p>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: INVOICES SUMMARY */}
        <TabsContent value="invoices">
          <Card className="shadow-soft">
            <CardHeader>
              <CardTitle className="text-base">ملخص الفواتير المرتبطة بالمورد</CardTitle>
              <CardDescription>
                تجميع كافة بنود التكلفة حسب الفاتورة لمعرفة إجمالي نصيب المورد من كل فاتورة ونسبة التكلفة من مبيعاتها
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {!supplier.invoices_summary?.length ? (
                <p className="text-center text-muted-foreground py-12 text-sm">لا توجد فواتير مرتبطة</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>رقم الفاتورة</TableHead>
                        <TableHead>العميل</TableHead>
                        <TableHead>البنود والأعمال</TableHead>
                        <TableHead>إجمالي الفاتورة وتحصيلها</TableHead>
                        <TableHead>تكلفة المورد</TableHead>
                        <TableHead>حالة التغطية</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {supplier.invoices_summary.map((inv) => {
                        const custPay =
                          CUSTOMER_PAY_STATUS_MAP[inv.invoice_payment_status] ??
                          CUSTOMER_PAY_STATUS_MAP.unpaid;
                        return (
                          <TableRow
                            key={inv.invoice_id}
                            className="cursor-pointer hover:bg-muted/40"
                            onClick={() => navigate(`/invoices/${inv.invoice_id}`)}
                          >
                            <TableCell>
                              <div className="font-mono font-semibold text-primary flex items-center gap-1">
                                #{inv.invoice_number} <ArrowUpRight className="h-3.5 w-3.5" />
                              </div>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="text-[11px] text-muted-foreground">
                                  {safeFormatDate(inv.invoice_date)}
                                </span>
                                <InvoiceStatusBadge status={inv.invoice_status} isArchived={inv.is_archived} />
                              </div>
                            </TableCell>
                            <TableCell>
                              <p className="font-medium text-sm">{inv.customer_name}</p>
                              <p className={`text-[11px] ${custPay.color}`}>{custPay.label}</p>
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1 mb-1">
                                {inv.cost_types.map((ct, i) => (
                                  <Badge key={i} variant="secondary" className="text-[11px]">
                                    {ct}
                                  </Badge>
                                ))}
                              </div>
                              <p className="text-xs text-muted-foreground truncate max-w-[220px]">
                                {inv.items_count} بند: {inv.products.join('، ')}
                              </p>
                            </TableCell>
                            <TableCell>
                              <p className="font-mono font-medium text-sm">{formatCurrency(inv.invoice_total)}</p>
                              <p className="text-[11px] text-muted-foreground font-mono">
                                محصل: {formatCurrency(inv.invoice_paid_amount)}
                              </p>
                            </TableCell>
                            <TableCell>
                              <p className="font-mono font-bold text-orange-600">
                                {formatCurrency(inv.supplier_cost_total)}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {inv.cost_share_percentage}% من الفاتورة
                              </p>
                            </TableCell>
                            <TableCell>
                              <CoverageBadge status={inv.coverage_status} />
                              {inv.uncovered_amount > 0.009 && (
                                <p className="text-[11px] font-mono text-red-600 mt-0.5">
                                  متبقي: {formatCurrency(inv.uncovered_amount)}
                                </p>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: PAYMENTS HISTORY WITH EDIT / DELETE */}
        <TabsContent value="payments">
          <Card className="shadow-soft">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">سجل الدفعات المسجلة للمورد</CardTitle>
                <CardDescription>كافة الدفعات المصروفة مع ربطها المباشر بحسابات الخزينة</CardDescription>
              </div>
              {canPay && (
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingPayment(null);
                    setPaymentModalOpen(true);
                  }}
                  disabled={supplier.remaining_amount <= 0}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                >
                  <CreditCard className="h-4 w-4" /> دفعة جديدة
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {!supplier.payments?.length ? (
                <p className="text-center text-muted-foreground py-12 text-sm">لا توجد دفعات مسجلة لهذا المورد حتى الآن</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead>#</TableHead>
                        <TableHead>تاريخ الدفعة</TableHead>
                        <TableHead>حساب الصرف (الخزينة)</TableHead>
                        <TableHead>المبلغ</TableHead>
                        <TableHead>التسوية والملاحظات</TableHead>
                        {canPay && <TableHead className="text-center">إجراءات</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {supplier.payments.map((payment) => (
                        <TableRow key={payment.id} className="hover:bg-muted/40">
                          <TableCell className="font-mono text-xs text-muted-foreground">#{payment.id}</TableCell>
                          <TableCell className="text-sm">{safeFormatDate(payment.payment_date)}</TableCell>
                          <TableCell>
                            <PaymentMethodBadge method={payment.payment_method} />
                          </TableCell>
                          <TableCell className="font-mono font-bold text-emerald-600">
                            {formatCurrency(payment.amount)}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              {payment.settled_items && payment.settled_items.length > 0 && (
                                <Badge variant="secondary" className="text-[11px]">
                                  تسوية {payment.settled_items.length} بند محدد
                                </Badge>
                              )}
                              <p className="text-xs text-muted-foreground">{payment.notes || '-'}</p>
                            </div>
                          </TableCell>
                          {canPay && (
                            <TableCell>
                              <div className="flex items-center justify-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                  onClick={() => {
                                    setEditingPayment(payment);
                                    setPaymentModalOpen(true);
                                  }}
                                  title="تعديل الدفعة"
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-destructive hover:bg-destructive/10"
                                  onClick={() => setDeletingPayment(payment)}
                                  title="حذف الدفعة وإرجاع المبلغ للخزينة"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: SUPPLIER ANALYTICS */}
        <TabsContent value="analytics" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Monthly Activity Chart */}
            <Card className="shadow-soft">
              <CardHeader>
                <CardTitle className="text-base">النشاط الشهري مع المورد</CardTitle>
                <CardDescription>تطور قيمة الأعمال والتكاليف مقابل المدفوعات شهرياً</CardDescription>
              </CardHeader>
              <CardContent className="h-72">
                {supplier.monthly_activity?.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={supplier.monthly_activity}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <RechartsTooltip
                        formatter={(v: number) => formatCurrency(v)}
                        contentStyle={{ direction: 'rtl', borderRadius: 8 }}
                      />
                      <Legend />
                      <Bar dataKey="costs" name="تكاليف مسجلة" fill="#f97316" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="payments" name="مدفوعات مسددة" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
                    لا توجد بيانات شهرية بعد
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Cost Types Breakdown */}
            <Card className="shadow-soft">
              <CardHeader>
                <CardTitle className="text-base">تفصيل أنواع التكاليف والأعمال</CardTitle>
                <CardDescription>توزيع التكاليف مع المورد حسب نوع العمل أو المادة</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 max-h-72 overflow-y-auto">
                {!supplier.cost_types_breakdown?.length ? (
                  <p className="text-center text-muted-foreground py-12 text-sm">لا توجد بيانات</p>
                ) : (
                  supplier.cost_types_breakdown.map((ct, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <div>
                          <span className="font-medium">{ct.cost_type}</span>
                          <span className="text-xs text-muted-foreground mr-2">
                            ({ct.count} مرة • {ct.invoices_count} فاتورة)
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-orange-600">
                          {formatCurrency(ct.amount)} ({ct.percentage}%)
                        </span>
                      </div>
                      <Progress value={ct.percentage} className="h-1.5" />
                      {ct.uncovered_amount > 0.009 && (
                        <p className="text-[11px] text-red-600 font-mono">
                          غير مسدد منه: {formatCurrency(ct.uncovered_amount)}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Top Products */}
            <Card className="shadow-soft">
              <CardHeader>
                <CardTitle className="text-base">أكثر الأصناف والمنتجات تعاملاً</CardTitle>
                <CardDescription>الأصناف التي شارك هذا المورد في إنتاجها أو تنفيذها</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 max-h-72 overflow-y-auto">
                {!supplier.top_products?.length ? (
                  <p className="text-center text-muted-foreground py-10 text-sm">لا توجد أصناف</p>
                ) : (
                  supplier.top_products.map((prod, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <div>
                          <span className="font-medium">{prod.product_name}</span>
                          <span className="text-xs text-muted-foreground mr-2">
                            (الكمية: {prod.total_quantity} • {prod.count} بند)
                          </span>
                        </div>
                        <span className="font-mono font-semibold">
                          {formatCurrency(prod.amount)} ({prod.percentage}%)
                        </span>
                      </div>
                      <Progress value={prod.percentage} className="h-1.5" />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Top Customers */}
            <Card className="shadow-soft">
              <CardHeader>
                <CardTitle className="text-base">توزيع الأعمال حسب العملاء</CardTitle>
                <CardDescription>العملاء الذين ارتبطت فواتيرهم بهذا المورد</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 max-h-72 overflow-y-auto">
                {!supplier.top_customers?.length ? (
                  <p className="text-center text-muted-foreground py-10 text-sm">لا توجد بيانات</p>
                ) : (
                  supplier.top_customers.map((cust, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                          {cust.customer_id ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/customers/${cust.customer_id}`)}
                              className="font-medium hover:text-primary"
                            >
                              {cust.customer_name}
                            </button>
                          ) : (
                            <span className="font-medium">{cust.customer_name}</span>
                          )}
                          <span className="text-xs text-muted-foreground">({cust.invoices_count} فاتورة)</span>
                        </div>
                        <span className="font-mono font-semibold text-blue-600">
                          {formatCurrency(cust.supplier_cost_total)} ({cust.percentage}%)
                        </span>
                      </div>
                      <Progress value={cust.percentage} className="h-1.5" />
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Printable Account Statement Sheet */}
      <div style={{ display: 'none' }}>
        <div ref={printRef} dir="rtl" className="p-8 bg-white text-black font-sans text-sm space-y-6">
          <div className="flex items-start justify-between border-b-2 border-gray-800 pb-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">كشف حساب مورد</h1>
              <p className="text-gray-600 mt-1">
                المورد: <strong className="text-gray-900">{supplier.name}</strong> ({supplier.type_label})
              </p>
              {supplier.phone && <p className="text-gray-600">الهاتف: {supplier.phone}</p>}
              {supplier.address && <p className="text-gray-600">العنوان: {supplier.address}</p>}
            </div>
            <div className="text-left text-xs text-gray-600">
              <p>تاريخ الطباعة: {format(new Date(), 'yyyy-MM-dd HH:mm')}</p>
              <p>عدد الفواتير: {analytics?.invoices_count ?? 0}</p>
              <p>عدد الحركات: {supplier.ledger?.length ?? 0}</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 text-center">
            <div className="border rounded p-3">
              <p className="text-xs text-gray-500">إجمالي التكاليف المسجلة</p>
              <p className="text-lg font-bold mt-1">{formatCurrency(supplier.total_costs)}</p>
            </div>
            <div className="border rounded p-3">
              <p className="text-xs text-gray-500">إجمالي المدفوع</p>
              <p className="text-lg font-bold text-emerald-700 mt-1">{formatCurrency(supplier.paid_amount)}</p>
            </div>
            <div className="border rounded p-3 bg-gray-50">
              <p className="text-xs text-gray-500">الرصيد المستحق للمورد</p>
              <p className="text-lg font-bold text-red-700 mt-1">{formatCurrency(supplier.remaining_amount)}</p>
            </div>
          </div>

          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-gray-100 border-y border-gray-400">
                <th className="p-2 text-right">التاريخ</th>
                <th className="p-2 text-right">النوع</th>
                <th className="p-2 text-right">المرجع</th>
                <th className="p-2 text-right">البيان</th>
                <th className="p-2 text-left">مدين (+)</th>
                <th className="p-2 text-left">دائن (-)</th>
                <th className="p-2 text-left">الرصيد</th>
              </tr>
            </thead>
            <tbody>
              {[...(supplier.ledger || [])].reverse().map((row) => (
                <tr key={row.uid} className="border-b border-gray-200">
                  <td className="p-2 whitespace-nowrap">{row.date}</td>
                  <td className="p-2">{row.entry_type === 'cost' ? 'تكلفة' : 'سداد'}</td>
                  <td className="p-2">
                    {row.entry_type === 'cost'
                      ? `${row.invoice_number}${row.is_archived ? ' (مؤرشفة)' : ''}`
                      : row.method_label}
                  </td>
                  <td className="p-2">
                    {row.title} {row.subtitle ? `- ${row.subtitle}` : ''}
                  </td>
                  <td className="p-2 text-left">{row.debit > 0 ? formatCurrency(row.debit) : '-'}</td>
                  <td className="p-2 text-left">{row.credit > 0 ? formatCurrency(row.credit) : '-'}</td>
                  <td className="p-2 text-left font-bold">{formatCurrency(row.running_balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Supplier Dialog */}
      <SupplierFormDialog
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        editingSupplier={supplier}
      />

      {/* Add / Edit Payment Dialog */}
      <SupplierPaymentDialog
        open={paymentModalOpen}
        onOpenChange={(open) => {
          setPaymentModalOpen(open);
          if (!open) setEditingPayment(null);
        }}
        supplierId={supplier.id}
        supplierName={supplier.name}
        remainingAmount={supplier.remaining_amount}
        editingPayment={editingPayment}
        treasuryBalances={supplier.treasury_balances}
        uncoveredCosts={supplier.costs}
      />

      {/* Delete Payment Confirmation */}
      <Dialog
        open={!!deletingPayment}
        onOpenChange={(open) => {
          if (!open) setDeletingPayment(null);
        }}
      >
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-destructive">تأكيد حذف الدفعة</DialogTitle>
            <DialogDescription>
              هل أنت متأكد من حذف الدفعة رقم <strong>#{deletingPayment?.id}</strong> بمبلغ{' '}
              <strong>{formatCurrency(deletingPayment?.amount ?? 0)}</strong>؟
              سيتم إرجاع المبلغ تلقائياً إلى رصيد <strong>{deletingPayment?.method_label}</strong> وتحديث رصيد المورد.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeletingPayment(null)}>
              إلغاء
            </Button>
            <Button
              variant="destructive"
              onClick={() => deletingPayment && deletePaymentMutation.mutate(deletingPayment.id)}
              disabled={deletePaymentMutation.isPending}
            >
              {deletePaymentMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
              تأكيد الحذف وإرجاع المبلغ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
