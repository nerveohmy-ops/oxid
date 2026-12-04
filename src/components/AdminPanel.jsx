import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Pencil,
  Trash2,
  Upload,
  Package,
  FileText,
  Settings,
  X,
  Check,
  Download,
  RefreshCw,
  Search,
  Copy,
  ArrowUp,
  Sparkles,
  CloudDownload,
  ShoppingBag,
  Users,
  Award,
  AlertTriangle
} from 'lucide-react';
import { CATEGORIES, DEFAULT_VARIANTS, getCategoryName } from '../data/products';
import { compressImageFile, formatPrice } from '../utils/store';
import { haptic, registerBackHandler } from '../utils/telegram';
import { fetchOrdersAndReferrals, sendOrderAction } from '../utils/api';
import { MIN_REFERRAL_ORDER_AMOUNT } from '../../lib/referrals';

function ReferralParticipant({ user, onSelect }) {
  const label = user.username ? `@${user.username}` : user.firstName || `id:${user.tgId}`;
  return (
    <button
      type="button"
      className="font-semibold text-white underline underline-offset-2 hover:text-[#94a3b8] cursor-pointer"
      onClick={() => onSelect(user.tgId)}
    >
      {label}
    </button>
  );
}

function ReferralParticipantCard({ user, inviter, children, onSelect, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    dialogRef.current.showModal();
  }, []);

  return createPortal(
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="referral-participant-title"
      className="m-auto w-[calc(100%-2rem)] max-w-sm max-h-[85dvh] overflow-y-auto rounded-2xl border border-white/20 bg-[#101217] p-4 text-white backdrop:bg-black/70"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="referral-participant-title" className="font-bold break-all">
          {user.username ? `@${user.username}` : user.firstName || 'Участник'}
        </h2>
        <form method="dialog">
          <button type="submit" className="cursor-pointer text-sm">Закрыть</button>
        </form>
      </div>
      <p className="mt-1 text-xs text-[#94a3b8]">id:{user.tgId}</p>
      <div className="mt-4 space-y-3 text-sm">
        <div>
          <p className="text-[#94a3b8]">Кто пригласил</p>
          {inviter ? <ReferralParticipant user={inviter} onSelect={onSelect} /> : 'Нет данных'}
        </div>
        <div>
          <p className="text-[#94a3b8]">Приглашённые ({children.length})</p>
          <ul className="mt-1 space-y-1">
            {children.map((child) => (
              <li key={child.tgId}><ReferralParticipant user={child} onSelect={onSelect} /></li>
            ))}
          </ul>
        </div>
      </div>
    </dialog>,
    document.body
  );
}

const EMPTY_PRODUCT_FORM = {
  id: null,
  name: '',
  brand: '',
  category: 'liquids',
  availability: 'in_stock',
  badge: '',
  price: '',
  oldPrice: '',
  vipPrice: '',
  costPrice: '',
  stockQty: '',
  variants: ['20 мг'],
  customVariantsInput: '',
  unavailableVariants: [],
  images: [],
  description: '',
  detailsText: ''
};

const BADGE_CYCLE = [
  { id: '', label: 'Без метки' },
  { id: 'hit', label: 'ХИТ' },
  { id: 'new', label: 'NEW' }
];

