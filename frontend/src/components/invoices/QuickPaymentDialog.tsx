import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Banknote, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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
import { invoicesApi } from '@/api';
import type { Invoice } from '@/types';
import { formatCurrency } from '@/lib/utils';

interface QuickPaymentDialogProps {
  invoice: Invoice | null;
  onClose: () => void;
}

export function QuickPaymentDialog({ invoice, onClose }: QuickPaymentDialogProps) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'drawer' | 'vault' | 'bank'>('drawer');
  const [paymentType, setPaymentType] = useState<'partial' | 'full'>('full');
  const [notes, setNotes] = useState('');

  const remainingAmount = invoice
    ? Math.max(0, Number(invoice.total || 0) - Number(invoice.paid_amount || 0))
    : 0;

  useEffect(() => {
    if (invoice) {
      const rem = Math.max(0, Number(invoice.total || 0) - Number(invoice.paid_amount || 0));
      setAmount(rem > 0 ? rem.toFixed(2).replace(/\.00$/, '') : '');
      setPaymentMethod('drawer');
      setPaymentType('full');
      setNotes('');
    }
  }, [invoice]);

  const paymentMutation = useMutation({
    mutationFn: async () => {
      if (!invoice) throw new Error('لا توجد فاتورة محددة');
      const parsedAmount = parseFloat(amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('يرجى إدخال مبلغ صحيح أكبر من صفر');
      }
      return invoicesApi.addPayment(invoice.id, {
        amount: parsedAmount,
        payment_method: paymentMethod,
        payment_type: paymentType,
        payment_date: new Date().toISOString(),
        notes: notes.trim() || null,
      });
    },
    onSuccess: () => {
      toast.success(`تم تسجيل الدفعة للفاتورة ${invoice?.invoice_number} بنجاح`);
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] });
      queryClient.invalidateQueries({ queryKey: ['invoice', String(invoice?.id)] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['cash-balance'] });
      onClose();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || err?.message || 'فشل تسجيل الدفعة');
    },
  });

  const handleAmountChange = (raw: string) => {
    let val = raw;
    const num = parseFloat(val);
    if (val !== '' && !isNaN(num) && num > remainingAmount) {
      val = remainingAmount.toFixed(2).replace(/\.00$/, '');
    }
    setAmount(val);
    const clamped = parseFloat(val);
    if (!isNaN(clamped) && Math.abs(clamped - remainingAmount) <= 0.01) {
      setPaymentType('full');
    } else {
      setPaymentType('partial');
    }
  };

  return (
    <Dialog open={!!invoice} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-emerald-600" />
            تسجيل دفعة للفاتورة {invoice?.invoice_number}
          </DialogTitle>
          <DialogDescription>
            {invoice?.customer?.name || 'عميل نقدي'} — الإجمالي:{' '}
            <span className="font-semibold text-foreground">
              {formatCurrency(Number(invoice?.total || 0))}
            </span>{' '}
            | المتبقي:{' '}
            <span className="font-bold text-destructive">
              {formatCurrency(remainingAmount)}
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>المبلغ *</Label>
              <Button
                type="button"
                variant="link"
                className="h-6 p-0 text-xs"
                onClick={() => {
                  setAmount(remainingAmount.toFixed(2).replace(/\.00$/, ''));
                  setPaymentType('full');
                }}
              >
                تسديد كامل المتبقي ({formatCurrency(remainingAmount)})
              </Button>
            </div>
            <Input
              type="number"
              min={0.01}
              max={remainingAmount}
              step="0.01"
              value={amount}
              onChange={(e) => handleAmountChange(e.target.value)}
              placeholder={`الحد الأقصى: ${formatCurrency(remainingAmount)}`}
              dir="ltr"
              autoFocus
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>حساب الاستلام</Label>
              <Select
                value={paymentMethod}
                onValueChange={(v) => setPaymentMethod(v as 'drawer' | 'vault' | 'bank')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="drawer">درج المكتب (نقدي)</SelectItem>
                  <SelectItem value="vault">الخزينة الرئيسية</SelectItem>
                  <SelectItem value="bank">حساب البنك</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>نوع الدفعة</Label>
              <Select
                value={paymentType}
                onValueChange={(v) => setPaymentType(v as 'partial' | 'full')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="full">دفعة كاملة</SelectItem>
                  <SelectItem value="partial">دفعة جزئية</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label>ملاحظات</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظات اختيارية حول الدفعة..."
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose} disabled={paymentMutation.isPending}>
            إلغاء
          </Button>
          <Button
            onClick={() => paymentMutation.mutate()}
            disabled={!amount || parseFloat(amount) <= 0 || paymentMutation.isPending}
            className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            {paymentMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            تأكيد الدفعة
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
