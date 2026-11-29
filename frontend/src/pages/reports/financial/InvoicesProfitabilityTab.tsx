import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  format,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subMonths,
  startOfYear,
  endOfYear,
} from 'date-fns';
import {
  Receipt,
  Search,
  Download,
  TrendingUp,
  AlertTriangle,
  Award,
  Percent,
  Layers,
  ChevronDown,
  ChevronLeft,
  ArrowUpDown,
  ExternalLink,
  Calendar,
  Filter,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StatsCard } from '@/components/reports/cards';
import { ReportLoading } from '@/components/reports/common';
import { ComboChart } from '@/components/charts';
import { financialApi } from '@/api/reports/financial.api';
import { useReportExport } from '@/hooks/reports';
import { formatCurrency, formatNumber } from '@/lib/utils';
import type {
  InvoiceProfitabilityFilters,
  InvoiceProfitabilityItem,
  InvoiceProfitabilityPeriodRow,
  InvoiceProfitabilityStats,
} from '@/types/reports/financial.types';

type TimePreset = 'today' | 'week' | 'month' | 'last_month' | 'year' | 'all' | 'custom';

interface InvoicesProfitabilityTabProps {
  initialStartDate?: string;
  initialEndDate?: string;
}

function getPresetDates(preset: TimePreset): { start_date?: string; end_date?: string; all_time?: boolean } {
  const now = new Date();
  switch (preset) {
    case 'today':
      return {
        start_date: format(startOfDay(now), 'yyyy-MM-dd'),
        end_date: format(endOfDay(now), 'yyyy-MM-dd'),
        all_time: false,
      };
    case 'week':
      return {
        start_date: format(startOfWeek(now, { weekStartsOn: 6 }), 'yyyy-MM-dd'),
        end_date: format(endOfWeek(now, { weekStartsOn: 6 }), 'yyyy-MM-dd'),
        all_time: false,
      };
    case 'month':
      return {
        start_date: format(startOfMonth(now), 'yyyy-MM-dd'),
        end_date: format(endOfMonth(now), 'yyyy-MM-dd'),
        all_time: false,
      };
    case 'last_month': {
      const last = subMonths(now, 1);
      return {
        start_date: format(startOfMonth(last), 'yyyy-MM-dd'),
        end_date: format(endOfMonth(last), 'yyyy-MM-dd'),
        all_time: false,
      };
    }
    case 'year':
      return {
        start_date: format(startOfYear(now), 'yyyy-MM-dd'),
        end_date: format(endOfYear(now), 'yyyy-MM-dd'),
        all_time: false,
      };
    case 'all':
      return { all_time: true };
    default:
      return { all_time: false };
  }
}

const invoiceStatusMap: Record<
  string,
  { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }
> = {
  new: { label: 'جديدة', variant: 'outline' },
  in_progress: { label: 'قيد التنفيذ', variant: 'secondary' },
  ready: { label: 'جاهزة', variant: 'default' },
  delivered: { label: 'تم التسليم', variant: 'default' },
};

