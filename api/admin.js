// Authenticated Admin mutation endpoint: POST /api/admin (for OXID)
import { authenticateRequest, getAdminInitDataMaxAgeSec, ROLES } from '../lib/auth.js';
import { getClientIpHash, checkRateLimit } from '../lib/rateLimit.js';
import {
  ALLOWED_CATEGORIES,
  DEFAULT_SETTINGS,
  isTursoConfigured,
  getTursoDb,
  formatTursoError,
  sanitizeImagesArray,
  mapProductRow,
  buildProductStatement,
  buildInfoStatement,
  readSettings,
  recordAuditLog,
  sanitizeVariantStockMap,
  sumVariantStockQty,
  bumpCatalogVersion
} from '../lib/turso.js';
import { fetchChannelProductsToImport } from '../lib/channelImport.js';

const TG_USERNAME_RE = /^[a-zA-Z0-9_]{5,32}$/;
const MAX_BACKUP_PRODUCTS = 500;
const MAX_BACKUP_INFO = 100;

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function validateOptionalString(val, maxLen, fieldName) {
  if (val === undefined || val === null) return { value: '' };
  if (typeof val !== 'string') return { error: `Invalid ${fieldName} type` };
  const trimmed = val.trim();
  if (trimmed.length > maxLen) {
    return { error: `${fieldName} exceeds max length (${maxLen})` };
  }
  return { value: trimmed };
}

function validateIdString(val, fieldName) {
  if (typeof val !== 'string' && typeof val !== 'number') {
    return { error: `Missing or invalid ${fieldName}` };
  }
  const clean = String(val).trim();
  if (!clean || clean.length > 100) {
    return { error: `Invalid ${fieldName}` };
  }
  return { value: clean };
}

