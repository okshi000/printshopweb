<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\CashMovement;
use App\Models\CashBalance;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Carbon\Carbon;

/**
 * تقارير التدفق النقدي
 * 
 * يتضمن: ملخص التدفق، الاتجاهات، حسب الفئة، الأرصدة
 */
class CashflowReportController extends Controller
{
    use ReportHelperTrait;

    private function formatCategoryLabel(?string $refType, string $movementType): string
    {
        return match ($refType) {
            'invoice_payment' => 'دفعات الفواتير',
            'debt_repayment' => 'تحصيل ديون',
            'expense' => 'مصروفات',
            'withdrawal' => 'مسحوبات',
            'custody', 'custody_disbursement' => 'عُهد',
            'custody_return' => 'مرتجع عُهدة',
            'supplier_payment' => 'دفعات موردين',
            'initial' => 'رصيد افتتاحي',
            'adjustment' => 'تسوية رصيد',
            null, '' => match ($movementType) {
                'income', 'initial' => 'إيداع نقدي',
                'expense' => 'مصروفات',
                'withdrawal' => 'مسحوبات',
                'transfer' => 'تحويل داخلي',
                default => 'أخرى',
            },
            default => $refType,
        };
    }

    /**
     * ملخص التدفق النقدي
     */
    public function summary(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $rangeStart = $startDate . ' 00:00:00';
        $rangeEnd = $endDate . ' 23:59:59';

        // إجمالي الإيداعات
        $totalInflows = (float) CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->sum('amount');

        // إجمالي المسحوبات
        $totalOutflows = (float) CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->sum('amount');

        // صافي التدفق
        $netCashFlow = $totalInflows - $totalOutflows;

        // الرصيد الحالي الفعلي والحساب العكسي للرصيد الختامي والافتتاحي للفترة
        $cashBalanceRecord = CashBalance::getBalance();
        $currentBalance = (float) $cashBalanceRecord->cash_balance + (float) $cashBalanceRecord->bank_balance;

        $afterInflows = (float) CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->where('movement_date', '>', $rangeEnd)
            ->sum('amount');
        $afterOutflows = (float) CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->where('movement_date', '>', $rangeEnd)
            ->sum('amount');

        $closingBalance = $currentBalance - ($afterInflows - $afterOutflows);
        $openingBalance = $closingBalance - $netCashFlow;

        // عدد الحركات
        $inflowCount = CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->count();

        $outflowCount = CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->count();

        return response()->json([
            'opening_balance' => round($openingBalance, 2),
            'total_inflows' => round($totalInflows, 2),
            'total_outflows' => round($totalOutflows, 2),
            'net_cash_flow' => round($netCashFlow, 2),
            'closing_balance' => round($closingBalance, 2),
            'inflow_count' => $inflowCount,
            'outflow_count' => $outflowCount,
            'period' => [
                'start' => $startDate,
                'end' => $endDate
            ]
        ]);
    }

