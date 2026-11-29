<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\CashBalance;
use App\Models\Custody;
use App\Models\Debt;
use App\Models\Expense;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\InvoicePayment;
use App\Models\InventoryItem;
use App\Models\ItemCost;
use App\Models\Supplier;
use App\Models\SupplierPayment;
use App\Models\Withdrawal;
use Carbon\Carbon;
use Carbon\CarbonPeriod;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * التقارير المالية الشاملة
 *
 * يتضمن: الملخص المالي، الإيرادات عبر الفترات، المصروفات والتكاليف،
 * قائمة الدخل التفصيلية، الميزانية العمومية، مؤشرات الأداء، والتصدير.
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
        $rangeStart = $startDate . ' 00:00:00';
        $rangeEnd = $endDate . ' 23:59:59';

        $invoiceQuery = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate]);

        $totalRevenue = (float) (clone $invoiceQuery)->sum('total');
        $subtotalRevenue = (float) (clone $invoiceQuery)->sum('subtotal');
        $totalDiscounts = (float) (clone $invoiceQuery)->sum('discount');
        $invoiceCount = (int) (clone $invoiceQuery)->count();
        $averageInvoice = $invoiceCount > 0 ? round($totalRevenue / $invoiceCount, 2) : 0.0;
        $collectedFromInvoices = (float) (clone $invoiceQuery)->sum('paid_amount');
        $uncollectedFromInvoices = (float) (clone $invoiceQuery)->sum('remaining_amount');

        // التحصيل النقدي الفعلي خلال الفترة (حسب تاريخ الدفعة)
        $actualCashCollected = (float) InvoicePayment::whereHas('invoice', function ($q) {
                $q->where('status', '!=', 'cancelled');
            })
            ->whereBetween(DB::raw('COALESCE(payment_date, created_at)'), [$rangeStart, $rangeEnd])
            ->sum('amount');

        $collectionRate = $totalRevenue > 0
            ? round(($collectedFromInvoices / $totalRevenue) * 100, 2)
            : 0.0;

        // التكاليف والمصروفات والأرباح
        $totalCOGS = (float) (clone $invoiceQuery)->sum('total_cost');
        $grossProfit = $totalRevenue - $totalCOGS;
        $grossMargin = $totalRevenue > 0 ? round(($grossProfit / $totalRevenue) * 100, 2) : 0.0;

        $totalExpenses = (float) Expense::whereBetween('expense_date', [$startDate, $endDate])
            ->sum('amount');
        $netProfit = $grossProfit - $totalExpenses;
        $profitMargin = $totalRevenue > 0 ? round(($netProfit / $totalRevenue) * 100, 2) : 0.0;

        $totalWithdrawals = (float) Withdrawal::whereBetween('withdrawal_date', [$startDate, $endDate])
            ->sum('amount');
        $supplierPaymentsInPeriod = (float) SupplierPayment::whereBetween(
            DB::raw('COALESCE(payment_date, DATE(created_at))'),
            [$startDate, $endDate]
        )->sum('amount');

        // الأرصدة النقدية الحالية المفصلة
        $cashBalance = CashBalance::getBalance();
        $drawerBalance = (float) ($cashBalance->drawer_balance ?? 0);
        $vaultBalance = (float) ($cashBalance->vault_balance ?? 0);
        $bankBalance = (float) ($cashBalance->bank_balance ?? 0);
        $totalCashOnHand = $drawerBalance + $vaultBalance;
        $totalCash = $totalCashOnHand + $bankBalance;

        // الذمم والمستحقات الحالية
        $customerReceivables = (float) Invoice::where('status', '!=', 'cancelled')->sum('remaining_amount');
        $otherDebts = (float) Debt::where('is_paid', false)->sum('remaining_amount');
        $totalDebts = $customerReceivables + $otherDebts;

        $supplierPayables = (float) Supplier::where('is_active', true)->sum('total_debt');
        $openCustodies = (float) Custody::where('status', 'open')
            ->selectRaw('COALESCE(SUM(amount - spent_amount - returned_amount), 0) as total')
            ->value('total');

        // مقارنة مع الفترة السابقة
        [$prevStartDate, $prevEndDate] = $this->previousPeriodDates($startDate, $endDate);
        $prevInvoiceQuery = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate]);

        $prevRevenue = (float) (clone $prevInvoiceQuery)->sum('total');
        $prevCOGS = (float) (clone $prevInvoiceQuery)->sum('total_cost');
        $prevGrossProfit = $prevRevenue - $prevCOGS;
        $prevExpenses = (float) Expense::whereBetween('expense_date', [$prevStartDate, $prevEndDate])
            ->sum('amount');
        $prevNetProfit = $prevGrossProfit - $prevExpenses;

        $revenueGrowth = $prevRevenue > 0
            ? round((($totalRevenue - $prevRevenue) / $prevRevenue) * 100, 2)
            : 0.0;
        $cogsGrowth = $prevCOGS > 0
            ? round((($totalCOGS - $prevCOGS) / $prevCOGS) * 100, 2)
            : 0.0;
        $expensesGrowth = $prevExpenses > 0
            ? round((($totalExpenses - $prevExpenses) / $prevExpenses) * 100, 2)
            : 0.0;
        $grossProfitGrowth = $prevGrossProfit != 0
            ? round((($grossProfit - $prevGrossProfit) / abs($prevGrossProfit)) * 100, 2)
            : 0.0;
        $profitGrowth = $prevNetProfit != 0
            ? round((($netProfit - $prevNetProfit) / abs($prevNetProfit)) * 100, 2)
            : 0.0;

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $response = [
            'total_revenue' => $totalRevenue,
            'subtotal_revenue' => $subtotalRevenue,
            'total_discounts' => $totalDiscounts,
            'invoice_count' => $invoiceCount,
            'average_invoice' => $averageInvoice,
            'collected_from_invoices' => $collectedFromInvoices,
            'uncollected_from_invoices' => $uncollectedFromInvoices,
            'actual_cash_collected' => $actualCashCollected,
            'collection_rate' => $collectionRate,
            'customer_receivables' => $customerReceivables,
            'other_debts' => $otherDebts,
            'total_debts' => $totalDebts,
            'total_cash' => $totalCash,
            'cash_breakdown' => [
                'drawer' => $drawerBalance,
                'vault' => $vaultBalance,
                'bank' => $bankBalance,
                'total_cash_on_hand' => $totalCashOnHand,
                'total' => $totalCash,
            ],
            'open_custodies' => $openCustodies,
            'revenue_growth' => $revenueGrowth,
            'period' => [
                'start' => $startDate,
                'end' => $endDate,
            ],
            'previous_period' => [
                'start' => $prevStartDate,
                'end' => $prevEndDate,
                'total_revenue' => $prevRevenue,
            ],
        ];

        if ($canViewCosts) {
            $response['total_cogs'] = $totalCOGS;
            $response['gross_profit'] = $grossProfit;
            $response['gross_margin'] = $grossMargin;
            $response['total_expenses'] = $totalExpenses;
            $response['net_profit'] = $netProfit;
            $response['profit_margin'] = $profitMargin;
            $response['total_withdrawals'] = $totalWithdrawals;
            $response['net_after_withdrawals'] = $netProfit - $totalWithdrawals;
            $response['supplier_payments_in_period'] = $supplierPaymentsInPeriod;
            $response['supplier_payables'] = $supplierPayables;
            $response['cogs_growth'] = $cogsGrowth;
            $response['gross_profit_growth'] = $grossProfitGrowth;
            $response['expenses_growth'] = $expensesGrowth;
            $response['profit_growth'] = $profitGrowth;
            $response['previous_period']['total_cogs'] = $prevCOGS;
            $response['previous_period']['total_expenses'] = $prevExpenses;
            $response['previous_period']['net_profit'] = $prevNetProfit;
        }

        return response()->json($response);
    }

    /**
     * الإيرادات والمصروفات والأرباح حسب الفترة الزمنية
     */
    public function revenueByPeriod(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->subMonths(6)->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $requestedGranularity = $request->input('granularity');
        $period = $requestedGranularity ?: $request->input('period', 'monthly');

        $daysSpan = Carbon::parse($startDate)->diffInDays(Carbon::parse($endDate)) + 1;

        // إذا لم يُحدد تجميع صريح وكانت الفترة <= 45 يوماً نعرضها يومياً حتى لا يظهر الرسم بنقطة واحدة
        if (!$requestedGranularity && $daysSpan <= 45 && in_array($period, ['monthly', 'weekly', 'custom'], true)) {
            $period = 'daily';
        }

        $revenues = Invoice::selectRaw(
                $this->dateFormatExpr('invoice_date', $period) . " as period,\n" .
                "SUM(total) as revenue,\n" .
                "SUM(paid_amount) as collected,\n" .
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

        if ($period === 'daily' && $daysSpan <= 62) {
            $allPeriods = collect();
            foreach (CarbonPeriod::create($startDate, $endDate) as $date) {
                $allPeriods->push($date->format('Y-m-d'));
            }
        } else {
            $allPeriods = $revenues->keys()->merge($expenses->keys())->unique()->sort();
        }

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $result = $allPeriods->map(function ($periodKey) use ($revenues, $expenses, $canViewCosts) {
            $revenue = $revenues->get($periodKey);
            $expense = $expenses->get($periodKey);

            $revenueAmount = $revenue ? (float) $revenue->revenue : 0.0;
            $collectedAmount = $revenue ? (float) $revenue->collected : 0.0;
            $cogsAmount = $revenue ? (float) $revenue->cogs : 0.0;
            $expenseAmount = $expense ? (float) $expense->expenses : 0.0;
            $grossProfit = $revenueAmount - $cogsAmount;
            $netProfit = $grossProfit - $expenseAmount;

            $item = [
                'period' => $periodKey,
                'date' => $periodKey,
                'revenue' => $revenueAmount,
                'collected' => $collectedAmount,
                'invoice_count' => $revenue ? (int) $revenue->invoice_count : 0,
            ];

            if ($canViewCosts) {
                $item['cogs'] = $cogsAmount;
                $item['gross_profit'] = $grossProfit;
                $item['expenses'] = $expenseAmount;
                $item['profit'] = $netProfit;
                $item['net_profit'] = $netProfit;
                $item['margin'] = $revenueAmount > 0 ? round(($netProfit / $revenueAmount) * 100, 2) : 0.0;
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
                DB::raw("COALESCE(expense_types.name, 'غير مصنف') as category"),
                DB::raw('COALESCE(expense_types.id, 0) as category_id'),
                DB::raw('SUM(expenses.amount) as amount'),
                DB::raw('COUNT(*) as count')
            )
            ->leftJoin('expense_types', 'expenses.expense_type_id', '=', 'expense_types.id')
            ->whereBetween('expenses.expense_date', [$startDate, $endDate])
            ->groupBy('expense_types.id', 'expense_types.name')
            ->orderByDesc('amount')
            ->get();

        $total = (float) $data->sum('amount');

        $result = $data->map(function ($item) use ($total) {
            $amount = (float) $item->amount;
            $count = (int) $item->count;
            return [
                'category' => $item->category,
                'category_id' => (int) $item->category_id,
                'amount' => $amount,
                'percentage' => $total > 0 ? round(($amount / $total) * 100, 2) : 0.0,
                'count' => $count,
                'average' => $count > 0 ? round($amount / $count, 2) : 0.0,
            ];
        });

        return response()->json($result);
    }

    /**
     * الأرباح والخسائر
     */
    public function profitLoss(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $totalRevenue = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total');

        $costOfGoodsSold = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->sum('total_cost');

        $grossProfit = $totalRevenue - $costOfGoodsSold;

        $operatingExpenses = (float) Expense::whereBetween('expense_date', [$startDate, $endDate])
            ->sum('amount');

        $netProfit = $grossProfit - $operatingExpenses;
        $grossMargin = $totalRevenue > 0 ? round(($grossProfit / $totalRevenue) * 100, 2) : 0.0;
        $netMargin = $totalRevenue > 0 ? round(($netProfit / $totalRevenue) * 100, 2) : 0.0;

        [$prevStartDate, $prevEndDate] = $this->previousPeriodDates($startDate, $endDate);

        $prevRevenue = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total');
        $prevCOGS = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total_cost');
        $prevExpenses = (float) Expense::whereBetween('expense_date', [$prevStartDate, $prevEndDate])
            ->sum('amount');
        $prevNetProfit = $prevRevenue - $prevCOGS - $prevExpenses;

        $profitGrowth = $prevNetProfit != 0
            ? round((($netProfit - $prevNetProfit) / abs($prevNetProfit)) * 100, 2)
            : 0.0;

        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            return response()->json([
                'period' => ['start' => $startDate, 'end' => $endDate],
                'total_revenue' => $totalRevenue,
                'message' => 'تفاصيل الأرباح والتكاليف محجوبة'
            ]);
        }

        return response()->json([
            'period' => [
                'start' => $startDate,
                'end' => $endDate
            ],
            'total_revenue' => $totalRevenue,
            'cost_of_goods_sold' => $costOfGoodsSold,
            'gross_profit' => $grossProfit,
            'gross_margin' => $grossMargin,
            'operating_expenses' => $operatingExpenses,
            'net_profit' => $netProfit,
            'net_margin' => $netMargin,
            'profit_growth' => $profitGrowth,
        ]);
    }

    /**
     * قائمة الدخل التفصيلية (Income Statement)
     */
    public function incomeStatement(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $invoiceQuery = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate]);

        $grossSales = (float) (clone $invoiceQuery)->sum('subtotal');
        $discounts = (float) (clone $invoiceQuery)->sum('discount');
        $revenue = (float) (clone $invoiceQuery)->sum('total');
        $invoicesCount = (int) (clone $invoiceQuery)->count();
        $collectedAmount = (float) (clone $invoiceQuery)->sum('paid_amount');
        $uncollectedAmount = (float) (clone $invoiceQuery)->sum('remaining_amount');

        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            return response()->json([
                'period' => "{$startDate} - {$endDate}",
                'revenue' => $revenue,
                'revenue_details' => [
                    'gross_sales' => $grossSales,
                    'discounts' => $discounts,
                    'net_revenue' => $revenue,
                    'invoices_count' => $invoicesCount,
                    'average_invoice' => $invoicesCount > 0 ? round($revenue / $invoicesCount, 2) : 0.0,
                    'collected_amount' => $collectedAmount,
                    'uncollected_amount' => $uncollectedAmount,
                ],
                'message' => 'تفاصيل قائمة الدخل محجوبة',
            ]);
        }

        // تكلفة البضاعة المباعة (COGS) وتفاصيلها
        $costOfSales = (float) (clone $invoiceQuery)->sum('total_cost');

        $cogsByTypeRows = ItemCost::join('invoice_items', 'item_costs.invoice_item_id', '=', 'invoice_items.id')
            ->join('invoices', 'invoice_items.invoice_id', '=', 'invoices.id')
            ->where('invoices.is_archived', false)
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled')
            ->whereBetween('invoices.invoice_date', [$startDate, $endDate])
            ->groupBy('item_costs.cost_type')
            ->selectRaw("COALESCE(item_costs.cost_type, 'غير محدد') as cost_type, SUM(item_costs.amount) as amount, SUM(CASE WHEN item_costs.is_internal = 1 THEN item_costs.amount ELSE 0 END) as internal_amount, SUM(CASE WHEN item_costs.is_internal = 0 THEN item_costs.amount ELSE 0 END) as external_amount, COUNT(*) as count")
            ->orderByDesc('amount')
            ->get();

        $cogsItemizedTotal = (float) $cogsByTypeRows->sum('amount');
        $internalCosts = (float) $cogsByTypeRows->sum('internal_amount');
        $externalCosts = (float) $cogsByTypeRows->sum('external_amount');

        $cogsByType = $cogsByTypeRows->map(function ($row) use ($cogsItemizedTotal) {
            $amt = (float) $row->amount;
            return [
                'cost_type' => $row->cost_type,
                'amount' => $amt,
                'internal_amount' => (float) $row->internal_amount,
                'external_amount' => (float) $row->external_amount,
                'count' => (int) $row->count,
                'percentage' => $cogsItemizedTotal > 0 ? round(($amt / $cogsItemizedTotal) * 100, 2) : 0.0,
            ];
        })->values();

        $grossProfit = $revenue - $costOfSales;
        $grossMargin = $revenue > 0 ? round(($grossProfit / $revenue) * 100, 2) : 0.0;

        // المصروفات التشغيلية مفصلة
        $expenseRows = Expense::select(
                DB::raw("COALESCE(expense_types.name, 'غير مصنف') as category"),
                DB::raw('SUM(expenses.amount) as amount'),
                DB::raw('COUNT(*) as count')
            )
            ->leftJoin('expense_types', 'expenses.expense_type_id', '=', 'expense_types.id')
            ->whereBetween('expenses.expense_date', [$startDate, $endDate])
            ->groupBy('expense_types.name')
            ->orderByDesc('amount')
            ->get();

        $operatingExpenses = (float) $expenseRows->sum('amount');
        $expensesByCategory = $expenseRows->map(function ($row) use ($operatingExpenses) {
            $amt = (float) $row->amount;
            return [
                'category' => $row->category,
                'amount' => $amt,
                'count' => (int) $row->count,
                'percentage' => $operatingExpenses > 0 ? round(($amt / $operatingExpenses) * 100, 2) : 0.0,
            ];
        })->values();

        $operatingIncome = $grossProfit - $operatingExpenses;
        $netIncome = $operatingIncome;
        $netMargin = $revenue > 0 ? round(($netIncome / $revenue) * 100, 2) : 0.0;

        // المسحوبات الشخصية
        $withdrawalsTotal = (float) Withdrawal::whereBetween('withdrawal_date', [$startDate, $endDate])->sum('amount');
        $withdrawalsCount = (int) Withdrawal::whereBetween('withdrawal_date', [$startDate, $endDate])->count();
        $retainedNetIncome = $netIncome - $withdrawalsTotal;

        // مقارنة بالفترة السابقة
        [$prevStart, $prevEnd] = $this->previousPeriodDates($startDate, $endDate);
        $prevRevenue = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStart, $prevEnd])->sum('total');
        $prevCOGS = (float) Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStart, $prevEnd])->sum('total_cost');
        $prevExpenses = (float) Expense::whereBetween('expense_date', [$prevStart, $prevEnd])->sum('amount');
        $prevNetIncome = $prevRevenue - $prevCOGS - $prevExpenses;

        return response()->json([
            'period' => "{$startDate} - {$endDate}",
            'period_range' => ['start' => $startDate, 'end' => $endDate],
            'revenue' => $revenue,
            'cost_of_sales' => $costOfSales,
            'gross_profit' => $grossProfit,
            'gross_margin' => $grossMargin,
            'operating_expenses' => $operatingExpenses,
            'operating_income' => $operatingIncome,
            'other_income' => 0.0,
            'other_expenses' => 0.0,
            'net_income' => $netIncome,
            'net_margin' => $netMargin,
            'revenue_details' => [
                'gross_sales' => $grossSales,
                'discounts' => $discounts,
                'net_revenue' => $revenue,
                'invoices_count' => $invoicesCount,
                'average_invoice' => $invoicesCount > 0 ? round($revenue / $invoicesCount, 2) : 0.0,
                'collected_amount' => $collectedAmount,
                'uncollected_amount' => $uncollectedAmount,
            ],
            'cogs_details' => [
                'total' => $costOfSales,
                'internal_costs' => $internalCosts,
                'external_costs' => $externalCosts,
                'by_type' => $cogsByType,
            ],
            'expenses_details' => [
                'total' => $operatingExpenses,
                'by_category' => $expensesByCategory,
            ],
            'withdrawals' => [
                'total' => $withdrawalsTotal,
                'count' => $withdrawalsCount,
            ],
            'retained_net_income' => $retainedNetIncome,
            'comparison' => [
                'previous_start' => $prevStart,
                'previous_end' => $prevEnd,
                'previous_revenue' => $prevRevenue,
                'previous_cogs' => $prevCOGS,
                'previous_expenses' => $prevExpenses,
                'previous_net_income' => $prevNetIncome,
                'revenue_change' => $prevRevenue > 0 ? round((($revenue - $prevRevenue) / $prevRevenue) * 100, 2) : 0.0,
                'expenses_change' => $prevExpenses > 0 ? round((($operatingExpenses - $prevExpenses) / $prevExpenses) * 100, 2) : 0.0,
                'profit_change' => $prevNetIncome != 0 ? round((($netIncome - $prevNetIncome) / abs($prevNetIncome)) * 100, 2) : 0.0,
            ],
        ]);
    }

    /**
     * الميزانية العمومية (المركز المالي - Balance Sheet)
     */
    public function balanceSheet(Request $request)
    {
        $date = $request->input('date', Carbon::now()->format('Y-m-d'));

        // الأصول المتداولة: النقدية (درج + خزينة + بنك)
        $cashBalance = CashBalance::getBalance();
        $drawer = (float) ($cashBalance->drawer_balance ?? 0);
        $vault = (float) ($cashBalance->vault_balance ?? 0);
        $bank = (float) ($cashBalance->bank_balance ?? 0);
        $cashOnHand = $drawer + $vault;
        $totalCash = $cashOnHand + $bank;

        // مستحقات العملاء من الفواتير + الديون الأخرى
        $customerReceivables = (float) Invoice::where('status', '!=', 'cancelled')
            ->sum('remaining_amount');
        $otherReceivables = (float) Debt::where('is_paid', false)
            ->sum('remaining_amount');
        $totalReceivables = $customerReceivables + $otherReceivables;

        // العُهد المفتوحة
        $openCustodies = (float) Custody::where('status', 'open')
            ->selectRaw('COALESCE(SUM(amount - spent_amount - returned_amount), 0) as total')
            ->value('total');

        // قيمة المخزون النشط
        $inventoryValue = (float) (InventoryItem::where('is_active', true)
            ->selectRaw('SUM(current_quantity * COALESCE(unit_cost, 0)) as total')
            ->value('total') ?? 0);

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $currentAssetsWithoutInventory = $totalCash + $totalReceivables + $openCustodies;
        $currentAssets = $currentAssetsWithoutInventory + ($canViewCosts ? $inventoryValue : 0);
        $fixedAssets = 0.0;
        $totalAssets = $currentAssets + $fixedAssets;

        // المطلوبات / الالتزامات (مستحقات الموردين النشطين)
        $payables = (float) Supplier::where('is_active', true)->sum('total_debt');
        $totalLiabilities = $canViewCosts ? $payables : 0.0;

        // حقوق الملكية
        $equity = $totalAssets - $totalLiabilities;

        $response = [
            'date' => $date,
            'assets' => [
                'current' => [
                    'drawer' => $drawer,
                    'vault' => $vault,
                    'cash_on_hand' => $cashOnHand,
                    'bank' => $bank,
                    'cash' => $totalCash,
                    'customer_receivables' => $customerReceivables,
                    'other_receivables' => $otherReceivables,
                    'receivables' => $totalReceivables,
                    'open_custodies' => $openCustodies,
                    'total' => $currentAssets,
                ],
                'fixed' => [
                    'equipment' => 0.0,
                    'other' => 0.0,
                    'total' => $fixedAssets,
                ],
                'total' => $totalAssets,
            ],
            'liabilities' => [
                'current' => [
                    'debts' => 0.0,
                    'total' => $totalLiabilities,
                ],
                'total' => $totalLiabilities,
            ],
            'balance_check' => round($totalAssets, 2) === round($totalLiabilities + $equity, 2),
        ];

        if ($canViewCosts) {
            $response['assets']['current']['inventory'] = $inventoryValue;
            $response['liabilities']['current']['payables'] = $payables;
            $response['equity'] = [
                'capital' => 0.0,
                'retained_earnings' => $equity,
                'total' => $equity,
            ];
        }

        return response()->json($response);
    }

    /**
     * اتجاه الأرباح على مدى فترة زمنية
     */
    public function profitTrend(Request $request)
    {
        return $this->revenueByPeriod($request);
    }

    /**
     * مؤشرات الأداء المالي والذمم والتحصيل التفصيلية (KPIs)
     */
    public function kpis(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $rangeStart = $startDate . ' 00:00:00';
        $rangeEnd = $endDate . ' 23:59:59';

        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $invoiceQuery = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate]);

        $totalRevenue = (float) (clone $invoiceQuery)->sum('total');
        $totalPaid = (float) (clone $invoiceQuery)->sum('paid_amount');
        $invoiceCount = (int) (clone $invoiceQuery)->count();
        $totalCOGS = (float) (clone $invoiceQuery)->sum('total_cost');
        $totalExpenses = (float) Expense::whereBetween('expense_date', [$startDate, $endDate])->sum('amount');

        $grossProfit = $totalRevenue - $totalCOGS;
        $netProfit = $grossProfit - $totalExpenses;

        // النسب المالية والسيولة
        $cashBalance = CashBalance::getBalance();
        $totalCash = (float) $cashBalance->cash_balance + (float) $cashBalance->bank_balance;
        $customerReceivables = (float) Invoice::where('status', '!=', 'cancelled')->sum('remaining_amount');
        $otherDebts = (float) Debt::where('is_paid', false)->sum('remaining_amount');
        $inventoryValue = (float) (InventoryItem::where('is_active', true)
            ->selectRaw('SUM(current_quantity * COALESCE(unit_cost, 0)) as total')
            ->value('total') ?? 0);
        $payables = (float) Supplier::where('is_active', true)->sum('total_debt');

        $totalAssets = $totalCash + $customerReceivables + $otherDebts + ($canViewCosts ? $inventoryValue : 0);
        $currentRatio = $payables > 0 ? round($totalAssets / $payables, 2) : 0.0;
        $quickRatio = $payables > 0 ? round(($totalCash + $customerReceivables + $otherDebts) / $payables, 2) : 0.0;

        // تفصيل التحصيل حسب وسيلة الدفع خلال الفترة
        $collectionsByMethod = InvoicePayment::whereHas('invoice', function ($q) {
                $q->where('status', '!=', 'cancelled');
            })
            ->whereBetween(DB::raw('COALESCE(payment_date, created_at)'), [$rangeStart, $rangeEnd])
            ->selectRaw("COALESCE(payment_method, 'drawer') as method, SUM(amount) as amount, COUNT(*) as count")
            ->groupBy('method')
            ->get()
            ->map(function ($row) {
                $method = $row->method === 'cash' ? 'drawer' : $row->method;
                return [
                    'method' => $method,
                    'label' => $this->paymentMethodLabel($method),
                    'amount' => (float) $row->amount,
                    'count' => (int) $row->count,
                ];
            })
            ->groupBy('method')
            ->map(function ($group) {
                $first = $group->first();
                return [
                    'method' => $first['method'],
                    'label' => $first['label'],
                    'amount' => (float) $group->sum('amount'),
                    'count' => (int) $group->sum('count'),
                ];
            })
            ->values();

        // تفصيل المصروفات حسب وسيلة الدفع
        $expensesByMethod = Expense::whereBetween('expense_date', [$startDate, $endDate])
            ->selectRaw("COALESCE(payment_method, 'drawer') as method, SUM(amount) as amount, COUNT(*) as count")
            ->groupBy('method')
            ->get()
            ->map(function ($row) {
                $method = $row->method === 'cash' ? 'drawer' : $row->method;
                return [
                    'method' => $method,
                    'label' => $this->paymentMethodLabel($method),
                    'amount' => (float) $row->amount,
                    'count' => (int) $row->count,
                ];
            })
            ->groupBy('method')
            ->map(function ($group) {
                $first = $group->first();
                return [
                    'method' => $first['method'],
                    'label' => $first['label'],
                    'amount' => (float) $group->sum('amount'),
                    'count' => (int) $group->sum('count'),
                ];
            })
            ->values();

        // أكبر الفواتير غير المسددة (مستحقات العملاء)
        $topUnpaidInvoices = Invoice::with('customer:id,name,phone')
            ->where('status', '!=', 'cancelled')
            ->where('remaining_amount', '>', 0)
            ->orderByDesc('remaining_amount')
            ->limit(15)
            ->get(['id', 'invoice_number', 'customer_id', 'invoice_date', 'total', 'paid_amount', 'remaining_amount', 'status'])
            ->map(fn($inv) => [
                'id' => $inv->id,
                'invoice_number' => $inv->invoice_number,
                'customer_name' => $inv->customer->name ?? 'عميل غير محدد',
                'invoice_date' => $inv->invoice_date?->format('Y-m-d'),
                'total' => (float) $inv->total,
                'paid_amount' => (float) $inv->paid_amount,
                'remaining_amount' => (float) $inv->remaining_amount,
                'status' => $inv->status,
            ]);

        // المسحوبات الشخصية في الفترة
        $withdrawalsList = Withdrawal::whereBetween('withdrawal_date', [$startDate, $endDate])
            ->orderByDesc('withdrawal_date')
            ->limit(20)
            ->get(['id', 'withdrawn_by', 'amount', 'payment_method', 'withdrawal_date', 'notes'])
            ->map(fn($w) => [
                'id' => $w->id,
                'withdrawn_by' => $w->withdrawn_by,
                'amount' => (float) $w->amount,
                'payment_method' => $this->paymentMethodLabel($w->payment_method),
                'withdrawal_date' => $w->withdrawal_date?->format('Y-m-d'),
                'notes' => $w->notes,
            ]);

        // ملخص العُهد
        $custodiesSummary = [
            'open_count' => Custody::where('status', 'open')->count(),
            'open_amount' => (float) Custody::where('status', 'open')->sum('amount'),
            'settled_in_period_count' => Custody::where('status', 'settled')
                ->whereBetween('settled_at', [$rangeStart, $rangeEnd])->count(),
            'settled_in_period_spent' => (float) Custody::where('status', 'settled')
                ->whereBetween('settled_at', [$rangeStart, $rangeEnd])->sum('spent_amount'),
        ];

        $response = [
            'collection_rate' => $totalRevenue > 0 ? round(($totalPaid / $totalRevenue) * 100, 2) : 0.0,
            'average_invoice_value' => $invoiceCount > 0 ? round($totalRevenue / $invoiceCount, 2) : 0.0,
            'current_ratio' => $currentRatio,
            'quick_ratio' => $quickRatio,
            'collections_by_method' => $collectionsByMethod,
            'top_unpaid_invoices' => $topUnpaidInvoices,
            'custodies_summary' => $custodiesSummary,
        ];

        if ($canViewCosts) {
            $response['gross_profit_margin'] = $totalRevenue > 0 ? round(($grossProfit / $totalRevenue) * 100, 2) : 0.0;
            $response['net_profit_margin'] = $totalRevenue > 0 ? round(($netProfit / $totalRevenue) * 100, 2) : 0.0;
            $response['operating_expense_ratio'] = $totalRevenue > 0 ? round(($totalExpenses / $totalRevenue) * 100, 2) : 0.0;
            $response['cogs_ratio'] = $totalRevenue > 0 ? round(($totalCOGS / $totalRevenue) * 100, 2) : 0.0;
            $response['expenses_by_method'] = $expensesByMethod;
            $response['withdrawals_list'] = $withdrawalsList;
            $response['top_supplier_debts'] = Supplier::where('is_active', true)
                ->where('total_debt', '>', 0)
                ->orderByDesc('total_debt')
                ->limit(15)
                ->get(['id', 'name', 'type', 'phone', 'total_debt'])
                ->map(fn($s) => [
                    'id' => $s->id,
                    'name' => $s->name,
                    'type' => $s->type,
                    'phone' => $s->phone,
                    'total_debt' => (float) $s->total_debt,
                ]);
        }

        return response()->json($response);
    }

    /**
     * تقرير ربحية الفواتير التفصيلي (كل فاتورة وتكاليفها وصافي ربحها ونسبتها)
     */
    public function invoicesProfitability(Request $request)
    {
        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            return response()->json(['message' => 'غير مصرح لك بعرض تكاليف وأرباح الفواتير'], 403);
        }

        $allTime = $request->boolean('all_time', false);
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $search = trim((string) $request->input('search', ''));
        $status = $request->input('status', 'all');
        $paymentStatus = $request->input('payment_status', 'all');
        $profitStatus = $request->input('profit_status', 'all');
        $customerId = $request->input('customer_id');
        $includeArchived = $request->boolean('include_archived', false);
        $sortBy = $request->input('sort_by', 'invoice_date');
        $sortDir = strtolower((string) $request->input('sort_dir', 'desc')) === 'asc' ? 'asc' : 'desc';
        $groupBy = $request->input('group_by', 'auto'); // auto, daily, weekly, monthly

        $excludedRaw = $request->input('excluded_ids', []);
        if (is_string($excludedRaw)) {
            $excludedIds = array_values(array_filter(array_map('intval', explode(',', $excludedRaw))));
        } elseif (is_array($excludedRaw)) {
            $excludedIds = array_values(array_filter(array_map('intval', $excludedRaw)));
        } else {
            $excludedIds = [];
        }

        $effectiveGroup = $groupBy;
        if ($effectiveGroup === 'auto') {
            if ($allTime) {
                $effectiveGroup = 'monthly';
            } else {
                $daysSpan = Carbon::parse($startDate)->diffInDays(Carbon::parse($endDate)) + 1;
                $effectiveGroup = $daysSpan <= 45 ? 'daily' : ($daysSpan <= 120 ? 'weekly' : 'monthly');
            }
        }

        $query = $includeArchived ? Invoice::withArchived() : Invoice::query();
        $query->with(['customer:id,name,phone', 'items.costs.supplier:id,name'])
            ->where('status', '!=', 'cancelled');

        if (!$allTime && $startDate && $endDate) {
            $query->whereBetween('invoice_date', [$startDate, $endDate]);
        }

        if ($status && $status !== 'all') {
            $query->where('status', $status);
        }

        if ($customerId) {
            $query->where('customer_id', $customerId);
        }

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('invoice_number', 'like', "%{$search}%")
                  ->orWhereHas('customer', function ($cq) use ($search) {
                      $cq->where('name', 'like', "%{$search}%")
                         ->orWhere('phone', 'like', "%{$search}%");
                  });
            });
        }

        if ($paymentStatus === 'paid') {
            $query->where('remaining_amount', '<=', 0)->where('total', '>', 0);
        } elseif ($paymentStatus === 'partial') {
            $query->where('paid_amount', '>', 0)->where('remaining_amount', '>', 0);
        } elseif ($paymentStatus === 'unpaid') {
            $query->where('paid_amount', '<=', 0)->where('remaining_amount', '>', 0);
        }

        $invoices = $query->orderByDesc('invoice_date')->orderByDesc('id')->get();

        // تحويل كل فاتورة إلى سجل ربحي مفصل
        $mapped = $invoices->map(function ($inv) use ($effectiveGroup) {
            $total = (float) $inv->total;
            $subtotal = (float) $inv->subtotal;
            $discount = (float) $inv->discount;
            $cost = (float) $inv->total_cost;
            $profit = $total - $cost;
            $margin = $total > 0 ? round(($profit / $total) * 100, 2) : 0.0;
            $paid = (float) $inv->paid_amount;
            $remaining = (float) $inv->remaining_amount;

            $internalCost = 0.0;
            $externalCost = 0.0;

            $itemsBreakdown = $inv->items->map(function ($item) use (&$internalCost, &$externalCost) {
                $itemTotal = (float) $item->total_price;
                $itemCost = (float) $item->total_cost;
                $itemProfit = $itemTotal - $itemCost;
                $itemMargin = $itemTotal > 0 ? round(($itemProfit / $itemTotal) * 100, 2) : 0.0;

                $costs = $item->costs->map(function ($c) use (&$internalCost, &$externalCost) {
                    $amt = (float) $c->amount;
                    if ($c->is_internal) {
                        $internalCost += $amt;
                    } else {
                        $externalCost += $amt;
                    }
                    return [
                        'id' => $c->id,
                        'cost_type' => $c->cost_type ?: 'تكلفة',
                        'amount' => $amt,
                        'is_internal' => (bool) $c->is_internal,
                        'supplier_name' => $c->supplier?->name,
                        'is_paid' => (bool) $c->is_paid,
                        'notes' => $c->notes,
                    ];
                })->values();

                return [
                    'id' => $item->id,
                    'product_name' => $item->product_name,
                    'quantity' => (float) $item->quantity,
                    'unit_price' => (float) $item->unit_price,
                    'total_price' => $itemTotal,
                    'total_cost' => $itemCost,
                    'profit' => $itemProfit,
                    'profit_margin' => $itemMargin,
                    'costs' => $costs,
                ];
            })->values();

            $payStatus = 'unpaid';
            if ($remaining <= 0 && $total > 0) {
                $payStatus = 'paid';
            } elseif ($paid > 0 && $remaining > 0) {
                $payStatus = 'partial';
            }

            $invoiceDate = $inv->invoice_date?->format('Y-m-d');
            $periodKey = null;
            if ($invoiceDate) {
                $dt = Carbon::parse($invoiceDate);
                $periodKey = match ($effectiveGroup) {
                    'daily' => $dt->format('Y-m-d'),
                    'weekly' => $dt->startOfWeek()->format('Y-m-d'),
                    'yearly' => $dt->format('Y'),
                    default => $dt->format('Y-m'),
                };
            }

            return [
                'id' => $inv->id,
                'invoice_number' => $inv->invoice_number,
                'invoice_date' => $invoiceDate,
                'period_key' => $periodKey,
                'customer_id' => $inv->customer_id,
                'customer_name' => $inv->customer?->name ?? 'عميل نقدي',
                'customer_phone' => $inv->customer?->phone ?? '',
                'status' => $inv->status,
                'is_archived' => (bool) $inv->is_archived,
                'subtotal' => $subtotal,
                'discount' => $discount,
                'total' => $total,
                'total_cost' => $cost,
                'internal_cost' => round($internalCost, 2),
                'external_cost' => round($externalCost, 2),
                'profit' => round($profit, 2),
                'profit_margin' => $margin,
                'paid_amount' => $paid,
                'remaining_amount' => $remaining,
                'payment_status' => $payStatus,
                'items_count' => $itemsBreakdown->count(),
                'items_breakdown' => $itemsBreakdown,
            ];
        });

        // فلترة حسب حالة الربحية
        if ($profitStatus === 'profitable') {
            $mapped = $mapped->filter(fn($r) => $r['profit'] > 0 && $r['total_cost'] > 0);
        } elseif ($profitStatus === 'loss') {
            $mapped = $mapped->filter(fn($r) => $r['profit'] <= 0 && $r['total_cost'] > 0);
        } elseif ($profitStatus === 'zero_cost') {
            $mapped = $mapped->filter(fn($r) => $r['total_cost'] <= 0);
        } elseif ($profitStatus === 'high_margin') {
            $mapped = $mapped->filter(fn($r) => $r['total_cost'] > 0 && $r['profit_margin'] >= 30);
        } elseif ($profitStatus === 'low_margin') {
            $mapped = $mapped->filter(fn($r) => $r['total_cost'] > 0 && $r['profit'] > 0 && $r['profit_margin'] < 20);
        }

        if (!empty($excludedIds)) {
            $mapped = $mapped->reject(fn($r) => in_array((int) $r['id'], $excludedIds, true));
        }

        // الترتيب
        $allowedSorts = ['invoice_date', 'total', 'total_cost', 'profit', 'profit_margin', 'remaining_amount'];
        $sortKey = in_array($sortBy, $allowedSorts, true) ? $sortBy : 'invoice_date';
        $sorted = ($sortDir === 'asc'
            ? $mapped->sortBy($sortKey)
            : $mapped->sortByDesc($sortKey)
        )->values();

        // حساب الإحصائيات الشاملة للفواتير المصفّاة
        $totalInvoices = $sorted->count();
        $totalRevenue = round((float) $sorted->sum('total'), 2);
        $totalSubtotal = round((float) $sorted->sum('subtotal'), 2);
        $totalDiscounts = round((float) $sorted->sum('discount'), 2);
        $totalCosts = round((float) $sorted->sum('total_cost'), 2);
        $totalInternalCosts = round((float) $sorted->sum('internal_cost'), 2);
        $totalExternalCosts = round((float) $sorted->sum('external_cost'), 2);
        $totalProfit = round((float) $sorted->sum('profit'), 2);
        $totalPaid = round((float) $sorted->sum('paid_amount'), 2);
        $totalRemaining = round((float) $sorted->sum('remaining_amount'), 2);

        $overallMargin = $totalRevenue > 0 ? round(($totalProfit / $totalRevenue) * 100, 2) : 0.0;
        $avgProfitPerInvoice = $totalInvoices > 0 ? round($totalProfit / $totalInvoices, 2) : 0.0;
        $avgInvoiceValue = $totalInvoices > 0 ? round($totalRevenue / $totalInvoices, 2) : 0.0;

        $withCost = $sorted->filter(fn($r) => $r['total_cost'] > 0);
        $withCostCount = $withCost->count();
        $costCoverageRate = $totalInvoices > 0 ? round(($withCostCount / $totalInvoices) * 100, 2) : 0.0;
        $withCostRevenue = (float) $withCost->sum('total');
        $withCostProfit = (float) $withCost->sum('profit');
        $withCostMargin = $withCostRevenue > 0 ? round(($withCostProfit / $withCostRevenue) * 100, 2) : 0.0;

        $profitableCount = $sorted->filter(fn($r) => $r['profit'] > 0)->count();
        $lossCount = $sorted->filter(fn($r) => $r['profit'] < 0)->count();
        $zeroCostCount = $sorted->filter(fn($r) => $r['total_cost'] <= 0)->count();
        $highMarginCount = $withCost->filter(fn($r) => $r['profit_margin'] >= 30)->count();
        $lowMarginCount = $withCost->filter(fn($r) => $r['profit'] >= 0 && $r['profit_margin'] < 20)->count();

        $highestProfitInv = $sorted->sortByDesc('profit')->first();
        $highestMarginInv = $withCost->filter(fn($r) => $r['total'] > 0)->sortByDesc('profit_margin')->first();
        $lowestProfitInv = $withCost->sortBy('profit')->first();

        $pickHighlight = fn(?array $inv) => $inv ? [
            'id' => $inv['id'],
            'invoice_number' => $inv['invoice_number'],
            'customer_name' => $inv['customer_name'],
            'invoice_date' => $inv['invoice_date'],
            'total' => $inv['total'],
            'total_cost' => $inv['total_cost'],
            'profit' => $inv['profit'],
            'profit_margin' => $inv['profit_margin'],
        ] : null;

        // تجميع زمني للرسم البياني (يومي / أسبوعي / شهري)
        $periodBreakdown = $sorted
            ->filter(fn($r) => !empty($r['period_key']))
            ->groupBy('period_key')
            ->map(function ($group, $periodKey) {
                $rev = round((float) $group->sum('total'), 2);
                $cost = round((float) $group->sum('total_cost'), 2);
                $prof = round((float) $group->sum('profit'), 2);
                return [
                    'period' => (string) $periodKey,
                    'invoices_count' => $group->count(),
                    'revenue' => $rev,
                    'cost' => $cost,
                    'profit' => $prof,
                    'margin' => $rev > 0 ? round(($prof / $rev) * 100, 2) : 0.0,
                ];
            })
            ->sortBy('period')
            ->values();

        return response()->json([
            'filters' => [
                'all_time' => $allTime,
                'start_date' => $allTime ? null : $startDate,
                'end_date' => $allTime ? null : $endDate,
                'group_by' => $effectiveGroup,
            ],
            'stats' => [
                'total_invoices' => $totalInvoices,
                'total_revenue' => $totalRevenue,
                'total_subtotal' => $totalSubtotal,
                'total_discounts' => $totalDiscounts,
                'total_costs' => $totalCosts,
                'total_internal_costs' => $totalInternalCosts,
                'total_external_costs' => $totalExternalCosts,
                'total_profit' => $totalProfit,
                'overall_profit_margin' => $overallMargin,
                'with_cost_margin' => $withCostMargin,
                'with_cost_count' => $withCostCount,
                'cost_coverage_rate' => $costCoverageRate,
                'average_profit_per_invoice' => $avgProfitPerInvoice,
                'average_invoice_value' => $avgInvoiceValue,
                'total_paid' => $totalPaid,
                'total_remaining' => $totalRemaining,
                'profitable_count' => $profitableCount,
                'loss_count' => $lossCount,
                'zero_cost_count' => $zeroCostCount,
                'high_margin_count' => $highMarginCount,
                'low_margin_count' => $lowMarginCount,
                'highest_profit_invoice' => $pickHighlight($highestProfitInv),
                'highest_margin_invoice' => $pickHighlight($highestMarginInv),
                'lowest_profit_invoice' => $pickHighlight($lowestProfitInv),
            ],
            'period_breakdown' => $periodBreakdown,
            'invoices' => $sorted,
        ]);
    }

    /**
     * تصدير التقرير بصيغة CSV متوافقة مع Excel
     */
    public function export(Request $request, string $type, ?string $format = null)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $rows = [];
        if ($type === 'profit-loss' || $type === 'income-statement') {
            $statement = $this->incomeStatement($request)->getData(true);
            $headers = ['البند', 'المبلغ'];
            $revDetails = $statement['revenue_details'] ?? [];
            $rows[] = ['إجمالي المبيعات (قبل الخصم)', $revDetails['gross_sales'] ?? ($statement['revenue'] ?? 0)];
            $rows[] = ['الخصومات', $revDetails['discounts'] ?? 0];
            $rows[] = ['صافي الإيرادات', $statement['revenue'] ?? 0];
            $rows[] = ['المحصّل من الفواتير', $revDetails['collected_amount'] ?? 0];
            $rows[] = ['المتبقي على العملاء', $revDetails['uncollected_amount'] ?? 0];

            if ($canViewCosts) {
                $rows[] = ['تكلفة المبيعات والإنتاج (COGS)', $statement['cost_of_sales'] ?? 0];
                $rows[] = ['إجمالي الربح (Gross Profit)', $statement['gross_profit'] ?? 0];
                $rows[] = ['--- المصروفات التشغيلية حسب الفئة ---', ''];
                foreach (($statement['expenses_details']['by_category'] ?? []) as $exp) {
                    $rows[] = [$exp['category'], $exp['amount']];
                }
                $rows[] = ['إجمالي المصروفات التشغيلية', $statement['operating_expenses'] ?? 0];
                $rows[] = ['صافي الربح التشغيلي (Net Income)', $statement['net_income'] ?? 0];
                $rows[] = ['المسحوبات الشخصية', $statement['withdrawals']['total'] ?? 0];
                $rows[] = ['صافي الربح بعد المسحوبات', $statement['retained_net_income'] ?? 0];
            }
        } elseif ($type === 'balance-sheet') {
            $bs = $this->balanceSheet($request)->getData(true);
            $headers = ['القسم', 'البند', 'المبلغ'];
            $cur = $bs['assets']['current'] ?? [];
            $rows[] = ['الأصول المتداولة', 'درج المكتب', $cur['drawer'] ?? 0];
            $rows[] = ['الأصول المتداولة', 'الخزينة الرئيسية', $cur['vault'] ?? 0];
            $rows[] = ['الأصول المتداولة', 'حساب البنك', $cur['bank'] ?? 0];
            $rows[] = ['الأصول المتداولة', 'مستحقات العملاء (الفواتير)', $cur['customer_receivables'] ?? 0];
            $rows[] = ['الأصول المتداولة', 'ديون أخرى', $cur['other_receivables'] ?? 0];
            $rows[] = ['الأصول المتداولة', 'العُهد المفتوحة', $cur['open_custodies'] ?? 0];
            if ($canViewCosts) {
                $rows[] = ['الأصول المتداولة', 'قيمة المخزون', $cur['inventory'] ?? 0];
            }
            $rows[] = ['الأصول', 'إجمالي الأصول', $bs['assets']['total'] ?? 0];
            if ($canViewCosts) {
                $rows[] = ['الالتزامات', 'مستحقات الموردين', $bs['liabilities']['current']['payables'] ?? 0];
                $rows[] = ['الالتزامات', 'إجمالي الالتزامات', $bs['liabilities']['total'] ?? 0];
                $rows[] = ['حقوق الملكية', 'صافي حقوق الملكية', $bs['equity']['total'] ?? 0];
            }
        } elseif ($type === 'invoices-profitability') {
            $profRes = $this->invoicesProfitability($request);
            if ($profRes->getStatusCode() !== 200) {
                return $profRes;
            }
            $data = $profRes->getData(true);
            $headers = [
                'رقم الفاتورة',
                'التاريخ',
                'العميل',
                'الحالة',
                'الإجمالي قبل الخصم',
                'الخصم',
                'الإجمالي الكلي',
                'التكاليف الداخلية',
                'التكاليف الخارجية',
                'إجمالي التكاليف',
                'صافي الربح',
                'نسبة الربح %',
                'المدفوع',
                'المتبقي',
            ];
            foreach (($data['invoices'] ?? []) as $inv) {
                $rows[] = [
                    $inv['invoice_number'],
                    $inv['invoice_date'],
                    $inv['customer_name'],
                    $inv['status'],
                    $inv['subtotal'],
                    $inv['discount'],
                    $inv['total'],
                    $inv['internal_cost'],
                    $inv['external_cost'],
                    $inv['total_cost'],
                    $inv['profit'],
                    $inv['profit_margin'],
                    $inv['paid_amount'],
                    $inv['remaining_amount'],
                ];
            }
        } else {
            $headers = ['الفترة', 'الإيرادات', 'المحصّل', 'عدد الفواتير', 'تكلفة المبيعات', 'إجمالي الربح', 'المصروفات', 'صافي الربح'];
            $periodData = $this->revenueByPeriod($request)->getData(true);
            foreach ($periodData as $item) {
                $rows[] = [
                    $item['period'],
                    $item['revenue'] ?? 0,
                    $item['collected'] ?? 0,
                    $item['invoice_count'] ?? 0,
                    $canViewCosts ? ($item['cogs'] ?? 0) : 0,
                    $canViewCosts ? ($item['gross_profit'] ?? 0) : 0,
                    $canViewCosts ? ($item['expenses'] ?? 0) : 0,
                    $canViewCosts ? ($item['net_profit'] ?? ($item['profit'] ?? 0)) : 0,
                ];
            }
        }

        return $this->csvResponse("financial-{$type}-{$startDate}-to-{$endDate}", $headers, $rows);
    }

    private function paymentMethodLabel(?string $method): string
    {
        return match ($method) {
            'drawer', 'cash' => 'درج المكتب',
            'vault' => 'الخزينة الرئيسية',
            'bank' => 'حساب البنك',
            default => $method ?: 'غير محدد',
        };
    }
}