function validateProductPayload(p) {
  if (!isPlainObject(p)) return { error: 'Invalid product payload' };

  const idCheck = validateIdString(p.id, 'id');
  if (idCheck.error) return idCheck;

  if (typeof p.name !== 'string') return { error: 'Invalid product name' };
  const name = p.name.trim();
  if (!name || name.length > 160) {
    return { error: 'Product name must be 1..160 characters' };
  }

  const brandCheck = validateOptionalString(p.brand, 80, 'brand');
  if (brandCheck.error) return brandCheck;

  const category = typeof p.category === 'string' ? p.category.trim() : '';
  if (!ALLOWED_CATEGORIES.includes(category)) {
    return { error: 'Invalid product category' };
  }

  const availability = p.availability === undefined ? 'in_stock' : p.availability;
  if (availability !== 'in_stock' && availability !== 'pre_order') {
    return { error: 'Invalid availability' };
  }

  const price = Number(p.price);
  if (!Number.isFinite(price) || price < 0 || price > 100000000) {
    return { error: 'Invalid product price' };
  }

  let oldPrice = null;
  if (p.oldPrice !== undefined && p.oldPrice !== null && p.oldPrice !== '') {
    const parsedOld = Number(p.oldPrice);
    if (!Number.isFinite(parsedOld) || parsedOld < 0 || parsedOld > 100000000) {
      return { error: 'Invalid oldPrice' };
    }
    const roundedPrice = Math.round(price);
    const roundedOld = Math.round(parsedOld);
    oldPrice = roundedOld > roundedPrice ? roundedOld : null;
  }

  let vipPrice = null;
  if (p.vipPrice !== undefined && p.vipPrice !== null && p.vipPrice !== '') {
    const parsedVip = Number(p.vipPrice);
    if (!Number.isFinite(parsedVip) || parsedVip < 0 || parsedVip > 100000000) {
      return { error: 'Invalid vipPrice' };
    }
    const roundedPrice = Math.round(price);
    const roundedVip = Math.round(parsedVip);
    vipPrice = roundedVip > 0 && roundedVip < roundedPrice ? roundedVip : null;
  }

  const descCheck = validateOptionalString(p.description, 4000, 'description');
  if (descCheck.error) return descCheck;

  let variants = ['Стандарт'];
  const rawVariants = p.variants !== undefined ? p.variants : p.sizes;
  if (rawVariants !== undefined) {
    if (!Array.isArray(rawVariants)) return { error: 'variants must be an array' };
    if (rawVariants.length > 30) return { error: 'Too many variants (max 30)' };
    const cleaned = [];
    for (const rawVar of rawVariants) {
      if (typeof rawVar !== 'string' && typeof rawVar !== 'number') {
        return { error: 'Invalid variant entry' };
      }
      const s = String(rawVar).trim();
      if (s.length > 40) return { error: 'Variant label too long (max 40)' };
      if (s) cleaned.push(s);
    }
    variants = cleaned.length ? Array.from(new Set(cleaned)) : ['Стандарт'];
  }

  let unavailableVariants = [];
  if (p.unavailableVariants !== undefined) {
    if (!Array.isArray(p.unavailableVariants)) return { error: 'unavailableVariants must be an array' };
    if (p.unavailableVariants.length > 30) return { error: 'Too many unavailableVariants (max 30)' };
    for (const rawVar of p.unavailableVariants) {
      if (typeof rawVar !== 'string' && typeof rawVar !== 'number') {
        return { error: 'Invalid unavailableVariant entry' };
      }
      const s = String(rawVar).trim();
      if (s.length > 40) return { error: 'Variant label too long (max 40)' };
      if (s && variants.includes(s)) unavailableVariants.push(s);
    }
    unavailableVariants = Array.from(new Set(unavailableVariants));
  }

  const badge = p.badge === 'hit' || p.badge === 'new' ? p.badge : '';

  let details = [];
  if (p.details !== undefined) {
    if (!Array.isArray(p.details)) return { error: 'details must be an array' };
    if (p.details.length > 30) return { error: 'Too many details (max 30)' };
    for (const rawDetail of p.details) {
      if (typeof rawDetail !== 'string') return { error: 'Invalid detail entry' };
      const d = rawDetail.trim();
      if (d.length > 200) return { error: 'Detail item exceeds max length (200)' };
      if (d) details.push(d);
    }
  }

  let images = [];
  if (p.images !== undefined) {
    if (!Array.isArray(p.images)) return { error: 'images must be an array' };
    if (p.images.length > 10) return { error: 'Too many images (max 10)' };
    images = sanitizeImagesArray(p.images, 10);
  }

  let costPrice = 0;
  if (p.costPrice !== undefined && p.costPrice !== null && p.costPrice !== '') {
    const parsedCost = Number(p.costPrice);
    if (!Number.isFinite(parsedCost) || parsedCost < 0 || parsedCost > 100000000) {
      return { error: 'Invalid costPrice' };
    }
    costPrice = Math.round(parsedCost);
  }

  let stockQty = 0;
  if (p.stockQty !== undefined && p.stockQty !== null && p.stockQty !== '') {
    const parsedStock = Number(p.stockQty);
    if (!Number.isFinite(parsedStock) || parsedStock < 0 || parsedStock > 1000000) {
      return { error: 'Invalid stockQty' };
    }
    stockQty = Math.round(parsedStock);
  }

  const variantStock = sanitizeVariantStockMap(p.variantStock);
  const finalStockQty = sumVariantStockQty(variantStock, stockQty);

  const createdAt =
    typeof p.createdAt === 'string' && Number.isFinite(Date.parse(p.createdAt))
      ? new Date(p.createdAt).toISOString()
      : new Date().toISOString();

  return {
    value: {
      id: idCheck.value,
      name,
      brand: brandCheck.value,
      category,
      availability,
      price: Math.round(price),
      oldPrice,
      vipPrice,
      variants,
      unavailableVariants,
      badge,
      images,
      description: descCheck.value,
      details,
      costPrice,
      stockQty: finalStockQty,
      variantStock,
      createdAt
    }
  };
}

function validateInfoPayload(item) {
  if (!isPlainObject(item)) return { error: 'Invalid info item payload' };

  const idCheck = validateIdString(item.id, 'id');
  if (idCheck.error) return idCheck;

  if (typeof item.title !== 'string') return { error: 'Invalid info title' };
  const title = item.title.trim();
  if (!title || title.length > 160) {
    return { error: 'Info title must be 1..160 characters' };
  }

  if (typeof item.content !== 'string') return { error: 'Invalid info content' };
  const content = item.content.trim();
  if (!content || content.length > 8000) {
    return { error: 'Info content must be 1..8000 characters' };
  }

  const updatedAt =
    typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt))
      ? new Date(item.updatedAt).toISOString()
      : new Date().toISOString();

  return {
    value: {
      id: idCheck.value,
      title,
      content,
      updatedAt
    }
  };
}

