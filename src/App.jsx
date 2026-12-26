import { firstAvailableVariant, isAvailable } from '../lib/stock';
import React, { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { Plus, MessageCircle, SearchX, Package, AlertCircle, X, ShoppingBag, Check, ArrowUp } from 'lucide-react';
import { store, reconcileCartWithProducts } from './utils/store';
import { SEED_PRODUCTS } from './data/seedProducts';
import { fetchCatalogBootstrap, sendAdminAction, sendOrderAction } from './utils/api';
import { parseReferralStartParam } from '../lib/referrals';
import {
  tg,
  initTelegramApp,
  getTelegramUser,
  setClosingConfirmation,
  setBackButton,
  openManagerChat,
  haptic
} from './utils/telegram';
import { ROLES, resolveUserRole, canManageCatalog } from './utils/roles';

import Header from './components/Header';
import HeroBanner from './components/HeroBanner';
import SearchBar from './components/SearchBar';
import CategoryFilter from './components/CategoryFilter';
import ProductCard from './components/ProductCard';
import ProductModal from './components/ProductModal';
import CartDrawer from './components/CartDrawer';
import FavoritesView from './components/FavoritesView';
import ProfileView from './components/ProfileView';
import AdminPanel from './components/AdminPanel';
import AccountingView from './components/AccountingView';
import BottomNav from './components/BottomNav';
import Footer from './components/Footer';
import AgeGateModal from './components/AgeGateModal';

const CATALOG_PAGE_SIZE = 24;
const AGE_VERIFIED_KEY = 'oxid_age_verified_v1';
const REF_PARENT_STORAGE_KEY = 'oxid_ref_parent_v1';

function detectIncomingReferralId() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = parseReferralStartParam(params.get('ref') || '');
    if (fromQuery > 0) {
      localStorage.setItem(REF_PARENT_STORAGE_KEY, String(fromQuery));
      return fromQuery;
    }
    const startParam = window.Telegram?.WebApp?.initDataUnsafe?.start_param || '';
    const fromStart = parseReferralStartParam(startParam);
    if (fromStart > 0) {
      localStorage.setItem(REF_PARENT_STORAGE_KEY, String(fromStart));
      return fromStart;
    }
    return parseReferralStartParam(localStorage.getItem(REF_PARENT_STORAGE_KEY) || '');
  } catch {
    return 0;
  }
}

const sameProductSnapshot = (a, b) => {
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    (a.brand || '') === (b.brand || '') &&
    a.category === b.category &&
    (a.availability || 'in_stock') === (b.availability || 'in_stock') &&
    (a.badge || '') === (b.badge || '') &&
    Number(a.price) === Number(b.price) &&
    (a.oldPrice ?? null) === (b.oldPrice ?? null) &&
    Number(a.costPrice || 0) === Number(b.costPrice || 0) &&
    Number(a.stockQty || 0) === Number(b.stockQty || 0) &&
    JSON.stringify(a.variantStock || {}) === JSON.stringify(b.variantStock || {}) &&
    (a.description || '') === (b.description || '') &&
    JSON.stringify(a.variants || []) === JSON.stringify(b.variants || []) &&
    JSON.stringify(a.unavailableVariants || []) === JSON.stringify(b.unavailableVariants || []) &&
    JSON.stringify(a.images || []) === JSON.stringify(b.images || [])
  );
};

