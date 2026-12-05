<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\CashBalance;
use App\Models\CashMovement;
use App\Models\Custody;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class CashController extends Controller
{
    private function computeLedgerReconciliation(CashBalance $balance): array
    {
        $allAsc = CashMovement::query()
            ->orderBy('movement_date', 'asc')
            ->orderBy('id', 'asc')
            ->get();

        $cur = ['drawer' => 0.0, 'vault' => 0.0, 'bank' => 0.0];
        foreach ($allAsc as $m) {
            $type = (string) $m->movement_type;
            $src = CashMovement::normalizeAccount($m->source);
            if ($type === 'initial') {
                $cur[$src] = (float) $m->amount;
            } else {
                $delta = CashMovement::computeDelta(
                    $type,
                    $m->source,
                    $m->destination,
                    (float) $m->amount
                );
                $cur['drawer'] = round($cur['drawer'] + $delta['drawer'], 2);
                $cur['vault'] = round($cur['vault'] + $delta['vault'], 2);
                $cur['bank'] = round($cur['bank'] + $delta['bank'], 2);
            }
        }

        $actual = [
            'drawer' => round((float) ($balance->drawer_balance ?? 0), 2),
            'vault' => round((float) ($balance->vault_balance ?? 0), 2),
            'bank' => round((float) ($balance->bank_balance ?? 0), 2),
        ];
        $actual['total'] = round($actual['drawer'] + $actual['vault'] + $actual['bank'], 2);

        $expected = [
            'drawer' => round($cur['drawer'], 2),
            'vault' => round($cur['vault'], 2),
            'bank' => round($cur['bank'], 2),
            'total' => round($cur['drawer'] + $cur['vault'] + $cur['bank'], 2),
        ];

        $diff = [
            'drawer' => round($actual['drawer'] - $expected['drawer'], 2),
            'vault' => round($actual['vault'] - $expected['vault'], 2),
            'bank' => round($actual['bank'] - $expected['bank'], 2),
            'total' => round($actual['total'] - $expected['total'], 2),
        ];

        $isSynced = abs($diff['drawer']) < 0.01
            && abs($diff['vault']) < 0.01
            && abs($diff['bank']) < 0.01;

        return [
            'is_synced' => $isSynced,
            'expected' => $expected,
            'actual' => $actual,
            'diff' => $diff,
            'movements_count' => $allAsc->count(),
        ];
    }

    /**
     * حساب الأرصدة قبل وبعد لكل حركة في كامل السجل انطلاقاً من الرصيد الحالي الفعلي
     * لضمان استمرار تطابق السلسلة الزمنية حتى لو تم تصفية السجل أو تعديل حركة سابقة.
     */
    private function buildBalanceTimelineMap(CashBalance $balance): array
    {
        $allDesc = CashMovement::query()
            ->orderBy('movement_date', 'desc')
            ->orderBy('id', 'desc')
            ->get();

        $cur = [
            'drawer' => round((float) ($balance->drawer_balance ?? 0), 2),
            'vault' => round((float) ($balance->vault_balance ?? 0), 2),
            'bank' => round((float) ($balance->bank_balance ?? 0), 2),
        ];

        $map = [];
        foreach ($allDesc as $m) {
            $type = (string) $m->movement_type;
            $after = $cur;

            if ($type === 'initial' && $m->drawer_before !== null && $m->drawer_after !== null) {
                $after = [
                    'drawer' => round((float) $m->drawer_after, 2),
                    'vault' => round((float) $m->vault_after, 2),
                    'bank' => round((float) $m->bank_after, 2),
                ];
                $before = [
                    'drawer' => round((float) $m->drawer_before, 2),
                    'vault' => round((float) $m->vault_before, 2),
                    'bank' => round((float) $m->bank_before, 2),
                ];
            } else {
                $delta = CashMovement::computeDelta(
                    $type,
                    $m->source,
                    $m->destination,
                    (float) $m->amount
                );
                $before = [
                    'drawer' => round($after['drawer'] - $delta['drawer'], 2),
                    'vault' => round($after['vault'] - $delta['vault'], 2),
                    'bank' => round($after['bank'] - $delta['bank'], 2),
                ];
            }

            $deltaOut = [
                'drawer' => round($after['drawer'] - $before['drawer'], 2),
                'vault' => round($after['vault'] - $before['vault'], 2),
                'bank' => round($after['bank'] - $before['bank'], 2),
                'total' => round(
                    ($after['drawer'] + $after['vault'] + $after['bank'])
                    - ($before['drawer'] + $before['vault'] + $before['bank']),
                    2
                ),
            ];

            $map[$m->id] = [
                'before' => [
                    'drawer' => $before['drawer'],
                    'vault' => $before['vault'],
                    'bank' => $before['bank'],
                    'total' => round($before['drawer'] + $before['vault'] + $before['bank'], 2),
                ],
                'after' => [
                    'drawer' => $after['drawer'],
                    'vault' => $after['vault'],
                    'bank' => $after['bank'],
                    'total' => round($after['drawer'] + $after['vault'] + $after['bank'], 2),
                ],
                'delta' => $deltaOut,
            ];

            $cur = $before;
        }

        return $map;
    }

    private function buildFilteredMovementsQuery(Request $request): Builder
    {
        $query = CashMovement::query();

        if ($request->filled('movement_type') && $request->movement_type !== 'all') {
            $type = (string) $request->movement_type;
            if (in_array($type, ['invoice_payment', 'supplier_payment', 'debt_repayment', 'debt_created'], true)) {
                $query->where(function ($q) use ($type) {
                    $q->where('movement_type', $type)
                      ->orWhere('reference_type', $type);
                });
            } elseif ($type === 'expense') {
                $query->where('movement_type', 'expense')
                      ->where(function ($q) {
                          $q->whereNull('reference_type')
                            ->orWhereIn('reference_type', ['expense', 'custody']);
                      });
            } else {
                $query->where('movement_type', $type);
            }
        }

        if ($request->filled('source') && $request->source !== 'all') {
            $src = (string) $request->source;
            if ($src === 'cash') {
                $query->where(function ($q) {
                    $q->whereIn('source', ['cash', 'drawer', 'vault'])
                      ->orWhereIn('destination', ['cash', 'drawer', 'vault']);
                });
            } elseif ($src === 'drawer') {
                $query->where(function ($q) {
                    $q->whereIn('source', ['drawer', 'cash'])
                      ->orWhereIn('destination', ['drawer', 'cash']);
                });
            } else {
                $query->where(function ($q) use ($src) {
                    $q->where('source', $src)
                      ->orWhere('destination', $src);
                });
            }
        }

        if ($request->filled('date_from')) {
            $query->whereDate('movement_date', '>=', $request->date_from);
        }

        if ($request->filled('date_to')) {
            $query->whereDate('movement_date', '<=', $request->date_to);
        }

        if ($request->filled('search')) {
            $search = trim((string) $request->search);
            $query->where(function ($q) use ($search) {
                $q->where('description', 'like', "%{$search}%")
                  ->orWhere('reference_type', 'like', "%{$search}%")
                  ->orWhere('amount', 'like', "%{$search}%")
                  ->orWhere('id', ltrim($search, '#'));
            });
        }

        return $query;
    }

    public function balance(): JsonResponse
    {
        $balance = CashBalance::getBalance();

        $openCustodiesTotal = (float) Custody::where('status', 'open')->sum('amount');
        $openCustodiesCount = (int) Custody::where('status', 'open')->count();

        $drawer = (float) ($balance->drawer_balance ?? 0);
        $vault = (float) ($balance->vault_balance ?? 0);
        $bank = (float) ($balance->bank_balance ?? 0);
        $cash = $drawer + $vault;
        $total = $cash + $bank;

        $today = Carbon::today()->toDateString();
        $todayRows = CashMovement::whereDate('movement_date', $today)->get();
        $todayIn = 0.0;
        $todayOut = 0.0;
        foreach ($todayRows as $row) {
            $delta = CashMovement::computeDelta(
                (string) $row->movement_type,
                $row->source,
                $row->destination,
                (float) $row->amount
            );
            $net = $delta['drawer'] + $delta['vault'] + $delta['bank'];
            if ($net > 0) {
                $todayIn += $net;
            } elseif ($net < 0) {
                $todayOut += abs($net);
            }
        }

        return response()->json([
            'drawer_balance' => $drawer,
            'vault_balance' => $vault,
            'bank_balance' => $bank,
            'cash_balance' => $cash,
            'total_balance' => $total,
            'open_custodies_total' => $openCustodiesTotal,
            'open_custodies_count' => $openCustodiesCount,
            'today_in' => round($todayIn, 2),
            'today_out' => round($todayOut, 2),
            'ledger_reconciliation' => $this->computeLedgerReconciliation($balance),
        ]);
    }

    public function movements(Request $request): JsonResponse
    {
        $balance = CashBalance::getBalance();
        $timelineMap = $this->buildBalanceTimelineMap($balance);
        $query = $this->buildFilteredMovementsQuery($request);

        $allFiltered = (clone $query)->get();
        $filteredInflows = 0.0;
        $filteredOutflows = 0.0;
        $filteredTransfers = 0.0;

        foreach ($allFiltered as $m) {
            if ($m->movement_type === 'transfer') {
                $filteredTransfers += abs((float) $m->amount);
            } else {
                $delta = CashMovement::computeDelta(
                    (string) $m->movement_type,
                    $m->source,
                    $m->destination,
                    (float) $m->amount
                );
                $net = $delta['drawer'] + $delta['vault'] + $delta['bank'];
                if ($net > 0) {
                    $filteredInflows += $net;
                } elseif ($net < 0) {
                    $filteredOutflows += abs($net);
                }
            }
        }

        $movements = $query->orderBy('movement_date', 'desc')
            ->orderBy('id', 'desc')
            ->paginate((int) ($request->per_page ?? 15));

        $movements->getCollection()->transform(function (CashMovement $m) use ($timelineMap) {
            $snap = $timelineMap[$m->id] ?? null;
            if (!$snap) {
                $snap = [
                    'before' => [
                        'drawer' => (float) ($m->drawer_before ?? 0),
                        'vault' => (float) ($m->vault_before ?? 0),
                        'bank' => (float) ($m->bank_before ?? 0),
                        'total' => (float) (($m->drawer_before ?? 0) + ($m->vault_before ?? 0) + ($m->bank_before ?? 0)),
                    ],
                    'after' => [
                        'drawer' => (float) ($m->drawer_after ?? 0),
                        'vault' => (float) ($m->vault_after ?? 0),
                        'bank' => (float) ($m->bank_after ?? 0),
                        'total' => (float) (($m->drawer_after ?? 0) + ($m->vault_after ?? 0) + ($m->bank_after ?? 0)),
                    ],
                    'delta' => [
                        'drawer' => 0.0,
                        'vault' => 0.0,
                        'bank' => 0.0,
                        'total' => 0.0,
                    ],
                ];
            }

            $m->setAttribute('balances', $snap);
            return $m;
        });

        $payload = $movements->toArray();
        $payload['filtered_summary'] = [
            'count' => $allFiltered->count(),
            'total_inflows' => round($filteredInflows, 2),
            'total_outflows' => round($filteredOutflows, 2),
            'total_transfers' => round($filteredTransfers, 2),
            'net_change' => round($filteredInflows - $filteredOutflows, 2),
        ];
        $payload['ledger_reconciliation'] = $this->computeLedgerReconciliation($balance);

        return response()->json($payload);
    }

    public function exportMovements(Request $request): StreamedResponse
    {
        $balance = CashBalance::getBalance();
        $timelineMap = $this->buildBalanceTimelineMap($balance);
        $rows = $this->buildFilteredMovementsQuery($request)
            ->orderBy('movement_date', 'desc')
            ->orderBy('id', 'desc')
            ->get();

        $date = Carbon::now()->format('Y-m-d');

        return response()->streamDownload(function () use ($rows, $timelineMap) {
            $handle = fopen('php://output', 'w');
            fwrite($handle, "\xEF\xBB\xBF");
            fputcsv($handle, [
                'رقم الحركة',
                'التاريخ والوقت',
                'نوع الحركة',
                'المصدر',
                'الوجهة',
                'المبلغ',
                'البيان',
                'الدرج قبل',
                'الدرج بعد',
                'الخزينة قبل',
                'الخزينة بعد',
                'المصرف قبل',
                'المصرف بعد',
                'الإجمالي قبل',
                'الإجمالي بعد',
            ]);

            foreach ($rows as $m) {
                $b = $timelineMap[$m->id]['before'] ?? ['drawer' => 0, 'vault' => 0, 'bank' => 0, 'total' => 0];
                $a = $timelineMap[$m->id]['after'] ?? ['drawer' => 0, 'vault' => 0, 'bank' => 0, 'total' => 0];

                fputcsv($handle, [
                    $m->id,
                    $m->movement_date?->format('Y-m-d H:i:s') ?? (string) $m->created_at,
                    $m->movement_type,
                    $m->source,
                    $m->destination ?? '',
                    (float) $m->amount,
                    $m->description ?? '',
                    $b['drawer'],
                    $a['drawer'],
                    $b['vault'],
                    $a['vault'],
                    $b['bank'],
                    $a['bank'],
                    $b['total'],
                    $a['total'],
                ]);
            }

            fclose($handle);
        }, "cash-movements-{$date}.csv", [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    public function transfer(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => 'required|in:drawer,vault,bank,cash',
            'to' => 'required|in:drawer,vault,bank,cash|different:from',
            'amount' => 'required|numeric|min:0.01',
            'notes' => 'nullable|string|max:500',
        ]);

        $from = $validated['from'] === 'cash' ? 'drawer' : $validated['from'];
        $to = $validated['to'] === 'cash' ? 'drawer' : $validated['to'];
        $amount = (float) $validated['amount'];
        $notes = $validated['notes'] ?? null;

        DB::transaction(function () use ($from, $to, $amount, $notes) {
            CashBalance::transfer($from, $to, $amount, $notes);

            $fromLabel = match($from) {
                'drawer' => 'درج المكتب',
                'vault' => 'الخزينة الرئيسية',
                'bank' => 'حساب البنك',
                default => $from,
            };
            $toLabel = match($to) {
                'drawer' => 'درج المكتب',
                'vault' => 'الخزينة الرئيسية',
                'bank' => 'حساب البنك',
                default => $to,
            };

            ActivityLog::log(
                'other',
                'cash',
                "تحويل داخلي بقيمة {$amount} د.ل من {$fromLabel} إلى {$toLabel}" . ($notes ? " ({$notes})" : '')
            );
        });

        return response()->json([
            'message' => 'تم التحويل الداخلي بنجاح',
            'balance' => CashBalance::getBalance(),
        ]);
    }

    public function setInitial(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'drawer_balance' => 'nullable|numeric|min:0',
            'vault_balance' => 'nullable|numeric|min:0',
            'bank_balance' => 'nullable|numeric|min:0',
            'cash_balance' => 'nullable|numeric|min:0',
        ]);

        $drawer = isset($validated['drawer_balance']) ? (float)$validated['drawer_balance'] : (float)($validated['cash_balance'] ?? 0);
        $vault = isset($validated['vault_balance']) ? (float)$validated['vault_balance'] : 0;
        $bank = isset($validated['bank_balance']) ? (float)$validated['bank_balance'] : 0;

        $balance = DB::transaction(function () use ($drawer, $vault, $bank) {
            $balance = CashBalance::getBalance();
            $oldDrawer = (float) ($balance->drawer_balance ?? 0);
            $oldVault = (float) ($balance->vault_balance ?? 0);
            $oldBank = (float) ($balance->bank_balance ?? 0);

            $balance->update([
                'drawer_balance' => $drawer,
                'vault_balance' => $vault,
                'bank_balance' => $bank,
                'cash_balance' => $drawer + $vault,
            ]);

            CashMovement::create([
                'movement_type' => 'initial',
                'source' => 'drawer',
                'amount' => $drawer,
                'drawer_before' => $oldDrawer,
                'vault_before' => $oldVault,
                'bank_before' => $oldBank,
                'drawer_after' => $drawer,
                'vault_after' => $oldVault,
                'bank_after' => $oldBank,
                'description' => 'تعيين الرصيد الافتتاحي لدرج المكتب',
                'movement_date' => now(),
            ]);

            CashMovement::create([
                'movement_type' => 'initial',
                'source' => 'vault',
                'amount' => $vault,
                'drawer_before' => $drawer,
                'vault_before' => $oldVault,
                'bank_before' => $oldBank,
                'drawer_after' => $drawer,
                'vault_after' => $vault,
                'bank_after' => $oldBank,
                'description' => 'تعيين الرصيد الافتتاحي للخزينة الرئيسية',
                'movement_date' => now(),
            ]);

            CashMovement::create([
                'movement_type' => 'initial',
                'source' => 'bank',
                'amount' => $bank,
                'drawer_before' => $drawer,
                'vault_before' => $vault,
                'bank_before' => $oldBank,
                'drawer_after' => $drawer,
                'vault_after' => $vault,
                'bank_after' => $bank,
                'description' => 'تعيين الرصيد الافتتاحي للبنك',
                'movement_date' => now(),
            ]);

            ActivityLog::log('other', 'cash', 'تعيين الأرصدة الافتتاحية للخزينة والدرج والبنك');

            return $balance;
        });

        return response()->json([
            'message' => 'تم تعيين الأرصدة الافتتاحية بنجاح',
            'balance' => $balance->fresh(),
        ]);
    }

    public function adjust(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'source' => 'required|in:drawer,vault,bank,cash',
            'amount' => 'required|numeric',
            'description' => 'required|string|max:500',
        ]);

        $source = $validated['source'] === 'cash' ? 'drawer' : $validated['source'];
        $amount = (float) $validated['amount'];
        $description = $validated['description'];

        DB::transaction(function () use ($source, $amount, $description) {
            CashBalance::updateBalance($source, $amount);

            $movementType = $amount >= 0 ? 'income' : 'expense';

            $sourceLabel = match($source) {
                'drawer' => 'درج المكتب',
                'vault' => 'الخزينة الرئيسية',
                'bank' => 'حساب البنك',
                default => $source,
            };

            CashMovement::create([
                'movement_type' => $movementType,
                'source' => $source,
                'amount' => abs($amount),
                'description' => "تسوية ({$sourceLabel}): {$description}",
                'movement_date' => now(),
            ]);

            ActivityLog::log('other', 'cash', "تسوية رصيد {$sourceLabel}: {$description} بمبلغ {$amount}");
        });

        return response()->json([
            'message' => 'تم تسوية الرصيد بنجاح',
            'balance' => CashBalance::getBalance(),
        ]);
    }
}
