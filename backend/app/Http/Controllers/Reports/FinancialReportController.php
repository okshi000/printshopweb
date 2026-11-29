<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Expense;
use App\Models\CashBalance;
use App\Models\Debt;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Carbon\Carbon;

/**
 * التقارير المالية
 * 
 * يتضمن: الملخص المالي، الإيرادات، المصروفات، الأرباح والخسائر
 */
class FinancialReportController extends Controller
{
    use ReportHelperTrait;

    /**
     * ملخص مالي شامل
     */
    public function summary(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        // إجمالي الإيرادات (استبعاد الفواتير الملغاة)
        $totalRevenue = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total');

        // إجمالي المصروفات
        $totalExpenses = Expense::whereBetween('expense_date', [$startDate, $endDate])
            ->sum('amount');

        // صافي الربح (الإيرادات - تكلفة البضاعة المباعة - المصروفات التشغيلية)
        $totalCOGS = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total_cost');
        $netProfit = $totalRevenue - $totalCOGS - $totalExpenses;

        // إجمالي الديون المعلقة
        $totalDebts = Debt::where('is_paid', false)
            ->sum('remaining_amount');

        // الرصيد النقدي
        $cashBalance = CashBalance::getBalance();
        $totalCash = $cashBalance ? (float) $cashBalance->cash_balance + (float) $cashBalance->bank_balance : 0;

        // حساب هامش الربح
        $profitMargin = $totalRevenue > 0 ? round(($netProfit / $totalRevenue) * 100, 2) : 0;

        // مقارنة مع الفترة السابقة
        [$prevStartDate, $prevEndDate] = $this->previousPeriodDates($startDate, $endDate);

        $prevRevenue = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total');
        $prevExpenses = Expense::whereBetween('expense_date', [$prevStartDate, $prevEndDate])
            ->sum('amount');
        $prevCOGS = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total_cost');
        $prevNetProfit = $prevRevenue - $prevCOGS - $prevExpenses;

        $revenueGrowth = $prevRevenue > 0
            ? round((($totalRevenue - $prevRevenue) / $prevRevenue) * 100, 2)
            : 0;
        $expensesGrowth = $prevExpenses > 0
            ? round((($totalExpenses - $prevExpenses) / $prevExpenses) * 100, 2)
            : 0;
        $profitGrowth = $prevNetProfit != 0
            ? round((($netProfit - $prevNetProfit) / abs($prevNetProfit)) * 100, 2)
            : 0;

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $response = [
            'total_revenue' => (float) $totalRevenue,
            'total_debts' => (float) $totalDebts,
            'total_cash' => (float) $totalCash,
            'revenue_growth' => $revenueGrowth,
            'period' => [
                'start' => $startDate,
                'end' => $endDate
            ]
        ];

        if ($canViewCosts) {
            $response['total_expenses'] = (float) $totalExpenses;
            $response['net_profit'] = (float) $netProfit;
            $response['profit_margin'] = $profitMargin;
            $response['expenses_growth'] = $expensesGrowth;
            $response['profit_growth'] = $profitGrowth;
        }

        return response()->json($response);
    }

    /**
     * الإيرادات حسب الفترة الزمنية
     */
    public function revenueByPeriod(Request $request)
    {
        $period = $request->input('period', 'monthly');
        $startDate = $request->input('start_date', Carbon::now()->subMonths(6)->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $revenues = Invoice::selectRaw(
                $this->dateFormatExpr('invoice_date', $period) . " as period,\n" .
                "SUM(total) as revenue,\n" .
                "SUM(total_cost) as cogs,\n" .
                "COUNT(*) as invoice_count"
            )
            ->where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->groupBy('period')
            ->orderBy('period')
            ->get()
            ->keyBy('period');

        $expenses = Expense::selectRaw(
                $this->dateFormatExpr('expense_date', $period) . " as period,\n" .
                "SUM(amount) as expenses"
            )
            ->whereBetween('expense_date', [$startDate, $endDate])
            ->groupBy('period')
            ->get()
            ->keyBy('period');

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');
        $allPeriods = $revenues->keys()->merge($expenses->keys())->unique()->sort();

        $result = $allPeriods->map(function ($periodKey) use ($revenues, $expenses, $canViewCosts) {
            $revenue = $revenues->get($periodKey);
            $expense = $expenses->get($periodKey);

            $revenueAmount = $revenue ? (float) $revenue->revenue : 0;
            $cogsAmount = $revenue ? (float) $revenue->cogs : 0;
            $expenseAmount = $expense ? (float) $expense->expenses : 0;

            $item = [
                'period' => $periodKey,
                'date' => $periodKey,
                'revenue' => $revenueAmount,
                'invoice_count' => $revenue ? (int) $revenue->invoice_count : 0
            ];

            if ($canViewCosts) {
                $item['expenses'] = $expenseAmount;
                $item['profit'] = $revenueAmount - $cogsAmount - $expenseAmount;
            }

            return $item;
        })->values();

        return response()->json($result);
    }

    /**
     * تفصيل المصروفات حسب النوع
     */
    public function expenseBreakdown(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            return response()->json(['message' => 'Unauthorized'], 403);
        }

        $data = Expense::select(
                'expense_types.name as category',
                'expense_types.id as category_id',
                DB::raw('SUM(expenses.amount) as amount'),
                DB::raw('COUNT(*) as count')
            )
            ->join('expense_types', 'expenses.expense_type_id', '=', 'expense_types.id')
            ->whereBetween('expense_date', [$startDate, $endDate])
            ->groupBy('expense_types.id', 'expense_types.name')
            ->orderByDesc('amount')
            ->get();

        $total = $data->sum('amount');

        $result = $data->map(function ($item) use ($total) {
            return [
                'category' => $item->category,
                'category_id' => $item->category_id,
                'amount' => (float) $item->amount,
                'percentage' => $total > 0 ? round(($item->amount / $total) * 100, 2) : 0,
                'count' => $item->count
            ];
        });

        return response()->json($result);
    }

