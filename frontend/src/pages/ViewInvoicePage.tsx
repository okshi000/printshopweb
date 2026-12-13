'use client'

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ar } from 'date-fns/locale'
import {
  ArrowLeft, Printer, Edit, CreditCard, User, Phone, Calendar, Clock, 
  CheckCircle2, AlertCircle, Loader2, Package, Coins, Receipt, Trash2,
  Archive, ArchiveRestore, Info, ExternalLink, MessageCircle, Tag, FileClock, Check
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { cn, formatCurrency, fadeInUp, staggerContainer, getPaymentStatus, getPaymentStatusColor, getPaymentStatusLabel } from '@/lib/utils'
import { invoicesApi } from '../api'
import { useAuth } from '../contexts/AuthContext'

// Helper function to safely format dates
const formatDate = (date: string | null | undefined, formatStr: string, options?: any) => {
  if (!date) return '-'
  try {
    const dateObj = new Date(date)
    if (isNaN(dateObj.getTime())) return '-'
    return format(dateObj, formatStr, options)
  } catch {
    return '-'
  }
}

interface InvoiceItem {
  id: number
  product_name: string
  quantity: number
  unit_price: number
  total_price: number
  total_cost: number
  profit: number
  notes?: string
  description?: string
  costs?: { id: number; supplier_name?: string; cost_type: string; amount: number }[]
}

interface Payment {
  id: number
  amount: number
  payment_method: string
  payment_date?: string
  created_at?: string
  notes?: string
}

interface Invoice {
  id: number
  invoice_number: string
  customer_id: number
  customer_name: string
  customer_phone?: string
  customer_whatsapp_name?: string
  customer_whatsapp_phone?: string
  customer?: {
    id: number
    name: string
    phone?: string
    phone2?: string
    whatsapp_name?: string
    whatsapp_phone?: string
    address?: string
  }
  status: string
  is_archived?: boolean
  archived_at?: string | null
  is_proforma?: boolean
  proforma_number?: string | null
  subtotal?: number
  discount?: number
  total_amount: number
  paid_amount: number
  remaining_amount: number
  delivery_date?: string
  notes?: string
  created_at: string
  items: InvoiceItem[]
  payments: Payment[]
}

const statusMap: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  new: { label: 'جديدة', color: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200', icon: <Clock className="h-4 w-4" /> },
  pending: { label: 'قيد الانتظار', color: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200', icon: <Clock className="h-4 w-4" /> },
  in_progress: { label: 'قيد التنفيذ', color: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200', icon: <Package className="h-4 w-4" /> },
  ready: { label: 'جاهزة', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200', icon: <CheckCircle2 className="h-4 w-4" /> },
  delivered: { label: 'تم التسليم', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200', icon: <CheckCircle2 className="h-4 w-4" /> },
  completed: { label: 'مكتملة', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200', icon: <CheckCircle2 className="h-4 w-4" /> },
  cancelled: { label: 'ملغاة', color: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200', icon: <AlertCircle className="h-4 w-4" /> },
}

export default function ViewInvoicePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { hasPermission } = useAuth()
  const queryClient = useQueryClient()
  const canEdit = hasPermission('invoices.edit') || hasPermission('edit invoices')
  const canDelete = hasPermission('invoices.delete') || hasPermission('delete invoices')
  const canPay = hasPermission('invoices.payment') || hasPermission('create invoice_payments')
  const canViewCosts = hasPermission('invoices.view_costs')
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('drawer')
  const [paymentType, setPaymentType] = useState('partial')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState(false)
  const [archiveConfirm, setArchiveConfirm] = useState(false)
  const [convertConfirm, setConvertConfirm] = useState(false)
  const [discountOpen, setDiscountOpen] = useState(false)
  const [discountVal, setDiscountVal] = useState('')
  const [discountType, setDiscountType] = useState<'fixed' | 'percentage'>('fixed')

  const { data: invoice, isLoading, error } = useQuery<Invoice>({
    queryKey: ['invoice', id],
    queryFn: async () => {
      const res = await invoicesApi.getById(Number(id))
      return res.data.data || res.data
    },
    enabled: !!id,
  })

  const convertToFinalMutation = useMutation({
    mutationFn: async () => invoicesApi.convertToFinal(Number(id)),
    onSuccess: (res) => {
      toast.success(res.data?.message || 'تم اعتماد الفاتورة المبدئية كفاتورة نهائية بنجاح')
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      setConvertConfirm(false)
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'فشل اعتماد الفاتورة كفاتورة نهائية'),
  })

  const paymentMutation = useMutation({
    mutationFn: async () => {
      return invoicesApi.addPayment(Number(id), {
        amount: parseFloat(paymentAmount),
        payment_method: paymentMethod,
        payment_type: paymentType,
        payment_date: new Date().toISOString(),
        notes: paymentNotes,
      })
    },
    onSuccess: () => {
      toast.success('تم تسجيل الدفعة بنجاح')
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['cash-balance'] })
      setPaymentOpen(false)
      setPaymentAmount('')
      setPaymentType('partial')
      setPaymentNotes('')
    },
    onError: (error: any) => toast.error(error.response?.data?.message || 'فشل تسجيل الدفعة'),
  })

  const statusMutation = useMutation({
    mutationFn: async (status: string) => invoicesApi.updateStatus(Number(id), status),
    onSuccess: (_, newStatus) => {
      if (newStatus === 'delivered') {
        toast.success('تم تحويل حالة الفاتورة إلى "تم التسليم" ونقلها لقسم المسلّمات')
      } else {
        toast.success('تم تحديث حالة الفاتورة بنجاح')
      }
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
    },
    onError: (error: any) => toast.error(error.response?.data?.message || 'فشل تحديث الحالة'),
  })

  const deleteMutation = useMutation({
    mutationFn: async () => invoicesApi.delete(Number(id)),
    onSuccess: () => {
      toast.success('تم حذف الفاتورة بنجاح')
      navigate('/invoices')
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'فشل حذف الفاتورة')
      setDeleteConfirm(false)
    },
  })

  const archiveMutation = useMutation({
    mutationFn: async () => invoicesApi.archive(Number(id)),
    onSuccess: () => {
      toast.success('تمت أرشفة الفاتورة بنجاح واستبعادها من الحسابات المالية')
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      setArchiveConfirm(false)
    },
    onError: (error: any) => toast.error(error.response?.data?.message || 'فشل أرشفة الفاتورة'),
  })

  const unarchiveMutation = useMutation({
    mutationFn: async () => invoicesApi.unarchive(Number(id)),
    onSuccess: () => {
      toast.success('تم إلغاء أرشفة الفاتورة واستعادتها للحسابات المالية بنجاح')
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (error: any) => toast.error(error.response?.data?.message || 'فشل استعادة الفاتورة'),
  })

  const discountMutation = useMutation({
    mutationFn: async (amount: number) => invoicesApi.update(Number(id), { discount: amount }),
    onSuccess: () => {
      toast.success('تم حفظ الخصم بنجاح')
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      setDiscountOpen(false)
    },
    onError: (error: any) => toast.error(error.response?.data?.message || 'فشل حفظ الخصم'),
  })

  const openDiscountDialog = () => {
    const currentDiscount = Number(invoice?.discount || 0)
    setDiscountVal(currentDiscount > 0 ? currentDiscount.toString() : '')
    setDiscountType('fixed')
    setDiscountOpen(true)
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-64 lg:col-span-2" />
          <Skeleton className="h-64" />
        </div>
      </div>
    )
  }

  if (error || !invoice) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="text-center">
          <AlertCircle className="mx-auto h-12 w-12 text-red-500" />
          <h2 className="mt-4 text-xl font-bold">الفاتورة غير موجودة</h2>
          <Button className="mt-4" onClick={() => navigate('/invoices')}>العودة للفواتير</Button>
        </div>
      </div>
    )
  }

  const status = statusMap[invoice.status] || statusMap.pending
  const totalCosts = invoice.items.reduce((sum, item) => sum + (parseFloat(String(item.total_cost || 0)) || 0), 0)

  return (
    <motion.div variants={staggerContainer} initial="initial" animate="animate" className="space-y-6">
      {/* Header */}
      <motion.div variants={fadeInUp} className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/invoices'))}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className={cn(
            "flex h-12 w-12 items-center justify-center rounded-xl shadow-lg",
            invoice.is_proforma
              ? "bg-gradient-to-br from-purple-500 to-indigo-600"
              : "bg-gradient-to-br from-blue-500 to-indigo-600"
          )}>
            {invoice.is_proforma ? (
              <FileClock className="h-6 w-6 text-white" />
            ) : (
              <Receipt className="h-6 w-6 text-white" />
            )}
          </div>
          <div>
            <h1 className="text-2xl font-bold">
              {invoice.is_proforma ? `فاتورة مبدئية #${invoice.proforma_number || invoice.invoice_number}` : `فاتورة #${invoice.invoice_number}`}
            </h1>
            <p className="text-sm text-muted-foreground">
              {formatDate(invoice.created_at, 'PPP', { locale: ar })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {invoice.is_proforma && (
            <Badge variant="outline" className="gap-1 bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950 dark:text-purple-300">
              <FileClock className="h-3.5 w-3.5" />
              فاتورة مبدئية
            </Badge>
          )}
          {invoice.is_archived && (
            <Badge variant="outline" className="gap-1 bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950 dark:text-amber-300">
              <Archive className="h-3.5 w-3.5" />
              مؤرشفة
            </Badge>
          )}
          {!invoice.is_proforma && (
            <Badge className={cn('gap-1', status.color)}>{status.icon}{status.label}</Badge>
          )}
          {invoice.is_proforma && canEdit && (
            <Button
              size="sm"
              className="gap-1 bg-purple-600 hover:bg-purple-700 text-white shadow-sm"
              onClick={() => setConvertConfirm(true)}
              disabled={convertToFinalMutation.isPending}
            >
              <Check className="h-4 w-4" /> اعتماد كفاتورة نهائية
            </Button>
          )}
          <Link to={`/invoices/${id}/print`}>
            <Button variant="outline" size="sm" className="gap-1">
              <Printer className="h-4 w-4" /> طباعة
            </Button>
          </Link>
          {!invoice.is_archived && canEdit && (
            <Link to={`/invoices/${id}/edit`}>
              <Button variant="outline" size="sm" className="gap-1">
                <Edit className="h-4 w-4" /> تعديل
              </Button>
            </Link>
          )}
          {!invoice.is_archived && !invoice.is_proforma && canPay && (
            <Button
              size="sm"
              className="gap-1"
              onClick={() => setPaymentOpen(true)}
              disabled={Number(invoice.remaining_amount || 0) <= 0 || invoice.status === 'cancelled'}
            >
              <CreditCard className="h-4 w-4" /> تسجيل دفعة
            </Button>
          )}
          {!invoice.is_proforma && canEdit && (
            invoice.is_archived ? (
              <Button
                variant="outline"
                size="sm"
                className="gap-1 text-amber-600 border-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950"
                onClick={() => unarchiveMutation.mutate()}
                disabled={unarchiveMutation.isPending}
              >
                <ArchiveRestore className="h-4 w-4" />
                {unarchiveMutation.isPending ? 'جاري الاستعادة...' : 'إلغاء الأرشفة'}
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="gap-1 text-slate-600 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950"
                onClick={() => setArchiveConfirm(true)}
              >
                <Archive className="h-4 w-4" /> أرشفة
              </Button>
            )
          )}
          {canDelete && (
            <Button 
              variant="destructive" 
              size="sm" 
              className="gap-1" 
              onClick={() => setDeleteConfirm(true)}
              disabled={deleteMutation.isPending}
            >
              <Trash2 className="h-4 w-4" /> حذف
            </Button>
          )}
        </div>
      </motion.div>

      {invoice.is_proforma && (
        <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-4 text-purple-900 dark:text-purple-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <FileClock className="h-5 w-5 mt-0.5 shrink-0 text-purple-600 dark:text-purple-400" />
            <div className="text-sm">
              <span className="font-semibold block mb-0.5">تنبيه: هذه فاتورة مبدئية / عرض سعر</span>
              هذه الفاتورة معزولة تماماً عن الحسابات المالية (لا تؤثر على الخزينة، الأرباح، ديون العميل، أو حسابات الموردين)، ولم يتم إدراجها في خط الإنتاج بعد. يمكنك مراجعتها وطباعتها وتعديلها، ثم اعتمادها كفاتورة نهائية عند التأكيد.
            </div>
          </div>
          {canEdit && (
            <Button
              size="sm"
              className="shrink-0 gap-1 bg-purple-600 hover:bg-purple-700 text-white self-start sm:self-auto"
              onClick={() => setConvertConfirm(true)}
              disabled={convertToFinalMutation.isPending}
            >
              <Check className="h-4 w-4" /> اعتماد الآن
            </Button>
          )}
        </div>
      )}

      {invoice.is_archived && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-800 dark:text-amber-300 flex items-start gap-3">
          <Info className="h-5 w-5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="text-sm">
            <span className="font-semibold block mb-0.5">تنبيه: هذه الفاتورة مؤرشفة ومستبعدة من المالية</span>
            هذه الفاتورة تم أرشفتها وهي خارج كافة الحسابات المالية (الإيرادات، الأرباح، التكاليف، ديون العملاء والموردين). هي محفوظة هنا للعرض والرجوع كبيانات فقط.
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Customer Info */}
          <motion.div variants={fadeInUp}>
            <Card className="overflow-hidden border shadow-sm">
              <CardHeader className="bg-muted/30 pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <User className="h-5 w-5 text-primary" /> معلومات العميل
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {/* اسم العميل */}
                  <div className="p-3 rounded-lg border bg-card/60">
                    <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                      <User className="h-4 w-4 text-primary" />
                      اسم العميل
                    </p>
                    <p className="font-semibold text-base mt-1 text-foreground">
                      {invoice.customer_name || invoice.customer?.name || 'عميل نقدي'}
                    </p>
                  </div>

                  {/* رقم الهاتف */}
                  <div className="p-3 rounded-lg border bg-card/60">
                    <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                      <Phone className="h-4 w-4 text-primary" />
                      رقم الهاتف
                    </p>
                    <p className="font-semibold text-base mt-1 text-foreground" dir="ltr">
                      {invoice.customer_phone || invoice.customer?.phone || '-'}
                    </p>
                  </div>

                  {/* اسم العميل على واتساب */}
                  <div className="p-3 rounded-lg border bg-emerald-500/5 border-emerald-500/20">
                    <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                      <MessageCircle className="h-4 w-4 text-[#25D366]" />
                      اسم العميل على واتساب
                    </p>
                    <p className="font-semibold text-base mt-1 text-emerald-700 dark:text-emerald-400">
                      {invoice.customer_whatsapp_name || invoice.customer?.whatsapp_name || '-'}
                    </p>
                  </div>

                  {/* رقم الهاتف على واتساب */}
                  <div className="p-3 rounded-lg border bg-emerald-500/5 border-emerald-500/20">
                    <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                      <MessageCircle className="h-4 w-4 text-[#25D366]" />
                      رقم الهاتف على واتساب
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-1 flex-wrap">
                      <span className="font-bold text-base tracking-wide text-foreground" dir="ltr">
                        {invoice.customer_whatsapp_phone || invoice.customer?.whatsapp_phone || '-'}
                      </span>
                      {(invoice.customer_whatsapp_phone || invoice.customer?.whatsapp_phone) && (
                        <a
                          href={`https://wa.me/${(invoice.customer_whatsapp_phone || invoice.customer?.whatsapp_phone || '').replace(/[^0-9]/g, '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-md bg-[#25D366] hover:bg-[#20ba59] text-white font-medium shadow-sm transition-colors"
                          title="فتح محادثة واتساب مباشرة"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>محادثة واتساب</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {invoice.delivery_date && (
                    <div className="sm:col-span-2 p-3 rounded-lg border bg-card/60">
                      <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-muted-foreground" />
                        تاريخ التسليم
                      </p>
                      <p className="font-medium mt-1">
                        {formatDate(invoice.delivery_date, 'PPP', { locale: ar })}
                      </p>
                    </div>
                  )}
                </div>

                {invoice.notes && (
                  <div className="mt-4 pt-3 border-t">
                    <p className="text-xs font-medium text-muted-foreground">ملاحظات</p>
                    <p className="mt-1 text-sm">{invoice.notes}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>

          {/* Items */}
          <motion.div variants={fadeInUp}>
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Package className="h-5 w-5" /> بنود الفاتورة
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>المنتج</TableHead>
                      <TableHead className="text-center">الكمية</TableHead>
                      <TableHead className="text-left">السعر</TableHead>
                      <TableHead className="text-left">الإجمالي</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div>
                            <p className="font-medium">{item.product_name}</p>
                            {(item.description || item.notes) && <p className="text-xs text-muted-foreground">{item.description || item.notes}</p>}
                            {canViewCosts && item.costs && item.costs.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {item.costs.map((cost) => (
                                  <Badge key={cost.id} variant="outline" className="text-xs">
                                    <Coins className="h-3 w-3 ml-1" />
                                    {cost.cost_type}: {formatCurrency(cost.amount)}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-center">{item.quantity}</TableCell>
                        <TableCell className="text-left">{formatCurrency(parseFloat(String(item.unit_price)))}</TableCell>
                        <TableCell className="text-left font-medium">{formatCurrency(parseFloat(String(item.total_price || 0)))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </motion.div>

          {/* Payments */}
          <motion.div variants={fadeInUp}>
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <CreditCard className="h-5 w-5" /> سجل الدفعات
                </CardTitle>
              </CardHeader>
              <CardContent>
                {invoice.payments.length === 0 ? (
                  <p className="text-center text-muted-foreground py-4">لا توجد دفعات مسجلة</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>التاريخ</TableHead>
                        <TableHead>طريقة الدفع</TableHead>
                        <TableHead className="text-left">المبلغ</TableHead>
                        <TableHead>ملاحظات</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoice.payments.map((payment) => (
                        <TableRow key={payment.id}>
                          <TableCell>
                            {formatDate(payment.payment_date || payment.created_at, 'PPP', { locale: ar })}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {payment.payment_method === 'drawer'
                                ? 'درج المكتب (نقدي)'
                                : payment.payment_method === 'vault'
                                  ? 'الخزينة الرئيسية'
                                  : payment.payment_method === 'cash'
                                    ? 'نقدي'
                                    : payment.payment_method === 'bank'
                                      ? 'حساب البنك'
                                      : payment.payment_method}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-left font-medium text-emerald-600">
                            {formatCurrency(payment.amount)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{payment.notes || '-'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* Sidebar */}
        <motion.div variants={fadeInUp} className="space-y-6">
          {/* Summary */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-lg">ملخص الفاتورة</CardTitle>
              {!invoice.is_archived && canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs text-primary border-primary/20 hover:bg-primary/10"
                  onClick={openDiscountDialog}
                >
                  <Tag className="h-3.5 w-3.5" />
                  {Number(invoice.discount || 0) > 0 ? 'تعديل الخصم' : 'إضافة خصم'}
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">المجموع الفرعي:</span>
                <span className="font-medium">
                  {formatCurrency(Number(invoice.subtotal || 0) || (Number(invoice.total_amount) + Number(invoice.discount || 0)))}
                </span>
              </div>
              {Number(invoice.discount || 0) > 0 && (
                <div className="flex justify-between items-center text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2.5 py-1.5 rounded-lg border border-rose-500/20">
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    <Tag className="h-3.5 w-3.5" />
                    الخصم على الفاتورة:
                  </span>
                  <span className="font-bold text-sm" dir="ltr">- {formatCurrency(Number(invoice.discount || 0))}</span>
                </div>
              )}
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground font-semibold">الإجمالي الكلي:</span>
                <span className="font-bold text-lg text-primary">{formatCurrency(invoice.total_amount)}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">حالة الفاتورة:</span>
                {invoice.is_proforma ? (
                  <Badge variant="outline" className="gap-1 bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950 dark:text-purple-300">
                    <FileClock className="h-3 w-3" /> مبدئية (لا تسجل دفعات)
                  </Badge>
                ) : (
                  <Badge className={cn("gap-1", getPaymentStatusColor(getPaymentStatus(invoice.total_amount, invoice.paid_amount)))}>
                    {getPaymentStatusLabel(getPaymentStatus(invoice.total_amount, invoice.paid_amount))}
                  </Badge>
                )}
              </div>
              {canViewCosts && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">التكاليف:</span>
                  <span className="font-medium text-orange-600">{formatCurrency(totalCosts)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">المدفوع:</span>
                <span className="font-medium text-emerald-600">{formatCurrency(invoice.paid_amount)}</span>
              </div>
              <div className="border-t pt-3 flex justify-between">
                <span className="font-semibold">المتبقي:</span>
                <span className={cn('text-xl font-bold', invoice.remaining_amount > 0 ? 'text-red-600' : 'text-emerald-600')}>
                  {formatCurrency(invoice.remaining_amount)}
                </span>
              </div>
              {canViewCosts && (
                <div className="border-t pt-3 flex justify-between">
                  <span className="text-muted-foreground">صافي الربح:</span>
                  <span className={cn('font-semibold', invoice.total_amount - totalCosts >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                    {formatCurrency(invoice.total_amount - totalCosts)}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Status Update */}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">
                {invoice.is_proforma ? 'حالة الاعتماد' : 'تحديث الحالة'}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {invoice.is_proforma ? (
                <div className="space-y-3">
                  <div className="rounded-lg bg-purple-500/10 border border-purple-500/20 p-3 text-xs text-purple-900 dark:text-purple-200">
                    هذه الفاتورة مبدئية ولم تدخل خط الإنتاج بعد. لاعتمادها وبدء مراحل العمل وإدخالها في المالية، اضغط الزر أدناه.
                  </div>
                  {canEdit && (
                    <Button
                      className="w-full gap-2 bg-purple-600 hover:bg-purple-700 text-white"
                      onClick={() => setConvertConfirm(true)}
                      disabled={convertToFinalMutation.isPending}
                    >
                      <Check className="h-4 w-4" /> اعتماد كفاتورة نهائية
                    </Button>
                  )}
                </div>
              ) : (
                <Select value={invoice.status} onValueChange={(v) => statusMutation.mutate(v)} disabled={statusMutation.isPending || !canEdit || !!invoice.is_archived}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="new">جديدة</SelectItem>
                    <SelectItem value="in_progress">قيد التنفيذ</SelectItem>
                    <SelectItem value="ready">جاهزة</SelectItem>
                    <SelectItem value="delivered">تم التسليم</SelectItem>
                    <SelectItem value="cancelled">ملغاة</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* Payment Dialog */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>تسجيل دفعة جديدة</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>المبلغ *</Label>
                <Button 
                  type="button" 
                  variant="link" 
                  className="h-auto p-0 text-sm h-6" 
                  onClick={() => {
                    setPaymentAmount(invoice.remaining_amount.toString())
                    setPaymentType('full')
                  }}
                >
                  تسديد كامل المبلغ
                </Button>
              </div>
              <Input
                type="number"
                min={0.01}
                max={invoice.remaining_amount}
                step="0.01"
                value={paymentAmount}
                onChange={(e) => {
                  let val = e.target.value;
                  const num = parseFloat(val);
                  if (val && !isNaN(num) && num > invoice.remaining_amount) {
                    val = invoice.remaining_amount.toString();
                  }
                  setPaymentAmount(val);
                  const clamped = parseFloat(val);
                  if (!isNaN(clamped) && Math.abs(clamped - Number(invoice.remaining_amount)) <= 0.01) {
                    setPaymentType('full');
                  } else {
                    setPaymentType('partial');
                  }
                }}
                placeholder={`المتبقي: ${formatCurrency(invoice.remaining_amount)}`}
              />
            </div>
            <div className="space-y-2">
              <Label>حساب الاستلام / طريقة الدفع</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="drawer">💵 درج المكتب (نقدي)</SelectItem>
                  <SelectItem value="vault">🏦 الخزينة الرئيسية (نقدي)</SelectItem>
                  <SelectItem value="bank">💳 حساب البنك (تحويل)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>نوع الدفعة</Label>
              <Select value={paymentType} onValueChange={setPaymentType}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="partial">دفعة جزئية</SelectItem>
                  <SelectItem value="full">دفعة كاملة</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>ملاحظات</Label>
              <Textarea value={paymentNotes} onChange={(e) => setPaymentNotes(e.target.value)} placeholder="ملاحظات اختيارية" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentOpen(false)}>إلغاء</Button>
            <Button
              onClick={() => {
                const amt = parseFloat(paymentAmount)
                if (isNaN(amt) || amt <= 0) {
                  toast.error('يرجى إدخال مبلغ صحيح أكبر من صفر')
                  return
                }
                paymentMutation.mutate()
              }}
              disabled={!paymentAmount || Number(paymentAmount) <= 0 || paymentMutation.isPending}
            >
              {paymentMutation.isPending && <Loader2 className="h-4 w-4 animate-spin ml-2" />}
              تأكيد الدفعة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteConfirm} onOpenChange={setDeleteConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive">تأكيد حذف الفاتورة</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p>هل أنت متأكد من حذف الفاتورة <strong>#{invoice.invoice_number}</strong>؟</p>
            <p className="text-sm text-muted-foreground mt-2">لا يمكن التراجع عن هذا الإجراء.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirm(false)}>إلغاء</Button>
            <Button 
              variant="destructive" 
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin ml-2" />}
              حذف الفاتورة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archive Confirmation Dialog */}
      <Dialog open={archiveConfirm} onOpenChange={setArchiveConfirm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <Archive className="h-5 w-5" />
              تأكيد أرشفة الفاتورة
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2 text-foreground/80">
              <p>
                هل أنت متأكد من أرشفة الفاتورة رقم{' '}
                <span className="font-bold text-foreground">#{invoice.invoice_number}</span>؟
              </p>
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-300">
                ⚠️ بمجرد الأرشفة، ستخرج هذه الفاتورة من كافة الحسابات المالية وتقارير الإيرادات والأرباح ومستحقات الديون، وستبقى فقط كمرجع بيانات.
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setArchiveConfirm(false)}>
              إلغاء
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white gap-2"
              onClick={() => archiveMutation.mutate()}
              disabled={archiveMutation.isPending}
            >
              <Archive className="h-4 w-4" />
              {archiveMutation.isPending ? 'جاري الأرشفة...' : 'تأكيد الأرشفة'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Convert To Final Confirmation Dialog */}
      <Dialog open={convertConfirm} onOpenChange={setConvertConfirm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-purple-600">
              <Check className="h-5 w-5" />
              تأكيد اعتماد الفاتورة كفاتورة نهائية
            </DialogTitle>
            <DialogDescription className="space-y-3 pt-2 text-foreground/80">
              <p>
                هل ترغب في اعتماد الفاتورة المبدئية رقم{' '}
                <span className="font-bold text-foreground">#{invoice.proforma_number || invoice.invoice_number}</span> وتحويلها إلى فاتورة نهائية ورسمية؟
              </p>
              <div className="rounded-lg bg-purple-500/10 border border-purple-500/20 p-3 text-xs space-y-1 text-purple-950 dark:text-purple-200">
                <p className="font-semibold">عند الاعتماد سيتم تلقائياً:</p>
                <ul className="list-disc list-inside space-y-0.5">
                  <li>توليد رقم فاتورة رسمي نهائي (INV-YYYY-XXXX).</li>
                  <li>إدراج الفاتورة في الحسابات المالية، الإيرادات، وديون العميل.</li>
                  <li>تحديث أرصدة الموردين وإدراج بنود الفاتورة في لوحة خط الإنتاج (كانبان).</li>
                  <li>إتاحة تسجيل الدفعات النقدية والتحويلات عليها.</li>
                </ul>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setConvertConfirm(false)}>
              إلغاء
            </Button>
            <Button
              className="bg-purple-600 hover:bg-purple-700 text-white gap-2"
              onClick={() => convertToFinalMutation.mutate()}
              disabled={convertToFinalMutation.isPending}
            >
              {convertToFinalMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جاري الاعتماد...
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  تأكيد الاعتماد النهائي
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Discount Dialog */}
      <Dialog open={discountOpen} onOpenChange={setDiscountOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-primary" />
              إضافة / تعديل خصم على الفاتورة
            </DialogTitle>
            <DialogDescription>
              حدد مبلغ أو نسبة الخصم لتطبيقها على إجمالي الفاتورة
            </DialogDescription>
          </DialogHeader>

          {invoice && (() => {
            const currentSubtotal = Number(invoice.subtotal || 0) || (Number(invoice.total_amount) + Number(invoice.discount || 0))
            const rawVal = parseFloat(discountVal) || 0
            const previewDiscount = discountType === 'percentage'
              ? (currentSubtotal * Math.min(100, Math.max(0, rawVal))) / 100
              : Math.min(currentSubtotal, Math.max(0, rawVal))
            const previewTotal = Math.max(0, currentSubtotal - previewDiscount)
            const previewRemaining = Math.max(0, previewTotal - Number(invoice.paid_amount || 0))

            return (
              <div className="space-y-4 py-2">
                <div className="flex justify-between items-center p-3 rounded-lg bg-muted/50 border text-sm">
                  <span className="text-muted-foreground">المجموع الفرعي الحالي:</span>
                  <span className="font-bold text-base">{formatCurrency(currentSubtotal)}</span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">نوع الخصم</Label>
                    <div className="flex items-center rounded-md border bg-background p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setDiscountType('fixed')}
                        className={cn(
                          "px-2.5 py-1 rounded text-xs font-medium transition-colors",
                          discountType === 'fixed' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        مبلغ نقدي (د.ل)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountType('percentage')}
                        className={cn(
                          "px-2.5 py-1 rounded text-xs font-medium transition-colors",
                          discountType === 'percentage' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        نسبة مئوية (%)
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      max={discountType === 'percentage' ? 100 : currentSubtotal}
                      step="any"
                      placeholder={discountType === 'percentage' ? "0 %" : "0.00 د.ل"}
                      value={discountVal}
                      onChange={(e) => setDiscountVal(e.target.value)}
                      className="pl-9 font-mono text-base"
                      dir="ltr"
                      autoFocus
                    />
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground font-semibold pointer-events-none">
                      {discountType === 'percentage' ? '%' : 'د.ل'}
                    </span>
                  </div>
                </div>

                {/* معاينة الحسابات */}
                <div className="rounded-lg border bg-card p-3 space-y-2 text-sm">
                  <div className="flex justify-between items-center text-rose-600 dark:text-rose-400 font-medium">
                    <span>مبلغ الخصم المحسوب:</span>
                    <span className="font-bold" dir="ltr">- {formatCurrency(previewDiscount)}</span>
                  </div>
                  <div className="flex justify-between items-center border-t pt-2">
                    <span className="font-semibold text-foreground">الإجمالي الجديد:</span>
                    <span className="font-bold text-base text-primary">{formatCurrency(previewTotal)}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs text-muted-foreground">
                    <span>المتبقي الجديد بعد الدفعات:</span>
                    <span className={cn("font-semibold", previewRemaining > 0 ? "text-red-600" : "text-emerald-600")}>
                      {formatCurrency(previewRemaining)}
                    </span>
                  </div>
                </div>

                <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 pt-2">
                  <div>
                    {Number(invoice.discount || 0) > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs w-full sm:w-auto"
                        onClick={() => discountMutation.mutate(0)}
                        disabled={discountMutation.isPending}
                      >
                        إلغاء الخصم (0 د.ل)
                      </Button>
                    )}
                  </div>
                  <div className="flex gap-2 w-full sm:w-auto justify-end">
                    <Button type="button" variant="outline" onClick={() => setDiscountOpen(false)}>
                      إلغاء
                    </Button>
                    <Button
                      type="button"
                      onClick={() => discountMutation.mutate(previewDiscount)}
                      disabled={discountMutation.isPending}
                      className="gap-1.5"
                    >
                      {discountMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                      حفظ الخصم
                    </Button>
                  </div>
                </DialogFooter>
              </div>
            )
          })()}
        </DialogContent>
      </Dialog>
    </motion.div>
  )
}
