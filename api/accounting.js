// Authenticated Admin Accounting & Inventory Ledger endpoint: GET/POST /api/accounting
import { authenticateRequest, getAdminInitDataMaxAgeSec, getBotToken, ROLES } from '../lib/auth.js';
import { getClientIpHash, checkRateLimit } from '../lib/rateLimit.js';
import {
  ALLOWED_ACCOUNTING_TYPES,
  ALLOWED_PAYMENT_METHODS,
  isTursoConfigured,
  getTursoDb,
  formatTursoError,
  mapProductRow,
  mapAccountingProductRow,
  mapAccountingRow,
  buildAccountingStatement,
  buildProductStatement,
  sanitizeVariantStockMap,
  sumVariantStockQty,
  syncUnavailableVariantsWithStock,
  safeJsonParse,
  computeProductStockValue,
  readSettings,
  resolveAccountingChatId,
  recordAuditLog,
  bumpCatalogVersion,
  bumpStaffVersion
} from '../lib/turso.js';
import { fetchChannelProductsToImport } from '../lib/channelImport.js';

const ACCOUNTING_PRODUCT_SELECT = `SELECT id, name, brand, category, availability, price, cost_price, stock_qty, variants_json, unavailable_variants_json, variant_stock_json FROM products ORDER BY created_at DESC LIMIT 1000`;

const TYPE_LABELS = {
  sale: 'Продажа',
  purchase: 'Закуп',
  expense: 'Расход',
  adjustment: 'Касса'
};

const PAYMENT_LABELS = {
  cash: 'Наличные',
  transfer: 'Перевод',
  other: 'Другое'
};

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatRub(val) {
  const n = Math.round(Number(val) || 0);
  const abs = Math.abs(n).toLocaleString('ru-RU');
  return n < 0 ? `-${abs} ₽` : `${abs} ₽`;
}

function formatActorLabel(user) {
  const uname = String(user?.username || '').trim().replace(/^@+/, '');
  if (uname) return `@${uname}`;
  const first = String(user?.first_name || '').trim();
  const last = String(user?.last_name || '').trim();
  const full = [first, last].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (user?.id) return `ID ${user.id}`;
  return 'Админ';
}

export function computeAccountingSummary(entries, products = []) {
  let revenue = 0;
  let purchases = 0;
  let expenses = 0;
  let adjustments = 0;
  let cogs = 0;
  const cashByMethod = { cash: 0, transfer: 0, other: 0 };
  const holderBalances = {};

  for (const e of entries) {
    const amount = Math.round(Number(e.amount) || 0);
    const qty = Math.max(1, Math.round(Number(e.quantity) || 1));
    const unitCost = Math.max(0, Math.round(Number(e.unitCost) || 0));
    const method = ALLOWED_PAYMENT_METHODS.includes(e.paymentMethod) ? e.paymentMethod : 'cash';
    const holderKey = String(e.holder || '').trim() || 'Общая касса';

    let cashDelta = 0;
    if (e.entryType === 'sale') {
      revenue += amount;
      cogs += unitCost * qty;
      cashDelta = amount;
    } else if (e.entryType === 'purchase') {
      purchases += amount;
      cashDelta = -amount;
    } else if (e.entryType === 'expense') {
      expenses += amount;
      cashDelta = -amount;
    } else if (e.entryType === 'adjustment') {
      adjustments += amount;
      cashDelta = amount;
    }

    cashByMethod[method] = (cashByMethod[method] || 0) + cashDelta;
    holderBalances[holderKey] = (holderBalances[holderKey] || 0) + cashDelta;
  }

  let stockValue = 0;
  let stockUnits = 0;
  for (const p of products) {
    stockUnits += sumVariantStockQty(p.variantStock, p.stockQty);
    stockValue += computeProductStockValue(p);
  }

  const cashBalance = revenue - purchases - expenses + adjustments;
  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - expenses;
  const netWorth = cashBalance + stockValue;

  return {
    revenue,
    purchases,
    expenses,
    adjustments,
    cogs,
    cashBalance,
    grossProfit,
    netProfit,
    stockValue,
    stockUnits,
    netWorth,
    cashByMethod,
    holderBalances
  };
}

