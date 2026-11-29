<?php

namespace App\Models;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;

class Expense extends Model
{
    protected $fillable = [
        'expense_type_id',
        'custody_id',
        'amount',
        'payment_method',
        'expense_date',
        'notes',
        'attachment',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'expense_date' => 'date',
    ];

    protected $appends = [
        'attachment_url',
    ];

    public function expenseType(): BelongsTo
    {
        return $this->belongsTo(ExpenseType::class);
    }

    public function custody(): BelongsTo
    {
        return $this->belongsTo(Custody::class);
    }

    public function getAttachmentUrlAttribute(): ?string
    {
        return $this->attachment ? '/storage/' . ltrim($this->attachment, '/') : null;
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
            'bank' => 'حساب البنك',
            default => (string) $method,
        };
    }

    public function buildMovementDescription(): string
    {
        $typeName = $this->expenseType?->name
            ?? ExpenseType::where('id', $this->expense_type_id)->value('name')
            ?? 'مصروف';
        $methodLabel = static::methodLabel($this->payment_method);

        return "مصروف: {$typeName} ({$methodLabel})" . ($this->notes ? " - {$this->notes}" : '');
    }

    public function resolveMovementDate(): Carbon
    {
        if (!$this->expense_date) {
            return now();
        }

        $date = $this->expense_date instanceof Carbon
            ? $this->expense_date->copy()
            : Carbon::parse($this->expense_date);

        return $date->isToday() ? now() : $date->setTimeFrom(now());
    }

    protected static function booted(): void
    {
        static::saving(function (Expense $expense) {
            $expense->payment_method = static::normalizeMethod($expense->payment_method);
        });

        static::created(function (Expense $expense) {
            // إذا كان المصروف ناتجاً عن تسوية عهدة، فلا يتم خصم المبلغ من رصيد الخزنة/الدرج مرة أخرى
            // لأن المبلغ خُصم بالفعل عند صرف العهدة مسبقاً
            if ($expense->custody_id) {
                return;
            }

            $method = static::normalizeMethod($expense->payment_method);
            CashBalance::updateBalance($method, -(float) $expense->amount);

            CashMovement::create([
                'movement_type' => 'expense',
                'source' => $method,
                'amount' => $expense->amount,
                'reference_type' => 'expense',
                'reference_id' => $expense->id,
                'description' => $expense->buildMovementDescription(),
                'movement_date' => $expense->resolveMovementDate(),
            ]);
        });

        static::updated(function (Expense $expense) {
            if ($expense->custody_id) {
                return;
            }

            $oldMethod = static::normalizeMethod($expense->getOriginal('payment_method'));
            $oldAmount = (float) $expense->getOriginal('amount');
            $newMethod = static::normalizeMethod($expense->payment_method);
            $newAmount = (float) $expense->amount;

            if ($oldMethod !== $newMethod || abs($oldAmount - $newAmount) > 0.001) {
                CashBalance::updateBalance($oldMethod, $oldAmount);
                CashBalance::updateBalance($newMethod, -$newAmount);
            }

            $expense->unsetRelation('expenseType');
            $movement = CashMovement::where('reference_type', 'expense')
                ->where('reference_id', $expense->id)
                ->first();

            $payload = [
                'movement_type' => 'expense',
                'source' => $newMethod,
                'amount' => $newAmount,
                'reference_type' => 'expense',
                'reference_id' => $expense->id,
                'description' => $expense->buildMovementDescription(),
                'movement_date' => $expense->resolveMovementDate(),
            ];

            if ($movement) {
                $movement->update($payload);
            } else {
                CashMovement::create($payload);
            }
        });

        static::deleted(function (Expense $expense) {
            if ($expense->attachment && Storage::disk('public')->exists($expense->attachment)) {
                Storage::disk('public')->delete($expense->attachment);
            }

            if ($expense->custody_id) {
                return;
            }

            $method = static::normalizeMethod($expense->payment_method);
            CashBalance::updateBalance($method, (float) $expense->amount);

            CashMovement::where('reference_type', 'expense')
                ->where('reference_id', $expense->id)
                ->delete();
        });
    }
}
