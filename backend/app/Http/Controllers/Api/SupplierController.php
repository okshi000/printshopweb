<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CashBalance;
use App\Models\ItemCost;
use App\Models\Supplier;
use App\Models\SupplierPayment;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SupplierController extends Controller
{
    private function validCostsJoinQuery()
    {
        return DB::table('item_costs')
            ->join('invoice_items', 'item_costs.invoice_item_id', '=', 'invoice_items.id')
            ->join('invoices', 'invoice_items.invoice_id', '=', 'invoices.id')
            ->where('item_costs.is_internal', false)
            ->whereNotNull('item_costs.supplier_id')
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled');
    }

    private function buildFilteredSuppliersQuery(Request $request): Builder
    {
        $query = Supplier::query();

        if ($request->filled('search')) {
            $search = trim((string) $request->search);
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                  ->orWhere('phone', 'like', "%{$search}%")
                  ->orWhere('address', 'like', "%{$search}%")
                  ->orWhere('notes', 'like', "%{$search}%");
            });
        }

        if ($request->filled('type') && $request->type !== 'all') {
            $query->where('type', $request->type);
        }

        if ($request->boolean('active_only')) {
            $query->active();
        } elseif ($request->filled('status') && $request->status !== 'all') {
            if ($request->status === 'active') {
                $query->where('is_active', true);
            } elseif ($request->status === 'inactive') {
                $query->where('is_active', false);
            }
        }

        if ($request->filled('debt_status') && $request->debt_status !== 'all') {
            if ($request->debt_status === 'with_debt') {
                $query->where('total_debt', '>', 0);
            } elseif ($request->debt_status === 'settled') {
                $query->where('total_debt', '<=', 0);
            }
        }

        return $query;
    }

    private function enrichSuppliersWithStats(Collection $suppliers): Collection
    {
        if ($suppliers->isEmpty()) {
            return $suppliers;
        }

        $supplierIds = $suppliers->pluck('id')->all();

        $costStats = $this->validCostsJoinQuery()
            ->whereIn('item_costs.supplier_id', $supplierIds)
            ->groupBy('item_costs.supplier_id')
            ->selectRaw("
                item_costs.supplier_id,
                COALESCE(SUM(item_costs.amount), 0) as total_costs,
                COUNT(item_costs.id) as costs_count,
                COUNT(DISTINCT invoices.id) as invoices_count,
                COUNT(DISTINCT invoices.customer_id) as customers_count,
                MAX(invoices.invoice_date) as last_cost_date,
                COALESCE(SUM(CASE WHEN invoices.is_archived = 0 THEN item_costs.amount ELSE 0 END), 0) as active_costs,
                COALESCE(SUM(CASE WHEN invoices.is_archived = 1 THEN item_costs.amount ELSE 0 END), 0) as archived_costs,
                COALESCE(SUM(CASE WHEN invoices.status = 'delivered' THEN item_costs.amount ELSE 0 END), 0) as delivered_costs,
                COALESCE(SUM(CASE WHEN invoices.status IN ('new', 'in_progress', 'ready') THEN item_costs.amount ELSE 0 END), 0) as pending_work_costs,
                COALESCE(SUM(CASE WHEN invoices.remaining_amount <= 0 THEN item_costs.amount ELSE 0 END), 0) as costs_on_paid_invoices,
                COALESCE(SUM(CASE WHEN invoices.remaining_amount > 0 THEN item_costs.amount ELSE 0 END), 0) as costs_on_unpaid_invoices
            ")
            ->get()
            ->keyBy('supplier_id');

        $paymentStats = DB::table('supplier_payments')
            ->whereIn('supplier_id', $supplierIds)
            ->groupBy('supplier_id')
            ->selectRaw('
                supplier_id,
                COALESCE(SUM(amount), 0) as total_paid,
                COUNT(id) as payments_count,
                MAX(COALESCE(payment_date, DATE(created_at))) as last_payment_date
            ')
            ->get()
            ->keyBy('supplier_id');

        return $suppliers->map(function (Supplier $supplier) use ($costStats, $paymentStats) {
            $c = $costStats->get($supplier->id);
            $p = $paymentStats->get($supplier->id);

            $totalCosts = $c ? (float) $c->total_costs : 0.0;
            $totalPaid = $p ? (float) $p->total_paid : 0.0;
            $balanceDue = round($totalCosts - $totalPaid, 2);
            $paymentRatio = $totalCosts > 0
                ? min(100, round(($totalPaid / $totalCosts) * 100, 1))
                : ($totalPaid > 0 ? 100.0 : 0.0);

            $supplier->setAttribute('computed_total_purchases', $totalCosts);
            $supplier->setAttribute('payments_sum_amount', $totalPaid);
            $supplier->setAttribute('total_debt', $balanceDue);
            $supplier->setAttribute('costs_count', $c ? (int) $c->costs_count : 0);
            $supplier->setAttribute('invoices_count', $c ? (int) $c->invoices_count : 0);
            $supplier->setAttribute('customers_count', $c ? (int) $c->customers_count : 0);
            $supplier->setAttribute('payments_count', $p ? (int) $p->payments_count : 0);
            $supplier->setAttribute('last_cost_date', $c?->last_cost_date);
            $supplier->setAttribute('last_payment_date', $p?->last_payment_date);
            $supplier->setAttribute('active_costs', $c ? round((float) $c->active_costs, 2) : 0.0);
            $supplier->setAttribute('archived_costs', $c ? round((float) $c->archived_costs, 2) : 0.0);
            $supplier->setAttribute('delivered_costs', $c ? round((float) $c->delivered_costs, 2) : 0.0);
            $supplier->setAttribute('pending_work_costs', $c ? round((float) $c->pending_work_costs, 2) : 0.0);
            $supplier->setAttribute('costs_on_paid_invoices', $c ? round((float) $c->costs_on_paid_invoices, 2) : 0.0);
            $supplier->setAttribute('costs_on_unpaid_invoices', $c ? round((float) $c->costs_on_unpaid_invoices, 2) : 0.0);
            $supplier->setAttribute('payment_ratio', $paymentRatio);

            return $supplier;
        });
    }

    public function index(Request $request): JsonResponse
    {
        $query = $this->buildFilteredSuppliersQuery($request);

        if ($request->boolean('all')) {
            $suppliers = $query->orderBy('name')->get();
            return response()->json($suppliers);
        }

        // دعم الترتيب حسب الاسم أو الرصيد أو إجمالي التعاملات أو المدفوعات أو عدد الفواتير
        $sortBy = $request->input('sort_by', 'name');
        $sortDir = strtolower((string) $request->input('sort_dir', 'asc')) === 'desc' ? 'desc' : 'asc';

        if ($sortBy === 'balance' || $sortBy === 'debt' || $sortBy === 'total_debt') {
            $query->orderBy('total_debt', $sortDir)->orderBy('name');
        } elseif ($sortBy === 'purchases' || $sortBy === 'total_purchases') {
            $query->orderByRaw("
                COALESCE((
                    SELECT SUM(ic.amount)
                    FROM item_costs ic
                    JOIN invoice_items ii ON ic.invoice_item_id = ii.id
                    JOIN invoices inv ON ii.invoice_id = inv.id
                    WHERE ic.supplier_id = suppliers.id
                      AND ic.is_internal = 0
                      AND inv.is_proforma = 0
                      AND inv.status != 'cancelled'
                ), 0) {$sortDir}
            ")->orderBy('name');
        } elseif ($sortBy === 'paid' || $sortBy === 'total_paid') {
            $query->orderByRaw("
                COALESCE((
                    SELECT SUM(sp.amount)
                    FROM supplier_payments sp
                    WHERE sp.supplier_id = suppliers.id
                ), 0) {$sortDir}
            ")->orderBy('name');
        } elseif ($sortBy === 'invoices' || $sortBy === 'invoices_count') {
            $query->orderByRaw("
                COALESCE((
                    SELECT COUNT(DISTINCT inv.id)
                    FROM item_costs ic
                    JOIN invoice_items ii ON ic.invoice_item_id = ii.id
                    JOIN invoices inv ON ii.invoice_id = inv.id
                    WHERE ic.supplier_id = suppliers.id
                      AND ic.is_internal = 0
                      AND inv.is_proforma = 0
                      AND inv.status != 'cancelled'
                ), 0) {$sortDir}
            ")->orderBy('name');
        } elseif ($sortBy === 'latest' || $sortBy === 'updated_at') {
            $query->orderBy('updated_at', $sortDir)->orderBy('id', 'desc');
        } else {
            $query->orderBy('name', $sortDir);
        }

        // حساب ملخص نتائج الفلترة الحالية
        $filteredIds = (clone $query)->reorder()->pluck('id')->all();
        $filteredPurchases = empty($filteredIds)
            ? 0.0
            : (float) $this->validCostsJoinQuery()->whereIn('item_costs.supplier_id', $filteredIds)->sum('item_costs.amount');
        $filteredPaid = empty($filteredIds)
            ? 0.0
            : (float) DB::table('supplier_payments')->whereIn('supplier_id', $filteredIds)->sum('amount');

        $paginated = $query->paginate((int) $request->input('per_page', 15));
        $paginated->setCollection($this->enrichSuppliersWithStats($paginated->getCollection()));

        $payload = $paginated->toArray();
        $payload['filtered_summary'] = [
            'count' => count($filteredIds),
            'total_purchases' => round($filteredPurchases, 2),
            'total_paid' => round($filteredPaid, 2),
            'total_debt' => round($filteredPurchases - $filteredPaid, 2),
        ];

        return response()->json($payload);
    }

    public function statistics(Request $request): JsonResponse
    {
        $today = Carbon::today()->toDateString();
        $weekStart = Carbon::now()->startOfWeek()->toDateString();
        $monthStart = Carbon::now()->startOfMonth()->toDateString();
        $monthEnd = Carbon::now()->endOfMonth()->toDateString();
        $prevMonthStart = Carbon::now()->subMonth()->startOfMonth()->toDateString();
        $prevMonthEnd = Carbon::now()->subMonth()->endOfMonth()->toDateString();

        $dateFrom = $request->input('date_from');
        $dateTo = $request->input('date_to');

        $suppliers = Supplier::all();
        $enrichedSuppliers = $this->enrichSuppliersWithStats($suppliers);

        $totalSuppliers = $enrichedSuppliers->count();
        $activeSuppliers = $enrichedSuppliers->where('is_active', true)->count();
        $inactiveSuppliers = $totalSuppliers - $activeSuppliers;
        $creditorsCount = $enrichedSuppliers->filter(fn($s) => (float) $s->total_debt > 0.009)->count();
        $settledCount = $enrichedSuppliers->filter(fn($s) => (float) $s->total_debt <= 0.009)->count();

        $overallCostsAgg = $this->validCostsJoinQuery()
            ->selectRaw("
                COALESCE(SUM(item_costs.amount), 0) as total_purchases,
                COUNT(item_costs.id) as total_cost_items,
                COUNT(DISTINCT invoices.id) as total_linked_invoices,
                COALESCE(SUM(CASE WHEN invoices.is_archived = 0 THEN item_costs.amount ELSE 0 END), 0) as active_costs,
                COALESCE(SUM(CASE WHEN invoices.is_archived = 1 THEN item_costs.amount ELSE 0 END), 0) as archived_costs,
                COALESCE(SUM(CASE WHEN invoices.status = 'delivered' THEN item_costs.amount ELSE 0 END), 0) as delivered_costs,
                COALESCE(SUM(CASE WHEN invoices.status = 'in_progress' THEN item_costs.amount ELSE 0 END), 0) as in_progress_costs,
                COALESCE(SUM(CASE WHEN invoices.status = 'new' THEN item_costs.amount ELSE 0 END), 0) as new_costs,
                COALESCE(SUM(CASE WHEN invoices.status = 'ready' THEN item_costs.amount ELSE 0 END), 0) as ready_costs,
                COALESCE(SUM(CASE WHEN invoices.remaining_amount <= 0 THEN item_costs.amount ELSE 0 END), 0) as costs_on_paid_invoices,
                COALESCE(SUM(CASE WHEN invoices.remaining_amount > 0 AND invoices.paid_amount > 0 THEN item_costs.amount ELSE 0 END), 0) as costs_on_partial_invoices,
                COALESCE(SUM(CASE WHEN invoices.remaining_amount > 0 AND invoices.paid_amount <= 0 THEN item_costs.amount ELSE 0 END), 0) as costs_on_unpaid_invoices
            ")
            ->first();

        $totalPurchases = (float) ($overallCostsAgg->total_purchases ?? 0);
        $totalPaid = (float) SupplierPayment::sum('amount');
        $totalPaymentsCount = (int) SupplierPayment::count();
        $totalDebt = round($totalPurchases - $totalPaid, 2);
        $overallPaymentRate = $totalPurchases > 0 ? min(100, round(($totalPaid / $totalPurchases) * 100, 1)) : 0.0;

        $linkedInvoiceIds = $this->validCostsJoinQuery()->distinct()->pluck('invoices.id')->all();
        $totalLinkedRevenue = empty($linkedInvoiceIds)
            ? 0.0
            : (float) DB::table('invoices')->whereIn('id', $linkedInvoiceIds)->sum('total');

        $totalLinkedInvoicesCount = (int) ($overallCostsAgg->total_linked_invoices ?? 0);
        $totalCostItems = (int) ($overallCostsAgg->total_cost_items ?? 0);

        // إحصائيات الفترات (اليوم / الأسبوع / الشهر / الشهر الماضي / الفترة المفلترة)
        $todayCosts = (float) $this->validCostsJoinQuery()->whereDate('invoices.invoice_date', $today)->sum('item_costs.amount');
        $weekCosts = (float) $this->validCostsJoinQuery()->whereBetween('invoices.invoice_date', [$weekStart, $today])->sum('item_costs.amount');
        $monthCosts = (float) $this->validCostsJoinQuery()->whereBetween('invoices.invoice_date', [$monthStart, $monthEnd])->sum('item_costs.amount');
        $prevMonthCosts = (float) $this->validCostsJoinQuery()->whereBetween('invoices.invoice_date', [$prevMonthStart, $prevMonthEnd])->sum('item_costs.amount');

        $todayPayments = (float) SupplierPayment::whereRaw('COALESCE(payment_date, DATE(created_at)) = ?', [$today])->sum('amount');
        $weekPayments = (float) SupplierPayment::whereRaw('COALESCE(payment_date, DATE(created_at)) BETWEEN ? AND ?', [$weekStart, $today])->sum('amount');
        $monthPayments = (float) SupplierPayment::whereRaw('COALESCE(payment_date, DATE(created_at)) BETWEEN ? AND ?', [$monthStart, $monthEnd])->sum('amount');
        $prevMonthPayments = (float) SupplierPayment::whereRaw('COALESCE(payment_date, DATE(created_at)) BETWEEN ? AND ?', [$prevMonthStart, $prevMonthEnd])->sum('amount');

        $filteredCostsQ = $this->validCostsJoinQuery();
        $filteredPaymentsQ = DB::table('supplier_payments');

        if ($dateFrom) {
            $filteredCostsQ->whereDate('invoices.invoice_date', '>=', $dateFrom);
            $filteredPaymentsQ->whereRaw('COALESCE(payment_date, DATE(created_at)) >= ?', [$dateFrom]);
        }
        if ($dateTo) {
            $filteredCostsQ->whereDate('invoices.invoice_date', '<=', $dateTo);
            $filteredPaymentsQ->whereRaw('COALESCE(payment_date, DATE(created_at)) <= ?', [$dateTo]);
        }

        $filteredCostsTotal = (float) (clone $filteredCostsQ)->sum('item_costs.amount');
        $filteredCostsCount = (int) (clone $filteredCostsQ)->count('item_costs.id');
        $filteredPaymentsTotal = (float) (clone $filteredPaymentsQ)->sum('amount');
        $filteredPaymentsCount = (int) (clone $filteredPaymentsQ)->count('id');

        // توزيع حسب نوع المورد
        $byType = collect(Supplier::TYPES)->map(function ($label, $key) use ($enrichedSuppliers, $totalDebt, $totalPurchases) {
            $group = $enrichedSuppliers->where('type', $key);
            $purchases = round((float) $group->sum('total_purchases'), 2);
            $paid = round((float) $group->sum('total_paid'), 2);
            $debt = round((float) $group->sum('total_debt'), 2);

            return [
                'type' => $key,
                'label' => $label,
                'count' => $group->count(),
                'purchases' => $purchases,
                'paid' => $paid,
                'debt' => $debt,
                'share_of_purchases' => $totalPurchases > 0 ? round(($purchases / $totalPurchases) * 100, 1) : 0.0,
                'share_of_debt' => $totalDebt > 0 ? round(($debt / $totalDebt) * 100, 1) : 0.0,
            ];
        })->values();

        // توزيع المدفوعات حسب الصندوق (درج / خزينة / مصرف)
        $paymentMethodsRows = (clone $filteredPaymentsQ)
            ->selectRaw("COALESCE(payment_method, 'drawer') as method, SUM(amount) as total, COUNT(*) as count")
            ->groupBy('method')
            ->get();

        $byMethodMap = [
            'drawer' => ['method' => 'drawer', 'label' => 'درج المكتب', 'amount' => 0.0, 'count' => 0, 'percentage' => 0.0],
            'vault' => ['method' => 'vault', 'label' => 'الخزينة الرئيسية', 'amount' => 0.0, 'count' => 0, 'percentage' => 0.0],
            'bank' => ['method' => 'bank', 'label' => 'حساب المصرف', 'amount' => 0.0, 'count' => 0, 'percentage' => 0.0],
        ];
        foreach ($paymentMethodsRows as $row) {
            $norm = SupplierPayment::normalizeMethod($row->method);
            if (!isset($byMethodMap[$norm])) {
                $byMethodMap[$norm] = [
                    'method' => $norm,
                    'label' => SupplierPayment::methodLabel($norm),
                    'amount' => 0.0,
                    'count' => 0,
                    'percentage' => 0.0,
                ];
            }
            $byMethodMap[$norm]['amount'] += (float) $row->total;
            $byMethodMap[$norm]['count'] += (int) $row->count;
        }
        foreach ($byMethodMap as &$m) {
            $m['amount'] = round($m['amount'], 2);
            $m['percentage'] = $filteredPaymentsTotal > 0 ? round(($m['amount'] / $filteredPaymentsTotal) * 100, 1) : 0.0;
        }
        unset($m);

        // توزيع أنواع التكاليف المسجلة على الموردين
        $costTypesBreakdown = (clone $filteredCostsQ)
            ->selectRaw("
                COALESCE(NULLIF(TRIM(item_costs.cost_type), ''), 'غير محدد') as cost_type,
                SUM(item_costs.amount) as amount,
                COUNT(item_costs.id) as count,
                COUNT(DISTINCT item_costs.supplier_id) as suppliers_count,
                COUNT(DISTINCT invoices.id) as invoices_count
            ")
            ->groupBy('item_costs.cost_type')
            ->orderByDesc('amount')
            ->limit(15)
            ->get()
            ->map(function ($row) use ($filteredCostsTotal) {
                $amt = round((float) $row->amount, 2);
                return [
                    'cost_type' => $row->cost_type,
                    'amount' => $amt,
                    'count' => (int) $row->count,
                    'suppliers_count' => (int) $row->suppliers_count,
                    'invoices_count' => (int) $row->invoices_count,
                    'percentage' => $filteredCostsTotal > 0 ? round(($amt / $filteredCostsTotal) * 100, 1) : 0.0,
                ];
            })
            ->values();

        // أكبر الدائنين
        $topCreditors = $enrichedSuppliers
            ->filter(fn($s) => (float) $s->total_debt > 0)
            ->sortByDesc(fn($s) => (float) $s->total_debt)
            ->take(10)
            ->map(fn($s) => [
                'id' => $s->id,
                'name' => $s->name,
                'type' => $s->type,
                'type_label' => $s->type_label,
                'phone' => $s->phone,
                'total_debt' => (float) $s->total_debt,
                'total_purchases' => (float) $s->total_purchases,
                'total_paid' => (float) $s->total_paid,
                'payment_ratio' => (float) $s->payment_ratio,
                'invoices_count' => (int) $s->invoices_count,
                'costs_count' => (int) $s->costs_count,
                'percentage_of_debt' => $totalDebt > 0 ? round(((float) $s->total_debt / $totalDebt) * 100, 1) : 0.0,
                'last_cost_date' => $s->last_cost_date,
                'last_payment_date' => $s->last_payment_date,
            ])
            ->values();

        // الأكثر تعاملاً حسب حجم التكاليف
        $topByVolume = $enrichedSuppliers
            ->filter(fn($s) => (float) $s->total_purchases > 0)
            ->sortByDesc(fn($s) => (float) $s->total_purchases)
            ->take(10)
            ->map(fn($s) => [
                'id' => $s->id,
                'name' => $s->name,
                'type' => $s->type,
                'type_label' => $s->type_label,
                'total_purchases' => (float) $s->total_purchases,
                'total_paid' => (float) $s->total_paid,
                'total_debt' => (float) $s->total_debt,
                'payment_ratio' => (float) $s->payment_ratio,
                'invoices_count' => (int) $s->invoices_count,
                'customers_count' => (int) $s->customers_count,
                'percentage_of_purchases' => $totalPurchases > 0 ? round(((float) $s->total_purchases / $totalPurchases) * 100, 1) : 0.0,
            ])
            ->values();

        // الاتجاه الشهري (آخر 6 أشهر أو الفترة المحددة)
        $trendStart = $dateFrom ? Carbon::parse($dateFrom)->startOfMonth() : Carbon::now()->subMonths(5)->startOfMonth();
        $trendEnd = $dateTo ? Carbon::parse($dateTo)->endOfMonth() : Carbon::now()->endOfMonth();

        $monthlyCostsRows = $this->validCostsJoinQuery()
            ->whereBetween('invoices.invoice_date', [$trendStart->toDateString(), $trendEnd->toDateString()])
            ->selectRaw("DATE_FORMAT(invoices.invoice_date, '%Y-%m') as month_key, SUM(item_costs.amount) as costs, COUNT(item_costs.id) as costs_count")
            ->groupBy('month_key')
            ->get()
            ->keyBy('month_key');

        $monthlyPaymentsRows = DB::table('supplier_payments')
            ->whereRaw('COALESCE(payment_date, DATE(created_at)) BETWEEN ? AND ?', [$trendStart->toDateString(), $trendEnd->toDateString()])
            ->selectRaw("DATE_FORMAT(COALESCE(payment_date, DATE(created_at)), '%Y-%m') as month_key, SUM(amount) as payments, COUNT(id) as payments_count")
            ->groupBy('month_key')
            ->get()
            ->keyBy('month_key');

        $monthlyTrend = [];
        $cursor = $trendStart->copy();
        while ($cursor <= $trendEnd && count($monthlyTrend) < 24) {
            $mKey = $cursor->format('Y-m');
            $cRow = $monthlyCostsRows->get($mKey);
            $pRow = $monthlyPaymentsRows->get($mKey);
            $cAmt = $cRow ? round((float) $cRow->costs, 2) : 0.0;
            $pAmt = $pRow ? round((float) $pRow->payments, 2) : 0.0;

            $monthlyTrend[] = [
                'month' => $mKey,
                'label' => $cursor->translatedFormat('M Y'),
                'costs' => $cAmt,
                'payments' => $pAmt,
                'net_change' => round($cAmt - $pAmt, 2),
                'costs_count' => $cRow ? (int) $cRow->costs_count : 0,
                'payments_count' => $pRow ? (int) $pRow->payments_count : 0,
            ];
            $cursor->addMonth();
        }

        // آخر الدفعات وآخر التكاليف في النظام
        $recentPayments = SupplierPayment::with('supplier:id,name,type')
            ->orderByRaw('COALESCE(payment_date, DATE(created_at)) DESC')
            ->orderBy('id', 'desc')
            ->limit(15)
            ->get()
            ->map(fn($p) => [
                'id' => $p->id,
                'supplier_id' => $p->supplier_id,
                'supplier_name' => $p->supplier?->name ?? 'غير محدد',
                'supplier_type_label' => $p->supplier?->type_label ?? '',
                'amount' => (float) $p->amount,
                'payment_method' => SupplierPayment::normalizeMethod($p->payment_method),
                'method_label' => $p->method_label,
                'payment_date' => $p->payment_date?->format('Y-m-d') ?? Carbon::parse($p->created_at)->format('Y-m-d'),
                'notes' => $p->notes,
                'created_at' => $p->created_at,
            ])
            ->values();

        $recentCosts = $this->validCostsJoinQuery()
            ->join('suppliers', 'item_costs.supplier_id', '=', 'suppliers.id')
            ->leftJoin('customers', 'invoices.customer_id', '=', 'customers.id')
            ->select([
                'item_costs.id',
                'item_costs.supplier_id',
                'suppliers.name as supplier_name',
                'item_costs.cost_type',
                'item_costs.amount',
                'item_costs.is_paid',
                'item_costs.created_at',
                'invoices.id as invoice_id',
                'invoices.invoice_number',
                'invoices.invoice_date',
                'invoices.status as invoice_status',
                'invoices.is_archived',
                'invoice_items.product_name',
                'customers.name as customer_name',
            ])
            ->orderByDesc('invoices.invoice_date')
            ->orderByDesc('item_costs.id')
            ->limit(15)
            ->get()
            ->map(fn($row) => [
                'id' => (int) $row->id,
                'supplier_id' => (int) $row->supplier_id,
                'supplier_name' => $row->supplier_name,
                'cost_type' => $row->cost_type,
                'amount' => (float) $row->amount,
                'is_paid' => (bool) $row->is_paid,
                'invoice_id' => (int) $row->invoice_id,
                'invoice_number' => $row->invoice_number,
                'invoice_date' => $row->invoice_date,
                'invoice_status' => $row->invoice_status,
                'is_archived' => (bool) $row->is_archived,
                'product_name' => $row->product_name,
                'customer_name' => $row->customer_name,
                'created_at' => $row->created_at,
            ])
            ->values();

        $balance = CashBalance::getBalance();
        $drawer = (float) ($balance->drawer_balance ?? 0);
        $vault = (float) ($balance->vault_balance ?? 0);
        $bank = (float) ($balance->bank_balance ?? 0);

        return response()->json([
            'total_suppliers' => $totalSuppliers,
            'active_suppliers' => $activeSuppliers,
            'inactive_suppliers' => $inactiveSuppliers,
            'creditors_count' => $creditorsCount,
            'settled_suppliers_count' => $settledCount,
            'total_purchases' => round($totalPurchases, 2),
            'total_paid' => round($totalPaid, 2),
            'total_debt' => $totalDebt,
            'overall_payment_rate' => $overallPaymentRate,
            'total_cost_items' => $totalCostItems,
            'total_linked_invoices' => $totalLinkedInvoicesCount,
            'total_payments_count' => $totalPaymentsCount,
            'total_linked_revenue' => round($totalLinkedRevenue, 2),
            'average_cost_per_invoice' => $totalLinkedInvoicesCount > 0 ? round($totalPurchases / $totalLinkedInvoicesCount, 2) : 0.0,
            'average_debt_per_creditor' => $creditorsCount > 0 ? round($totalDebt / $creditorsCount, 2) : 0.0,
            'periods' => [
                'today_costs' => round($todayCosts, 2),
                'today_payments' => round($todayPayments, 2),
                'week_costs' => round($weekCosts, 2),
                'week_payments' => round($weekPayments, 2),
                'month_costs' => round($monthCosts, 2),
                'month_payments' => round($monthPayments, 2),
                'prev_month_costs' => round($prevMonthCosts, 2),
                'prev_month_payments' => round($prevMonthPayments, 2),
                'month_costs_growth' => $prevMonthCosts > 0 ? round((($monthCosts - $prevMonthCosts) / $prevMonthCosts) * 100, 1) : 0.0,
                'month_payments_growth' => $prevMonthPayments > 0 ? round((($monthPayments - $prevMonthPayments) / $prevMonthPayments) * 100, 1) : 0.0,
                'filtered_costs' => round($filteredCostsTotal, 2),
                'filtered_costs_count' => $filteredCostsCount,
                'filtered_payments' => round($filteredPaymentsTotal, 2),
                'filtered_payments_count' => $filteredPaymentsCount,
            ],
            'costs_status_breakdown' => [
                'active_costs' => round((float) ($overallCostsAgg->active_costs ?? 0), 2),
                'archived_costs' => round((float) ($overallCostsAgg->archived_costs ?? 0), 2),
                'delivered_costs' => round((float) ($overallCostsAgg->delivered_costs ?? 0), 2),
                'in_progress_costs' => round((float) ($overallCostsAgg->in_progress_costs ?? 0), 2),
                'ready_costs' => round((float) ($overallCostsAgg->ready_costs ?? 0), 2),
                'new_costs' => round((float) ($overallCostsAgg->new_costs ?? 0), 2),
                'costs_on_paid_invoices' => round((float) ($overallCostsAgg->costs_on_paid_invoices ?? 0), 2),
                'costs_on_partial_invoices' => round((float) ($overallCostsAgg->costs_on_partial_invoices ?? 0), 2),
                'costs_on_unpaid_invoices' => round((float) ($overallCostsAgg->costs_on_unpaid_invoices ?? 0), 2),
            ],
            'by_type' => $byType,
            'payments_by_method' => array_values($byMethodMap),
            'cost_types_breakdown' => $costTypesBreakdown,
            'top_creditors' => $topCreditors,
            'top_by_volume' => $topByVolume,
            'monthly_trend' => $monthlyTrend,
            'recent_payments' => $recentPayments,
            'recent_costs' => $recentCosts,
            'treasury_balances' => [
                'drawer' => $drawer,
                'vault' => $vault,
                'bank' => $bank,
                'total' => $drawer + $vault + $bank,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:100',
            'type' => 'required|in:printer,designer,service,material,other',
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string',
            'notes' => 'nullable|string',
            'is_active' => 'nullable|boolean',
        ]);

        $supplier = Supplier::create($validated);

        ActivityLog::log('create', 'suppliers', "إضافة مورد جديد: {$supplier->name}", $supplier->id);

        return response()->json($supplier, 201);
    }

    private function buildDetailedCostsData(Supplier $supplier): array
    {
        $rawCosts = $this->validCostsJoinQuery()
            ->leftJoin('customers', 'invoices.customer_id', '=', 'customers.id')
            ->where('item_costs.supplier_id', $supplier->id)
            ->select([
                'item_costs.id',
                'item_costs.invoice_item_id',
                'item_costs.cost_type',
                'item_costs.amount',
                'item_costs.notes',
                'item_costs.is_paid',
                'item_costs.created_at',
                'invoice_items.product_name',
                'invoice_items.description as item_description',
                'invoice_items.quantity',
                'invoice_items.unit_price',
                'invoice_items.total_price as item_total_price',
                'invoice_items.total_cost as item_total_cost',
                'invoice_items.profit as item_profit',
                'invoices.id as invoice_id',
                'invoices.invoice_number',
                'invoices.invoice_date',
                'invoices.delivery_date',
                'invoices.status as invoice_status',
                'invoices.is_archived',
                'invoices.total as invoice_total',
                'invoices.paid_amount as invoice_paid_amount',
                'invoices.remaining_amount as invoice_remaining_amount',
                'customers.id as customer_id',
                'customers.name as customer_name',
                'customers.phone as customer_phone',
            ])
            ->orderBy('invoices.invoice_date', 'asc')
            ->orderBy('item_costs.id', 'asc')
            ->get();

        $totalPaid = (float) $supplier->payments()->sum('amount');

        // توزيع ذكي لتغطية المدفوعات على البنود (البنود المسددة صراحة أولاً ثم الأقدم فالأقدم FIFO)
        $explicitPaidIds = $rawCosts->where('is_paid', true)->pluck('id')->all();
        $remainingPaymentPool = $totalPaid;
        $coverageMap = [];

        // أولاً تغطية البنود المعلمة كمسددة ضمن تسويات سابقة
        foreach ($rawCosts as $cost) {
            if ($cost->is_paid) {
                $amt = (float) $cost->amount;
                $covered = min($amt, max(0, $remainingPaymentPool));
                $remainingPaymentPool = max(0, $remainingPaymentPool - $covered);
                $coverageMap[$cost->id] = [
                    'covered' => round($covered, 2),
                    'uncovered' => round($amt - $covered, 2),
                ];
            }
        }

        // ثانياً تغطية باقي البنود الأقدم فالأقدم بالفائض من رصيد الدفعات
        foreach ($rawCosts as $cost) {
            if ($cost->is_paid) {
                continue;
            }
            $amt = (float) $cost->amount;
            $covered = min($amt, max(0, $remainingPaymentPool));
            $remainingPaymentPool = max(0, $remainingPaymentPool - $covered);
            $coverageMap[$cost->id] = [
                'covered' => round($covered, 2),
                'uncovered' => round($amt - $covered, 2),
            ];
        }

        // إعادة ترتيب القائمة للعرض الأحدث أولاً مع كامل التفاصيل
        $detailedCosts = $rawCosts->reverse()->values()->map(function ($row) use ($coverageMap) {
            $amt = (float) $row->amount;
            $cov = $coverageMap[$row->id] ?? ['covered' => 0.0, 'uncovered' => $amt];
            $covered = $cov['covered'];
            $uncovered = $cov['uncovered'];

            $coverageStatus = $uncovered <= 0.009
                ? 'paid'
                : ($covered > 0.009 ? 'partial' : 'unpaid');

            $invTotal = (float) $row->invoice_total;
            $invRemaining = (float) $row->invoice_remaining_amount;
            $invPaid = (float) $row->invoice_paid_amount;

            $invPaymentStatus = $invRemaining <= 0.009
                ? 'paid'
                : ($invPaid > 0.009 ? 'partial' : 'unpaid');

            return [
                'id' => (int) $row->id,
                'invoice_item_id' => (int) $row->invoice_item_id,
                'invoice_id' => (int) $row->invoice_id,
                'invoice_number' => $row->invoice_number,
                'invoice_date' => $row->invoice_date,
                'delivery_date' => $row->delivery_date,
                'invoice_status' => $row->invoice_status,
                'is_archived' => (bool) $row->is_archived,
                'invoice_total' => $invTotal,
                'invoice_paid_amount' => $invPaid,
                'invoice_remaining_amount' => $invRemaining,
                'invoice_payment_status' => $invPaymentStatus,
                'customer_id' => $row->customer_id ? (int) $row->customer_id : null,
                'customer_name' => $row->customer_name ?? 'غير محدد',
                'customer_phone' => $row->customer_phone,
                'product_name' => $row->product_name,
                'item_description' => $row->item_description,
                'quantity' => (float) $row->quantity,
                'unit_price' => (float) $row->unit_price,
                'item_total_price' => (float) $row->item_total_price,
                'item_total_cost' => (float) $row->item_total_cost,
                'item_profit' => (float) $row->item_profit,
                'cost_type' => $row->cost_type,
                'amount' => $amt,
                'notes' => $row->notes,
                'is_paid' => (bool) $row->is_paid,
                'covered_amount' => $covered,
                'uncovered_amount' => $uncovered,
                'coverage_status' => $coverageStatus,
                'created_at' => $row->created_at,
            ];
        });

        return [
            'raw_count' => $rawCosts->count(),
            'costs' => $detailedCosts,
            'unallocated_credit' => round($remainingPaymentPool, 2),
        ];
    }

    public function show(Supplier $supplier): JsonResponse
    {
        $costsData = $this->buildDetailedCostsData($supplier);
        $costs = $costsData['costs'];

        $payments = $supplier->payments()
            ->orderByRaw('COALESCE(payment_date, DATE(created_at)) DESC')
            ->orderBy('id', 'desc')
            ->get()
            ->map(function (SupplierPayment $p) {
                return [
                    'id' => $p->id,
                    'supplier_id' => $p->supplier_id,
                    'amount' => (float) $p->amount,
                    'payment_method' => SupplierPayment::normalizeMethod($p->payment_method),
                    'method_label' => $p->method_label,
                    'payment_date' => $p->payment_date?->format('Y-m-d') ?? Carbon::parse($p->created_at)->format('Y-m-d'),
                    'notes' => $p->notes,
                    'settled_items' => $p->settled_items ?? [],
                    'created_at' => $p->created_at,
                ];
            })
            ->values();

        $totalCosts = round((float) $costs->sum('amount'), 2);
        $paidAmount = round((float) $payments->sum('amount'), 2);
        $remainingAmount = round($totalCosts - $paidAmount, 2);
        $paymentRatio = $totalCosts > 0
            ? min(100, round(($paidAmount / $totalCosts) * 100, 1))
            : ($paidAmount > 0 ? 100.0 : 0.0);

        // تجميع الفواتير المرتبطة بالمورد
        $invoicesSummary = $costs->groupBy('invoice_id')->map(function ($group) {
            $first = $group->first();
            $supplierCost = round((float) $group->sum('amount'), 2);
            $covered = round((float) $group->sum('covered_amount'), 2);
            $uncovered = round((float) $group->sum('uncovered_amount'), 2);
            $invTotal = (float) $first['invoice_total'];

            return [
                'invoice_id' => $first['invoice_id'],
                'invoice_number' => $first['invoice_number'],
                'invoice_date' => $first['invoice_date'],
                'invoice_status' => $first['invoice_status'],
                'is_archived' => $first['is_archived'],
                'customer_id' => $first['customer_id'],
                'customer_name' => $first['customer_name'],
                'invoice_total' => $invTotal,
                'invoice_paid_amount' => $first['invoice_paid_amount'],
                'invoice_remaining_amount' => $first['invoice_remaining_amount'],
                'invoice_payment_status' => $first['invoice_payment_status'],
                'supplier_cost_total' => $supplierCost,
                'cost_share_percentage' => $invTotal > 0 ? round(($supplierCost / $invTotal) * 100, 1) : 0.0,
                'items_count' => $group->count(),
                'cost_types' => $group->pluck('cost_type')->unique()->values(),
                'products' => $group->pluck('product_name')->unique()->values(),
                'covered_amount' => $covered,
                'uncovered_amount' => $uncovered,
                'coverage_status' => $uncovered <= 0.009 ? 'paid' : ($covered > 0.009 ? 'partial' : 'unpaid'),
                'items' => $group->values(),
            ];
        })->sortByDesc('invoice_date')->values();

        // توزيع أنواع التكاليف
        $costTypesBreakdown = $costs->groupBy(fn($c) => trim($c['cost_type']) ?: 'غير محدد')
            ->map(function ($group, $typeName) use ($totalCosts) {
                $amt = round((float) $group->sum('amount'), 2);
                return [
                    'cost_type' => $typeName,
                    'amount' => $amt,
                    'count' => $group->count(),
                    'invoices_count' => $group->pluck('invoice_id')->unique()->count(),
                    'covered_amount' => round((float) $group->sum('covered_amount'), 2),
                    'uncovered_amount' => round((float) $group->sum('uncovered_amount'), 2),
                    'percentage' => $totalCosts > 0 ? round(($amt / $totalCosts) * 100, 1) : 0.0,
                ];
            })
            ->sortByDesc('amount')
            ->values();

        // أكثر المنتجات/الأصناف التي شارك فيها المورد
        $topProducts = $costs->groupBy('product_name')
            ->map(function ($group, $productName) use ($totalCosts) {
                $amt = round((float) $group->sum('amount'), 2);
                return [
                    'product_name' => $productName,
                    'amount' => $amt,
                    'count' => $group->count(),
                    'total_quantity' => round((float) $group->sum('quantity'), 2),
                    'percentage' => $totalCosts > 0 ? round(($amt / $totalCosts) * 100, 1) : 0.0,
                ];
            })
            ->sortByDesc('amount')
            ->values();

        // أكثر العملاء في فواتير المورد
        $topCustomers = $invoicesSummary->groupBy('customer_name')
            ->map(function ($group, $customerName) use ($totalCosts) {
                $amt = round((float) $group->sum('supplier_cost_total'), 2);
                return [
                    'customer_id' => $group->first()['customer_id'],
                    'customer_name' => $customerName,
                    'invoices_count' => $group->count(),
                    'supplier_cost_total' => $amt,
                    'invoices_total' => round((float) $group->sum('invoice_total'), 2),
                    'percentage' => $totalCosts > 0 ? round(($amt / $totalCosts) * 100, 1) : 0.0,
                ];
            })
            ->sortByDesc('supplier_cost_total')
            ->values();

        // توزيع المدفوعات حسب الصندوق
        $paymentsByMethod = collect(['drawer', 'vault', 'bank'])->map(function ($method) use ($payments, $paidAmount) {
            $group = $payments->where('payment_method', $method);
            $amt = round((float) $group->sum('amount'), 2);
            return [
                'method' => $method,
                'label' => SupplierPayment::methodLabel($method),
                'amount' => $amt,
                'count' => $group->count(),
                'percentage' => $paidAmount > 0 ? round(($amt / $paidAmount) * 100, 1) : 0.0,
            ];
        })->values();

        // النشاط الشهري لهذا المورد (آخر 6 أشهر أو منذ أول معاملة)
        $monthlyMap = [];
        foreach ($costs as $c) {
            $mKey = substr((string) ($c['invoice_date'] ?? $c['created_at']), 0, 7);
            if (!isset($monthlyMap[$mKey])) {
                $monthlyMap[$mKey] = ['month' => $mKey, 'costs' => 0.0, 'payments' => 0.0, 'costs_count' => 0, 'payments_count' => 0];
            }
            $monthlyMap[$mKey]['costs'] += (float) $c['amount'];
            $monthlyMap[$mKey]['costs_count']++;
        }
        foreach ($payments as $p) {
            $mKey = substr((string) ($p['payment_date'] ?? $p['created_at']), 0, 7);
            if (!isset($monthlyMap[$mKey])) {
                $monthlyMap[$mKey] = ['month' => $mKey, 'costs' => 0.0, 'payments' => 0.0, 'costs_count' => 0, 'payments_count' => 0];
            }
            $monthlyMap[$mKey]['payments'] += (float) $p['amount'];
            $monthlyMap[$mKey]['payments_count']++;
        }
        ksort($monthlyMap);
        $monthlyActivity = collect($monthlyMap)->map(function ($m) {
            try {
                $label = Carbon::createFromFormat('Y-m', $m['month'])->translatedFormat('M Y');
            } catch (\Throwable) {
                $label = $m['month'];
            }
            return [
                'month' => $m['month'],
                'label' => $label,
                'costs' => round($m['costs'], 2),
                'payments' => round($m['payments'], 2),
                'net' => round($m['costs'] - $m['payments'], 2),
                'costs_count' => $m['costs_count'],
                'payments_count' => $m['payments_count'],
            ];
        })->values();

        // كشف الحساب التراكمي (Ledger) مرتب تصاعدياً لحساب الرصيد التراكمي ثم تنازلياً للعرض
        $ledgerEvents = collect();
        foreach ($costs as $c) {
            $date = $c['invoice_date'] ?? substr((string) $c['created_at'], 0, 10);
            $ledgerEvents->push([
                'uid' => 'cost-' . $c['id'],
                'id' => $c['id'],
                'entry_type' => 'cost',
                'date' => $date,
                'sort_ts' => strtotime($date . ' 00:00:00') ?: 0,
                'invoice_id' => $c['invoice_id'],
                'invoice_number' => $c['invoice_number'],
                'is_archived' => $c['is_archived'],
                'invoice_status' => $c['invoice_status'],
                'customer_name' => $c['customer_name'],
                'product_name' => $c['product_name'],
                'title' => $c['cost_type'],
                'subtitle' => $c['product_name'] . ' — ' . $c['customer_name'],
                'debit' => (float) $c['amount'],
                'credit' => 0.0,
                'payment_method' => null,
                'method_label' => null,
                'notes' => $c['notes'],
                'coverage_status' => $c['coverage_status'],
                'created_at' => $c['created_at'],
            ]);
        }
        foreach ($payments as $p) {
            $date = $p['payment_date'];
            $ledgerEvents->push([
                'uid' => 'payment-' . $p['id'],
                'id' => $p['id'],
                'entry_type' => 'payment',
                'date' => $date,
                'sort_ts' => (strtotime($date . ' 23:59:59') ?: 0),
                'invoice_id' => null,
                'invoice_number' => null,
                'is_archived' => false,
                'invoice_status' => null,
                'customer_name' => null,
                'product_name' => null,
                'title' => 'دفعة سداد (' . $p['method_label'] . ')',
                'subtitle' => $p['notes'] ?: 'سداد مستحقات للمورد',
                'debit' => 0.0,
                'credit' => (float) $p['amount'],
                'payment_method' => $p['payment_method'],
                'method_label' => $p['method_label'],
                'notes' => $p['notes'],
                'coverage_status' => 'paid',
                'created_at' => $p['created_at'],
            ]);
        }

        $running = 0.0;
        $ledgerChronological = $ledgerEvents->sortBy([
            ['sort_ts', 'asc'],
            ['entry_type', 'asc'],
            ['id', 'asc'],
        ])->values()->map(function ($row) use (&$running) {
            $running = round($running + $row['debit'] - $row['credit'], 2);
            $row['running_balance'] = $running;
            unset($row['sort_ts']);
            return $row;
        });

        $ledgerDesc = $ledgerChronological->reverse()->values();

        // إحصائيات تفصيلية إضافية للمورد
        $linkedInvoicesRevenue = round((float) $invoicesSummary->sum('invoice_total'), 2);
        $activeCostsTotal = round((float) $costs->where('is_archived', false)->sum('amount'), 2);
        $archivedCostsTotal = round((float) $costs->where('is_archived', true)->sum('amount'), 2);
        $deliveredCostsTotal = round((float) $costs->where('invoice_status', 'delivered')->sum('amount'), 2);
        $inProgressCostsTotal = round((float) $costs->whereIn('invoice_status', ['new', 'in_progress', 'ready'])->sum('amount'), 2);
        $costsOnPaidInvoices = round((float) $costs->where('invoice_payment_status', 'paid')->sum('amount'), 2);
        $costsOnUnpaidInvoices = round((float) $costs->where('invoice_payment_status', '!=', 'paid')->sum('amount'), 2);

        $balance = CashBalance::getBalance();
        $drawer = (float) ($balance->drawer_balance ?? 0);
        $vault = (float) ($balance->vault_balance ?? 0);
        $bank = (float) ($balance->bank_balance ?? 0);

        return response()->json([
            'data' => array_merge($supplier->toArray(), [
                'costs' => $costs,
                'payments' => $payments,
                'invoices_summary' => $invoicesSummary,
                'cost_types_breakdown' => $costTypesBreakdown,
                'top_products' => $topProducts,
                'top_customers' => $topCustomers,
                'payments_by_method' => $paymentsByMethod,
                'monthly_activity' => $monthlyActivity,
                'ledger' => $ledgerDesc,
                'total_costs' => $totalCosts,
                'paid_amount' => $paidAmount,
                'remaining_amount' => $remainingAmount,
                'payment_ratio' => $paymentRatio,
                'analytics' => [
                    'invoices_count' => $invoicesSummary->count(),
                    'items_count' => $costs->count(),
                    'payments_count' => $payments->count(),
                    'customers_count' => $topCustomers->count(),
                    'uncovered_items_count' => $costs->where('coverage_status', '!=', 'paid')->count(),
                    'covered_items_count' => $costs->where('coverage_status', 'paid')->count(),
                    'linked_invoices_revenue' => $linkedInvoicesRevenue,
                    'supplier_share_of_revenue' => $linkedInvoicesRevenue > 0 ? round(($totalCosts / $linkedInvoicesRevenue) * 100, 1) : 0.0,
                    'average_cost_per_item' => $costs->count() > 0 ? round($totalCosts / $costs->count(), 2) : 0.0,
                    'average_cost_per_invoice' => $invoicesSummary->count() > 0 ? round($totalCosts / $invoicesSummary->count(), 2) : 0.0,
                    'average_payment_amount' => $payments->count() > 0 ? round($paidAmount / $payments->count(), 2) : 0.0,
                    'active_costs' => $activeCostsTotal,
                    'archived_costs' => $archivedCostsTotal,
                    'delivered_costs' => $deliveredCostsTotal,
                    'pending_work_costs' => $inProgressCostsTotal,
                    'costs_on_paid_invoices' => $costsOnPaidInvoices,
                    'costs_on_unpaid_invoices' => $costsOnUnpaidInvoices,
                    'last_cost_date' => $costs->max('invoice_date'),
                    'last_payment_date' => $payments->max('payment_date'),
                    'first_activity_date' => $ledgerChronological->first()['date'] ?? null,
                    'unallocated_credit' => $costsData['unallocated_credit'],
                ],
                'treasury_balances' => [
                    'drawer' => $drawer,
                    'vault' => $vault,
                    'bank' => $bank,
                    'total' => $drawer + $vault + $bank,
                ],
            ]),
        ]);
    }

    public function update(Request $request, Supplier $supplier): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:100',
            'type' => 'required|in:printer,designer,service,material,other',
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string',
            'notes' => 'nullable|string',
            'is_active' => 'boolean',
        ]);

        $oldValues = $supplier->toArray();
        $supplier->update($validated);

        ActivityLog::log(
            'update',
            'suppliers',
            "تعديل بيانات المورد: {$supplier->name}",
            $supplier->id,
            $oldValues,
            $supplier->toArray()
        );

        return response()->json($supplier->fresh());
    }

    public function destroy(Supplier $supplier): JsonResponse
    {
        $supplier->update(['is_active' => false]);

        ActivityLog::log('delete', 'suppliers', "إلغاء تفعيل المورد: {$supplier->name}", $supplier->id);

        return response()->json(['message' => 'تم إلغاء تفعيل المورد بنجاح']);
    }

    public function addPayment(Request $request, Supplier $supplier): JsonResponse
    {
        $supplier->recalculateBalance();
        $remainingAmount = max(0, (float) $supplier->total_debt);

        if ($remainingAmount <= 0) {
            return response()->json([
                'message' => 'لا توجد مستحقات غير مسددة لهذا المورد حالياً.',
            ], 422);
        }

        $validated = $request->validate([
            'amount' => 'required|numeric|min:0.01|max:' . $remainingAmount,
            'payment_method' => 'required|in:drawer,vault,bank,cash',
            'payment_date' => 'nullable|date',
            'notes' => 'nullable|string|max:2000',
            'settled_items' => 'nullable|array',
            'settled_items.*' => 'integer',
        ], [
            'amount.max' => 'قيمة الدفعة يجب ألا تتجاوز المستحق للمورد (' . number_format($remainingAmount, 2) . ' د.ل)',
        ]);

        $validated['payment_method'] = SupplierPayment::normalizeMethod($validated['payment_method']);
        $validated['payment_date'] = $validated['payment_date'] ?? now()->toDateString();

        $payment = DB::transaction(function () use ($supplier, $validated) {
            $payment = $supplier->payments()->create($validated);

            ActivityLog::log(
                'payment',
                'suppliers',
                "دفعة للمورد {$supplier->name} بمبلغ {$validated['amount']} د.ل ({$payment->method_label})",
                $supplier->id
            );

            return $payment;
        });

        return response()->json([
            'payment' => $payment,
            'new_balance' => (float) $supplier->fresh()->total_debt,
            'treasury_balances' => CashBalance::getBalance(),
            'message' => 'تم تسجيل الدفعة وخصمها من الخزينة بنجاح',
        ], 201);
    }

    public function updatePayment(Request $request, Supplier $supplier, SupplierPayment $payment): JsonResponse
    {
        if ((int) $payment->supplier_id !== (int) $supplier->id) {
            return response()->json(['message' => 'الدفعة لا تتبع هذا المورد.'], 404);
        }

        $supplier->recalculateBalance();
        $maxAllowed = max(0, (float) $supplier->total_debt + (float) $payment->amount);

        $validated = $request->validate([
            'amount' => 'required|numeric|min:0.01|max:' . max($maxAllowed, 0.01),
            'payment_method' => 'required|in:drawer,vault,bank,cash',
            'payment_date' => 'required|date',
            'notes' => 'nullable|string|max:2000',
        ], [
            'amount.max' => 'قيمة الدفعة المعدلة تتجاوز إجمالي التكاليف المستحقة للمورد (' . number_format($maxAllowed, 2) . ' د.ل)',
        ]);

        $validated['payment_method'] = SupplierPayment::normalizeMethod($validated['payment_method']);

        DB::transaction(function () use ($supplier, $payment, $validated) {
            $oldAmount = (float) $payment->amount;
            $payment->update($validated);

            ActivityLog::log(
                'update',
                'suppliers',
                "تعديل دفعة #{$payment->id} للمورد {$supplier->name} من {$oldAmount} إلى {$payment->amount} د.ل ({$payment->method_label})",
                $supplier->id
            );
        });

        return response()->json([
            'payment' => $payment->fresh(),
            'new_balance' => (float) $supplier->fresh()->total_debt,
            'treasury_balances' => CashBalance::getBalance(),
            'message' => 'تم تحديث الدفعة ومزامنة الخزينة بنجاح',
        ]);
    }

    public function deletePayment(Supplier $supplier, SupplierPayment $payment): JsonResponse
    {
        if ((int) $payment->supplier_id !== (int) $supplier->id) {
            return response()->json(['message' => 'الدفعة لا تتبع هذا المورد.'], 404);
        }

        DB::transaction(function () use ($supplier, $payment) {
            $amount = (float) $payment->amount;
            $methodLabel = $payment->method_label;
            $paymentId = $payment->id;

            $payment->delete();

            ActivityLog::log(
                'delete',
                'suppliers',
                "حذف دفعة #{$paymentId} للمورد {$supplier->name} بمبلغ {$amount} د.ل وإرجاعها إلى {$methodLabel}",
                $supplier->id
            );
        });

        return response()->json([
            'new_balance' => (float) $supplier->fresh()->total_debt,
            'treasury_balances' => CashBalance::getBalance(),
            'message' => 'تم حذف الدفعة وإرجاع المبلغ للخزينة بنجاح',
        ]);
    }

    public function transactions(Supplier $supplier): JsonResponse
    {
        $payments = $supplier->payments()
            ->orderByRaw('COALESCE(payment_date, DATE(created_at)) DESC')
            ->orderBy('id', 'desc')
            ->get()
            ->map(function (SupplierPayment $payment) {
                return [
                    'id' => $payment->id,
                    'type' => 'payment',
                    'invoice_id' => null,
                    'invoice_number' => null,
                    'is_archived' => false,
                    'description' => $payment->notes ?: 'دفعة سداد',
                    'amount' => (float) $payment->amount,
                    'payment_method' => SupplierPayment::normalizeMethod($payment->payment_method),
                    'method_label' => $payment->method_label,
                    'date' => $payment->payment_date?->format('Y-m-d') ?? Carbon::parse($payment->created_at)->format('Y-m-d'),
                    'created_at' => $payment->created_at,
                ];
            });

        $costsData = $this->buildDetailedCostsData($supplier);
        $costs = $costsData['costs']->map(function ($cost) {
            return [
                'id' => $cost['id'],
                'type' => 'cost',
                'invoice_id' => $cost['invoice_id'],
                'invoice_number' => $cost['invoice_number'],
                'is_archived' => $cost['is_archived'],
                'description' => $cost['cost_type'] . ' (' . $cost['product_name'] . ')',
                'amount' => $cost['amount'],
                'payment_method' => null,
                'method_label' => null,
                'date' => $cost['invoice_date'] ?? substr((string) $cost['created_at'], 0, 10),
                'created_at' => $cost['created_at'],
            ];
        });

        $transactions = $payments->concat($costs)
            ->sortByDesc('date')
            ->values();

        return response()->json(['data' => $transactions]);
    }

    public function export(Request $request): StreamedResponse
    {
        $suppliers = $this->enrichSuppliersWithStats(
            $this->buildFilteredSuppliersQuery($request)->orderBy('name')->get()
        );

        $date = Carbon::now()->format('Y-m-d');

        return response()->streamDownload(function () use ($suppliers) {
            $handle = fopen('php://output', 'w');
            fwrite($handle, "\xEF\xBB\xBF");
            fputcsv($handle, [
                'المعرف',
                'اسم المورد',
                'التصنيف',
                'الهاتف',
                'الحالة',
                'عدد الفواتير',
                'عدد البنود',
                'إجمالي التعاملات',
                'إجمالي المدفوع',
                'الرصيد المستحق',
                'نسبة السداد %',
                'آخر عمل',
                'آخر دفعة',
            ]);

            foreach ($suppliers as $s) {
                fputcsv($handle, [
                    $s->id,
                    $s->name,
                    $s->type_label,
                    $s->phone ?? '',
                    $s->is_active ? 'نشط' : 'غير نشط',
                    $s->invoices_count ?? 0,
                    $s->costs_count ?? 0,
                    (float) $s->total_purchases,
                    (float) $s->total_paid,
                    (float) $s->total_debt,
                    $s->payment_ratio ?? 0,
                    $s->last_cost_date ?? '',
                    $s->last_payment_date ?? '',
                ]);
            }

            fclose($handle);
        }, "suppliers-{$date}.csv", [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    public function exportStatement(Supplier $supplier): StreamedResponse
    {
        $showData = $this->show($supplier)->getData(true)['data'];
        $ledger = $showData['ledger'] ?? [];
        $date = Carbon::now()->format('Y-m-d');

        return response()->streamDownload(function () use ($supplier, $ledger, $showData) {
            $handle = fopen('php://output', 'w');
            fwrite($handle, "\xEF\xBB\xBF");
            fputcsv($handle, ['كشف حساب المورد', $supplier->name, 'التصنيف', $supplier->type_label]);
            fputcsv($handle, [
                'إجمالي التكاليف',
                $showData['total_costs'] ?? 0,
                'إجمالي المدفوع',
                $showData['paid_amount'] ?? 0,
                'الرصيد المستحق',
                $showData['remaining_amount'] ?? 0,
            ]);
            fputcsv($handle, []);
            fputcsv($handle, [
                'التاريخ',
                'نوع الحركة',
                'المرجع / الفاتورة',
                'البيان والتفاصيل',
                'مدين (للمورد)',
                'دائن (سداد)',
                'الرصيد التراكمي',
                'ملاحظات',
            ]);

            foreach (array_reverse($ledger) as $row) {
                fputcsv($handle, [
                    $row['date'] ?? '',
                    $row['entry_type'] === 'cost' ? 'تكلفة عمل' : 'دفعة سداد',
                    $row['entry_type'] === 'cost'
                        ? ($row['invoice_number'] . ($row['is_archived'] ? ' (مؤرشفة)' : ''))
                        : ($row['method_label'] ?? ''),
                    ($row['title'] ?? '') . (!empty($row['subtitle']) ? ' - ' . $row['subtitle'] : ''),
                    $row['debit'] ?? 0,
                    $row['credit'] ?? 0,
                    $row['running_balance'] ?? 0,
                    $row['notes'] ?? '',
                ]);
            }

            fclose($handle);
        }, "supplier-{$supplier->id}-statement-{$date}.csv", [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }
}
