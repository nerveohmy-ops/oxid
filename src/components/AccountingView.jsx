import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Calculator,
  Package,
  RefreshCw,
  Download,
  Plus,
  Minus,
  ArrowLeftRight,
  Trash2,
  Bell,
  BellOff,
  Search,
  Check,
  X,
  ChevronDown,
  Pencil,
  CloudDownload
} from 'lucide-react';
import { fetchAccountingData, sendAccountingAction } from '../utils/api';
import { haptic, registerBackHandler } from '../utils/telegram';

const PERIODS = [
  { id: 'today', label: 'Сегодня' },
  { id: '7d', label: '7 дн' },
  { id: '30d', label: '30 дн' },
  { id: 'all', label: 'Всё' }
];

const MODAL_TYPES = [
  { id: 'sale', label: 'Продали' },
  { id: 'purchase', label: 'Купили' },
  { id: 'expense', label: 'Расход' },
  { id: 'adjustment', label: 'Касса' }
];

const EXPENSE_PRESETS = ['Доставка', 'Реклама', 'Упаковка', 'Брак / списание', 'Комиссия'];

const ENTRY_TYPE_META = {
  sale: { label: 'Продажа', badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
  purchase: { label: 'Закуп', badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-400/30' },
  expense: { label: 'Расход', badgeClass: 'bg-red-500/15 text-red-300 border-red-400/30' },
  adjustment: { label: 'Касса', badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/30' }
};

const PAYMENT_OPTIONS = [
  { id: 'cash', label: 'Наличные' },
  { id: 'transfer', label: 'Перевод' },
  { id: 'other', label: 'Другое' }
];

const formatRub = (val, { signed = false } = {}) => {
  const num = Math.round(Number(val) || 0);
  const abs = Math.abs(num).toLocaleString('ru-RU');
  if (num < 0) return `-${abs} ₽`;
  if (signed && num > 0) return `+${abs} ₽`;
  return `${abs} ₽`;
};

const formatDateShort = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const computeWindowSummary = (entries, periodId) => {
  const now = new Date();
  let startMs = 0;
  if (periodId === 'today') {
    startMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  } else if (periodId === '7d') {
    startMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  } else if (periodId === '30d') {
    startMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;
  }

  const filtered =
    startMs > 0
      ? entries.filter((e) => {
          const t = Date.parse(e.createdAt);
          return Number.isFinite(t) && t >= startMs;
        })
      : entries;

  let revenue = 0;
  let purchases = 0;
  let expenses = 0;
  let adjustments = 0;
  let cogs = 0;

  for (const e of filtered) {
    const amount = Math.round(Number(e.amount) || 0);
    const qty = Math.max(1, Math.round(Number(e.quantity) || 1));
    const unitCost = Math.max(0, Math.round(Number(e.unitCost) || 0));
    if (e.entryType === 'sale') {
      revenue += amount;
      cogs += unitCost * qty;
    } else if (e.entryType === 'purchase') {
      purchases += amount;
    } else if (e.entryType === 'expense') {
      expenses += amount;
    } else if (e.entryType === 'adjustment') {
      adjustments += amount;
    }
  }

  return {
    filtered,
    revenue,
    purchases,
    expenses,
    adjustments,
    cogs,
    netProfit: revenue - cogs - expenses
  };
};

export default function AccountingView({
  products = [],
  dbConfigured = false,
  syncTick = 0,
  onSaveProduct,
  onProductsUpdated,
  onGoToAdminSettings
}) {
  const [entries, setEntries] = useState([]);
  const [serverProducts, setServerProducts] = useState(products);
  const [summary, setSummary] = useState(null);
  const [knownHolders, setKnownHolders] = useState([]);
  const [currentActorLabel, setCurrentActorLabel] = useState('');
  const [notificationConfigured, setNotificationConfigured] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [period, setPeriod] = useState('all');
  const [subTab, setSubTab] = useState('ledger');
  const [typeFilter, setTypeFilter] = useState('all');
  const [stockSearch, setStockSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyDeleteId, setBusyDeleteId] = useState(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Inline per-flavor stock & cost editor inside "Склад"
  const [editingStockId, setEditingStockId] = useState(null);
  const [inlineCostInput, setInlineCostInput] = useState('');
  const [inlineQtyInput, setInlineQtyInput] = useState('');
  const [inlineVariantStock, setInlineVariantStock] = useState({});
  const [isSavingInlineStock, setIsSavingInlineStock] = useState(false);
  const [isSyncingTg, setIsSyncingTg] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [formType, setFormType] = useState('sale');
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productQuery, setProductQuery] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [customItemName, setCustomItemName] = useState('');
  const [selectedVariant, setSelectedVariant] = useState('');
  const [qtyInput, setQtyInput] = useState('1');
  const [unitPriceInput, setUnitPriceInput] = useState('');
  const [unitCostInput, setUnitCostInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [adjDirection, setAdjDirection] = useState('in');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [holderInput, setHolderInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setServerProducts(products);
  }, [products]);

  const onProductsUpdatedRef = useRef(onProductsUpdated);
  onProductsUpdatedRef.current = onProductsUpdated;
  const loadInFlightRef = useRef(false);

  const showNotice = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (!dbConfigured) {
        setIsLoading(false);
        setLoadError('База данных не настроена (проверьте TURSO_DATABASE_URL).');
        return;
      }
      if (loadInFlightRef.current && silent) return;
      loadInFlightRef.current = true;
      if (!silent) setIsLoading(true);
      setLoadError('');
      try {
        const data = await fetchAccountingData();
        setEntries(Array.isArray(data.entries) ? data.entries : []);
        if (Array.isArray(data.products)) {
          setServerProducts(data.products);
          onProductsUpdatedRef.current?.(data.products);
        }
        setSummary(data.summary || null);
        setKnownHolders(Array.isArray(data.knownHolders) ? data.knownHolders : []);
        setCurrentActorLabel(data.currentActorLabel || '');
        setNotificationConfigured(Boolean(data.notificationConfigured));
      } catch (err) {
        if (!silent) {
          setLoadError(err?.message || 'Не удалось загрузить данные учёта');
        }
      } finally {
        loadInFlightRef.current = false;
        if (!silent) setIsLoading(false);
      }
    },
    [dbConfigured]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (syncTick > 0) {
      loadData({ silent: true });
    }
  }, [syncTick, loadData]);

  useEffect(() => {
    if (!modalOpen) return;
    const unregister = registerBackHandler(() => setModalOpen(false));
    const onKey = (e) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      unregister();
      window.removeEventListener('keydown', onKey);
    };
  }, [modalOpen]);

  const windowStats = useMemo(() => computeWindowSummary(entries, period), [entries, period]);

  const visibleEntries = useMemo(() => {
    if (typeFilter === 'all') return windowStats.filtered;
    return windowStats.filtered.filter((e) => e.entryType === typeFilter);
  }, [windowStats.filtered, typeFilter]);

  const stockMetrics = useMemo(() => {
    let totalUnits = 0;
    let totalCostValue = 0;
    let unpricedCount = 0;
    const list = [...serverProducts];
    for (const p of list) {
      const baseCost = Math.max(0, Math.round(Number(p.costPrice) || 0));
      const vEntries = p.variantStock && typeof p.variantStock === 'object' ? Object.values(p.variantStock) : [];
      let pUnits = 0;
      let pCostVal = 0;
      let hasCost = baseCost > 0;
      if (vEntries.length > 0) {
        for (const v of vEntries) {
          const q = Math.max(0, Math.round(Number(v?.qty) || 0));
          const c = Math.max(0, Math.round(Number(v?.cost) || 0));
          const effCost = c > 0 ? c : baseCost;
          if (effCost > 0) hasCost = true;
          pUnits += q;
          pCostVal += q * effCost;
        }
      } else {
        pUnits = Math.max(0, Math.round(Number(p.stockQty) || 0));
        pCostVal = pUnits * baseCost;
      }
      totalUnits += pUnits;
      totalCostValue += pCostVal;
      if (!hasCost) unpricedCount += 1;
    }
    const q = stockSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.brand || '').toLowerCase().includes(q)
        )
      : list;
    filtered.sort((a, b) => (Number(b.stockQty) || 0) - (Number(a.stockQty) || 0));
    return { totalUnits, totalCostValue, unpricedCount, filtered };
  }, [serverProducts, stockSearch]);

  const selectedProductObj = useMemo(
    () => serverProducts.find((p) => p.id === selectedProductId) || null,
    [serverProducts, selectedProductId]
  );

  const selectableProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = q
      ? serverProducts.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.brand || '').toLowerCase().includes(q)
        )
      : serverProducts;
    return list.slice(0, 50);
  }, [serverProducts, productQuery]);

  const recalcModalTotal = (nextType, qtyVal, priceVal, costVal) => {
    const qty = Math.max(1, Math.round(Number(qtyVal) || 1));
    if (nextType === 'sale') {
      const p = Number(priceVal);
      if (Number.isFinite(p) && p > 0) setAmountInput(String(Math.round(p * qty)));
    } else if (nextType === 'purchase') {
      const c = Number(costVal);
      if (Number.isFinite(c) && c > 0) setAmountInput(String(Math.round(c * qty)));
    }
  };

  const pickFirstAvailableVariant = (p) => {
    const vars = Array.isArray(p?.variants) ? p.variants : [];
    const unavail = new Set(Array.isArray(p?.unavailableVariants) ? p.unavailableVariants : []);
    return vars.find((v) => !unavail.has(v)) || vars[0] || '';
  };

  const resolveVariantUnitCost = (p, variantName) => {
    if (!p) return 0;
    const vCost = Number(p.variantStock?.[variantName]?.cost) || 0;
    if (vCost > 0) return Math.round(vCost);
    return Math.max(0, Math.round(Number(p.costPrice) || 0));
  };

  const openEntryModal = (type, presetProduct = null) => {
    haptic.light();
    setFormError('');
    setFormType(type);
    setProductPickerOpen(false);
    setProductQuery('');
    setSelectedProductId(presetProduct ? presetProduct.id : '');
    setCustomItemName('');
    const firstVar = presetProduct ? pickFirstAvailableVariant(presetProduct) : '';
    setSelectedVariant(firstVar);
    setQtyInput('1');
    setAdjDirection('in');
    setPaymentMethod('cash');
    setHolderInput(currentActorLabel || '');
    setNoteInput('');

    if (presetProduct) {
      const priceStr = presetProduct.price > 0 ? String(presetProduct.price) : '';
      const resolvedCost = resolveVariantUnitCost(presetProduct, firstVar);
      const costStr = resolvedCost > 0 ? String(resolvedCost) : '';
      setUnitPriceInput(priceStr);
      setUnitCostInput(costStr);
      if (type === 'sale') setAmountInput(priceStr);
      else if (type === 'purchase') setAmountInput(costStr);
      else setAmountInput('');
    } else {
      setUnitPriceInput('');
      setUnitCostInput('');
      setAmountInput('');
    }

    setModalOpen(true);
  };

  const handleSwitchModalType = (nextType) => {
    haptic.select();
    setFormError('');
    setFormType(nextType);
    if (nextType === 'expense' || nextType === 'adjustment') {
      setProductPickerOpen(false);
    }
    if (selectedProductObj) {
      const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
      const resolvedCost = resolveVariantUnitCost(selectedProductObj, selectedVariant);
      if (nextType === 'sale' && selectedProductObj.price > 0) {
        setUnitPriceInput(String(selectedProductObj.price));
        setUnitCostInput(resolvedCost > 0 ? String(resolvedCost) : '');
        setAmountInput(String(selectedProductObj.price * qty));
      } else if (nextType === 'purchase' && resolvedCost > 0) {
        setUnitCostInput(String(resolvedCost));
        setAmountInput(String(resolvedCost * qty));
      }
    }
  };

  const handleSelectProductInModal = (p) => {
    haptic.select();
    const firstVar = pickFirstAvailableVariant(p);
    setSelectedProductId(p.id);
    setSelectedVariant(firstVar);
    setProductPickerOpen(false);
    const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
    const uPrice = Math.max(0, Math.round(Number(p.price) || 0));
    const uCost = resolveVariantUnitCost(p, firstVar);
    setUnitPriceInput(uPrice > 0 ? String(uPrice) : '');
    setUnitCostInput(uCost > 0 ? String(uCost) : '');
    if (formType === 'sale' && uPrice > 0) {
      setAmountInput(String(uPrice * qty));
    } else if (formType === 'purchase' && uCost > 0) {
      setAmountInput(String(uCost * qty));
    }
  };

  const handleSelectVariantInModal = (v) => {
    haptic.select();
    setSelectedVariant(v);
    if (selectedProductObj) {
      const resolvedCost = resolveVariantUnitCost(selectedProductObj, v);
      setUnitCostInput(resolvedCost > 0 ? String(resolvedCost) : '');
      if (formType === 'purchase' && resolvedCost > 0) {
        const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
        setAmountInput(String(resolvedCost * qty));
      }
    }
  };

  const handleClearSelectedProduct = () => {
    haptic.light();
    setSelectedProductId('');
    setSelectedVariant('');
  };

  const handleQtyChange = (val) => {
    setQtyInput(val);
    const qty = Math.round(Number(val) || 0);
    if (Number.isFinite(qty) && qty >= 1) {
      recalcModalTotal(formType, qty, unitPriceInput, unitCostInput);
    }
  };

  const handleStepQty = (delta) => {
    haptic.select();
    const next = Math.max(1, Math.round(Number(qtyInput) || 1) + delta);
    handleQtyChange(String(next));
  };

  const handleUnitPriceChange = (val) => {
    setUnitPriceInput(val);
    recalcModalTotal(formType, qtyInput, val, unitCostInput);
  };

  const handleUnitCostChange = (val) => {
    setUnitCostInput(val);
    recalcModalTotal(formType, qtyInput, unitPriceInput, val);
  };

  const handleSubmitEntry = async (e) => {
    e.preventDefault();
    setFormError('');

    const qty =
      formType === 'sale' || formType === 'purchase'
        ? Math.round(Number(qtyInput) || 0)
        : 1;
    if ((formType === 'sale' || formType === 'purchase') && (!Number.isFinite(qty) || qty < 1)) {
      setFormError('Укажите количество (минимум 1 шт.).');
      return;
    }

    const rawAmount = Math.round(Number(amountInput) || 0);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      setFormError('Укажите сумму больше 0 ₽.');
      return;
    }

    const finalAmount =
      formType === 'adjustment' && adjDirection === 'out' ? -rawAmount : rawAmount;

    setIsSubmitting(true);
    try {
      const data = await sendAccountingAction('add_entry', {
        entryType: formType,
        amount: finalAmount,
        quantity: qty,
        unitPrice: unitPriceInput !== '' ? Math.round(Number(unitPriceInput) || 0) : 0,
        unitCost: unitCostInput !== '' ? Math.round(Number(unitCostInput) || 0) : 0,
        productId: selectedProductId,
        productName: selectedProductId ? '' : customItemName.trim(),
        variant: selectedVariant.trim(),
        paymentMethod,
        holder: holderInput.trim() || currentActorLabel,
        note: noteInput.trim()
      });
      haptic.success();
      setEntries(data.entries || []);
      if (Array.isArray(data.products)) {
        setServerProducts(data.products);
        onProductsUpdated?.(data.products);
      }
      if (data.summary) setSummary(data.summary);
      setModalOpen(false);
      showNotice(
        data.notified ? 'Записано и отправлено в группу' : 'Операция сохранена'
      );
    } catch (err) {
      setFormError(err?.message || 'Ошибка сохранения операции');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteEntry = async (entryId) => {
    setBusyDeleteId(entryId);
    try {
      const data = await sendAccountingAction('delete_entry', { entryId });
      haptic.medium();
      setConfirmDeleteId(null);
      setEntries(data.entries || []);
      if (Array.isArray(data.products)) {
        setServerProducts(data.products);
        onProductsUpdated?.(data.products);
      }
      if (data.summary) setSummary(data.summary);
      showNotice('Запись удалена, остаток обновлён');
    } catch (err) {
      showNotice(err?.message || 'Не удалось удалить запись');
    } finally {
      setBusyDeleteId(null);
    }
  };

  const handleClearAllEntries = async () => {
    setIsClearingAll(true);
    try {
      const data = await sendAccountingAction('clear_entries', {});
      haptic.medium();
      setConfirmClearAll(false);
      setEntries(data.entries || []);
      if (Array.isArray(data.products)) {
        setServerProducts(data.products);
        onProductsUpdated?.(data.products);
      }
      if (data.summary) setSummary(data.summary);
      showNotice(`Очищено записей: ${data.clearedCount || 0}`);
    } catch (err) {
      showNotice(err?.message || 'Не удалось очистить журнал');
    } finally {
      setIsClearingAll(false);
    }
  };

  const handleStartInlineStock = (p) => {
    haptic.light();
    setEditingStockId(p.id);
    const baseCost = Math.max(0, Math.round(Number(p.costPrice) || 0));
    setInlineCostInput(baseCost > 0 ? String(baseCost) : '');
    setInlineQtyInput(String(Math.max(0, Math.round(Number(p.stockQty) || 0))));

    const unavailSet = new Set(Array.isArray(p.unavailableVariants) ? p.unavailableVariants : []);
    const existingMap = p.variantStock && typeof p.variantStock === 'object' ? p.variantStock : {};
    const draft = {};
    for (const v of Array.isArray(p.variants) ? p.variants : []) {
      const existing = existingMap[v];
      if (existing) {
        draft[v] = {
          qty: String(Math.max(0, Math.round(Number(existing.qty) || 0))),
          cost: existing.cost > 0 ? String(Math.round(Number(existing.cost))) : ''
        };
      } else {
        draft[v] = {
          qty: unavailSet.has(v) ? '0' : '0',
          cost: ''
        };
      }
    }
    setInlineVariantStock(draft);
  };

  const handleApplyBaseCostToAllFlavors = () => {
    haptic.select();
    const costNum = Math.max(0, Math.round(Number(inlineCostInput) || 0));
    if (costNum <= 0) return;
    setInlineVariantStock((prev) => {
      const next = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k] = { ...v, cost: String(costNum) };
      }
      return next;
    });
  };

  const handleSetOneToAllAvailable = (p) => {
    haptic.select();
    const unavailSet = new Set(Array.isArray(p.unavailableVariants) ? p.unavailableVariants : []);
    setInlineVariantStock((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(prev)) {
        if (!unavailSet.has(k)) {
          next[k] = { ...v, qty: '1' };
        }
      }
      return next;
    });
  };

  const handleSaveInlineStock = async (p) => {
    const cost = Math.max(0, Math.round(Number(inlineCostInput) || 0));
    const fallbackQty = Math.max(0, Math.round(Number(inlineQtyInput) || 0));

    const cleanVariantStock = {};
    let totalQty = 0;
    const keys = Object.keys(inlineVariantStock);
    if (keys.length > 0) {
      for (const k of keys) {
        const entry = inlineVariantStock[k];
        const q = Math.max(0, Math.round(Number(entry?.qty) || 0));
        const c = Math.max(0, Math.round(Number(entry?.cost) || 0));
        cleanVariantStock[k] = { qty: q, cost: c };
        totalQty += q;
      }
    }

    setIsSavingInlineStock(true);
    try {
      const data = await sendAccountingAction('update_product_stock', {
        productId: p.id,
        costPrice: cost,
        stockQty: keys.length > 0 ? totalQty : fallbackQty,
        variantStock: cleanVariantStock
      });
      haptic.success();
      setEditingStockId(null);
      if (Array.isArray(data.products)) {
        setServerProducts(data.products);
        onProductsUpdated?.(data.products);
      }
      if (data.summary) setSummary(data.summary);
      showNotice(`Обновлено: ${p.name}`);
    } catch (err) {
      showNotice(err?.message || 'Не удалось обновить товар');
    } finally {
      setIsSavingInlineStock(false);
    }
  };

  const handleSyncFromTg = async () => {
    if (isSyncingTg) return;
    haptic.light();
    setIsSyncingTg(true);
    try {
      const data = await sendAccountingAction('sync_from_tg', {});
      haptic.success();
      if (Array.isArray(data.products)) {
        setServerProducts(data.products);
        onProductsUpdated?.(data.products);
      }
      if (data.summary) setSummary(data.summary);
      showNotice(
        `Подтянуто с ТГ: ${data.availableFlavorCount || 0} вкусов в наличии`
      );
    } catch (err) {
      showNotice(err?.message || 'Ошибка синхронизации с каналом ТГ');
    } finally {
      setIsSyncingTg(false);
    }
  };

  const handleExportCsv = () => {
    haptic.light();
    const header = [
      'Дата',
      'Тип',
      'Сумма_руб',
      'Товар',
      'Вариант',
      'Кол_во',
      'Цена_шт',
      'Закуп_шт',
      'Способ',
      'Кто',
      'Комментарий'
    ];
    const rows = visibleEntries.map((e) => [
      e.createdAt,
      ENTRY_TYPE_META[e.entryType]?.label || e.entryType,
      e.entryType === 'sale' || (e.entryType === 'adjustment' && e.amount > 0)
        ? Math.abs(e.amount)
        : -Math.abs(e.amount),
      e.productName || '',
      e.variant || '',
      e.quantity || 1,
      e.unitPrice || 0,
      e.unitCost || 0,
      PAYMENT_OPTIONS.find((p) => p.id === e.paymentMethod)?.label || e.paymentMethod,
      e.holder || '',
      e.note || ''
    ]);
    const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(escapeCsv).join(';')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oxid-accounting-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cashBalance = summary?.cashBalance ?? 0;
  const netProfitTotal = summary?.netProfit ?? 0;
  const stockValueTotal = summary?.stockValue ?? stockMetrics.totalCostValue;
  const stockUnitsTotal = summary?.stockUnits ?? stockMetrics.totalUnits;
  const netWorth = cashBalance + stockValueTotal;
  const holderEntries = Object.entries(summary?.holderBalances || {});

  const estimatedSaleProfit = useMemo(() => {
    if (formType !== 'sale') return null;
    const total = Math.round(Number(amountInput) || 0);
    const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
    const uCost = Math.max(0, Math.round(Number(unitCostInput) || 0));
    if (total <= 0) return null;
    return total - uCost * qty;
  }, [formType, amountInput, qtyInput, unitCostInput]);

  const holderFieldLabel =
    formType === 'sale'
      ? 'Кто принял деньги'
      : formType === 'adjustment'
        ? 'Кто внёс / забрал'
        : 'Кто оплатил';

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-4 pt-4 pb-28 space-y-4 text-xs">
      {/* Main SCREDTRES-style Financial Dashboard */}
      <div className="p-4 rounded-2xl bg-[#0a0a0c] border border-[#1b1b21] space-y-3.5">
        {/* Header Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white text-black flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-white truncate">
                Учёт и касса OXID
              </div>
              <div className="flex items-center gap-1.5 text-[10.5px] text-[#77777e] truncate">
                <span>Операций: {entries.length}</span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => {
                    haptic.light();
                    if (!notificationConfigured && onGoToAdminSettings) {
                      onGoToAdminSettings();
                    }
                  }}
                  className={`inline-flex items-center gap-1 ${
                    notificationConfigured
                      ? 'text-emerald-400/90'
                      : 'text-amber-300 underline decoration-dotted cursor-pointer'
                  }`}
                >
                  {notificationConfigured ? (
                    <>
                      <Bell className="w-2.5 h-2.5" />
                      <span>группа подключена</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="w-2.5 h-2.5" />
                      <span>подключить чат</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptic.light();
                loadData();
              }}
              disabled={isLoading}
              aria-label="Обновить"
              className="w-8 h-8 rounded-full bg-black border border-[#222229] hover:border-white/40 text-[#cbd5e1] flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={visibleEntries.length === 0}
              aria-label="Скачать CSV"
              className="w-8 h-8 rounded-full bg-black border border-[#222229] hover:border-white/40 text-[#cbd5e1] flex items-center justify-center cursor-pointer disabled:opacity-40"
              title="Экспорт CSV"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => openEntryModal('sale')}
              className="px-3.5 py-2 rounded-full bg-white text-black hover:bg-[#e5e5e5] active:scale-95 text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Операция</span>
            </button>
          </div>
        </div>

        {/* 3 Clean Monochrome KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="p-3.5 rounded-xl bg-black border border-[#1a1a20] flex sm:flex-col items-center sm:items-start justify-between gap-1">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#77777e]">
                Чистая прибыль
              </div>
              <div className="text-[10px] text-[#5c5c64] mt-0.5">
                Маржа минус расходы
              </div>
            </div>
            <div
              className={`text-base sm:text-lg font-bold font-mono-num ${
                netProfitTotal > 0
                  ? 'text-emerald-400'
                  : netProfitTotal < 0
                    ? 'text-red-400'
                    : 'text-white'
              }`}
            >
              {formatRub(netProfitTotal, { signed: netProfitTotal > 0 })}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-black border border-[#1a1a20] flex sm:flex-col items-center sm:items-start justify-between gap-1">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#77777e]">
                Деньги в кассе
              </div>
              <div className="text-[10px] text-[#5c5c64] mt-0.5">
                {cashBalance > 0 ? 'В плюсе' : cashBalance < 0 ? 'Ушли в минус' : 'Ноль'}
              </div>
            </div>
            <div
              className={`text-base sm:text-lg font-bold font-mono-num ${
                cashBalance > 0
                  ? 'text-emerald-400'
                  : cashBalance < 0
                    ? 'text-red-400'
                    : 'text-white'
              }`}
            >
              {formatRub(cashBalance, { signed: cashBalance > 0 })}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-black border border-[#1a1a20] flex sm:flex-col items-center sm:items-start justify-between gap-1">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#77777e]">
                Склад в закупе
              </div>
              <div className="text-[10px] text-[#5c5c64] mt-0.5 tabular-nums">
                Остаток: {stockUnitsTotal} шт.
              </div>
            </div>
            <div className="text-base sm:text-lg font-bold text-white font-mono-num">
              {formatRub(stockValueTotal)}
            </div>
          </div>
        </div>

        {/* 2 Secondary Breakdown Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="p-3 rounded-xl bg-black border border-[#19191f] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-white">Движение</span>
              <div className="flex gap-1">
                {PERIODS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      haptic.select();
                      setPeriod(p.id);
                    }}
                    className={`px-2 py-0.5 rounded-full text-[10px] cursor-pointer transition-colors ${
                      period === p.id
                        ? 'bg-white text-black font-semibold'
                        : 'text-[#77777e] hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#808088] pt-1.5 border-t border-[#141418] font-mono-num">
              <span className="text-emerald-400">+{formatRub(windowStats.revenue)}</span>
              <span>Закуп: -{formatRub(windowStats.purchases)}</span>
              <span className="text-red-400/90">Расх: -{formatRub(windowStats.expenses)}</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-black border border-[#19191f] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-white">С учётом товара</span>
              <span
                className={`font-bold text-xs font-mono-num ${
                  netWorth >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {formatRub(netWorth, { signed: netWorth > 0 })}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#808088] pt-1.5 border-t border-[#141418]">
              <span>
                Нал: <strong className="text-white font-mono-num">{formatRub(summary?.cashByMethod?.cash || 0)}</strong>
                {' · '}
                Перев: <strong className="text-white font-mono-num">{formatRub(summary?.cashByMethod?.transfer || 0)}</strong>
              </span>
              {holderEntries.length > 0 && (
                <span className="truncate">
                  {holderEntries.slice(0, 2).map(([h, bal], idx) => (
                    <span key={h}>
                      {idx > 0 ? ' · ' : ''}
                      {h}:{' '}
                      <strong className={bal >= 0 ? 'text-white' : 'text-red-400'}>
                        {formatRub(bal, { signed: bal > 0 })}
                      </strong>
                    </span>
                  ))}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Clean Monochrome Quick Actions */}
        <div className="grid grid-cols-4 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => openEntryModal('sale')}
            className="py-2 px-2 rounded-full bg-black border border-[#222229] hover:border-white/40 active:scale-95 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1 cursor-pointer transition-all"
          >
            <Plus className="w-3 h-3 text-emerald-400" />
            <span>Продали</span>
          </button>
          <button
            type="button"
            onClick={() => openEntryModal('purchase')}
            className="py-2 px-2 rounded-full bg-black border border-[#222229] hover:border-white/40 active:scale-95 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1 cursor-pointer transition-all"
          >
            <Package className="w-3 h-3 text-sky-400" />
            <span>Закуп</span>
          </button>
          <button
            type="button"
            onClick={() => openEntryModal('expense')}
            className="py-2 px-2 rounded-full bg-black border border-[#222229] hover:border-white/40 active:scale-95 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1 cursor-pointer transition-all"
          >
            <Minus className="w-3 h-3 text-red-400" />
            <span>Расход</span>
          </button>
          <button
            type="button"
            onClick={() => openEntryModal('adjustment')}
            className="py-2 px-2 rounded-full bg-black border border-[#222229] hover:border-white/40 active:scale-95 text-[11px] font-medium text-white inline-flex items-center justify-center gap-1 cursor-pointer transition-all"
          >
            <ArrowLeftRight className="w-3 h-3 text-[#cbd5e1]" />
            <span>Касса</span>
          </button>
        </div>
      </div>

      {toastMsg && (
        <div className="px-3.5 py-2.5 rounded-full bg-[#111216] border border-white/25 text-xs text-white flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {loadError && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-400/30 text-xs text-red-200">
          {loadError}
        </div>
      )}

      {/* Pill Tabs: History vs Stock */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              haptic.select();
              setSubTab('ledger');
            }}
            className={`px-4 py-1.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
              subTab === 'ledger'
                ? 'bg-white text-black border-white'
                : 'bg-[#0a0a0c] border-[#222229] text-[#8f98a8] hover:text-white'
            }`}
          >
            История ({visibleEntries.length})
          </button>
          <button
            type="button"
            onClick={() => {
              haptic.select();
              setSubTab('stock');
            }}
            className={`px-4 py-1.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
              subTab === 'stock'
                ? 'bg-white text-black border-white'
                : 'bg-[#0a0a0c] border-[#222229] text-[#8f98a8] hover:text-white'
            }`}
          >
            Склад ({serverProducts.length})
          </button>
        </div>

        {subTab === 'ledger' && entries.length > 0 && (
          <div>
            {confirmClearAll ? (
              <div className="flex items-center gap-1 text-[10px]">
                <button
                  type="button"
                  disabled={isClearingAll}
                  onClick={handleClearAllEntries}
                  className="px-2.5 py-1 rounded-full bg-red-500/20 border border-red-400/50 text-red-200 font-bold cursor-pointer disabled:opacity-50"
                >
                  {isClearingAll ? '...' : `Очистить (${entries.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="px-2.5 py-1 rounded-full bg-black border border-[#222229] text-[#94a3b8] cursor-pointer"
                >
                  Нет
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  haptic.light();
                  setConfirmClearAll(true);
                }}
                className="px-3 py-1 rounded-full bg-[#0a0a0c] border border-[#222229] hover:border-red-400/40 text-[10px] text-[#77777e] hover:text-red-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Очистить</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* SUBTAB: LEDGER */}
      {subTab === 'ledger' && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {[
              { id: 'all', label: 'Все' },
              { id: 'sale', label: 'Продажи' },
              { id: 'purchase', label: 'Закупки' },
              { id: 'expense', label: 'Расходы' },
              { id: 'adjustment', label: 'Касса' }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  haptic.select();
                  setTypeFilter(f.id);
                }}
                className={`px-3 py-1 rounded-full text-[11px] border shrink-0 cursor-pointer transition-colors ${
                  typeFilter === f.id
                    ? 'bg-white text-black border-white font-semibold'
                    : 'bg-[#0a0a0c] border-[#222229] text-[#8f98a8] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {visibleEntries.length === 0 ? (
            <div className="p-7 rounded-2xl bg-[#0a0a0c] border border-[#1b1b21] text-center text-xs text-[#77777e]">
              Записей пока нет. Нажмите «+ Операция» вверху или выберите «Продали / Закуп / Расход».
            </div>
          ) : (
            <div className="space-y-2">
              {visibleEntries.map((entry) => {
                const meta = ENTRY_TYPE_META[entry.entryType] || ENTRY_TYPE_META.expense;
                const isPositive =
                  entry.entryType === 'sale' ||
                  (entry.entryType === 'adjustment' && entry.amount > 0);
                const dealProfit =
                  entry.entryType === 'sale' && entry.unitCost > 0
                    ? entry.amount - entry.unitCost * entry.quantity
                    : null;
                const isConfirming = confirmDeleteId === entry.id;
                const isDeleting = busyDeleteId === entry.id;

                return (
                  <div
                    key={entry.id}
                    className="p-3.5 rounded-2xl bg-[#0a0a0c] border border-[#1a1a20] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[10px] text-[#77777e]">
                            {formatDateShort(entry.createdAt)}
                          </span>
                          <span className="text-[10px] text-[#cbd5e1] font-medium">
                            · {entry.holder || 'Касса'}
                          </span>
                        </div>
                        {entry.productName && (
                          <div className="text-xs font-medium text-white">
                            {entry.productName}
                            {entry.variant ? ` (${entry.variant})` : ''} × {entry.quantity} шт.
                          </div>
                        )}
                        {entry.note && (
                          <p className="text-[11px] text-[#808088] break-words">{entry.note}</p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-mono-num font-bold ${
                            isPositive ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {isPositive
                            ? `+${formatRub(Math.abs(entry.amount))}`
                            : `-${formatRub(Math.abs(entry.amount))}`}
                        </div>
                        <div className="text-[10px] text-[#77777e]">
                          {PAYMENT_OPTIONS.find((o) => o.id === entry.paymentMethod)?.label || 'Наличные'}
                        </div>
                        {dealProfit !== null && (
                          <div
                            className={`text-[10px] font-mono-num ${
                              dealProfit >= 0 ? 'text-emerald-400/90' : 'text-red-400/90'
                            }`}
                          >
                            прибыль {formatRub(dealProfit, { signed: dealProfit > 0 })}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-1.5 border-t border-[#141418]">
                      {isConfirming ? (
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="text-[#cbd5e1]">Удалить и вернуть склад?</span>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteEntry(entry.id)}
                            className="px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-400/40 text-red-200 font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {isDeleting ? '...' : 'Да'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-0.5 rounded-full bg-black border border-[#222229] text-[#94a3b8] cursor-pointer"
                          >
                            Нет
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            haptic.light();
                            setConfirmDeleteId(entry.id);
                          }}
                          className="text-[10px] text-[#66666e] hover:text-red-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Удалить</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: STOCK */}
      {subTab === 'stock' && (
        <div className="space-y-2.5">
          {/* Sync Live Flavors & Availability from @oxidvapeshop */}
          <div className="p-3.5 rounded-2xl bg-[#0a0a0c] border border-[#1b1b21] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-white">
                Подтянуть наличие с @oxidvapeshop
              </div>
              <p className="text-[10.5px] text-[#77777e] leading-snug">
                Загрузит доступные вкусы из постов ТГ (убирая ❌) — укажите цену 1 шт и количество.
              </p>
            </div>
            <button
              type="button"
              disabled={isSyncingTg}
              onClick={handleSyncFromTg}
              className="px-4 py-2 rounded-full bg-white text-black hover:bg-[#e5e5e5] active:scale-95 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-all cursor-pointer disabled:opacity-50"
            >
              <CloudDownload className={`w-3.5 h-3.5 ${isSyncingTg ? 'animate-pulse' : ''}`} />
              <span>{isSyncingTg ? 'Тяну из ТГ...' : 'Подтянуть с ТГ'}</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#66666e] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              placeholder="Поиск товара на складе..."
              className="w-full bg-[#0a0a0c] border border-[#1f1f25] focus:border-white text-white text-xs pl-9 pr-4 py-2.5 rounded-full outline-none placeholder-[#55555e] transition-colors [&::-webkit-search-cancel-button]:hidden"
            />
          </div>

          <div className="space-y-2">
            {stockMetrics.filtered.map((p) => {
              const qty = Math.max(0, Math.round(Number(p.stockQty) || 0));
              const cost = Math.max(0, Math.round(Number(p.costPrice) || 0));
              const unavailSet = new Set(Array.isArray(p.unavailableVariants) ? p.unavailableVariants : []);
              const pVariants = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : ['Стандарт'];
              const availableVariants = pVariants.filter((v) => !unavailSet.has(v));
              const outVariants = pVariants.filter((v) => unavailSet.has(v));
              const unitMargin = p.price > 0 && cost > 0 ? p.price - cost : null;
              const isEditingRow = editingStockId === p.id;

              const updateInlineVar = (varName, patch) => {
                setInlineVariantStock((prev) => ({
                  ...prev,
                  [varName]: { ...(prev[varName] || { qty: '0', cost: '' }), ...patch }
                }));
              };

              return (
                <div key={p.id} className="p-3.5 rounded-2xl bg-[#0a0a0c] border border-[#1a1a20] space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div
                      onClick={() =>
                        isEditingRow ? setEditingStockId(null) : handleStartInlineStock(p)
                      }
                      className="min-w-0 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-white truncate">
                        {p.brand ? `${p.brand} · ` : ''}
                        {p.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[#77777e]">
                        <span>
                          Цена: <strong className="text-white font-mono-num">{formatRub(p.price)}</strong>
                        </span>
                        <span>·</span>
                        <span>
                          Закуп 1шт: <strong className="text-white font-mono-num">{formatRub(cost)}</strong>
                        </span>
                        {unitMargin !== null && (
                          <>
                            <span>·</span>
                            <span className={unitMargin >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                              +{formatRub(unitMargin)}
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span className="text-[#808088]">
                          вкусов: {availableVariants.length}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-1.5 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-full border text-[11px] font-mono-num font-bold ${
                          qty > 0
                            ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-400'
                            : 'bg-black border-[#222229] text-[#66666e]'
                        }`}
                      >
                        {qty} шт.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          isEditingRow ? setEditingStockId(null) : handleStartInlineStock(p)
                        }
                        aria-label="Открыть вкусы и закуп"
                        className={`px-2.5 py-1 rounded-full border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
                          isEditingRow
                            ? 'bg-white text-black border-white font-semibold'
                            : 'bg-black border-[#222229] text-[#cbd5e1] hover:border-white/40'
                        }`}
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Вкусы</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEntryModal('sale', p)}
                        className="px-2.5 py-1 rounded-full bg-black border border-[#222229] hover:border-emerald-400/50 text-[11px] font-medium text-emerald-400 cursor-pointer"
                      >
                        + Продали
                      </button>
                      <button
                        type="button"
                        onClick={() => openEntryModal('purchase', p)}
                        className="px-2.5 py-1 rounded-full bg-black border border-[#222229] hover:border-sky-400/50 text-[11px] font-medium text-sky-400 cursor-pointer"
                      >
                        + Купили
                      </button>
                    </div>
                  </div>

                  {isEditingRow && (
                    <div className="pt-3 border-t border-white/10 space-y-3">
                      {/* Base cost per 1 unit + Apply to all */}
                      <div className="flex items-end gap-2">
                        <div className="flex-1 space-y-1">
                          <label className="text-[10px] text-[#8f98a8] block">
                            Цена 1 банки / шт в закупе (₽)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={inlineCostInput}
                            onChange={(e) => setInlineCostInput(e.target.value)}
                            placeholder="Например: 350"
                            className="w-full bg-[#06070a] border border-white/20 text-white text-xs font-mono-num px-3 py-2 rounded-xl outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleApplyBaseCostToAllFlavors}
                          className="h-[34px] px-3 rounded-xl bg-white/10 border border-white/20 hover:border-white/40 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
                        >
                          Всем вкусам
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetOneToAllAvailable(p)}
                          className="h-[34px] px-2.5 rounded-xl bg-[#06070a] border border-white/15 hover:border-white/40 text-[11px] text-[#cbd5e1] shrink-0 cursor-pointer"
                          title="Поставить 1 шт всем вкусам в наличии"
                        >
                          По 1 шт
                        </button>
                      </div>

                      {/* Available flavors list (pulled from TG) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] text-[#8f98a8]">
                          <span>Вкусы в наличии ({availableVariants.length}):</span>
                          <span>Закуп (₽) · Остаток (шт)</span>
                        </div>
                        <div className="max-h-64 overflow-y-auto scroll-touch divide-y divide-white/8 rounded-xl bg-[#06070a] border border-white/12">
                          {(availableVariants.length > 0 ? availableVariants : pVariants).map((v) => {
                            const vObj = inlineVariantStock[v] || { qty: '0', cost: '' };
                            const qNum = Math.max(0, Math.round(Number(vObj.qty) || 0));
                            return (
                              <div
                                key={v}
                                className="px-2.5 py-2 flex items-center justify-between gap-2"
                              >
                                <span className="text-[11px] text-white truncate flex-1 min-w-0">
                                  {v}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <input
                                    type="number"
                                    min="0"
                                    value={vObj.cost}
                                    onChange={(e) => updateInlineVar(v, { cost: e.target.value })}
                                    placeholder={inlineCostInput || '0'}
                                    className="w-16 bg-[#0b0d14] border border-white/15 text-white text-[11px] font-mono-num px-2 py-1 rounded-lg text-center outline-none"
                                    title="Закуп за 1 шт этого вкуса"
                                  />
                                  <div className="flex items-center bg-[#0b0d14] border border-white/15 rounded-lg overflow-hidden h-7">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        haptic.select();
                                        updateInlineVar(v, { qty: String(Math.max(0, qNum - 1)) });
                                      }}
                                      className="w-6 h-full flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <input
                                      type="number"
                                      min="0"
                                      value={vObj.qty}
                                      onChange={(e) => updateInlineVar(v, { qty: e.target.value })}
                                      className="w-8 bg-transparent text-center text-white text-[11px] font-mono-num font-bold outline-none"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        haptic.select();
                                        updateInlineVar(v, { qty: String(qNum + 1) });
                                      }}
                                      className="w-6 h-full flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {outVariants.length > 0 && (
                          <p className="text-[10px] text-[#7e8696]">
                            Отмечены ❌ в ТГ (0 шт): {outVariants.join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingStockId(null)}
                          className="px-3.5 py-2 rounded-xl bg-[#06070a] border border-white/15 text-xs text-[#94a3b8] cursor-pointer"
                        >
                          Закрыть
                        </button>
                        <button
                          type="button"
                          disabled={isSavingInlineStock}
                          onClick={() => handleSaveInlineStock(p)}
                          className="px-4 py-2 rounded-xl chrome-btn text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isSavingInlineStock ? 'Сохранение...' : 'Сохранить склад'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ENTRY MODAL */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4 anim-backdrop-in"
            onClick={() => setModalOpen(false)}
          >
            <form
              onSubmit={handleSubmitEntry}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full sm:max-w-lg max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#090b10] border border-white/15 overflow-hidden anim-sheet-in"
            >
              {/* Sticky Header */}
              <div className="shrink-0 px-4 pt-3.5 pb-3 border-b border-white/10 bg-[#06070a] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs sm:text-sm font-oxid font-bold text-white uppercase tracking-wider">
                    {formType === 'sale'
                      ? 'Записать продажу'
                      : formType === 'purchase'
                        ? 'Купили товар на склад'
                        : formType === 'expense'
                          ? 'Записать расход'
                          : 'Внести или забрать деньги'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    aria-label="Закрыть"
                    className="w-8 h-8 rounded-xl bg-[#0c0e14] border border-white/15 flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {MODAL_TYPES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSwitchModalType(t.id)}
                      className={`py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                        formType === t.id
                          ? 'chrome-btn border-white'
                          : 'bg-[#0c0e14] border-white/10 text-[#8f98a8] hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto scroll-touch p-4 space-y-3.5">
                {(formType === 'sale' || formType === 'purchase') && (
                  <>
                    <div className="space-y-2">
                      <label className="text-[11px] text-[#8f98a8] block">
                        {formType === 'sale' ? 'Что продали' : 'Что купили'}
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            haptic.light();
                            setProductPickerOpen((v) => !v);
                          }}
                          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#06070a] border border-white/15 hover:border-white/35 text-left flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span
                            className={`text-xs truncate ${
                              selectedProductObj ? 'text-white font-semibold' : 'text-[#94a3b8]'
                            }`}
                          >
                            {selectedProductObj
                              ? `${selectedProductObj.brand ? `${selectedProductObj.brand} · ` : ''}${selectedProductObj.name}`
                              : 'Выбрать товар из каталога'}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-[#8f98a8] shrink-0 transition-transform ${
                              productPickerOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {selectedProductObj && (
                          <button
                            type="button"
                            onClick={handleClearSelectedProduct}
                            aria-label="Сбросить товар"
                            className="w-10 h-10 rounded-xl bg-[#06070a] border border-white/15 text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {productPickerOpen && (
                        <div className="rounded-xl bg-[#06070a] border border-white/20 p-2 space-y-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-[#7e8696] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={productQuery}
                              onChange={(e) => setProductQuery(e.target.value)}
                              placeholder="Поиск товара по названию..."
                              className="w-full bg-[#0b0d14] border border-white/15 text-white text-xs pl-8 pr-3 py-2 rounded-lg outline-none"
                            />
                          </div>
                          <div className="max-h-44 overflow-y-auto scroll-touch divide-y divide-white/8">
                            {selectableProducts.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => handleSelectProductInModal(p)}
                                className={`w-full text-left px-2.5 py-2 text-[11px] flex items-center justify-between gap-2 cursor-pointer ${
                                  selectedProductId === p.id
                                    ? 'bg-white/15 text-white font-semibold'
                                    : 'text-[#cbd5e1] hover:bg-white/5'
                                }`}
                              >
                                <span className="truncate">
                                  {p.brand ? `${p.brand} · ` : ''}
                                  {p.name}
                                </span>
                                <span className="text-[10px] text-[#8f98a8] shrink-0 font-mono-num">
                                  {p.stockQty || 0} шт · {formatRub(p.price)}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {!selectedProductId && (
                        <input
                          type="text"
                          value={customItemName}
                          onChange={(e) => setCustomItemName(e.target.value)}
                          placeholder="Или напишите название вручную..."
                          className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                        />
                      )}
                    </div>

                    {selectedProductObj?.variants?.length > 0 && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#8f98a8] block">
                          Вкус / вариант:{' '}
                          <span className="text-white font-medium">{selectedVariant || '—'}</span>
                        </label>
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                          {selectedProductObj.variants.map((v) => {
                            const vQty = selectedProductObj.variantStock?.[v]?.qty;
                            const isUnavail = (selectedProductObj.unavailableVariants || []).includes(v);
                            return (
                              <button
                                key={v}
                                type="button"
                                onClick={() => handleSelectVariantInModal(v)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] border shrink-0 whitespace-nowrap cursor-pointer ${
                                  selectedVariant === v
                                    ? 'chrome-btn border-white font-semibold'
                                    : isUnavail
                                      ? 'bg-[#06070a] border-white/8 text-[#5b6475] line-through'
                                      : 'bg-[#06070a] border-white/12 text-[#94a3b8]'
                                }`}
                              >
                                {v}
                                {Number.isFinite(vQty) ? ` (${vQty})` : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#8f98a8] block">Сколько шт</label>
                        <div className="flex items-center bg-[#06070a] border border-white/15 rounded-xl overflow-hidden h-[42px]">
                          <button
                            type="button"
                            onClick={() => handleStepQty(-1)}
                            className="w-8 h-full flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            value={qtyInput}
                            onChange={(e) => handleQtyChange(e.target.value)}
                            className="w-full min-w-0 bg-transparent text-center text-white text-xs font-mono-num font-bold outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleStepQty(1)}
                            className="w-8 h-full flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {formType === 'sale' ? (
                        <>
                          <div className="space-y-1">
                            <label className="text-[11px] text-[#8f98a8] block">Цена/шт</label>
                            <input
                              type="number"
                              min="0"
                              value={unitPriceInput}
                              onChange={(e) => handleUnitPriceChange(e.target.value)}
                              placeholder="0"
                              className="w-full h-[42px] bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs font-mono-num px-3 rounded-xl outline-none"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-[#8f98a8] block">Себест./шт</label>
                            <input
                              type="number"
                              min="0"
                              value={unitCostInput}
                              onChange={(e) => setUnitCostInput(e.target.value)}
                              placeholder="0"
                              className="w-full h-[42px] bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs font-mono-num px-3 rounded-xl outline-none"
                            />
                          </div>
                        </>
                      ) : (
                        <div className="col-span-2 space-y-1">
                          <label className="text-[11px] text-[#8f98a8] block">
                            Цена за 1 шт в закупе (₽)
                          </label>
                          <input
                            type="number"
                            min="0"
                            value={unitCostInput}
                            onChange={(e) => handleUnitCostChange(e.target.value)}
                            placeholder="0"
                            className="w-full h-[42px] bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs font-mono-num px-3 rounded-xl outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </>
                )}

                {formType === 'expense' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] text-[#8f98a8] block">На что ушли деньги</label>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {EXPENSE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            haptic.select();
                            setNoteInput(preset);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] border shrink-0 cursor-pointer ${
                            noteInput === preset
                              ? 'chrome-btn border-white font-semibold'
                              : 'bg-[#06070a] border-white/12 text-[#94a3b8]'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {formType === 'adjustment' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjDirection('in')}
                      className={`py-2.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        adjDirection === 'in'
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                          : 'bg-[#06070a] border-white/12 text-[#8f98a8]'
                      }`}
                    >
                      + Вложили в кассу
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjDirection('out')}
                      className={`py-2.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        adjDirection === 'out'
                          ? 'bg-red-500/20 border-red-400/50 text-red-200'
                          : 'bg-[#06070a] border-white/12 text-[#8f98a8]'
                      }`}
                    >
                      − Забрали из кассы
                    </button>
                  </div>
                )}

                {/* Total Amount */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] text-[#8f98a8]">
                      {formType === 'sale'
                        ? 'Сколько получили (₽)'
                        : formType === 'adjustment'
                          ? 'Сумма (₽)'
                          : 'Сколько потратили (₽)'}
                    </label>
                    {estimatedSaleProfit !== null && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono-num font-semibold ${
                          estimatedSaleProfit >= 0
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-red-500/15 text-red-300'
                        }`}
                      >
                        Прибыль: {formatRub(estimatedSaleProfit, { signed: estimatedSaleProfit > 0 })}
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    min="1"
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Например: 1500"
                    className="w-full bg-[#06070a] border border-white/20 focus:border-white/50 text-white text-base font-mono-num font-bold px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>

                {/* Payment Method */}
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8] block">Способ оплаты</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PAYMENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPaymentMethod(opt.id)}
                        className={`py-2 rounded-xl text-[11px] border cursor-pointer ${
                          paymentMethod === opt.id
                            ? 'chrome-btn border-white font-semibold'
                            : 'bg-[#06070a] border-white/12 text-[#8f98a8]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Holder */}
                <div className="space-y-1.5">
                  <label className="text-[11px] text-[#8f98a8] block">{holderFieldLabel}</label>
                  {knownHolders.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      {knownHolders.map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => setHolderInput(h)}
                          className={`px-3 py-1 rounded-lg text-[11px] border shrink-0 cursor-pointer ${
                            holderInput === h
                              ? 'chrome-btn border-white font-semibold'
                              : 'bg-[#06070a] border-white/12 text-[#8f98a8]'
                          }`}
                        >
                          {h}
                        </button>
                      ))}
                    </div>
                  )}
                  <input
                    type="text"
                    value={holderInput}
                    onChange={(e) => setHolderInput(e.target.value)}
                    placeholder="Имя или @username (подставится сам)"
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2 rounded-xl outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8] block">Комментарий</label>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={
                      formType === 'expense'
                        ? 'Например: СДЭК, пакеты'
                        : 'По желанию'
                    }
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2 rounded-xl outline-none"
                  />
                </div>

                {formError && <p className="text-xs text-red-400">{formError}</p>}
              </div>

              {/* Sticky Footer */}
              <div className="shrink-0 px-4 py-3 border-t border-white/10 bg-[#06070a] safe-pb flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-[#0c0e14] border border-white/15 text-xs text-[#94a3b8] hover:text-white cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-3 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Сохранение...' : 'Сохранить'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  );
}
