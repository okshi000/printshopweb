<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Supplier extends Model
{
    protected $fillable = [
        'name',
        'type',
        'phone',
        'address',
        'notes',
        'total_debt',
        'is_active',
    ];

    protected $casts = [
        'total_debt' => 'decimal:2',
        'is_active' => 'boolean',
    ];

    protected $appends = [
        'balance_due',
        'total_purchases',
        'total_paid',
        'type_label',
    ];

    public const TYPES = [
        'printer' => 'مطبعة',
        'designer' => 'مصمم',
        'service' => 'خدمات',
        'material' => 'مواد خام',
        'other' => 'أخرى',
    ];

    public static function typeLabel(?string $type): string
    {
        return self::TYPES[$type] ?? 'أخرى';
    }

    public function getTypeLabelAttribute(): string
    {
        return static::typeLabel($this->type);
    }

    public function costs(): HasMany
    {
        return $this->hasMany(ItemCost::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(SupplierPayment::class);
    }

    public function validCostsQuery()
    {
        return $this->costs()
            ->where('is_internal', false)
            ->whereHas('invoiceItem.invoice', function ($q) {
                $q->withoutGlobalScopes()
                  ->where('invoices.is_proforma', false)
                  ->where('invoices.status', '!=', 'cancelled');
            });
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }

    public function recalculateBalance(): void
    {
        // إجمالي التكاليف الفعلية للمورد (الفواتير النهائية غير الملغاة، شاملة المؤرشفة)
        // مطروحاً منها إجمالي المدفوعات المسجلة للمورد لضمان تطابق كشف الحساب وعدم ازدواج الخصم
        $totalCosts = (float) $this->validCostsQuery()->sum('amount');
        $totalPayments = (float) $this->payments()->sum('amount');
        $this->total_debt = round($totalCosts - $totalPayments, 2);
        $this->save();
    }

    // Accessor methods for frontend compatibility
    public function getBalanceDueAttribute(): float
    {
        return (float) $this->total_debt;
    }

    public function getTotalPurchasesAttribute(): float
    {
        if (array_key_exists('computed_total_purchases', $this->attributes)) {
            return (float) $this->attributes['computed_total_purchases'];
        }

        return (float) $this->validCostsQuery()->sum('amount');
    }

    public function getTotalPaidAttribute(): float
    {
        if (array_key_exists('payments_sum_amount', $this->attributes)) {
            return (float) ($this->attributes['payments_sum_amount'] ?? 0);
        }

        return (float) $this->payments()->sum('amount');
    }
}
