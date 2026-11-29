// صفحة التقارير المالية الشاملة

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Wallet,
  PieChart,
  BarChart3,
  FileText,
  Scale,
  Activity,
  Landmark,
  Banknote,
  Receipt,
  Download,
  AlertCircle,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ReportHeader,
  ReportFilters,
  ReportLoading,
  ReportError,
  ReportTable,
} from '@/components/reports/common';
import { StatsCard } from '@/components/reports/cards';
import {
  AreaChartComponent,
  PieChartComponent,
  ComboChart,
} from '@/components/charts';
import { useReportFilters, useReportExport } from '@/hooks/reports';
import { financialApi } from '@/api/reports/financial.api';
import { CHART_COLOR_ARRAY } from '@/types/reports/common.types';
import { formatCurrency, formatNumber, fadeInUp, staggerContainer } from '@/lib/utils';
import { InvoicesProfitabilityTab } from './InvoicesProfitabilityTab';

type ChartGranularity = 'auto' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export const FinancialReportsPage: React.FC = () => {
  const { filters, dateRange, setDateRange, period, setPeriod, resetFilters } = useReportFilters();
  const { exportToPdf, exportToExcel, printReport, isExporting } = useReportExport({
    defaultFilename: 'financial-report',
  });
  const [granularity, setGranularity] = useState<ChartGranularity>('auto');

  const queryFilters = {
    ...filters,
    ...(granularity !== 'auto' ? { granularity } : {}),
  };

  // 1. الملخص المالي الشامل
  const {
    data: summary,
    isLoading: summaryLoading,
    error: summaryError,
    refetch: refetchSummary,
    isFetching: summaryFetching,
  } = useQuery({
    queryKey: ['financial-summary', filters],
    queryFn: async () => {
      const res = await financialApi.getSummary(filters);
      return res.data;
    },
  });

  // 2. الإيرادات والمصروفات والأرباح عبر الفترات
  const {
    data: revenueData,
    isLoading: revenueLoading,
    refetch: refetchRevenue,
  } = useQuery({
    queryKey: ['revenue-by-period', queryFilters],
    queryFn: async () => {
      const res = await financialApi.getRevenueByPeriod(queryFilters);
      return res.data;
    },
  });

  // 3. تفصيل المصروفات
  const { data: expenseData, refetch: refetchExpenses } = useQuery({
    queryKey: ['expense-breakdown', filters],
    queryFn: async () => {
      const res = await financialApi.getExpenseBreakdown(filters);
      return res.data;
    },
    retry: false,
  });

  // 4. قائمة الدخل التفصيلية
  const { data: incomeStatement, refetch: refetchIncomeStatement } = useQuery({
    queryKey: ['income-statement', filters],
    queryFn: async () => {
      const res = await financialApi.getIncomeStatement(filters);
      return res.data;
    },
  });

  // 5. الميزانية العمومية
  const { data: balanceSheet, refetch: refetchBalanceSheet } = useQuery({
    queryKey: ['balance-sheet', filters.end_date],
    queryFn: async () => {
      const res = await financialApi.getBalanceSheet(filters.end_date);
      return res.data;
    },
  });

  // 6. مؤشرات الأداء والذمم والتحصيل
  const { data: kpis, refetch: refetchKpis } = useQuery({
    queryKey: ['financial-kpis', filters],
    queryFn: async () => {
      const res = await financialApi.getKPIs(filters);
      return res.data;
    },
  });

  const handleRefreshAll = () => {
    refetchSummary();
    refetchRevenue();
    refetchExpenses();
    refetchIncomeStatement();
    refetchBalanceSheet();
    refetchKpis();
  };

  const isLoading = summaryLoading || revenueLoading;
  const hasCostAccess = summary?.total_expenses !== undefined;

  if (summaryError) {
    return (
      <ReportError
        title="فشل تحميل التقارير المالية"
        error={summaryError as Error}
        onRetry={handleRefreshAll}
      />
    );
  }

  const handleExportPdf = async () => {
    await exportToPdf(
      (format, f) => financialApi.export('summary', format, f).then((r) => r.data as unknown as Blob),
      'financial-summary',
      queryFilters
    );
  };

  const handleExportExcel = async () => {
    await exportToExcel(
      (format, f) => financialApi.export('summary', format, f).then((r) => r.data as unknown as Blob),
      'financial-summary',
      queryFilters
    );
  };

  const handleExportStatement = async (type: 'income-statement' | 'balance-sheet') => {
    await exportToExcel(
      (format, f) => financialApi.export(type, format, f).then((r) => r.data as unknown as Blob),
      `financial-${type}`,
      filters
    );
  };

  // بيانات الرسوم البيانية
  const expenseChartData = (expenseData || []).map((item, index) => ({
    name: item.category,
    value: item.amount,
    percentage: item.percentage,
    color: CHART_COLOR_ARRAY[index % CHART_COLOR_ARRAY.length],
  }));

  const revenueChartData = (revenueData || []).map((item) => ({
    period: item.period || item.date,
    revenue: item.revenue || 0,
    collected: item.collected || 0,
    cogs: item.cogs || 0,
    expenses: item.expenses || 0,
    profit: item.profit ?? item.net_profit ?? 0,
    invoice_count: item.invoice_count || 0,
  }));

  const daysInRange = Math.max(
    1,
    Math.ceil((dateRange.to.getTime() - dateRange.from.getTime()) / (1000 * 60 * 60 * 24)) + 1
  );

  // أعمدة الجداول
  const periodColumns = [
    { key: 'period', title: 'الفترة' },
    { key: 'invoice_count', title: 'الفواتير' },
    {
      key: 'revenue',
      title: 'الإيرادات',
      render: (v: unknown) => <span className="font-semibold">{formatCurrency(Number(v || 0))}</span>,
    },
    {
      key: 'collected',
      title: 'المحصّل',
      render: (v: unknown) => <span className="text-emerald-600">{formatCurrency(Number(v || 0))}</span>,
    },
    ...(hasCostAccess
      ? [
          {
            key: 'cogs',
            title: 'تكلفة المبيعات',
            render: (v: unknown) => formatCurrency(Number(v || 0)),
          },
          {
            key: 'expenses',
            title: 'المصروفات',
            render: (v: unknown) => <span className="text-red-600">{formatCurrency(Number(v || 0))}</span>,
          },
          {
            key: 'profit',
            title: 'صافي الربح',
            render: (v: unknown) => {
              const num = Number(v || 0);
              return (
                <span className={`font-bold ${num >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                  {formatCurrency(num)}
                </span>
              );
            },
          },
        ]
      : []),
  ];

  const unpaidInvoiceColumns = [
    { key: 'invoice_number', title: 'رقم الفاتورة' },
    { key: 'customer_name', title: 'العميل' },
    { key: 'invoice_date', title: 'التاريخ' },
    {
      key: 'total',
      title: 'الإجمالي',
      render: (v: unknown) => formatCurrency(Number(v || 0)),
    },
    {
      key: 'paid_amount',
      title: 'المدفوع',
      render: (v: unknown) => <span className="text-emerald-600">{formatCurrency(Number(v || 0))}</span>,
    },
    {
      key: 'remaining_amount',
      title: 'المتبقي',
      render: (v: unknown) => (
        <span className="font-bold text-red-600">{formatCurrency(Number(v || 0))}</span>
      ),
    },
  ];

  const supplierDebtColumns = [
    { key: 'name', title: 'المورد' },
    { key: 'type', title: 'التصنيف', render: (v: unknown) => String(v || '-') },
    { key: 'phone', title: 'الهاتف', render: (v: unknown) => String(v || '-') },
    {
      key: 'total_debt',
      title: 'المستحق للمورد',
      render: (v: unknown) => (
        <span className="font-bold text-amber-600">{formatCurrency(Number(v || 0))}</span>
      ),
    },
  ];

  const renderGrowthBadge = (value?: number, invertGood = false) => {
    if (value === undefined) return null;
    const isPositive = value >= 0;
    const isGood = invertGood ? !isPositive : isPositive;
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
          isGood
            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
            : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
        }`}
      >
        {isPositive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
        {Math.abs(value).toFixed(1)}%
      </span>
    );
  };

  return (
    <motion.div
      id="financial-report-root"
      variants={staggerContainer}
      initial="initial"
      animate="animate"
      className="space-y-6"
      dir="rtl"
    >
      {/* رأس الصفحة */}
      <motion.div variants={fadeInUp}>
        <ReportHeader
          title="التقارير المالية الشاملة"
          subtitle="قائمة الدخل، الميزانية العمومية، الأرباح والخسائر، السيولة ومؤشرات الأداء"
          icon={<DollarSign className="h-6 w-6 text-white" />}
          onRefresh={handleRefreshAll}
          isRefreshing={summaryFetching}
          onExportPdf={handleExportPdf}
          onExportExcel={handleExportExcel}
          onPrint={() => printReport()}
          isExporting={isExporting}
        />
      </motion.div>

      {/* الفلاتر */}
      <motion.div variants={fadeInUp}>
        <ReportFilters
          dateRange={dateRange}
          onDateRangeChange={setDateRange}
          period={period}
          onPeriodChange={setPeriod}
          onReset={() => {
            resetFilters();
            setGranularity('auto');
          }}
        />
      </motion.div>

      {isLoading ? (
        <ReportLoading type="full" />
      ) : (
        <>
          {/* بطاقات الملخص الأساسية */}
          <motion.div variants={fadeInUp}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatsCard
                title="إجمالي الإيرادات"
                value={formatCurrency(summary?.total_revenue || 0)}
                subtitle={`${formatNumber(summary?.invoice_count || 0)} فاتورة • متوسط ${formatCurrency(summary?.average_invoice || 0)}`}
                icon={<DollarSign className="h-6 w-6" />}
                gradient="bg-gradient-to-br from-emerald-500 to-teal-600"
                trend={
                  summary?.revenue_growth !== undefined
                    ? {
                        value: Math.abs(summary.revenue_growth),
                        direction: summary.revenue_growth >= 0 ? 'up' : 'down',
                        label: 'عن الفترة السابقة',
                      }
                    : undefined
                }
              />

              {hasCostAccess ? (
                <StatsCard
                  title="تكلفة المبيعات (COGS)"
                  value={formatCurrency(summary?.total_cogs || 0)}
                  subtitle={`الربح الإجمالي: ${formatCurrency(summary?.gross_profit || 0)} (${summary?.gross_margin?.toFixed(1) || 0}%)`}
                  icon={<Layers className="h-6 w-6" />}
                  gradient="bg-gradient-to-br from-amber-500 to-orange-600"
                  trend={
                    summary?.cogs_growth !== undefined
                      ? {
                          value: Math.abs(summary.cogs_growth),
                          direction: summary.cogs_growth >= 0 ? 'up' : 'down',
                          label: 'عن الفترة السابقة',
                        }
                      : undefined
                  }
                />
              ) : (
                <StatsCard
                  title="التحصيل من الفواتير"
                  value={formatCurrency(summary?.collected_from_invoices || 0)}
                  subtitle={`نسبة التحصيل: ${summary?.collection_rate?.toFixed(1) || 0}%`}
                  icon={<Banknote className="h-6 w-6" />}
                  gradient="bg-gradient-to-br from-blue-500 to-indigo-600"
                />
              )}

              {hasCostAccess ? (
                <StatsCard
                  title="المصروفات التشغيلية"
                  value={formatCurrency(summary?.total_expenses || 0)}
                  subtitle={`${
                    summary?.total_revenue
                      ? (((summary.total_expenses || 0) / summary.total_revenue) * 100).toFixed(1)
                      : 0
                  }% من الإيرادات`}
                  icon={<TrendingDown className="h-6 w-6" />}
                  gradient="bg-gradient-to-br from-red-500 to-rose-600"
                  trend={
                    summary?.expenses_growth !== undefined
                      ? {
                          value: Math.abs(summary.expenses_growth),
                          direction: summary.expenses_growth >= 0 ? 'up' : 'down',
                          label: 'عن الفترة السابقة',
                        }
                      : undefined
                  }
                />
              ) : (
                <StatsCard
                  title="مستحقات العملاء"
                  value={formatCurrency(summary?.customer_receivables || 0)}
                  subtitle={`ديون أخرى: ${formatCurrency(summary?.other_debts || 0)}`}
                  icon={<Receipt className="h-6 w-6" />}
                  gradient="bg-gradient-to-br from-amber-500 to-orange-600"
                />
              )}

              {hasCostAccess ? (
                <StatsCard
                  title="صافي الربح"
                  value={formatCurrency(summary?.net_profit || 0)}
                  subtitle={`هامش صافي الربح: ${summary?.profit_margin?.toFixed(1) || 0}%`}
                  icon={<TrendingUp className="h-6 w-6" />}
                  gradient="bg-gradient-to-br from-purple-500 to-indigo-600"
                  trend={
                    summary?.profit_growth !== undefined
                      ? {
                          value: Math.abs(summary.profit_growth),
                          direction: summary.profit_growth >= 0 ? 'up' : 'down',
                          label: 'عن الفترة السابقة',
                        }
                      : undefined
                  }
                />
              ) : (
                <StatsCard
                  title="إجمالي الرصيد النقدي"
                  value={formatCurrency(summary?.total_cash || 0)}
                  subtitle="النقدية + البنك"
                  icon={<Wallet className="h-6 w-6" />}
                  gradient="bg-gradient-to-br from-purple-500 to-pink-600"
                />
              )}
            </div>
          </motion.div>

          {/* شريط السيولة والمستحقات الفوري */}
          <motion.div variants={fadeInUp}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="border-emerald-200/60 dark:border-emerald-900/50">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">إجمالي السيولة المتاحة</p>
                    <p className="text-xl font-bold text-emerald-600 mt-1">
                      {formatCurrency(summary?.total_cash || 0)}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      كاش: {formatCurrency(summary?.cash_breakdown?.total_cash_on_hand || 0)} | بنك:{' '}
                      {formatCurrency(summary?.cash_breakdown?.bank || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-600">
                    <Landmark className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="border-blue-200/60 dark:border-blue-900/50">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">مستحقات لنا (العملاء والديون)</p>
                    <p className="text-xl font-bold text-blue-600 mt-1">
                      {formatCurrency(summary?.total_debts || 0)}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      فواتير: {formatCurrency(summary?.customer_receivables || 0)} | ديون:{' '}
                      {formatCurrency(summary?.other_debts || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-blue-100 dark:bg-blue-950 text-blue-600">
                    <Receipt className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="border-amber-200/60 dark:border-amber-900/50">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">
                      {hasCostAccess ? 'مستحقات علينا (الموردين)' : 'التحصيل النقدي الفعلي'}
                    </p>
                    <p className="text-xl font-bold text-amber-600 mt-1">
                      {hasCostAccess
                        ? formatCurrency(summary?.supplier_payables || 0)
                        : formatCurrency(summary?.actual_cash_collected || 0)}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      {hasCostAccess
                        ? `دفعات موردين بالفترة: ${formatCurrency(summary?.supplier_payments_in_period || 0)}`
                        : `متبقي بفواتير الفترة: ${formatCurrency(summary?.uncollected_from_invoices || 0)}`}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-100 dark:bg-amber-950 text-amber-600">
                    <Wallet className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>

              <Card className="border-purple-200/60 dark:border-purple-900/50">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">نسبة التحصيل (فواتير الفترة)</p>
                    <p className="text-xl font-bold text-purple-600 mt-1">
                      {(summary?.collection_rate || 0).toFixed(1)}%
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      تحصيل نقدي فعلي: {formatCurrency(summary?.actual_cash_collected || 0)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-purple-100 dark:bg-purple-950 text-purple-600">
                    <Activity className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>
            </div>
          </motion.div>

          {/* التبويبات */}
          <motion.div variants={fadeInUp}>
            <Tabs defaultValue="overview" className="space-y-4">
              <TabsList className="flex flex-wrap h-auto gap-1">
                <TabsTrigger value="overview" className="gap-2">
                  <BarChart3 className="h-4 w-4" />
                  نظرة عامة
                </TabsTrigger>
                {hasCostAccess && (
                  <TabsTrigger value="invoices-profitability" className="gap-2">
                    <Receipt className="h-4 w-4" />
                    ربحية الفواتير
                  </TabsTrigger>
                )}
                <TabsTrigger value="income-statement" className="gap-2">
                  <FileText className="h-4 w-4" />
                  قائمة الدخل
                </TabsTrigger>
                <TabsTrigger value="revenue" className="gap-2">
                  <TrendingUp className="h-4 w-4" />
                  الإيرادات والتحصيل
                </TabsTrigger>
                <TabsTrigger value="expenses" className="gap-2">
                  <PieChart className="h-4 w-4" />
                  المصروفات والتكاليف
                </TabsTrigger>
                <TabsTrigger value="balance-sheet" className="gap-2">
                  <Scale className="h-4 w-4" />
                  الميزانية العمومية
                </TabsTrigger>
                <TabsTrigger value="kpis" className="gap-2">
                  <Activity className="h-4 w-4" />
                  المؤشرات والذمم
                </TabsTrigger>
              </TabsList>

              {/* ================= 1. نظرة عامة ================= */}
              <TabsContent value="overview" className="space-y-6">
                <div className="grid gap-6 lg:grid-cols-3">
                  {/* رسم الإيرادات والمصروفات وصافي الربح */}
                  <Card className="lg:col-span-2">
                    <CardHeader className="flex flex-row items-center justify-between gap-4 pb-2">
                      <div>
                        <CardTitle className="flex items-center gap-2">
                          <TrendingUp className="h-5 w-5 text-emerald-600" />
                          تطور الإيرادات والمصروفات والأرباح
                        </CardTitle>
                        <CardDescription>
                          {revenueChartData.length} نقطة زمنية خلال الفترة المحددة
                        </CardDescription>
                      </div>
                      <Select
                        value={granularity}
                        onValueChange={(v) => setGranularity(v as ChartGranularity)}
                      >
                        <SelectTrigger className="w-32">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">تلقائي</SelectItem>
                          <SelectItem value="daily">يومي</SelectItem>
                          <SelectItem value="weekly">أسبوعي</SelectItem>
                          <SelectItem value="monthly">شهري</SelectItem>
                          <SelectItem value="quarterly">ربع سنوي</SelectItem>
                          <SelectItem value="yearly">سنوي</SelectItem>
                        </SelectContent>
                      </Select>
                    </CardHeader>
                    <CardContent>
                      <AreaChartComponent
                        data={revenueChartData}
                        xKey="period"
                        yKeys={
                          hasCostAccess
                            ? [
                                { key: 'revenue', name: 'الإيرادات', color: '#10b981' },
                                { key: 'expenses', name: 'المصروفات', color: '#ef4444' },
                                { key: 'profit', name: 'صافي الربح', color: '#8b5cf6' },
                              ]
                            : [{ key: 'revenue', name: 'الإيرادات', color: '#10b981' }]
                        }
                        height={320}
                        formatValue={(v) => formatCurrency(v)}
                      />
                    </CardContent>
                  </Card>

                  {/* توزيع المصروفات */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <PieChart className="h-5 w-5 text-red-500" />
                        توزيع المصروفات التشغيلية
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {expenseChartData.length > 0 ? (
                        <PieChartComponent
                          data={expenseChartData}
                          nameKey="name"
                          dataKey="value"
                          height={320}
                          formatValue={(v) => formatCurrency(v)}
                          showLegend
                        />
                      ) : (
                        <div className="h-[320px] flex items-center justify-center text-sm text-muted-foreground">
                          لا توجد مصروفات مسجلة في هذه الفترة
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* مقارنة بالفترة السابقة وتفصيل الخزائن */}
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle>ملخص المؤشرات السريعة للفترة ({daysInRange} يوم)</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="bg-emerald-50/70 dark:bg-emerald-950/40 p-4 rounded-lg">
                          <p className="text-sm text-muted-foreground">متوسط الإيراد اليومي</p>
                          <p className="text-2xl font-bold text-emerald-600 mt-1">
                            {formatCurrency((summary?.total_revenue || 0) / daysInRange)}
                          </p>
                        </div>
                        <div className="bg-blue-50/70 dark:bg-blue-950/40 p-4 rounded-lg">
                          <p className="text-sm text-muted-foreground">التحصيل النقدي الفعلي</p>
                          <p className="text-2xl font-bold text-blue-600 mt-1">
                            {formatCurrency(summary?.actual_cash_collected || 0)}
                          </p>
                        </div>
                        {hasCostAccess && (
                          <>
                            <div className="bg-purple-50/70 dark:bg-purple-950/40 p-4 rounded-lg">
                              <p className="text-sm text-muted-foreground">هامش الربح الإجمالي / الصافي</p>
                              <p className="text-2xl font-bold text-purple-600 mt-1">
                                {summary?.gross_margin?.toFixed(1) || 0}% /{' '}
                                {summary?.profit_margin?.toFixed(1) || 0}%
                              </p>
                            </div>
                            <div className="bg-amber-50/70 dark:bg-amber-950/40 p-4 rounded-lg">
                              <p className="text-sm text-muted-foreground">المسحوبات الشخصية والعُهد المفتوحة</p>
                              <p className="text-2xl font-bold text-amber-600 mt-1">
                                {formatCurrency(summary?.total_withdrawals || 0)} /{' '}
                                {formatCurrency(summary?.open_custodies || 0)}
                              </p>
                            </div>
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  {/* أرصدة الخزائن */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2">
                        <Landmark className="h-5 w-5 text-blue-600" />
                        توزيع الأرصدة النقدية الحالية
                      </CardTitle>
                      <CardDescription>
                        الإجمالي المتاح: {formatCurrency(summary?.total_cash || 0)}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {[
                        {
                          label: 'درج المكتب',
                          value: summary?.cash_breakdown?.drawer || 0,
                          color: 'bg-blue-500',
                        },
                        {
                          label: 'الخزينة الرئيسية',
                          value: summary?.cash_breakdown?.vault || 0,
                          color: 'bg-emerald-500',
                        },
                        {
                          label: 'حساب البنك',
                          value: summary?.cash_breakdown?.bank || 0,
                          color: 'bg-purple-500',
                        },
                      ].map((acc) => {
                        const total = summary?.total_cash || 0;
                        const pct = total > 0 ? Math.max(0, Math.min(100, (acc.value / total) * 100)) : 0;
                        return (
                          <div key={acc.label} className="space-y-1.5">
                            <div className="flex items-center justify-between text-sm">
                              <span className="font-medium">{acc.label}</span>
                              <span className="font-bold">
                                {formatCurrency(acc.value)}{' '}
                                <span className="text-xs font-normal text-muted-foreground">
                                  ({pct.toFixed(1)}%)
                                </span>
                              </span>
                            </div>
                            <Progress value={pct} className="h-2" />
                          </div>
                        );
                      })}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              {/* ================= ربحية الفواتير ================= */}
              {hasCostAccess && (
                <TabsContent value="invoices-profitability" className="space-y-6">
                  <InvoicesProfitabilityTab
                    initialStartDate={filters.start_date}
                    initialEndDate={filters.end_date}
                  />
                </TabsContent>
              )}

              {/* ================= 2. قائمة الدخل ================= */}
              <TabsContent value="income-statement" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <FileText className="h-5 w-5 text-primary" />
                        قائمة الدخل التفصيلية (Income Statement)
                      </CardTitle>
                      <CardDescription>
                        الفترة: {incomeStatement?.period || `${filters.start_date} - ${filters.end_date}`}
                      </CardDescription>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => handleExportStatement('income-statement')}
                      disabled={isExporting}
                    >
                      <Download className="h-4 w-4" />
                      تصدير قائمة الدخل (Excel)
                    </Button>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {incomeStatement?.message ? (
                      <div className="p-6 text-center text-muted-foreground border rounded-lg">
                        {incomeStatement.message}
                      </div>
                    ) : (
                      <div className="border rounded-lg overflow-hidden">
                        <table className="w-full text-sm">
                          <thead className="bg-muted/60">
                            <tr>
                              <th className="text-right p-3 font-semibold">البند المحاسبي</th>
                              <th className="text-left p-3 font-semibold">التفاصيل / النسبة</th>
                              <th className="text-left p-3 font-semibold">المبلغ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {/* الإيرادات */}
                            <tr className="bg-emerald-50/40 dark:bg-emerald-950/20 font-semibold">
                              <td className="p-3">إجمالي المبيعات (قبل الخصم)</td>
                              <td className="p-3 text-left text-muted-foreground">
                                {incomeStatement?.revenue_details?.invoices_count || 0} فاتورة
                              </td>
                              <td className="p-3 text-left">
                                {formatCurrency(incomeStatement?.revenue_details?.gross_sales || 0)}
                              </td>
                            </tr>
                            <tr>
                              <td className="p-3 pr-6 text-muted-foreground">(-) الخصومات الممنوحة</td>
                              <td className="p-3 text-left text-muted-foreground">خصم فواتير</td>
                              <td className="p-3 text-left text-red-600">
                                ({formatCurrency(incomeStatement?.revenue_details?.discounts || 0)})
                              </td>
                            </tr>
                            <tr className="bg-emerald-50 dark:bg-emerald-950/40 font-bold text-base">
                              <td className="p-3">(=) صافي الإيرادات (Net Revenue)</td>
                              <td className="p-3 text-left">
                                {renderGrowthBadge(incomeStatement?.comparison?.revenue_change)}
                              </td>
                              <td className="p-3 text-left text-emerald-700 dark:text-emerald-400">
                                {formatCurrency(incomeStatement?.revenue || 0)}
                              </td>
                            </tr>

                            {/* تكلفة المبيعات */}
                            <tr>
                              <td className="p-3 font-semibold">(-) تكلفة المبيعات والإنتاج (COGS)</td>
                              <td className="p-3 text-left text-muted-foreground">
                                داخلي: {formatCurrency(incomeStatement?.cogs_details?.internal_costs || 0)} | خارجي:{' '}
                                {formatCurrency(incomeStatement?.cogs_details?.external_costs || 0)}
                              </td>
                              <td className="p-3 text-left text-amber-700 font-semibold">
                                ({formatCurrency(incomeStatement?.cost_of_sales || 0)})
                              </td>
                            </tr>
                            {(incomeStatement?.cogs_details?.by_type || []).map((c, idx) => (
                              <tr key={`cogs-${idx}`} className="text-xs text-muted-foreground bg-muted/20">
                                <td className="py-2 pr-8">• تكلفة {c.cost_type}</td>
                                <td className="py-2 text-left">
                                  {c.count} بند ({c.percentage.toFixed(1)}%)
                                </td>
                                <td className="py-2 text-left">{formatCurrency(c.amount)}</td>
                              </tr>
                            ))}

                            {/* إجمالي الربح */}
                            <tr className="bg-blue-50/70 dark:bg-blue-950/30 font-bold text-base">
                              <td className="p-3">(=) إجمالي الربح (Gross Profit)</td>
                              <td className="p-3 text-left text-blue-600">
                                هامش {incomeStatement?.gross_margin?.toFixed(1) || 0}%
                              </td>
                              <td className="p-3 text-left text-blue-700 dark:text-blue-400">
                                {formatCurrency(incomeStatement?.gross_profit || 0)}
                              </td>
                            </tr>

                            {/* المصروفات التشغيلية */}
                            <tr>
                              <td className="p-3 font-semibold">(-) المصروفات التشغيلية</td>
                              <td className="p-3 text-left">
                                {renderGrowthBadge(incomeStatement?.comparison?.expenses_change, true)}
                              </td>
                              <td className="p-3 text-left text-red-600 font-semibold">
                                ({formatCurrency(incomeStatement?.operating_expenses || 0)})
                              </td>
                            </tr>
                            {(incomeStatement?.expenses_details?.by_category || []).map((exp, idx) => (
                              <tr key={`exp-${idx}`} className="text-xs text-muted-foreground bg-muted/20">
                                <td className="py-2 pr-8">• {exp.category}</td>
                                <td className="py-2 text-left">
                                  {exp.count} عملية ({exp.percentage.toFixed(1)}%)
                                </td>
                                <td className="py-2 text-left">{formatCurrency(exp.amount)}</td>
                              </tr>
                            ))}

                            {/* صافي الربح */}
                            <tr className="bg-purple-50 dark:bg-purple-950/40 font-bold text-lg">
                              <td className="p-4">(=) صافي الربح التشغيلي (Net Profit)</td>
                              <td className="p-4 text-left flex items-center justify-end gap-2">
                                <span className="text-sm font-medium text-purple-600">
                                  هامش {incomeStatement?.net_margin?.toFixed(1) || 0}%
                                </span>
                                {renderGrowthBadge(incomeStatement?.comparison?.profit_change)}
                              </td>
                              <td
                                className={`p-4 text-left ${
                                  (incomeStatement?.net_income || 0) >= 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600'
                                }`}
                              >
                                {formatCurrency(incomeStatement?.net_income || 0)}
                              </td>
                            </tr>

                            {/* المسحوبات وصافي الربح المحتجز */}
                            <tr>
                              <td className="p-3 text-muted-foreground">(-) المسحوبات الشخصية للملاك</td>
                              <td className="p-3 text-left text-muted-foreground">
                                {incomeStatement?.withdrawals?.count || 0} عملية سحب
                              </td>
                              <td className="p-3 text-left text-red-600">
                                ({formatCurrency(incomeStatement?.withdrawals?.total || 0)})
                              </td>
                            </tr>
                            <tr className="bg-muted/40 font-bold">
                              <td className="p-3">(=) صافي الربح المحتجز بعد المسحوبات</td>
                              <td className="p-3 text-left text-muted-foreground">صافي الزيادة في رأس المال</td>
                              <td className="p-3 text-left">
                                {formatCurrency(incomeStatement?.retained_net_income || 0)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* مقارنة الفترة السابقة */}
                    {incomeStatement?.comparison && (
                      <div className="grid gap-4 sm:grid-cols-4 pt-2">
                        <div className="p-3 rounded-lg bg-muted/40">
                          <p className="text-xs text-muted-foreground">إيرادات الفترة السابقة</p>
                          <p className="font-bold mt-1">
                            {formatCurrency(incomeStatement.comparison.previous_revenue)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-muted/40">
                          <p className="text-xs text-muted-foreground">تكلفة المبيعات السابقة</p>
                          <p className="font-bold mt-1">
                            {formatCurrency(incomeStatement.comparison.previous_cogs)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-muted/40">
                          <p className="text-xs text-muted-foreground">المصروفات السابقة</p>
                          <p className="font-bold mt-1">
                            {formatCurrency(incomeStatement.comparison.previous_expenses)}
                          </p>
                        </div>
                        <div className="p-3 rounded-lg bg-muted/40">
                          <p className="text-xs text-muted-foreground">صافي الربح السابق</p>
                          <p className="font-bold mt-1">
                            {formatCurrency(incomeStatement.comparison.previous_net_income)}
                          </p>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {/* ================= 3. الإيرادات والتحصيل ================= */}
              <TabsContent value="revenue" className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground">إجمالي الفواتير الصادرة</p>
                      <p className="text-2xl font-bold mt-1">{formatCurrency(summary?.total_revenue || 0)}</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {summary?.invoice_count || 0} فاتورة (خصومات: {formatCurrency(summary?.total_discounts || 0)})
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground">المحصّل من فواتير الفترة</p>
                      <p className="text-2xl font-bold text-emerald-600 mt-1">
                        {formatCurrency(summary?.collected_from_invoices || 0)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        نسبة التحصيل: {(summary?.collection_rate || 0).toFixed(1)}%
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground">المتبقي من فواتير الفترة</p>
                      <p className="text-2xl font-bold text-red-600 mt-1">
                        {formatCurrency(summary?.uncollected_from_invoices || 0)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">ذمم آجلة عن الفترة</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground">التحصيل النقدي الفعلي بالفترة</p>
                      <p className="text-2xl font-bold text-blue-600 mt-1">
                        {formatCurrency(summary?.actual_cash_collected || 0)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">بما يشمل تحصيل فواتير سابقة</p>
                    </CardContent>
                  </Card>
                </div>

                <div className="grid gap-6 lg:grid-cols-3">
                  <Card className="lg:col-span-2">
                    <CardHeader>
                      <CardTitle>الإيرادات مقابل التحصيل وصافي الربح</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <ComboChart
                        data={revenueChartData}
                        xKey="period"
                        series={[
                          { key: 'revenue', name: 'الإيرادات', color: '#10b981', type: 'bar' },
                          { key: 'collected', name: 'المحصّل', color: '#3b82f6', type: 'bar' },
                          ...(hasCostAccess
                            ? [{ key: 'profit', name: 'صافي الربح', color: '#8b5cf6', type: 'line' as const }]
                            : []),
                        ]}
                        height={340}
                        formatLeftAxis={(v) => formatCurrency(v)}
                      />
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>التحصيل حسب وسيلة الدفع</CardTitle>
                      <CardDescription>توزيع الدفعات المستلمة خلال الفترة</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {(kpis?.collections_by_method || []).length > 0 ? (
                        (kpis?.collections_by_method || []).map((m) => (
                          <div
                            key={m.method}
                            className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                          >
                            <div>
                              <p className="font-medium">{m.label}</p>
                              <p className="text-xs text-muted-foreground">{m.count} دفعة</p>
                            </div>
                            <p className="font-bold text-emerald-600">{formatCurrency(m.amount)}</p>
                          </div>
                        ))
                      ) : (
                        <div className="text-sm text-muted-foreground text-center py-8">
                          لا توجد دفعات مسجلة في هذه الفترة
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                <ReportTable
                  title="جدول الإيرادات والأرباح التفصيلي حسب الفترة"
                  columns={periodColumns}
                  data={revenueChartData}
                  emptyMessage="لا توجد بيانات في هذه الفترة"
                />
              </TabsContent>

              {/* ================= 4. المصروفات والتكاليف ================= */}
              <TabsContent value="expenses" className="space-y-6">
                {!hasCostAccess ? (
                  <Card>
                    <CardContent className="p-8 text-center text-muted-foreground">
                      لا تملك صلاحية عرض تفاصيل التكاليف والمصروفات.
                    </CardContent>
                  </Card>
                ) : (
                  <>
                    <div className="grid gap-6 lg:grid-cols-2">
                      <Card>
                        <CardHeader>
                          <CardTitle>المصروفات التشغيلية حسب الفئة</CardTitle>
                        </CardHeader>
                        <CardContent>
                          {expenseChartData.length > 0 ? (
                            <PieChartComponent
                              data={expenseChartData}
                              nameKey="name"
                              dataKey="value"
                              height={340}
                              formatValue={(v) => formatCurrency(v)}
                              showLegend
                            />
                          ) : (
                            <div className="h-[340px] flex items-center justify-center text-sm text-muted-foreground">
                              لا توجد مصروفات في هذه الفترة
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader>
                          <CardTitle>تفاصيل المصروفات التشغيلية</CardTitle>
                          <CardDescription>
                            الإجمالي: {formatCurrency(summary?.total_expenses || 0)}
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
                            {(expenseData || []).length > 0 ? (
                              (expenseData || []).map((expense, index) => (
                                <div
                                  key={expense.category_id || index}
                                  className="flex items-center justify-between p-3 bg-muted/50 rounded-lg"
                                >
                                  <div className="flex items-center gap-3">
                                    <div
                                      className="w-3 h-3 rounded-full shrink-0"
                                      style={{
                                        backgroundColor:
                                          CHART_COLOR_ARRAY[index % CHART_COLOR_ARRAY.length],
                                      }}
                                    />
                                    <div>
                                      <p className="font-medium">{expense.category}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {expense.count} عملية • متوسط {formatCurrency(expense.average)}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="text-left">
                                    <p className="font-bold">{formatCurrency(expense.amount)}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {expense.percentage?.toFixed(1)}%
                                    </p>
                                  </div>
                                </div>
                              ))
                            ) : (
                              <div className="text-center text-sm text-muted-foreground py-8">
                                لا توجد مصروفات مسجلة
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </div>

                    {/* تكاليف الإنتاج المباشرة حسب النوع */}
                    <div className="grid gap-6 lg:grid-cols-2">
                      <Card>
                        <CardHeader>
                          <CardTitle>تفصيل تكاليف الإنتاج والمشتريات المباشرة (COGS)</CardTitle>
                          <CardDescription>
                            داخلي: {formatCurrency(incomeStatement?.cogs_details?.internal_costs || 0)} | خارجي
                            (موردين): {formatCurrency(incomeStatement?.cogs_details?.external_costs || 0)}
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          {(incomeStatement?.cogs_details?.by_type || []).length > 0 ? (
                            <div className="space-y-3">
                              {(incomeStatement?.cogs_details?.by_type || []).map((c, idx) => (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between p-3 bg-muted/40 rounded-lg"
                                >
                                  <div>
                                    <p className="font-medium">{c.cost_type}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {c.count} بند • داخلي: {formatCurrency(c.internal_amount)} • خارجي:{' '}
                                      {formatCurrency(c.external_amount)}
                                    </p>
                                  </div>
                                  <div className="text-left">
                                    <p className="font-bold text-amber-600">{formatCurrency(c.amount)}</p>
                                    <p className="text-xs text-muted-foreground">{c.percentage.toFixed(1)}%</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-center text-sm text-muted-foreground py-8">
                              لا توجد تكاليف إنتاج مسجلة في هذه الفترة
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      {/* المسحوبات الشخصية وطرق الصرف */}
                      <Card>
                        <CardHeader>
                          <CardTitle>المصروفات حسب وسيلة الدفع والمسحوبات</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                          <div className="space-y-2">
                            <p className="text-sm font-medium text-muted-foreground">صرف المصروفات من:</p>
                            {(kpis?.expenses_by_method || []).length > 0 ? (
                              (kpis?.expenses_by_method || []).map((m) => (
                                <div
                                  key={m.method}
                                  className="flex items-center justify-between p-2.5 rounded bg-muted/40 text-sm"
                                >
                                  <span>
                                    {m.label} ({m.count} عملية)
                                  </span>
                                  <span className="font-bold text-red-600">{formatCurrency(m.amount)}</span>
                                </div>
                              ))
                            ) : (
                              <p className="text-xs text-muted-foreground">لا توجد بيانات</p>
                            )}
                          </div>

                          <div className="border-t pt-4 space-y-2">
                            <p className="text-sm font-medium text-muted-foreground">
                              المسحوبات الشخصية ({kpis?.withdrawals_list?.length || 0}):
                            </p>
                            {(kpis?.withdrawals_list || []).length > 0 ? (
                              (kpis?.withdrawals_list || []).map((w) => (
                                <div
                                  key={w.id}
                                  className="flex items-center justify-between p-2.5 rounded bg-muted/40 text-sm"
                                >
                                  <div>
                                    <p className="font-medium">{w.withdrawn_by}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {w.withdrawal_date} • {w.payment_method}
                                    </p>
                                  </div>
                                  <span className="font-bold">{formatCurrency(w.amount)}</span>
                                </div>
                              ))
                            ) : (
                              <p className="text-xs text-muted-foreground">لا توجد مسحوبات في هذه الفترة</p>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  </>
                )}
              </TabsContent>

              {/* ================= 5. الميزانية العمومية ================= */}
              <TabsContent value="balance-sheet" className="space-y-6">
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <Scale className="h-5 w-5 text-blue-600" />
                        الميزانية العمومية (المركز المالي - Balance Sheet)
                      </CardTitle>
                      <CardDescription>كما في تاريخ: {balanceSheet?.date || filters.end_date}</CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                      {balanceSheet?.balance_check !== undefined && (
                        <Badge
                          variant={balanceSheet.balance_check ? 'default' : 'destructive'}
                          className="gap-1"
                        >
                          {balanceSheet.balance_check ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5" />
                          )}
                          {balanceSheet.balance_check ? 'الميزانية متوازنة' : 'تحتاج مراجعة'}
                        </Badge>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        onClick={() => handleExportStatement('balance-sheet')}
                        disabled={isExporting}
                      >
                        <Download className="h-4 w-4" />
                        تصدير Excel
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-6 lg:grid-cols-2">
                      {/* الأصول */}
                      <div className="border rounded-lg overflow-hidden">
                        <div className="bg-emerald-50 dark:bg-emerald-950/40 p-3 font-bold text-emerald-800 dark:text-emerald-300 border-b">
                          الأصول (Assets)
                        </div>
                        <div className="divide-y text-sm">
                          <div className="p-3 flex justify-between">
                            <span className="text-muted-foreground">درج المكتب</span>
                            <span className="font-medium">
                              {formatCurrency(balanceSheet?.assets?.current?.drawer || 0)}
                            </span>
                          </div>
                          <div className="p-3 flex justify-between">
                            <span className="text-muted-foreground">الخزينة الرئيسية</span>
                            <span className="font-medium">
                              {formatCurrency(balanceSheet?.assets?.current?.vault || 0)}
                            </span>
                          </div>
                          <div className="p-3 flex justify-between">
                            <span className="text-muted-foreground">حساب البنك</span>
                            <span className="font-medium">
                              {formatCurrency(balanceSheet?.assets?.current?.bank || 0)}
                            </span>
                          </div>
                          <div className="p-3 flex justify-between bg-muted/20 font-medium">
                            <span>إجمالي النقدية والأرصدة</span>
                            <span className="text-emerald-600">
                              {formatCurrency(balanceSheet?.assets?.current?.cash || 0)}
                            </span>
                          </div>
                          <div className="p-3 flex justify-between">
                            <span className="text-muted-foreground">مستحقات العملاء (ذمم الفواتير)</span>
                            <span className="font-medium">
                              {formatCurrency(balanceSheet?.assets?.current?.customer_receivables || 0)}
                            </span>
                          </div>
                          <div className="p-3 flex justify-between">
                            <span className="text-muted-foreground">ديون أخرى مستحقة لنا</span>
                            <span className="font-medium">
                              {formatCurrency(balanceSheet?.assets?.current?.other_receivables || 0)}
                            </span>
                          </div>
                          <div className="p-3 flex justify-between">
                            <span className="text-muted-foreground">العُهد المفتوحة لدى الموظفين</span>
                            <span className="font-medium">
                              {formatCurrency(balanceSheet?.assets?.current?.open_custodies || 0)}
                            </span>
                          </div>
                          {hasCostAccess && (
                            <div className="p-3 flex justify-between">
                              <span className="text-muted-foreground">قيمة المخزون الحالي</span>
                              <span className="font-medium">
                                {formatCurrency(balanceSheet?.assets?.current?.inventory || 0)}
                              </span>
                            </div>
                          )}
                          <div className="p-4 flex justify-between bg-emerald-50 dark:bg-emerald-950/40 font-bold text-base">
                            <span>إجمالي الأصول</span>
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {formatCurrency(balanceSheet?.assets?.total || 0)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* الالتزامات وحقوق الملكية */}
                      <div className="border rounded-lg overflow-hidden flex flex-col justify-between">
                        <div>
                          <div className="bg-amber-50 dark:bg-amber-950/40 p-3 font-bold text-amber-800 dark:text-amber-300 border-b">
                            الالتزامات وحقوق الملكية (Liabilities & Equity)
                          </div>
                          <div className="divide-y text-sm">
                            {hasCostAccess ? (
                              <>
                                <div className="p-3 flex justify-between">
                                  <span className="text-muted-foreground">مستحقات الموردين (الذمم الدائنة)</span>
                                  <span className="font-medium text-red-600">
                                    {formatCurrency(balanceSheet?.liabilities?.current?.payables || 0)}
                                  </span>
                                </div>
                                <div className="p-3 flex justify-between bg-muted/20 font-semibold">
                                  <span>إجمالي الالتزامات</span>
                                  <span className="text-red-600">
                                    {formatCurrency(balanceSheet?.liabilities?.total || 0)}
                                  </span>
                                </div>
                                <div className="p-3 flex justify-between">
                                  <span className="text-muted-foreground">صافي حقوق الملكية (الأرباح المحتجزة)</span>
                                  <span className="font-bold text-blue-600">
                                    {formatCurrency(balanceSheet?.equity?.total || 0)}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div className="p-6 text-center text-muted-foreground">
                                تفاصيل الالتزامات وحقوق الملكية تتطلب صلاحية عرض التكاليف
                              </div>
                            )}
                          </div>
                        </div>
                        {hasCostAccess && (
                          <div className="p-4 flex justify-between bg-blue-50 dark:bg-blue-950/40 font-bold text-base border-t">
                            <span>إجمالي الالتزامات وحقوق الملكية</span>
                            <span className="text-blue-700 dark:text-blue-400">
                              {formatCurrency(
                                (balanceSheet?.liabilities?.total || 0) +
                                  (balanceSheet?.equity?.total || 0)
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              {/* ================= 6. المؤشرات والذمم ================= */}
              <TabsContent value="kpis" className="space-y-6">
                {/* النسب والمؤشرات المالية */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground">نسبة التحصيل</p>
                      <p className="text-2xl font-bold text-emerald-600 mt-1">
                        {(kpis?.collection_rate || 0).toFixed(1)}%
                      </p>
                      <Progress value={kpis?.collection_rate || 0} className="h-1.5 mt-2" />
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground">متوسط قيمة الفاتورة</p>
                      <p className="text-2xl font-bold text-blue-600 mt-1">
                        {formatCurrency(kpis?.average_invoice_value || 0)}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">للفواتير غير الملغاة</p>
                    </CardContent>
                  </Card>
                  {hasCostAccess && (
                    <>
                      <Card>
                        <CardContent className="p-4">
                          <p className="text-xs text-muted-foreground">نسبة التداول / السيولة السريعة</p>
                          <p className="text-2xl font-bold text-purple-600 mt-1">
                            {(kpis?.current_ratio || 0).toFixed(2)}x / {(kpis?.quick_ratio || 0).toFixed(2)}x
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">تغطية الأصول لالتزامات الموردين</p>
                        </CardContent>
                      </Card>
                      <Card>
                        <CardContent className="p-4">
                          <p className="text-xs text-muted-foreground">نسبة التكلفة والمصروفات للإيراد</p>
                          <p className="text-2xl font-bold text-amber-600 mt-1">
                            {(kpis?.cogs_ratio || 0).toFixed(1)}% /{' '}
                            {(kpis?.operating_expense_ratio || 0).toFixed(1)}%
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">COGS / مصروفات تشغيلية</p>
                        </CardContent>
                      </Card>
                    </>
                  )}
                </div>

                {/* جداول الذمم المدينة والدائنة */}
                <div className="grid gap-6 lg:grid-cols-2">
                  <ReportTable
                    title="أعلى الفواتير غير المسددة (مستحقات العملاء)"
                    subtitle="الفواتير التي لم يكتمل تحصيلها"
                    columns={unpaidInvoiceColumns}
                    data={(kpis?.top_unpaid_invoices || []) as unknown as Record<string, unknown>[]}
                    emptyMessage="جميع الفواتير مسددة بالكامل"
                  />

                  {hasCostAccess && (
                    <ReportTable
                      title="مستحقات الموردين النشطين"
                      subtitle="المبالغ المتبقية للموردين"
                      columns={supplierDebtColumns}
                      data={(kpis?.top_supplier_debts || []) as unknown as Record<string, unknown>[]}
                      emptyMessage="لا توجد مستحقات على الموردين"
                    />
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </motion.div>
        </>
      )}
    </motion.div>
  );
};

export default FinancialReportsPage;
