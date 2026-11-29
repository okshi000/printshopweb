import { useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  format,
  startOfDay,
  startOfWeek,
  startOfMonth,
  endOfMonth,
  subMonths,
} from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';
import {
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  Wallet,
  Calendar,
  Tag,
  Pencil,
  Settings,
  Building2,
  Inbox,
  ShieldCheck,
  Search,
  Download,
  BarChart3,
  Landmark,
  Paperclip,
  ExternalLink,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Filter,
  RotateCcw,
  UserCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Calendar as CalendarComponent } from '@/components/ui/calendar';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { expensesApi } from '../api';
import type { Expense, ExpenseType, ExpenseStatistics } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { formatCurrency, formatDate } from '@/lib/utils';

const expenseSchema = z.object({
  expense_type_id: z.string().min(1, 'نوع المصروف مطلوب'),
  amount: z.number({ invalid_type_error: 'أدخل مبلغاً صحيحاً' }).min(0.01, 'المبلغ يجب أن يكون أكبر من صفر'),
  payment_method: z.enum(['drawer', 'vault', 'bank', 'cash']),
  expense_date: z.date(),
  notes: z.string().optional(),
});

const typeSchema = z.object({
  name: z.string().min(1, 'اسم النوع مطلوب'),
  description: z.string().optional(),
  is_active: z.boolean().optional(),
});

type ExpenseFormData = z.infer<typeof expenseSchema>;
type TypeFormData = z.infer<typeof typeSchema>;
type DatePreset = 'all' | 'today' | 'week' | 'month' | 'last_month' | 'custom';

function getErrorMessage(error: unknown, fallback: string): string {
  const err = error as { response?: { data?: { message?: string } } };
  return err?.response?.data?.message || fallback;
}

