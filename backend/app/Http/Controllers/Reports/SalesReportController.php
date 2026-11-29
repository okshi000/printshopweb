<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Customer;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Carbon\Carbon;

/**
 * تقارير المبيعات
 * 
 * يتضمن: ملخص المبيعات، حسب العميل، حسب المنتج، الأكثر مبيعاً
 */
class SalesReportController extends Controller
{
    use ReportHelperTrait;

    /**
     * ملخص المبيعات
     */
    public function summary(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $invoices = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate]);

        $totalSales = (clone $invoices)->sum('total');
        $totalInvoices = (clone $invoices)->count();
        $averageInvoice = (clone $invoices)->avg('total') ?? 0;
        $paidAmount = (clone $invoices)->sum('paid_amount');
        $pendingAmount = (clone $invoices)->sum('remaining_amount');
        $discountAmount = (clone $invoices)->sum('discount');

        // مقارنة مع الفترة السابقة
        [$prevStartDate, $prevEndDate] = $this->previousPeriodDates($startDate, $endDate);

        $prevSales = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$prevStartDate, $prevEndDate])
            ->sum('total');

        $salesGrowth = $prevSales > 0
            ? round((($totalSales - $prevSales) / $prevSales) * 100, 2)
            : 0;

        // عدد العملاء النشطين
        $activeCustomers = Invoice::where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->distinct('customer_id')
            ->count('customer_id');

        return response()->json([
            'total_sales' => (float) $totalSales,
            'total_invoices' => (int) $totalInvoices,
            'average_invoice_value' => round((float) $averageInvoice, 2),
            'paid_amount' => (float) $paidAmount,
            'pending_amount' => (float) $pendingAmount,
            'discount_amount' => (float) $discountAmount,
            'sales_growth' => $salesGrowth,
            'growth_rate' => $salesGrowth,
            'active_customers' => (int) $activeCustomers,
            'period' => [
                'start' => $startDate,
                'end' => $endDate
            ]
        ]);
    }

    /**
     * المبيعات حسب العميل
     */
    public function byCustomer(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $limit = $request->input('limit', 50);

        $data = Customer::select(
                'customers.id as customer_id',
                'customers.name as customer_name',
                'customers.phone as customer_phone',
                DB::raw('SUM(invoices.total) as total_purchases'),
                DB::raw('SUM(invoices.paid_amount) as total_paid'),
                DB::raw('SUM(invoices.remaining_amount) as total_debt'),
                DB::raw('COUNT(invoices.id) as invoice_count'),
                DB::raw('MAX(invoices.invoice_date) as last_purchase_date'),
                DB::raw('AVG(invoices.total) as average_order_value')
            )
            ->join('invoices', 'customers.id', '=', 'invoices.customer_id')
            ->where('invoices.is_archived', false)
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled')
            ->whereBetween('invoices.invoice_date', [$startDate, $endDate])
            ->groupBy('customers.id', 'customers.name', 'customers.phone')
            ->orderByDesc('total_purchases')
            ->limit($limit)
            ->get();

        $total = $data->sum('total_purchases');

        $result = $data->map(function ($item) use ($total) {
            $totalPurchases = (float) $item->total_purchases;
            return [
                'customer_id' => (int) $item->customer_id,
                'customer_name' => $item->customer_name,
                'customer_phone' => $item->customer_phone,
                'total_purchases' => $totalPurchases,
                'total_paid' => (float) $item->total_paid,
                'total_debt' => (float) $item->total_debt,
                'invoice_count' => (int) $item->invoice_count,
                'last_purchase_date' => $item->last_purchase_date,
                'average_order_value' => round((float) $item->average_order_value, 2),
                'percentage' => $total > 0 ? round(($totalPurchases / $total) * 100, 2) : 0
            ];
        });

        return response()->json($result);
    }

    /**
     * المبيعات حسب المنتج
     */
    public function byProduct(Request $request)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $limit = $request->input('limit', 50);
        $canViewCosts = $request->user()->hasPermissionTo('invoices.view_costs');

        $data = Product::select(
                'products.id as product_id',
                'products.name as product_name',
                DB::raw('SUM(invoice_items.quantity) as quantity_sold'),
                DB::raw('SUM(invoice_items.total_price) as total_revenue'),
                DB::raw('SUM(invoice_items.profit) as total_profit'),
                DB::raw('AVG(invoice_items.unit_price) as average_price'),
                DB::raw('COUNT(DISTINCT invoices.id) as order_count')
            )
            ->join('invoice_items', 'products.id', '=', 'invoice_items.product_id')
            ->join('invoices', 'invoice_items.invoice_id', '=', 'invoices.id')
            ->where('invoices.is_archived', false)
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled')
            ->whereBetween('invoices.invoice_date', [$startDate, $endDate])
            ->groupBy('products.id', 'products.name')
            ->orderByDesc('total_revenue')
            ->limit($limit)
            ->get();

        $totalRevenueAll = $data->sum('total_revenue');

        $result = $data->map(function ($item) use ($totalRevenueAll, $canViewCosts) {
            $rev = (float) $item->total_revenue;
            $profit = (float) $item->total_profit;
            $margin = ($canViewCosts && $rev > 0) ? round(($profit / $rev) * 100, 2) : 0;

            return [
                'product_id' => (int) $item->product_id,
                'product_name' => $item->product_name,
                'quantity_sold' => (float) $item->quantity_sold,
                'total_revenue' => $rev,
                'revenue' => $rev,
                'profit_margin' => $margin,
                'average_price' => round((float) $item->average_price, 2),
                'order_count' => (int) $item->order_count,
                'percentage' => $totalRevenueAll > 0 ? round(($rev / $totalRevenueAll) * 100, 2) : 0
            ];
        });

        return response()->json($result);
    }

    /**
     * أفضل المنتجات مبيعاً
     */
    public function topProducts(Request $request)
    {
        $limit = $request->input('limit', 10);
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));
        $sortBy = $request->input('sort_by', 'revenue'); // quantity or revenue

        $orderColumn = $sortBy === 'quantity' ? 'quantity_sold' : 'total_revenue';

        $data = Product::select(
                'products.id as product_id',
                'products.name as product_name',
                DB::raw('SUM(invoice_items.quantity) as quantity_sold'),
                DB::raw('SUM(invoice_items.total_price) as total_revenue'),
                DB::raw('AVG(invoice_items.unit_price) as average_price')
            )
            ->join('invoice_items', 'products.id', '=', 'invoice_items.product_id')
            ->join('invoices', 'invoice_items.invoice_id', '=', 'invoices.id')
            ->where('invoices.is_archived', false)
            ->where('invoices.is_proforma', false)
            ->where('invoices.status', '!=', 'cancelled')
            ->whereBetween('invoices.invoice_date', [$startDate, $endDate])
            ->groupBy('products.id', 'products.name')
            ->orderByDesc($orderColumn)
            ->limit($limit)
            ->get();

        // إضافة الترتيب
        $result = $data->map(function ($item, $index) {
            $rev = (float) $item->total_revenue;
            return [
                'product_id' => (int) $item->product_id,
                'product_name' => $item->product_name,
                'quantity_sold' => (float) $item->quantity_sold,
                'total_revenue' => $rev,
                'revenue' => $rev,
                'average_price' => round((float) $item->average_price, 2),
                'rank' => $index + 1
            ];
        });

        return response()->json($result);
    }

    /**
     * اتجاه المبيعات
     */
    public function trend(Request $request)
    {
        $period = $request->input('period', 'monthly');
        $startDate = $request->input('start_date', Carbon::now()->subMonths(6)->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        $data = Invoice::selectRaw(
            $this->dateFormatExpr('invoice_date', $period) . " as period,\n" .
            "SUM(total) as sales,\n" .
            "COUNT(*) as invoice_count,\n" .
            "COUNT(DISTINCT customer_id) as customer_count,\n" .
            "AVG(total) as average_sale"
            )
            ->where('status', '!=', 'cancelled')
            ->whereBetween('invoice_date', [$startDate, $endDate])
            ->groupBy('period')
            ->orderBy('period')
            ->get()
            ->map(function ($item) {
                $sales = (float) $item->sales;
                return [
                    'period' => $item->period,
                    'sales' => $sales,
                    'total_sales' => $sales,
                    'invoice_count' => (int) $item->invoice_count,
                    'customer_count' => (int) $item->customer_count,
                    'average_sale' => round((float) $item->average_sale, 2),
                ];
            });

        return response()->json($data);
    }

    /**
     * إحصائيات سريعة
     */
    public function quickStats(Request $request)
    {
        $today = Carbon::today();
        $thisWeek = Carbon::now()->startOfWeek();
        $thisMonth = Carbon::now()->startOfMonth();

        $todaySales = Invoice::where('status', '!=', 'cancelled')->whereDate('invoice_date', $today)->sum('total');
        $weekSales = Invoice::where('status', '!=', 'cancelled')->whereBetween('invoice_date', [$thisWeek, $today])->sum('total');
        $monthSales = Invoice::where('status', '!=', 'cancelled')->whereBetween('invoice_date', [$thisMonth, $today])->sum('total');

        $todayInvoices = Invoice::where('status', '!=', 'cancelled')->whereDate('invoice_date', $today)->count();
        $weekInvoices = Invoice::where('status', '!=', 'cancelled')->whereBetween('invoice_date', [$thisWeek, $today])->count();
        $monthInvoices = Invoice::where('status', '!=', 'cancelled')->whereBetween('invoice_date', [$thisMonth, $today])->count();

        return response()->json([
            'today' => [
                'sales' => (float) $todaySales,
                'invoices' => $todayInvoices
            ],
            'this_week' => [
                'sales' => (float) $weekSales,
                'invoices' => $weekInvoices
            ],
            'this_month' => [
                'sales' => (float) $monthSales,
                'invoices' => $monthInvoices
            ]
        ]);
    }

    /**
     * تصدير التقرير
     */
    public function export(Request $request, string $type, ?string $format = null)
    {
        $startDate = $request->input('start_date', Carbon::now()->startOfMonth()->format('Y-m-d'));
        $endDate = $request->input('end_date', Carbon::now()->format('Y-m-d'));

        if ($type === 'by-customer') {
            $data = $this->byCustomer($request)->getData(true);
            $headers = ['العميل', 'الهاتف', 'إجمالي المشتريات', 'المدفوع', 'المتبقي', 'عدد الفواتير', 'متوسط الطلب', 'النسبة %'];
            $rows = array_map(fn($r) => [
                $r['customer_name'], $r['customer_phone'], $r['total_purchases'],
                $r['total_paid'], $r['total_debt'], $r['invoice_count'],
                $r['average_order_value'], $r['percentage'],
            ], $data);
        } elseif ($type === 'by-product') {
            $data = $this->byProduct($request)->getData(true);
            $headers = ['المنتج', 'الكمية المباعة', 'الإيرادات', 'هامش الربح %', 'متوسط السعر', 'عدد الطلبات', 'النسبة %'];
            $rows = array_map(fn($r) => [
                $r['product_name'], $r['quantity_sold'], $r['total_revenue'],
                $r['profit_margin'], $r['average_price'], $r['order_count'], $r['percentage'],
            ], $data);
        } else {
            $data = $this->trend($request)->getData(true);
            $headers = ['الفترة', 'المبيعات', 'عدد الفواتير', 'عدد العملاء', 'متوسط الفاتورة'];
            $rows = array_map(fn($r) => [
                $r['period'], $r['total_sales'], $r['invoice_count'],
                $r['customer_count'], $r['average_sale'],
            ], $data);
        }

        return $this->csvResponse("sales-{$type}-{$startDate}-to-{$endDate}", $headers, $rows);
    }
}