    /**
     * اتجاه التدفق النقدي
     */
    public function trend(Request $request)
    {
        $period = $request->input('period', 'monthly');
        $startDate = $request->input('start_date', Carbon::now()->subMonths(6)->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $rangeStart = $startDate . ' 00:00:00';
        $rangeEnd = $endDate . ' 23:59:59';

        $data = CashMovement::selectRaw(
            $this->dateFormatExpr('movement_date', $period) . " as period,\n" .
            "SUM(CASE WHEN movement_type IN ('income', 'initial') THEN amount ELSE 0 END) as inflows,\n" .
            "SUM(CASE WHEN movement_type IN ('expense', 'withdrawal') THEN amount ELSE 0 END) as outflows,\n" .
            "COUNT(CASE WHEN movement_type IN ('income', 'initial') THEN 1 END) as inflow_count,\n" .
            "COUNT(CASE WHEN movement_type IN ('expense', 'withdrawal') THEN 1 END) as outflow_count"
            )
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        // حساب الرصيد الافتتاحي قبل بداية الفترة
        $cashBalanceRecord = CashBalance::getBalance();
        $currentBalance = (float) $cashBalanceRecord->cash_balance + (float) $cashBalanceRecord->bank_balance;
        $fromStartInflows = (float) CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->where('movement_date', '>=', $rangeStart)
            ->sum('amount');
        $fromStartOutflows = (float) CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->where('movement_date', '>=', $rangeStart)
            ->sum('amount');
        $balance = $currentBalance - ($fromStartInflows - $fromStartOutflows);

        $result = $data->map(function ($item) use (&$balance) {
            $inflows = (float) $item->inflows;
            $outflows = (float) $item->outflows;
            $netFlow = $inflows - $outflows;
            $balance += $netFlow;

            return [
                'period' => $item->period,
                'date' => $item->period,
                'inflows' => $inflows,
                'outflows' => $outflows,
                'net_flow' => $netFlow,
                'balance' => round($balance, 2),
                'inflow_count' => (int) $item->inflow_count,
                'outflow_count' => (int) $item->outflow_count
            ];
        });

        return response()->json($result);
    }

    /**
     * التدفق النقدي حسب الفئة
     */
    public function byCategory(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $rangeStart = $startDate . ' 00:00:00';
        $rangeEnd = $endDate . ' 23:59:59';

        // الإيداعات حسب المصدر
        $inflows = CashMovement::select(
                'reference_type as category',
                DB::raw('SUM(amount) as amount'),
                DB::raw('COUNT(*) as transaction_count')
            )
            ->whereIn('movement_type', ['income', 'initial'])
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->groupBy('reference_type')
            ->orderByDesc('amount')
            ->get()
            ->map(function ($item) {
                return [
                    'category' => $this->formatCategoryLabel($item->category, 'income'),
                    'amount' => (float) $item->amount,
                    'transaction_count' => (int) $item->transaction_count,
                    'type' => 'inflow',
                ];
            });

        // المسحوبات حسب الفئة
        $outflows = CashMovement::select(
                'reference_type as category',
                DB::raw('SUM(amount) as amount'),
                DB::raw('COUNT(*) as transaction_count')
            )
            ->whereIn('movement_type', ['expense', 'withdrawal'])
            ->whereBetween('movement_date', [$rangeStart, $rangeEnd])
            ->groupBy('reference_type')
            ->orderByDesc('amount')
            ->get()
            ->map(function ($item) {
                return [
                    'category' => $this->formatCategoryLabel($item->category, 'expense'),
                    'amount' => (float) $item->amount,
                    'transaction_count' => (int) $item->transaction_count,
                    'type' => 'outflow',
                ];
            });

        // حساب النسب المئوية
        $totalInflows = $inflows->sum('amount');
        $totalOutflows = $outflows->sum('amount');

        $inflows = $inflows->map(function ($item) use ($totalInflows) {
            $item['percentage'] = $totalInflows > 0 ? round(($item['amount'] / $totalInflows) * 100, 2) : 0;
            return $item;
        });

        $outflows = $outflows->map(function ($item) use ($totalOutflows) {
            $item['percentage'] = $totalOutflows > 0 ? round(($item['amount'] / $totalOutflows) * 100, 2) : 0;
            return $item;
        });

        return response()->json($inflows->merge($outflows)->values());
    }

    /**
     * الحركات النقدية
     */
    public function movements(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $rangeStart = $startDate . ' 00:00:00';
        $rangeEnd = $endDate . ' 23:59:59';
        $type = $request->input('type'); // in, out
        $category = $request->input('category');
        $limit = $request->input('limit', 100);

        $query = CashMovement::select(
            'id',
            'movement_date as created_at',
            'movement_type',
            'reference_type',
            'amount',
            'description',
            'reference_id as reference'
        )
        ->whereBetween('movement_date', [$rangeStart, $rangeEnd]);

        if ($type) {
            if ($type === 'in') {
                $query->whereIn('movement_type', ['income', 'initial']);
            } elseif ($type === 'out') {
                $query->whereIn('movement_type', ['expense', 'withdrawal']);
            } else {
                $query->where('movement_type', $type);
            }
        }

        if ($category) {
            $query->where('reference_type', $category);
        }

        $data = $query->orderBy('movement_date', 'desc')
            ->limit($limit)
            ->get()
            ->map(function ($item) {
                $isInflow = in_array($item->movement_type, ['income', 'initial'], true);
                $normalizedType = $item->movement_type === 'transfer'
                    ? 'transfer'
                    : ($isInflow ? 'inflow' : 'outflow');

                return [
                    'id' => (int) $item->id,
                    'created_at' => $item->created_at,
                    'type' => $normalizedType,
                    'movement_type' => $item->movement_type,
                    'category' => $this->formatCategoryLabel($item->reference_type, $item->movement_type),
                    'amount' => (float) $item->amount,
                    'description' => $item->description,
                    'reference' => $item->reference,
                ];
            });

        return response()->json($data);
    }

    /**
     * أرصدة الخزائن/المصادر
     */
    public function balanceBySource(Request $request)
    {
        $cashBalanceRecord = CashBalance::getBalance();

        $drawerBalance = (float) ($cashBalanceRecord->drawer_balance ?? 0);
        $vaultBalance = (float) ($cashBalanceRecord->vault_balance ?? 0);
        $bankBalance = (float) ($cashBalanceRecord->bank_balance ?? 0);
        $total = $drawerBalance + $vaultBalance + $bankBalance;

        $drawerTransactions = CashMovement::whereIn('source', ['drawer', 'cash'])->count();
        $vaultTransactions = CashMovement::where('source', 'vault')->count();
        $bankTransactions = CashMovement::where('source', 'bank')->count();

        $result = [
            [
                'id' => 1,
                'source_name' => 'درج المكتب',
                'balance' => $drawerBalance,
                'last_updated' => $cashBalanceRecord->updated_at,
                'percentage' => $total > 0 ? round(($drawerBalance / $total) * 100, 2) : 0,
                'transaction_count' => $drawerTransactions
            ],
            [
                'id' => 2,
                'source_name' => 'الخزينة الرئيسية',
                'balance' => $vaultBalance,
                'last_updated' => $cashBalanceRecord->updated_at,
                'percentage' => $total > 0 ? round(($vaultBalance / $total) * 100, 2) : 0,
                'transaction_count' => $vaultTransactions
            ],
            [
                'id' => 3,
                'source_name' => 'حساب البنك',
                'balance' => $bankBalance,
                'last_updated' => $cashBalanceRecord->updated_at,
                'percentage' => $total > 0 ? round(($bankBalance / $total) * 100, 2) : 0,
                'transaction_count' => $bankTransactions
            ]
        ];

        return response()->json($result);
    }

    /**
     * ملخص يومي
     */
    public function dailySummary(Request $request)
    {
        $date = $request->input('date', Carbon::today()->format('Y-m-d'));

        $inflows = CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->whereDate('movement_date', $date)
            ->sum('amount');

        $outflows = CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->whereDate('movement_date', $date)
            ->sum('amount');

        $inflowCount = CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->whereDate('movement_date', $date)
            ->count();

        $outflowCount = CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->whereDate('movement_date', $date)
            ->count();

        $cashBalanceRecord = CashBalance::first();
        $currentBalance = $cashBalanceRecord ? $cashBalanceRecord->cash_balance + $cashBalanceRecord->bank_balance : 0;

        return response()->json([
            'date' => $date,
            'total_inflows' => (float) $inflows,
            'total_outflows' => (float) $outflows,
            'net_flow' => (float) ($inflows - $outflows),
            'inflow_count' => $inflowCount,
            'outflow_count' => $outflowCount,
            'current_balance' => (float) $currentBalance
        ]);
    }

    /**
     * توقعات التدفق النقدي
     */
    public function forecast(Request $request)
    {
        $days = $request->input('days', 30);

        // متوسط التدفق اليومي للشهر الماضي
        $lastMonth = Carbon::now()->subMonth();
        $avgDailyInflow = CashMovement::whereIn('movement_type', ['income', 'initial'])
            ->where('movement_date', '>=', $lastMonth)
            ->avg(DB::raw('amount'));

        $avgDailyOutflow = CashMovement::whereIn('movement_type', ['expense', 'withdrawal'])
            ->where('movement_date', '>=', $lastMonth)
            ->avg(DB::raw('amount'));

        $cashBalanceRecord = CashBalance::first();
        $currentBalance = $cashBalanceRecord ? $cashBalanceRecord->cash_balance + $cashBalanceRecord->bank_balance : 0;
        $avgNetFlow = ($avgDailyInflow ?? 0) - ($avgDailyOutflow ?? 0);

        $forecast = [];
        $balance = $currentBalance;

        for ($i = 1; $i <= $days; $i++) {
            $date = Carbon::now()->addDays($i)->format('Y-m-d');
            $balance += $avgNetFlow;
            
            $forecast[] = [
                'date' => $date,
                'projected_balance' => round($balance, 2),
                'projected_inflow' => round($avgDailyInflow ?? 0, 2),
                'projected_outflow' => round($avgDailyOutflow ?? 0, 2)
            ];
        }

        return response()->json([
            'current_balance' => (float) $currentBalance,
            'average_daily_net_flow' => round($avgNetFlow, 2),
            'forecast' => $forecast
        ]);
    }

    /**
     * تصدير التقرير
     */
    public function export(Request $request, string $type, ?string $format = null)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        if ($type === 'trend') {
            $data = $this->trend($request)->getData(true);
            $headers = ['الفترة', 'الإيداعات', 'المسحوبات', 'صافي التدفق', 'الرصيد'];
            $rows = array_map(fn($r) => [
                $r['period'], $r['inflows'], $r['outflows'], $r['net_flow'], $r['balance'],
            ], $data);
        } else {
            $data = $this->movements($request)->getData(true);
            $headers = ['التاريخ', 'النوع', 'الفئة', 'المبلغ', 'الوصف'];
            $rows = array_map(fn($r) => [
                $r['created_at'], $r['type'], $r['category'], $r['amount'], $r['description'] ?? '',
            ], $data);
        }

        return $this->csvResponse("cashflow-{$type}-{$startDate}-to-{$endDate}", $headers, $rows);
    }
}