function computeStatsFromInvoices(included: InvoiceProfitabilityItem[]): InvoiceProfitabilityStats {
  const totalInvoices = included.length;
  const totalRevenue = included.reduce((sum, r) => sum + r.total, 0);
  const totalSubtotal = included.reduce((sum, r) => sum + r.subtotal, 0);
  const totalDiscounts = included.reduce((sum, r) => sum + r.discount, 0);
  const totalCosts = included.reduce((sum, r) => sum + r.total_cost, 0);
  const totalInternalCosts = included.reduce((sum, r) => sum + r.internal_cost, 0);
  const totalExternalCosts = included.reduce((sum, r) => sum + r.external_cost, 0);
  const totalProfit = included.reduce((sum, r) => sum + r.profit, 0);
  const totalPaid = included.reduce((sum, r) => sum + r.paid_amount, 0);
  const totalRemaining = included.reduce((sum, r) => sum + r.remaining_amount, 0);

  const overallMargin = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;
  const avgProfit = totalInvoices > 0 ? totalProfit / totalInvoices : 0;
  const avgInvoiceValue = totalInvoices > 0 ? totalRevenue / totalInvoices : 0;

  const withCost = included.filter((r) => r.total_cost > 0);
  const withCostCount = withCost.length;
  const costCoverageRate = totalInvoices > 0 ? (withCostCount / totalInvoices) * 100 : 0;
  const withCostRevenue = withCost.reduce((sum, r) => sum + r.total, 0);
  const withCostProfit = withCost.reduce((sum, r) => sum + r.profit, 0);
  const withCostMargin = withCostRevenue > 0 ? (withCostProfit / withCostRevenue) * 100 : 0;

  const profitableCount = included.filter((r) => r.profit > 0).length;
  const lossCount = included.filter((r) => r.profit < 0).length;
  const zeroCostCount = included.filter((r) => r.total_cost <= 0).length;
  const highMarginCount = withCost.filter((r) => r.profit_margin >= 30).length;
  const lowMarginCount = withCost.filter((r) => r.profit >= 0 && r.profit_margin < 20).length;

  const highestProfitInv =
    included.length > 0
      ? included.reduce((best, cur) => (cur.profit > best.profit ? cur : best), included[0])
      : null;

  const marginCandidates = withCost.filter((r) => r.total > 0);
  const highestMarginInv =
    marginCandidates.length > 0
      ? marginCandidates.reduce(
          (best, cur) => (cur.profit_margin > best.profit_margin ? cur : best),
          marginCandidates[0]
        )
      : null;

  const lowestProfitInv =
    withCost.length > 0
      ? withCost.reduce((low, cur) => (cur.profit < low.profit ? cur : low), withCost[0])
      : null;

  const toHighlight = (inv: InvoiceProfitabilityItem | null) =>
    inv
      ? {
          id: inv.id,
          invoice_number: inv.invoice_number,
          customer_name: inv.customer_name,
          invoice_date: inv.invoice_date,
          total: inv.total,
          total_cost: inv.total_cost,
          profit: inv.profit,
          profit_margin: inv.profit_margin,
        }
      : null;

  return {
    total_invoices: totalInvoices,
    total_revenue: totalRevenue,
    total_subtotal: totalSubtotal,
    total_discounts: totalDiscounts,
    total_costs: totalCosts,
    total_internal_costs: totalInternalCosts,
    total_external_costs: totalExternalCosts,
    total_profit: totalProfit,
    overall_profit_margin: overallMargin,
    with_cost_margin: withCostMargin,
    with_cost_count: withCostCount,
    cost_coverage_rate: costCoverageRate,
    average_profit_per_invoice: avgProfit,
    average_invoice_value: avgInvoiceValue,
    total_paid: totalPaid,
    total_remaining: totalRemaining,
    profitable_count: profitableCount,
    loss_count: lossCount,
    zero_cost_count: zeroCostCount,
    high_margin_count: highMarginCount,
    low_margin_count: lowMarginCount,
    highest_profit_invoice: toHighlight(highestProfitInv),
    highest_margin_invoice: toHighlight(highestMarginInv),
    lowest_profit_invoice: toHighlight(lowestProfitInv),
  };
}

function computePeriodBreakdown(included: InvoiceProfitabilityItem[]): InvoiceProfitabilityPeriodRow[] {
  const map = new Map<string, { invoices_count: number; revenue: number; cost: number; profit: number }>();

  for (const inv of included) {
    const key = inv.period_key || inv.invoice_date;
    if (!key) continue;
    const prev = map.get(key) || { invoices_count: 0, revenue: 0, cost: 0, profit: 0 };
    prev.invoices_count += 1;
    prev.revenue += inv.total;
    prev.cost += inv.total_cost;
    prev.profit += inv.profit;
    map.set(key, prev);
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, row]) => ({
      period,
      invoices_count: row.invoices_count,
      revenue: Math.round(row.revenue * 100) / 100,
      cost: Math.round(row.cost * 100) / 100,
      profit: Math.round(row.profit * 100) / 100,
      margin: row.revenue > 0 ? Math.round((row.profit / row.revenue) * 10000) / 100 : 0,
    }));
}