export default function App() {
  const [initialCache] = useState(() => store.getCatalogCache());
  const [localSavedProducts, setLocalSavedProducts] = useState(() => store.getProducts());
  const [products, setProducts] = useState(() => {
    if (Array.isArray(initialCache?.products) && initialCache.products.length > 0) {
      return initialCache.products;
    }
    const saved = store.getProducts();
    return saved.length > 0 ? saved : SEED_PRODUCTS;
  });
  const [infoItems, setInfoItems] = useState(() =>
    Array.isArray(initialCache?.infoItems) ? initialCache.infoItems : store.getInfoItems()
  );
  const [settings, setSettings] = useState(() =>
    initialCache?.settings
      ? { ...store.getSettings(), ...initialCache.settings }
      : store.getSettings()
  );
  const [cart, setCart] = useState(() =>
    store
      .getCart()
      .map((item) => {
        if (item?.product?.id) {
          return {
            product: item.product,
            variant: item.variant || item.size || 'Стандарт',
            quantity: Number(item.quantity) || 1
          };
        }
        return null;
      })
      .filter((item) => item && item.product?.id && Number(item.quantity) > 0)
  );
  const [favorites, setFavorites] = useState(() => store.getFavorites());
  const [dbConfigured, setDbConfigured] = useState(false);
  const [bootstrapDone, setBootstrapDone] = useState(false);
  const [dbError, setDbError] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncingLocal, setIsSyncingLocal] = useState(false);
  const [localSyncNotice, setLocalSyncNotice] = useState('');
  const [syncError, setSyncError] = useState('');
  const [cartNotice, setCartNotice] = useState('');

  const [devRoleOverride, setDevRoleOverride] = useState(null);
  const [serverRole, setServerRole] = useState(null);
  const [viewerProfile, setViewerProfile] = useState(null);
  const [adminRequestedSection, setAdminRequestedSection] = useState('');
  const tgUser = getTelegramUser(devRoleOverride);
  const role = resolveUserRole(tgUser, devRoleOverride, serverRole);
  const isAdmin = canManageCatalog(role);
  const managerUsername =
    (settings?.managerUsername || 'shaamaannn').replace(/^@+/, '').trim() || 'shaamaannn';

  const [activeTab, setActiveTab] = useState('catalog');
  const [activeCategory, setActiveCategory] = useState('all');
  const [activeBrand, setActiveBrand] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [sortBy, setSortBy] = useState('newest');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [visibleCount, setVisibleCount] = useState(CATALOG_PAGE_SIZE);

  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartToast, setCartToast] = useState(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [ageVerified, setAgeVerified] = useState(() => {
    try {
      return localStorage.getItem(AGE_VERIFIED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const deepLinkHandledRef = useRef(false);

  useEffect(() => {
    const onScroll = () => {
      const next = window.scrollY > 360;
      setShowScrollTop((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (deepLinkHandledRef.current || products.length === 0) return;
    let targetId = '';
    try {
      const params = new URLSearchParams(window.location.search);
      const qId = params.get('p');
      if (qId) targetId = qId.trim();
    } catch {}
    if (!targetId) {
      const startParam = String(tg?.initDataUnsafe?.start_param || '').trim();
      if (startParam.startsWith('p_')) {
        targetId = startParam.slice(2);
      } else if (startParam) {
        targetId = startParam;
      }
    }
    if (!targetId) {
      deepLinkHandledRef.current = true;
      return;
    }
    const found = products.find((p) => p.id === targetId);
    if (found) {
      deepLinkHandledRef.current = true;
      setSelectedProduct(found);
    } else if (bootstrapDone) {
      deepLinkHandledRef.current = true;
    }
  }, [products, bootstrapDone]);

  const catalogRef = useRef(null);
  const loadMoreRef = useRef(null);
  const lastSyncRef = useRef(0);
  const catalogVersionRef = useRef(
    typeof initialCache?.catalogVersion === 'string' ? initialCache.catalogVersion : ''
  );
  const staffVersionRef = useRef('');
  const syncInFlightRef = useRef(false);
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const [staffSyncTick, setStaffSyncTick] = useState(0);
  const cartToastTimerRef = useRef(null);

  const syncCatalogFromServer = useCallback(
    async (force = false, { silent = false, staffPoll = false } = {}) => {
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 30000) return;
      if (staffPoll && syncInFlightRef.current) return;
      lastSyncRef.current = now;
      syncInFlightRef.current = true;

      if (!silent) setIsRefreshing(true);
      let data;
      try {
        const incomingRefId = detectIncomingReferralId();
        data = await fetchCatalogBootstrap({
          referralId: incomingRefId,
          knownVersion: catalogVersionRef.current,
          knownStaffVersion: staffVersionRef.current,
          staffPoll
        });
      } finally {
        syncInFlightRef.current = false;
        if (!silent) setIsRefreshing(false);
        setBootstrapDone(true);
      }

      if (data?.networkError) {
        if (!silent) {
          setSyncError('Нет соединения с сервером. Проверьте интернет и обновите страницу.');
        }
        return;
      }

      if (data?.settings) setSettings((prev) => ({ ...prev, ...data.settings }));
      if (!data?.configured) return;

      setDbConfigured(true);
      if (data.dbError) {
        if (!silent) {
          setDbError(data.dbError);
          setSyncError(`Ошибка базы данных: ${data.dbError}`);
        }
        return;
      }

      if (data.staffUnchanged) {
        if (typeof data.staffVersion === 'string' && data.staffVersion) {
          staffVersionRef.current = data.staffVersion;
        }
        return;
      }

      setDbError('');
      setServerRole(data.role ?? null);
      if (data.viewerProfile !== undefined) {
        setViewerProfile(data.viewerProfile ?? null);
      }
      if (typeof data.catalogVersion === 'string' && data.catalogVersion) {
        catalogVersionRef.current = data.catalogVersion;
      }
      if (typeof data.staffVersion === 'string' && data.staffVersion) {
        if (staffVersionRef.current && staffVersionRef.current !== data.staffVersion) {
          setStaffSyncTick((t) => t + 1);
        }
        staffVersionRef.current = data.staffVersion;
      }

      if (!data.catalogUnchanged) {
        const serverProducts = data.products || [];
        const serverInfo = data.infoItems || [];
        const serverSettings = data.settings || settings;
        setProducts(serverProducts);
        setSelectedProduct((prev) => prev && (serverProducts.find((p) => p.id === prev.id) || null));
        setInfoItems(serverInfo);
        if (data.settings) setSettings(data.settings);
        store.saveCatalogCache({
          catalogVersion: catalogVersionRef.current,
          products: serverProducts,
          infoItems: serverInfo,
          settings: serverSettings
        });

        setCart((prevCart) => {
          if (prevCart.length === 0) return prevCart;
          const { nextCart, removedNames, priceUpdated } = reconcileCartWithProducts(
            prevCart,
            serverProducts
          );
          if (removedNames.length > 0) {
            setCartNotice(`Убраны из корзины (нет в наличии): ${removedNames.join(', ')}`);
          } else if (priceUpdated) {
            setCartNotice('Цены в корзине обновлены по актуальному каталогу.');
          }
          return nextCart;
        });
      }
    },
    []
  );

  useEffect(() => {
    initTelegramApp();
    syncCatalogFromServer(true);

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        if (
          isAdminRef.current &&
          (activeTabRef.current === 'admin' || activeTabRef.current === 'accounting')
        ) {
          syncCatalogFromServer(true, { silent: true, staffPoll: true });
        } else {
          syncCatalogFromServer(false, { silent: true });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
      if (cartToastTimerRef.current) clearTimeout(cartToastTimerRef.current);
    };
  }, [syncCatalogFromServer]);

  // Real-time-like silent 4s smart polling while on Admin or Accounting tab
  useEffect(() => {
    if ((activeTab !== 'admin' && activeTab !== 'accounting') || !isAdmin || !dbConfigured) {
      return undefined;
    }
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncCatalogFromServer(true, { silent: true, staffPoll: true });
      }
    }, 4000);
    return () => clearInterval(intervalId);
  }, [activeTab, isAdmin, dbConfigured, syncCatalogFromServer]);

  useEffect(() => {
    if ((activeTab === 'admin' || activeTab === 'accounting') && role !== ROLES.ADMIN) {
      setActiveTab('catalog');
    }
  }, [activeTab, role]);

  useEffect(() => {
    if (
      bootstrapDone &&
      !dbConfigured &&
      (localStorage.getItem('oxid_products_v1') !== null || products !== SEED_PRODUCTS)
    ) {
      store.saveProducts(products);
      setLocalSavedProducts(products);
    }
  }, [products, dbConfigured, bootstrapDone]);

  useEffect(() => {
    if (bootstrapDone && !dbConfigured) store.saveInfoItems(infoItems);
  }, [infoItems, dbConfigured, bootstrapDone]);

  useEffect(() => {
    if (bootstrapDone && !dbConfigured) store.saveSettings(settings);
  }, [settings, dbConfigured, bootstrapDone]);

  useEffect(() => {
    store.saveCart(cart);
  }, [cart]);

  useEffect(() => {
    store.saveFavorites(favorites);
  }, [favorites]);

  useEffect(() => {
    setClosingConfirmation(cart.length > 0);
  }, [cart.length]);

  const handleGoHome = useCallback(() => {
    setCartOpen(false);
    setSelectedProduct(null);
    setSearchOpen(false);
    setActiveTab('catalog');
    window.scrollTo(0, 0);
  }, []);

  const handleNativeBack = useCallback(() => {
    if (cartOpen) {
      setCartOpen(false);
      return;
    }
    if (selectedProduct) {
      setSelectedProduct(null);
      return;
    }
    if (searchOpen) {
      setSearchOpen(false);
      return;
    }
    if (activeTab !== 'catalog') {
      setActiveTab('catalog');
      window.scrollTo(0, 0);
    }
  }, [cartOpen, selectedProduct, searchOpen, activeTab]);

  useEffect(() => {
    const shouldShowBack =
      cartOpen || Boolean(selectedProduct) || searchOpen || activeTab !== 'catalog';
    setBackButton(shouldShowBack, handleNativeBack);
    return () => {
      setBackButton(false, handleNativeBack);
    };
  }, [cartOpen, selectedProduct, searchOpen, activeTab, handleNativeBack]);

  useEffect(() => {
    const isLocked = Boolean(selectedProduct || cartOpen);
    document.documentElement.classList.toggle('modal-scroll-lock', isLocked);
    return () => {
      document.documentElement.classList.remove('modal-scroll-lock');
    };
  }, [selectedProduct, cartOpen]);

  const brands = useMemo(() => {
    const set = new Set();
    for (const p of products) {
      const b = String(p?.brand || '').trim();
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [products]);

  const categoryCounts = useMemo(() => {
    const counts = {};
    for (const p of products) {
      const cat = p?.category || 'liquids';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [products]);

  useEffect(() => {
    if (activeBrand !== 'all' && !brands.includes(activeBrand)) {
      setActiveBrand('all');
    }
  }, [brands, activeBrand]);

  const filteredProducts = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase();
    const min = minPrice !== '' ? Number(minPrice) : null;
    const max = maxPrice !== '' ? Number(maxPrice) : null;

    const list = products.filter((p) => {
      if (activeCategory !== 'all' && p.category !== activeCategory) return false;
      if (activeBrand !== 'all' && String(p.brand || '').trim() !== activeBrand) return false;
      if (availabilityFilter === 'in_stock' && !firstAvailableVariant(p)) return false;
      if (availabilityFilter !== 'all' && p.availability !== availabilityFilter) return false;

      if (query) {
        const variantsStr = Array.isArray(p.variants) ? p.variants.join(' ') : '';
        const hay = `${p.name || ''} ${p.brand || ''} ${p.description || ''} ${variantsStr}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }

      if (min !== null && !Number.isNaN(min) && Number(p.price) < min) return false;
      if (max !== null && !Number.isNaN(max) && Number(p.price) > max) return false;

      return true;
    });

    const sorted = [...list];
    if (sortBy === 'price-asc') {
      sorted.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortBy === 'price-desc') {
      sorted.sort((a, b) => Number(b.price) - Number(a.price));
    } else {
      sorted.sort((a, b) => {
        const da = Date.parse(a.createdAt || '');
        const db = Date.parse(b.createdAt || '');
        return (Number.isFinite(db) ? db : 0) - (Number.isFinite(da) ? da : 0);
      });
    }

    return sorted;
  }, [products, activeCategory, activeBrand, availabilityFilter, deferredSearchQuery, sortBy, minPrice, maxPrice]);

  const hasActiveFilters =
    activeCategory !== 'all' ||
    activeBrand !== 'all' ||
    availabilityFilter !== 'all' ||
    Boolean(searchQuery.trim()) ||
    minPrice !== '' ||
    maxPrice !== '';

  const handleResetFilters = () => {
    setActiveCategory('all');
    setActiveBrand('all');
    setAvailabilityFilter('all');
    setSearchQuery('');
    setSortBy('newest');
    setMinPrice('');
    setMaxPrice('');
  };

  const scrollToCatalog = () => {
    if (activeTab !== 'catalog') {
      setActiveTab('catalog');
    }
    setTimeout(() => {
      catalogRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const handleAddToCart = useCallback((product, variant, quantity = 1) => {
    const chosenVariant = variant || product.variants?.[0] || 'Стандарт';
    if (!isAvailable(product, chosenVariant)) return;
    const addQty = Math.max(1, Math.min(99, Number(quantity) || 1));
    setCart((prev) => {
      const existingIndex = prev.findIndex(
        (item) => item.product.id === product.id && item.variant === chosenVariant
      );
      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          product,
          quantity: Math.min(99, updated[existingIndex].quantity + addQty)
        };
        return updated;
      }
      return [...prev, { product, variant: chosenVariant, quantity: addQty }];
    });

    setCartToast({ name: product.name, variant: chosenVariant });
    if (cartToastTimerRef.current) clearTimeout(cartToastTimerRef.current);
    cartToastTimerRef.current = setTimeout(() => setCartToast(null), 3200);
  }, []);

  const handleQuickAddCard = useCallback(
    (product, variant) => handleAddToCart(product, variant, 1),
    [handleAddToCart]
  );

  const handleUpdateCartQuantity = (productId, variant, newQuantity) => {
    if (newQuantity <= 0) {
      handleRemoveCartItem(productId, variant);
      return;
    }
    const clamped = Math.min(99, Math.max(1, Math.floor(Number(newQuantity) || 1)));
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId && item.variant === variant
          ? { ...item, quantity: clamped }
          : item
      )
    );
  };

  const handleRemoveCartItem = (productId, variant) => {
    setCart((prev) =>
      prev.filter((item) => !(item.product.id === productId && item.variant === variant))
    );
  };

  const handleToggleFavorite = useCallback((productId) => {
    setFavorites((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  }, []);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  useEffect(() => {
    setVisibleCount(CATALOG_PAGE_SIZE);
  }, [activeCategory, activeBrand, availabilityFilter, searchQuery, sortBy, minPrice, maxPrice]);

  const confirmedLevel = Number(viewerProfile?.confirmedLevel) || 0;

  const handleCreateOrder = useCallback(
    async (cartItems, comment = '') => {
      if (!tg?.initData) throw new Error('Для оформления откройте магазин в Telegram.');
      if (!dbConfigured) throw new Error('Не удалось проверить наличие. Обновите каталог.');
      const res = await sendOrderAction('create_order', {
        items: cartItems.map((i) => ({
          productId: i.product.id,
          variant: i.variant,
          quantity: i.quantity
        })),
        comment,
        referralId: detectIncomingReferralId() || ''
      });
      if (res?.viewerProfile) {
        setViewerProfile(res.viewerProfile);
      }
      return res;
    },
    [dbConfigured]
  );

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );

  useEffect(() => {
    if (activeTab !== 'catalog' || visibleCount >= filteredProducts.length) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver !== 'function') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(filteredProducts.length, prev + CATALOG_PAGE_SIZE)
          );
        }
      },
      { rootMargin: '700px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeTab, visibleCount, filteredProducts.length]);

  const runAdminMutation = async (action, payload, applyLocal) => {
    if (!dbConfigured) {
      applyLocal();
      return { ok: true };
    }

    try {
      setSyncError('');
      await sendAdminAction(action, payload);
      applyLocal();
      catalogVersionRef.current = '';
      staffVersionRef.current = '';
      syncCatalogFromServer(true, { silent: true });
      return { ok: true };
    } catch (err) {
      haptic.error();
      const message = err.message || 'Ошибка синхронизации с базой данных';
      setSyncError(message);
      return { ok: false, error: message };
    }
  };

  const seedById = useMemo(() => new Map(SEED_PRODUCTS.map((p) => [p.id, p])), []);

  const localUnsyncedProducts = useMemo(() => {
    if (!dbConfigured || dbError || !Array.isArray(localSavedProducts) || localSavedProducts.length === 0) {
      return [];
    }
    const serverById = new Map(products.map((p) => [p.id, p]));
    return localSavedProducts.filter((lp) => {
      if (!lp?.id || !lp?.name) return false;
      const serverMatch = serverById.get(lp.id);
      if (serverMatch && sameProductSnapshot(lp, serverMatch)) return false;
      const seedMatch = seedById.get(lp.id);
      if (seedMatch && sameProductSnapshot(lp, seedMatch)) return false;
      return true;
    });
  }, [dbConfigured, dbError, localSavedProducts, products, seedById]);

  useEffect(() => {
    if (
      dbConfigured &&
      !dbError &&
      !isSyncingLocal &&
      Array.isArray(localSavedProducts) &&
      localSavedProducts.length > 0 &&
      localUnsyncedProducts.length === 0
    ) {
      store.clearProducts();
      setLocalSavedProducts([]);
    }
  }, [dbConfigured, dbError, isSyncingLocal, localSavedProducts, localUnsyncedProducts.length]);

  const handleSyncLocalToTurso = async () => {
    if (!dbConfigured || isSyncingLocal || localUnsyncedProducts.length === 0) return;
    setIsSyncingLocal(true);
    setSyncError('');
    setLocalSyncNotice('');
    try {
      const BATCH_SIZE = 10;
      let totalSynced = 0;
      let totalSkipped = 0;
      const queue = [...localUnsyncedProducts];

      for (let i = 0; i < queue.length; i += BATCH_SIZE) {
        const chunk = queue.slice(i, i + BATCH_SIZE);
        setLocalSyncNotice(`Перенос ${Math.min(i + chunk.length, queue.length)} из ${queue.length}...`);
        const res = await sendAdminAction('sync_products', { products: chunk });
        totalSynced += Number(res?.syncedCount) || chunk.length;
        totalSkipped += Number(res?.skippedCount) || 0;
      }

      store.clearProducts();
      setLocalSavedProducts([]);
      await syncCatalogFromServer(true);
      haptic.success();
      setLocalSyncNotice(
        totalSkipped > 0
          ? `Перенесено: ${totalSynced} шт. (пропущено: ${totalSkipped})`
          : `Перенесено в базу: ${totalSynced} шт.`
      );
    } catch (err) {
      haptic.error();
      const message = err.message || 'Не удалось перенести локальные товары';
      setSyncError(message);
      setLocalSyncNotice(`Ошибка: ${message}`);
    } finally {
      setIsSyncingLocal(false);
    }
  };

  const handleSaveProduct = (savedProduct) =>
    runAdminMutation('save_product', savedProduct, () => {
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === savedProduct.id);
        if (exists) {
          return prev.map((p) => (p.id === savedProduct.id ? savedProduct : p));
        }
        return [savedProduct, ...prev];
      });
      setCart((prev) =>
        prev.map((item) =>
          item.product.id === savedProduct.id ? { ...item, product: savedProduct } : item
        )
      );
    });

  const handleDeleteProduct = (productId) =>
    runAdminMutation('delete_product', { productId }, () => {
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      setFavorites((prev) => prev.filter((id) => id !== productId));
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
    });

  const handleSaveInfoItem = (item) =>
    runAdminMutation('save_info', item, () => {
      setInfoItems((prev) => {
        const exists = prev.some((i) => i.id === item.id);
        if (exists) {
          return prev.map((i) => (i.id === item.id ? item : i));
        }
        return [item, ...prev];
      });
    });

  const handleDeleteInfoItem = (itemId) =>
    runAdminMutation('delete_info', { itemId }, () => {
      setInfoItems((prev) => prev.filter((i) => i.id !== itemId));
    });

  const handleSaveSettings = (nextSettings) =>
    runAdminMutation('save_settings', nextSettings, () => {
      setSettings(nextSettings);
    });

  const handleImportBackup = (backup) =>
    runAdminMutation('import_backup', backup, () => {
      if (Array.isArray(backup.products)) setProducts(backup.products);
      if (Array.isArray(backup.infoItems)) setInfoItems(backup.infoItems);
      if (backup.settings && typeof backup.settings === 'object') {
        setSettings((prev) => ({ ...prev, ...backup.settings }));
      }
    });

  const handleImportChannel = async () => {
    if (!dbConfigured) {
      return { ok: false, error: 'База Turso не подключена' };
    }
    try {
      setSyncError('');
      const res = await sendAdminAction('import_channel', {});
      if (Array.isArray(res?.products)) {
        setProducts(res.products);
      } else {
        await syncCatalogFromServer(true);
      }
      return res;
    } catch (err) {
      const message = err.message || 'Ошибка импорта из канала';
      setSyncError(message);
      return { ok: false, error: message };
    }
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen text-[#f8fafc] flex flex-col font-montserrat selection:bg-white selection:text-black">
      <Header
        cartCount={cartCount}
        favoritesCount={favorites.length}
        onOpenCart={() => {
          setCartToast(null);
          setCartOpen(true);
        }}
        onOpenFavorites={() => {
          setSearchOpen(false);
          setActiveTab('favorites');
          window.scrollTo(0, 0);
        }}
        onToggleSearch={() => {
          if (activeTab !== 'catalog') {
            setActiveTab('catalog');
          }
          setSearchOpen((prev) => !prev);
        }}
        searchOpen={searchOpen}
        onGoHome={handleGoHome}
      />

      <SearchBar
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        availabilityFilter={availabilityFilter}
        onAvailabilityChange={setAvailabilityFilter}
        activeCategory={activeCategory}
        onSelectCategory={setActiveCategory}
        brands={brands}
        activeBrand={activeBrand}
        onSelectBrand={setActiveBrand}
        sortBy={sortBy}
        onSortChange={setSortBy}
        minPrice={minPrice}
        onMinPriceChange={setMinPrice}
        maxPrice={maxPrice}
        onMaxPriceChange={setMaxPrice}
        onResetFilters={handleResetFilters}
        totalResults={filteredProducts.length}
        onApplyAndScroll={scrollToCatalog}
      />

      <main className="flex-1 pb-24">
        {syncError && (
          <div className="max-w-4xl mx-auto px-3 sm:px-4 pt-4">
            <div className="p-3 rounded-xl border border-white/25 bg-[#12151d] text-white text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{syncError}</span>
              </div>
              <button
                type="button"
                onClick={() => setSyncError('')}
                className="text-[#8f98a8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'catalog' && (
          <div key="catalog" className="anim-tab-in">
            <HeroBanner
              onOpenSearch={() => setSearchOpen(true)}
              totalProducts={products.length}
              searchQuery={searchQuery}
            />

            <div ref={catalogRef}>
              <CategoryFilter
                activeCategory={activeCategory}
                onSelectCategory={setActiveCategory}
                availabilityFilter={availabilityFilter}
                onAvailabilityChange={setAvailabilityFilter}
                sortBy={sortBy}
                onSortChange={setSortBy}
                brands={brands}
                activeBrand={activeBrand}
                onSelectBrand={setActiveBrand}
                categoryCounts={categoryCounts}
                totalProducts={products.length}
              />
            </div>

            <section className="max-w-6xl mx-auto px-3 sm:px-4 py-4">
              {products.length === 0 ? (
                <div className="max-w-md mx-auto my-2 p-5 sm:p-7 steel-panel rounded-2xl text-center space-y-3.5">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-[#06070a] border border-white/15 flex items-center justify-center">
                    <Package className="w-5 h-5 text-white" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-sm font-oxid font-bold uppercase tracking-wider chrome-text">
                      Каталог OXID
                    </h2>
                    <p className="text-xs text-[#8f98a8] leading-relaxed">
                      Каталог обновляется. Уточнить актуальное наличие и договориться о встрече можно у менеджера.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.medium();
                          setActiveTab('admin');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-xl chrome-btn text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Добавить товар</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        haptic.medium();
                        openManagerChat(managerUsername);
                      }}
                      className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isAdmin
                          ? 'bg-[#06070a] border border-white/15 text-white hover:border-white/40'
                          : 'chrome-btn font-bold'
                      }`}
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Написать @{managerUsername}</span>
                    </button>
                  </div>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="py-16 text-center space-y-4 max-w-xs mx-auto">
                  <SearchX className="w-8 h-8 text-[#4b5563] mx-auto" />
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-white uppercase tracking-wider">
                      Ничего не найдено
                    </h3>
                    <p className="text-xs text-[#7e8696]">
                      Попробуйте изменить запрос или сбросить фильтры поиска.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.light();
                      handleResetFilters();
                    }}
                    className="px-5 py-2.5 rounded-xl chrome-btn text-xs font-bold transition-all cursor-pointer"
                  >
                    Сбросить фильтры
                  </button>
                </div>
              ) : (
                <>
                  {hasActiveFilters && (
                    <div className="mb-3 px-3 py-2 rounded-xl bg-[#0a0c11] border border-white/10 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#8f98a8]">
                        Найдено: <span className="font-mono-num font-bold text-white">{filteredProducts.length}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          haptic.light();
                          handleResetFilters();
                        }}
                        className="text-white hover:text-[#cbd5e1] font-medium cursor-pointer"
                      >
                        Сбросить фильтры
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                    {visibleProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        onSelectProduct={setSelectedProduct}
                        isFavorite={favoriteSet.has(product.id)}
                        onToggleFavorite={handleToggleFavorite}
                        onQuickAddToCart={handleQuickAddCard}
                        confirmedLevel={confirmedLevel}
                      />
                    ))}
                  </div>

                  {visibleCount < filteredProducts.length && (
                    <div ref={loadMoreRef} className="pt-6 pb-2 flex justify-center">
                      <button
                        type="button"
                        onClick={() =>
                          setVisibleCount((prev) =>
                            Math.min(filteredProducts.length, prev + CATALOG_PAGE_SIZE)
                          )
                        }
                        className="px-6 py-2.5 rounded-xl bg-[#0c0e14] border border-white/15 hover:border-white/40 text-xs text-[#cbd5e1] hover:text-white transition-colors cursor-pointer"
                      >
                        Показать ещё ({filteredProducts.length - visibleCount})
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === 'favorites' && (
          <div key="favorites" className="anim-tab-in">
            <FavoritesView
              favoriteIds={favorites}
              products={products}
              onSelectProduct={setSelectedProduct}
              onToggleFavorite={handleToggleFavorite}
              onAddToCart={handleAddToCart}
              onGoToCatalog={() => setActiveTab('catalog')}
            />
          </div>
        )}

        {activeTab === 'profile' && (
          <div key="profile" className="anim-tab-in">
            <ProfileView
              role={role}
              infoItems={infoItems}
              settings={settings}
              viewerProfile={viewerProfile}
              devRoleOverride={devRoleOverride}
              onChangeDevRole={setDevRoleOverride}
              onOpenAdminPanel={() => {
                syncCatalogFromServer(false);
                setActiveTab('admin');
                window.scrollTo(0, 0);
              }}
            />
          </div>
        )}

        {activeTab === 'accounting' && isAdmin && (
          <div key="accounting" className="anim-tab-in">
            <AccountingView
              products={products}
              dbConfigured={dbConfigured}
              syncTick={staffSyncTick}
              onSaveProduct={handleSaveProduct}
              onProductsUpdated={(lightProducts) => {
                const byId = new Map(lightProducts.map((lp) => [lp.id, lp]));
                setProducts((prev) => {
                  let changed = false;
                  const next = prev.map((p) => {
                    const patch = byId.get(p.id);
                    if (!patch) return p;
                    const updated = {
                      ...p,
                      price: patch.price ?? p.price,
                      variants: patch.variants ?? p.variants,
                      unavailableVariants: patch.unavailableVariants ?? p.unavailableVariants,
                      costPrice: patch.costPrice,
                      stockQty: patch.stockQty,
                      variantStock: patch.variantStock ?? p.variantStock
                    };
                    if (sameProductSnapshot(p, updated)) return p;
                    changed = true;
                    return updated;
                  });
                  if (!changed) return prev;
                  store.saveCatalogCache({
                    catalogVersion: catalogVersionRef.current,
                    products: next,
                    infoItems,
                    settings
                  });
                  return next;
                });
              }}
              onGoToAdminSettings={() => {
                setAdminRequestedSection('settings');
                setActiveTab('admin');
                window.scrollTo(0, 0);
              }}
            />
          </div>
        )}

        {activeTab === 'admin' && isAdmin && (
          <div key="admin" className="anim-tab-in">
            <AdminPanel
            products={products}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onImportChannel={handleImportChannel}
            infoItems={infoItems}
            onSaveInfoItem={handleSaveInfoItem}
            onDeleteInfoItem={handleDeleteInfoItem}
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onImportBackup={handleImportBackup}
            dbConfigured={dbConfigured}
            dbError={dbError}
            isRefreshing={isRefreshing}
            onRefreshCatalog={() => syncCatalogFromServer(true)}
            localUnsyncedCount={localUnsyncedProducts.length}
            isSyncingLocal={isSyncingLocal}
            localSyncNotice={localSyncNotice}
            onDismissLocalSyncNotice={() => setLocalSyncNotice('')}
            onSyncLocalToTurso={handleSyncLocalToTurso}
            onOpenProduct={setSelectedProduct}
            requestedSection={adminRequestedSection}
            syncTick={staffSyncTick}
            />
          </div>
        )}
      </main>

      {showScrollTop && !cartToast && !selectedProduct && !cartOpen && (
        <button
          type="button"
          onClick={() => {
            haptic.light();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          aria-label="Подняться вверх"
          className="fixed bottom-24 right-4 z-30 w-10 h-10 rounded-xl bg-[#0c0e14]/95 border border-white/20 hover:border-white text-white shadow-xl flex items-center justify-center transition-colors cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}

      <Footer onGoHome={handleGoHome} managerUsername={managerUsername} />

      <BottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setSearchOpen(false);
          if (tab === 'cart') {
            setCartToast(null);
            setCartOpen(true);
            return;
          }
          if (tab === 'admin' || tab === 'profile') {
            if (tab === 'admin') setAdminRequestedSection('');
            syncCatalogFromServer(false);
          }
          setActiveTab(tab);
          window.scrollTo(0, 0);
        }}
        cartCount={cartCount}
        favoritesCount={favorites.length}
        role={role}
      />

      {/* Quick Cart Toast */}
      {cartToast && !cartOpen && (
        <div className="fixed bottom-22 sm:bottom-24 left-3 right-3 z-40 max-w-md mx-auto pointer-events-auto anim-toast-in">
          <div className="px-3.5 py-2.5 rounded-xl bg-[#0e1118]/95 border border-white/20 shadow-2xl flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-lg chrome-btn flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5" />
              </div>
              <span className="text-white truncate">
                Добавлено: <span className="font-medium">{cartToast.name}</span>{' '}
                <span className="text-[#8f98a8]">({cartToast.variant})</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                haptic.light();
                setCartToast(null);
                setCartOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg chrome-btn text-[11px] font-bold uppercase tracking-wider shrink-0 inline-flex items-center gap-1 cursor-pointer"
            >
              <ShoppingBag className="w-3 h-3" />
              <span>Корзина</span>
            </button>
          </div>
        </div>
      )}

      {selectedProduct && (
        <ProductModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={handleAddToCart}
          isFavorite={favorites.includes(selectedProduct.id)}
          onToggleFavorite={handleToggleFavorite}
          managerUsername={managerUsername}
          confirmedLevel={confirmedLevel}
        />
      )}

      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cart}
        cartNotice={cartNotice}
        onDismissCartNotice={() => setCartNotice('')}
        settings={settings}
        confirmedLevel={confirmedLevel}
        onCreateOrder={handleCreateOrder}
        onRefresh={() => syncCatalogFromServer(true, { silent: true })}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={() => setCart([])}
      />

      {!ageVerified && (
        <AgeGateModal
          onConfirm={() => {
            try {
              localStorage.setItem(AGE_VERIFIED_KEY, '1');
            } catch {}
            setAgeVerified(true);
          }}
        />
      )}
    </div>
  );
}