export default function AdminPanel({
  products,
  onSaveProduct,
  onDeleteProduct,
  onImportChannel,
  infoItems,
  onSaveInfoItem,
  onDeleteInfoItem,
  settings,
  onSaveSettings,
  onImportBackup,
  dbConfigured = false,
  dbError = '',
  isRefreshing = false,
  onRefreshCatalog,
  localUnsyncedCount = 0,
  isSyncingLocal = false,
  localSyncNotice = '',
  onDismissLocalSyncNotice,
  onSyncLocalToTurso,
  onOpenProduct,
  requestedSection = '',
  syncTick = 0
}) {
  const [section, setSection] = useState('products');

  useEffect(() => {
    if (
      requestedSection === 'products' ||
      requestedSection === 'orders' ||
      requestedSection === 'referrals' ||
      requestedSection === 'info' ||
      requestedSection === 'settings'
    ) {
      setSection(requestedSection);
    }
  }, [requestedSection]);

  const [ordersData, setOrdersData] = useState([]);
  const [referralTree, setReferralTree] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [ordersNotice, setOrdersNotice] = useState('');
  const [busyOrderId, setBusyOrderId] = useState('');
  const [busyRefTgId, setBusyRefTgId] = useState(0);
  const [orderPayMethods, setOrderPayMethods] = useState({});
  const [expandedRefParents, setExpandedRefParents] = useState({});
  const [selectedRefTgId, setSelectedRefTgId] = useState(null);
  const selectedRefParent = referralTree.find((parent) => parent.tgId === selectedRefTgId);
  const selectedRefInviter = referralTree.find((parent) =>
    parent.children.some((child) => child.tgId === selectedRefTgId)
  );
  const selectedRefUser = selectedRefParent ||
    selectedRefInviter?.children.find((child) => child.tgId === selectedRefTgId);

  const loadOrdersAndReferrals = useCallback(
    async ({ silent = false } = {}) => {
      if (!dbConfigured) return;
      if (!silent) setOrdersLoading(true);
      setOrdersError('');
      try {
        const data = await fetchOrdersAndReferrals();
        setOrdersData(Array.isArray(data.orders) ? data.orders : []);
        setReferralTree(Array.isArray(data.referralTree) ? data.referralTree : []);
      } catch (err) {
        if (!silent) {
          setOrdersError(err?.message || 'Не удалось загрузить заказы и рефералку');
        }
      } finally {
        if (!silent) setOrdersLoading(false);
      }
    },
    [dbConfigured]
  );

  useEffect(() => {
    if (dbConfigured) {
      loadOrdersAndReferrals();
    }
  }, [dbConfigured, loadOrdersAndReferrals]);

  useEffect(() => {
    if (dbConfigured && syncTick > 0) {
      loadOrdersAndReferrals({ silent: true });
    }
  }, [dbConfigured, syncTick, loadOrdersAndReferrals]);
  const [adminSearch, setAdminSearch] = useState('');

  const [editingProduct, setEditingProduct] = useState(null);
  const [productError, setProductError] = useState('');
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [busyProductId, setBusyProductId] = useState(null);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState(null);

  const [isImportingChannel, setIsImportingChannel] = useState(false);
  const [channelImportNotice, setChannelImportNotice] = useState('');

  const [editingInfo, setEditingInfo] = useState(null);
  const [infoTitle, setInfoTitle] = useState('');
  const [infoContent, setInfoContent] = useState('');
  const [infoError, setInfoError] = useState('');
  const [isSavingInfo, setIsSavingInfo] = useState(false);
  const [confirmDeleteInfoId, setConfirmDeleteInfoId] = useState(null);

  const [managerUserInput, setManagerUserInput] = useState(settings.managerUsername || 'shaamaannn');
  const [meetupNoteInput, setMeetupNoteInput] = useState(
    settings.meetupNote || 'Только личная встреча · оплата при получении или через менеджера @shaamaannn'
  );
  const [accountingChatIdInput, setAccountingChatIdInput] = useState(
    settings.accountingChatId || ''
  );
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [backupNotice, setBackupNotice] = useState('');

  useEffect(() => {
    setManagerUserInput(settings.managerUsername || 'shaamaannn');
    setMeetupNoteInput(
      settings.meetupNote ||
        'Только личная встреча · оплата при получении или через менеджера @shaamaannn'
    );
    setAccountingChatIdInput(settings.accountingChatId || '');
  }, [settings.managerUsername, settings.meetupNote, settings.accountingChatId]);

  // Telegram BackButton + Escape for product editor modal
  useEffect(() => {
    if (!editingProduct) return;
    const unregisterBack = registerBackHandler(() => setEditingProduct(null));
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setEditingProduct(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregisterBack();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [Boolean(editingProduct)]);

  const combinedEditorVariants = useMemo(() => {
    if (!editingProduct) return [];
    const customList = editingProduct.customVariantsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set([...editingProduct.variants, ...customList])).slice(0, 30);
  }, [editingProduct]);

  const buildFormFromProduct = (p, { asCopy = false } = {}) => {
    const standardSet = new Set(DEFAULT_VARIANTS);
    const list = Array.isArray(p.variants) && p.variants.length > 0 ? p.variants : ['Стандарт'];
    const customVars = list.filter((v) => !standardSet.has(v));
    const selectedDefaults = list.filter((v) => standardSet.has(v));

    return {
      id: asCopy ? null : p.id,
      name: asCopy ? `${p.name || ''} (копия)`.trim() : p.name || '',
      brand: p.brand || '',
      category: p.category || 'liquids',
      availability: p.availability || 'in_stock',
      badge: p.badge === 'hit' || p.badge === 'new' ? p.badge : '',
      price: String(p.price ?? ''),
      oldPrice: p.oldPrice ? String(p.oldPrice) : '',
      vipPrice: p.vipPrice ? String(p.vipPrice) : '',
      costPrice: p.costPrice ? String(p.costPrice) : '',
      stockQty: p.stockQty !== undefined && p.stockQty !== null && p.stockQty !== 0 ? String(p.stockQty) : '',
      variants: selectedDefaults,
      customVariantsInput: customVars.join(', '),
      unavailableVariants: Array.isArray(p.unavailableVariants) ? p.unavailableVariants : [],
      images: Array.isArray(p.images) ? p.images : [],
      description: p.description || '',
      detailsText: (p.details || []).join('\n')
    };
  };

  const openNewProductForm = () => {
    haptic.light();
    setProductError('');
    setConfirmDeleteProductId(null);
    setEditingProduct({ ...EMPTY_PRODUCT_FORM });
  };

  const openEditProductForm = (p) => {
    haptic.light();
    setProductError('');
    setConfirmDeleteProductId(null);
    setEditingProduct(buildFormFromProduct(p, { asCopy: false }));
  };

  const openDuplicateProductForm = (p) => {
    haptic.light();
    setProductError('');
    setConfirmDeleteProductId(null);
    setEditingProduct(buildFormFromProduct(p, { asCopy: true }));
  };

  const handleQuickToggleAvailability = async (p) => {
    if (busyProductId) return;
    haptic.select();
    const nextAvailability = p.availability === 'in_stock' ? 'pre_order' : 'in_stock';
    setBusyProductId(p.id);
    await onSaveProduct({
      ...p,
      availability: nextAvailability
    });
    setBusyProductId(null);
  };

  const handleQuickCycleBadge = async (p) => {
    if (busyProductId) return;
    haptic.select();
    const currentIdx = Math.max(
      0,
      BADGE_CYCLE.findIndex((b) => b.id === (p.badge || ''))
    );
    const nextBadge = BADGE_CYCLE[(currentIdx + 1) % BADGE_CYCLE.length].id;
    setBusyProductId(p.id);
    await onSaveProduct({
      ...p,
      badge: nextBadge
    });
    setBusyProductId(null);
  };

  const handleLiftProductToTop = async (p) => {
    if (busyProductId) return;
    haptic.medium();
    setBusyProductId(p.id);
    await onSaveProduct({
      ...p,
      createdAt: new Date().toISOString()
    });
    setBusyProductId(null);
  };

  const handleChannelImportClick = async () => {
    if (isImportingChannel || !onImportChannel) return;
    haptic.medium();
    setIsImportingChannel(true);
    setChannelImportNotice('');
    const res = await onImportChannel();
    setIsImportingChannel(false);
    if (res?.ok) {
      haptic.success();
      const importedCount = Number(res.importedCount) || 0;
      const updatedCount = Number(res.updatedCount) || 0;
      const skippedCount = Number(res.skippedCount) || 0;
      setChannelImportNotice(
        `Канал @oxidvapeshop: новых ${importedCount}, обновлено ${updatedCount}, пропущено ${skippedCount}`
      );
    } else {
      haptic.error();
      setChannelImportNotice(`Ошибка импорта: ${res?.error || 'не удалось загрузить канал'}`);
    }
  };

  const handleToggleVariant = (variant) => {
    haptic.select();
    setEditingProduct((prev) => {
      const exists = prev.variants.includes(variant);
      const nextVariants = exists
        ? prev.variants.filter((v) => v !== variant)
        : [...prev.variants, variant];
      return {
        ...prev,
        variants: nextVariants
      };
    });
  };

  const handleToggleUnavailableVariant = (variant) => {
    haptic.select();
    setEditingProduct((prev) => {
      const list = Array.isArray(prev.unavailableVariants) ? prev.unavailableVariants : [];
      const exists = list.includes(variant);
      return {
        ...prev,
        unavailableVariants: exists ? list.filter((v) => v !== variant) : [...list, variant]
      };
    });
  };

  const handleUploadImages = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsCompressing(true);
    setProductError('');
    try {
      const compressed = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await compressImageFile(file, 800, 0.75);
        compressed.push(dataUrl);
      }
      if (compressed.length === 0) {
        setProductError('Выберите файлы изображений (JPG, PNG, WEBP).');
      } else {
        setEditingProduct((prev) => ({
          ...prev,
          images: [...prev.images, ...compressed].slice(0, 10)
        }));
        haptic.success();
      }
    } catch {
      setProductError('Не удалось обработать фото. Попробуйте другое изображение.');
    } finally {
      setIsCompressing(false);
      e.target.value = '';
    }
  };

  const handleRemoveImage = (index) => {
    haptic.light();
    setEditingProduct((prev) => ({
      ...prev,
      images: prev.images.filter((_, idx) => idx !== index)
    }));
  };

  const handleSaveProductSubmit = async (e) => {
    e.preventDefault();
    setProductError('');

    const name = editingProduct.name.trim();
    const price = Number(editingProduct.price);
    const oldPrice = editingProduct.oldPrice ? Number(editingProduct.oldPrice) : null;
    const vipPrice = editingProduct.vipPrice ? Number(editingProduct.vipPrice) : null;

    if (!name) {
      setProductError('Укажите название позиции.');
      return;
    }
    const normalizedPrice = editingProduct.price === '' ? 0 : price;
    if (!Number.isFinite(normalizedPrice) || normalizedPrice < 0) {
      setProductError('Укажите корректную цену (0 = по запросу).');
      return;
    }

    const costPrice = editingProduct.costPrice === '' ? 0 : Number(editingProduct.costPrice);
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      setProductError('Укажите корректную закупочную цену.');
      return;
    }

    const stockQty = editingProduct.stockQty === '' ? 0 : Number(editingProduct.stockQty);
    if (!Number.isFinite(stockQty) || stockQty < 0) {
      setProductError('Укажите корректный остаток на складе.');
      return;
    }

    const finalVariants = combinedEditorVariants.length > 0 ? combinedEditorVariants : ['Стандарт'];
    const validVariantSet = new Set(finalVariants);
    const finalUnavailable = (editingProduct.unavailableVariants || []).filter((v) =>
      validVariantSet.has(v)
    );

    const details = editingProduct.detailsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      id: editingProduct.id || `oxid-${Date.now()}`,
      name,
      brand: editingProduct.brand.trim(),
      category: editingProduct.category,
      availability: editingProduct.availability,
      badge: editingProduct.badge === 'hit' || editingProduct.badge === 'new' ? editingProduct.badge : '',
      price: Math.round(normalizedPrice),
      oldPrice: oldPrice && oldPrice > normalizedPrice ? Math.round(oldPrice) : null,
      vipPrice: vipPrice && vipPrice > 0 && vipPrice < normalizedPrice ? Math.round(vipPrice) : null,
      costPrice: Math.round(costPrice),
      stockQty: Math.round(stockQty),
      variantStock: editingProduct.id
        ? products.find((p) => p.id === editingProduct.id)?.variantStock || {}
        : {},
      variants: finalVariants,
      unavailableVariants: finalUnavailable,
      images: editingProduct.images,
      description: editingProduct.description.trim(),
      details,
      createdAt: editingProduct.id
        ? products.find((p) => p.id === editingProduct.id)?.createdAt || new Date().toISOString()
        : new Date().toISOString()
    };

    const estimatedBytes = new Blob([JSON.stringify(payload)]).size;
    if (estimatedBytes > 3_500_000) {
      setProductError('Слишком большой размер фото. Удалите пару изображений.');
      return;
    }

    setIsSavingProduct(true);
    const res = await onSaveProduct(payload);
    setIsSavingProduct(false);

    if (res?.ok !== false) {
      haptic.success();
      setEditingProduct(null);
    } else {
      setProductError(res.error || 'Не удалось сохранить товар');
    }
  };

  const handleSaveInfoSubmit = async (e) => {
    e.preventDefault();
    setInfoError('');
    const title = infoTitle.trim();
    const content = infoContent.trim();
    if (!title || !content) {
      setInfoError('Заполните заголовок и текст.');
      return;
    }

    setIsSavingInfo(true);
    const res = await onSaveInfoItem({
      id: editingInfo?.id || `info-${Date.now()}`,
      title,
      content,
      updatedAt: new Date().toISOString()
    });
    setIsSavingInfo(false);

    if (res?.ok !== false) {
      haptic.success();
      setEditingInfo(null);
      setInfoTitle('');
      setInfoContent('');
    } else {
      setInfoError(res.error || 'Не удалось сохранить запись');
    }
  };

  const handleSaveSettingsSubmit = async (e) => {
    e.preventDefault();
    setSettingsError('');
    setSettingsSaved(false);

    const cleanManager = managerUserInput.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9_]{5,32}$/.test(cleanManager)) {
      setSettingsError('Некорректный Telegram username менеджера (5–32 символа, без @).');
      return;
    }

    const cleanChatId = accountingChatIdInput.trim();
    if (cleanChatId && !/^-?\d{5,20}$/.test(cleanChatId)) {
      setSettingsError('Некорректный ID группы учёта (пример: -1001234567890).');
      return;
    }

    const res = await onSaveSettings({
      managerUsername: cleanManager,
      meetupNote: meetupNoteInput.trim(),
      accountingChatId: cleanChatId
    });

    if (res?.ok !== false) {
      haptic.success();
      setSettingsSaved(true);
      setTimeout(() => setSettingsSaved(false), 2500);
    } else {
      setSettingsError(res.error || 'Ошибка сохранения настроек');
    }
  };

  const handleConfirmOrderClick = async (order) => {
    if (busyOrderId) return;
    setOrdersError('');
    setOrdersNotice('');
    setBusyOrderId(order.id);
    try {
      const payMethod = orderPayMethods[order.id] || 'cash';
      const data = await sendOrderAction('confirm_order', {
        orderId: order.id,
        paymentMethod: payMethod
      });
      haptic.success();
      setOrdersData(Array.isArray(data.orders) ? data.orders : []);
      setReferralTree(Array.isArray(data.referralTree) ? data.referralTree : []);
      setOrdersNotice(`Заказ #${order.id} подтверждён — записан в Учёт и списан со склада.`);
      onRefreshCatalog?.();
    } catch (err) {
      setOrdersError(err?.message || 'Не удалось подтвердить заказ');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleCancelOrderClick = async (order) => {
    if (busyOrderId) return;
    setOrdersError('');
    setOrdersNotice('');
    setBusyOrderId(order.id);
    try {
      const data = await sendOrderAction('cancel_order', { orderId: order.id });
      haptic.medium();
      setOrdersData(Array.isArray(data.orders) ? data.orders : []);
      setReferralTree(Array.isArray(data.referralTree) ? data.referralTree : []);
      setOrdersNotice(`Заказ #${order.id} отменён.`);
    } catch (err) {
      setOrdersError(err?.message || 'Не удалось отменить заказ');
    } finally {
      setBusyOrderId('');
    }
  };

  const handleApproveLevelClick = async (tgId, targetLevel) => {
    if (busyRefTgId) return;
    setOrdersError('');
    setOrdersNotice('');
    setBusyRefTgId(tgId);
    try {
      const data = await sendOrderAction('approve_referral_level', {
        tgId,
        level: targetLevel
      });
      haptic.success();
      setOrdersData(Array.isArray(data.orders) ? data.orders : []);
      setReferralTree(Array.isArray(data.referralTree) ? data.referralTree : []);
      setOrdersNotice(`Уровень пользователя ID ${tgId} обновлён на LVL ${targetLevel}.`);
    } catch (err) {
      setOrdersError(err?.message || 'Не удалось обновить уровень');
    } finally {
      setBusyRefTgId(0);
    }
  };

  const pendingOrdersCount = useMemo(
    () => ordersData.filter((o) => o.status === 'pending').length,
    [ordersData]
  );

  const pendingLevelCount = useMemo(
    () => referralTree.filter((r) => r.needsApproval).length,
    [referralTree]
  );

  const handleExportBackup = () => {
    haptic.light();
    const payload = {
      brand: 'OXID',
      exportedAt: new Date().toISOString(),
      products,
      infoItems,
      settings
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oxid-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupNotice('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await onImportBackup(parsed);
      if (res?.ok !== false) {
        haptic.success();
        setBackupNotice('Резервная копия успешно загружена.');
      } else {
        setBackupNotice(res.error || 'Ошибка импорта резервной копии.');
      }
    } catch {
      setBackupNotice('Некорректный JSON-файл.');
    } finally {
      e.target.value = '';
    }
  };

  const filteredAdminProducts = [...products]
    .sort((a, b) => {
      const da = Date.parse(a.createdAt || '');
      const db = Date.parse(b.createdAt || '');
      return (Number.isFinite(db) ? db : 0) - (Number.isFinite(da) ? da : 0);
    })
    .filter((p) => {
      const q = adminSearch.trim().toLowerCase();
      if (!q) return true;
      return `${p.name || ''} ${p.brand || ''} ${getCategoryName(p.category)}`.toLowerCase().includes(q);
    });

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black font-oxid chrome-text uppercase tracking-wider">
            Админ-панель OXID
          </h2>
          <p className="text-[11px] text-[#7e8696] mt-0.5">
            Полный доступ к каталогу · {dbConfigured ? `База Turso (${products.length} поз.)` : 'Локальный режим (localStorage)'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            haptic.light();
            onRefreshCatalog?.();
          }}
          disabled={isRefreshing}
          className="px-3.5 py-2 rounded-xl bg-[#0c0e14] border border-white/12 hover:border-white/35 text-xs text-[#cbd5e1] hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      {dbError && (
        <div className="p-3 rounded-xl border border-white/25 bg-[#12151d] text-xs text-white">
          Ошибка базы данных: {dbError}
        </div>
      )}

      {localUnsyncedCount > 0 && dbConfigured && (
        <div className="p-4 rounded-2xl steel-panel flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-semibold text-white">
              Найдены локальные товары ({localUnsyncedCount} шт.)
            </p>
            <p className="text-[11px] text-[#8f98a8]">
              Перенесите их в серверную базу Turso, чтобы все клиенты видели актуальный каталог.
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncingLocal}
            onClick={onSyncLocalToTurso}
            className="px-4 py-2 rounded-xl chrome-btn font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            {isSyncingLocal ? 'Синхронизация...' : 'Перенести в базу'}
          </button>
        </div>
      )}

      {localSyncNotice && (
        <div className="p-3 rounded-xl steel-panel text-xs text-white flex items-center justify-between gap-2">
          <span>{localSyncNotice}</span>
          <button type="button" onClick={onDismissLocalSyncNotice} className="text-[#8f98a8] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Section Switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'products', label: `Товары (${products.length})`, icon: Package },
          {
            id: 'orders',
            label: pendingOrdersCount > 0 ? `Заказы (${pendingOrdersCount})` : `Заказы (${ordersData.length})`,
            icon: ShoppingBag,
            highlight: pendingOrdersCount > 0
          },
          {
            id: 'referrals',
            label: pendingLevelCount > 0 ? `Рефка (+${pendingLevelCount})` : `Рефка (${referralTree.length})`,
            icon: Users,
            highlight: pendingLevelCount > 0
          },
          { id: 'info', label: `Инфо (${infoItems.length})`, icon: FileText },
          { id: 'settings', label: 'Настройки', icon: Settings }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                haptic.select();
                setConfirmDeleteProductId(null);
                setConfirmDeleteInfoId(null);
                setSection(tab.id);
                if (tab.id === 'orders' || tab.id === 'referrals') {
                  loadOrdersAndReferrals();
                }
              }}
              className={`px-3.5 py-2 rounded-xl text-xs border flex items-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? 'chrome-btn border-white font-bold'
                  : tab.highlight
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40'
                    : 'bg-[#0a0c11] text-[#8f98a8] border-white/12 hover:border-white/30 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION: PRODUCTS */}
      {section === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#7e8696] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={adminSearch}
                onChange={(e) => setAdminSearch(e.target.value)}
                placeholder="Поиск по товарам..."
                className="w-full bg-[#0a0c11] border border-white/12 focus:border-white/45 text-white text-xs pl-9 pr-4 py-2.5 rounded-xl outline-none placeholder-[#5b6475]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {dbConfigured && (
                <button
                  type="button"
                  disabled={isImportingChannel}
                  onClick={handleChannelImportClick}
                  className="px-4 py-2.5 rounded-xl bg-[#0c0e14] border border-white/18 hover:border-white/40 text-xs text-white font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <CloudDownload className={`w-4 h-4 ${isImportingChannel ? 'animate-pulse' : ''}`} />
                  <span>{isImportingChannel ? 'Импорт...' : 'Подтянуть из @oxidvapeshop'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={openNewProductForm}
                className="px-5 py-2.5 rounded-xl chrome-btn text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Добавить позицию</span>
              </button>
            </div>
          </div>

          {channelImportNotice && (
            <div className="p-3 rounded-xl steel-panel text-xs text-white flex items-center justify-between gap-2">
              <span>{channelImportNotice}</span>
              <button
                type="button"
                onClick={() => setChannelImportNotice('')}
                className="text-[#8f98a8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {filteredAdminProducts.length === 0 ? (
            <div className="p-10 steel-panel rounded-2xl text-center space-y-2">
              <p className="text-xs font-semibold text-white">Товаров пока нет</p>
              <p className="text-[11px] text-[#7e8696]">
                Нажмите «Добавить позицию» или «Подтянуть из @oxidvapeshop».
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredAdminProducts.map((p) => {
                const isConfirming = confirmDeleteProductId === p.id;
                const isInStock = p.availability === 'in_stock';
                const isBusy = busyProductId === p.id;
                const badgeLabel =
                  p.badge === 'hit' ? 'ХИТ' : p.badge === 'new' ? 'NEW' : 'Метка';
                const outCount = Array.isArray(p.unavailableVariants)
                  ? p.unavailableVariants.length
                  : 0;

                return (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl steel-panel space-y-2.5"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        onClick={() => onOpenProduct?.(p)}
                        className="w-16 h-16 rounded-lg bg-[#121620] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center cursor-pointer"
                      >
                        {p.images?.[0] ? (
                          <img src={p.images[0]} alt={p.name} className="w-full h-full object-cover" />
                        ) : (
                          <Package className="w-5 h-5 text-[#4b5563]" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-[10px] text-[#7e8696] truncate">
                          <span>{getCategoryName(p.category)}</span>
                          {p.brand && (
                            <>
                              <span>·</span>
                              <span className="text-[#94a3b8]">{p.brand}</span>
                            </>
                          )}
                          {outCount > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-amber-300/90">нет вкусов: {outCount}</span>
                            </>
                          )}
                        </div>
                        <h4 className="text-xs font-semibold text-white truncate mt-0.5">{p.name}</h4>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                          <span className="text-xs tabular-nums font-bold text-white">{formatPrice(p.price)}</span>
                          {p.oldPrice && (
                            <span className="text-[10px] tabular-nums text-[#5b6475] line-through">
                              {formatPrice(p.oldPrice)}
                            </span>
                          )}
                          {(Number(p.costPrice) > 0 || Number(p.stockQty) > 0) && (
                            <span className="text-[10px] tabular-nums text-[#8f98a8] px-1.5 py-0.5 rounded bg-[#06070a] border border-white/10">
                              Закуп {Number(p.costPrice) || 0} ₽ · Склад {Number(p.stockQty) || 0} шт.
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Quick Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickToggleAvailability(p)}
                          className="px-2.5 py-1 rounded-lg bg-[#06070a] border border-white/12 hover:border-white/35 text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          title="Переключить наличие"
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isInStock ? 'bg-emerald-400' : 'bg-amber-300'
                            }`}
                          />
                          <span className={isInStock ? 'text-emerald-300' : 'text-amber-200'}>
                            {isBusy ? '...' : isInStock ? 'В наличии' : 'Под заказ'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleQuickCycleBadge(p)}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                            p.badge === 'hit'
                              ? 'bg-white text-black border-white'
                              : p.badge === 'new'
                              ? 'bg-[#1e293b] text-white border-white/30'
                              : 'bg-[#06070a] text-[#7e8696] border-white/12 hover:text-white'
                          }`}
                          title="Переключить метку (Нет / ХИТ / NEW)"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>{badgeLabel}</span>
                        </button>
                      </div>

                      {isConfirming ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] text-[#cbd5e1]">Удалить?</span>
                          <button
                            type="button"
                            onClick={() => {
                              haptic.medium();
                              setConfirmDeleteProductId(null);
                              onDeleteProduct(p.id);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-400/50 text-[11px] font-semibold text-red-200 hover:bg-red-500/35 cursor-pointer"
                          >
                            Да
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              haptic.light();
                              setConfirmDeleteProductId(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#06070a] border border-white/12 text-[11px] text-[#94a3b8] hover:text-white cursor-pointer"
                          >
                            Нет
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleLiftProductToTop(p)}
                            aria-label="Поднять вверх"
                            title="Поднять позицию на первое место"
                            className="w-8 h-8 rounded-lg bg-[#06070a] border border-white/12 hover:border-white/40 flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer disabled:opacity-50"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDuplicateProductForm(p)}
                            aria-label="Дублировать"
                            title="Дублировать"
                            className="w-8 h-8 rounded-lg bg-[#06070a] border border-white/12 hover:border-white/40 flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditProductForm(p)}
                            aria-label="Редактировать"
                            className="w-8 h-8 rounded-lg bg-[#06070a] border border-white/12 hover:border-white/40 flex items-center justify-center text-[#94a3b8] hover:text-white cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              haptic.light();
                              setConfirmDeleteProductId(p.id);
                            }}
                            aria-label="Удалить"
                            className="w-8 h-8 rounded-lg bg-[#06070a] border border-white/12 hover:border-red-400/50 flex items-center justify-center text-[#94a3b8] hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION: ORDERS */}
      {section === 'orders' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Заказы клиентов ({ordersData.length})
              </h3>
              <p className="text-[11px] text-[#8f98a8]">
                Подтверждение выдачи сразу записывает продажу в Учёт, списывает склад и засчитывает заказ от {MIN_REFERRAL_ORDER_AMOUNT} ₽ в рефералку.
              </p>
            </div>
            <button
              type="button"
              disabled={ordersLoading}
              onClick={loadOrdersAndReferrals}
              className="px-3 py-2 rounded-xl bg-[#0c0e14] border border-white/15 text-xs text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
              <span>Обновить</span>
            </button>
          </div>

          {ordersNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/30 text-xs text-emerald-200">
              {ordersNotice}
            </div>
          )}
          {ordersError && (
            <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/30 text-xs text-red-200">
              {ordersError}
            </div>
          )}

          {ordersData.length === 0 ? (
            <div className="p-6 rounded-2xl steel-panel text-center text-xs text-[#7e8696]">
              Заказов пока нет. Когда клиент нажмёт «Оформить и написать» в корзине, заказ сразу появится здесь.
            </div>
          ) : (
            <div className="space-y-2.5">
              {ordersData.map((ord) => {
                const isPending = ord.status === 'pending';
                const isBusy = busyOrderId === ord.id;
                const payMethod = orderPayMethods[ord.id] || 'cash';
                const buyerTag = ord.username ? `@${ord.username}` : ord.firstName || `ID ${ord.tgId}`;

                return (
                  <div key={ord.id} className="p-4 rounded-2xl steel-panel space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num font-bold text-white">#{ord.id}</span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                              ord.status === 'completed'
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                                : ord.status === 'cancelled'
                                  ? 'bg-red-500/15 border-red-400/35 text-red-300'
                                  : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                            }`}
                          >
                            {ord.status === 'completed'
                              ? 'Выдан'
                              : ord.status === 'cancelled'
                                ? 'Отменён'
                                : 'Ожидает выдачи'}
                          </span>
                          <span className="text-[10px] text-[#7e8696]">
                            {ord.createdAt ? new Date(ord.createdAt).toLocaleString('ru-RU') : ''}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#cbd5e1]">
                          Покупатель: <strong className="text-white">{buyerTag}</strong>{' '}
                          <span className="text-[#7e8696] font-mono-num">(id:{ord.tgId})</span>
                          {ord.referrerId && (
                            <span className="text-emerald-300/90 ml-2">
                              · Пригласил:{' '}
                              {ord.referrerUsername ? `@${ord.referrerUsername}` : `id:${ord.referrerId}`}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-sm font-mono-num font-bold text-white">
                          {ord.totalAmount > 0 ? formatPrice(ord.totalAmount) : 'По запросу'}
                        </div>
                        {ord.discountAmount > 0 && (
                          <div className="text-[10px] text-emerald-300">
                            LVL {ord.appliedLevel} (-{ord.discountPercent}%: -{formatPrice(ord.discountAmount)})
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-[#06070a] border border-white/10 space-y-1">
                      {(ord.items || []).map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-[#e2e8f0] truncate">
                            {item.name} ({item.variant}) × {item.quantity}
                          </span>
                          <span className="font-mono-num text-[#94a3b8] shrink-0">
                            {item.lineTotal > 0 ? formatPrice(item.lineTotal) : 'по запросу'}
                          </span>
                        </div>
                      ))}
                      {ord.comment && (
                        <p className="text-[10px] text-[#8f98a8] pt-1 border-t border-white/8">
                          Комментарий: {ord.comment}
                        </p>
                      )}
                    </div>

                    {isPending && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex items-center gap-1">
                          {[
                            { id: 'cash', label: 'Наличные' },
                            { id: 'transfer', label: 'Перевод' }
                          ].map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setOrderPayMethods((prev) => ({ ...prev, [ord.id]: m.id }))
                              }
                              className={`px-2.5 py-1 rounded-lg text-[10px] border cursor-pointer ${
                                payMethod === m.id
                                  ? 'chrome-btn border-white font-semibold'
                                  : 'bg-[#06070a] border-white/12 text-[#8f98a8]'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCancelOrderClick(ord)}
                            className="px-3 py-1.5 rounded-xl bg-red-500/15 border border-red-400/35 text-[11px] text-red-200 cursor-pointer disabled:opacity-50"
                          >
                            Отменить
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleConfirmOrderClick(ord)}
                            className="px-3.5 py-1.5 rounded-xl chrome-btn text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{isBusy ? 'Сохранение...' : 'Подтвердить (в Учёт)'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION: REFERRALS TREE & APPROVAL */}
      {section === 'referrals' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Рефералка и подтверждение уровней
              </h3>
              <p className="text-[11px] text-[#8f98a8]">
                Родительский аккаунт → приглашённые @tg и их заказы. Порог зачёта: от {MIN_REFERRAL_ORDER_AMOUNT} ₽.
              </p>
            </div>
            <button
              type="button"
              disabled={ordersLoading}
              onClick={loadOrdersAndReferrals}
              className="px-3 py-2 rounded-xl bg-[#0c0e14] border border-white/15 text-xs text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
              <span>Обновить</span>
            </button>
          </div>

          {ordersNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/30 text-xs text-emerald-200">
              {ordersNotice}
            </div>
          )}
          {ordersError && (
            <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/30 text-xs text-red-200">
              {ordersError}
            </div>
          )}

          {referralTree.length === 0 ? (
            <div className="p-6 rounded-2xl steel-panel text-center text-xs text-[#7e8696]">
              Реферальных привязок пока нет. Как только кто-то зайдёт по реф-ссылке, он появится здесь.
            </div>
          ) : (
            <div className="space-y-3">
              {referralTree.map((parent) => {
                const isExpanded = expandedRefParents[parent.tgId] !== false;
                const isBusyParent = busyRefTgId === parent.tgId;

                return (
                  <div key={parent.tgId} className="p-4 rounded-2xl steel-panel space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Award className="w-4 h-4 text-white shrink-0" />
                          <ReferralParticipant user={parent} onSelect={setSelectedRefTgId} />
                          <span className="font-mono-num text-[11px] text-[#8f98a8]">
                            id:{parent.tgId}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-white/10 border border-white/20 text-[10px] font-bold text-white">
                            LVL {parent.confirmedLevel} (-{parent.confirmedDiscountPercent}%)
                          </span>
                        </div>
                        <div className="text-[11px] text-[#94a3b8]">
                          Привёл: <strong className="text-white">{parent.invitedCount}</strong> ·
                          Зачтённых заказов (≥{MIN_REFERRAL_ORDER_AMOUNT} ₽):{' '}
                          <strong className="text-white">{parent.qualifiedOrdersCount}</strong> ·
                          Оборот рефов:{' '}
                          <strong className="text-white font-mono-num">
                            {formatPrice(parent.totalReferralRevenue)}
                          </strong>
                        </div>
                        {parent.sameDayMultiOrderWarning && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-[10px] text-amber-200">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Один из рефералов оформил 2+ заказа в один день — проверьте историю</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {parent.needsApproval && (
                          <button
                            type="button"
                            disabled={isBusyParent}
                            onClick={() => handleApproveLevelClick(parent.tgId, parent.eligibleLevel)}
                            className="px-3 py-1.5 rounded-xl chrome-btn text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {isBusyParent
                              ? '...'
                              : `Подтвердить LVL ${parent.eligibleLevel} (-${parent.eligibleDiscountPercent}%)`}
                          </button>
                        )}
                        <select
                          aria-label="Уровень пользователя"
                          value={parent.confirmedLevel}
                          disabled={isBusyParent}
                          onChange={(e) =>
                            handleApproveLevelClick(parent.tgId, Number(e.target.value))
                          }
                          className="bg-[#06070a] border border-white/15 text-white text-[11px] px-2.5 py-1.5 rounded-xl outline-none cursor-pointer"
                        >
                          {[0, 1, 2, 3, 4, 5].map((lvl) => (
                            <option key={lvl} value={lvl}>
                              LVL {lvl}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Invited Children & Order Histories */}
                    <div className="pt-2 border-t border-white/10 space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRefParents((prev) => ({
                            ...prev,
                            [parent.tgId]: !isExpanded
                          }))
                        }
                        className="text-[11px] text-[#94a3b8] hover:text-white cursor-pointer"
                      >
                        {isExpanded
                          ? `Скрыть приглашённых (${parent.children.length})`
                          : `Показать приглашённых (${parent.children.length})`}
                      </button>

                      {isExpanded && (
                        <div className="space-y-2">
                          {parent.children.length === 0 ? (
                            <p className="text-[11px] text-[#7e8696]">Приглашённых пока нет.</p>
                          ) : (
                            parent.children.map((child) => {
                              return (
                                <div
                                  key={child.tgId}
                                  className="p-2.5 rounded-xl bg-[#06070a] border border-white/10 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between text-[11px]">
                                    <span className="font-semibold text-white">
                                      <ReferralParticipant user={child} onSelect={setSelectedRefTgId} />{' '}
                                      <span className="text-[#7e8696] font-mono-num">
                                        (id:{child.tgId})
                                      </span>
                                    </span>
                                    <span className="text-[#8f98a8]">
                                      Заказов: {child.orders.length}
                                    </span>
                                  </div>

                                  {child.orders.length === 0 ? (
                                    <p className="text-[10px] text-[#64748b]">Заказов ещё не было</p>
                                  ) : (
                                    <div className="space-y-1 pl-2 border-l border-white/15">
                                      {child.orders.map((ord) => (
                                        <div
                                          key={ord.id}
                                          className="flex flex-wrap items-center justify-between gap-2 text-[10px]"
                                        >
                                          <span className="text-[#cbd5e1] truncate max-w-[70%]">
                                            #{ord.id} ·{' '}
                                            {(ord.items || [])
                                              .map((i) => `${i.name} (${i.variant}) × ${i.quantity}`)
                                              .join(', ')}
                                          </span>
                                          <span className="font-mono-num text-[#94a3b8] shrink-0">
                                            {formatPrice(ord.totalAmount)} ·{' '}
                                            {ord.status === 'completed'
                                              ? ord.referralCounted
                                                ? '✅ в зачёте'
                                                : `ниже ${MIN_REFERRAL_ORDER_AMOUNT} ₽`
                                              : ord.status === 'cancelled'
                                                ? 'отменён'
                                                : 'ожидает'}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'referrals' && selectedRefUser && (
        <ReferralParticipantCard
          user={selectedRefUser}
          inviter={selectedRefInviter}
          children={selectedRefParent?.children ?? []}
          onSelect={setSelectedRefTgId}
          onClose={() => setSelectedRefTgId(null)}
        />
      )}

      {/* SECTION: INFO */}
      {section === 'info' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                haptic.light();
                setInfoError('');
                setConfirmDeleteInfoId(null);
                setEditingInfo({ id: null });
                setInfoTitle('');
                setInfoContent('');
              }}
              className="px-5 py-2.5 rounded-xl chrome-btn text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Добавить раздел</span>
            </button>
          </div>

          {editingInfo && (
            <form
              onSubmit={handleSaveInfoSubmit}
              className="p-4 rounded-2xl steel-panel space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">
                  {editingInfo.id ? 'Редактировать запись' : 'Новая запись'}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingInfo(null)}
                  className="text-[#7e8696] hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <input
                type="text"
                value={infoTitle}
                onChange={(e) => setInfoTitle(e.target.value)}
                placeholder="Заголовок (например: Условия встречи)"
                className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
              />
              <textarea
                rows={4}
                value={infoContent}
                onChange={(e) => setInfoContent(e.target.value)}
                placeholder="Текст раздела..."
                className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none resize-y"
              />

              {infoError && <p className="text-xs text-red-400">{infoError}</p>}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingInfo(null)}
                  className="px-4 py-2 rounded-xl border border-white/12 text-xs text-[#8f98a8] hover:text-white cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={isSavingInfo}
                  className="px-5 py-2 rounded-xl chrome-btn text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingInfo ? 'Сохранение...' : 'Сохранить'}
                </button>
              </div>
            </form>
          )}

          {infoItems.length === 0 ? (
            <div className="p-8 steel-panel rounded-2xl text-center text-xs text-[#7e8696]">
              Информационных разделов пока нет.
            </div>
          ) : (
            <div className="space-y-2.5">
              {infoItems.map((item) => {
                const isConfirming = confirmDeleteInfoId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl steel-panel flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <h4 className="text-xs font-semibold text-white">{item.title}</h4>
                      <p className="text-xs text-[#8f98a8] whitespace-pre-line">{item.content}</p>
                    </div>
                    {isConfirming ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            haptic.medium();
                            setConfirmDeleteInfoId(null);
                            onDeleteInfoItem(item.id);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-red-500/20 border border-red-400/50 text-[11px] font-semibold text-red-200 cursor-pointer"
                        >
                          Да
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteInfoId(null)}
                          className="px-2.5 py-1 rounded-lg bg-[#06070a] border border-white/12 text-[11px] text-[#94a3b8] cursor-pointer"
                        >
                          Нет
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingInfo(item);
                            setInfoTitle(item.title);
                            setInfoContent(item.content);
                            setInfoError('');
                            setConfirmDeleteInfoId(null);
                          }}
                          className="w-8 h-8 rounded-lg bg-[#06070a] border border-white/12 hover:border-white/40 flex items-center justify-center text-[#8f98a8] hover:text-white cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            haptic.light();
                            setConfirmDeleteInfoId(item.id);
                          }}
                          className="w-8 h-8 rounded-lg bg-[#06070a] border border-white/12 hover:border-red-400/50 flex items-center justify-center text-[#8f98a8] hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECTION: SETTINGS & BACKUP */}
      {section === 'settings' && (
        <div className="space-y-4">
          <form
            onSubmit={handleSaveSettingsSubmit}
            className="p-5 rounded-2xl steel-panel space-y-4"
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Контакты и условия встречи
            </h3>

            <div className="space-y-1.5">
              <label className="text-[11px] text-[#8f98a8] block">
                Telegram-менеджер для заказов (без @)
              </label>
              <input
                type="text"
                value={managerUserInput}
                onChange={(e) => setManagerUserInput(e.target.value)}
                placeholder="shaamaannn"
                className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-[#8f98a8] block">
                Примечание о получении и оплате
              </label>
              <textarea
                rows={2}
                value={meetupNoteInput}
                onChange={(e) => setMeetupNoteInput(e.target.value)}
                className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] text-[#8f98a8] block">
                ID Telegram-группы для уведомлений учёта (необязательно)
              </label>
              <input
                type="text"
                value={accountingChatIdInput}
                onChange={(e) => setAccountingChatIdInput(e.target.value)}
                placeholder="-1001234567890"
                className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs font-mono-num px-3.5 py-2.5 rounded-xl outline-none"
              />
              <p className="text-[10px] text-[#7e8696] leading-relaxed">
                Создайте закрытую группу на троих, добавьте туда бота и напишите{' '}
                <code className="text-[#cbd5e1]">/chatid</code> — бот пришлёт готовый ID.
              </p>
            </div>

            {settingsError && <p className="text-xs text-red-400">{settingsError}</p>}

            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl chrome-btn text-xs font-bold cursor-pointer"
              >
                Сохранить настройки
              </button>
              {settingsSaved && (
                <span className="text-xs text-white inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  Сохранено
                </span>
              )}
            </div>
          </form>

          <div className="p-5 rounded-2xl steel-panel space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Резервная копия каталога (JSON)
            </h3>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleExportBackup}
                className="px-4 py-2.5 rounded-xl bg-[#06070a] border border-white/15 hover:border-white/40 text-xs text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Скачать JSON</span>
              </button>

              <label className="px-4 py-2.5 rounded-xl bg-[#06070a] border border-white/15 hover:border-white/40 text-xs text-white flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Загрузить JSON</span>
                <input
                  type="file"
                  accept="application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </label>
            </div>
            {backupNotice && <p className="text-xs text-[#cbd5e1]">{backupNotice}</p>}
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT PRODUCT */}
      {editingProduct &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/85 anim-backdrop-in">
            <div className="fixed inset-0" onClick={() => setEditingProduct(null)} />
            <form
              onSubmit={handleSaveProductSubmit}
              className="relative z-10 w-full max-w-xl bg-[#090b10] border border-white/15 rounded-t-2xl sm:rounded-2xl max-h-[90dvh] flex flex-col overflow-hidden anim-sheet-in"
            >
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#06070a] flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-white">
                {editingProduct.id ? 'Редактировать позицию' : 'Новая позиция'}
              </span>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="w-8 h-8 rounded-xl bg-[#0c0e14] border border-white/12 flex items-center justify-center text-[#8f98a8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto scroll-touch p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Название *</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.name}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="Husky Double Ice — Frosty Palm"
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Бренд</label>
                  <input
                    type="text"
                    value={editingProduct.brand}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, brand: e.target.value }))
                    }
                    placeholder="PODONKI, WAKA, Vaporesso..."
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Категория</label>
                  <select
                    value={editingProduct.category}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, category: e.target.value }))
                    }
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                  >
                    {CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Статус</label>
                  <select
                    value={editingProduct.availability}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, availability: e.target.value }))
                    }
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                  >
                    <option value="in_stock">В наличии</option>
                    <option value="pre_order">Под заказ</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Метка</label>
                  <select
                    value={editingProduct.badge || ''}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, badge: e.target.value }))
                    }
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3 py-2.5 rounded-xl outline-none"
                  >
                    <option value="">Без метки</option>
                    <option value="hit">ХИТ</option>
                    <option value="new">NEW</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Цена (₽, 0 = по запросу)</label>
                  <input
                    type="number"
                    min="0"
                    value={editingProduct.price}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, price: e.target.value }))
                    }
                    placeholder="0 (по запросу)"
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Старая цена (₽)</label>
                  <input
                    type="number"
                    min="0"
                    value={editingProduct.oldPrice}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, oldPrice: e.target.value }))
                    }
                    placeholder="700"
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#8f98a8]">
                  Бонусная цена только для LVL 5 (₽, необязательно)
                </label>
                <input
                  type="number"
                  min="0"
                  value={editingProduct.vipPrice}
                  onChange={(e) =>
                    setEditingProduct((prev) => ({ ...prev, vipPrice: e.target.value }))
                  }
                  placeholder="Напр.: 420 (увидят только пользователи 5 уровня)"
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Закуп (₽, только для админов)</label>
                  <input
                    type="number"
                    min="0"
                    value={editingProduct.costPrice}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, costPrice: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#8f98a8]">Остаток на складе (шт.)</label>
                  <input
                    type="number"
                    min="0"
                    value={editingProduct.stockQty}
                    onChange={(e) =>
                      setEditingProduct((prev) => ({ ...prev, stockQty: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] text-[#8f98a8] block">
                  Варианты / Крепость / Объём
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_VARIANTS.map((v) => {
                    const active = editingProduct.variants.includes(v);
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => handleToggleVariant(v)}
                        className={`px-3 py-1 rounded-lg text-[11px] border cursor-pointer transition-colors ${
                          active
                            ? 'chrome-btn border-white font-semibold'
                            : 'bg-[#06070a] text-[#8f98a8] border-white/12 hover:border-white/35'
                        }`}
                      >
                        {v}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={editingProduct.customVariantsInput}
                  onChange={(e) =>
                    setEditingProduct((prev) => ({ ...prev, customVariantsInput: e.target.value }))
                  }
                  placeholder="Свои варианты / вкусы через запятую (напр.: Клубника-Лёд, Арбуз)"
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                />
              </div>

              {/* Per-variant out-of-stock toggles */}
              {combinedEditorVariants.length > 0 && (
                <div className="space-y-2 p-3 rounded-xl bg-[#06070a] border border-white/10">
                  <label className="text-[11px] text-[#8f98a8] block">
                    Отметить закончившиеся вкусы / варианты (клиенты не смогут выбрать):
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {combinedEditorVariants.map((v) => {
                      const isOut = (editingProduct.unavailableVariants || []).includes(v);
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => handleToggleUnavailableVariant(v)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                            isOut
                              ? 'bg-red-500/15 border-red-400/50 text-red-200 line-through'
                              : 'bg-[#0c0e14] border-white/12 text-[#cbd5e1] hover:border-white/35'
                          }`}
                        >
                          {v}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Device-only Image Upload */}
              <div className="space-y-2">
                <label className="text-[11px] text-[#8f98a8] block">
                  Фотографии с устройства ({editingProduct.images.length}/10)
                </label>
                <label className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#11141c] border border-white/15 hover:border-white/40 text-xs text-white cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isCompressing ? 'Сжатие фото...' : 'Выбрать фото с устройства'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handleUploadImages}
                    className="hidden"
                  />
                </label>

                {editingProduct.images.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto py-1">
                    {editingProduct.images.map((img, idx) => (
                      <div
                        key={idx}
                        className="relative w-16 h-16 rounded-lg bg-[#121620] border border-white/15 overflow-hidden shrink-0"
                      >
                        <img src={img} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          aria-label="Удалить фото"
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-md bg-black/80 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#8f98a8]">Описание</label>
                <textarea
                  rows={3}
                  value={editingProduct.description}
                  onChange={(e) =>
                    setEditingProduct((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Вкус, ощущения, особенности..."
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-[#8f98a8]">
                  Характеристики (по одной на строку)
                </label>
                <textarea
                  rows={3}
                  value={editingProduct.detailsText}
                  onChange={(e) =>
                    setEditingProduct((prev) => ({ ...prev, detailsText: e.target.value }))
                  }
                  placeholder={'Объём: 30 мл\nКрепость: 20 мг Salt\nPG/VG: 50/50'}
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none"
                />
              </div>

              {productError && <p className="text-xs text-red-400">{productError}</p>}
            </div>

            <div className="p-4 border-t border-white/10 bg-[#06070a] safe-pb flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2.5 rounded-xl border border-white/12 text-xs text-[#8f98a8] hover:text-white cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={isSavingProduct || isCompressing}
                className="px-6 py-2.5 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                {isSavingProduct ? 'Сохранение...' : 'Сохранить'}
              </button>
            </div>
          </form>
        </div>,
          document.body
        )}
    </div>
  );
}
