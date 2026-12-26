import { isAvailable } from '../../lib/stock.js';
// Persistent client store helpers & image compression for OXID

const STORAGE_KEYS = {
  PRODUCTS: 'oxid_products_v1',
  INFO_ITEMS: 'oxid_info_items_v1',
  SETTINGS: 'oxid_settings_v2',
  CART: 'oxid_cart_v1',
  FAVORITES: 'oxid_favorites_v1',
  CATALOG_CACHE: 'oxid_catalog_cache_v1'
};

export const DEFAULT_SETTINGS = {
  managerUsername: 'shaamaannn',
  meetupNote: 'Только личная встреча · оплата при получении или через менеджера @shaamaannn',
  accountingChatId: ''
};

export const loadJson = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

export const saveJson = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.warn(`Storage save failed for ${key}:`, err);
    return false;
  }
};

export const store = {
  getProducts: () => loadJson(STORAGE_KEYS.PRODUCTS, []),
  saveProducts: (list) => saveJson(STORAGE_KEYS.PRODUCTS, list),
  clearProducts: () => {
    try {
      localStorage.removeItem(STORAGE_KEYS.PRODUCTS);
    } catch {}
  },

  getInfoItems: () => loadJson(STORAGE_KEYS.INFO_ITEMS, []),
  saveInfoItems: (list) => saveJson(STORAGE_KEYS.INFO_ITEMS, list),

  getSettings: () => ({ ...DEFAULT_SETTINGS, ...loadJson(STORAGE_KEYS.SETTINGS, {}) }),
  saveSettings: (settings) => saveJson(STORAGE_KEYS.SETTINGS, settings),

  getCart: () => loadJson(STORAGE_KEYS.CART, []),
  saveCart: (cart) => saveJson(STORAGE_KEYS.CART, cart),

  getFavorites: () => loadJson(STORAGE_KEYS.FAVORITES, []),
  saveFavorites: (favs) => saveJson(STORAGE_KEYS.FAVORITES, favs),

  getCatalogCache: () => loadJson(STORAGE_KEYS.CATALOG_CACHE, null),
  saveCatalogCache: (cache) => {
    try {
      return saveJson(STORAGE_KEYS.CATALOG_CACHE, cache);
    } catch {
      return false;
    }
  }
};

export const formatPrice = (val) => {
  const num = Number(val) || 0;
  if (num <= 0) return 'По запросу';
  return new Intl.NumberFormat('ru-RU').format(num) + ' ₽';
};

export const reconcileCartWithProducts = (cartItems, serverProducts) => {
  if (!Array.isArray(cartItems) || !Array.isArray(serverProducts)) {
    return { nextCart: Array.isArray(cartItems) ? cartItems : [], removedNames: [], priceUpdated: false };
  }
  const byId = new Map(serverProducts.map((p) => [p.id, p]));
  const nextCart = [];
  const removedNames = [];
  let priceUpdated = false;

  for (const item of cartItems) {
    const id = item?.product?.id;
    if (!id) continue;
    const fresh = byId.get(id);
    if (!isAvailable(fresh, item.variant)) {
      if (item.product?.name) removedNames.push(item.product.name);
      continue;
    }
    if (Number(fresh.price) !== Number(item.product?.price)) {
      priceUpdated = true;
    }
    nextCart.push({
      ...item,
      product: fresh
    });
  }

  return { nextCart, removedNames, priceUpdated };
};

// Compresses uploaded photos cleanly so localStorage / Turso payloads stay fast
export const compressImageFile = (file, maxDimension = 900, quality = 0.78) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};
