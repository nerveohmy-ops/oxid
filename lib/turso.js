// Turso (libSQL / Serverless SQLite) client & schema helpers for OXID
import crypto from 'node:crypto';
import { createClient } from '@libsql/client/web';
import { SEED_PRODUCTS } from '../src/data/seedProducts.js';
import {
  MIN_REFERRAL_ORDER_AMOUNT,
  computeEligibleLevel,
  getLevelConfig,
  getNextLevelConfig
} from './referrals.js';

const SEED_MARKER_KEY = 'seed_oxid_tg_v1';

export const ALLOWED_CATEGORIES = [
  'liquids',
  'disposables',
  'pods',
  'cartridges',
  'snus'
];

export const DEFAULT_SETTINGS = {
  managerUsername: 'shaamaannn',
  meetupNote: 'Только личная встреча · оплата при получении или через менеджера @shaamaannn',
  accountingChatId: ''
};

export const ALLOWED_ACCOUNTING_TYPES = ['sale', 'purchase', 'expense', 'adjustment'];
export const ALLOWED_PAYMENT_METHODS = ['cash', 'transfer', 'other'];

const MAX_HTTP_URL_LENGTH = 2048;
const MAX_DATA_URL_LENGTH = 2000000;
const RASTER_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i;

let cachedClient = null;
let cachedKey = '';
let schemaPromise = null;

function cleanEnvValue(raw, keyNames = []) {
  let value = (raw || '').trim();
  for (const key of keyNames) {
    if (value.startsWith(`${key}=`)) {
      value = value.slice(key.length + 1).trim();
    }
  }
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

export function getTursoConfig() {
  const url = cleanEnvValue(
    process.env.TURSO_DATABASE_URL || process.env.LIBSQL_DATABASE_URL,
    ['TURSO_DATABASE_URL', 'LIBSQL_DATABASE_URL']
  ).replace(/\/+$/, '');

  let authToken = cleanEnvValue(
    process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN,
    ['TURSO_AUTH_TOKEN', 'LIBSQL_AUTH_TOKEN']
  );
  if (/^Bearer\s+/i.test(authToken)) {
    authToken = authToken.replace(/^Bearer\s+/i, '').trim();
  }
  authToken = authToken.replace(/\s+/g, '');

  return { url, authToken };
}

export function formatTursoError(err) {
  const msg = String(err?.message || '');
  if (err) {
    console.error('Turso database error:', err);
  }
  if (/\b401\b|unauthorized/i.test(msg)) {
    return 'Ошибка авторизации базы данных: проверьте TURSO_AUTH_TOKEN';
  }
  return 'Ошибка подключения к базе данных';
}

export function sanitizeImageUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return '';

  if (trimmed.startsWith('/') || trimmed.startsWith('./')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '';
    if (trimmed.length > MAX_HTTP_URL_LENGTH) return '';
    return trimmed;
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('data:')) {
    if (trimmed.length > MAX_DATA_URL_LENGTH) return '';
    return RASTER_DATA_URL_RE.test(trimmed) ? trimmed : '';
  }

  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:')) {
    return '';
  }

  if (trimmed.length > MAX_HTTP_URL_LENGTH) return '';
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeImagesArray(arr, maxCount = 10) {
  if (!Array.isArray(arr)) return [];
  const parsedMax = Number(maxCount);
  const limit = Number.isFinite(parsedMax) ? Math.max(0, Math.floor(parsedMax)) : 10;
  const out = [];
  for (const item of arr) {
    if (out.length >= limit) break;
    const clean = sanitizeImageUrl(item);
    if (clean) out.push(clean);
  }
  return out;
}

export function isTursoConfigured() {
  const { url, authToken } = getTursoConfig();
  return Boolean(url && authToken);
}

