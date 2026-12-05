<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InvoicePayment extends Model
{
    protected $fillable = [
        'invoice_id',
        'amount',
        'payment_method',
        'payment_type',
        'payment_date',
        'notes',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'payment_date' => 'datetime',
    ];

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    protected static function booted(): void
    {
        static::created(function (InvoicePayment $payment) {
            $payment->invoice->recalculateTotals();
            
            $method = $payment->payment_method ?: 'drawer';
            if ($method === 'cash') {
                $method = 'drawer';
            }
            CashBalance::updateBalance($method, $payment->amount);
            
            $methodLabel = match($method) {
                'drawer' => 'درج المكتب',
                'vault' => 'الخزينة الرئيسية',
                'bank' => 'حساب البنك',
                default => $method,
            };

            CashMovement::create([
                'movement_type' => 'income',
                'source' => $method,
                'amount' => $payment->amount,
                'reference_type' => 'invoice_payment',
                'reference_id' => $payment->id,
                'description' => "دفعة للفاتورة #{$payment->invoice->invoice_number} ({$methodLabel})",
                'movement_date' => $payment->payment_date ?? now(),
            ]);
        });
    }
}
