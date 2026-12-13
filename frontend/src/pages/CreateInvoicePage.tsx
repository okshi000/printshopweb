'use client'

import { useState, useMemo, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ar } from 'date-fns/locale'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Plus, Trash2, ArrowLeft, Package, Coins, Receipt, Loader2, Calendar as CalendarIcon, Tag, FileClock
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { cn, formatCurrency, fadeInUp, staggerContainer } from '@/lib/utils'
import { invoicesApi, customersApi, productsApi, suppliersApi } from '../api'
import { useAuth } from '../contexts/AuthContext'
import type { Customer, Product } from '../types'
import { QuickAddCustomerDialog } from '@/components/quick-add/QuickAddCustomerDialog'
import { QuickAddProductDialog } from '@/components/quick-add/QuickAddProductDialog'

// Generate a UUID compatible with all browsers
const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  // Fallback for older browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

interface Supplier { id: number; name: string }

interface ItemCost {
  id: string
  supplier_id: string | null
  cost_type: string
  amount: number
}

interface InvoiceItem {
  id: string
  product_id: string | null
  quantity: number
  price: number
  item_notes: string
  costs: ItemCost[]
}
export default function CreateInvoicePage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { hasPermission } = useAuth()
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const isEditMode = !!id
  
  const [items, setItems] = useState<InvoiceItem[]>([])
  const [customerId, setCustomerId] = useState<string>('')
  const [deliveryDate, setDeliveryDate] = useState<Date | null>(null)
  const [notes, setNotes] = useState('')
  const [isLoadingInvoice, setIsLoadingInvoice] = useState(false)
  const [discountValue, setDiscountValue] = useState<string>('')
  const [discountType, setDiscountType] = useState<'fixed' | 'percentage'>('fixed')
  const [isProforma, setIsProforma] = useState(
    searchParams.get('type') === 'proforma' || searchParams.get('proforma') === 'true'
  )
  const [hasPayments, setHasPayments] = useState(false)

  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false)
  const [productModalItemId, setProductModalItemId] = useState<string | null>(null)

  // Set customer from URL parameter if provided
  useEffect(() => {
    const customerParam = searchParams.get('customer')
    if (customerParam && !isEditMode) {
      setCustomerId(customerParam)
    }
  }, [searchParams, isEditMode])

  // Load invoice data when in edit mode
  useEffect(() => {
    if (isEditMode && id) {
      setIsLoadingInvoice(true)
      invoicesApi.getById(Number(id))
        .then((res) => {
          const invoice = res.data.data || res.data
          setCustomerId(invoice.customer_id?.toString() || '')
          setDeliveryDate(invoice.delivery_date ? new Date(invoice.delivery_date) : null)
          setNotes(invoice.notes || '')
          setIsProforma(!!invoice.is_proforma)
          setHasPayments(Number(invoice.paid_amount || 0) > 0 || (Array.isArray(invoice.payments) && invoice.payments.length > 0))
          if (invoice.discount && Number(invoice.discount) > 0) {
            setDiscountValue(Number(invoice.discount).toString())
            setDiscountType('fixed')
          }
          
          // Convert invoice items to form format
          const formItems: InvoiceItem[] = invoice.items.map((item: any) => ({
            id: generateUUID(),
            product_id: item.product_id?.toString() || null,
            quantity: item.quantity,
            price: item.unit_price,
            item_notes: item.description || '',
            costs: item.costs?.map((cost: any) => ({
              id: generateUUID(),
              supplier_id: cost.supplier_id?.toString() || null,
              cost_type: cost.cost_type,
              amount: cost.amount,
            })) || [],
          }))
          setItems(formItems)
        })
        .catch((error) => {
          toast.error('فشل تحميل بيانات الفاتورة')
          console.error(error)
        })
        .finally(() => {
          setIsLoadingInvoice(false)
        })
    }
  }, [isEditMode, id])

  const { data: customers, isLoading: customersLoading } = useQuery({
    queryKey: ['customers-all'],
    queryFn: async () => {
      const res = await customersApi.list({ active_only: true, all: true })
      return res.data.data || res.data
    },
    staleTime: 5 * 60 * 1000,
  })

  const { data: products, isLoading: productsLoading } = useQuery({
    queryKey: ['products-all'],
    queryFn: async () => {
      const res = await productsApi.list({ all: true })
      return res.data.data || res.data
    },
    staleTime: 5 * 60 * 1000,
  })

  const { data: suppliers } = useQuery({
    queryKey: ['suppliers-all'],
    queryFn: async () => {
      const res = await suppliersApi.list({ active_only: true, all: true })
      return res.data.data || res.data
    },
    staleTime: 5 * 60 * 1000,
  })

  const customerOptions = useMemo(() =>
    (customers || []).map((c: Customer) => ({ value: c.id.toString(), label: c.name })),
    [customers]
  )

  const productOptions = useMemo(() =>
    (products || []).map((p: Product) => ({ value: p.id.toString(), label: p.name })),
    [products]
  )

  const supplierOptions = useMemo(() =>
    (suppliers || []).map((s: Supplier) => ({ value: s.id.toString(), label: s.name })),
    [suppliers]
  )

  const createMutation = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      if (isEditMode && id) {
        return invoicesApi.update(Number(id), data)
      }
      return invoicesApi.create(data)
    },
    onSuccess: (res) => {
      const invoiceData = res.data?.invoice || res.data?.data || res.data
      queryClient.invalidateQueries({ queryKey: ['invoices'] })
      queryClient.invalidateQueries({ queryKey: ['invoice', id] })
      queryClient.invalidateQueries({ queryKey: ['invoice'] })
      queryClient.invalidateQueries({ queryKey: ['invoices-statistics-tab-counts'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['kanban'] })
      toast.success(isEditMode ? 'تم تحديث الفاتورة بنجاح' : 'تم إنشاء الفاتورة بنجاح')
      navigate(`/invoices/${invoiceData?.id || id}`)
    },
    onError: (error: any) => toast.error(error.response?.data?.message || (isEditMode ? 'فشل تحديث الفاتورة' : 'فشل إنشاء الفاتورة')),
  })

  const addItem = () => {
    setItems([...items, {
      id: generateUUID(),
      product_id: null,
      quantity: 1,
      price: 0,
      item_notes: '',
      costs: [],
    }])
  }

  const removeItem = (itemId: string) => {
    setItems(items.filter((item) => item.id !== itemId))
  }

  const updateItem = (itemId: string, field: keyof InvoiceItem, value: unknown) => {
    setItems(items.map((item) => item.id === itemId ? { ...item, [field]: value } : item))
  }

  const selectProduct = (itemId: string, productId: string) => {
    const product = products?.find((p: Product) => p.id.toString() === productId)
    if (product) {
      setItems(items.map((item) =>
        item.id === itemId
          ? { ...item, product_id: productId, price: parseFloat(String(product.unit_price || product.default_price || '0')) }
          : item
      ))
    }
  }

  const addCost = (itemId: string) => {
    setItems(items.map((item) =>
      item.id === itemId
        ? { ...item, costs: [...item.costs, { id: generateUUID(), supplier_id: null, cost_type: '', amount: 0 }] }
        : item
    ))
  }

  const removeCost = (itemId: string, costId: string) => {
    setItems(items.map((item) =>
      item.id === itemId ? { ...item, costs: item.costs.filter((c) => c.id !== costId) } : item
    ))
  }

  const updateCost = (itemId: string, costId: string, field: keyof ItemCost, value: unknown) => {
    setItems(items.map((item) =>
      item.id === itemId
        ? { ...item, costs: item.costs.map((c) => c.id === costId ? { ...c, [field]: value } : c) }
        : item
    ))
  }

  const subtotal = useMemo(() => items.reduce((sum, item) => sum + (item.quantity * item.price), 0), [items])
  const totalCosts = useMemo(() => items.reduce((sum, item) => sum + item.costs.reduce((cs, c) => cs + (parseFloat(String(c.amount)) || 0), 0), 0), [items])

  const calculatedDiscount = useMemo(() => {
    const val = parseFloat(discountValue)
    if (isNaN(val) || val <= 0) return 0
    if (discountType === 'percentage') {
      const pct = Math.min(100, val)
      return (subtotal * pct) / 100
    }
    return Math.min(subtotal, val)
  }, [discountValue, discountType, subtotal])

  const finalTotal = useMemo(() => Math.max(0, subtotal - calculatedDiscount), [subtotal, calculatedDiscount])

  const handleSubmit = () => {
    if (!customerId) {
      toast.error('يرجى اختيار العميل')
      return
    }
    if (items.length === 0) {
      toast.error('يرجى إضافة بند واحد على الأقل')
      return
    }

    const data = {
      is_proforma: isProforma,
      customer_id: parseInt(customerId),
      delivery_date: deliveryDate ? format(deliveryDate, 'yyyy-MM-dd') : null,
      notes,
      discount: calculatedDiscount,
      items: items.map((item) => ({
        product_id: item.product_id ? parseInt(item.product_id) : null,
        quantity: item.quantity,
        unit_price: item.price,
        description: item.item_notes,
        costs: item.costs.map((c) => ({
          supplier_id: c.supplier_id ? parseInt(c.supplier_id) : null,
          cost_type: c.cost_type,
          amount: c.amount,
        })),
      })),
    }
    createMutation.mutate(data)
  }

  if (customersLoading || productsLoading || isLoadingInvoice) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96" />
      </div>
    )
  }

  return (
    <motion.div variants={staggerContainer} initial="initial" animate="animate" className="space-y-6">
      <motion.div variants={fadeInUp} className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/invoices')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className={cn(
            "flex h-12 w-12 items-center justify-center rounded-xl shadow-lg transition-colors",
            isProforma ? "bg-gradient-to-br from-purple-500 to-indigo-600 shadow-purple-500/25" : "bg-gradient-to-br from-blue-500 to-indigo-600 shadow-blue-500/25"
          )}>
            {isProforma ? <FileClock className="h-6 w-6 text-white" /> : <Receipt className="h-6 w-6 text-white" />}
          </div>
          <div>
            <h1 className="text-2xl font-bold">
              {isEditMode 
                ? (isProforma ? 'تعديل الفاتورة المبدئية' : 'تعديل الفاتورة') 
                : (isProforma ? 'إنشاء فاتورة مبدئية جديدة' : 'إنشاء فاتورة جديدة')}
            </h1>
            <p className="text-sm text-muted-foreground">
              {isProforma 
                ? 'عرض سعر / فاتورة مبدئية (مستبعدة من الحسابات المالية حتى يتم اعتمادها)' 
                : (isEditMode ? 'تعديل بيانات الفاتورة' : 'إضافة فاتورة جديدة للعميل')}
            </p>
          </div>
        </div>
      </motion.div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Invoice Details */}
        <motion.div variants={fadeInUp} className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">معلومات الفاتورة</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Type Switcher */}
              <div className="rounded-xl border p-3.5 bg-muted/20 space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground">نوع الفاتورة</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsProforma(false)}
                    className={cn(
                      "flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-sm font-medium transition-all",
                      !isProforma
                        ? "bg-primary text-primary-foreground border-primary shadow-sm"
                        : "bg-card hover:bg-accent text-muted-foreground border-border"
                    )}
                  >
                    <Receipt className="h-4 w-4" />
                    <span>فاتورة نهائية</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditMode && hasPayments) {
                        toast.error('لا يمكن تحويل الفاتورة إلى مبدئية لوجود دفعات مسجلة عليها')
                        return
                      }
                      setIsProforma(true)
                    }}
                    disabled={isEditMode && hasPayments}
                    className={cn(
                      "flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-sm font-medium transition-all",
                      isProforma
                        ? "bg-purple-600 text-white border-purple-600 shadow-sm"
                        : "bg-card hover:bg-accent text-muted-foreground border-border",
                      isEditMode && hasPayments && "opacity-50 cursor-not-allowed"
                    )}
                  >
                    <FileClock className="h-4 w-4" />
                    <span>فاتورة مبدئية (عرض سعر)</span>
                  </button>
                </div>
                {isEditMode && hasPayments && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    ⚠️ لا يمكن تحويل هذه الفاتورة إلى مبدئية نظراً لوجود دفعات مالية مسجلة عليها.
                  </p>
                )}
                {isProforma && (
                  <div className="rounded-lg bg-purple-500/10 border border-purple-500/20 p-2.5 text-xs text-purple-900 dark:text-purple-300 flex items-start gap-2">
                    <FileClock className="h-4 w-4 shrink-0 mt-0.5 text-purple-600 dark:text-purple-400" />
                    <span>
                      <strong>فاتورة مبدئية:</strong> لن تدخل في أي حسابات مالية أو أرباح أو ديون أو مراحل العمل (كانبان) حتى تعتمدها كفاتورة نهائية.
                    </span>
                  </div>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>العميل *</Label>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <SearchableSelect
                        value={customerId}
                        onValueChange={setCustomerId}
                        options={customerOptions}
                        placeholder="اختر العميل"
                        searchPlaceholder="ابحث عن عميل..."
                        isLoading={customersLoading}
                      />
                    </div>
                    <Button 
                      type="button" 
                      variant="outline" 
                      className="px-3 shrink-0 h-11" 
                      onClick={() => setIsCustomerModalOpen(true)}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>تاريخ التسليم</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn('w-full justify-start text-right', !deliveryDate && 'text-muted-foreground')}>
                        <CalendarIcon className="ml-2 h-4 w-4" />
                        {deliveryDate ? format(deliveryDate, 'PPP', { locale: ar }) : 'اختر تاريخ'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar mode="single" selected={deliveryDate || undefined} onSelect={(d) => setDeliveryDate(d || null)} />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
              <div className="space-y-2">
                <Label>ملاحظات</Label>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات على الفاتورة" />
              </div>
            </CardContent>
          </Card>

          {/* Items */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-lg">البنود</CardTitle>
              <Button onClick={addItem} size="sm" className="gap-1">
                <Plus className="h-4 w-4" /> إضافة بند
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {items.length === 0 ? (
                <div className="py-8 text-center text-muted-foreground">
                  <Package className="mx-auto h-12 w-12 opacity-50" />
                  <p className="mt-2">لا توجد بنود. اضغط على "إضافة بند" للبدء.</p>
                </div>
              ) : (
                items.map((item, idx) => (
                  <Card key={item.id} className="border-dashed">
                    <CardContent className="pt-4 space-y-4">
                      <div className="flex items-start justify-between">
                        <Badge variant="outline">بند {idx + 1}</Badge>
                        <Button variant="ghost" size="icon" className="text-red-600" onClick={() => removeItem(item.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-4">
                        <div className="sm:col-span-2 space-y-2">
                          <Label>المنتج</Label>
                          <div className="flex gap-2">
                            <div className="flex-1">
                              <SearchableSelect
                                value={item.product_id || ''}
                                onValueChange={(v) => selectProduct(item.id, v)}
                                options={productOptions}
                                placeholder="اختر المنتج"
                                searchPlaceholder="ابحث عن منتج..."
                                isLoading={productsLoading}
                              />
                            </div>
                            <Button 
                              type="button" 
                              variant="outline" 
                              className="px-3 shrink-0 h-11" 
                              onClick={() => setProductModalItemId(item.id)}
                            >
                              <Plus className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label>الكمية</Label>
                          <Input type="number" min={1} value={item.quantity} onChange={(e) => updateItem(item.id, 'quantity', parseInt(e.target.value) || 1)} />
                        </div>
                        <div className="space-y-2">
                          <Label>السعر</Label>
                          <Input type="number" min={0} step="0.01" value={item.price} onChange={(e) => updateItem(item.id, 'price', parseFloat(e.target.value) || 0)} />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>ملاحظات البند</Label>
                        <Input value={item.item_notes} onChange={(e) => updateItem(item.id, 'item_notes', e.target.value)} placeholder="ملاحظات" />
                      </div>

                      {/* Costs */}
                      {hasPermission('invoices.manage_costs') && (
                        <div className="border-t pt-4">
                          <div className="flex items-center justify-between mb-2">
                            <Label className="flex items-center gap-1"><Coins className="h-4 w-4" /> التكاليف</Label>
                            <Button variant="outline" size="sm" onClick={() => addCost(item.id)}>
                              <Plus className="h-3 w-3" /> تكلفة
                            </Button>
                          </div>
                          {item.costs.map((cost) => (
                            <div key={cost.id} className="flex items-end gap-2 mb-2">
                              <div className="flex-1 space-y-1">
                                <Label className="text-xs">المورد</Label>
                                <SearchableSelect
                                  value={cost.supplier_id || ''}
                                  onValueChange={(v) => updateCost(item.id, cost.id, 'supplier_id', v)}
                                  options={supplierOptions}
                                  placeholder="اختر"
                                  searchPlaceholder="ابحث عن مورد..."
                                  triggerClassName="h-9"
                                />
                              </div>
                              <div className="flex-1 space-y-1">
                                <Label className="text-xs">النوع</Label>
                                <Input className="h-9" value={cost.cost_type} onChange={(e) => updateCost(item.id, cost.id, 'cost_type', e.target.value)} placeholder="طباعة خارجية" />
                              </div>
                              <div className="w-28 space-y-1">
                                <Label className="text-xs">المبلغ</Label>
                                <Input className="h-9" type="number" min={0} value={cost.amount} onChange={(e) => updateCost(item.id, cost.id, 'amount', parseFloat(e.target.value) || 0)} />
                              </div>
                              <Button variant="ghost" size="icon" className="h-9 text-red-600" onClick={() => removeCost(item.id, cost.id)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="text-left text-sm font-medium">
                        إجمالي البند: <span className="text-primary">{formatCurrency(item.quantity * item.price)}</span>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Summary */}
        <motion.div variants={fadeInUp}>
          <Card className="sticky top-4">
            <CardHeader>
              <CardTitle className="text-lg">ملخص الفاتورة</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">المجموع الفرعي:</span>
                  <span className="font-semibold">{formatCurrency(subtotal)}</span>
                </div>

                {/* حقل الخصم */}
                <div className="rounded-lg border bg-muted/40 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <Tag className="h-3.5 w-3.5 text-primary" />
                      الخصم على الإجمالي
                    </Label>
                    <div className="flex items-center rounded-md border bg-background p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setDiscountType('fixed')}
                        className={cn(
                          "px-2 py-0.5 rounded text-[11px] font-medium transition-colors",
                          discountType === 'fixed' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        مبلغ (د.ل)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiscountType('percentage')}
                        className={cn(
                          "px-2 py-0.5 rounded text-[11px] font-medium transition-colors",
                          discountType === 'percentage' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        نسبة (%)
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Input
                      type="number"
                      min="0"
                      max={discountType === 'percentage' ? 100 : subtotal}
                      step="any"
                      placeholder={discountType === 'percentage' ? "0 %" : "0.00 د.ل"}
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      className="h-8 text-sm pl-8 font-mono"
                      dir="ltr"
                    />
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium pointer-events-none">
                      {discountType === 'percentage' ? '%' : 'د.ل'}
                    </span>
                  </div>

                  {calculatedDiscount > 0 && (
                    <div className="flex items-center justify-between text-xs text-rose-600 dark:text-rose-400 font-medium pt-1 border-t border-border/50">
                      <span>الخصم المطبق:</span>
                      <span className="font-bold" dir="ltr">- {formatCurrency(calculatedDiscount)}</span>
                    </div>
                  )}
                </div>

                {hasPermission('invoices.view_costs') && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">إجمالي التكاليف:</span>
                    <span className="font-medium text-orange-600">{formatCurrency(totalCosts)}</span>
                  </div>
                )}

                <div className="border-t pt-2">
                  <div className="flex justify-between items-baseline">
                    <span className="font-semibold">الإجمالي النهائي:</span>
                    <span className="text-xl font-bold text-primary">{formatCurrency(finalTotal)}</span>
                  </div>
                </div>

                {hasPermission('invoices.view_costs') && (
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">صافي الربح المتوقع:</span>
                    <span className={cn('font-semibold', finalTotal - totalCosts >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                      {formatCurrency(finalTotal - totalCosts)}
                    </span>
                  </div>
                )}
              </div>

              <Button 
                className={cn("w-full gap-2", isProforma && "bg-purple-600 hover:bg-purple-700 text-white")} 
                size="lg" 
                onClick={handleSubmit} 
                disabled={createMutation.isPending}
              >
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {isEditMode 
                  ? (isProforma ? 'تحديث الفاتورة المبدئية' : 'تحديث الفاتورة') 
                  : (isProforma ? 'حفظ الفاتورة المبدئية' : 'حفظ الفاتورة')}
              </Button>
            </CardContent>
          </Card>
        </motion.div>
      </div>

      <QuickAddCustomerDialog 
        open={isCustomerModalOpen} 
        onOpenChange={setIsCustomerModalOpen} 
        onSuccess={(id) => setCustomerId(id)} 
      />

      <QuickAddProductDialog 
        open={!!productModalItemId} 
        onOpenChange={(open) => {
          if (!open) setProductModalItemId(null)
        }} 
        onSuccess={(productId) => {
          if (productModalItemId) {
            selectProduct(productModalItemId, productId)
          }
        }} 
      />
    </motion.div>
  )
}
