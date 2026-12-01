import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Wallet,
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
  X
} from 'lucide-react';
import { fetchAccountingData, sendAccountingAction } from '../utils/api';
import { haptic, registerBackHandler } from '../utils/telegram';

const PERIODS = [
  { id: 'today', label: 'Сегодня' },
  { id: '7d', label: '7 дней' },
  { id: '30d', label: '30 дней' },
  { id: 'all', label: 'Всё время' }
];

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
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    startMs = startOfDay.getTime();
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
    cashFlow: revenue - purchases - expenses + adjustments,
    netProfit: revenue - cogs - expenses
  };
};

export default function AccountingView({
  products = [],
  dbConfigured = false,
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
  const [toastMsg, setToastMsg] = useState('');

  // Modal state for creating an accounting entry
  const [modalOpen, setModalOpen] = useState(false);
  const [formType, setFormType] = useState('sale');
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

  const showNotice = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  const loadData = useCallback(async () => {
    if (!dbConfigured) {
      setIsLoading(false);
      setLoadError('База данных не настроена (проверьте TURSO_DATABASE_URL).');
      return;
    }
    setIsLoading(true);
    setLoadError('');
    try {
      const data = await fetchAccountingData();
      setEntries(Array.isArray(data.entries) ? data.entries : []);
      if (Array.isArray(data.products)) {
        setServerProducts(data.products);
        onProductsUpdated?.(data.products);
      }
      setSummary(data.summary || null);
      setKnownHolders(Array.isArray(data.knownHolders) ? data.knownHolders : []);
      setCurrentActorLabel(data.currentActorLabel || '');
      setNotificationConfigured(Boolean(data.notificationConfigured));
    } catch (err) {
      setLoadError(err?.message || 'Не удалось загрузить данные учёта');
    } finally {
      setIsLoading(false);
    }
  }, [dbConfigured, onProductsUpdated]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
    let totalRetailValue = 0;
    const list = [...serverProducts];
    for (const p of list) {
      const qty = Math.max(0, Math.round(Number(p.stockQty) || 0));
      const cost = Math.max(0, Math.round(Number(p.costPrice) || 0));
      const price = Math.max(0, Math.round(Number(p.price) || 0));
      totalUnits += qty;
      totalCostValue += qty * cost;
      totalRetailValue += qty * price;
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
    return { totalUnits, totalCostValue, totalRetailValue, filtered };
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
    return list.slice(0, 40);
  }, [serverProducts, productQuery]);

  const openEntryModal = (type, presetProduct = null) => {
    haptic.light();
    setFormError('');
    setFormType(type);
    setProductQuery('');
    setSelectedProductId(presetProduct ? presetProduct.id : '');
    setCustomItemName('');
    setSelectedVariant(presetProduct?.variants?.[0] || '');
    setQtyInput('1');
    setAdjDirection('in');
    setPaymentMethod('cash');
    setHolderInput(currentActorLabel || knownHolders[0] || '');
    setNoteInput('');

    if (presetProduct) {
      const priceStr = presetProduct.price > 0 ? String(presetProduct.price) : '';
      const costStr = presetProduct.costPrice > 0 ? String(presetProduct.costPrice) : '';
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

  const handleSelectProductInModal = (p) => {
    haptic.select();
    setSelectedProductId(p.id);
    setSelectedVariant(p.variants?.[0] || '');
    const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
    if (formType === 'sale') {
      const uPrice = Math.max(0, Math.round(Number(p.price) || 0));
      const uCost = Math.max(0, Math.round(Number(p.costPrice) || 0));
      setUnitPriceInput(uPrice > 0 ? String(uPrice) : '');
      setUnitCostInput(uCost > 0 ? String(uCost) : '');
      if (uPrice > 0) setAmountInput(String(uPrice * qty));
    } else if (formType === 'purchase') {
      const uCost = Math.max(0, Math.round(Number(p.costPrice) || 0));
      setUnitCostInput(uCost > 0 ? String(uCost) : '');
      if (uCost > 0) setAmountInput(String(uCost * qty));
    }
  };

  const handleQtyChange = (val) => {
    setQtyInput(val);
    const qty = Math.max(1, Math.round(Number(val) || 0));
    if (!Number.isFinite(qty) || qty <= 0) return;
    if (formType === 'sale') {
      const uPrice = Number(unitPriceInput);
      if (Number.isFinite(uPrice) && uPrice > 0) {
        setAmountInput(String(Math.round(uPrice * qty)));
      }
    } else if (formType === 'purchase') {
      const uCost = Number(unitCostInput);
      if (Number.isFinite(uCost) && uCost > 0) {
        setAmountInput(String(Math.round(uCost * qty)));
      }
    }
  };

  const handleUnitPriceChange = (val) => {
    setUnitPriceInput(val);
    const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
    const uPrice = Number(val);
    if (formType === 'sale' && Number.isFinite(uPrice) && uPrice > 0) {
      setAmountInput(String(Math.round(uPrice * qty)));
    }
  };

  const handleUnitCostChange = (val) => {
    setUnitCostInput(val);
    const qty = Math.max(1, Math.round(Number(qtyInput) || 1));
    const uCost = Number(val);
    if (formType === 'purchase' && Number.isFinite(uCost) && uCost > 0) {
      setAmountInput(String(Math.round(uCost * qty)));
    }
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
        data.notified
          ? 'Операция записана и отправлена в группу учёта'
          : 'Операция записана'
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
      'Ответственный',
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

  return (
    <div className="max-w-3xl mx-auto px-4 pt-5 pb-28 space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-white uppercase tracking-tight">
            Бухучёт и касса
          </h2>
          <p className="text-[11px] text-[#8f98a8] mt-0.5">
            Касса, закупки, чистая прибыль и остатки на складе
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              haptic.light();
              loadData();
            }}
            disabled={isLoading}
            className="px-3 py-2 rounded-xl bg-[#0c0e14] border border-white/15 hover:border-white/40 text-xs text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={visibleEntries.length === 0}
            className="px-3 py-2 rounded-xl bg-[#0c0e14] border border-white/15 hover:border-white/40 text-xs text-[#cbd5e1] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            title="Скачать CSV для Excel"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Group Notification Status */}
      <div
        className={`p-3 rounded-2xl border flex items-center justify-between gap-3 text-xs ${
          notificationConfigured
            ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200'
            : 'bg-amber-500/10 border-amber-400/25 text-amber-100'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {notificationConfigured ? (
            <Bell className="w-4 h-4 text-emerald-300 shrink-0" />
          ) : (
            <BellOff className="w-4 h-4 text-amber-300 shrink-0" />
          )}
          <span className="truncate">
            {notificationConfigured
              ? 'Уведомления в общую группу Telegram включены'
              : 'Группа уведомлений не привязана — добавьте ID в Админ → Настройки'}
          </span>
        </div>
        {!notificationConfigured && onGoToAdminSettings && (
          <button
            type="button"
            onClick={() => {
              haptic.light();
              onGoToAdminSettings();
            }}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
          >
            Настроить
          </button>
        )}
      </div>

      {toastMsg && (
        <div className="p-3 rounded-xl bg-white/10 border border-white/25 text-xs text-white flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {loadError && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-400/30 text-xs text-red-200">
          {loadError}
        </div>
      )}

      {/* Main 4 KPI Cards (Real-time totals) */}
      <div className="grid grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl steel-panel space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#8f98a8]">
            <span>Касса сейчас</span>
            <Wallet className="w-3.5 h-3.5 text-[#cbd5e1]" />
          </div>
          <div
            className={`text-lg sm:text-xl font-mono-num font-bold ${
              cashBalance >= 0 ? 'text-emerald-300' : 'text-red-300'
            }`}
          >
            {formatRub(cashBalance, { signed: cashBalance > 0 })}
          </div>
          <p className="text-[10px] text-[#7e8696]">
            {cashBalance >= 0 ? 'Денежный баланс в плюсе' : 'Ушли в минус по кассе'}
          </p>
        </div>

        <div className="p-4 rounded-2xl steel-panel space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#8f98a8]">
            <span>Чистая прибыль</span>
            {netProfitTotal >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-300" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-red-300" />
            )}
          </div>
          <div
            className={`text-lg sm:text-xl font-mono-num font-bold ${
              netProfitTotal >= 0 ? 'text-white' : 'text-red-300'
            }`}
          >
            {formatRub(netProfitTotal, { signed: netProfitTotal > 0 })}
          </div>
          <p className="text-[10px] text-[#7e8696]">
            Маржа с продаж минус расходы
          </p>
        </div>

        <div className="p-4 rounded-2xl steel-panel space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#8f98a8]">
            <span>Товара на складе</span>
            <Package className="w-3.5 h-3.5 text-[#cbd5e1]" />
          </div>
          <div className="text-lg sm:text-xl font-mono-num font-bold text-white">
            {formatRub(stockValueTotal)}
          </div>
          <p className="text-[10px] text-[#7e8696]">
            В закупе · всего {stockUnitsTotal} шт.
          </p>
        </div>

        <div className="p-4 rounded-2xl steel-panel space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#8f98a8]">
            <span>Касса + Склад</span>
            <ArrowLeftRight className="w-3.5 h-3.5 text-[#cbd5e1]" />
          </div>
          <div
            className={`text-lg sm:text-xl font-mono-num font-bold ${
              netWorth >= 0 ? 'text-emerald-200' : 'text-red-300'
            }`}
          >
            {formatRub(netWorth, { signed: netWorth > 0 })}
          </div>
          <p className="text-[10px] text-[#7e8696]">
            Общие активы магазина
          </p>
        </div>
      </div>

      {/* Quick Action Buttons */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => openEntryModal('sale')}
          className="px-3 py-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 hover:border-emerald-300 text-emerald-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Продажа</span>
        </button>
        <button
          type="button"
          onClick={() => openEntryModal('purchase')}
          className="px-3 py-3 rounded-2xl bg-sky-500/15 border border-sky-400/35 hover:border-sky-300 text-sky-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Package className="w-4 h-4" />
          <span>Закуп партии</span>
        </button>
        <button
          type="button"
          onClick={() => openEntryModal('expense')}
          className="px-3 py-3 rounded-2xl bg-red-500/15 border border-red-400/35 hover:border-red-300 text-red-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <Minus className="w-4 h-4" />
          <span>Расход</span>
        </button>
        <button
          type="button"
          onClick={() => openEntryModal('adjustment')}
          className="px-3 py-3 rounded-2xl bg-white/8 border border-white/20 hover:border-white/45 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span>Касса / Вывод</span>
        </button>
      </div>

      {/* Period Summary + Payment / Holder Breakdown */}
      <div className="p-4 rounded-2xl steel-panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-white">
            Отчёт за период
          </span>
          <div className="flex flex-wrap gap-1">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  haptic.select();
                  setPeriod(p.id);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                  period === p.id
                    ? 'chrome-btn border-white font-semibold'
                    : 'bg-[#06070a] border-white/12 text-[#8f98a8] hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
          <div className="p-2.5 rounded-xl bg-[#06070a] border border-white/10">
            <div className="text-[10px] text-[#7e8696]">Выручка</div>
            <div className="font-mono-num font-bold text-emerald-300 mt-0.5">
              +{formatRub(windowStats.revenue)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#06070a] border border-white/10">
            <div className="text-[10px] text-[#7e8696]">Закупки</div>
            <div className="font-mono-num font-bold text-sky-300 mt-0.5">
              -{formatRub(windowStats.purchases)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#06070a] border border-white/10">
            <div className="text-[10px] text-[#7e8696]">Расходы</div>
            <div className="font-mono-num font-bold text-red-300 mt-0.5">
              -{formatRub(windowStats.expenses)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-[#06070a] border border-white/10">
            <div className="text-[10px] text-[#7e8696]">Маржа (чист.)</div>
            <div
              className={`font-mono-num font-bold mt-0.5 ${
                windowStats.netProfit >= 0 ? 'text-white' : 'text-red-300'
              }`}
            >
              {formatRub(windowStats.netProfit, { signed: windowStats.netProfit > 0 })}
            </div>
          </div>
        </div>

        {/* Payment Split & Holder Balances */}
        {summary && (
          <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
            <div>
              <div className="text-[#8f98a8] mb-1.5">Способы оплаты (всего в кассе):</div>
              <div className="flex flex-wrap gap-1.5">
                <span className="px-2.5 py-1 rounded-lg bg-[#06070a] border border-white/10 text-[#cbd5e1]">
                  Нал:{' '}
                  <strong className="text-white font-mono-num">
                    {formatRub(summary.cashByMethod?.cash || 0)}
                  </strong>
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#06070a] border border-white/10 text-[#cbd5e1]">
                  Перевод:{' '}
                  <strong className="text-white font-mono-num">
                    {formatRub(summary.cashByMethod?.transfer || 0)}
                  </strong>
                </span>
              </div>
            </div>

            {holderEntries.length > 0 && (
              <div>
                <div className="text-[#8f98a8] mb-1.5">Баланс по участникам:</div>
                <div className="flex flex-wrap gap-1.5">
                  {holderEntries.map(([holder, bal]) => (
                    <span
                      key={holder}
                      className="px-2.5 py-1 rounded-lg bg-[#06070a] border border-white/10 text-[#cbd5e1]"
                    >
                      {holder}:{' '}
                      <strong
                        className={`font-mono-num ${
                          bal >= 0 ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {formatRub(bal, { signed: bal > 0 })}
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Subtabs: Ledger vs Stock */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-2">
        <button
          type="button"
          onClick={() => {
            haptic.select();
            setSubTab('ledger');
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
            subTab === 'ledger'
              ? 'chrome-btn border-white'
              : 'bg-[#0c0e14] border-white/12 text-[#8f98a8] hover:text-white'
          }`}
        >
          Журнал ({visibleEntries.length})
        </button>
        <button
          type="button"
          onClick={() => {
            haptic.select();
            setSubTab('stock');
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
            subTab === 'stock'
              ? 'chrome-btn border-white'
              : 'bg-[#0c0e14] border-white/12 text-[#8f98a8] hover:text-white'
          }`}
        >
          Склад ({serverProducts.length})
        </button>
      </div>

      {/* SUBTAB: LEDGER */}
      {subTab === 'ledger' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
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
                className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                  typeFilter === f.id
                    ? 'bg-white/15 border-white/40 text-white font-semibold'
                    : 'bg-[#0c0e14] border-white/10 text-[#8f98a8] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {visibleEntries.length === 0 ? (
            <div className="p-8 rounded-2xl steel-panel text-center text-xs text-[#7e8696]">
              Операций за выбранный период пока нет. Нажмите «+ Продажа» или «Закуп партии».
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
                    className="p-3.5 rounded-2xl steel-panel space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[10px] text-[#7e8696]">
                            {formatDateShort(entry.createdAt)}
                          </span>
                          <span className="text-[10px] text-[#94a3b8]">
                            · {entry.holder || 'Общая касса'}
                          </span>
                        </div>
                        {entry.productName && (
                          <div className="text-xs font-medium text-white">
                            {entry.productName}
                            {entry.variant ? ` (${entry.variant})` : ''} × {entry.quantity} шт.
                          </div>
                        )}
                        {entry.note && (
                          <p className="text-[11px] text-[#94a3b8] break-words">{entry.note}</p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-mono-num font-bold ${
                            isPositive ? 'text-emerald-300' : 'text-red-300'
                          }`}
                        >
                          {isPositive
                            ? `+${formatRub(Math.abs(entry.amount))}`
                            : `-${formatRub(Math.abs(entry.amount))}`}
                        </div>
                        <div className="text-[10px] text-[#7e8696]">
                          {PAYMENT_OPTIONS.find((o) => o.id === entry.paymentMethod)?.label || 'Наличные'}
                        </div>
                        {dealProfit !== null && (
                          <div
                            className={`text-[10px] font-mono-num ${
                              dealProfit >= 0 ? 'text-emerald-400/90' : 'text-red-400/90'
                            }`}
                          >
                            маржа {formatRub(dealProfit, { signed: dealProfit > 0 })}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-1 border-t border-white/6">
                      {isConfirming ? (
                        <div className="flex items-center gap-1.5 text-[11px]">
                          <span className="text-[#cbd5e1]">Удалить и откатить склад?</span>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDeleteEntry(entry.id)}
                            className="px-2.5 py-0.5 rounded-lg bg-red-500/20 border border-red-400/40 text-red-200 font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {isDeleting ? '...' : 'Да'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-0.5 rounded-lg bg-[#06070a] border border-white/15 text-[#94a3b8] cursor-pointer"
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
                          className="text-[10px] text-[#7e8696] hover:text-red-300 inline-flex items-center gap-1 cursor-pointer"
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
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7e8696] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              placeholder="Поиск товара на складе..."
              className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs pl-9 pr-3.5 py-2.5 rounded-xl outline-none"
            />
          </div>

          <div className="space-y-2">
            {stockMetrics.filtered.map((p) => {
              const qty = Math.max(0, Math.round(Number(p.stockQty) || 0));
              const cost = Math.max(0, Math.round(Number(p.costPrice) || 0));
              const unitMargin = p.price > 0 && cost > 0 ? p.price - cost : null;

              return (
                <div
                  key={p.id}
                  className="p-3.5 rounded-2xl steel-panel flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {p.brand ? `${p.brand} · ` : ''}
                      {p.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[#8f98a8]">
                      <span>
                        Розница: <strong className="text-white font-mono-num">{formatRub(p.price)}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        Закуп: <strong className="text-white font-mono-num">{formatRub(cost)}</strong>
                      </span>
                      {unitMargin !== null && (
                        <>
                          <span>·</span>
                          <span className={unitMargin >= 0 ? 'text-emerald-300' : 'text-red-300'}>
                            Маржа: {formatRub(unitMargin, { signed: unitMargin > 0 })}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono-num font-bold ${
                        qty > 0
                          ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300'
                          : 'bg-[#06070a] border-white/12 text-[#7e8696]'
                      }`}
                    >
                      {qty} шт.
                    </span>
                    <button
                      type="button"
                      onClick={() => openEntryModal('sale', p)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-semibold text-emerald-200 cursor-pointer"
                    >
                      + Продать
                    </button>
                    <button
                      type="button"
                      onClick={() => openEntryModal('purchase', p)}
                      className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-400/35 text-[11px] font-semibold text-sky-200 cursor-pointer"
                    >
                      + Закуп
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ENTRY MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto scroll-touch rounded-t-3xl sm:rounded-3xl bg-[#0b0d14] border border-white/15 p-5 space-y-4 anim-sheet-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-bold text-white uppercase">
                {formType === 'sale'
                  ? 'Записать продажу'
                  : formType === 'purchase'
                    ? 'Записать закупку'
                    : formType === 'expense'
                      ? 'Записать расход'
                      : 'Движение по кассе'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-[#06070a] border border-white/12 flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEntry} className="space-y-3.5">
              {(formType === 'sale' || formType === 'purchase') && (
                <>
                  <div className="space-y-1.5">
                    <label className="text-[11px] text-[#8f98a8] block">
                      Товар из каталога (или оставьте пустым и введите вручную)
                    </label>
                    <input
                      type="text"
                      value={productQuery}
                      onChange={(e) => setProductQuery(e.target.value)}
                      placeholder="Поиск товара..."
                      className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2 rounded-xl outline-none"
                    />
                    <div className="max-h-36 overflow-y-auto scroll-touch rounded-xl bg-[#06070a] border border-white/12 divide-y divide-white/8">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProductId('');
                          setSelectedVariant('');
                        }}
                        className={`w-full text-left px-3 py-2 text-[11px] cursor-pointer ${
                          !selectedProductId ? 'bg-white/12 text-white font-semibold' : 'text-[#8f98a8]'
                        }`}
                      >
                        — Без привязки к товару (ручной ввод)
                      </button>
                      {selectableProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectProductInModal(p)}
                          className={`w-full text-left px-3 py-2 text-[11px] flex items-center justify-between gap-2 cursor-pointer ${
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

                  {!selectedProductId ? (
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#8f98a8]">Название товара</label>
                      <input
                        type="text"
                        value={customItemName}
                        onChange={(e) => setCustomItemName(e.target.value)}
                        placeholder="Например: XROS 4"
                        className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                      />
                    </div>
                  ) : (
                    selectedProductObj?.variants?.length > 0 && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-[#8f98a8]">Вкус / вариант</label>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedProductObj.variants.map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() => setSelectedVariant(v)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                                selectedVariant === v
                                  ? 'chrome-btn border-white font-semibold'
                                  : 'bg-[#06070a] border-white/12 text-[#8f98a8]'
                              }`}
                            >
                              {v}
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[#8f98a8]">Кол-во (шт)</label>
                      <input
                        type="number"
                        min="1"
                        value={qtyInput}
                        onChange={(e) => handleQtyChange(e.target.value)}
                        className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                      />
                    </div>
                    {formType === 'sale' ? (
                      <>
                        <div className="space-y-1">
                          <label className="text-[11px] text-[#8f98a8]">Цена / шт (₽)</label>
                          <input
                            type="number"
                            min="0"
                            value={unitPriceInput}
                            onChange={(e) => handleUnitPriceChange(e.target.value)}
                            placeholder="0"
                            className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-[#8f98a8]">Закуп / шт (₽)</label>
                          <input
                            type="number"
                            min="0"
                            value={unitCostInput}
                            onChange={(e) => setUnitCostInput(e.target.value)}
                            placeholder="0"
                            className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                          />
                        </div>
                      </>
                    ) : (
                      <div className="col-span-2 space-y-1">
                        <label className="text-[11px] text-[#8f98a8]">Цена закупа / шт (₽)</label>
                        <input
                          type="number"
                          min="0"
                          value={unitCostInput}
                          onChange={(e) => handleUnitCostChange(e.target.value)}
                          placeholder="0"
                          className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                        />
                      </div>
                    )}
                  </div>
                </>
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
                    + Внести в кассу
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
                    − Забрать из кассы
                  </button>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] text-[#8f98a8]">Итоговая сумма (₽)</label>
                  {estimatedSaleProfit !== null && (
                    <span
                      className={`text-[11px] font-mono-num ${
                        estimatedSaleProfit >= 0 ? 'text-emerald-300' : 'text-red-300'
                      }`}
                    >
                      Маржа: {formatRub(estimatedSaleProfit, { signed: estimatedSaleProfit > 0 })}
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
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-sm font-mono-num font-bold px-3.5 py-2.5 rounded-xl outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] text-[#8f98a8] block">Способ оплаты</label>
                <div className="grid grid-cols-3 gap-2">
                  {PAYMENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPaymentMethod(opt.id)}
                      className={`py-2 rounded-xl text-xs border cursor-pointer ${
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

              <div className="space-y-1.5">
                <label className="text-[11px] text-[#8f98a8] block">
                  Кто принял / оплатил
                </label>
                {knownHolders.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {knownHolders.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setHolderInput(h)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                          holderInput === h
                            ? 'bg-white/15 border-white/40 text-white font-semibold'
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
                  placeholder="Имя или @username"
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2 rounded-xl outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#8f98a8]">Комментарий (необязательно)</label>
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={
                    formType === 'expense'
                      ? 'Например: доставка СДЭК, пакеты'
                      : 'Например: встреча у метро'
                  }
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2 rounded-xl outline-none"
                />
              </div>

              {formError && <p className="text-xs text-red-400">{formError}</p>}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-3 rounded-xl chrome-btn text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? 'Сохранение...' : 'Сохранить операцию'}
                </button>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-3 rounded-xl bg-[#06070a] border border-white/15 text-xs text-[#94a3b8] cursor-pointer"
                >
                  Отмена
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