    /**
     * قائمة الدخل (الأرباح والخسائر)
     */
    public function profitLoss(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        // إجمالي الإيرادات (استبعاد الفواتير الملغاة)
        $totalRevenue = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total');

        // تكلفة البضاعة المباعة
        $costOfGoodsSold = InvoiceItem::join('invoices', 'invoice_items.invoice_id', '=', 'invoices.id')
            ->where('invoices.is_archived', false)
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled')
            ->whereBetween('invoices.invoice_date', [$startDate, $endDate])
            ->sum('invoice_items.total_cost');

        // إجمالي الربح
        $grossProfit = $totalRevenue - $costOfGoodsSold;

        // المصروفات التشغيلية
        $operatingExpenses = Expense::whereBetween('expense_date', [$startDate, $endDate])
            ->sum('amount');

        // صافي الربح
        $netProfit = $grossProfit - $operatingExpenses;

        // هوامش الربح
        $grossMargin = $totalRevenue > 0 ? round(($grossProfit / $totalRevenue) * 100, 2) : 0;
        $netMargin = $totalRevenue > 0 ? round(($netProfit / $totalRevenue) * 100, 2) : 0;

        // مقارنة مع الفترة السابقة
        [$prevStartDate, $prevEndDate] = $this->previousPeriodDates($startDate, $endDate);

        $prevRevenue = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total');
        $prevCOGS = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total_cost');
        $prevExpenses = Expense::whereBetween('expense_date', [$prevStartDate, $prevEndDate])
            ->sum('amount');
        $prevNetProfit = $prevRevenue - $prevCOGS - $prevExpenses;

        $profitGrowth = $prevNetProfit != 0
            ? round((($netProfit - $prevNetProfit) / abs($prevNetProfit)) * 100, 2)
            : 0;

        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            return response()->json([
                'period' => ['start' => $startDate, 'end' => $endDate],
                'total_revenue' => (float) $totalRevenue,
                'message' => 'تفاصيل الأرباح والتكاليف محجوبة'
            ]);
        }

