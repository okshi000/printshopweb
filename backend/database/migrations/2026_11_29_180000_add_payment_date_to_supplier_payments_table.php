<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasColumn('supplier_payments', 'payment_date')) {
            Schema::table('supplier_payments', function (Blueprint $table) {
                $table->date('payment_date')->nullable()->after('payment_method');
                $table->index('payment_date');
            });

            DB::statement('UPDATE supplier_payments SET payment_date = DATE(created_at) WHERE payment_date IS NULL');
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('supplier_payments', 'payment_date')) {
            Schema::table('supplier_payments', function (Blueprint $table) {
                $table->dropIndex(['payment_date']);
                $table->dropColumn('payment_date');
            });
        }
    }
};
