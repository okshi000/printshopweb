<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CashMovement extends Model
{
    public const INCOME_TYPES = [
        'income',
        'invoice_payment',
        'debt_repayment',
        'custody_return',
    ];

    public const OUTFLOW_TYPES = [
        'expense',
        'withdrawal',
        'supplier_payment',
        'debt_created',
        'custody_out',
    ];

    protected $fillable = [
        'movement_type',
        'source',
        'destination',
        'amount',
        'drawer_before',
        'vault_before',
        'bank_before',
        'drawer_after',
        'vault_after',
        'bank_after',
        'reference_type',
        'reference_id',
        'description',
        'movement_date',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'drawer_before' => 'decimal:2',
        'vault_before' => 'decimal:2',
        'bank_before' => 'decimal:2',
        'drawer_after' => 'decimal:2',
        'vault_after' => 'decimal:2',
        'bank_after' => 'decimal:2',
        'movement_date' => 'datetime',
    ];

    public static function normalizeAccount(?string $account): string
    {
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
    }

    /**
     * حساب صافي التغير على كل صندوق من الصناديق الثلاثة لهذه الحركة.
     *
     * @return array{drawer: float, vault: float, bank: float}
     */
    public static function computeDelta(
        string $type,
        ?string $source,
        ?string $destination,
        float $amount
    ): array {
        $delta = ['drawer' => 0.0, 'vault' => 0.0, 'bank' => 0.0];
        $src = static::normalizeAccount($source);
        $dst = $destination ? static::normalizeAccount($destination) : null;

        if ($type === 'transfer') {
            $absAmt = abs($amount);
            $delta[$src] -= $absAmt;
            if ($dst) {
                $delta[$dst] += $absAmt;
            }
        } elseif (in_array($type, self::INCOME_TYPES, true)) {
            $delta[$src] += $amount;
        } elseif (in_array($type, self::OUTFLOW_TYPES, true)) {
            // معالجة التسويات السالبة القديمة المخزنة تحت نوع expense بقيمة سالبة
            $signed = $amount < 0 ? $amount : -$amount;
            $delta[$src] += $signed;
        } elseif ($type !== 'initial') {
            $delta[$src] += $amount;
        }

        return [
            'drawer' => round($delta['drawer'], 2),
            'vault' => round($delta['vault'], 2),
            'bank' => round($delta['bank'], 2),
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (CashMovement $movement) {
            if (!$movement->movement_date) {
                $movement->movement_date = now();
            }

            // التقاط الأرصدة الحالية (بعد التحديث) وحساب الأرصدة قبل الحركة تلقائياً
            if ($movement->drawer_after === null || $movement->vault_after === null || $movement->bank_after === null) {
                $balance = CashBalance::query()->first();
                $drawerAfter = (float) ($balance->drawer_balance ?? 0);
                $vaultAfter = (float) ($balance->vault_balance ?? 0);
                $bankAfter = (float) ($balance->bank_balance ?? 0);

                $movement->drawer_after = $drawerAfter;
                $movement->vault_after = $vaultAfter;
                $movement->bank_after = $bankAfter;

                if ($movement->drawer_before === null || $movement->vault_before === null || $movement->bank_before === null) {
                    $delta = static::computeDelta(
                        (string) $movement->movement_type,
                        $movement->source,
                        $movement->destination,
                        (float) $movement->amount
                    );
                    $movement->drawer_before = round($drawerAfter - $delta['drawer'], 2);
                    $movement->vault_before = round($vaultAfter - $delta['vault'], 2);
                    $movement->bank_before = round($bankAfter - $delta['bank'], 2);
                }
            }
        });
    }
}
