<?php

namespace App\Models;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierPayment extends Model
{
    protected $fillable = [
        'supplier_id',
        'amount',
        'payment_method',
        'payment_date',
        'notes',
        'settled_items',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'payment_date' => 'date',
        'settled_items' => 'array',
    ];

    protected $appends = [
        'method_label',
    ];

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public static function normalizeMethod(?string $method): string
    {
        if (!$method || $method === 'cash') {
            return 'drawer';
        }
        return $method;
    }

    public static function methodLabel(?string $method): string
    {
        return match (static::normalizeMethod($method)) {
            'drawer' => 'درج المكتب',
            'vault' => 'الخزينة الرئيسية',
            'bank' => 'حساب المصرف',
            default => (string) $method,
        };
    }

    public function getMethodLabelAttribute(): string
    {
        return static::methodLabel($this->payment_method);
    }

    public function resolveMovementDate(): Carbon
    {
        if (!$this->payment_date) {
            return $this->created_at ? Carbon::parse($this->created_at) : now();
        }

        $date = $this->payment_date instanceof Carbon
            ? $this->payment_date->copy()
            : Carbon::parse($this->payment_date);

        return $date->isToday() ? now() : $date->setTimeFrom(now());
    }

    public function buildMovementDescription(): string
    {
        $supplierName = $this->supplier?->name
            ?? Supplier::where('id', $this->supplier_id)->value('name')
            ?? 'مورد';
        $methodLabel = static::methodLabel($this->payment_method);

        return "دفعة للمورد: {$supplierName} ({$methodLabel})" . ($this->notes ? " - {$this->notes}" : '');
    }

    protected static function syncSettledItems(int $supplierId, array $markPaidIds = [], array $unmarkIds = []): void
    {
        $cleanMark = array_values(array_filter(array_map('intval', $markPaidIds)));
        if (!empty($cleanMark)) {
            ItemCost::where('supplier_id', $supplierId)
                ->whereIn('id', $cleanMark)
                ->update(['is_paid' => true]);
        }

        $cleanUnmark = array_values(array_diff(
            array_filter(array_map('intval', $unmarkIds)),
            $cleanMark
        ));

        if (!empty($cleanUnmark)) {
            $stillCoveredIds = static::where('supplier_id', $supplierId)
                ->whereNotNull('settled_items')
                ->pluck('settled_items')
                ->flatten()
                ->map(fn($id) => (int) $id)
                ->unique()
                ->values()
                ->toArray();

            $toReset = array_values(array_diff($cleanUnmark, $stillCoveredIds));
            if (!empty($toReset)) {
                ItemCost::where('supplier_id', $supplierId)
                    ->whereIn('id', $toReset)
                    ->update(['is_paid' => false]);
            }
        }
    }

    protected static function booted(): void
    {
        static::saving(function (SupplierPayment $payment) {
            $payment->payment_method = static::normalizeMethod($payment->payment_method);
            if (!$payment->payment_date) {
                $payment->payment_date = now()->toDateString();
            }
        });

        static::created(function (SupplierPayment $payment) {
            if (!empty($payment->settled_items)) {
                static::syncSettledItems($payment->supplier_id, $payment->settled_items);
            }

            $payment->supplier?->recalculateBalance();

            $method = static::normalizeMethod($payment->payment_method);
            CashBalance::updateBalance($method, -(float) $payment->amount);

            CashMovement::create([
                'movement_type' => 'expense',
                'source' => $method,
                'amount' => $payment->amount,
                'reference_type' => 'supplier_payment',
                'reference_id' => $payment->id,
                'description' => $payment->buildMovementDescription(),
                'movement_date' => $payment->resolveMovementDate(),
            ]);
        });

        static::updated(function (SupplierPayment $payment) {
            $oldMethod = static::normalizeMethod($payment->getOriginal('payment_method'));
            $oldAmount = (float) $payment->getOriginal('amount');
            $newMethod = static::normalizeMethod($payment->payment_method);
            $newAmount = (float) $payment->amount;

            if ($oldMethod === $newMethod) {
                $diff = $newAmount - $oldAmount;
                if (abs($diff) > 0.001) {
                    CashBalance::updateBalance($newMethod, -$diff);
                }
            } else {
                if ($oldAmount > 0) {
                    CashBalance::updateBalance($oldMethod, $oldAmount);
                }
                if ($newAmount > 0) {
                    CashBalance::updateBalance($newMethod, -$newAmount);
                }
            }

            $movement = CashMovement::where('reference_type', 'supplier_payment')
                ->where('reference_id', $payment->id)
                ->first();

            if ($movement) {
                $movement->update([
                    'source' => $newMethod,
                    'amount' => $newAmount,
                    'description' => $payment->buildMovementDescription(),
                    'movement_date' => $payment->resolveMovementDate(),
                ]);
            } else {
                CashMovement::create([
                    'movement_type' => 'expense',
                    'source' => $newMethod,
                    'amount' => $newAmount,
                    'reference_type' => 'supplier_payment',
                    'reference_id' => $payment->id,
                    'description' => $payment->buildMovementDescription(),
                    'movement_date' => $payment->resolveMovementDate(),
                ]);
            }

            if ($payment->wasChanged('settled_items')) {
                $oldItems = $payment->getOriginal('settled_items');
                if (is_string($oldItems)) {
                    $oldItems = json_decode($oldItems, true) ?: [];
                }
                static::syncSettledItems(
                    $payment->supplier_id,
                    is_array($payment->settled_items) ? $payment->settled_items : [],
                    is_array($oldItems) ? $oldItems : []
                );
            }

            $payment->supplier?->recalculateBalance();
        });

        static::deleted(function (SupplierPayment $payment) {
            $method = static::normalizeMethod($payment->payment_method);
            CashBalance::updateBalance($method, (float) $payment->amount);

            CashMovement::where('reference_type', 'supplier_payment')
                ->where('reference_id', $payment->id)
                ->delete();

            if (!empty($payment->settled_items)) {
                static::syncSettledItems($payment->supplier_id, [], $payment->settled_items);
            }

            $payment->supplier?->recalculateBalance();
        });
    }
}