        return response()->json([
            'period' => [
                'start' => $startDate,
                'end' => $endDate
            ],
            'total_revenue' => (float) $totalRevenue,
            'cost_of_goods_sold' => (float) $costOfGoodsSold,
            'gross_profit' => (float) $grossProfit,
            'gross_margin' => $grossMargin,
            'operating_expenses' => (float) $operatingExpenses,
            'net_profit' => (float) $netProfit,
            'net_margin' => $netMargin,
            'profit_growth' => $profitGrowth
        ]);
    }

    /**
     * قائمة الدخل (Income Statement)
     */
    public function incomeStatement(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        // إجمالي الإيرادات (استبعاد الفواتير الملغاة)
        $revenue = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total');

        // تكلفة المبيعات
        $costOfSales = InvoiceItem::join('invoices', 'invoice_items.invoice_id', '=', 'invoices.id')
            ->where('invoices.is_archived', false)
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled')
            ->whereBetween('invoices.invoice_date', [$startDate, $endDate])
            ->sum('invoice_items.total_cost');

        // إجمالي الربح
        $grossProfit = $revenue - $costOfSales;

        // المصروفات التشغيلية
        $operatingExpenses = Expense::whereBetween('expense_date', [$startDate, $endDate])->sum('amount');

        // الدخل التشغيلي
        $operatingIncome = $grossProfit - $operatingExpenses;

        // صافي الدخل (نفس الدخل التشغيلي في هذه الحالة البسيطة)
        $netIncome = $operatingIncome;

        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            return response()->json([
                'period' => "{$startDate} - {$endDate}",
                'revenue' => (float) $revenue,
                'message' => 'تفاصيل قائمة الدخل محجوبة'
            ]);
        }

        return response()->json([
            'period' => "{$startDate} - {$endDate}",
            'revenue' => (float) $revenue,
            'cost_of_sales' => (float) $costOfSales,
            'gross_profit' => (float) $grossProfit,
            'operating_expenses' => (float) $operatingExpenses,
            'operating_income' => (float) $operatingIncome,
            'other_income' => 0.0,
            'other_expenses' => 0.0,
            'net_income' => (float) $netIncome
        ]);
    }

    /**
     * الميزانية العمومية (Balance Sheet)
     */
    public function balanceSheet(Request $request)
    {
        $date = $request->input('date', Carbon::now()->format('Y-m-d'));

        // الأصول المتداولة
        $cashBalance = CashBalance::getBalance();
        $cash = $cashBalance ? (float) $cashBalance->cash_balance + (float) $cashBalance->bank_balance : 0;
        $receivables = Debt::where('is_paid', false)->sum('remaining_amount');
        $inventoryValue = \App\Models\InventoryItem::selectRaw('SUM(current_quantity * COALESCE(unit_cost, 0)) as total')->value('total') ?? 0;
        
        $currentAssets = $cash + $receivables + $inventoryValue;

        // الأصول الثابتة (يمكن إضافتها لاحقاً)
        $fixedAssets = 0;
        
        $totalAssets = $currentAssets + $fixedAssets;

        // المطلوبات (الديون المستحقة للموردين - التكاليف غير المدفوعة)
        $payables = \App\Models\ItemCost::where('is_paid', false)->where('is_internal', false)->sum('amount') ?? 0;
        $totalLiabilities = $payables;

        // حقوق الملكية
        $equity = $totalAssets - $totalLiabilities;

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $response = [
            'date' => $date,
            'assets' => [
                'current' => [
                    'cash' => (float) $cash,
                    'receivables' => (float) $receivables,
                ],
                'fixed' => [
                    'equipment' => 0.0,
                    'other' => 0.0,
                    'total' => (float) $fixedAssets
                ],
            ],
            'liabilities' => [
                'current' => [
                    'debts' => 0.0,
                ],
            ],
        ];

        if ($canViewCosts) {
            $response['assets']['current']['inventory'] = (float) $inventoryValue;
            $response['assets']['current']['total'] = (float) $currentAssets;
            $response['assets']['total'] = (float) $totalAssets;
            $response['liabilities']['current']['payables'] = (float) $payables;
            $response['liabilities']['current']['total'] = (float) $totalLiabilities;
            $response['liabilities']['total'] = (float) $totalLiabilities;
            $response['equity'] = [
                'capital' => 0.0,
                'retained_earnings' => (float) $equity,
                'total' => (float) $equity
            ];
        } else {
            $response['assets']['current']['total'] = (float) ($cash + $receivables);
            $response['assets']['total'] = (float) ($cash + $receivables);
        }

        return response()->json($response);
    }

    /**
     * اتجاه الأرباح على مدى فترة زمنية
     */
    public function profitTrend(Request $request)
    {
        $period = $request->input('period', 'monthly');
        $startDate = $request->input('start_date', Carbon::now()->subMonths(12)->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $revenues = Invoice::selectRaw(
                $this->dateFormatExpr('invoice_date', $period) . " as period,
                SUM(total) as revenue,
                SUM(total_cost) as cogs"
            )
            ->where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->groupBy('period')
            ->get()
            ->keyBy('period');

        $expenses = Expense::selectRaw(
                $this->dateFormatExpr('expense_date', $period) . " as period,
                SUM(amount) as expenses"
            )
            ->whereBetween('expense_date', [$startDate, $endDate])
            ->groupBy('period')
            ->get()
            ->keyBy('period');

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');
        $allPeriods = $revenues->keys()->merge($expenses->keys())->unique()->sort();

        $result = $allPeriods->map(function ($periodKey) use ($revenues, $expenses, $canViewCosts) {
            $revenue = $revenues->get($periodKey);
            $expense = $expenses->get($periodKey);

            $revenueAmount = $revenue ? (float) $revenue->revenue : 0;
            $cogsAmount = $revenue ? (float) $revenue->cogs : 0;
            $expenseAmount = $expense ? (float) $expense->expenses : 0;
            $profit = $revenueAmount - $cogsAmount - $expenseAmount;
            $margin = $revenueAmount > 0 ? round(($profit / $revenueAmount) * 100, 2) : 0;

            $item = [
                'period' => $periodKey,
                'revenue' => $revenueAmount,
            ];

            if ($canViewCosts) {
                $item['expenses'] = $expenseAmount;
                $item['profit'] = $profit;
                $item['margin'] = $margin;
            }

            return $item;
        })->values();

        return response()->json($result);
    }

    /**
     * مؤشرات الأداء المالي (KPIs)
     */
    public function kpis(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $totalRevenue = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total');
        $totalPaid = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('paid_amount');
        $totalCOGS = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total_cost');
        $totalExpenses = (float) Expense::whereBetween('expense_date', [$startDate, $endDate])
            ->sum('amount');

        $grossProfit = $totalRevenue - $totalCOGS;
        $netProfit = $grossProfit - $totalExpenses;
        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        return response()->json([
            'collection_rate' => $totalRevenue > 0 ? round(($totalPaid / $totalRevenue) * 100, 2) : 0,
            'gross_profit_margin' => $canViewCosts && $totalRevenue > 0 ? round(($grossProfit / $totalRevenue) * 100, 2) : 0,
            'net_profit_margin' => $canViewCosts && $totalRevenue > 0 ? round(($netProfit / $totalRevenue) * 100, 2) : 0,
            'operating_expense_ratio' => $canViewCosts && $totalRevenue > 0 ? round(($totalExpenses / $totalRevenue) * 100, 2) : 0,
        ]);
    }

    /**
     * تصدير التقرير
     */
    public function export(Request $request, string $type, ?string $format = null)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $period = $request->input('period', 'monthly');
        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $rows = [];
        if ($type === 'profit-loss' || $type === 'income-statement') {
            $revenue = (float) Invoice::where('status', '!=', 'cancelled')
                ->whereBetween('invoice_date', [$startDate, $endDate])->sum('total');
            $cogs = (float) Invoice::where('status', '!=', 'cancelled')
                ->whereBetween('invoice_date', [$startDate, $endDate])->sum('total_cost');
            $expenses = (float) Expense::whereBetween('expense_date', [$startDate, $endDate])->sum('amount');
            $grossProfit = $revenue - $cogs;
            $netProfit = $grossProfit - $expenses;

            $headers = ['البند', 'المبلغ'];
            $rows[] = ['إجمالي الإيرادات', $revenue];
            if ($canViewCosts) {
                $rows[] = ['تكلفة البضاعة المباعة', $cogs];
                $rows[] = ['إجمالي الربح', $grossProfit];
                $rows[] = ['المصروفات التشغيلية', $expenses];
                $rows[] = ['صافي الربح', $netProfit];
            }
        } else {
            $headers = ['الفترة', 'الإيرادات', 'عدد الفواتير', 'المصروفات', 'صافي الربح'];
            $revenues = Invoice::selectRaw(
                    $this->dateFormatExpr('invoice_date', $period) . " as period, SUM(total) as revenue, SUM(total_cost) as cogs, COUNT(*) as invoice_count"
                )
                ->where('status', '!=', 'cancelled')
                ->whereBetween('invoice_date', [$startDate, $endDate])
                ->groupBy('period')
                ->orderBy('period')
                ->get()
                ->keyBy('period');

            $expenses = Expense::selectRaw(
                    $this->dateFormatExpr('expense_date', $period) . " as period, SUM(amount) as expenses"
                )
                ->whereBetween('expense_date', [$startDate, $endDate])
                ->groupBy('period')
                ->get()
                ->keyBy('period');

            $allPeriods = $revenues->keys()->merge($expenses->keys())->unique()->sort();
            foreach ($allPeriods as $p) {
                $rev = $revenues->get($p);
                $exp = $expenses->get($p);
                $revAmt = $rev ? (float) $rev->revenue : 0;
                $cogsAmt = $rev ? (float) $rev->cogs : 0;
                $expAmt = $exp ? (float) $exp->expenses : 0;
                $rows[] = [
                    $p,
                    $revAmt,
                    $rev ? (int) $rev->invoice_count : 0,
                    $canViewCosts ? $expAmt : 0,
                    $canViewCosts ? ($revAmt - $cogsAmt - $expAmt) : 0,
                ];
            }
        }

        return $this->csvResponse("financial-{$type}-{$startDate}-to-{$endDate}", $headers, $rows);
    }
}
