<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\ItemCost;
use App\Models\InvoicePayment;
use App\Models\Supplier;
use App\Models\ActivityLog;
use App\Models\CashBalance;
use App\Models\CashMovement;
use App\Models\KanbanColumn;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class InvoiceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $tab = $request->input('tab');
        $isArchived = $request->boolean('archived') || $request->input('archived') === 'true' || $tab === 'archived';
        $isProforma = $request->boolean('proforma') || $request->input('proforma') === 'true' || $tab === 'proforma';

        if ($isArchived) {
            $query = Invoice::withoutGlobalScope('notArchived')->where('invoices.is_archived', true)->with('customer');
        } elseif ($isProforma) {
            $query = Invoice::withoutGlobalScope('notProforma')->where('invoices.is_proforma', true)->with('customer');
        } elseif ($tab === 'delivered') {
            $query = Invoice::with('customer')->where('status', 'delivered');
        } elseif ($tab === 'active') {
            $query = Invoice::with('customer')->where('status', '!=', 'delivered');
        } else {
            $query = Invoice::with('customer');
        }

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('invoice_number', 'like', "%{$search}%")
                  ->orWhereHas('customer', function ($q2) use ($search) {
                      $q2->where('name', 'like', "%{$search}%");
                  });
            });
        }

        if ($request->filled('status') && $request->status !== 'all') {
            $query->where('status', $request->status);
        }

        if ($request->has('customer_id')) {
            $query->where('customer_id', $request->customer_id);
        }

        if ($request->has('date_from')) {
            $query->whereDate('invoice_date', '>=', $request->date_from);
        }

        if ($request->has('date_to')) {
            $query->whereDate('invoice_date', '<=', $request->date_to);
        }

        // Sorting
        $sortBy = $request->sort_by;
        $sortDirection = in_array($request->sort_direction, ['asc', 'desc']) ? $request->sort_direction : 'asc';
        $allowedSortFields = ['delivery_date', 'invoice_date', 'total', 'created_at'];

        if ($sortBy && in_array($sortBy, $allowedSortFields)) {
            if ($sortBy === 'delivery_date') {
                // Push NULLs to the end regardless of sort direction
                $query->orderByRaw('ISNULL(delivery_date), delivery_date ' . $sortDirection);
            } else {
                $query->orderBy($sortBy, $sortDirection);
            }
        } else {
            $query->orderBy('created_at', 'desc');
        }

        $invoices = $query->paginate($request->per_page ?? 10);

        // Hide costs if user doesn't have permission
        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            $invoices->getCollection()->transform(function ($invoice) {
                $invoice->makeHidden(['total_cost', 'profit']);
                return $invoice;
            });
        }

        return response()->json($invoices);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'is_proforma' => 'nullable|boolean',
            'customer_id' => 'nullable|exists:customers,id',
            'invoice_date' => 'nullable|date',
            'delivery_date' => 'nullable|date',
            'discount' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string',
            'items' => 'required|array|min:1',
            'items.*.product_id' => 'nullable|exists:products,id',
            'items.*.product_name' => 'nullable|string|max:200',
            'items.*.description' => 'nullable|string',
            'items.*.quantity' => 'required|numeric|min:0.01',
            'items.*.unit_price' => 'required|numeric|min:0',
            'items.*.costs' => 'nullable|array',
            'items.*.costs.*.supplier_id' => 'nullable|exists:suppliers,id',
            'items.*.costs.*.cost_type' => 'nullable|string|max:100',
            'items.*.costs.*.amount' => 'required|numeric|min:0',
            'items.*.costs.*.is_internal' => 'boolean',
            'items.*.costs.*.notes' => 'nullable|string',
        ]);

        $isProforma = $request->boolean('is_proforma') || $request->input('is_proforma') === true || $request->input('is_proforma') === 'true';
        $invoiceNumber = $isProforma ? Invoice::generateProformaNumber() : Invoice::generateInvoiceNumber();

        $invoice = DB::transaction(function () use ($validated, $request, $isProforma, $invoiceNumber) {
            $invoice = Invoice::create([
                'invoice_number' => $invoiceNumber,
                'is_proforma' => $isProforma,
                'proforma_number' => $isProforma ? $invoiceNumber : null,
                'customer_id' => $validated['customer_id'] ?? null,
                'invoice_date' => $validated['invoice_date'] ?? now()->toDateString(),
                'delivery_date' => $validated['delivery_date'] ?? null,
                'discount' => $validated['discount'] ?? 0,
                'notes' => $validated['notes'] ?? null,
            ]);

            $canManageCosts = $request->user()->hasPermissionTo('invoices.manage_costs');

            foreach ($validated['items'] as $itemData) {
                $totalPrice = $itemData['quantity'] * $itemData['unit_price'];
                
                // Get product name from database if product_id is provided
                $productName = $itemData['product_name'] ?? null;
                if (empty($productName) && !empty($itemData['product_id'])) {
                    $product = \App\Models\Product::find($itemData['product_id']);
                    $productName = $product ? $product->name : 'منتج غير محدد';
                }
                
                $item = $invoice->items()->create([
                    'product_id' => $itemData['product_id'] ?? null,
                    'product_name' => $productName ?? 'منتج غير محدد',
                    'description' => $itemData['description'] ?? null,
                    'quantity' => $itemData['quantity'],
                    'unit_price' => $itemData['unit_price'],
                    'total_price' => $totalPrice,
                ]);

                $totalCost = 0;
                if ($canManageCosts && !empty($itemData['costs'])) {
                    foreach ($itemData['costs'] as $costData) {
                        $item->costs()->create([
                            'supplier_id' => $costData['supplier_id'] ?? null,
                            'cost_type' => $costData['cost_type'] ?? 'تكلفة عامة',
                            'amount' => $costData['amount'],
                            'is_internal' => $costData['is_internal'] ?? false,
                            'notes' => $costData['notes'] ?? null,
                            'is_paid' => false,
                        ]);
                        $totalCost += $costData['amount'];
                    }
                }

                $item->update([
                    'total_cost' => $totalCost,
                    'profit' => $totalPrice - $totalCost,
                ]);
            }

            $invoice->recalculateTotals();

            return $invoice;
        });

        $actionTitle = $invoice->is_proforma ? "إنشاء فاتورة مبدئية جديدة: {$invoice->invoice_number}" : "إنشاء فاتورة جديدة: {$invoice->invoice_number}";
        ActivityLog::log('create', 'invoices', $actionTitle, $invoice->id);

        return response()->json($invoice->load(['customer', 'items.costs', 'payments']), 201);
    }

    public function show(Request $request, Invoice $invoice): JsonResponse
    {
        $invoice->load([
            'customer',
            'items.product',
            'items.costs.supplier',
            'payments',
        ]);

        // Hide costs if user doesn't have permission
        if (!$request->user()->hasPermissionTo('invoices.view_costs')) {
            $invoice->makeHidden(['total_cost', 'profit']);
            $invoice->items->each(function ($item) {
                $item->makeHidden(['total_cost', 'profit', 'costs']);
            });
        }

        return response()->json($invoice);
    }

    public function update(Request $request, Invoice $invoice): JsonResponse
    {
        if ($invoice->is_archived) {
            return response()->json(['message' => 'لا يمكن تعديل فاتورة مؤرشفة. يرجى إلغاء الأرشفة أولاً.'], 422);
        }

        $validated = $request->validate([
            'is_proforma' => 'nullable|boolean',
            'customer_id' => 'nullable|exists:customers,id',
            'invoice_date' => 'nullable|date',
            'delivery_date' => 'nullable|date',
            'discount' => 'nullable|numeric|min:0',
            'notes' => 'nullable|string',
            'status' => 'nullable|in:new,in_progress,ready,delivered,cancelled',
            'items' => 'nullable|array|min:1',
            'items.*.product_id' => 'nullable|exists:products,id',
            'items.*.product_name' => 'nullable|string|max:200',
            'items.*.description' => 'nullable|string',
            'items.*.quantity' => 'required_with:items|numeric|min:0.01',
            'items.*.unit_price' => 'required_with:items|numeric|min:0',
            'items.*.costs' => 'nullable|array',
            'items.*.costs.*.supplier_id' => 'nullable|exists:suppliers,id',
            'items.*.costs.*.cost_type' => 'nullable|string|max:100',
            'items.*.costs.*.amount' => 'required|numeric|min:0',
            'items.*.costs.*.is_internal' => 'boolean',
            'items.*.costs.*.notes' => 'nullable|string',
        ]);

        $hasIsProforma = $request->has('is_proforma');
        $targetIsProforma = $hasIsProforma
            ? ($request->boolean('is_proforma') || $request->input('is_proforma') === true || $request->input('is_proforma') === 'true' || $request->input('is_proforma') === 1 || $request->input('is_proforma') === '1')
            : (bool) $invoice->is_proforma;

        if (!$invoice->is_proforma && $targetIsProforma) {
            if ($invoice->paid_amount > 0 || $invoice->payments()->exists()) {
                return response()->json(['message' => 'لا يمكن تحويل الفاتورة إلى فاتورة مبدئية لوجود دفعات مسجلة عليها.'], 422);
            }
        }

        return DB::transaction(function () use ($validated, $invoice, $request, $hasIsProforma, $targetIsProforma) {
            $oldValues = $invoice->toArray();

            // Collect existing suppliers before any item changes
            $oldSupplierIds = $invoice->items()
                ->with('costs')
                ->get()
                ->flatMap(fn($item) => $item->costs->pluck('supplier_id'))
                ->unique()
                ->filter();

            $updateData = [
                'customer_id' => $validated['customer_id'] ?? $invoice->customer_id,
                'invoice_date' => $validated['invoice_date'] ?? $invoice->invoice_date,
                'delivery_date' => $validated['delivery_date'] ?? $invoice->delivery_date,
                'discount' => array_key_exists('discount', $validated) ? max(0, (float) ($validated['discount'] ?? 0)) : $invoice->discount,
                'notes' => $validated['notes'] ?? $invoice->notes,
                'status' => $validated['status'] ?? $invoice->status,
            ];

            $isProformaChanged = false;
            if ($hasIsProforma && (bool) $invoice->is_proforma !== $targetIsProforma) {
                $isProformaChanged = true;
                if ($targetIsProforma) {
                    // تحويل من نهائية إلى مبدئية
                    $profNum = ($invoice->proforma_number && str_starts_with($invoice->proforma_number, 'PROF-'))
                        ? $invoice->proforma_number
                        : Invoice::generateProformaNumber();

                    $updateData['is_proforma'] = true;
                    $updateData['proforma_number'] = $profNum;
                    $updateData['invoice_number'] = $profNum;

                    // حذف أي كروت كانبان تابعة لهذه الفاتورة
                    \App\Models\KanbanCard::where('invoice_id', $invoice->id)->delete();
                } else {
                    // تحويل من مبدئية إلى نهائية
                    $oldProfNum = $invoice->invoice_number;
                    $updateData['is_proforma'] = false;
                    $updateData['proforma_number'] = $oldProfNum;
                    if (str_starts_with($invoice->invoice_number, 'PROF-') || empty($invoice->invoice_number)) {
                        $updateData['invoice_number'] = Invoice::generateInvoiceNumber();
                    }
                }
            }

            // Update basic invoice data
            $invoice->update($updateData);

            $canManageCosts = $request->user()->hasPermissionTo('invoices.manage_costs');

            // If items are provided, update them
            if (isset($validated['items'])) {
                // Delete old items and their costs (using each to trigger events)
                foreach ($invoice->items as $item) {
                    // Delete costs one by one to trigger the 'deleted' event
                    $item->costs->each(function ($cost) {
                        $cost->delete(); // This triggers the event to update supplier balance
                    });
                    $item->delete();
                }

                // Create new items
                foreach ($validated['items'] as $itemData) {
                    $totalPrice = $itemData['quantity'] * $itemData['unit_price'];
                    
                    $productName = $itemData['product_name'] ?? null;
                    if (empty($productName) && !empty($itemData['product_id'])) {
                        $product = \App\Models\Product::find($itemData['product_id']);
                        $productName = $product ? $product->name : 'منتج غير محدد';
                    }
                    
                    $item = $invoice->items()->create([
                        'product_id' => $itemData['product_id'] ?? null,
                        'product_name' => $productName ?? 'منتج غير محدد',
                        'description' => $itemData['description'] ?? null,
                        'quantity' => $itemData['quantity'],
                        'unit_price' => $itemData['unit_price'],
                        'total_price' => $totalPrice,
                    ]);

                    $totalCost = 0;
                    if ($canManageCosts && !empty($itemData['costs'])) {
                        foreach ($itemData['costs'] as $costData) {
                            $item->costs()->create([
                                'supplier_id' => $costData['supplier_id'] ?? null,
                                'cost_type' => $costData['cost_type'] ?? 'تكلفة عامة',
                                'amount' => $costData['amount'],
                                'is_internal' => $costData['is_internal'] ?? false,
                                'notes' => $costData['notes'] ?? null,
                                'is_paid' => false,
                            ]);
                            $totalCost += $costData['amount'];
                        }
                    }

                    $item->update([
                        'total_cost' => $totalCost,
                        'profit' => $totalPrice - $totalCost,
                    ]);
                }
            }

            // If invoice is final, ensure kanban cards exist for its items
            if (!$invoice->is_proforma) {
                $initialStage = \App\Models\KanbanColumn::getInitialStageKey();
                foreach ($invoice->fresh()->items as $item) {
                    if (!\App\Models\KanbanCard::where('invoice_item_id', $item->id)->exists()) {
                        $nextSortOrder = (int) (\App\Models\KanbanCard::where('status', $initialStage)->max('sort_order') ?? 0) + 1;
                        \App\Models\KanbanCard::create([
                            'invoice_id' => $invoice->id,
                            'invoice_item_id' => $item->id,
                            'item_name' => $item->product_name ?? 'بند جديد',
                            'description' => $item->description,
                            'quantity' => $item->quantity ?? 1,
                            'status' => $initialStage,
                            'sort_order' => $nextSortOrder,
                        ]);
                    }
                }
            }

            // Recalculate supplier balances for all affected suppliers
            $newSupplierIds = $invoice->items()
                ->with('costs')
                ->get()
                ->flatMap(fn($item) => $item->costs->pluck('supplier_id'))
                ->unique()
                ->filter();

            $allSupplierIds = $oldSupplierIds->merge($newSupplierIds)->unique();
            foreach ($allSupplierIds as $supplierId) {
                \App\Models\Supplier::find($supplierId)?->recalculateBalance();
            }

            $invoice->recalculateTotals();

            $actionTitle = "تعديل الفاتورة: {$invoice->invoice_number}";
            if ($isProformaChanged) {
                $actionTitle = $targetIsProforma
                    ? "تحويل الفاتورة إلى مبدئية: {$invoice->invoice_number}"
                    : "اعتماد وتحويل الفاتورة إلى نهائية: {$invoice->invoice_number}";
            }

            ActivityLog::log(
                'update',
                'invoices',
                $actionTitle,
                $invoice->id,
                $oldValues,
                $invoice->toArray()
            );

            return response()->json($invoice->load(['customer', 'items.costs', 'payments']));
        });
    }

    public function updateStatus(Request $request, Invoice $invoice): JsonResponse
    {
        if ($invoice->is_archived) {
            return response()->json(['message' => 'لا يمكن تغيير حالة فاتورة مؤرشفة.'], 422);
        }

        $validated = $request->validate([
            'status' => 'required|in:new,in_progress,ready,delivered,cancelled',
        ]);

        $oldStatus = $invoice->status;
        $newStatus = $validated['status'];

        DB::transaction(function () use ($invoice, $oldStatus, $newStatus) {
            $invoice->update(['status' => $newStatus]);

            // Sync with kanban cards if they exist
            if ($newStatus === 'delivered') {
                $finalKey = KanbanColumn::where('is_final', true)->value('key') ?? 'delivered';
                $invoice->kanbanCards()->update([
                    'status' => $finalKey,
                    'delivered_at' => now(),
                ]);
            } elseif ($invoice->kanbanCards()->exists() && $newStatus !== 'cancelled') {
                $finalKeys = KanbanColumn::getFinalStageKeys();
                $targetKanbanStatus = match ($newStatus) {
                    'ready' => 'in_office',
                    'in_progress' => 'in_printing',
                    default => KanbanColumn::getInitialStageKey(),
                };
                $invoice->kanbanCards()->whereIn('status', $finalKeys)->update([
                    'status' => $targetKanbanStatus,
                    'delivered_at' => null,
                ]);
            }

            if ($oldStatus === 'cancelled' || $newStatus === 'cancelled') {
                $supplierIds = $invoice->items()
                    ->with('costs')
                    ->get()
                    ->flatMap(fn($item) => $item->costs->pluck('supplier_id'))
                    ->unique()
                    ->filter();

                foreach ($supplierIds as $supplierId) {
                    Supplier::find($supplierId)?->recalculateBalance();
                }
            }
        });

        ActivityLog::log(
            'update',
            'invoices',
            "تغيير حالة الفاتورة {$invoice->invoice_number} من {$oldStatus} إلى {$newStatus}",
            $invoice->id
        );

        return response()->json($invoice->fresh(['customer', 'items.costs', 'payments']));
    }

    public function addPayment(Request $request, Invoice $invoice): JsonResponse
    {
        if ($invoice->is_proforma) {
            return response()->json(['message' => 'لا يمكن تسجيل دفعة على فاتورة مبدئية. يرجى اعتماد الفاتورة كفاتورة نهائية أولاً.'], 422);
        }

        if ($invoice->is_archived) {
            return response()->json(['message' => 'لا يمكن تسجيل دفعة على فاتورة مؤرشفة.'], 422);
        }

        $remainingAmount = $invoice->total - $invoice->payments()->sum('amount');
        
        $validated = $request->validate([
            'amount' => 'required|numeric|min:0.01|max:' . max($remainingAmount, 0.01),
            'payment_method' => 'required|in:drawer,vault,bank,cash',
            'payment_type' => 'required|in:deposit,partial,full',
            'payment_date' => 'nullable|date',
            'notes' => 'nullable|string',
        ], [
            'amount.max' => 'قيمة الدفعة يجب ألا تتجاوز القيمة المتبقية من الفاتورة (' . number_format($remainingAmount, 2) . ')'
        ]);

        // Set payment_date to current time if not provided
        if (!isset($validated['payment_date'])) {
            $validated['payment_date'] = now();
        }

        $payment = $invoice->payments()->create($validated);

        ActivityLog::log(
            'payment',
            'invoices',
            "دفعة للفاتورة {$invoice->invoice_number} بمبلغ {$validated['amount']}",
            $invoice->id
        );

        return response()->json([
            'payment' => $payment,
            'invoice' => $invoice->fresh(['customer', 'items', 'payments']),
        ], 201);
    }

    public function statistics(Request $request): JsonResponse
    {
        // Get statistics for the last 30 days
        $days = $request->days ?? 30;
        $fromDate = now()->subDays($days)->toDateString();

        $stats = Invoice::where('invoice_date', '>=', $fromDate)->get();

        $totalInvoices = $stats->count();
        $totalSales = (float) $stats->sum('total');
        $totalCosts = (float) $stats->sum('total_cost');
        $totalProfits = (float) $stats->sum('profit');
        
        // Calculate total paid amount
        $totalPaid = InvoicePayment::whereHas('invoice', function ($q) use ($fromDate) {
            $q->where('invoice_date', '>=', $fromDate);
        })->sum('amount');

        $activeInvoicesCount = Invoice::where('status', '!=', 'delivered')->count();
        $deliveredInvoicesCount = Invoice::where('status', 'delivered')->count();
        $archivedInvoicesCount = Invoice::withoutGlobalScope('notArchived')->where('invoices.is_archived', true)->count();
        $proformaInvoicesCount = Invoice::withoutGlobalScope('notProforma')->where('invoices.is_proforma', true)->count();

        $responseData = [
            'period_days' => $days,
            'from_date' => $fromDate,
            'to_date' => now()->toDateString(),
            'total_invoices' => $totalInvoices,
            'active_invoices_count' => $activeInvoicesCount,
            'delivered_invoices_count' => $deliveredInvoicesCount,
            'archived_invoices_count' => $archivedInvoicesCount,
            'proforma_invoices_count' => $proformaInvoicesCount,
            'total_sales' => round($totalSales, 2),
            'total_paid' => round($totalPaid, 2),
            'average_invoice' => $totalInvoices > 0 ? round($totalSales / $totalInvoices, 2) : 0,
        ];

        // Only include costs and profits if the user has permission
        if ($request->user()->hasPermissionTo('invoices.view_costs')) {
            $responseData['total_costs'] = round($totalCosts, 2);
            $responseData['total_profits'] = round($totalProfits, 2);
        }

        return response()->json($responseData);
    }

    public function destroy(Invoice $invoice): JsonResponse
    {
        // Check if invoice has any payments
        if ($invoice->payments()->count() > 0) {
            return response()->json([
                'message' => 'لا يمكن حذف فاتورة تحتوي على دفعات. يرجى إلغاء الدفعات أولاً أو استخدام ميزة الإلغاء.'
            ], 422);
        }

        $invoiceNumber = $invoice->invoice_number;

        DB::transaction(function () use ($invoice) {
            // Collect all supplier IDs before deletion
            $supplierIds = $invoice->items()
                ->with('costs')
                ->get()
                ->flatMap(function ($item) {
                    return $item->costs->map(fn($cost) => $cost->supplier_id);
                })
                ->unique()
                ->filter()
                ->values();

            // Delete related records first
            // Delete costs one by one to trigger events
            $invoice->items()->each(function ($item) {
                $item->costs->each(function ($cost) {
                    $cost->delete();
                });
                $item->delete();
            });

            // Delete payments
            $invoice->payments()->delete();

            // Delete the invoice itself
            $invoice->delete();

            // Recalculate supplier balances
            foreach ($supplierIds as $supplierId) {
                $supplier = Supplier::find($supplierId);
                if ($supplier) {
                    $supplier->recalculateBalance();
                }
            }
        });

        ActivityLog::log('delete', 'invoices', "حذف الفاتورة: {$invoiceNumber}");

        return response()->json(['message' => 'تم حذف الفاتورة بنجاح']);
    }

    public function archive(Invoice $invoice): JsonResponse
    {
        if ($invoice->is_proforma) {
            return response()->json(['message' => 'الفواتير المبدئية لا تؤرشف، يمكن تعديلها أو حذفها مباشرة أو اعتمادها كفاتورة نهائية.'], 422);
        }

        if ($invoice->is_archived) {
            return response()->json(['message' => 'الفاتورة مؤرشفة بالفعل.'], 400);
        }

        DB::transaction(function () use ($invoice) {
            $invoice->update([
                'is_archived' => true,
                'archived_at' => now(),
            ]);

            // Recalculate supplier balances for suppliers involved
            $supplierIds = $invoice->items()
                ->with('costs')
                ->get()
                ->flatMap(fn($item) => $item->costs->pluck('supplier_id'))
                ->unique()
                ->filter();

            foreach ($supplierIds as $supplierId) {
                Supplier::find($supplierId)?->recalculateBalance();
            }
        });

        ActivityLog::log(
            'update',
            'invoices',
            "أرشفة الفاتورة: {$invoice->invoice_number}",
            $invoice->id
        );

        return response()->json([
            'message' => 'تمت أرشفة الفاتورة بنجاح واستبعادها من كافة الحسابات المالية.',
            'invoice' => $invoice->fresh(['customer', 'items.costs', 'payments'])
        ]);
    }

    public function unarchive(Invoice $invoice): JsonResponse
    {
        if (!$invoice->is_archived) {
            return response()->json(['message' => 'الفاتورة غير مؤرشفة.'], 400);
        }

        DB::transaction(function () use ($invoice) {
            $invoice->update([
                'is_archived' => false,
                'archived_at' => null,
            ]);

            // Recalculate supplier balances for suppliers involved
            $supplierIds = $invoice->items()
                ->with('costs')
                ->get()
                ->flatMap(fn($item) => $item->costs->pluck('supplier_id'))
                ->unique()
                ->filter();

            foreach ($supplierIds as $supplierId) {
                Supplier::find($supplierId)?->recalculateBalance();
            }
        });

        ActivityLog::log(
            'update',
            'invoices',
            "إلغاء أرشفة الفاتورة: {$invoice->invoice_number}",
            $invoice->id
        );

        return response()->json([
            'message' => 'تم إلغاء أرشفة الفاتورة واستعادتها للحسابات المالية بنجاح.',
            'invoice' => $invoice->fresh(['customer', 'items.costs', 'payments'])
        ]);
    }

    public function convertToFinal(Invoice $invoice): JsonResponse
    {
        if (!$invoice->is_proforma) {
            return response()->json(['message' => 'هذه الفاتورة معتمدة بالفعل كفاتورة نهائية.'], 400);
        }

        if ($invoice->is_archived) {
            return response()->json(['message' => 'لا يمكن اعتماد فاتورة مؤرشفة.'], 422);
        }

        DB::transaction(function () use ($invoice) {
            $oldNumber = $invoice->invoice_number;
            $newNumber = Invoice::generateInvoiceNumber();

            $invoice->update([
                'is_proforma' => false,
                'proforma_number' => $oldNumber,
                'invoice_number' => $newNumber,
                'invoice_date' => $invoice->invoice_date ?? now()->toDateString(),
            ]);

            // Create kanban cards for items if they don't have cards yet
            $initialStage = KanbanColumn::getInitialStageKey();
            foreach ($invoice->items as $item) {
                if (!\App\Models\KanbanCard::where('invoice_item_id', $item->id)->exists()) {
                    $nextSortOrder = (int) (\App\Models\KanbanCard::where('status', $initialStage)->max('sort_order') ?? 0) + 1;
                    \App\Models\KanbanCard::create([
                        'invoice_id' => $invoice->id,
                        'invoice_item_id' => $item->id,
                        'item_name' => $item->product_name ?? 'بند جديد',
                        'description' => $item->description,
                        'quantity' => $item->quantity ?? 1,
                        'status' => $initialStage,
                        'sort_order' => $nextSortOrder,
                    ]);
                }
            }

            // Recalculate supplier balances for any suppliers in this invoice
            $supplierIds = $invoice->items()
                ->with('costs')
                ->get()
                ->flatMap(fn($item) => $item->costs->pluck('supplier_id'))
                ->unique()
                ->filter();

            foreach ($supplierIds as $supplierId) {
                Supplier::find($supplierId)?->recalculateBalance();
            }

            $invoice->recalculateTotals();

            ActivityLog::log(
                'update',
                'invoices',
                "اعتماد الفاتورة المبدئية {$oldNumber} كفاتورة نهائية برقم {$newNumber}",
                $invoice->id
            );
        });

        return response()->json([
            'message' => 'تم اعتماد الفاتورة المبدئية كفاتورة نهائية بنجاح وإدراجها في الحسابات ومراحل العمل.',
            'invoice' => $invoice->fresh(['customer', 'items.costs', 'payments'])
        ]);
    }
}