async function notifyAccountingGroup(chatId, text) {
  const token = getBotToken();
  if (!token || !chatId) return { notified: false, reason: 'not_configured' };

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true
      }),
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(2000) : undefined
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return { notified: false, reason: `tg_http_${res.status}`, detail: errBody.slice(0, 200) };
    }
    return { notified: true };
  } catch (err) {
    return { notified: false, reason: err?.message || 'network_error' };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  res.setHeader('Cache-Control', 'no-store');

  if (!isTursoConfigured()) {
    return res.status(503).json({ ok: false, configured: false, error: 'Turso DB is not configured' });
  }

  const ipHash = getClientIpHash(req);
  const ipRl = checkRateLimit(`accounting:ip:${ipHash}`, { windowMs: 60000, max: 240 });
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
    return res.status(403).json({ ok: false, error: 'Доступ только для администраторов' });
  }

  const actor = {
    id: Number(auth.user?.id) || 0,
    username: String(auth.user?.username || ''),
    role: auth.role
  };
  const actorLabel = formatActorLabel(auth.user);

  try {
    const db = await getTursoDb();

    if (req.method === 'GET') {
      const [entriesRes, productsRes, settings] = await Promise.all([
        db.execute(`SELECT * FROM accounting_entries ORDER BY created_at DESC LIMIT 1000`),
        db.execute(ACCOUNTING_PRODUCT_SELECT),
        readSettings(db)
      ]);

      const entries = entriesRes.rows.map(mapAccountingRow);
      const products = productsRes.rows.map(mapAccountingProductRow);
      const summary = computeAccountingSummary(entries, products);
      const chatId = resolveAccountingChatId(settings);

      const knownHolders = Array.from(
        new Set(
          [
            actorLabel,
            ...entries.map((e) => String(e.holder || '').trim()).filter(Boolean)
          ].filter(Boolean)
        )
      );

      return res.status(200).json({
        ok: true,
        entries,
        products,
        summary,
        knownHolders,
        currentActorLabel: actorLabel,
        accountingChatId: settings.accountingChatId || '',
        notificationConfigured: Boolean(chatId && getBotToken())
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { action, payload } = body;

    if (typeof action !== 'string') {
      return res.status(400).json({ ok: false, error: 'Missing action' });
    }

    switch (action) {
      case 'add_entry': {
        if (!isPlainObject(payload)) {
          return res.status(400).json({ ok: false, error: 'Invalid entry payload' });
        }

        const entryType = typeof payload.entryType === 'string' ? payload.entryType.trim() : '';
        if (!ALLOWED_ACCOUNTING_TYPES.includes(entryType)) {
          return res.status(400).json({ ok: false, error: 'Invalid entryType' });
        }

        const paymentMethod = ALLOWED_PAYMENT_METHODS.includes(payload.paymentMethod)
          ? payload.paymentMethod
          : 'cash';

        let quantity = 1;
        if (entryType === 'sale' || entryType === 'purchase') {
          const parsedQty = Number(payload.quantity ?? 1);
          if (!Number.isFinite(parsedQty) || parsedQty < 1 || parsedQty > 100000) {
            return res.status(400).json({ ok: false, error: 'Количество должно быть от 1 до 100 000' });
          }
          quantity = Math.round(parsedQty);
        }

        const productId =
          typeof payload.productId === 'string' ? payload.productId.trim().slice(0, 120) : '';
        const variant =
          typeof payload.variant === 'string' ? payload.variant.trim().slice(0, 60) : '';
        const note = typeof payload.note === 'string' ? payload.note.trim().slice(0, 500) : '';
        const holder =
          typeof payload.holder === 'string' && payload.holder.trim()
            ? payload.holder.trim().slice(0, 80)
            : actorLabel;

        let linkedProduct = null;
        if (productId) {
          const prodRes = await db.execute({
            sql: `SELECT id, name, brand, category, availability, price, cost_price, stock_qty, variants_json, unavailable_variants_json, variant_stock_json FROM products WHERE id = ? LIMIT 1`,
            args: [productId]
          });
          if (prodRes.rows[0]) {
            linkedProduct = mapAccountingProductRow(prodRes.rows[0]);
          }
        }

        const productName = linkedProduct
          ? `${linkedProduct.brand ? `${linkedProduct.brand} · ` : ''}${linkedProduct.name}`.slice(0, 180)
          : String(payload.productName || '').trim().slice(0, 180);

        let unitPrice = 0;
        let unitCost = 0;
        if (payload.unitPrice !== undefined && payload.unitPrice !== null && payload.unitPrice !== '') {
          const pVal = Number(payload.unitPrice);
          if (!Number.isFinite(pVal) || pVal < 0 || pVal > 100000000) {
            return res.status(400).json({ ok: false, error: 'Некорректная цена продажи' });
          }
          unitPrice = Math.round(pVal);
        }
        if (payload.unitCost !== undefined && payload.unitCost !== null && payload.unitCost !== '') {
          const cVal = Number(payload.unitCost);
          if (!Number.isFinite(cVal) || cVal < 0 || cVal > 100000000) {
            return res.status(400).json({ ok: false, error: 'Некорректная закупочная цена' });
          }
          unitCost = Math.round(cVal);
        }

        let amount = Number(payload.amount);
        if (!Number.isFinite(amount) || amount === 0) {
          if (entryType === 'sale' && unitPrice > 0) {
            amount = unitPrice * quantity;
          } else if (entryType === 'purchase' && unitCost > 0) {
            amount = unitCost * quantity;
          }
        }

        if (entryType === 'adjustment') {
          if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 100000000) {
            return res.status(400).json({ ok: false, error: 'Сумма корректировки не должна быть 0' });
          }
          amount = Math.round(amount);
        } else {
          if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
            return res.status(400).json({ ok: false, error: 'Укажите корректную сумму (> 0)' });
          }
          amount = Math.round(amount);
        }

        if (entryType === 'sale') {
          if (unitPrice <= 0) unitPrice = Math.round(amount / quantity);
          if (unitCost <= 0 && linkedProduct) {
            const vEntry = variant ? linkedProduct.variantStock?.[variant] : null;
            const vCost = vEntry && Number(vEntry.cost) > 0 ? Math.round(Number(vEntry.cost)) : 0;
            unitCost = vCost > 0 ? vCost : Math.max(0, Math.round(Number(linkedProduct.costPrice) || 0));
          }
        } else if (entryType === 'purchase') {
          if (unitCost <= 0) unitCost = Math.round(amount / quantity);
        }

        const entry = {
          id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          entryType,
          amount,
          quantity,
          unitPrice,
          unitCost,
          productId: linkedProduct ? linkedProduct.id : '',
          productName,
          variant,
          paymentMethod,
          holder,
          note,
          actorId: actor.id,
          actorUsername: actorLabel,
          createdAt: new Date().toISOString()
        };

        const stmts = [buildAccountingStatement(entry)];
        let nextStockQty = linkedProduct ? linkedProduct.stockQty : null;

        if (linkedProduct) {
          const prevVariantStock = sanitizeVariantStockMap(linkedProduct.variantStock);
          const nextVariantStock = sanitizeVariantStockMap(prevVariantStock);
          const hasVariantMap = Object.keys(nextVariantStock).length > 0;
          const targetVarKey = variant || '';

          if (entryType === 'sale') {
            if (targetVarKey && (hasVariantMap || nextVariantStock[targetVarKey] !== undefined)) {
              const curVar = nextVariantStock[targetVarKey] || {
                qty: 0,
                cost: linkedProduct.costPrice || 0
              };
              nextVariantStock[targetVarKey] = {
                qty: Math.max(0, (curVar.qty || 0) - quantity),
                cost: curVar.cost || 0
              };
              nextStockQty = sumVariantStockQty(nextVariantStock);
            } else {
              nextStockQty = Math.max(0, (linkedProduct.stockQty || 0) - quantity);
            }
            const nextUnavailable = syncUnavailableVariantsWithStock({
              variants: linkedProduct.variants,
              unavailableVariants: linkedProduct.unavailableVariants,
              prevVariantStock,
              nextVariantStock,
              prevStockQty: linkedProduct.stockQty || 0,
              nextStockQty
            });
            stmts.push({
              sql: `UPDATE products SET stock_qty = ?, variant_stock_json = ?, unavailable_variants_json = ? WHERE id = ?`,
              args: [
                nextStockQty,
                JSON.stringify(nextVariantStock),
                JSON.stringify(nextUnavailable),
                linkedProduct.id
              ]
            });
          } else if (entryType === 'purchase') {
            const nextBaseCost = linkedProduct.costPrice > 0 ? linkedProduct.costPrice : unitCost;
            if (targetVarKey) {
              const curVar = nextVariantStock[targetVarKey] || { qty: 0, cost: 0 };
              nextVariantStock[targetVarKey] = {
                qty: Math.max(0, (curVar.qty || 0) + quantity),
                cost: unitCost > 0 ? unitCost : curVar.cost || nextBaseCost
              };
              nextStockQty = sumVariantStockQty(nextVariantStock);
            } else {
              nextStockQty = Math.max(0, (linkedProduct.stockQty || 0) + quantity);
            }
            const updatedBaseCost = targetVarKey
              ? nextBaseCost
              : unitCost > 0
                ? unitCost
                : linkedProduct.costPrice || 0;
            const nextUnavailable = syncUnavailableVariantsWithStock({
              variants: linkedProduct.variants,
              unavailableVariants: linkedProduct.unavailableVariants,
              prevVariantStock,
              nextVariantStock,
              prevStockQty: linkedProduct.stockQty || 0,
              nextStockQty
            });
            stmts.push({
              sql: `UPDATE products SET stock_qty = ?, cost_price = ?, variant_stock_json = ?, unavailable_variants_json = ? WHERE id = ?`,
              args: [
                nextStockQty,
                updatedBaseCost,
                JSON.stringify(nextVariantStock),
                JSON.stringify(nextUnavailable),
                linkedProduct.id
              ]
            });
          }
        }

        await db.batch(stmts, 'write');

        const [entriesRes, productsRes, settings] = await Promise.all([
          db.execute(`SELECT * FROM accounting_entries ORDER BY created_at DESC LIMIT 1000`),
          db.execute(ACCOUNTING_PRODUCT_SELECT),
          readSettings(db)
        ]);

        const entries = entriesRes.rows.map(mapAccountingRow);
        const products = productsRes.rows.map(mapAccountingProductRow);
        const summary = computeAccountingSummary(entries, products);

        const chatId = resolveAccountingChatId(settings);
        const auditPromise = recordAuditLog(db, {
          actor,
          action: 'accounting_add',
          targetId: entry.id,
          details: {
            entryType,
            amount,
            quantity,
            productId: entry.productId,
            paymentMethod,
            holder
          }
        });

        let notifyPromise = Promise.resolve({ notified: false });
        if (chatId) {
          const icon =
            entryType === 'sale'
              ? '🟢'
              : entryType === 'purchase'
                ? '📦'
                : entryType === 'expense'
                  ? '🔴'
                  : amount > 0
                    ? '➕'
                    : '➖';
          const signedAmount =
            entryType === 'sale' || (entryType === 'adjustment' && amount > 0)
              ? `+${formatRub(Math.abs(amount))}`
              : `-${formatRub(Math.abs(amount))}`;
          const lines = [
            `${icon} <b>${escapeHtml(TYPE_LABELS[entryType])}: ${escapeHtml(signedAmount)}</b>`
          ];
          if (entry.productName) {
            const varPart = entry.variant ? ` (${escapeHtml(entry.variant)})` : '';
            lines.push(`• Товар: <b>${escapeHtml(entry.productName)}</b>${varPart} × ${entry.quantity} шт.`);
            if (nextStockQty !== null) {
              lines.push(`• Остаток на складе: <b>${nextStockQty} шт.</b>`);
            }
          }
          if (entryType === 'sale' && entry.unitCost > 0) {
            const dealProfit = entry.amount - entry.unitCost * entry.quantity;
            lines.push(`• Маржа со сделки: <b>${escapeHtml(formatRub(dealProfit))}</b>`);
          }
          lines.push(
            `• Способ: ${escapeHtml(PAYMENT_LABELS[paymentMethod])} · Кто: <b>${escapeHtml(holder)}</b>`
          );
          if (note) {
            lines.push(`• Комментарий: <i>${escapeHtml(note)}</i>`);
          }
          lines.push('');
          lines.push(
            `💰 Касса: <b>${escapeHtml(formatRub(summary.cashBalance))}</b> | 📈 Прибыль: <b>${escapeHtml(formatRub(summary.netProfit))}</b> | 📦 Склад: <b>${escapeHtml(formatRub(summary.stockValue))}</b>`
          );

          notifyPromise = notifyAccountingGroup(chatId, lines.join('\n'));
        }

        const [, notifyResult] = await Promise.all([
          auditPromise,
          notifyPromise,
          linkedProduct ? bumpCatalogVersion(db) : bumpStaffVersion(db)
        ]);

        return res.status(200).json({
          ok: true,
          entry,
          entries,
          products,
          summary,
          notified: Boolean(notifyResult?.notified)
        });
      }

      case 'delete_entry': {
        const entryId = typeof payload?.entryId === 'string' ? payload.entryId.trim() : '';
        if (!entryId || entryId.length > 120) {
          return res.status(400).json({ ok: false, error: 'Некорректный ID записи' });
        }

        const existingRes = await db.execute({
          sql: `SELECT * FROM accounting_entries WHERE id = ? LIMIT 1`,
          args: [entryId]
        });
        if (!existingRes.rows[0]) {
          return res.status(404).json({ ok: false, error: 'Запись не найдена' });
        }
        const target = mapAccountingRow(existingRes.rows[0]);

        const stmts = [
          {
            sql: `DELETE FROM accounting_entries WHERE id = ?`,
            args: [entryId]
          }
        ];

        if (target.productId && (target.entryType === 'sale' || target.entryType === 'purchase')) {
          const prodRes = await db.execute({
            sql: `SELECT variants_json, unavailable_variants_json, stock_qty, variant_stock_json FROM products WHERE id = ? LIMIT 1`,
            args: [target.productId]
          });
          if (prodRes.rows[0]) {
            const row = prodRes.rows[0];
            const delta = target.entryType === 'sale' ? target.quantity : -target.quantity;
            const prevVStock = sanitizeVariantStockMap(safeJsonParse(row.variant_stock_json, {}));
            const vStock = { ...prevVStock };
            const prevQty = Math.max(0, Math.round(Number(row.stock_qty) || 0));
            let revertedQty;
            if (target.variant && vStock[target.variant]) {
              vStock[target.variant] = {
                ...vStock[target.variant],
                qty: Math.max(0, (vStock[target.variant].qty || 0) + delta)
              };
              revertedQty = sumVariantStockQty(vStock);
            } else {
              revertedQty = Math.max(0, prevQty + delta);
            }
            const nextUnavailable = syncUnavailableVariantsWithStock({
              variants: safeJsonParse(row.variants_json, ['Стандарт']),
              unavailableVariants: safeJsonParse(row.unavailable_variants_json, []),
              prevVariantStock: prevVStock,
              nextVariantStock: vStock,
              prevStockQty: prevQty,
              nextStockQty: revertedQty
            });
            stmts.push({
              sql: `UPDATE products SET stock_qty = ?, variant_stock_json = ?, unavailable_variants_json = ? WHERE id = ?`,
              args: [revertedQty, JSON.stringify(vStock), JSON.stringify(nextUnavailable), target.productId]
            });
          }
        }

        await db.batch(stmts, 'write');

        const [entriesRes, productsRes, settings] = await Promise.all([
          db.execute(`SELECT * FROM accounting_entries ORDER BY created_at DESC LIMIT 1000`),
          db.execute(ACCOUNTING_PRODUCT_SELECT),
          readSettings(db)
        ]);

        const entries = entriesRes.rows.map(mapAccountingRow);
        const products = productsRes.rows.map(mapAccountingProductRow);
        const summary = computeAccountingSummary(entries, products);

        const chatId = resolveAccountingChatId(settings);
        const auditPromise = recordAuditLog(db, {
          actor,
          action: 'accounting_delete',
          targetId: entryId,
          details: { entryType: target.entryType, amount: target.amount }
        });
        const notifyPromise = chatId
          ? notifyAccountingGroup(
              chatId,
              `🗑 <b>Удалена запись учёта (${escapeHtml(TYPE_LABELS[target.entryType] || target.entryType)} ${escapeHtml(formatRub(target.amount))})</b>\n` +
                `• Удалил: <b>${escapeHtml(actorLabel)}</b>` +
                (target.productName ? `\n• Товар (остаток откачен): ${escapeHtml(target.productName)}` : '') +
                `\n💰 Касса: <b>${escapeHtml(formatRub(summary.cashBalance))}</b> | 📈 Прибыль: <b>${escapeHtml(formatRub(summary.netProfit))}</b>`
            )
          : Promise.resolve();

        await Promise.all([
          auditPromise,
          notifyPromise,
          bumpCatalogVersion(db)
        ]);

        return res.status(200).json({
          ok: true,
          entries,
          products,
          summary
        });
      }

      case 'clear_entries': {
        const existingEntriesRes = await db.execute(
          `SELECT * FROM accounting_entries ORDER BY created_at DESC LIMIT 2000`
        );
        const existingEntries = existingEntriesRes.rows.map(mapAccountingRow);

        const stockDeltaByProduct = new Map();
        for (const e of existingEntries) {
          if (!e.productId) continue;
          const delta = e.entryType === 'sale' ? e.quantity : e.entryType === 'purchase' ? -e.quantity : 0;
          if (!delta) continue;
          if (!stockDeltaByProduct.has(e.productId)) {
            stockDeltaByProduct.set(e.productId, { total: 0, byVariant: {} });
          }
          const rec = stockDeltaByProduct.get(e.productId);
          rec.total += delta;
          if (e.variant) {
            rec.byVariant[e.variant] = (rec.byVariant[e.variant] || 0) + delta;
          }
        }

        const stmts = [{ sql: `DELETE FROM accounting_entries`, args: [] }];
        if (stockDeltaByProduct.size > 0) {
          const prodRows = await db.execute(
            `SELECT id, variants_json, unavailable_variants_json, stock_qty, variant_stock_json FROM products LIMIT 1000`
          );
          const stockMap = new Map();
          for (const r of prodRows.rows) {
            const vStock = sanitizeVariantStockMap(safeJsonParse(r.variant_stock_json, {}));
            stockMap.set(r.id, {
              qty: Math.max(0, Math.round(Number(r.stock_qty) || 0)),
              vStock,
              variants: safeJsonParse(r.variants_json, ['Стандарт']),
              unavailableVariants: safeJsonParse(r.unavailable_variants_json, [])
            });
          }
          for (const [prodId, rec] of stockDeltaByProduct.entries()) {
            const cur = stockMap.get(prodId);
            if (!cur) continue;
            const nextVStock = { ...cur.vStock };
            let usedVariantRollback = false;
            for (const [varName, vDelta] of Object.entries(rec.byVariant)) {
              if (nextVStock[varName] && vDelta !== 0) {
                usedVariantRollback = true;
                nextVStock[varName] = {
                  ...nextVStock[varName],
                  qty: Math.max(0, (nextVStock[varName].qty || 0) + vDelta)
                };
              }
            }
            const nextQty = usedVariantRollback
              ? sumVariantStockQty(nextVStock)
              : Math.max(0, cur.qty + rec.total);
            const nextUnavailable = syncUnavailableVariantsWithStock({
              variants: cur.variants,
              unavailableVariants: cur.unavailableVariants,
              prevVariantStock: cur.vStock,
              nextVariantStock: nextVStock,
              prevStockQty: cur.qty,
              nextStockQty: nextQty
            });
            stmts.push({
              sql: `UPDATE products SET stock_qty = ?, variant_stock_json = ?, unavailable_variants_json = ? WHERE id = ?`,
              args: [nextQty, JSON.stringify(nextVStock), JSON.stringify(nextUnavailable), prodId]
            });
          }
        }

        await db.batch(stmts, 'write');

        const [productsRes, settings] = await Promise.all([
          db.execute(ACCOUNTING_PRODUCT_SELECT),
          readSettings(db)
        ]);

        const products = productsRes.rows.map(mapAccountingProductRow);
        const summary = computeAccountingSummary([], products);

        const chatId = resolveAccountingChatId(settings);
        const auditPromise = recordAuditLog(db, {
          actor,
          action: 'accounting_clear',
          targetId: 'all',
          details: { clearedCount: existingEntries.length }
        });
        const notifyPromise =
          chatId && existingEntries.length > 0
            ? notifyAccountingGroup(
                chatId,
                `🧹 <b>Журнал учёта очищен</b> (удалено записей: ${existingEntries.length})\n` +
                  `• Выполнил: <b>${escapeHtml(actorLabel)}</b>\n` +
                  `• Остатки по тестовым операциям откатаны\n` +
                  `💰 Касса: <b>0 ₽</b> | 📦 Склад: <b>${escapeHtml(formatRub(summary.stockValue))}</b>`
              )
            : Promise.resolve();

        await Promise.all([
          auditPromise,
          notifyPromise,
          bumpCatalogVersion(db)
        ]);

        return res.status(200).json({
          ok: true,
          clearedCount: existingEntries.length,
          entries: [],
          products,
          summary
        });
      }

      case 'update_product_stock': {
        const productId = typeof payload?.productId === 'string' ? payload.productId.trim() : '';
        if (!productId || productId.length > 120) {
          return res.status(400).json({ ok: false, error: 'Некорректный ID товара' });
        }
        const costPrice = Math.max(0, Math.round(Number(payload?.costPrice) || 0));
        const rawStockQty = Math.max(0, Math.round(Number(payload?.stockQty) || 0));
        const variantStock = sanitizeVariantStockMap(payload?.variantStock);
        const stockQty = sumVariantStockQty(variantStock, rawStockQty);

        if (
          !Number.isFinite(costPrice) ||
          costPrice > 100000000 ||
          !Number.isFinite(stockQty) ||
          stockQty > 1000000
        ) {
          return res.status(400).json({ ok: false, error: 'Некорректная цена или остаток' });
        }

        const existingProdRes = await db.execute({
          sql: `SELECT variants_json, unavailable_variants_json, stock_qty, variant_stock_json FROM products WHERE id = ? LIMIT 1`,
          args: [productId]
        });
        const existingRow = existingProdRes.rows[0];
        if (!existingRow) {
          return res.status(404).json({ ok: false, error: 'Товар не найден' });
        }

        const nextUnavailable = syncUnavailableVariantsWithStock({
          variants: safeJsonParse(existingRow.variants_json, ['Стандарт']),
          unavailableVariants: safeJsonParse(existingRow.unavailable_variants_json, []),
          prevVariantStock: safeJsonParse(existingRow.variant_stock_json, {}),
          nextVariantStock: variantStock,
          prevStockQty: Math.max(0, Math.round(Number(existingRow.stock_qty) || 0)),
          nextStockQty: stockQty
        });

        await db.execute({
          sql: `UPDATE products SET cost_price = ?, stock_qty = ?, variant_stock_json = ?, unavailable_variants_json = ? WHERE id = ?`,
          args: [
            costPrice,
            stockQty,
            JSON.stringify(variantStock),
            JSON.stringify(nextUnavailable),
            productId
          ]
        });

        const [entriesRes, productsRes] = await Promise.all([
          db.execute(`SELECT * FROM accounting_entries ORDER BY created_at DESC LIMIT 1000`),
          db.execute(ACCOUNTING_PRODUCT_SELECT),
          bumpCatalogVersion(db)
        ]);
        const entries = entriesRes.rows.map(mapAccountingRow);
        const products = productsRes.rows.map(mapAccountingProductRow);
        const summary = computeAccountingSummary(entries, products);

        return res.status(200).json({
          ok: true,
          products,
          summary
        });
      }

      case 'sync_from_tg': {
        const existingRes = await db.execute(`SELECT * FROM products LIMIT 1000`);
        const existingProducts = existingRes.rows.map((row) =>
          mapProductRow(row, { includeInternal: true })
        );
        const { imported, updated, skippedCount } =
          await fetchChannelProductsToImport(existingProducts);

        const toWrite = [...imported, ...updated];
        let availableFlavorCount = 0;

        for (const p of toWrite) {
          const prevMap = sanitizeVariantStockMap(p.variantStock);
          const unavailSet = new Set(Array.isArray(p.unavailableVariants) ? p.unavailableVariants : []);
          const nextMap = {};

          for (const v of Array.isArray(p.variants) ? p.variants : []) {
            const prev = prevMap[v] || { qty: 0, cost: 0 };
            if (unavailSet.has(v)) {
              nextMap[v] = { qty: 0, cost: prev.cost || 0 };
            } else {
              availableFlavorCount += 1;
              nextMap[v] = {
                qty: prev.qty > 0 ? prev.qty : 1,
                cost: prev.cost || 0
              };
            }
          }
          p.variantStock = nextMap;
          p.stockQty = sumVariantStockQty(nextMap, p.stockQty);
        }

        const CHUNK_SIZE = 10;
        for (let i = 0; i < toWrite.length; i += CHUNK_SIZE) {
          const chunk = toWrite.slice(i, i + CHUNK_SIZE);
          const stmts = chunk.map((p) => buildProductStatement(p, { ignoreConflict: false }));
          if (stmts.length > 0) {
            await db.batch(stmts, 'write');
          }
        }

        const [entriesRes, productsRes] = await Promise.all([
          db.execute(`SELECT * FROM accounting_entries ORDER BY created_at DESC LIMIT 1000`),
          db.execute(ACCOUNTING_PRODUCT_SELECT),
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'accounting_sync_tg',
            details: {
              importedCount: imported.length,
              updatedCount: updated.length,
              skippedCount,
              availableFlavorCount
            }
          })
        ]);

        const entries = entriesRes.rows.map(mapAccountingRow);
        const products = productsRes.rows.map(mapAccountingProductRow);
        const summary = computeAccountingSummary(entries, products);

        return res.status(200).json({
          ok: true,
          importedCount: imported.length,
          updatedCount: updated.length,
          skippedCount,
          availableFlavorCount,
          products,
          summary
        });
      }

      default:
        return res.status(400).json({ ok: false, error: `Unknown accounting action: ${action}` });
    }
  } catch (err) {
    console.error('OXID Accounting API error:', err);
    return res.status(500).json({ ok: false, error: formatTursoError(err) });
  }
}
