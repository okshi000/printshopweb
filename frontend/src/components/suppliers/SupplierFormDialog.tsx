import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { toast } from 'sonner';
import { Loader2, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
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
import { suppliersApi } from '../../api';
import type { Supplier } from '../../types';
import { getErrorMessage } from './supplierConstants';

const supplierSchema = z.object({
  name: z.string().min(1, 'اسم المورد مطلوب'),
  type: z.enum(['printer', 'designer', 'service', 'material', 'other']),
  phone: z.string().optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
  is_active: z.boolean().default(true),
});

type SupplierFormData = z.infer<typeof supplierSchema>;

interface SupplierFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingSupplier?: Supplier | null;
  onSuccess?: () => void;
}

export default function SupplierFormDialog({
  open,
  onOpenChange,
  editingSupplier = null,
  onSuccess,
}: SupplierFormDialogProps) {
  const queryClient = useQueryClient();

  const form = useForm<SupplierFormData>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      name: '',
      type: 'printer',
      phone: '',
      address: '',
      notes: '',
      is_active: true,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (editingSupplier) {
      form.reset({
        name: editingSupplier.name || '',
        type: editingSupplier.type || 'other',
        phone: editingSupplier.phone || '',
        address: editingSupplier.address || '',
        notes: editingSupplier.notes || '',
        is_active: editingSupplier.is_active ?? true,
      });
    } else {
      form.reset({
        name: '',
        type: 'printer',
        phone: '',
        address: '',
        notes: '',
        is_active: true,
      });
    }
  }, [open, editingSupplier, form]);

  const mutation = useMutation({
    mutationFn: (values: SupplierFormData) => {
      const payload = {
        name: values.name.trim(),
        type: values.type,
        phone: values.phone?.trim() || null,
        address: values.address?.trim() || null,
        notes: values.notes?.trim() || null,
        is_active: values.is_active,
      };
      if (editingSupplier) {
        return suppliersApi.update(editingSupplier.id, payload);
      }
      return suppliersApi.create(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      queryClient.invalidateQueries({ queryKey: ['suppliers-all'] });
      queryClient.invalidateQueries({ queryKey: ['suppliers-statistics'] });
      if (editingSupplier) {
        queryClient.invalidateQueries({ queryKey: ['supplier', String(editingSupplier.id)] });
        queryClient.invalidateQueries({ queryKey: ['supplier'] });
      }
      toast.success(editingSupplier ? 'تم تحديث بيانات المورد بنجاح' : 'تم إضافة المورد بنجاح');
      onOpenChange(false);
      onSuccess?.();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, editingSupplier ? 'فشل تحديث بيانات المورد' : 'فشل إضافة المورد'));
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-orange-500" />
            {editingSupplier ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
          </DialogTitle>
          <DialogDescription>
            {editingSupplier ? 'قم بتحديث بيانات وحالة المورد' : 'أدخل بيانات المورد أو المطبعة الجديدة'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit((v) => mutation.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="sup-name">الاسم *</Label>
            <Input
              id="sup-name"
              placeholder="اسم المورد أو المطبعة"
              {...form.register('name')}
              className={form.formState.errors.name ? 'border-destructive' : ''}
            />
            {form.formState.errors.name && (
              <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>التصنيف *</Label>
              <Select
                value={form.watch('type')}
                onValueChange={(v) => form.setValue('type', v as SupplierFormData['type'])}
              >
                <SelectTrigger>
                  <SelectValue placeholder="اختر التصنيف" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="printer">مطبعة</SelectItem>
                  <SelectItem value="designer">مصمم</SelectItem>
                  <SelectItem value="service">خدمات</SelectItem>
                  <SelectItem value="material">مواد خام</SelectItem>
                  <SelectItem value="other">أخرى</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sup-phone">رقم الهاتف</Label>
              <Input
                id="sup-phone"
                placeholder="09xxxxxxxx"
                className="font-mono"
                {...form.register('phone')}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sup-address">العنوان</Label>
            <Input
              id="sup-address"
              placeholder="المدينة / الشارع / المنطقة"
              {...form.register('address')}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="sup-notes">ملاحظات</Label>
            <Textarea
              id="sup-notes"
              placeholder="ملاحظات عن التعامل أو الأسعار أو مواعيد العمل"
              rows={2}
              {...form.register('notes')}
            />
          </div>

          {editingSupplier && (
            <div className="flex items-center justify-between p-3 rounded-lg bg-muted/40 border">
              <div>
                <Label className="text-sm font-medium">حالة المورد</Label>
                <p className="text-xs text-muted-foreground">
                  الموردون غير النشطين لا يظهرون في قوائم إنشاء الفواتير الجديدة
                </p>
              </div>
              <Switch
                checked={form.watch('is_active')}
                onCheckedChange={(checked) => form.setValue('is_active', checked)}
              />
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              disabled={mutation.isPending}
              className="bg-orange-500 hover:bg-orange-600 text-white"
            >
              {mutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
              {editingSupplier ? 'حفظ التعديلات' : 'إضافة المورد'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