export default function ExpensesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState('expenses');
  const [page, setPage] = useState(1);

  // Filters
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [dateFrom, setDateFrom] = useState<string>(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [dateTo, setDateTo] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [sortOption, setSortOption] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');

  // Expense modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [deleteConfirmExpense, setDeleteConfirmExpense] = useState<Expense | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // Type management states
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<ExpenseType | null>(null);
  const [deleteTypeId, setDeleteTypeId] = useState<number | null>(null);

  const filterParams = useMemo(() => {
    const [sortBy, sortDir] =
      sortOption === 'date_asc'
        ? ['expense_date', 'asc']
        : sortOption === 'amount_desc'
        ? ['amount', 'desc']
        : sortOption === 'amount_asc'
        ? ['amount', 'asc']
        : ['expense_date', 'desc'];

    return {
      ...(datePreset !== 'all' && dateFrom ? { date_from: dateFrom } : {}),
      ...(datePreset !== 'all' && dateTo ? { date_to: dateTo } : {}),
      ...(typeFilter !== 'all' ? { expense_type_id: typeFilter } : {}),
      ...(methodFilter !== 'all' ? { payment_method: methodFilter } : {}),
      ...(sourceFilter !== 'all' ? { source_type: sourceFilter } : {}),
      ...(search.trim() ? { search: search.trim() } : {}),
      sort_by: sortBy,
      sort_dir: sortDir,
    };
  }, [datePreset, dateFrom, dateTo, typeFilter, methodFilter, sourceFilter, search, sortOption]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['expenses', page, filterParams],
    queryFn: async () => {
      const res = await expensesApi.list({ ...filterParams, page, per_page: 15 });
      return res.data;
    },
  });

  const { data: stats } = useQuery<ExpenseStatistics>({
    queryKey: ['expenses-statistics', filterParams],
    queryFn: async () => {
      const res = await expensesApi.statistics(filterParams);
      return res.data;
    },
  });

  const { data: expenseTypes, isLoading: typesLoading } = useQuery({
    queryKey: ['expense-types'],
    queryFn: async () => {
      const res = await expensesApi.types();
      return res.data.data || res.data;
    },
  });

  const expenses: Expense[] = data?.data || [];

  const invalidateAllRelated = () => {
    const keys = [
      ['expenses'],
      ['expenses-statistics'],
      ['expense-types'],
      ['cash'],
      ['cash-balance'],
      ['cash-movements'],
      ['financial-summary'],
      ['revenue-by-period'],
      ['expense-breakdown'],
      ['income-statement'],
      ['balance-sheet'],
      ['financial-kpis'],
      ['cashflow-summary'],
      ['cashflow-trend'],
      ['cashflow-by-category'],
      ['dashboard'],
      ['quick-financial-summary'],
    ];
    keys.forEach((key) => queryClient.invalidateQueries({ queryKey: key }));
  };

  const form = useForm<ExpenseFormData>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      expense_type_id: '',
      amount: 0,
      payment_method: 'drawer',
      expense_date: new Date(),
      notes: '',
    },
  });

  const typeForm = useForm<TypeFormData>({
    resolver: zodResolver(typeSchema),
    defaultValues: {
      name: '',
      description: '',
      is_active: true,
    },
  });

  const buildExpensePayload = (values: ExpenseFormData) => {
    const formattedDate = format(values.expense_date, 'yyyy-MM-dd');
    if (attachmentFile || removeAttachment) {
      const fd = new FormData();
      fd.append('expense_type_id', values.expense_type_id);
      fd.append('amount', String(values.amount));
      fd.append('payment_method', values.payment_method);
      fd.append('expense_date', formattedDate);
      fd.append('notes', values.notes || '');
      if (attachmentFile) {
        fd.append('attachment', attachmentFile);
      }
      if (removeAttachment) {
        fd.append('remove_attachment', '1');
      }
      return fd;
    }

    return {
      expense_type_id: parseInt(values.expense_type_id, 10),
      amount: values.amount,
      payment_method: values.payment_method,
      expense_date: formattedDate,
      notes: values.notes || '',
    };
  };

  // Expense Mutations
  const createMutation = useMutation({
    mutationFn: (values: ExpenseFormData) => expensesApi.create(buildExpensePayload(values)),
    onSuccess: () => {
      invalidateAllRelated();
      handleCloseModal();
      toast.success('تم تسجيل المصروف وخصمه من الخزينة بنجاح');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'فشل إضافة المصروف'));
    },
  });

  const updateMutation = useMutation({
    mutationFn: (values: ExpenseFormData) =>
      expensesApi.update(editingExpense!.id, buildExpensePayload(values)),
    onSuccess: () => {
      invalidateAllRelated();
      handleCloseModal();
      toast.success('تم تحديث المصروف ومزامنة الخزينة بنجاح');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'فشل تحديث المصروف'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => expensesApi.delete(id),
    onSuccess: () => {
      invalidateAllRelated();
      setDeleteConfirmExpense(null);
      toast.success('تم حذف المصروف وإرجاع المبلغ إلى الخزينة بنجاح');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'فشل حذف المصروف'));
    },
  });

  // Type Mutations
  const createTypeMutation = useMutation({
    mutationFn: (values: TypeFormData) => expensesApi.createType(values),
    onSuccess: () => {
      invalidateAllRelated();
      handleCloseTypeModal();
      toast.success('تم إضافة نوع المصروف بنجاح');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'فشل إضافة نوع المصروف'));
    },
  });

  const updateTypeMutation = useMutation({
    mutationFn: ({ id, data: payload }: { id: number; data: TypeFormData }) =>
      expensesApi.updateType(id, payload),
    onSuccess: () => {
      invalidateAllRelated();
      handleCloseTypeModal();
      toast.success('تم تحديث نوع المصروف بنجاح');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'فشل تحديث نوع المصروف'));
    },
  });

  const deleteTypeMutation = useMutation({
    mutationFn: (id: number) => expensesApi.deleteType(id),
    onSuccess: () => {
      invalidateAllRelated();
      setDeleteTypeId(null);
      toast.success('تم حذف نوع المصروف بنجاح');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'فشل حذف نوع المصروف - قد يكون مرتبطاً بمصروفات'));
    },
  });

  const handleDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    setPage(1);
    const now = new Date();
    if (preset === 'today') {
      const today = format(startOfDay(now), 'yyyy-MM-dd');
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === 'week') {
      setDateFrom(format(startOfWeek(now, { weekStartsOn: 6 }), 'yyyy-MM-dd'));
      setDateTo(format(now, 'yyyy-MM-dd'));
    } else if (preset === 'month') {
      setDateFrom(format(startOfMonth(now), 'yyyy-MM-dd'));
      setDateTo(format(now, 'yyyy-MM-dd'));
    } else if (preset === 'last_month') {
      const prev = subMonths(now, 1);
      setDateFrom(format(startOfMonth(prev), 'yyyy-MM-dd'));
      setDateTo(format(endOfMonth(prev), 'yyyy-MM-dd'));
    } else if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    }
  };

  const handleResetFilters = () => {
    handleDatePreset('month');
    setSearch('');
    setTypeFilter('all');
    setMethodFilter('all');
    setSourceFilter('all');
    setSortOption('date_desc');
    setPage(1);
  };

  const handleOpenAddModal = () => {
    setEditingExpense(null);
    setAttachmentFile(null);
    setRemoveAttachment(false);
    form.reset({
      expense_type_id: '',
      amount: 0,
      payment_method: 'drawer',
      expense_date: new Date(),
      notes: '',
    });
    setModalOpen(true);
  };

  const handleOpenEditModal = (expense: Expense) => {
    setEditingExpense(expense);
    setAttachmentFile(null);
    setRemoveAttachment(false);
    const normMethod = expense.payment_method === 'cash' ? 'drawer' : expense.payment_method;
    form.reset({
      expense_type_id: String(expense.expense_type_id),
      amount: parseFloat(String(expense.amount)),
      payment_method: (['drawer', 'vault', 'bank'].includes(normMethod) ? normMethod : 'drawer') as
        | 'drawer'
        | 'vault'
        | 'bank',
      expense_date: new Date(expense.expense_date.split('T')[0] + 'T12:00:00'),
      notes: expense.notes || expense.description || '',
    });
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    setEditingExpense(null);
    setAttachmentFile(null);
    setRemoveAttachment(false);
    form.reset();
  };

  const handleEditType = (type: ExpenseType) => {
    setEditingType(type);
    typeForm.reset({
      name: type.name,
      description: type.description || '',
      is_active: type.is_active,
    });
    setTypeModalOpen(true);
  };

  const handleCloseTypeModal = () => {
    setTypeModalOpen(false);
    setEditingType(null);
    typeForm.reset();
  };

  const handleExportCsv = async () => {
    try {
      setIsExporting(true);
      const res = await expensesApi.export(filterParams);
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data as BlobPart]);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `expenses_${format(new Date(), 'yyyy-MM-dd')}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast.success('تم تصدير سجل المصروفات بنجاح');
    } catch {
      toast.error('فشل تصدير المصروفات');
    } finally {
      setIsExporting(false);
    }
  };

  const activeTypes = (expenseTypes || []).filter((t: ExpenseType) => t.is_active);

  // رصيد الحساب المختار داخل نافذة الإضافة/التعديل للتحذير الاستباقي
  const watchedMethod = form.watch('payment_method');
  const watchedAmount = Number(form.watch('amount') || 0);
  const selectedMethodBalance = useMemo(() => {
    if (!stats?.treasury_balances) return null;
    if (watchedMethod === 'vault') return stats.treasury_balances.vault;
    if (watchedMethod === 'bank') return stats.treasury_balances.bank;
    return stats.treasury_balances.drawer;
  }, [stats?.treasury_balances, watchedMethod]);

  const effectiveAvailable = useMemo(() => {
    if (selectedMethodBalance === null) return null;
    if (
      editingExpense &&
      !editingExpense.custody_id &&
      (editingExpense.payment_method === 'cash' ? 'drawer' : editingExpense.payment_method) === watchedMethod
    ) {
      return selectedMethodBalance + parseFloat(String(editingExpense.amount || 0));
    }
    return selectedMethodBalance;
  }, [selectedMethodBalance, editingExpense, watchedMethod]);

  const isExceedingBalance =
    !editingExpense?.custody_id &&
    effectiveAvailable !== null &&
    watchedAmount > 0 &&
    watchedAmount > effectiveAvailable;

  const renderMethodBadge = (method: string) => {
    const norm = method === 'cash' ? 'drawer' : method;
    if (norm === 'drawer') {
      return (
        <Badge
          variant="outline"
          className="border-emerald-500 text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30"
        >
          <Inbox className="h-3 w-3 ml-1" /> درج المكتب
        </Badge>
      );
    }
    if (norm === 'vault') {
      return (
        <Badge
          variant="outline"
          className="border-purple-500 text-purple-600 bg-purple-50 dark:bg-purple-950/30"
        >
          <ShieldCheck className="h-3 w-3 ml-1" /> الخزينة الرئيسية
        </Badge>
      );
    }
    if (norm === 'bank') {
      return (
        <Badge
          variant="outline"
          className="border-blue-500 text-blue-600 bg-blue-50 dark:bg-blue-950/30"
        >
          <Building2 className="h-3 w-3 ml-1" /> حساب البنك
        </Badge>
      );
    }
    return (
      <Badge variant="outline">
        <Wallet className="h-3 w-3 ml-1" /> {method}
      </Badge>
    );
  };

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <AlertCircle className="h-16 w-16 text-destructive mb-4" />
        <h3 className="text-lg font-semibold mb-2">فشل تحميل المصروفات</h3>
        <p className="text-muted-foreground">حدث خطأ أثناء تحميل البيانات</p>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-6"
      dir="rtl"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-foreground flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center shadow-md">
              <Wallet className="h-5 w-5 text-white" />
            </div>
            إدارة المصروفات
          </h1>
          <p className="text-muted-foreground mt-1">
            تسجيل ومتابعة المصروفات التشغيلية مع مزامنة فورية للخزائن والتقارير المالية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-2" onClick={() => navigate('/cash')}>
            <Landmark className="h-4 w-4 text-emerald-600" />
            الخزينة والحركات
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={() => navigate('/reports/financial')}
          >
            <BarChart3 className="h-4 w-4 text-blue-600" />
            التقارير المالية
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            onClick={handleExportCsv}
            disabled={isExporting}
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            تصدير Excel
          </Button>
          {hasPermission('expenses.create') && (
            <Button
              onClick={handleOpenAddModal}
              className="gap-2 shadow-lg shadow-red-500/20 bg-red-500 hover:bg-red-600"
            >
              <Plus className="h-4 w-4" />
              إضافة مصروف
            </Button>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-red-200/70 dark:border-red-900/50 bg-gradient-to-br from-red-500/10 to-red-500/5">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">مصروفات الفترة المصفّاة</p>
                <p className="text-2xl font-bold text-red-600 mt-1">
                  {formatCurrency(stats?.filtered_total || 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {stats?.filtered_count || 0} عملية • متوسط {formatCurrency(stats?.filtered_average || 0)}
                </p>
              </div>
              <div className="h-11 w-11 rounded-full bg-red-500/15 flex items-center justify-center">
                <Wallet className="h-5 w-5 text-red-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-200/70 dark:border-amber-900/50">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">مصروفات هذا الشهر</p>
                <p className="text-2xl font-bold text-amber-600 mt-1">
                  {formatCurrency(stats?.month_total || 0)}
                </p>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                  <span>{stats?.month_count || 0} عملية</span>
                  {stats && stats.prev_month_total > 0 && (
                    <span
                      className={`inline-flex items-center gap-0.5 font-medium ${
                        stats.month_growth <= 0 ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {stats.month_growth > 0 ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
                      )}
                      {Math.abs(stats.month_growth).toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>
              <div className="h-11 w-11 rounded-full bg-amber-500/15 flex items-center justify-center">
                <Calendar className="h-5 w-5 text-amber-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-blue-200/70 dark:border-blue-900/50">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">مصروفات اليوم / الأسبوع</p>
                <p className="text-2xl font-bold text-blue-600 mt-1">
                  {formatCurrency(stats?.today_total || 0)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  اليوم ({stats?.today_count || 0}) • الأسبوع: {formatCurrency(stats?.week_total || 0)}
                </p>
              </div>
              <div className="h-11 w-11 rounded-full bg-blue-500/15 flex items-center justify-center">
                <TrendingDown className="h-5 w-5 text-blue-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-emerald-200/70 dark:border-emerald-900/50">
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">الأرصدة المتاحة بالخزائن</p>
                <p className="text-2xl font-bold text-emerald-600 mt-1">
                  {formatCurrency(stats?.treasury_balances?.total || 0)}
                </p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  درج: {formatCurrency(stats?.treasury_balances?.drawer || 0)} | خزينة:{' '}
                  {formatCurrency(stats?.treasury_balances?.vault || 0)} | بنك:{' '}
                  {formatCurrency(stats?.treasury_balances?.bank || 0)}
                </p>
              </div>
              <div className="h-11 w-11 rounded-full bg-emerald-500/15 flex items-center justify-center">
                <Landmark className="h-5 w-5 text-emerald-600" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Distribution & Treasury Breakdown Strip */}
      {stats && stats.filtered_count > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">توزيع مصروفات الفترة حسب الحساب والمصدر</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {stats.by_method.map((m) => (
                  <div key={m.method} className="rounded-lg bg-muted/50 p-3 text-center">
                    <p className="text-xs text-muted-foreground">{m.label}</p>
                    <p className="font-bold text-sm mt-1">{formatCurrency(m.amount)}</p>
                    <p className="text-[11px] text-muted-foreground">{m.count} عملية</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t">
                <span>مصروفات مباشرة من الخزينة: {formatCurrency(stats.direct_total)}</span>
                <span>تسوية عُهد موظفين: {formatCurrency(stats.custody_total)}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">أعلى فئات المصروفات في الفترة</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {stats.by_type.slice(0, 4).map((t) => (
                <div key={t.type_id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">
                      {t.type_name} ({t.count})
                    </span>
                    <span>
                      <strong>{formatCurrency(t.amount)}</strong>{' '}
                      <span className="text-muted-foreground">({t.percentage}%)</span>
                    </span>
                  </div>
                  <Progress value={t.percentage} className="h-1.5" />
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="grid w-full grid-cols-2 max-w-md">
          <TabsTrigger value="expenses" className="gap-2">
            <Wallet className="h-4 w-4" /> سجل المصروفات
          </TabsTrigger>
          <TabsTrigger value="types" className="gap-2">
            <Settings className="h-4 w-4" /> أنواع المصروفات ({expenseTypes?.length || 0})
          </TabsTrigger>
        </TabsList>

        {/* Expenses Tab */}
        <TabsContent value="expenses" className="space-y-4">
          {/* Filters Card */}
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground flex items-center gap-1 ml-1">
                  <Filter className="h-3.5 w-3.5" />
                  الفترة:
                </span>
                {[
                  { id: 'today', label: 'اليوم' },
                  { id: 'week', label: 'هذا الأسبوع' },
                  { id: 'month', label: 'هذا الشهر' },
                  { id: 'last_month', label: 'الشهر الماضي' },
                  { id: 'all', label: 'كل الفترات' },
                  { id: 'custom', label: 'مخصص' },
                ].map((p) => (
                  <Button
                    key={p.id}
                    type="button"
                    size="sm"
                    variant={datePreset === p.id ? 'default' : 'outline'}
                    onClick={() => handleDatePreset(p.id as DatePreset)}
                  >
                    {p.label}
                  </Button>
                ))}

                {datePreset !== 'all' && (
                  <div className="flex flex-wrap items-center gap-2 mr-auto">
                    <span className="text-xs text-muted-foreground">من:</span>
                    <Input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => {
                        setDateFrom(e.target.value);
                        setDatePreset('custom');
                        setPage(1);
                      }}
                      className="w-36 h-8 text-xs"
                    />
                    <span className="text-xs text-muted-foreground">إلى:</span>
                    <Input
                      type="date"
                      value={dateTo}
                      onChange={(e) => {
                        setDateTo(e.target.value);
                        setDatePreset('custom');
                        setPage(1);
                      }}
                      className="w-36 h-8 text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="relative lg:col-span-2">
                  <Search className="h-4 w-4 absolute right-3 top-2.5 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="بحث في الوصف أو نوع المصروف أو الموظف..."
                    className="pr-9 h-9"
                  />
                </div>

                <Select
                  value={typeFilter}
                  onValueChange={(v) => {
                    setTypeFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="نوع المصروف" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الأنواع</SelectItem>
                    {(expenseTypes || []).map((t: ExpenseType) => (
                      <SelectItem key={t.id} value={String(t.id)}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={methodFilter}
                  onValueChange={(v) => {
                    setMethodFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="حساب الدفع" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الحسابات</SelectItem>
                    <SelectItem value="drawer">درج المكتب</SelectItem>
                    <SelectItem value="vault">الخزينة الرئيسية</SelectItem>
                    <SelectItem value="bank">حساب البنك</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={sourceFilter}
                  onValueChange={(v) => {
                    setSourceFilter(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="المصدر" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل المصادر</SelectItem>
                    <SelectItem value="direct">مصروف مباشر</SelectItem>
                    <SelectItem value="custody">تسوية عهدة</SelectItem>
                  </SelectContent>
                </Select>

                <div className="flex gap-1.5">
                  <Select
                    value={sortOption}
                    onValueChange={(v) => {
                      setSortOption(v as typeof sortOption);
                      setPage(1);
                    }}
                  >
                    <SelectTrigger className="h-9 flex-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="date_desc">الأحدث تاريخاً</SelectItem>
                      <SelectItem value="date_asc">الأقدم تاريخاً</SelectItem>
                      <SelectItem value="amount_desc">الأعلى مبلغاً</SelectItem>
                      <SelectItem value="amount_asc">الأقل مبلغاً</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0"
                    title="إعادة تعيين الفلاتر"
                    onClick={handleResetFilters}
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="shadow-soft">
            <CardHeader className="border-b border-border/50 pb-4 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg">سجل المصروفات</CardTitle>
                <CardDescription>
                  عرض {expenses.length} من أصل {data?.total || 0} مصروف • الإجمالي:{' '}
                  {formatCurrency(data?.filtered_summary?.total_amount ?? stats?.filtered_total ?? 0)}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {isLoading ? (
                <div className="p-6 space-y-4">
                  {[...Array(5)].map((_, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <Skeleton className="h-10 w-10 rounded-lg" />
                      <div className="space-y-2 flex-1">
                        <Skeleton className="h-4 w-1/4" />
                        <Skeleton className="h-3 w-1/3" />
                      </div>
                      <Skeleton className="h-8 w-20" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableHead className="font-semibold">التاريخ</TableHead>
                        <TableHead className="font-semibold">النوع</TableHead>
                        <TableHead className="font-semibold">حساب الدفع</TableHead>
                        <TableHead className="font-semibold">المصدر</TableHead>
                        <TableHead className="font-semibold">البيان والملاحظات</TableHead>
                        <TableHead className="font-semibold">المرفق</TableHead>
                        <TableHead className="font-semibold">المبلغ</TableHead>
                        <TableHead className="font-semibold text-center">إجراءات</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <AnimatePresence mode="popLayout">
                        {expenses.map((expense: Expense, index: number) => (
                          <motion.tr
                            key={expense.id}
                            initial={{ opacity: 0, x: -12 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0 }}
                            transition={{ delay: index * 0.02 }}
                            className="group border-b border-border/50 hover:bg-muted/50 transition-colors"
                          >
                            <TableCell className="whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <Calendar className="h-4 w-4 text-muted-foreground" />
                                <span className="text-sm">{formatDate(expense.expense_date)}</span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="secondary" className="gap-1">
                                <Tag className="h-3 w-3" />
                                {expense.expense_type?.name || '-'}
                              </Badge>
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {renderMethodBadge(expense.payment_method)}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {expense.custody ? (
                                <Badge
                                  variant="outline"
                                  className="gap-1 border-amber-400 text-amber-700 bg-amber-50 dark:bg-amber-950/30"
                                >
                                  <UserCheck className="h-3 w-3" />
                                  عهدة: {expense.custody.employee_name}
                                </Badge>
                              ) : (
                                <span className="text-xs text-muted-foreground">مباشر من الخزينة</span>
                              )}
                            </TableCell>
                            <TableCell className="max-w-xs">
                              <span className="text-sm text-muted-foreground line-clamp-2">
                                {expense.notes || expense.description || '-'}
                              </span>
                            </TableCell>
                            <TableCell className="text-center">
                              {expense.attachment_url ? (
                                <a
                                  href={expense.attachment_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                                >
                                  <Paperclip className="h-3.5 w-3.5" />
                                  عرض
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-xs text-muted-foreground">-</span>
                              )}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              <span className="font-bold text-red-600">
                                {formatCurrency(parseFloat(String(expense.amount)))}
                              </span>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center justify-center gap-1">
                                {hasPermission('expenses.create') && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    title="تعديل المصروف"
                                    className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                    onClick={() => handleOpenEditModal(expense)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                )}
                                {hasPermission('expenses.delete') && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    disabled={!!expense.custody_id}
                                    title={
                                      expense.custody_id
                                        ? 'مرتبط بتسوية عهدة ولا يحذف مباشرة'
                                        : 'حذف المصروف وإرجاع المبلغ للخزينة'
                                    }
                                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 disabled:opacity-30"
                                    onClick={() => setDeleteConfirmExpense(expense)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </motion.tr>
                        ))}
                      </AnimatePresence>
                    </TableBody>
                  </Table>

                  {/* Pagination */}
                  {data && data.last_page > 1 && (
                    <div className="flex items-center justify-center gap-2 p-4 border-t border-border/50">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page === 1}
                      >
                        السابق
                      </Button>
                      <span className="text-sm text-muted-foreground">
                        صفحة {data.current_page} من {data.last_page}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPage((p) => Math.min(data.last_page, p + 1))}
                        disabled={page === data.last_page}
                      >
                        التالي
                      </Button>
                    </div>
                  )}

                  {/* Empty State */}
                  {expenses.length === 0 && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="flex flex-col items-center justify-center py-16 text-center"
                    >
                      <div className="h-20 w-20 rounded-full bg-muted/50 flex items-center justify-center mb-4">
                        <Wallet className="h-10 w-10 text-muted-foreground" />
                      </div>
                      <h3 className="text-lg font-semibold mb-2">لا توجد مصروفات مطابقة</h3>
                      <p className="text-muted-foreground mb-4">
                        عدّل الفلاتر أو ابدأ بتسجيل مصروف جديد
                      </p>
                      {hasPermission('expenses.create') && (
                        <Button onClick={handleOpenAddModal} className="bg-red-500 hover:bg-red-600">
                          <Plus className="h-4 w-4 ml-2" />
                          إضافة مصروف
                        </Button>
                      )}
                    </motion.div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Types Tab */}
        <TabsContent value="types">
          <Card className="shadow-soft">
            <CardHeader className="border-b border-border/50 pb-4 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-lg">أنواع المصروفات</CardTitle>
                <CardDescription>
                  إدارة أنواع المصروفات ومتابعة إجمالي المنصرف لكل فئة ({expenseTypes?.length || 0} نوع)
                </CardDescription>
              </div>
              {hasPermission('expenses.create') && (
                <Button
                  onClick={() => {
                    setEditingType(null);
                    typeForm.reset({ name: '', description: '', is_active: true });
                    setTypeModalOpen(true);
                  }}
                  className="gap-2"
                >
                  <Plus className="h-4 w-4" />
                  إضافة نوع
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {typesLoading ? (
                <div className="p-6 space-y-4">
                  {[...Array(5)].map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableHead className="font-semibold">اسم النوع</TableHead>
                        <TableHead className="font-semibold">الوصف</TableHead>
                        <TableHead className="font-semibold">عدد المصروفات</TableHead>
                        <TableHead className="font-semibold">إجمالي المنصرف</TableHead>
                        <TableHead className="font-semibold">الحالة</TableHead>
                        <TableHead className="font-semibold text-center">إجراءات</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <AnimatePresence mode="popLayout">
                        {expenseTypes?.map((type: ExpenseType, index: number) => (
                          <motion.tr
                            key={type.id}
                            initial={{ opacity: 0, x: -12 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0 }}
                            transition={{ delay: index * 0.02 }}
                            className="group border-b border-border/50 hover:bg-muted/50 transition-colors"
                          >
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Tag className="h-4 w-4 text-red-500" />
                                <span className="font-medium">{type.name}</span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <span className="text-sm text-muted-foreground">
                                {type.description || '-'}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">{type.expenses_count || 0} مصروف</Badge>
                            </TableCell>
                            <TableCell>
                              <span className="font-semibold text-red-600">
                                {formatCurrency(parseFloat(String(type.expenses_sum_amount || 0)))}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge
                                className={
                                  type.is_active
                                    ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300'
                                    : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
                                }
                              >
                                {type.is_active ? 'نشط' : 'غير نشط'}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <div className="flex items-center justify-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                  onClick={() => handleEditType(type)}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                {(type.expenses_count || 0) === 0 && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                    onClick={() => setDeleteTypeId(type.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                              </div>
                            </TableCell>
                          </motion.tr>
                        ))}
                      </AnimatePresence>
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Add/Edit Expense Modal */}
      <Dialog open={modalOpen} onOpenChange={handleCloseModal}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-red-500" />
              {editingExpense ? `تعديل المصروف #${editingExpense.id}` : 'إضافة مصروف جديد'}
            </DialogTitle>
            <DialogDescription>
              {editingExpense?.custody_id
                ? 'هذا المصروف ناتج عن تسوية عهدة موظف؛ يمكنك تعديل النوع والتاريخ والملاحظات والمرفق فقط.'
                : 'سيتم خصم/تحديث المبلغ تلقائياً في حساب الخزينة المختار وسجل الحركات النقدية.'}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={form.handleSubmit((values) =>
              editingExpense ? updateMutation.mutate(values) : createMutation.mutate(values)
            )}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label>نوع المصروف *</Label>
              <Select
                value={form.watch('expense_type_id')}
                onValueChange={(value) => form.setValue('expense_type_id', value)}
              >
                <SelectTrigger className={form.formState.errors.expense_type_id ? 'border-destructive' : ''}>
                  <SelectValue placeholder="اختر النوع" />
                </SelectTrigger>
                <SelectContent>
                  {activeTypes.length === 0 ? (
                    <div className="p-4 text-center text-muted-foreground">
                      <p className="text-sm">لا توجد أنواع مصروفات نشطة</p>
                      <Button
                        type="button"
                        variant="link"
                        className="mt-2"
                        onClick={() => {
                          handleCloseModal();
                          setActiveTab('types');
                          setTypeModalOpen(true);
                        }}
                      >
                        إضافة نوع جديد
                      </Button>
                    </div>
                  ) : (
                    activeTypes.map((type: ExpenseType) => (
                      <SelectItem key={type.id} value={type.id.toString()}>
                        {type.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              {form.formState.errors.expense_type_id && (
                <p className="text-sm text-destructive">{form.formState.errors.expense_type_id.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="amount">المبلغ *</Label>
                <Input
                  id="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  disabled={!!editingExpense?.custody_id}
                  placeholder="0"
                  {...form.register('amount', { valueAsNumber: true })}
                  className={form.formState.errors.amount ? 'border-destructive' : ''}
                />
                {form.formState.errors.amount && (
                  <p className="text-sm text-destructive">{form.formState.errors.amount.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label>التاريخ *</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="w-full justify-start text-right font-normal">
                      <Calendar className="h-4 w-4 ml-2" />
                      {form.watch('expense_date') ? formatDate(form.watch('expense_date')) : 'اختر التاريخ'}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <CalendarComponent
                      mode="single"
                      selected={form.watch('expense_date')}
                      onSelect={(date) => form.setValue('expense_date', date || new Date())}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>حساب الدفع (الخزينة) *</Label>
                {effectiveAvailable !== null && !editingExpense?.custody_id && (
                  <span className="text-xs text-muted-foreground">
                    المتاح: <strong className="text-emerald-600">{formatCurrency(effectiveAvailable)}</strong>
                  </span>
                )}
              </div>
              <Select
                disabled={!!editingExpense?.custody_id}
                value={form.watch('payment_method')}
                onValueChange={(v) =>
                  form.setValue('payment_method', v as 'drawer' | 'vault' | 'bank' | 'cash')
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="اختر حساب الدفع" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="drawer">
                    <div className="flex items-center gap-2">
                      <Inbox className="h-4 w-4 text-emerald-600" />
                      درج المكتب ({formatCurrency(stats?.treasury_balances?.drawer || 0)})
                    </div>
                  </SelectItem>
                  <SelectItem value="vault">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-purple-600" />
                      الخزينة الرئيسية ({formatCurrency(stats?.treasury_balances?.vault || 0)})
                    </div>
                  </SelectItem>
                  <SelectItem value="bank">
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-blue-600" />
                      حساب البنك ({formatCurrency(stats?.treasury_balances?.bank || 0)})
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>

              {isExceedingBalance && (
                <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    تنبيه: المبلغ المدخل أكبر من الرصيد المتاح حالياً في هذا الحساب (
                    {formatCurrency(effectiveAvailable || 0)}).
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">البيان والملاحظات</Label>
              <Textarea
                id="notes"
                rows={3}
                placeholder="تفاصيل المصروف، رقم الفاتورة، الجهة المستفيدة..."
                {...form.register('notes')}
              />
            </div>

            {/* مرفق الإيصال */}
            <div className="space-y-2">
              <Label>إرفاق إيصال / فاتورة (اختياري)</Label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setAttachmentFile(file);
                    if (file) setRemoveAttachment(false);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip className="h-4 w-4" />
                  {attachmentFile ? attachmentFile.name : 'اختيار ملف (صورة أو PDF)'}
                </Button>
                {attachmentFile && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setAttachmentFile(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
                {editingExpense?.attachment_url && !attachmentFile && !removeAttachment && (
                  <div className="flex items-center gap-2 text-xs">
                    <a
                      href={editingExpense.attachment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline flex items-center gap-1"
                    >
                      المرفق الحالي <ExternalLink className="h-3 w-3" />
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-destructive"
                      onClick={() => setRemoveAttachment(true)}
                    >
                      إزالة
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={handleCloseModal}>
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
                className="bg-red-500 hover:bg-red-600"
              >
                {(createMutation.isPending || updateMutation.isPending) && (
                  <Loader2 className="h-4 w-4 ml-2 animate-spin" />
                )}
                {editingExpense ? 'حفظ التعديلات' : 'تسجيل المصروف'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add/Edit Type Modal */}
      <Dialog open={typeModalOpen} onOpenChange={handleCloseTypeModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-red-500" />
              {editingType ? 'تعديل نوع المصروف' : 'إضافة نوع مصروف جديد'}
            </DialogTitle>
            <DialogDescription>
              {editingType ? 'قم بتعديل بيانات نوع المصروف' : 'أدخل بيانات نوع المصروف الجديد'}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={typeForm.handleSubmit((values) =>
              editingType
                ? updateTypeMutation.mutate({ id: editingType.id, data: values })
                : createTypeMutation.mutate(values)
            )}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="typeName">اسم النوع *</Label>
              <Input
                id="typeName"
                placeholder="مثال: إيجار، كهرباء، رواتب..."
                {...typeForm.register('name')}
                className={typeForm.formState.errors.name ? 'border-destructive' : ''}
              />
              {typeForm.formState.errors.name && (
                <p className="text-sm text-destructive">{typeForm.formState.errors.name.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="typeDescription">الوصف (اختياري)</Label>
              <Textarea
                id="typeDescription"
                placeholder="وصف نوع المصروف"
                {...typeForm.register('description')}
              />
            </div>

            {editingType && (
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label className="font-medium">تفعيل النوع</Label>
                  <p className="text-xs text-muted-foreground">إظهار هذا النوع عند تسجيل مصروف جديد</p>
                </div>
                <Switch
                  checked={!!typeForm.watch('is_active')}
                  onCheckedChange={(checked) => typeForm.setValue('is_active', checked)}
                />
              </div>
            )}

            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={handleCloseTypeModal}>
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={createTypeMutation.isPending || updateTypeMutation.isPending}
              >
                {(createTypeMutation.isPending || updateTypeMutation.isPending) && (
                  <Loader2 className="h-4 w-4 ml-2 animate-spin" />
                )}
                {editingType ? 'تحديث' : 'إضافة'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Expense Confirmation */}
      <Dialog open={deleteConfirmExpense !== null} onOpenChange={() => setDeleteConfirmExpense(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">تأكيد حذف المصروف</DialogTitle>
            <DialogDescription>
              {deleteConfirmExpense && (
                <>
                  هل أنت متأكد من حذف مصروف{' '}
                  <strong>{deleteConfirmExpense.expense_type?.name || ''}</strong> بمبلغ{' '}
                  <strong>{formatCurrency(parseFloat(String(deleteConfirmExpense.amount)))}</strong>؟
                  سيتم إرجاع المبلغ تلقائياً إلى رصيد الخزينة وحذف الحركة المرتبطة به.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteConfirmExpense(null)}>
              إلغاء
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteConfirmExpense && deleteMutation.mutate(deleteConfirmExpense.id)}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
              تأكيد الحذف والإرجاع للخزينة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Type Confirmation */}
      <Dialog open={deleteTypeId !== null} onOpenChange={() => setDeleteTypeId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">تأكيد حذف النوع</DialogTitle>
            <DialogDescription>
              هل أنت متأكد من حذف هذا النوع؟ لا يمكن التراجع عن هذا الإجراء.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteTypeId(null)}>
              إلغاء
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteTypeId && deleteTypeMutation.mutate(deleteTypeId)}
              disabled={deleteTypeMutation.isPending}
            >
              {deleteTypeMutation.isPending && <Loader2 className="h-4 w-4 ml-2 animate-spin" />}
              حذف
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
