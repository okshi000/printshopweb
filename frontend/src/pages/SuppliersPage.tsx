import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  format,
  startOfDay,
  startOfMonth,
  endOfMonth,
  subMonths,
  startOfYear,
} from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import {
  Plus,
  Pencil,
  Trash2,
  Eye,
  Truck,
  Phone,
  MapPin,
  Loader2,
  Banknote,
  AlertCircle,
  Search,
  Download,
  RefreshCw,
  TrendingUp,
  CheckCircle2,
  Clock,
  FileText,
  BarChart3,
  Activity,
  RotateCcw,
  Building2,
  Inbox,
  ShieldCheck,
  Wallet,
  Calendar as CalendarIcon,
  Layers,
  Users,
  ArrowUpRight,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { suppliersApi } from '../api';
import type { Supplier, SupplierStatistics } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { formatCurrency, formatNumber } from '@/lib/utils';
import SupplierFormDialog from '@/components/suppliers/SupplierFormDialog';
import SupplierPaymentDialog from '@/components/suppliers/SupplierPaymentDialog';
import {
  InvoiceStatusBadge,
  PaymentMethodBadge,
  SupplierTypeBadge,
} from '@/components/suppliers/SupplierBadges';
import { getErrorMessage, safeFormatDate } from '@/components/suppliers/supplierConstants';

type StatsPreset = '6m' | 'month' | 'last_month' | 'year' | 'all' | 'custom';

const PIE_COLORS = ['#f97316', '#8b5cf6', '#3b82f6', '#10b981', '#64748b'];

export default function SuppliersPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();

  const canCreate = hasPermission('suppliers.create') || hasPermission('create suppliers');
  const canEdit = hasPermission('suppliers.edit') || hasPermission('edit suppliers');
  const canDelete = hasPermission('suppliers.delete') || hasPermission('delete suppliers');
  const canPay = hasPermission('suppliers.payment') || hasPermission('payment suppliers');

  const [activeTab, setActiveTab] = useState('directory');
  const [page, setPage] = useState(1);

  // فلاتر دليل الموردين
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [debtFilter, setDebtFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOption, setSortOption] = useState('balance-desc');

  // فلاتر فترة التحليلات
  const [statsPreset, setStatsPreset] = useState<StatsPreset>('6m');
  const [statsFrom, setStatsFrom] = useState<string>(
    format(startOfMonth(subMonths(new Date(), 5)), 'yyyy-MM-dd')
  );
  const [statsTo, setStatsTo] = useState<string>(format(new Date(), 'yyyy-MM-dd'));

  // نوافذ الحوار
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [payingSupplier, setPayingSupplier] = useState<Supplier | null>(null);
  const [deleteConfirmSupplier, setDeleteConfirmSupplier] = useState<Supplier | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setTimeout(() => {
      setDebouncedSearch(value);
      setPage(1);
    }, 250);
  };

  const listParams = useMemo(() => {
    const [sortBy, sortDir] = sortOption.split('-');
    return {
      page,
      per_page: 15,
      sort_by: sortBy,
      sort_dir: sortDir,
      ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
      ...(typeFilter !== 'all' ? { type: typeFilter } : {}),
      ...(debtFilter !== 'all' ? { debt_status: debtFilter } : {}),
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
    };
  }, [page, sortOption, debouncedSearch, typeFilter, debtFilter, statusFilter]);

  const statsParams = useMemo(() => {
    if (statsPreset === 'all') return {};
    return {
      ...(statsFrom ? { date_from: statsFrom } : {}),
      ...(statsTo ? { date_to: statsTo } : {}),
    };
  }, [statsPreset, statsFrom, statsTo]);

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['suppliers', listParams],
    queryFn: async () => (await suppliersApi.list(listParams)).data,
  });

  const { data: stats, isLoading: statsLoading } = useQuery<SupplierStatistics>({
    queryKey: ['suppliers-statistics', statsParams],
    queryFn: async () => (await suppliersApi.statistics(statsParams)).data,
  });

  const suppliers: Supplier[] = data?.data || [];
  const filteredSummary = data?.filtered_summary;

  const deleteMutation = useMutation({
    mutationFn: (id: number) => suppliersApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      queryClient.invalidateQueries({ queryKey: ['suppliers-statistics'] });
      setDeleteConfirmSupplier(null);
      toast.success('تم إلغاء تفعيل المورد بنجاح');
    },
    onError: (err) => toast.error(getErrorMessage(err, 'فشل إلغاء تفعيل المورد')),
  });

  const handleStatsPreset = (preset: StatsPreset) => {
    setStatsPreset(preset);
    const now = new Date();
    if (preset === 'month') {
      setStatsFrom(format(startOfMonth(now), 'yyyy-MM-dd'));
      setStatsTo(format(now, 'yyyy-MM-dd'));
    } else if (preset === 'last_month') {
      const prev = subMonths(now, 1);
      setStatsFrom(format(startOfMonth(prev), 'yyyy-MM-dd'));
      setStatsTo(format(endOfMonth(prev), 'yyyy-MM-dd'));
    } else if (preset === '6m') {
      setStatsFrom(format(startOfMonth(subMonths(now, 5)), 'yyyy-MM-dd'));
      setStatsTo(format(now, 'yyyy-MM-dd'));
    } else if (preset === 'year') {
      setStatsFrom(format(startOfYear(now), 'yyyy-MM-dd'));
      setStatsTo(format(now, 'yyyy-MM-dd'));
    } else if (preset === 'all') {
      setStatsFrom('');
      setStatsTo('');
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setTypeFilter('all');
    setDebtFilter('all');
    setStatusFilter('all');
    setSortOption('balance-desc');
    setPage(1);
  };

  const handleRefreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    queryClient.invalidateQueries({ queryKey: ['suppliers-statistics'] });
    toast.success('تم تحديث بيانات الموردين والإحصائيات');
  };

  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      const res = await suppliersApi.export(listParams);
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data as BlobPart]);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `suppliers_${format(startOfDay(new Date()), 'yyyy-MM-dd')}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success('تم تصدير تقرير الموردين بنجاح');
    } catch {
      toast.error('فشل تصدير البيانات');
    } finally {
      setIsExporting(false);
    }
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center" dir="rtl">
        <AlertCircle className="h-16 w-16 text-destructive mb-4" />
        <h3 className="text-lg font-semibold mb-2">فشل تحميل قسم الموردين</h3>
        <p className="text-muted-foreground mb-4">حدث خطأ أثناء جلب البيانات من الخادم</p>
        <Button onClick={handleRefreshAll} variant="outline" className="gap-2">
          <RefreshCw className="h-4 w-4" /> إعادة المحاولة
        </Button>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="space-y-6"
      dir="rtl"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center shadow-md shadow-orange-500/20">
              <Truck className="h-6 w-6 text-white" />
            </div>
            إدارة الموردين والمطابع
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            متابعة حسابات الموردين، ربط التكاليف بالفواتير، كشوفات الحساب التفصيلية، والمستحقات المرتبطة بالخزينة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleRefreshAll} className="gap-1.5">
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            تحديث
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={isExporting}
            className="gap-1.5"
          >
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            تصدير CSV
          </Button>
          {canCreate && (
            <Button
              onClick={() => {
                setEditingSupplier(null);
                setFormModalOpen(true);
              }}
              className="gap-2 shadow-lg shadow-orange-500/20 bg-orange-500 hover:bg-orange-600 text-white"
            >
              <Plus className="h-4 w-4" />
              إضافة مورد جديد
            </Button>
          )}
        </div>
      </div>

      {/* KPI Hero Cards */}
      {statsLoading && !stats ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Total Debt */}
          <Card className="border-r-4 border-r-red-500 shadow-soft">
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">إجمالي المستحقات للموردين</p>
                  <p className="text-2xl font-bold text-red-600 dark:text-red-400 font-mono mt-1">
                    {formatCurrency(stats?.total_debt ?? 0)}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-red-500/10 flex items-center justify-center text-red-600">
                  <Clock className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-xs text-muted-foreground">
                <span>موردون دائنين: <strong className="text-foreground">{stats?.creditors_count ?? 0}</strong> من {stats?.total_suppliers ?? 0}</span>
                <span>متوسط: <strong className="font-mono text-foreground">{formatCurrency(stats?.average_debt_per_creditor ?? 0)}</strong></span>
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Total Purchases / Costs */}
          <Card className="border-r-4 border-r-orange-500 shadow-soft">
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">إجمالي تكاليف الأعمال المسجلة</p>
                  <p className="text-2xl font-bold text-orange-600 dark:text-orange-400 font-mono mt-1">
                    {formatCurrency(stats?.total_purchases ?? 0)}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-600">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-xs text-muted-foreground">
                <span><strong className="text-foreground">{formatNumber(stats?.total_linked_invoices ?? 0)}</strong> فاتورة</span>
                <span><strong className="text-foreground">{formatNumber(stats?.total_cost_items ?? 0)}</strong> بند تكلفة</span>
                <span>متوسط/فاتورة: <strong className="font-mono text-foreground">{formatCurrency(stats?.average_cost_per_invoice ?? 0)}</strong></span>
              </div>
            </CardContent>
          </Card>

          {/* Card 3: Total Paid + Progress */}
          <Card className="border-r-4 border-r-emerald-500 shadow-soft">
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">إجمالي المدفوعات المسددة</p>
                  <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono mt-1">
                    {formatCurrency(stats?.total_paid ?? 0)}
                  </p>
                </div>
                <div className="h-10 w-10 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">نسبة السداد الإجمالية ({stats?.total_payments_count ?? 0} دفعة)</span>
                  <span className="font-bold text-emerald-600">{stats?.overall_payment_rate ?? 0}%</span>
                </div>
                <Progress value={stats?.overall_payment_rate ?? 0} className="h-1.5" />
              </div>
            </CardContent>
          </Card>

          {/* Card 4: This Month & Activity */}
          <Card className="border-r-4 border-r-blue-500 shadow-soft">
            <CardContent className="p-5">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">حركة الشهر الحالي (تكاليف / سداد)</p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-lg font-bold font-mono text-foreground">
                      {formatCurrency(stats?.periods.month_costs ?? 0)}
                    </span>
                    <span className="text-xs text-muted-foreground">/</span>
                    <span className="text-sm font-bold font-mono text-emerald-600">
                      {formatCurrency(stats?.periods.month_payments ?? 0)}
                    </span>
                  </div>
                </div>
                <div className="h-10 w-10 rounded-xl bg-blue-500/10 flex items-center justify-center text-blue-600">
                  <Activity className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t flex items-center justify-between text-xs text-muted-foreground">
                <span>اليوم: <strong className="text-foreground font-mono">{formatCurrency(stats?.periods.today_costs ?? 0)}</strong></span>
                <span>الأسبوع: <strong className="text-foreground font-mono">{formatCurrency(stats?.periods.week_costs ?? 0)}</strong></span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Treasury Snapshot Bar */}
      {stats?.treasury_balances && (
        <Card className="bg-muted/30 border-dashed">
          <CardContent className="py-3 px-4 flex flex-wrap items-center justify-between gap-4 text-sm">
            <div className="flex items-center gap-2 font-medium text-foreground">
              <Wallet className="h-4 w-4 text-primary" />
              <span>أرصدة الخزينة المتاحة للسداد:</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
              <span className="flex items-center gap-1.5">
                <Inbox className="h-3.5 w-3.5 text-emerald-600" />
                درج المكتب:
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(stats.treasury_balances.drawer)}
                </strong>
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-purple-600" />
                الخزينة:
                <strong className="font-mono text-purple-700 dark:text-purple-400">
                  {formatCurrency(stats.treasury_balances.vault)}
                </strong>
              </span>
              <span className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-blue-600" />
                المصرف:
                <strong className="font-mono text-blue-700 dark:text-blue-400">
                  {formatCurrency(stats.treasury_balances.bank)}
                </strong>
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold font-mono text-xs">
                الإجمالي: {formatCurrency(stats.treasury_balances.total)}
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Content Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid w-full sm:w-auto sm:inline-grid grid-cols-3 h-11">
          <TabsTrigger value="directory" className="gap-2">
            <Truck className="h-4 w-4" />
            <span>دليل الموردين والأرصدة</span>
          </TabsTrigger>
          <TabsTrigger value="analytics" className="gap-2">
            <BarChart3 className="h-4 w-4" />
            <span>الإحصائيات والتحليلات</span>
          </TabsTrigger>
          <TabsTrigger value="activity" className="gap-2">
            <Layers className="h-4 w-4" />
            <span>آخر العمليات والتكاليف</span>
          </TabsTrigger>
        </TabsList>

        {/* ================= TAB 1: SUPPLIERS DIRECTORY ================= */}
        <TabsContent value="directory" className="space-y-4">
          {/* Filter Bar */}
          <Card className="shadow-soft">
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="relative lg:col-span-2">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    type="text"
                    placeholder="بحث بالاسم أو الهاتف أو العنوان..."
                    value={search}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="pr-9"
                  />
                </div>

                <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="التصنيف" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">جميع التصنيفات</SelectItem>
                    <SelectItem value="printer">مطبعة</SelectItem>
                    <SelectItem value="designer">مصمم</SelectItem>
                    <SelectItem value="service">خدمات</SelectItem>
                    <SelectItem value="material">مواد خام</SelectItem>
                    <SelectItem value="other">أخرى</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={debtFilter} onValueChange={(v) => { setDebtFilter(v); setPage(1); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="حالة الرصيد" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الأرصدة</SelectItem>
                    <SelectItem value="with_debt">له مستحقات (دائن)</SelectItem>
                    <SelectItem value="settled">مسدد بالكامل (صفر)</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
                  <SelectTrigger>
                    <SelectValue placeholder="الحالة" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">الكل (نشط وغير نشط)</SelectItem>
                    <SelectItem value="active">النشطون فقط</SelectItem>
                    <SelectItem value="inactive">غير النشطين</SelectItem>
                  </SelectContent>
                </Select>

                <div className="flex gap-2">
                  <Select value={sortOption} onValueChange={(v) => { setSortOption(v); setPage(1); }}>
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder="ترتيب حسب" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="balance-desc">الأكثر مستحقات</SelectItem>
                      <SelectItem value="balance-asc">الأقل مستحقات</SelectItem>
                      <SelectItem value="purchases-desc">الأعلى تعاملاً</SelectItem>
                      <SelectItem value="paid-desc">الأعلى سداداً</SelectItem>
                      <SelectItem value="invoices-desc">الأكثر فواتير</SelectItem>
                      <SelectItem value="name-asc">الاسم (أ - ي)</SelectItem>
                      <SelectItem value="name-desc">الاسم (ي - أ)</SelectItem>
                      <SelectItem value="latest-desc">الأحدث تحديثاً</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={handleResetFilters}
                    title="إعادة ضبط الفلاتر"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Filtered Summary Banner */}
          {filteredSummary && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-muted/40 border text-xs sm:text-sm">
              <span>
                نتائج البحث: <strong className="text-foreground">{filteredSummary.count}</strong> مورد
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  إجمالي التكاليف:{' '}
                  <strong className="font-mono text-orange-600">
                    {formatCurrency(filteredSummary.total_purchases)}
                  </strong>
                </span>
                <span>
                  المدفوع:{' '}
                  <strong className="font-mono text-emerald-600">
                    {formatCurrency(filteredSummary.total_paid)}
                  </strong>
                </span>
                <span>
                  المستحق:{' '}
                  <strong className="font-mono text-red-600">
                    {formatCurrency(filteredSummary.total_debt)}
                  </strong>
                </span>
              </div>
            </div>
          )}

          {/* Suppliers Table */}
          <Card className="shadow-soft">
            <CardContent className="p-0">
              {isLoading ? (
                <div className="p-6 space-y-4">
                  {[...Array(5)].map((_, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <Skeleton className="h-10 w-10 rounded-full" />
                      <div className="space-y-2 flex-1">
                        <Skeleton className="h-4 w-1/4" />
                        <Skeleton className="h-3 w-1/3" />
                      </div>
                      <Skeleton className="h-8 w-24" />
                    </div>
                  ))}
                </div>
              ) : suppliers.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center px-4">
                  <div className="h-20 w-20 rounded-full bg-muted/50 flex items-center justify-center mb-4">
                    <Truck className="h-10 w-10 text-muted-foreground" />
                  </div>
                  <h3 className="text-lg font-semibold mb-1">لا يوجد موردون مطابقون</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    جرّب تغيير خيارات البحث والفلترة أو أضف مورداً جديداً
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={handleResetFilters}>إعادة ضبط الفلاتر</Button>
                    {canCreate && (
                      <Button
                        onClick={() => {
                          setEditingSupplier(null);
                          setFormModalOpen(true);
                        }}
                        className="bg-orange-500 hover:bg-orange-600 text-white"
                      >
                        <Plus className="h-4 w-4 ml-1" /> إضافة مورد
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40 hover:bg-muted/40">
                        <TableHead className="font-semibold">المورد وبيانات التواصل</TableHead>
                        <TableHead className="font-semibold">التصنيف</TableHead>
                        <TableHead className="font-semibold">حجم العمل</TableHead>
                        <TableHead className="font-semibold">إجمالي التكاليف</TableHead>
                        <TableHead className="font-semibold">المدفوع والسداد</TableHead>
                        <TableHead className="font-semibold">الرصيد المستحق</TableHead>
                        <TableHead className="font-semibold text-center">الإجراءات</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <AnimatePresence mode="popLayout">
                        {suppliers.map((supplier, idx) => {
                          const totalPurchases = parseFloat(String(supplier.total_purchases ?? 0));
                          const totalPaid = parseFloat(String(supplier.total_paid ?? 0));
                          const balanceDue = parseFloat(String(supplier.balance_due ?? supplier.total_debt ?? 0));
                          const ratio = supplier.payment_ratio ?? 0;

                          return (
                            <motion.tr
                              key={supplier.id}
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: idx * 0.03 }}
                              className={`group border-b border-border/50 hover:bg-muted/40 transition-colors ${
                                !supplier.is_active ? 'opacity-65' : ''
                              }`}
                            >
                              {/* Name + Contact */}
                              <TableCell>
                                <div
                                  className="flex items-start gap-3 cursor-pointer"
                                  onClick={() => navigate(`/suppliers/${supplier.id}`)}
                                >
                                  <div className="h-10 w-10 rounded-full bg-gradient-to-br from-orange-500/20 to-amber-500/10 flex items-center justify-center shrink-0 mt-0.5">
                                    <Truck className="h-5 w-5 text-orange-600" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-semibold text-foreground hover:text-primary transition-colors">
                                        {supplier.name}
                                      </span>
                                      {!supplier.is_active && (
                                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4">
                                          غير نشط
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                                      {supplier.phone && (
                                        <span className="flex items-center gap-1 font-mono">
                                          <Phone className="h-3 w-3" /> {supplier.phone}
                                        </span>
                                      )}
                                      {supplier.address && (
                                        <span className="flex items-center gap-1 truncate max-w-[180px]">
                                          <MapPin className="h-3 w-3" /> {supplier.address}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </TableCell>

                              {/* Type */}
                              <TableCell>
                                <SupplierTypeBadge type={supplier.type} label={supplier.type_label} />
                              </TableCell>

                              {/* Operational Volume */}
                              <TableCell>
                                <div className="space-y-0.5 text-xs">
                                  <div className="flex items-center gap-1.5">
                                    <FileText className="h-3.5 w-3.5 text-blue-500" />
                                    <span className="font-semibold">{supplier.invoices_count ?? 0}</span>
                                    <span className="text-muted-foreground">فاتورة</span>
                                    <span className="text-muted-foreground">({supplier.costs_count ?? 0} بند)</span>
                                  </div>
                                  <div className="flex items-center gap-2 text-muted-foreground">
                                    <span className="flex items-center gap-1">
                                      <Users className="h-3 w-3" /> {supplier.customers_count ?? 0} عميل
                                    </span>
                                    {supplier.last_cost_date && (
                                      <span>• آخر عمل {safeFormatDate(supplier.last_cost_date, 'dd/MM')}</span>
                                    )}
                                  </div>
                                </div>
                              </TableCell>

                              {/* Total Purchases */}
                              <TableCell>
                                <div className="space-y-0.5">
                                  <span className="font-mono font-semibold text-sm text-foreground">
                                    {formatCurrency(totalPurchases)}
                                  </span>
                                  {(supplier.archived_costs ?? 0) > 0 && (
                                    <p className="text-[11px] text-amber-600 dark:text-amber-400 font-mono">
                                      منها مؤرشف: {formatCurrency(supplier.archived_costs ?? 0)}
                                    </p>
                                  )}
                                  {(supplier.pending_work_costs ?? 0) > 0 && (
                                    <p className="text-[11px] text-sky-600 dark:text-sky-400 font-mono">
                                      أعمال جارية: {formatCurrency(supplier.pending_work_costs ?? 0)}
                                    </p>
                                  )}
                                </div>
                              </TableCell>

                              {/* Total Paid + Ratio */}
                              <TableCell>
                                <div className="space-y-1 min-w-[130px]">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-mono font-semibold text-emerald-600">
                                      {formatCurrency(totalPaid)}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground font-semibold">
                                      {ratio}%
                                    </span>
                                  </div>
                                  <Progress value={ratio} className="h-1.5" />
                                  <div className="text-[10px] text-muted-foreground">
                                    {supplier.payments_count ?? 0} دفعة
                                    {supplier.last_payment_date ? ` • آخرها ${safeFormatDate(supplier.last_payment_date, 'dd/MM/yyyy')}` : ''}
                                  </div>
                                </div>
                              </TableCell>

                              {/* Balance Due */}
                              <TableCell>
                                <div className="space-y-1">
                                  <Badge
                                    variant={balanceDue > 0.009 ? 'destructive' : 'default'}
                                    className={`font-mono text-xs px-2.5 py-0.5 ${
                                      balanceDue <= 0.009
                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                        : ''
                                    }`}
                                  >
                                    {formatCurrency(balanceDue)}
                                  </Badge>
                                  {balanceDue > 0 && (supplier.costs_on_paid_invoices ?? 0) > 0 && (
                                    <p className="text-[10px] text-muted-foreground">
                                      فواتير محصّلة: {formatCurrency(supplier.costs_on_paid_invoices ?? 0)}
                                    </p>
                                  )}
                                </div>
                              </TableCell>

                              {/* Actions */}
                              <TableCell>
                                <div className="flex items-center justify-center gap-1">
                                  {canPay && balanceDue > 0.009 && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-8 px-2.5 text-xs gap-1 border-emerald-500/40 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                                      onClick={() => setPayingSupplier(supplier)}
                                      title="تسجيل دفعة"
                                    >
                                      <Banknote className="h-3.5 w-3.5" />
                                      سداد
                                    </Button>
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-primary hover:bg-primary/10"
                                    onClick={() => navigate(`/suppliers/${supplier.id}`)}
                                    title="تفاصيل الحساب والإحصائيات"
                                  >
                                    <Eye className="h-4 w-4" />
                                  </Button>
                                  {canEdit && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                                      onClick={() => {
                                        setEditingSupplier(supplier);
                                        setFormModalOpen(true);
                                      }}
                                      title="تعديل المورد"
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </Button>
                                  )}
                                  {canDelete && supplier.is_active && (
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:bg-destructive/10"
                                      onClick={() => setDeleteConfirmSupplier(supplier)}
                                      title="إلغاء تفعيل المورد"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </motion.tr>
                          );
                        })}
                      </AnimatePresence>
                    </TableBody>
                  </Table>
                </div>
              )}

              {/* Pagination */}
              {data && data.last_page > 1 && (
                <div className="flex items-center justify-center gap-2 p-4 border-t border-border/50">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                  >
                    السابق
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    صفحة {data.current_page} من {data.last_page}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage((p) => Math.min(data.last_page, p + 1))}
                    disabled={page === data.last_page}
                  >
                    التالي
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ================= TAB 2: ANALYTICS & CHARTS ================= */}
        <TabsContent value="analytics" className="space-y-6">
          {/* Date Filter Controls for Analytics */}
          <Card className="shadow-soft">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: '6m', label: 'آخر 6 أشهر' },
                  { id: 'month', label: 'هذا الشهر' },
                  { id: 'last_month', label: 'الشهر الماضي' },
                  { id: 'year', label: 'هذا العام' },
                  { id: 'all', label: 'كل الفترات' },
                ].map((p) => (
                  <Button
                    key={p.id}
                    variant={statsPreset === p.id ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => handleStatsPreset(p.id as StatsPreset)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-sm">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="gap-1.5 font-normal">
                      <CalendarIcon className="h-3.5 w-3.5" />
                      من: {statsFrom ? safeFormatDate(statsFrom) : 'البداية'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="end">
                    <Calendar
                      mode="single"
                      selected={statsFrom ? new Date(statsFrom + 'T12:00:00') : undefined}
                      onSelect={(d) => {
                        if (d) {
                          setStatsPreset('custom');
                          setStatsFrom(format(d, 'yyyy-MM-dd'));
                        }
                      }}
                    />
                  </PopoverContent>
                </Popover>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" size="sm" className="gap-1.5 font-normal">
                      <CalendarIcon className="h-3.5 w-3.5" />
                      إلى: {statsTo ? safeFormatDate(statsTo) : 'الآن'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="end">
                    <Calendar
                      mode="single"
                      selected={statsTo ? new Date(statsTo + 'T12:00:00') : undefined}
                      onSelect={(d) => {
                        if (d) {
                          setStatsPreset('custom');
                          setStatsTo(format(d, 'yyyy-MM-dd'));
                        }
                      }}
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </CardContent>
          </Card>

          {/* Filtered Period Summary Strip */}
          {stats && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">التكاليف خلال الفترة المحددة</p>
                  <p className="text-xl font-bold font-mono text-orange-600 mt-1">
                    {formatCurrency(stats.periods.filtered_costs)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {stats.periods.filtered_costs_count} بند تكلفة مسجل
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">المدفوعات للموردين خلال الفترة</p>
                  <p className="text-xl font-bold font-mono text-emerald-600 mt-1">
                    {formatCurrency(stats.periods.filtered_payments)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {stats.periods.filtered_payments_count} عملية دفع
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">صافي التغير في ذمم الموردين بالفترة</p>
                  <p
                    className={`text-xl font-bold font-mono mt-1 ${
                      stats.periods.filtered_costs - stats.periods.filtered_payments > 0
                        ? 'text-red-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {formatCurrency(stats.periods.filtered_costs - stats.periods.filtered_payments)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    إجمالي مبيعات الفواتير المرتبطة: {formatCurrency(stats.total_linked_revenue)}
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Charts Grid */}
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Monthly Trend BarChart */}
            <Card className="lg:col-span-2 shadow-soft">
              <CardHeader>
                <CardTitle className="text-base">الاتجاه الشهري: التكاليف الجديدة مقابل المدفوعات</CardTitle>
                <CardDescription>مقارنة حجم الالتزامات الشهرية مع المدفوعات الفعلية للموردين</CardDescription>
              </CardHeader>
              <CardContent className="h-80">
                {stats?.monthly_trend?.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stats.monthly_trend}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <RechartsTooltip
                        formatter={(value: number) => formatCurrency(value)}
                        contentStyle={{ direction: 'rtl', borderRadius: 8 }}
                      />
                      <Legend />
                      <Bar dataKey="costs" name="تكاليف مسجلة" fill="#f97316" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="payments" name="مدفوعات مسددة" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
                    لا توجد بيانات كافية لعرض الرسم البياني
                  </div>
                )}
              </CardContent>
            </Card>

            {/* By Supplier Type Pie */}
            <Card className="shadow-soft">
              <CardHeader>
                <CardTitle className="text-base">توزيع التعاملات حسب التصنيف</CardTitle>
                <CardDescription>حصة كل تصنيف من إجمالي التكاليف</CardDescription>
              </CardHeader>
              <CardContent className="h-80 flex flex-col justify-between">
                {stats?.by_type?.some((t) => t.purchases > 0) ? (
                  <>
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={stats.by_type.filter((t) => t.purchases > 0)}
                            dataKey="purchases"
                            nameKey="label"
                            innerRadius={45}
                            outerRadius={75}
                            paddingAngle={3}
                          >
                            {stats.by_type
                              .filter((t) => t.purchases > 0)
                              .map((_, idx) => (
                                <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                              ))}
                          </Pie>
                          <RechartsTooltip formatter={(v: number) => formatCurrency(v)} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 text-xs">
                      {stats.by_type.map((t, idx) => (
                        <div key={t.type} className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                            />
                            {t.label} ({t.count})
                          </span>
                          <span className="font-mono font-semibold">
                            {formatCurrency(t.purchases)} ({t.share_of_purchases}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
                    لا توجد تكاليف مسجلة بعد
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Operational Breakdown & Payment Methods */}
          {stats && (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Invoice Status & Collection Correlation */}
              <Card className="shadow-soft">
                <CardHeader>
                  <CardTitle className="text-base">تحليل التكاليف حسب حالة الفاتورة وتحصيل العملاء</CardTitle>
                  <CardDescription>توزيع تكاليف الموردين مقارنة بحالة التسليم والسداد من الزبائن</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 text-sm">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                      <p className="text-xs text-muted-foreground">فواتير محصّلة بالكامل من الزبون</p>
                      <p className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(stats.costs_status_breakdown.costs_on_paid_invoices)}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20">
                      <p className="text-xs text-muted-foreground">فواتير غير محصّلة أو تحصيل جزئي</p>
                      <p className="text-lg font-bold font-mono text-rose-700 dark:text-rose-400">
                        {formatCurrency(
                          stats.costs_status_breakdown.costs_on_partial_invoices +
                            stats.costs_status_breakdown.costs_on_unpaid_invoices
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">فواتير مسلّمة للعملاء:</span>
                      <span className="font-mono font-semibold">{formatCurrency(stats.costs_status_breakdown.delivered_costs)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">فواتير قيد التنفيذ / جاهزة / جديدة:</span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(
                          stats.costs_status_breakdown.in_progress_costs +
                            stats.costs_status_breakdown.ready_costs +
                            stats.costs_status_breakdown.new_costs
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">فواتير نشطة:</span>
                      <span className="font-mono font-semibold">{formatCurrency(stats.costs_status_breakdown.active_costs)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">فواتير مؤرشفة:</span>
                      <span className="font-mono font-semibold text-amber-600">{formatCurrency(stats.costs_status_breakdown.archived_costs)}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Payments by Treasury Method */}
              <Card className="shadow-soft">
                <CardHeader>
                  <CardTitle className="text-base">توزيع مدفوعات الموردين حسب حساب الدفع</CardTitle>
                  <CardDescription>حجم المبالغ الخارجة للموردين من كل صندوق في الفترة المحددة</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {stats.payments_by_method.map((m) => (
                    <div key={m.method} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2">
                          <PaymentMethodBadge method={m.method} />
                          <span className="text-xs text-muted-foreground">({m.count} عملية)</span>
                        </div>
                        <span className="font-mono font-semibold">
                          {formatCurrency(m.amount)}{' '}
                          <span className="text-xs text-muted-foreground">({m.percentage}%)</span>
                        </span>
                      </div>
                      <Progress value={m.percentage} className="h-2" />
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}

          {/* Top Creditors & Cost Types Breakdown */}
          {stats && (
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Top Creditors */}
              <Card className="shadow-soft">
                <CardHeader>
                  <CardTitle className="text-base">الموردون أصحاب المستحقات الحالية</CardTitle>
                  <CardDescription>ترتيب الموردين تنازلياً حسب الرصيد المستحق</CardDescription>
                </CardHeader>
                <CardContent>
                  {stats.top_creditors.length === 0 ? (
                    <p className="text-center text-muted-foreground py-8 text-sm">
                      لا توجد مستحقات غير مسددة لأي مورد حالياً
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {stats.top_creditors.map((c) => (
                        <div
                          key={c.id}
                          onClick={() => navigate(`/suppliers/${c.id}`)}
                          className="p-3 rounded-lg border hover:bg-muted/50 cursor-pointer transition-colors space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold">{c.name}</span>
                              <SupplierTypeBadge type={c.type} label={c.type_label} />
                            </div>
                            <span className="font-mono font-bold text-red-600">
                              {formatCurrency(c.total_debt)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>{c.invoices_count} فاتورة ({c.costs_count} بند) • مدفوع {c.payment_ratio}%</span>
                            <span>{c.percentage_of_debt}% من إجمالي الديون</span>
                          </div>
                          <Progress value={c.percentage_of_debt} className="h-1.5" />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Cost Types Breakdown */}
              <Card className="shadow-soft">
                <CardHeader>
                  <CardTitle className="text-base">توزيع أنواع التكاليف المسجلة على الموردين</CardTitle>
                  <CardDescription>أكثر البنود والأعمال تكراراً وتكلفة (خلال الفترة المحددة)</CardDescription>
                </CardHeader>
                <CardContent>
                  {stats.cost_types_breakdown.length === 0 ? (
                    <p className="text-center text-muted-foreground py-8 text-sm">
                      لا توجد تكاليف في الفترة المحددة
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                      {stats.cost_types_breakdown.map((ct, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="flex items-center justify-between text-sm">
                            <div>
                              <span className="font-medium">{ct.cost_type}</span>
                              <span className="text-xs text-muted-foreground mr-2">
                                ({ct.count} مرة • {ct.invoices_count} فاتورة • {ct.suppliers_count} مورد)
                              </span>
                            </div>
                            <span className="font-mono font-semibold text-orange-600">
                              {formatCurrency(ct.amount)} ({ct.percentage}%)
                            </span>
                          </div>
                          <Progress value={ct.percentage} className="h-1.5" />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* ================= TAB 3: RECENT SYSTEM-WIDE ACTIVITY ================= */}
        <TabsContent value="activity" className="grid gap-6 lg:grid-cols-2">
          {/* Recent Costs */}
          <Card className="shadow-soft">
            <CardHeader>
              <CardTitle className="text-base">أحدث بنود التكاليف المسجلة للموردين</CardTitle>
              <CardDescription>آخر 15 تكلفة مسندة لمورد في الفواتير</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {!stats?.recent_costs?.length ? (
                <p className="text-center text-muted-foreground py-10 text-sm">لا توجد تكاليف مسجلة</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>المورد</TableHead>
                      <TableHead>الفاتورة والبند</TableHead>
                      <TableHead>التكلفة</TableHead>
                      <TableHead className="text-left">المبلغ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.recent_costs.map((rc) => (
                      <TableRow key={rc.id}>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => navigate(`/suppliers/${rc.supplier_id}`)}
                            className="font-medium hover:text-primary text-right"
                          >
                            {rc.supplier_name}
                          </button>
                          <p className="text-[11px] text-muted-foreground">
                            {safeFormatDate(rc.invoice_date)}
                          </p>
                        </TableCell>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => navigate(`/invoices/${rc.invoice_id}`)}
                            className="text-xs font-mono font-semibold text-primary hover:underline flex items-center gap-1"
                          >
                            #{rc.invoice_number} <ArrowUpRight className="h-3 w-3" />
                          </button>
                          <p className="text-[11px] text-muted-foreground truncate max-w-[160px]">
                            {rc.product_name} {rc.customer_name ? `(${rc.customer_name})` : ''}
                          </p>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <span className="text-xs font-medium block">{rc.cost_type}</span>
                            <InvoiceStatusBadge status={rc.invoice_status} isArchived={rc.is_archived} />
                          </div>
                        </TableCell>
                        <TableCell className="text-left font-mono font-semibold text-orange-600">
                          {formatCurrency(rc.amount)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* Recent Payments */}
          <Card className="shadow-soft">
            <CardHeader>
              <CardTitle className="text-base">أحدث الدفعات المدفوعة للموردين</CardTitle>
              <CardDescription>آخر 15 عملية سداد من الخزينة أو المصرف</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {!stats?.recent_payments?.length ? (
                <p className="text-center text-muted-foreground py-10 text-sm">لا توجد دفعات مسجلة</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>المورد</TableHead>
                      <TableHead>التاريخ</TableHead>
                      <TableHead>الحساب</TableHead>
                      <TableHead className="text-left">المبلغ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.recent_payments.map((rp) => (
                      <TableRow key={rp.id}>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => navigate(`/suppliers/${rp.supplier_id}`)}
                            className="font-medium hover:text-primary text-right"
                          >
                            {rp.supplier_name}
                          </button>
                          {rp.notes && (
                            <p className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                              {rp.notes}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">{safeFormatDate(rp.payment_date)}</TableCell>
                        <TableCell>
                          <PaymentMethodBadge method={rp.payment_method} />
                        </TableCell>
                        <TableCell className="text-left font-mono font-semibold text-emerald-600">
                          {formatCurrency(rp.amount)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modals */}
      <SupplierFormDialog
        open={formModalOpen}
        onOpenChange={(open) => {
          setFormModalOpen(open);
          if (!open) setEditingSupplier(null);
        }}
        editingSupplier={editingSupplier}
      />

      <SupplierPaymentDialog
        open={!!payingSupplier}
        onOpenChange={(open) => {
          if (!open) setPayingSupplier(null);
        }}
        supplierId={payingSupplier?.id ?? null}
        supplierName={payingSupplier?.name ?? ''}
        remainingAmount={parseFloat(String(payingSupplier?.balance_due ?? payingSupplier?.total_debt ?? 0))}
        treasuryBalances={stats?.treasury_balances ?? null}
      />

      <Dialog
        open={!!deleteConfirmSupplier}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirmSupplier(null);
        }}
      >
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-destructive">تأكيد إلغاء تفعيل المورد</DialogTitle>
            <DialogDescription>
              هل أنت متأكد من إلغاء تفعيل المورد <strong>{deleteConfirmSupplier?.name}</strong>؟ ستبقى كافة الفواتير والمدفوعات التاريخية محفوظة، ويمكنك إعادة تفعيله لاحقاً من التعديل.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteConfirmSupplier(null)}>
              إلغاء
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmSupplier && deleteMutation.mutate(deleteConfirmSupplier.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
              تأكيد الإلغاء
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
