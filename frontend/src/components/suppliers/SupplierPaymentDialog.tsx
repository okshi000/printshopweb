import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Banknote,
  Calendar as CalendarIcon,
  CheckSquare,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatCurrency } from '@/lib/utils';
import { cashApi, suppliersApi } from '../../api';
import type { SupplierCostDetail, SupplierPaymentRecord } from '../../types';
import { getErrorMessage, normalizePaymentMethod } from './supplierConstants';

interface SupplierPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplierId: number | null;
  supplierName: string;
  remainingAmount: number;
  editingPayment?: SupplierPaymentRecord | null;
  treasuryBalances?: {
    drawer: number;
    vault: number;
    bank: number;
    total: number;
  } | null;
  uncoveredCosts?: SupplierCostDetail[];
  onSuccess?: () => void;
}

export default function SupplierPaymentDialog({
  open,
  onOpenChange,
  supplierId,
  supplierName,
  remainingAmount,
  editingPayment = null,
  treasuryBalances: providedBalances = null,
  uncoveredCosts: providedCosts,
  onSuccess,
}: SupplierPaymentDialogProps) {
  const queryClient = useQueryClient();

  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'drawer' | 'vault' | 'bank'>('drawer');
  const [paymentDate, setPaymentDate] = useState<Date>(new Date());
  const [notes, setNotes] = useState('');
  const [selectedItemIds, setSelectedItemIds] = useState<number[]>([]);

  // جلب أرصدة الخزينة إذا لم تُمرّر من الصفحة الأم
  const { data: liveCashBalance } = useQuery({
    queryKey: ['cash-balance'],
    queryFn: async () => (await cashApi.balance()).data,
    enabled: open && !providedBalances,
  });

  // جلب بنود التكاليف غير المغطاة في وضع الإضافة لاختيار البنود المسواة إن رغب المستخدم
  const { data: fetchedSupplierProfile } = useQuery({
    queryKey: ['supplier-costs-for-pay', supplierId],
    queryFn: async () => {
      const res = await suppliersApi.getById(supplierId!);
      return res.data.data || res.data;
    },
    enabled: open && !!supplierId && !editingPayment && !providedCosts,
  });

  const treasuryBalances = useMemo(() => {
    if (providedBalances) return providedBalances;
    if (!liveCashBalance) return null;
    const drawer = parseFloat(String(liveCashBalance.drawer_balance ?? liveCashBalance.cash_balance ?? 0)) || 0;
    const vault = parseFloat(String(liveCashBalance.vault_balance ?? 0)) || 0;
    const bank = parseFloat(String(liveCashBalance.bank_balance ?? 0)) || 0;
    return { drawer, vault, bank, total: drawer + vault + bank };
  }, [providedBalances, liveCashBalance]);

  const openCostItems = useMemo<SupplierCostDetail[]>(() => {
    const sourceCosts: SupplierCostDetail[] = providedCosts ?? fetchedSupplierProfile?.costs ?? [];
    return sourceCosts.filter((c) => c.coverage_status !== 'paid');
  }, [providedCosts, fetchedSupplierProfile?.costs]);

  const maxAllowedAmount = useMemo(() => {
    if (editingPayment) {
      return Math.max(0, remainingAmount + parseFloat(String(editingPayment.amount || 0)));
    }
    return Math.max(0, remainingAmount);
  }, [editingPayment, remainingAmount]);

  useEffect(() => {
    if (!open) return;
    if (editingPayment) {
      setAmount(String(editingPayment.amount));
      setPaymentMethod(normalizePaymentMethod(editingPayment.payment_method));
      const d = editingPayment.payment_date || editingPayment.created_at;
      const parsed = d ? new Date(d.split('T')[0] + 'T12:00:00') : new Date();
      setPaymentDate(isNaN(parsed.getTime()) ? new Date() : parsed);
      setNotes(editingPayment.notes || '');
      setSelectedItemIds(editingPayment.settled_items || []);
    } else {
      setAmount(remainingAmount > 0 ? String(remainingAmount) : '');
      setPaymentMethod('drawer');
      setPaymentDate(new Date());
      setNotes('');
      setSelectedItemIds([]);
    }
  }, [open, editingPayment, remainingAmount]);

  const selectedMethodBalance = useMemo(() => {
    if (!treasuryBalances) return null;
    if (paymentMethod === 'vault') return treasuryBalances.vault;
    if (paymentMethod === 'bank') return treasuryBalances.bank;
    return treasuryBalances.drawer;
  }, [treasuryBalances, paymentMethod]);

  const effectiveAvailable = useMemo(() => {
    if (selectedMethodBalance === null) return null;
    if (
      editingPayment &&
      normalizePaymentMethod(editingPayment.payment_method) === paymentMethod
    ) {
      return selectedMethodBalance + parseFloat(String(editingPayment.amount || 0));
    }
    return selectedMethodBalance;
  }, [selectedMethodBalance, editingPayment, paymentMethod]);

  const numericAmount = parseFloat(amount || '0') || 0;
  const isExceedingTreasury =
    effectiveAvailable !== null && numericAmount > 0 && numericAmount > effectiveAvailable;
  const isExceedingDebt = numericAmount > maxAllowedAmount + 0.001;

  const invalidateAll = () => {
    const keys = [
      ['suppliers'],
      ['suppliers-statistics'],
      ['supplier', String(supplierId)],
      ['supplier'],
      ['cash'],
      ['cash-balance'],
      ['cash-movements'],
      ['financial-summary'],
      ['cashflow-summary'],
      ['cashflow-trend'],
      ['income-statement'],
      ['balance-sheet'],
      ['dashboard'],
    ];
    keys.forEach((key) => queryClient.invalidateQueries({ queryKey: key }));
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!supplierId) throw new Error('المورد غير محدد');
      const payload = {
        amount: numericAmount,
        payment_method: paymentMethod,
        payment_date: format(paymentDate, 'yyyy-MM-dd'),
        notes: notes.trim() || null,
        ...(!editingPayment && selectedItemIds.length > 0 ? { settled_items: selectedItemIds } : {}),
      };
      if (editingPayment) {
        return suppliersApi.updatePayment(supplierId, editingPayment.id, payload);
      }
      return suppliersApi.addPayment(supplierId, payload);
    },
    onSuccess: () => {
      invalidateAll();
      toast.success(
        editingPayment
          ? 'تم تعديل الدفعة ومزامنة الخزينة بنجاح'
          : 'تم تسجيل الدفعة وخصمها من الخزينة بنجاح'
      );
      onOpenChange(false);
      onSuccess?.();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, editingPayment ? 'فشل تحديث الدفعة' : 'فشل تسجيل الدفعة'));
    },
  });

  const handleToggleCostItem = (item: SupplierCostDetail) => {
    setSelectedItemIds((prev) => {
      const exists = prev.includes(item.id);
      const next = exists ? prev.filter((id) => id !== item.id) : [...prev, item.id];
      if (next.length > 0) {
        const sumSelected = openCostItems
          .filter((c) => next.includes(c.id))
          .reduce((acc, c) => acc + c.uncovered_amount, 0);
        setAmount(String(Math.min(maxAllowedAmount, Math.round(sumSelected * 100) / 100)));
      }
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (numericAmount <= 0) {
      toast.error('يرجى إدخال مبلغ صحيح أكبر من صفر');
      return;
    }
    if (isExceedingDebt) {
      toast.error(`المبلغ يتجاوز الرصيد المستحق (${formatCurrency(maxAllowedAmount)})`);
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-emerald-600" />
            {editingPayment ? `تعديل الدفعة #${editingPayment.id}` : 'تسجيل دفعة سداد للمورد'}
          </DialogTitle>
          <DialogDescription>
            المورد: <span className="font-semibold text-foreground">{supplierName}</span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* ملخص المستحق */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-destructive/10 border border-destructive/20">
            <div>
              <p className="text-xs text-muted-foreground">
                {editingPayment ? 'الحد الأقصى المتاح للدفع' : 'إجمالي المستحق للمورد'}
              </p>
              <p className="text-xl font-bold text-destructive font-mono mt-0.5">
                {formatCurrency(maxAllowedAmount)}
              </p>
            </div>
            <div className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setAmount(String(Math.round((maxAllowedAmount / 2) * 100) / 100))}
                disabled={maxAllowedAmount <= 0}
              >
                50%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 text-xs"
                onClick={() => setAmount(String(maxAllowedAmount))}
                disabled={maxAllowedAmount <= 0}
              >
                سداد كامل
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* المبلغ */}
            <div className="space-y-1.5">
              <Label htmlFor="sup-pay-amount">المبلغ (د.ل) *</Label>
              <Input
                id="sup-pay-amount"
                type="number"
                step="0.01"
                min="0.01"
                max={maxAllowedAmount}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="font-mono text-base"
              />
              {isExceedingDebt && (
                <p className="text-xs text-destructive">
                  لا يمكن أن يتجاوز {formatCurrency(maxAllowedAmount)}
                </p>
              )}
            </div>

            {/* تاريخ الدفعة */}
            <div className="space-y-1.5">
              <Label>تاريخ الدفعة *</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" type="button" className="w-full justify-start text-right font-normal">
                    <CalendarIcon className="h-4 w-4 ml-2 text-muted-foreground" />
                    {format(paymentDate, 'dd MMMM yyyy', { locale: ar })}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={paymentDate}
                    onSelect={(d) => d && setPaymentDate(d)}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* حساب الدفع من الخزينة */}
          <div className="space-y-1.5">
            <Label>حساب الدفع (الخزينة) *</Label>
            <Select
              value={paymentMethod}
              onValueChange={(v) => setPaymentMethod(v as 'drawer' | 'vault' | 'bank')}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="drawer">
                  درج المكتب {treasuryBalances ? `(${formatCurrency(treasuryBalances.drawer)})` : ''}
                </SelectItem>
                <SelectItem value="vault">
                  الخزينة الرئيسية {treasuryBalances ? `(${formatCurrency(treasuryBalances.vault)})` : ''}
                </SelectItem>
                <SelectItem value="bank">
                  حساب المصرف {treasuryBalances ? `(${formatCurrency(treasuryBalances.bank)})` : ''}
                </SelectItem>
              </SelectContent>
            </Select>
            {isExceedingTreasury && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  تنبيه: المبلغ المدخل يتجاوز الرصيد المتاح في هذا الصندوق ({formatCurrency(effectiveAvailable || 0)}).
                </span>
              </div>
            )}
          </div>

          {/* اختيار بنود/فواتير محددة للتسوية (في وضع الإضافة) */}
          {!editingPayment && openCostItems.length > 0 && (
            <div className="space-y-2 border rounded-xl p-3 bg-muted/30">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5 text-xs font-semibold">
                  <CheckSquare className="h-3.5 w-3.5 text-primary" />
                  تخصيص لفواتير / بنود محددة (اختياري)
                </Label>
                {selectedItemIds.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 text-[11px] px-2"
                    onClick={() => setSelectedItemIds([])}
                  >
                    إلغاء التحديد ({selectedItemIds.length})
                  </Button>
                )}
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                {openCostItems.map((item) => {
                  const checked = selectedItemIds.includes(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked ? 'bg-primary/5 border-primary/40' : 'bg-background hover:bg-muted/50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => handleToggleCostItem(item)}
                        />
                        <div className="truncate">
                          <span className="font-semibold">#{item.invoice_number}</span>
                          {item.is_archived && (
                            <Badge variant="outline" className="mr-1 text-[9px] px-1 py-0 h-3.5">
                              مؤرشفة
                            </Badge>
                          )}
                          <span className="text-muted-foreground mx-1">•</span>
                          <span>{item.cost_type}</span>
                          <span className="text-muted-foreground block text-[11px] truncate">
                            {item.product_name} ({item.customer_name})
                          </span>
                        </div>
                      </div>
                      <span className="font-mono font-semibold text-destructive shrink-0">
                        {formatCurrency(item.uncovered_amount)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* ملاحظات */}
          <div className="space-y-1.5">
            <Label htmlFor="sup-pay-notes">البيان والملاحظات</Label>
            <Textarea
              id="sup-pay-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: سداد دفعة تحت الحساب / حوالة مصرفية رقم..."
              rows={2}
            />
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              disabled={mutation.isPending || numericAmount <= 0 || isExceedingDebt}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {mutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
              {editingPayment ? 'حفظ التعديلات' : 'تأكيد وتسجيل الدفعة'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
