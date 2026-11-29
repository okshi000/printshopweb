<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CashBalance;
use App\Models\Expense;
use App\Models\ExpenseType;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ExpenseController extends Controller
{
    private function buildFilteredQuery(Request $request): Builder
    {
        $query = Expense::with(['expenseType', 'custody:id,employee_name,status']);

        if ($request->filled('expense_type_id') && $request->expense_type_id !== 'all') {
            $query->where('expense_type_id', $request->expense_type_id);
        }

        if ($request->filled('date_from')) {
            $query->whereDate('expense_date', '>=', $request->date_from);
        }

        if ($request->filled('date_to')) {
            $query->whereDate('expense_date', '<=', $request->date_to);
        }

        if ($request->filled('payment_method') && $request->payment_method !== 'all') {
            if ($request->payment_method === 'drawer' || $request->payment_method === 'cash') {
                $query->whereIn('payment_method', ['drawer', 'cash']);
            } else {
                $query->where('payment_method', $request->payment_method);
            }
        }

        if ($request->filled('source_type') && $request->source_type !== 'all') {
            if ($request->source_type === 'custody') {
                $query->whereNotNull('custody_id');
            } elseif ($request->source_type === 'direct') {
                $query->whereNull('custody_id');
            }
        }

        if ($request->filled('search')) {
            $search = trim((string) $request->search);
            $query->where(function ($q) use ($search) {
                $q->where('notes', 'like', "%{$search}%")
                  ->orWhereHas('expenseType', function ($tq) use ($search) {
                      $tq->where('name', 'like', "%{$search}%");
                  })
                  ->orWhereHas('custody', function ($cq) use ($search) {
                      $cq->where('employee_name', 'like', "%{$search}%");
                  });
            });
        }

        return $query;
    }

    public function index(Request $request): JsonResponse
    {
        $query = $this->buildFilteredQuery($request);

        $filteredTotal = (float) (clone $query)->sum('amount');
        $filteredCount = (int) (clone $query)->count();

        $allowedSorts = ['expense_date', 'amount', 'created_at', 'id'];
        $sortBy = in_array($request->input('sort_by'), $allowedSorts, true)
            ? $request->input('sort_by')
            : 'expense_date';
        $sortDir = strtolower((string) $request->input('sort_dir', 'desc')) === 'asc' ? 'asc' : 'desc';

        $expenses = $query->orderBy($sortBy, $sortDir)
            ->orderBy('id', 'desc')
            ->paginate((int) $request->input('per_page', 15));

        $payload = $expenses->toArray();
        $payload['filtered_summary'] = [
            'total_amount' => round($filteredTotal, 2),
            'count' => $filteredCount,
            'average_amount' => $filteredCount > 0 ? round($filteredTotal / $filteredCount, 2) : 0.0,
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

        $overallTotal = (float) Expense::sum('amount');
        $overallCount = (int) Expense::count();
        $todayTotal = (float) Expense::whereDate('expense_date', $today)->sum('amount');
        $todayCount = (int) Expense::whereDate('expense_date', $today)->count();
        $weekTotal = (float) Expense::whereBetween('expense_date', [$weekStart, $today])->sum('amount');
        $weekCount = (int) Expense::whereBetween('expense_date', [$weekStart, $today])->count();
        $monthTotal = (float) Expense::whereBetween('expense_date', [$monthStart, $monthEnd])->sum('amount');
        $monthCount = (int) Expense::whereBetween('expense_date', [$monthStart, $monthEnd])->count();
        $prevMonthTotal = (float) Expense::whereBetween('expense_date', [$prevMonthStart, $prevMonthEnd])->sum('amount');

        $monthGrowth = $prevMonthTotal > 0
            ? round((($monthTotal - $prevMonthTotal) / $prevMonthTotal) * 100, 2)
            : 0.0;

        $filteredQuery = $this->buildFilteredQuery($request);
        $filteredTotal = (float) (clone $filteredQuery)->sum('amount');
        $filteredCount = (int) (clone $filteredQuery)->count();
        $directTotal = (float) (clone $filteredQuery)->whereNull('custody_id')->sum('amount');
        $custodyTotal = (float) (clone $filteredQuery)->whereNotNull('custody_id')->sum('amount');

        // توزيع حسب طريقة الدفع للفترة/الفلاتر الحالية
        $methodRows = (clone $filteredQuery)
            ->reorder()
            ->selectRaw("COALESCE(payment_method, 'drawer') as method, SUM(amount) as total, COUNT(*) as count")
            ->groupBy('method')
            ->get();

        $byMethodMap = [
            'drawer' => ['method' => 'drawer', 'label' => 'درج المكتب', 'amount' => 0.0, 'count' => 0],
            'vault' => ['method' => 'vault', 'label' => 'الخزينة الرئيسية', 'amount' => 0.0, 'count' => 0],
            'bank' => ['method' => 'bank', 'label' => 'حساب البنك', 'amount' => 0.0, 'count' => 0],
        ];
        foreach ($methodRows as $row) {
            $norm = Expense::normalizeMethod($row->method);
            if (!isset($byMethodMap[$norm])) {
                $byMethodMap[$norm] = [
                    'method' => $norm,
                    'label' => Expense::methodLabel($norm),
                    'amount' => 0.0,
                    'count' => 0,
                ];
            }
            $byMethodMap[$norm]['amount'] += (float) $row->total;
            $byMethodMap[$norm]['count'] += (int) $row->count;
        }

        // توزيع حسب نوع المصروف للفلاتر الحالية
        $byTypeRows = (clone $filteredQuery)
            ->reorder()
            ->join('expense_types', 'expenses.expense_type_id', '=', 'expense_types.id')
            ->selectRaw('expense_types.id as type_id, expense_types.name as type_name, SUM(expenses.amount) as amount, COUNT(expenses.id) as count')
            ->groupBy('expense_types.id', 'expense_types.name')
            ->orderByDesc('amount')
            ->get()
            ->map(function ($row) use ($filteredTotal) {
                $amt = (float) $row->amount;
                return [
                    'type_id' => (int) $row->type_id,
                    'type_name' => $row->type_name,
                    'amount' => $amt,
                    'count' => (int) $row->count,
                    'percentage' => $filteredTotal > 0 ? round(($amt / $filteredTotal) * 100, 1) : 0.0,
                ];
            })
            ->values();

        $balance = CashBalance::getBalance();
        $drawer = (float) ($balance->drawer_balance ?? 0);
        $vault = (float) ($balance->vault_balance ?? 0);
        $bank = (float) ($balance->bank_balance ?? 0);

        return response()->json([
            'overall_total' => round($overallTotal, 2),
            'overall_count' => $overallCount,
            'today_total' => round($todayTotal, 2),
            'today_count' => $todayCount,
            'week_total' => round($weekTotal, 2),
            'week_count' => $weekCount,
            'month_total' => round($monthTotal, 2),
            'month_count' => $monthCount,
            'prev_month_total' => round($prevMonthTotal, 2),
            'month_growth' => $monthGrowth,
            'filtered_total' => round($filteredTotal, 2),
            'filtered_count' => $filteredCount,
            'filtered_average' => $filteredCount > 0 ? round($filteredTotal / $filteredCount, 2) : 0.0,
            'direct_total' => round($directTotal, 2),
            'custody_total' => round($custodyTotal, 2),
            'by_method' => array_values($byMethodMap),
            'by_type' => $byTypeRows,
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
            'expense_type_id' => 'required|exists:expense_types,id',
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'required|in:drawer,vault,bank,cash',
            'expense_date' => 'required|date',
            'notes' => 'nullable|string|max:2000',
            'attachment' => 'nullable|file|mimes:jpeg,png,jpg,webp,pdf|max:5120',
        ]);

        $validated['payment_method'] = Expense::normalizeMethod($validated['payment_method']);

        $expense = DB::transaction(function () use ($request, $validated) {
            if ($request->hasFile('attachment')) {
                $validated['attachment'] = $request->file('attachment')->store('expenses', 'public');
            } else {
                unset($validated['attachment']);
            }

            $expense = Expense::create($validated);
            $expense->load(['expenseType', 'custody:id,employee_name,status']);

            $methodLabel = Expense::methodLabel($expense->payment_method);
            ActivityLog::log(
                'create',
                'expenses',
                "إضافة مصروف ({$expense->expenseType?->name}) بمبلغ {$expense->amount} د.ل من {$methodLabel}",
                $expense->id
            );

            return $expense;
        });

        return response()->json([
            'expense' => $expense,
            'data' => $expense,
            'balance' => CashBalance::getBalance(),
            'message' => 'تم إضافة المصروف وخصمه من الخزينة بنجاح',
        ], 201);
    }

    public function show(Expense $expense): JsonResponse
    {
        return response()->json($expense->load(['expenseType', 'custody:id,employee_name,status']));
    }

    public function update(Request $request, Expense $expense): JsonResponse
    {
        $validated = $request->validate([
            'expense_type_id' => 'required|exists:expense_types,id',
            'amount' => 'required|numeric|min:0.01',
            'payment_method' => 'required|in:drawer,vault,bank,cash',
            'expense_date' => 'required|date',
            'notes' => 'nullable|string|max:2000',
            'attachment' => 'nullable|file|mimes:jpeg,png,jpg,webp,pdf|max:5120',
            'remove_attachment' => 'nullable|boolean',
        ]);

        $newMethod = Expense::normalizeMethod($validated['payment_method']);
        $oldMethod = Expense::normalizeMethod($expense->payment_method);

        if ($expense->custody_id) {
            if (abs((float) $validated['amount'] - (float) $expense->amount) > 0.001 || $newMethod !== $oldMethod) {
                return response()->json([
                    'message' => 'لا يمكن تعديل مبلغ أو حساب الدفع لمصروف مرتبط بتسوية عهدة.',
                ], 422);
            }
        }

        $validated['payment_method'] = $newMethod;

        $updated = DB::transaction(function () use ($request, $expense, $validated) {
            if ($request->boolean('remove_attachment') && $expense->attachment) {
                if (Storage::disk('public')->exists($expense->attachment)) {
                    Storage::disk('public')->delete($expense->attachment);
                }
                $validated['attachment'] = null;
            } elseif ($request->hasFile('attachment')) {
                if ($expense->attachment && Storage::disk('public')->exists($expense->attachment)) {
                    Storage::disk('public')->delete($expense->attachment);
                }
                $validated['attachment'] = $request->file('attachment')->store('expenses', 'public');
            } else {
                unset($validated['attachment']);
            }
            unset($validated['remove_attachment']);

            $oldAmount = (float) $expense->amount;
            $expense->update($validated);
            $expense->load(['expenseType', 'custody:id,employee_name,status']);

            $methodLabel = Expense::methodLabel($expense->payment_method);
            ActivityLog::log(
                'update',
                'expenses',
                "تعديل مصروف #{$expense->id} ({$expense->expenseType?->name}) من {$oldAmount} إلى {$expense->amount} د.ل ({$methodLabel})",
                $expense->id
            );

            return $expense;
        });

        return response()->json([
            'expense' => $updated,
            'data' => $updated,
            'balance' => CashBalance::getBalance(),
            'message' => 'تم تحديث المصروف ومزامنة الخزينة بنجاح',
        ]);
    }

    public function destroy(Expense $expense): JsonResponse
    {
        if ($expense->custody_id) {
            return response()->json([
                'message' => 'هذا المصروف مرتبط بتسوية عهدة موظف ولا يمكن حذفه مباشرة للحفاظ على تطابق العهد والخزنة.',
            ], 422);
        }

        DB::transaction(function () use ($expense) {
            $amount = (float) $expense->amount;
            $typeName = $expense->expenseType?->name ?? 'مصروف';
            $methodLabel = Expense::methodLabel($expense->payment_method);
            $expenseId = $expense->id;

            $expense->delete();

            ActivityLog::log(
                'delete',
                'expenses',
                "حذف مصروف ({$typeName}) بمبلغ {$amount} د.ل وإرجاع المبلغ إلى {$methodLabel}",
                $expenseId
            );
        });

        return response()->json([
            'message' => 'تم حذف المصروف وإرجاع المبلغ إلى الخزينة بنجاح',
            'balance' => CashBalance::getBalance(),
        ]);
    }

    public function export(Request $request): StreamedResponse
    {
        $expenses = $this->buildFilteredQuery($request)
            ->orderBy('expense_date', 'desc')
            ->orderBy('id', 'desc')
            ->get();

        $date = Carbon::now()->format('Y-m-d');

        return response()->streamDownload(function () use ($expenses) {
            $handle = fopen('php://output', 'w');
            fwrite($handle, "\xEF\xBB\xBF");
            fputcsv($handle, [
                'رقم المصروف',
                'التاريخ',
                'النوع',
                'طريقة الدفع',
                'المصدر',
                'المبلغ',
                'البيان والملاحظات',
            ]);

            foreach ($expenses as $exp) {
                fputcsv($handle, [
                    $exp->id,
                    $exp->expense_date?->format('Y-m-d'),
                    $exp->expenseType?->name ?? 'غير مصنف',
                    Expense::methodLabel($exp->payment_method),
                    $exp->custody ? "عهدة: {$exp->custody->employee_name}" : 'مصروف مباشر',
                    (float) $exp->amount,
                    $exp->notes ?? '',
                ]);
            }

            fclose($handle);
        }, "expenses-{$date}.csv", [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    // Expense Types
    public function types(): JsonResponse
    {
        $types = ExpenseType::withCount('expenses')
            ->withSum('expenses', 'amount')
            ->orderBy('name')
            ->get();

        return response()->json($types);
    }

    public function storeType(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:100|unique:expense_types,name',
            'description' => 'nullable|string',
            'is_active' => 'nullable|boolean',
        ]);

        $validated['is_active'] = $request->has('is_active') ? $request->boolean('is_active') : true;

        $type = ExpenseType::create($validated);

        ActivityLog::log('create', 'expense_types', "إضافة نوع مصروف: {$type->name}", $type->id);

        return response()->json($type, 201);
    }

    public function updateType(Request $request, ExpenseType $expenseType): JsonResponse
    {
        $validated = $request->validate([
            'name' => 'required|string|max:100|unique:expense_types,name,' . $expenseType->id,
            'description' => 'nullable|string',
            'is_active' => 'boolean',
        ]);

        $expenseType->update($validated);

        ActivityLog::log('update', 'expense_types', "تحديث نوع مصروف: {$expenseType->name}", $expenseType->id);

        return response()->json($expenseType);
    }

    public function destroyType(ExpenseType $expenseType): JsonResponse
    {
        if ($expenseType->expenses()->exists()) {
            return response()->json([
                'message' => 'لا يمكن حذف هذا النوع لوجود مصروفات مرتبطة به',
            ], 422);
        }

        $typeName = $expenseType->name;
        $expenseType->delete();

        ActivityLog::log('delete', 'expense_types', "حذف نوع مصروف: {$typeName}");

        return response()->json(['message' => 'تم حذف نوع المصروف بنجاح']);
    }
}