export async function getTursoDb() {
  const { url, authToken } = getTursoConfig();
  if (!url || !authToken) {
    throw new Error('Turso credentials are not configured');
  }

  const key = `${url}::${authToken.slice(0, 8)}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = createClient({ url, authToken });
    cachedKey = key;
    schemaPromise = null;
  }

  if (!schemaPromise) {
    schemaPromise = ensureSchema(cachedClient).catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;

  return cachedClient;
}

async function ensureSchema(db) {
  try {
    const verRes = await db.execute({
      sql: `SELECT value FROM settings WHERE key = 'schema_v7' LIMIT 1`,
      args: []
    });
    if (verRes.rows.length > 0) return;
  } catch {
    // Fresh DB without settings table yet
  }

  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT DEFAULT '',
      category TEXT NOT NULL DEFAULT 'liquids',
      availability TEXT NOT NULL DEFAULT 'in_stock',
      price INTEGER NOT NULL,
      old_price INTEGER,
      vip_price INTEGER,
      variants_json TEXT NOT NULL DEFAULT '["Стандарт"]',
      unavailable_variants_json TEXT NOT NULL DEFAULT '[]',
      badge TEXT NOT NULL DEFAULT '',
      images_json TEXT NOT NULL DEFAULT '[]',
      description TEXT DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '[]',
      cost_price INTEGER NOT NULL DEFAULT 0,
      stock_qty INTEGER NOT NULL DEFAULT 0,
      variant_stock_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS info_items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_id INTEGER DEFAULT 0,
      actor_username TEXT DEFAULT '',
      actor_role TEXT DEFAULT '',
      action TEXT NOT NULL,
      target_id TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS accounting_entries (
      id TEXT PRIMARY KEY,
      entry_type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price INTEGER NOT NULL DEFAULT 0,
      unit_cost INTEGER NOT NULL DEFAULT 0,
      product_id TEXT DEFAULT '',
      product_name TEXT DEFAULT '',
      variant TEXT DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'cash',
      holder TEXT NOT NULL DEFAULT '',
      note TEXT DEFAULT '',
      actor_id INTEGER DEFAULT 0,
      actor_username TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      tg_id INTEGER PRIMARY KEY,
      username TEXT DEFAULT '',
      first_name TEXT DEFAULT '',
      referred_by INTEGER DEFAULT NULL,
      confirmed_level INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      tg_id INTEGER NOT NULL,
      username TEXT DEFAULT '',
      first_name TEXT DEFAULT '',
      referrer_id INTEGER DEFAULT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      subtotal INTEGER NOT NULL DEFAULT 0,
      discount_percent INTEGER NOT NULL DEFAULT 0,
      discount_amount INTEGER NOT NULL DEFAULT 0,
      total_amount INTEGER NOT NULL DEFAULT 0,
      applied_level INTEGER NOT NULL DEFAULT 0,
      comment TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      referral_counted INTEGER NOT NULL DEFAULT 0,
      accounting_recorded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      resolved_at TEXT DEFAULT '',
      resolved_by TEXT DEFAULT ''
    );
  `);

  // Non-destructive column upgrades for existing Turso databases
  const alterStatements = [
    `ALTER TABLE products ADD COLUMN unavailable_variants_json TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE products ADD COLUMN badge TEXT NOT NULL DEFAULT ''`,
    `ALTER TABLE products ADD COLUMN cost_price INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE products ADD COLUMN stock_qty INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE products ADD COLUMN variant_stock_json TEXT NOT NULL DEFAULT '{}'`,
    `ALTER TABLE products ADD COLUMN vip_price INTEGER`
  ];
  await Promise.allSettled(alterStatements.map((sql) => db.execute(sql)));

  await db.execute({
    sql: `INSERT OR IGNORE INTO settings (key, value) VALUES ('main', ?)`,
    args: [JSON.stringify(DEFAULT_SETTINGS)]
  });

  // One-time migration: switch public order manager contact to @shaamaannn
  const managerMigKey = 'mig_manager_shaamaannn_v1';
  const managerMigRes = await db.execute({
    sql: `SELECT value FROM settings WHERE key = ? LIMIT 1`,
    args: [managerMigKey]
  });
  if (managerMigRes.rows.length === 0) {
    await db.execute({
      sql: `INSERT INTO settings (key, value) VALUES ('main', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: [JSON.stringify(DEFAULT_SETTINGS)]
    });
    await db.execute({
      sql: `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`,
      args: [managerMigKey, JSON.stringify({ migratedAt: new Date().toISOString() })]
    });
  }

  await ensureSeededCatalog(db);

  // One-time sync of prices, updated flavors, and sold-out ❌ markers from @oxidvapeshop
  const syncMigKey = 'mig_sync_tg_v2';
  const syncMigRes = await db.execute({
    sql: `SELECT value FROM settings WHERE key = ? LIMIT 1`,
    args: [syncMigKey]
  });
  if (syncMigRes.rows.length === 0) {
    const syncStmts = [
      { sql: `DELETE FROM products WHERE id = 'oxid-tg-11'`, args: [] },
      ...SEED_PRODUCTS.map((p) => buildProductStatement(p, { ignoreConflict: false }))
    ];
    await db.batch(syncStmts, 'write');
    await db.execute({
      sql: `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`,
      args: [syncMigKey, JSON.stringify({ syncedAt: new Date().toISOString() })]
    });
  }

  await db.execute({
    sql: `INSERT OR IGNORE INTO settings (key, value) VALUES ('schema_v7', ?)`,
    args: [new Date().toISOString()]
  });
}

export function makeVersionStamp() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function buildVersionBumpStatement(key, stamp = makeVersionStamp()) {
  return {
    sql: `INSERT INTO settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    args: [key, stamp]
  };
}

export async function bumpCatalogVersion(db) {
  if (!db) return '';
  const stamp = makeVersionStamp();
  await db.batch(
    [
      buildVersionBumpStatement('catalog_version', stamp),
      buildVersionBumpStatement('staff_version', stamp)
    ],
    'write'
  );
  return stamp;
}

export async function bumpStaffVersion(db) {
  if (!db) return '';
  const stamp = makeVersionStamp();
  await db.execute(buildVersionBumpStatement('staff_version', stamp));
  return stamp;
}

export async function ensureSeededCatalog(db, seedProducts = SEED_PRODUCTS) {
  if (!Array.isArray(seedProducts) || seedProducts.length === 0) return false;
  const markerRes = await db.execute({
    sql: `SELECT value FROM settings WHERE key = ? LIMIT 1`,
    args: [SEED_MARKER_KEY]
  });
  if (markerRes.rows.length > 0) return false;

  const stmts = seedProducts.map((p) => buildProductStatement(p, { ignoreConflict: true }));
  if (stmts.length > 0) {
    await db.batch(stmts, 'write');
  }

  await db.execute({
    sql: `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`,
    args: [
      SEED_MARKER_KEY,
      JSON.stringify({ seededCount: seedProducts.length, seededAt: new Date().toISOString() })
    ]
  });
  return true;
}

export async function recordAuditLog(db, { actor, action, targetId = '', details = {} } = {}) {
  if (!db || typeof db.execute !== 'function') return;
  const actorId = Number(actor?.id ?? actor?.user?.id) || 0;
  const actorUsername = String(actor?.username ?? actor?.user?.username ?? '').slice(0, 64);
  const actorRole = String(actor?.role ?? '').slice(0, 32);
  let detailsJson = '{}';
  try {
    detailsJson = JSON.stringify(details ?? {});
  } catch {
    detailsJson = '{}';
  }
  if (detailsJson.length > 4000) {
    detailsJson = JSON.stringify({ truncated: true });
  }

  try {
    await db.execute({
      sql: `INSERT INTO audit_logs (
        id, timestamp, actor_id, actor_username, actor_role, action, target_id, details_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        crypto.randomUUID(),
        new Date().toISOString(),
        actorId,
        actorUsername,
        actorRole,
        String(action || 'unknown').slice(0, 64),
        String(targetId || '').slice(0, 128),
        detailsJson
      ]
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function sanitizeVariantStockMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(raw)) {
    if (count >= 40) break;
    const k = String(rawKey ?? '').trim().slice(0, 60);
    if (!k) continue;
    if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
      const qty = Math.max(0, Math.min(1000000, Math.round(Number(rawVal.qty) || 0)));
      const cost = Math.max(0, Math.min(100000000, Math.round(Number(rawVal.cost) || 0)));
      out[k] = { qty, cost };
      count += 1;
    } else if (Number.isFinite(Number(rawVal))) {
      const qty = Math.max(0, Math.min(1000000, Math.round(Number(rawVal) || 0)));
      out[k] = { qty, cost: 0 };
      count += 1;
    }
  }
  return out;
}

export function sumVariantStockQty(variantStock, fallbackQty = 0) {
  const entries = Object.values(variantStock || {});
  if (entries.length === 0) return Math.max(0, Math.round(Number(fallbackQty) || 0));
  let total = 0;
  for (const item of entries) {
    total += Math.max(0, Math.round(Number(item?.qty) || 0));
  }
  return total;
}

/** Keep catalog unavailableVariants in sync with per-flavor (or single-flavor) warehouse stock */
export function syncUnavailableVariantsWithStock({
  variants = [],
  unavailableVariants = [],
  prevVariantStock = {},
  nextVariantStock = {},
  prevStockQty = 0,
  nextStockQty = 0
} = {}) {
  const cleanVariants = Array.isArray(variants) && variants.length > 0 ? variants : ['Стандарт'];
  const unavailSet = new Set(
    Array.isArray(unavailableVariants)
      ? unavailableVariants.filter((v) => cleanVariants.includes(v))
      : []
  );

  const prevMap = sanitizeVariantStockMap(prevVariantStock);
  const nextMap = sanitizeVariantStockMap(nextVariantStock);
  const hadTrackedStock =
    Math.max(0, Math.round(Number(prevStockQty) || 0)) > 0 ||
    Object.values(prevMap).some((entry) => (Number(entry?.qty) || 0) > 0);
  const hasAnyNextPositive =
    Math.max(0, Math.round(Number(nextStockQty) || 0)) > 0 ||
    Object.values(nextMap).some((entry) => (Number(entry?.qty) || 0) > 0);

  // Do not hide flavors for products that have never entered warehouse stock yet
  if (!hadTrackedStock && !hasAnyNextPositive) {
    return Array.from(unavailSet);
  }

  if (Object.keys(nextMap).length > 0) {
    for (const v of cleanVariants) {
      if (Object.prototype.hasOwnProperty.call(nextMap, v)) {
        if ((nextMap[v]?.qty || 0) <= 0) {
          unavailSet.add(v);
        } else {
          unavailSet.delete(v);
        }
      }
    }
  } else if (cleanVariants.length === 1) {
    const onlyVariant = cleanVariants[0];
    if (Math.max(0, Math.round(Number(nextStockQty) || 0)) <= 0) {
      unavailSet.add(onlyVariant);
    } else {
      unavailSet.delete(onlyVariant);
    }
  }

  return cleanVariants.filter((v) => unavailSet.has(v));
}

export function computeProductStockValue(product) {
  const baseCost = Math.max(0, Math.round(Number(product?.costPrice) || 0));
  const vStock = product?.variantStock;
  const entries = vStock && typeof vStock === 'object' ? Object.values(vStock) : [];
  if (entries.length === 0) {
    const qty = Math.max(0, Math.round(Number(product?.stockQty) || 0));
    return qty * baseCost;
  }
  let value = 0;
  for (const item of entries) {
    const qty = Math.max(0, Math.round(Number(item?.qty) || 0));
    const itemCost = Math.max(0, Math.round(Number(item?.cost) || 0));
    value += qty * (itemCost > 0 ? itemCost : baseCost);
  }
  return value;
}

export function mapProductRow(row, { includeInternal = false, includeVip = false } = {}) {
  const variants = safeJsonParse(row.variants_json, ['Стандарт']);
  const unavailableVariants = safeJsonParse(row.unavailable_variants_json, []);
  const badge = row.badge === 'hit' || row.badge === 'new' ? row.badge : '';
  const price = Number(row.price) || 0;
  const rawVip =
    row.vip_price !== null && row.vip_price !== undefined ? Number(row.vip_price) : null;
  const validVip = rawVip && rawVip > 0 && rawVip < price ? rawVip : null;

  const base = {
    id: row.id,
    name: row.name,
    brand: row.brand || '',
    category: ALLOWED_CATEGORIES.includes(row.category) ? row.category : 'liquids',
    availability: row.availability === 'pre_order' ? 'pre_order' : 'in_stock',
    price,
    oldPrice: row.old_price !== null && row.old_price !== undefined ? Number(row.old_price) : null,
    variants: Array.isArray(variants) && variants.length > 0 ? variants : ['Стандарт'],
    unavailableVariants: Array.isArray(unavailableVariants) ? unavailableVariants : [],
    badge,
    images: sanitizeImagesArray(safeJsonParse(row.images_json, []), 10),
    description: row.description || '',
    details: safeJsonParse(row.details_json, []),
    createdAt: row.created_at
  };
  if (includeVip || includeInternal) {
    base.vipPrice = validVip;
  }
  if (includeInternal) {
    const variantStock = sanitizeVariantStockMap(safeJsonParse(row.variant_stock_json, {}));
    base.costPrice = Math.max(0, Math.round(Number(row.cost_price) || 0));
    base.variantStock = variantStock;
    base.stockQty = sumVariantStockQty(variantStock, row.stock_qty);
  }
  return base;
}

export function mapAccountingProductRow(row) {
  const variants = safeJsonParse(row.variants_json, ['Стандарт']);
  const unavailableVariants = safeJsonParse(row.unavailable_variants_json, []);
  const variantStock = sanitizeVariantStockMap(safeJsonParse(row.variant_stock_json, {}));
  return {
    id: row.id,
    name: row.name,
    brand: row.brand || '',
    category: ALLOWED_CATEGORIES.includes(row.category) ? row.category : 'liquids',
    availability: row.availability === 'pre_order' ? 'pre_order' : 'in_stock',
    price: Number(row.price) || 0,
    variants: Array.isArray(variants) && variants.length > 0 ? variants : ['Стандарт'],
    unavailableVariants: Array.isArray(unavailableVariants) ? unavailableVariants : [],
    costPrice: Math.max(0, Math.round(Number(row.cost_price) || 0)),
    variantStock,
    stockQty: sumVariantStockQty(variantStock, row.stock_qty)
  };
}

export function mapInfoRow(row) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    updatedAt: row.updated_at
  };
}

export async function readSettings(db) {
  const res = await db.execute({
    sql: `SELECT value FROM settings WHERE key = 'main' LIMIT 1`,
    args: []
  });
  const stored = safeJsonParse(res.rows[0]?.value, {});
  const safeStored = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  return {
    managerUsername:
      typeof safeStored.managerUsername === 'string' && safeStored.managerUsername.trim()
        ? safeStored.managerUsername.trim().replace(/^@+/, '')
        : DEFAULT_SETTINGS.managerUsername,
    meetupNote:
      typeof safeStored.meetupNote === 'string' && safeStored.meetupNote.trim()
        ? safeStored.meetupNote.trim()
        : DEFAULT_SETTINGS.meetupNote,
    accountingChatId:
      typeof safeStored.accountingChatId === 'string' ? safeStored.accountingChatId.trim() : ''
  };
}

export function resolveAccountingChatId(settings) {
  const envId = (process.env.ACCOUNTING_CHAT_ID || '').trim();
  if (envId) return envId;
  const dbId = typeof settings?.accountingChatId === 'string' ? settings.accountingChatId.trim() : '';
  return dbId;
}

export function buildProductStatement(p, { ignoreConflict = false } = {}) {
  const price = Math.max(0, Math.round(Number(p.price) || 0));
  const rawOld = p.oldPrice ? Math.round(Number(p.oldPrice)) : null;
  const oldPrice = rawOld && rawOld > price ? rawOld : null;
  const category = ALLOWED_CATEGORIES.includes(p.category) ? p.category : 'liquids';
  const cleanImages = sanitizeImagesArray(p.images, 10);
  const rawVariants = Array.isArray(p.variants) ? p.variants : Array.isArray(p.sizes) ? p.sizes : [];
  const cleanVariants = Array.from(
    new Set(rawVariants.map((s) => String(s ?? '').trim()).filter(Boolean))
  ).slice(0, 30);
  const rawUnavailable = Array.isArray(p.unavailableVariants) ? p.unavailableVariants : [];
  const cleanUnavailable = Array.from(
    new Set(rawUnavailable.map((s) => String(s ?? '').trim()).filter(Boolean))
  ).slice(0, 30);
  const badge = p.badge === 'hit' || p.badge === 'new' ? p.badge : '';
  const cleanDetails = Array.isArray(p.details)
    ? p.details.map((d) => String(d ?? '').trim().slice(0, 200)).filter(Boolean).slice(0, 30)
    : [];

  const costPrice = Math.max(0, Math.round(Number(p.costPrice) || 0));
  const rawVip = p.vipPrice !== undefined && p.vipPrice !== null && p.vipPrice !== '' ? Math.round(Number(p.vipPrice)) : null;
  const vipPrice = rawVip && rawVip > 0 && rawVip < price ? rawVip : null;
  const variantStock = sanitizeVariantStockMap(p.variantStock);
  const stockQty = sumVariantStockQty(variantStock, p.stockQty);

  const insertHead = ignoreConflict
    ? `INSERT OR IGNORE INTO products (
      id, name, brand, category, availability,
      price, old_price, vip_price, variants_json, unavailable_variants_json, badge,
      images_json, description, details_json, cost_price, stock_qty, variant_stock_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    : `INSERT INTO products (
      id, name, brand, category, availability,
      price, old_price, vip_price, variants_json, unavailable_variants_json, badge,
      images_json, description, details_json, cost_price, stock_qty, variant_stock_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      brand = excluded.brand,
      category = excluded.category,
      availability = excluded.availability,
      price = excluded.price,
      old_price = excluded.old_price,
      vip_price = excluded.vip_price,
      variants_json = excluded.variants_json,
      unavailable_variants_json = excluded.unavailable_variants_json,
      badge = excluded.badge,
      images_json = excluded.images_json,
      description = excluded.description,
      details_json = excluded.details_json,
      cost_price = excluded.cost_price,
      stock_qty = excluded.stock_qty,
      variant_stock_json = excluded.variant_stock_json,
      created_at = excluded.created_at`;

  return {
    sql: insertHead,
    args: [
      String(p.id),
      String(p.name || '').trim().slice(0, 160),
      String(p.brand || '').trim().slice(0, 80),
      category,
      p.availability === 'pre_order' ? 'pre_order' : 'in_stock',
      price,
      oldPrice,
      vipPrice,
      JSON.stringify(cleanVariants.length ? cleanVariants : ['Стандарт']),
      JSON.stringify(cleanUnavailable),
      badge,
      JSON.stringify(cleanImages),
      String(p.description || '').trim().slice(0, 4000),
      JSON.stringify(cleanDetails),
      costPrice,
      stockQty,
      JSON.stringify(variantStock),
      p.createdAt || new Date().toISOString()
    ]
  };
}

export function mapAccountingRow(row) {
  return {
    id: row.id,
    entryType: ALLOWED_ACCOUNTING_TYPES.includes(row.entry_type) ? row.entry_type : 'expense',
    amount: Math.round(Number(row.amount) || 0),
    quantity: Math.max(1, Math.round(Number(row.quantity) || 1)),
    unitPrice: Math.max(0, Math.round(Number(row.unit_price) || 0)),
    unitCost: Math.max(0, Math.round(Number(row.unit_cost) || 0)),
    productId: row.product_id || '',
    productName: row.product_name || '',
    variant: row.variant || '',
    paymentMethod: ALLOWED_PAYMENT_METHODS.includes(row.payment_method)
      ? row.payment_method
      : 'cash',
    holder: row.holder || '',
    note: row.note || '',
    actorId: Number(row.actor_id) || 0,
    actorUsername: row.actor_username || '',
    createdAt: row.created_at
  };
}

export function buildAccountingStatement(entry) {
  const entryType = ALLOWED_ACCOUNTING_TYPES.includes(entry.entryType)
    ? entry.entryType
    : 'expense';
  const paymentMethod = ALLOWED_PAYMENT_METHODS.includes(entry.paymentMethod)
    ? entry.paymentMethod
    : 'cash';

  return {
    sql: `INSERT INTO accounting_entries (
      id, entry_type, amount, quantity, unit_price, unit_cost,
      product_id, product_name, variant, payment_method, holder, note,
      actor_id, actor_username, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      String(entry.id),
      entryType,
      Math.round(Number(entry.amount) || 0),
      Math.max(1, Math.round(Number(entry.quantity) || 1)),
      Math.max(0, Math.round(Number(entry.unitPrice) || 0)),
      Math.max(0, Math.round(Number(entry.unitCost) || 0)),
      String(entry.productId || '').trim().slice(0, 120),
      String(entry.productName || '').trim().slice(0, 180),
      String(entry.variant || '').trim().slice(0, 60),
      paymentMethod,
      String(entry.holder || '').trim().slice(0, 80),
      String(entry.note || '').trim().slice(0, 500),
      Number(entry.actorId) || 0,
      String(entry.actorUsername || '').trim().slice(0, 80),
      entry.createdAt || new Date().toISOString()
    ]
  };
}

export function buildInfoStatement(item) {
  return {
    sql: `INSERT INTO info_items (id, title, content, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      content = excluded.content,
      updated_at = excluded.updated_at`,
    args: [
      String(item.id),
      String(item.title || '').trim().slice(0, 160),
      String(item.content || '').trim().slice(0, 8000),
      item.updatedAt || new Date().toISOString()
    ]
  };
}

export async function upsertUserProfile(
  db,
  { tgId, username = '', firstName = '', referredBy = 0 } = {}
) {
  const cleanTgId = Number(tgId);
  if (!Number.isSafeInteger(cleanTgId) || cleanTgId <= 0) return null;

  const cleanUsername = String(username || '').trim().replace(/^@+/, '').slice(0, 64);
  const cleanFirstName = String(firstName || '').trim().slice(0, 80);
  const rawRef = Number(referredBy);
  const cleanRef =
    Number.isSafeInteger(rawRef) && rawRef > 0 && rawRef !== cleanTgId ? rawRef : null;
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO users (tg_id, username, first_name, referred_by, confirmed_level, created_at, updated_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
    ON CONFLICT(tg_id) DO UPDATE SET
      username = CASE WHEN excluded.username != '' THEN excluded.username ELSE users.username END,
      first_name = CASE WHEN excluded.first_name != '' THEN excluded.first_name ELSE users.first_name END,
      referred_by = COALESCE(users.referred_by, excluded.referred_by),
      updated_at = excluded.updated_at`,
    args: [cleanTgId, cleanUsername, cleanFirstName, cleanRef, nowIso, nowIso]
  });

  const res = await db.execute({
    sql: `SELECT * FROM users WHERE tg_id = ? LIMIT 1`,
    args: [cleanTgId]
  });
  return res.rows[0] || null;
}

export function mapOrderRow(row) {
  return {
    id: String(row.id),
    tgId: Number(row.tg_id) || 0,
    username: row.username || '',
    firstName: row.first_name || '',
    referrerId:
      row.referrer_id !== null && row.referrer_id !== undefined ? Number(row.referrer_id) || null : null,
    items: safeJsonParse(row.items_json, []),
    subtotal: Math.round(Number(row.subtotal) || 0),
    discountPercent: Math.max(0, Math.round(Number(row.discount_percent) || 0)),
    discountAmount: Math.max(0, Math.round(Number(row.discount_amount) || 0)),
    totalAmount: Math.max(0, Math.round(Number(row.total_amount) || 0)),
    appliedLevel: Math.max(0, Math.round(Number(row.applied_level) || 0)),
    comment: row.comment || '',
    status: row.status === 'completed' || row.status === 'cancelled' ? row.status : 'pending',
    referralCounted: Number(row.referral_counted) === 1,
    accountingRecorded: Number(row.accounting_recorded) === 1,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at || '',
    resolvedBy: row.resolved_by || ''
  };
}

export async function readViewerProfile(db, tgId) {
  const cleanTgId = Number(tgId);
  if (!Number.isSafeInteger(cleanTgId) || cleanTgId <= 0) return null;

  const [userRes, qualOrdersRes, invitedRes, myOrdersRes] = await Promise.all([
    db.execute({ sql: `SELECT * FROM users WHERE tg_id = ? LIMIT 1`, args: [cleanTgId] }),
    db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM orders WHERE referrer_id = ? AND status = 'completed' AND referral_counted = 1`,
      args: [cleanTgId]
    }),
    db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM users WHERE referred_by = ?`,
      args: [cleanTgId]
    }),
    db.execute({
      sql: `SELECT * FROM orders WHERE tg_id = ? ORDER BY created_at DESC LIMIT 20`,
      args: [cleanTgId]
    })
  ]);

  const userRow = userRes.rows[0];
  const confirmedLevel = Math.max(0, Math.min(5, Math.round(Number(userRow?.confirmed_level) || 0)));
  const qualifiedOrders = Math.max(0, Math.round(Number(qualOrdersRes.rows[0]?.cnt) || 0));
  const totalInvited = Math.max(0, Math.round(Number(invitedRes.rows[0]?.cnt) || 0));
  const levelCfg = getLevelConfig(confirmedLevel);
  const eligibleCfg = computeEligibleLevel(qualifiedOrders);
  const nextCfg = getNextLevelConfig(confirmedLevel);

  return {
    tgId: cleanTgId,
    username: userRow?.username || '',
    firstName: userRow?.first_name || '',
    referredBy:
      userRow?.referred_by !== null && userRow?.referred_by !== undefined
        ? Number(userRow.referred_by) || null
        : null,
    confirmedLevel,
    discountPercent: levelCfg.discountPercent,
    levelTitle: levelCfg.title,
    eligibleLevel: eligibleCfg.level,
    qualifiedOrders,
    totalInvited,
    minOrderAmount: MIN_REFERRAL_ORDER_AMOUNT,
    nextLevel: nextCfg ? nextCfg.level : null,
    nextLevelMinOrders: nextCfg ? nextCfg.minOrders : null,
    nextLevelDiscountPercent: nextCfg ? nextCfg.discountPercent : null,
    myOrders: myOrdersRes.rows.map(mapOrderRow)
  };
}
