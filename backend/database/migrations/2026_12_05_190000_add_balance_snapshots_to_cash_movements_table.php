<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('cash_movements', 'drawer_before')) {
            Schema::table('cash_movements', function (Blueprint $table) {
                $table->decimal('drawer_before', 12, 2)->nullable()->after('amount');
                $table->decimal('vault_before', 12, 2)->nullable()->after('drawer_before');
                $table->decimal('bank_before', 12, 2)->nullable()->after('vault_before');
                $table->decimal('drawer_after', 12, 2)->nullable()->after('bank_before');
                $table->decimal('vault_after', 12, 2)->nullable()->after('drawer_after');
                $table->decimal('bank_after', 12, 2)->nullable()->after('vault_after');
            });
        }

        // إعادة بناء الأرصدة التاريخية بدقة لجميع الحركات السابقة بالترتيب الزمني
        $incomeTypes = ['income', 'invoice_payment', 'debt_repayment', 'custody_return'];
        $outflowTypes = ['expense', 'withdrawal', 'supplier_payment', 'debt_created', 'custody_out'];

        $normalize = static function (?string $account): string {
            if (!$account || $account === 'cash' || $account === 'drawer') {
                return 'drawer';
            }
            if ($account === 'vault') {
                return 'vault';
            }
            if ($account === 'bank') {
                return 'bank';
            }
            return 'drawer';
        };

        $rows = DB::table('cash_movements')
            ->orderBy('movement_date', 'asc')
            ->orderBy('id', 'asc')
            ->get();

        $cur = ['drawer' => 0.0, 'vault' => 0.0, 'bank' => 0.0];

        foreach ($rows as $row) {
            $before = $cur;
            $type = (string) $row->movement_type;
            $src = $normalize($row->source);
            $dst = $row->destination ? $normalize($row->destination) : null;
            $amt = (float) $row->amount;

            if ($type === 'initial') {
                $cur[$src] = $amt;
            } elseif ($type === 'transfer') {
                $absAmt = abs($amt);
                $cur[$src] = round($cur[$src] - $absAmt, 2);
                if ($dst) {
                    $cur[$dst] = round($cur[$dst] + $absAmt, 2);
                }
            } elseif (in_array($type, $incomeTypes, true)) {
                $cur[$src] = round($cur[$src] + $amt, 2);
            } elseif (in_array($type, $outflowTypes, true)) {
                // دعم حركات التسوية السالبة القديمة المخزنة تحت نوع expense بقيمة سالبة
                $delta = $amt < 0 ? $amt : -$amt;
                $cur[$src] = round($cur[$src] + $delta, 2);
            } else {
                $cur[$src] = round($cur[$src] + $amt, 2);
            }

            DB::table('cash_movements')
                ->where('id', $row->id)
                ->update([
                    'drawer_before' => round($before['drawer'], 2),
                    'vault_before' => round($before['vault'], 2),
                    'bank_before' => round($before['bank'], 2),
                    'drawer_after' => round($cur['drawer'], 2),
                    'vault_after' => round($cur['vault'], 2),
                    'bank_after' => round($cur['bank'], 2),
                ]);
        }
    }

    public function down(): void
    {
        Schema::table('cash_movements', function (Blueprint $table) {
            $cols = array_filter([
                'drawer_before',
                'vault_before',
                'bank_before',
                'drawer_after',
                'vault_after',
                'bank_after',
            ], fn($c) => Schema::hasColumn('cash_movements', $c));

            if (!empty($cols)) {
                $table->dropColumn($cols);
            }
        });
    }
};