export const InvoicesProfitabilityTab: React.FC<InvoicesProfitabilityTabProps> = ({
  initialStartDate,
  initialEndDate,
}) => {
  const navigate = useNavigate();
  const { exportToExcel, isExporting } = useReportExport({
    defaultFilename: 'invoices-profitability',
  });

  const defaultMonth = getPresetDates('month');
  const [timePreset, setTimePreset] = useState<TimePreset>('month');
  const [startDate, setStartDate] = useState<string>(initialStartDate || defaultMonth.start_date || '');
  const [endDate, setEndDate] = useState<string>(initialEndDate || defaultMonth.end_date || '');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [paymentStatus, setPaymentStatus] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');
  const [profitStatus, setProfitStatus] = useState<
    'all' | 'profitable' | 'loss' | 'zero_cost' | 'high_margin' | 'low_margin'
  >('all');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [sortBy, setSortBy] = useState<
    'invoice_date' | 'total' | 'total_cost' | 'profit' | 'profit_margin' | 'remaining_amount'
  >('invoice_date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  // الفواتير المستثناة من الحسبة (حسب معرف الفاتورة)
  const [excludedIds, setExcludedIds] = useState<Record<number, boolean>>({});
  const [hideExcluded, setHideExcluded] = useState(false);

  const queryFilters = useMemo<InvoiceProfitabilityFilters>(
    () => ({
      all_time: timePreset === 'all',
      start_date: timePreset === 'all' ? undefined : startDate,
      end_date: timePreset === 'all' ? undefined : endDate,
      search: search.trim() || undefined,
      status: statusFilter,
      payment_status: paymentStatus,
      profit_status: profitStatus,
      include_archived: includeArchived,
      sort_by: sortBy,
      sort_dir: sortDir,
    }),
    [timePreset, startDate, endDate, search, statusFilter, paymentStatus, profitStatus, includeArchived, sortBy, sortDir]
  );

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['invoices-profitability', queryFilters],
    queryFn: async () => {
      const res = await financialApi.getInvoicesProfitability(queryFilters);
      return res.data;
    },
  });

  const allInvoices = data?.invoices || [];

  // الفواتير المشمولة في الحسبة فقط
  const includedInvoices = useMemo(
    () => allInvoices.filter((inv) => !excludedIds[inv.id]),
    [allInvoices, excludedIds]
  );

  const excludedInViewCount = allInvoices.length - includedInvoices.length;

  const displayedInvoices = useMemo(
    () => (hideExcluded ? includedInvoices : allInvoices),
    [allInvoices, includedInvoices, hideExcluded]
  );

  // إعادة حساب الإحصائيات والرسم البياني فوراً عند تحديد/إلغاء تحديد أي فاتورة
  const stats = useMemo(() => {
    if (excludedInViewCount === 0 && data?.stats) {
      return data.stats;
    }
    return computeStatsFromInvoices(includedInvoices);
  }, [excludedInViewCount, data?.stats, includedInvoices]);

  const periodBreakdown = useMemo(() => {
    if (excludedInViewCount === 0 && data?.period_breakdown) {
      return data.period_breakdown;
    }
    return computePeriodBreakdown(includedInvoices);
  }, [excludedInViewCount, data?.period_breakdown, includedInvoices]);

  const allChecked = allInvoices.length > 0 && excludedInViewCount === 0;
  const someChecked = includedInvoices.length > 0 && excludedInViewCount > 0;

  const toggleInvoiceIncluded = (id: number) => {
    setExcludedIds((prev) => {
      const next = { ...prev };
      if (next[id]) {
        delete next[id];
      } else {
        next[id] = true;
      }
      return next;
    });
  };

  const toggleAllIncluded = () => {
    if (allChecked) {
      // استثناء جميع الفواتير الحالية
      setExcludedIds((prev) => {
        const next = { ...prev };
        for (const inv of allInvoices) {
          next[inv.id] = true;
        }
        return next;
      });
    } else {
      // تضمين جميع الفواتير الحالية
      setExcludedIds((prev) => {
        const next = { ...prev };
        for (const inv of allInvoices) {
          delete next[inv.id];
        }
        return next;
      });
    }
  };

  const clearExclusions = () => {
    setExcludedIds({});
    setHideExcluded(false);
  };

  const handlePresetChange = (preset: TimePreset) => {
    setTimePreset(preset);
    if (preset !== 'custom') {
      const dates = getPresetDates(preset);
      if (dates.start_date) setStartDate(dates.start_date);
      if (dates.end_date) setEndDate(dates.end_date);
    }
  };

  const handleSort = (column: typeof sortBy) => {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(column);
      setSortDir('desc');
    }
  };

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleResetFilters = () => {
    handlePresetChange('month');
    setSearch('');
    setStatusFilter('all');
    setPaymentStatus('all');
    setProfitStatus('all');
    setIncludeArchived(false);
    setSortBy('invoice_date');
    setSortDir('desc');
    setExcludedIds({});
    setHideExcluded(false);
  };

  const handleExport = async () => {
    const excludedList = Object.keys(excludedIds)
      .filter((id) => excludedIds[Number(id)])
      .join(',');

    await exportToExcel(
      (fmt, f) =>
        financialApi
          .export('invoices-profitability', fmt, f as InvoiceProfitabilityFilters)
          .then((r) => r.data as unknown as Blob),
      'invoices-profitability',
      {
        ...queryFilters,
        ...(excludedList ? { excluded_ids: excludedList } : {}),
      } as any
    );
  };

  const getMarginBadge = (margin: number, hasCost: boolean) => {
    if (!hasCost) {
      return (
        <Badge variant="outline" className="text-muted-foreground border-dashed">
          بدون تكلفة
        </Badge>
      );
    }
    if (margin < 0) {
      return <Badge variant="destructive">{margin.toFixed(1)}%</Badge>;
    }
    if (margin >= 30) {
      return (
        <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white">
          {margin.toFixed(1)}%
        </Badge>
      );
    }
    if (margin >= 15) {
      return (
        <Badge className="bg-blue-600 hover:bg-blue-700 text-white">
          {margin.toFixed(1)}%
        </Badge>
      );
    }
    return (
      <Badge className="bg-amber-500 hover:bg-amber-600 text-white">
        {margin.toFixed(1)}%
      </Badge>
    );
  };

  return (
    <div className="space-y-6">
      {/* فلاتر التصفية المتقدمة للفواتير */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <Filter className="h-5 w-5 text-primary" />
                فلاتر ربحية الفواتير
              </CardTitle>
              <CardDescription>
                تصفية الفواتير حسب اليوم أو الأسبوع أو الشهر، مع إمكانية استثناء أي فاتورة من الحسبة عبر مربع التحديد
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={handleResetFilters}>
                إعادة تعيين
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={handleExport}
                disabled={isExporting || includedInvoices.length === 0}
              >
                <Download className="h-4 w-4" />
                تصدير Excel ({includedInvoices.length})
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* أزرار الفترات السريعة (اليوم / الأسبوع / الشهر / ...) */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground flex items-center gap-1 ml-1">
              <Calendar className="h-3.5 w-3.5" />
              الفترة:
            </span>
            {[
              { id: 'today', label: 'اليوم' },
              { id: 'week', label: 'هذا الأسبوع' },
              { id: 'month', label: 'هذا الشهر' },
              { id: 'last_month', label: 'الشهر الماضي' },
              { id: 'year', label: 'هذه السنة' },
              { id: 'all', label: 'كل الفترات' },
              { id: 'custom', label: 'تاريخ مخصص' },
            ].map((p) => (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant={timePreset === p.id ? 'default' : 'outline'}
                onClick={() => handlePresetChange(p.id as TimePreset)}
              >
                {p.label}
              </Button>
            ))}

            {timePreset !== 'all' && (
              <div className="flex flex-wrap items-center gap-2 mr-auto">
                <span className="text-xs text-muted-foreground">من:</span>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setTimePreset('custom');
                  }}
                  className="w-40 h-8 text-xs"
                />
                <span className="text-xs text-muted-foreground">إلى:</span>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setTimePreset('custom');
                  }}
                  className="w-40 h-8 text-xs"
                />
              </div>
            )}
          </div>

          {/* فلاتر البحث والتصنيف */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative lg:col-span-2">
              <Search className="h-4 w-4 absolute right-3 top-2.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برقم الفاتورة أو اسم العميل أو الهاتف..."
                className="pr-9 h-9"
              />
            </div>

            <Select value={profitStatus} onValueChange={(v) => setProfitStatus(v as typeof profitStatus)}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="حالة الربحية" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل حالات الربحية</SelectItem>
                <SelectItem value="profitable">مربحة (تكلفة مسجلة)</SelectItem>
                <SelectItem value="high_margin">هامش مرتفع (≥ 30%)</SelectItem>
                <SelectItem value="low_margin">هامش منخفض (&lt; 20%)</SelectItem>
                <SelectItem value="loss">خاسرة أو متعادلة</SelectItem>
                <SelectItem value="zero_cost">بدون تكاليف مسجلة</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="حالة الفاتورة" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل حالات الفواتير</SelectItem>
                <SelectItem value="new">جديدة</SelectItem>
                <SelectItem value="in_progress">قيد التنفيذ</SelectItem>
                <SelectItem value="ready">جاهزة</SelectItem>
                <SelectItem value="delivered">تم التسليم</SelectItem>
              </SelectContent>
            </Select>

            <Select value={paymentStatus} onValueChange={(v) => setPaymentStatus(v as typeof paymentStatus)}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="حالة السداد" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">كل حالات السداد</SelectItem>
                <SelectItem value="paid">مسددة بالكامل</SelectItem>
                <SelectItem value="partial">مدفوعة جزئياً</SelectItem>
                <SelectItem value="unpaid">غير مدفوعة</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
                className="rounded border-gray-300"
              />
              <span>تضمين الفواتير المؤرشفة</span>
            </label>
            {isFetching && (
              <span className="text-xs text-muted-foreground">جاري تحديث البيانات...</span>
            )}
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <ReportLoading type="full" />
      ) : (
        <>
          {/* شريط تنبيه الاستثناءات عند استثناء أي فاتورة */}
          {excludedInViewCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/40 px-4 py-3 text-sm">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>
                  تم استثناء <strong>{excludedInViewCount}</strong> فاتورة من الإحصائيات والرسوم والحسبة
                  (المشمول حالياً: <strong>{includedInvoices.length}</strong> من أصل{' '}
                  <strong>{allInvoices.length}</strong> فاتورة)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5"
                  onClick={() => setHideExcluded((prev) => !prev)}
                >
                  {hideExcluded ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {hideExcluded ? 'إظهار المستثناة' : 'إخفاء المستثناة'}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className="h-8 gap-1.5"
                  onClick={clearExclusions}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  إعادة تضمين الكل
                </Button>
              </div>
            </div>
          )}

          {/* بطاقات الإحصائيات المهمة للقسم */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatsCard
              title="إجمالي الفواتير"
              value={formatCurrency(stats?.total_revenue || 0)}
              subtitle={`${formatNumber(stats?.total_invoices || 0)} فاتورة مشمولة • متوسط ${formatCurrency(
                stats?.average_invoice_value || 0
              )}`}
              icon={<Receipt className="h-6 w-6" />}
              gradient="bg-gradient-to-br from-blue-500 to-indigo-600"
            />
            <StatsCard
              title="إجمالي التكاليف"
              value={formatCurrency(stats?.total_costs || 0)}
              subtitle={`داخلي: ${formatCurrency(stats?.total_internal_costs || 0)} | خارجي: ${formatCurrency(
                stats?.total_external_costs || 0
              )}`}
              icon={<Layers className="h-6 w-6" />}
              gradient="bg-gradient-to-br from-amber-500 to-orange-600"
            />
            <StatsCard
              title="إجمالي صافي الربح"
              value={formatCurrency(stats?.total_profit || 0)}
              subtitle={`متوسط الربح للفاتورة: ${formatCurrency(stats?.average_profit_per_invoice || 0)}`}
              icon={<TrendingUp className="h-6 w-6" />}
              gradient="bg-gradient-to-br from-emerald-500 to-teal-600"
            />
            <StatsCard
              title="نسبة الربح الإجمالية"
              value={`${(stats?.overall_profit_margin || 0).toFixed(1)}%`}
              subtitle={`للفواتير ذات التكلفة المسجلة: ${(stats?.with_cost_margin || 0).toFixed(1)}% (${
                stats?.cost_coverage_rate?.toFixed(0) || 0
              }% تغطية)`}
              icon={<Percent className="h-6 w-6" />}
              gradient="bg-gradient-to-br from-purple-500 to-pink-600"
            />
          </div>

          {/* بطاقات الإبراز والتنبيهات */}
          <div className="grid gap-4 md:grid-cols-3">
            {/* أعلى فاتورة ربحاً */}
            <Card className="border-emerald-200/70 dark:border-emerald-900/60">
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Award className="h-4 w-4" />
                    أعلى فاتورة ربحاً
                  </span>
                  {stats?.highest_profit_invoice && (
                    <Badge variant="outline" className="text-xs">
                      {stats.highest_profit_invoice.invoice_number}
                    </Badge>
                  )}
                </div>
                {stats?.highest_profit_invoice ? (
                  <>
                    <p className="text-xl font-bold text-emerald-600">
                      {formatCurrency(stats.highest_profit_invoice.profit)}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {stats.highest_profit_invoice.customer_name} • الإجمالي:{' '}
                      {formatCurrency(stats.highest_profit_invoice.total)} (
                      {stats.highest_profit_invoice.profit_margin.toFixed(1)}%)
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">لا توجد بيانات</p>
                )}
              </CardContent>
            </Card>

            {/* أعلى نسبة ربح مئوية */}
            <Card className="border-blue-200/70 dark:border-blue-900/60">
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                    <TrendingUp className="h-4 w-4" />
                    أعلى نسبة ربح مئوية (بتكلفة مسجلة)
                  </span>
                  {stats?.highest_margin_invoice && (
                    <Badge variant="outline" className="text-xs">
                      {stats.highest_margin_invoice.invoice_number}
                    </Badge>
                  )}
                </div>
                {stats?.highest_margin_invoice ? (
                  <>
                    <p className="text-xl font-bold text-blue-600">
                      {stats.highest_margin_invoice.profit_margin.toFixed(1)}%
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {stats.highest_margin_invoice.customer_name} • ربح:{' '}
                      {formatCurrency(stats.highest_margin_invoice.profit)} من{' '}
                      {formatCurrency(stats.highest_margin_invoice.total)}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">لا توجد فواتير بتكلفة مسجلة</p>
                )}
              </CardContent>
            </Card>

            {/* ملخص وتنبيهات التكاليف */}
            <Card className="border-amber-200/70 dark:border-amber-900/60">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" />
                    توزيع وتنبيهات التكاليف
                  </span>
                  <span className="text-xs text-muted-foreground">
                    تغطية التكاليف: {stats?.cost_coverage_rate?.toFixed(0) || 0}%
                  </span>
                </div>
                <Progress value={stats?.cost_coverage_rate || 0} className="h-2" />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setProfitStatus('high_margin')}
                    className="text-[11px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 hover:opacity-80"
                  >
                    هامش ≥30%: {stats?.high_margin_count || 0}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfitStatus('low_margin')}
                    className="text-[11px] px-2 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 hover:opacity-80"
                  >
                    هامش &lt;20%: {stats?.low_margin_count || 0}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfitStatus('loss')}
                    className="text-[11px] px-2 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 hover:opacity-80"
                  >
                    خاسرة: {stats?.loss_count || 0}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfitStatus('zero_cost')}
                    className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:opacity-80"
                  >
                    بدون تكلفة: {stats?.zero_cost_count || 0}
                  </button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* الرسم البياني لتطور الإيرادات والتكاليف والأرباح */}
          {periodBreakdown.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-emerald-600" />
                  مقارنة الإيرادات والتكاليف وصافي الربح للفواتير
                </CardTitle>
                <CardDescription>
                  التجميع الزمني:{' '}
                  {data?.filters?.group_by === 'daily'
                    ? 'يومي'
                    : data?.filters?.group_by === 'weekly'
                    ? 'أسبوعي'
                    : data?.filters?.group_by === 'yearly'
                    ? 'سنوي'
                    : 'شهري'}
                  {excludedInViewCount > 0 ? ' • يتم استبعاد الفواتير غير المحددة تلقائياً' : ''}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ComboChart
                  data={periodBreakdown}
                  xKey="period"
                  series={[
                    { key: 'revenue', name: 'الإجمالي الكلي', color: '#3b82f6', type: 'bar' },
                    { key: 'cost', name: 'التكاليف', color: '#f59e0b', type: 'bar' },
                    { key: 'profit', name: 'صافي الربح', color: '#10b981', type: 'line' },
                  ]}
                  height={320}
                  formatLeftAxis={(v) => formatCurrency(v)}
                />
              </CardContent>
            </Card>
          )}

          {/* جدول الفواتير التفصيلي */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>
                    جدول ربحية وتكاليف الفواتير ({includedInvoices.length} مشمولة من {allInvoices.length})
                  </CardTitle>
                  <CardDescription>
                    أزل علامة الصح من مربع التحديد لاستثناء أي فاتورة من الحسبة فوراً، أو اضغط على الفاتورة لعرض تفاصيل بنودها وتكاليفها
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {displayedInvoices.length === 0 ? (
                <div className="p-10 text-center text-muted-foreground">
                  {allInvoices.length === 0
                    ? 'لا توجد فواتير مطابقة للفلاتر المحددة'
                    : 'جميع الفواتير مستثناة ومخفية حالياً — اضغط «إعادة تضمين الكل» لإظهارها'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/60 border-y">
                      <tr>
                        <th className="p-3 text-center w-12" title="تضمين / استثناء الكل من الحسبة">
                          <div className="flex items-center justify-center">
                            <Checkbox
                              checked={allChecked ? true : someChecked ? 'indeterminate' : false}
                              onCheckedChange={toggleAllIncluded}
                              aria-label="تضمين أو استثناء جميع الفواتير"
                            />
                          </div>
                        </th>
                        <th className="p-3 text-right font-semibold">الفاتورة</th>
                        <th className="p-3 text-right font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSort('invoice_date')}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            التاريخ
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                        <th className="p-3 text-right font-semibold">العميل</th>
                        <th className="p-3 text-center font-semibold">الحالة</th>
                        <th className="p-3 text-left font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSort('total')}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            الإجمالي الكلي
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                        <th className="p-3 text-left font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSort('total_cost')}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            التكاليف
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                        <th className="p-3 text-left font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSort('profit')}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            صافي الربح
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                        <th className="p-3 text-center font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSort('profit_margin')}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            نسبة الربح %
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                        <th className="p-3 text-left font-semibold">
                          <button
                            type="button"
                            onClick={() => handleSort('remaining_amount')}
                            className="inline-flex items-center gap-1 hover:text-primary"
                          >
                            المتبقي
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                        <th className="p-3 text-center font-semibold">فتح</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {displayedInvoices.map((inv) => {
                        const isExpanded = !!expandedIds[inv.id];
                        const isExcluded = !!excludedIds[inv.id];
                        const hasCost = inv.total_cost > 0;
                        const statusCfg = invoiceStatusMap[inv.status] || {
                          label: inv.status,
                          variant: 'outline' as const,
                        };
                        return (
                          <React.Fragment key={inv.id}>
                            <tr
                              onClick={() => toggleExpand(inv.id)}
                              className={`cursor-pointer transition-colors ${
                                isExcluded
                                  ? 'opacity-45 bg-muted/30 hover:opacity-75'
                                  : 'hover:bg-muted/40'
                              }`}
                            >
                              <td
                                className="p-3 text-center"
                                onClick={(e) => {
                                  e.stopPropagation();
                                }}
                              >
                                <div className="flex items-center justify-center">
                                  <Checkbox
                                    checked={!isExcluded}
                                    onCheckedChange={() => toggleInvoiceIncluded(inv.id)}
                                    aria-label={`تضمين الفاتورة ${inv.invoice_number} في الحسبة`}
                                  />
                                </div>
                              </td>
                              <td className="p-3 font-medium whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  {isExpanded ? (
                                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                  ) : (
                                    <ChevronLeft className="h-4 w-4 text-muted-foreground" />
                                  )}
                                  <span className={isExcluded ? 'line-through' : ''}>
                                    {inv.invoice_number}
                                  </span>
                                  {inv.is_archived && (
                                    <Badge variant="outline" className="text-[10px]">
                                      مؤرشفة
                                    </Badge>
                                  )}
                                  {isExcluded && (
                                    <Badge variant="secondary" className="text-[10px]">
                                      مستثناة
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="p-3 whitespace-nowrap text-muted-foreground">
                                {inv.invoice_date}
                              </td>
                              <td className="p-3">
                                <div className="font-medium">{inv.customer_name}</div>
                                <div className="text-[11px] text-muted-foreground">
                                  {inv.items_count} بند
                                </div>
                              </td>
                              <td className="p-3 text-center">
                                <Badge variant={statusCfg.variant}>{statusCfg.label}</Badge>
                              </td>
                              <td
                                className={`p-3 text-left font-semibold whitespace-nowrap ${
                                  isExcluded ? 'line-through' : ''
                                }`}
                              >
                                {formatCurrency(inv.total)}
                                {inv.discount > 0 && (
                                  <div className="text-[11px] text-muted-foreground">
                                    خصم: {formatCurrency(inv.discount)}
                                  </div>
                                )}
                              </td>
                              <td
                                className={`p-3 text-left whitespace-nowrap ${
                                  isExcluded ? 'line-through' : ''
                                }`}
                              >
                                <span
                                  className={
                                    hasCost
                                      ? 'text-amber-700 dark:text-amber-400 font-medium'
                                      : 'text-muted-foreground'
                                  }
                                >
                                  {formatCurrency(inv.total_cost)}
                                </span>
                                {hasCost && (
                                  <div className="text-[10px] text-muted-foreground">
                                    {inv.internal_cost > 0 ? `داخلي ${formatCurrency(inv.internal_cost)}` : ''}
                                    {inv.internal_cost > 0 && inv.external_cost > 0 ? ' • ' : ''}
                                    {inv.external_cost > 0 ? `خارجي ${formatCurrency(inv.external_cost)}` : ''}
                                  </div>
                                )}
                              </td>
                              <td
                                className={`p-3 text-left whitespace-nowrap ${
                                  isExcluded ? 'line-through' : ''
                                }`}
                              >
                                <span
                                  className={`font-bold flex items-center justify-end gap-1 ${
                                    inv.profit > 0
                                      ? 'text-emerald-600'
                                      : inv.profit < 0
                                      ? 'text-red-600'
                                      : 'text-muted-foreground'
                                  }`}
                                >
                                  {inv.profit > 0 ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : inv.profit < 0 ? (
                                    <XCircle className="h-3.5 w-3.5" />
                                  ) : null}
                                  {formatCurrency(inv.profit)}
                                </span>
                              </td>
                              <td className="p-3 text-center whitespace-nowrap">
                                {getMarginBadge(inv.profit_margin, hasCost)}
                              </td>
                              <td className="p-3 text-left whitespace-nowrap">
                                {inv.remaining_amount > 0 ? (
                                  <span className="text-red-600 font-medium">
                                    {formatCurrency(inv.remaining_amount)}
                                  </span>
                                ) : (
                                  <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                                    مسددة
                                  </Badge>
                                )}
                              </td>
                              <td
                                className="p-3 text-center"
                                onClick={(e) => {
                                  e.stopPropagation();
                                }}
                              >
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="عرض الفاتورة"
                                  onClick={() => navigate(`/invoices/${inv.id}`)}
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </Button>
                              </td>
                            </tr>

                            {/* تفاصيل البنود والتكاليف عند التوسيع */}
                            {isExpanded && (
                              <tr className="bg-muted/25">
                                <td colSpan={11} className="p-4">
                                  <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
                                      <span>تفاصيل بنود وتكاليف الفاتورة {inv.invoice_number}</span>
                                      <span>
                                        المدفوع: {formatCurrency(inv.paid_amount)} | المتبقي:{' '}
                                        {formatCurrency(inv.remaining_amount)}
                                      </span>
                                    </div>
                                    <div className="grid gap-2">
                                      {inv.items_breakdown.map((item) => (
                                        <div
                                          key={item.id}
                                          className="rounded-lg border bg-background p-3 text-xs space-y-2"
                                        >
                                          <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div>
                                              <span className="font-bold text-sm">{item.product_name}</span>
                                              <span className="text-muted-foreground mr-2">
                                                (الكمية: {item.quantity} × {formatCurrency(item.unit_price)})
                                              </span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-3">
                                              <span>
                                                السعر: <strong>{formatCurrency(item.total_price)}</strong>
                                              </span>
                                              <span className="text-amber-600">
                                                التكلفة: <strong>{formatCurrency(item.total_cost)}</strong>
                                              </span>
                                              <span
                                                className={
                                                  item.profit >= 0
                                                    ? 'text-emerald-600 font-bold'
                                                    : 'text-red-600 font-bold'
                                                }
                                              >
                                                الربح: {formatCurrency(item.profit)} ({item.profit_margin.toFixed(1)}%)
                                              </span>
                                            </div>
                                          </div>
                                          {item.costs.length > 0 ? (
                                            <div className="flex flex-wrap gap-2 pt-1 border-t">
                                              {item.costs.map((c) => (
                                                <Badge
                                                  key={c.id}
                                                  variant="secondary"
                                                  className="text-[11px] font-normal gap-1"
                                                >
                                                  <span>{c.cost_type}:</span>
                                                  <strong>{formatCurrency(c.amount)}</strong>
                                                  <span className="text-muted-foreground">
                                                    ({c.is_internal ? 'داخلي' : c.supplier_name || 'خارجي'})
                                                  </span>
                                                </Badge>
                                              ))}
                                            </div>
                                          ) : (
                                            <div className="text-[11px] text-muted-foreground pt-1 border-t">
                                              لم تُسجل تفاصيل تكاليف لهذا البند
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-muted/70 border-t-2 font-bold">
                      <tr>
                        <td className="p-3" colSpan={5}>
                          الإجمالي المشمول في الحسبة ({stats?.total_invoices || 0} فاتورة
                          {excludedInViewCount > 0 ? ` • مستثناة: ${excludedInViewCount}` : ''})
                        </td>
                        <td className="p-3 text-left whitespace-nowrap">
                          {formatCurrency(stats?.total_revenue || 0)}
                        </td>
                        <td className="p-3 text-left text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {formatCurrency(stats?.total_costs || 0)}
                        </td>
                        <td
                          className={`p-3 text-left whitespace-nowrap ${
                            (stats?.total_profit || 0) >= 0 ? 'text-emerald-600' : 'text-red-600'
                          }`}
                        >
                          {formatCurrency(stats?.total_profit || 0)}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          {(stats?.overall_profit_margin || 0).toFixed(1)}%
                        </td>
                        <td className="p-3 text-left text-red-600 whitespace-nowrap">
                          {formatCurrency(stats?.total_remaining || 0)}
                        </td>
                        <td className="p-3" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

export default InvoicesProfitabilityTab;