function validateSettingsPayload(raw) {
  if (!isPlainObject(raw)) return { error: 'Invalid settings payload' };

  const managerUsername =
    raw.managerUsername !== undefined
      ? String(raw.managerUsername ?? '').trim().replace(/^@+/, '')
      : DEFAULT_SETTINGS.managerUsername;
  if (!TG_USERNAME_RE.test(managerUsername)) {
    return { error: 'Invalid managerUsername' };
  }

  const noteCheck =
    raw.meetupNote !== undefined
      ? validateOptionalString(raw.meetupNote, 500, 'meetupNote')
      : { value: DEFAULT_SETTINGS.meetupNote };
  if (noteCheck.error) return noteCheck;

  let accountingChatId = '';
  if (raw.accountingChatId !== undefined && raw.accountingChatId !== null && raw.accountingChatId !== '') {
    const rawChat = String(raw.accountingChatId).trim();
    if (!/^-?\d{5,20}$/.test(rawChat)) {
      return { error: 'Invalid accountingChatId (expected Telegram chat ID, e.g. -1001234567890)' };
    }
    accountingChatId = rawChat;
  }

  return {
    value: {
      managerUsername,
      meetupNote: noteCheck.value || DEFAULT_SETTINGS.meetupNote,
      accountingChatId
    }
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  if (!isTursoConfigured()) {
    return res.status(503).json({ ok: false, configured: false, error: 'Turso DB is not configured' });
  }

  const ipHash = getClientIpHash(req);
  const ipRl = checkRateLimit(`admin:ip:${ipHash}`, { windowMs: 60000, max: 180 });
  if (!ipRl.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(ipRl.retryAfterMs / 1000)));
    return res.status(429).json({ ok: false, error: 'Слишком много запросов. Попробуйте позже.' });
  }

  const auth = authenticateRequest(req, { maxAgeSec: getAdminInitDataMaxAgeSec() });
  if (!auth.ok) {
    return res.status(401).json({
      ok: false,
      error: 'Сессия Telegram устарела или недействительна — переоткройте мини-апп заново'
    });
  }

  if (auth.role !== ROLES.ADMIN) {
    return res.status(403).json({ ok: false, error: 'Недостаточно прав для выполнения действия' });
  }

  const actor = {
    id: Number(auth.user?.id) || 0,
    username: String(auth.user?.username || ''),
    role: auth.role
  };

  const userRl = checkRateLimit(`admin:user:${actor.id}`, { windowMs: 60000, max: 120 });
  if (!userRl.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(userRl.retryAfterMs / 1000)));
    return res.status(429).json({ ok: false, error: 'Слишком много административных операций.' });
  }

  const { action, payload } = req.body || {};
  if (typeof action !== 'string' || !action) {
    return res.status(400).json({ ok: false, error: 'Missing action' });
  }

  try {
    const db = await getTursoDb();

    switch (action) {
      case 'save_product': {
        const check = validateProductPayload(payload);
        if (check.error) {
          return res.status(400).json({ ok: false, error: check.error });
        }
        await db.execute(buildProductStatement(check.value));
        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'save_product',
            targetId: check.value.id,
            details: { name: check.value.name, price: check.value.price }
          })
        ]);
        return res.status(200).json({ ok: true });
      }

      case 'sync_products': {
        if (!Array.isArray(payload?.products)) {
          return res.status(400).json({ ok: false, error: 'products must be an array' });
        }
        if (payload.products.length > MAX_BACKUP_PRODUCTS) {
          return res.status(400).json({
            ok: false,
            error: `Too many products (max ${MAX_BACKUP_PRODUCTS})`
          });
        }

        const validProducts = [];
        let skippedCount = 0;
        for (const rawProduct of payload.products) {
          const check = validateProductPayload(rawProduct);
          if (check.error) {
            skippedCount += 1;
          } else {
            validProducts.push(check.value);
          }
        }

        const CHUNK_SIZE = 30;
        for (let i = 0; i < validProducts.length; i += CHUNK_SIZE) {
          const chunk = validProducts.slice(i, i + CHUNK_SIZE);
          const stmts = chunk.map((p) => buildProductStatement(p));
          if (stmts.length > 0) {
            await db.batch(stmts, 'write');
          }
        }

        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'sync_products',
            details: { syncedCount: validProducts.length, skippedCount }
          })
        ]);

        return res.status(200).json({
          ok: true,
          syncedCount: validProducts.length,
          skippedCount
        });
      }

      case 'delete_product': {
        const idCheck = validateIdString(payload?.productId, 'productId');
        if (idCheck.error) {
          return res.status(400).json({ ok: false, error: idCheck.error });
        }
        await db.execute({
          sql: `DELETE FROM products WHERE id = ?`,
          args: [idCheck.value]
        });
        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'delete_product',
            targetId: idCheck.value
          })
        ]);
        return res.status(200).json({ ok: true });
      }

      case 'save_info': {
        const check = validateInfoPayload(payload);
        if (check.error) {
          return res.status(400).json({ ok: false, error: check.error });
        }
        await db.execute(buildInfoStatement(check.value));
        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'save_info',
            targetId: check.value.id,
            details: { title: check.value.title }
          })
        ]);
        return res.status(200).json({ ok: true });
      }

      case 'delete_info': {
        const idCheck = validateIdString(payload?.itemId, 'itemId');
        if (idCheck.error) {
          return res.status(400).json({ ok: false, error: idCheck.error });
        }
        await db.execute({
          sql: `DELETE FROM info_items WHERE id = ?`,
          args: [idCheck.value]
        });
        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'delete_info',
            targetId: idCheck.value
          })
        ]);
        return res.status(200).json({ ok: true });
      }

      case 'save_settings': {
        const existingSettings = await readSettings(db);
        const mergedPayload = {
          ...payload,
          accountingChatId:
            payload?.accountingChatId !== undefined
              ? payload.accountingChatId
              : existingSettings.accountingChatId
        };
        const check = validateSettingsPayload(mergedPayload);
        if (check.error) {
          return res.status(400).json({ ok: false, error: check.error });
        }
        await db.execute({
          sql: `INSERT INTO settings (key, value) VALUES ('main', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          args: [JSON.stringify(check.value)]
        });
        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'save_settings',
            targetId: 'main',
            details: {
              managerUsername: check.value.managerUsername,
              hasAccountingChatId: Boolean(check.value.accountingChatId)
            }
          })
        ]);
        return res.status(200).json({ ok: true, settings: check.value });
      }

      case 'import_backup': {
        if (!isPlainObject(payload)) {
          return res.status(400).json({ ok: false, error: 'Invalid backup payload' });
        }

        const validatedProducts = [];
        if (Array.isArray(payload.products)) {
          if (payload.products.length > MAX_BACKUP_PRODUCTS) {
            return res.status(400).json({
              ok: false,
              error: `Backup products exceed limit (${MAX_BACKUP_PRODUCTS})`
            });
          }
          for (const item of payload.products) {
            const check = validateProductPayload(item);
            if (check.error) return res.status(400).json({ ok: false, error: check.error });
            validatedProducts.push(check.value);
          }
        }

        const validatedInfo = [];
        if (Array.isArray(payload.infoItems)) {
          if (payload.infoItems.length > MAX_BACKUP_INFO) {
            return res.status(400).json({
              ok: false,
              error: `Backup infoItems exceed limit (${MAX_BACKUP_INFO})`
            });
          }
          for (const item of payload.infoItems) {
            const check = validateInfoPayload(item);
            if (check.error) return res.status(400).json({ ok: false, error: check.error });
            validatedInfo.push(check.value);
          }
        }

        let validatedSettings = null;
        if (payload.settings && isPlainObject(payload.settings)) {
          const check = validateSettingsPayload(payload.settings);
          if (check.error) return res.status(400).json({ ok: false, error: check.error });
          validatedSettings = check.value;
        }

        const stmts = [];
        if (Array.isArray(payload.products)) {
          stmts.push({ sql: `DELETE FROM products`, args: [] });
          for (const p of validatedProducts) stmts.push(buildProductStatement(p));
        }
        if (Array.isArray(payload.infoItems)) {
          stmts.push({ sql: `DELETE FROM info_items`, args: [] });
          for (const item of validatedInfo) stmts.push(buildInfoStatement(item));
        }
        if (validatedSettings) {
          stmts.push({
            sql: `INSERT INTO settings (key, value) VALUES ('main', ?)
                  ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
            args: [JSON.stringify(validatedSettings)]
          });
        }

        if (stmts.length > 0) {
          await db.batch(stmts, 'write');
        }

        await Promise.all([
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'import_backup',
            details: {
              products: validatedProducts.length,
              infoItems: validatedInfo.length,
              hasSettings: Boolean(validatedSettings)
            }
          })
        ]);

        return res.status(200).json({ ok: true });
      }

      case 'import_channel': {
        const existingRes = await db.execute(`SELECT * FROM products LIMIT 1000`);
        const existingProducts = existingRes.rows.map((row) => mapProductRow(row, { includeInternal: true }));
        const { imported, updated, skippedCount } = await fetchChannelProductsToImport(existingProducts);

        const toWrite = [...imported, ...updated];
        const CHUNK_SIZE = 10;
        for (let i = 0; i < toWrite.length; i += CHUNK_SIZE) {
          const chunk = toWrite.slice(i, i + CHUNK_SIZE);
          const stmts = chunk.map((p) => buildProductStatement(p, { ignoreConflict: false }));
          if (stmts.length > 0) {
            await db.batch(stmts, 'write');
          }
        }

        const [freshRes] = await Promise.all([
          db.execute(`SELECT * FROM products ORDER BY created_at DESC LIMIT 1000`),
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'import_channel',
            details: { importedCount: imported.length, updatedCount: updated.length, skippedCount }
          })
        ]);

        return res.status(200).json({
          ok: true,
          importedCount: imported.length,
          updatedCount: updated.length,
          skippedCount,
          products: freshRes.rows.map((row) => mapProductRow(row, { includeInternal: true }))
        });
      }

      default:
        return res.status(400).json({ ok: false, error: `Unknown action: ${action}` });
    }
  } catch (err) {
    console.error('OXID Admin POST error:', err);
    return res.status(500).json({ ok: false, error: formatTursoError(err) });
  }
}
