import { checkOrderStock } from '../lib/stock.js';
// Orders & Referral Tree endpoint: GET/POST /api/orders
import { authenticateRequest, getAdminInitDataMaxAgeSec, getBotToken, ROLES } from '../lib/auth.js';
import { getClientIpHash, checkRateLimit } from '../lib/rateLimit.js';
import {
  ALLOWED_PAYMENT_METHODS,
  isTursoConfigured,
  getTursoDb,
  formatTursoError,
  mapAccountingProductRow,
  mapOrderRow,
  buildAccountingStatement,
  sanitizeVariantStockMap,
  sumVariantStockQty,
  syncUnavailableVariantsWithStock,
  readSettings,
  resolveAccountingChatId,
  upsertUserProfile,
  readViewerProfile,
  recordAuditLog,
  bumpCatalogVersion,
  bumpStaffVersion
} from '../lib/turso.js';
import {
  MIN_REFERRAL_ORDER_AMOUNT,
  computeEligibleLevel,
  computeProductEffectiveUnitPrice,
  getLevelConfig,
  parseReferralStartParam
} from '../lib/referrals.js';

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
  if (first) return first;
  if (user?.id) return `ID ${user.id}`;
  return 'Админ';
}

async function notifyGroup(chatId, text) {
  const token = getBotToken();
  if (!token || !chatId) return { notified: false };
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
    return { notified: res.ok };
  } catch {
    return { notified: false };
  }
}

export function buildReferralTree(usersRows = [], orderRows = []) {
  const usersById = new Map();
  for (const r of usersRows) {
    const tgId = Number(r.tg_id) || 0;
    if (!tgId) continue;
    usersById.set(tgId, {
      tgId,
      username: r.username || '',
      firstName: r.first_name || '',
      referredBy:
        r.referred_by !== null && r.referred_by !== undefined ? Number(r.referred_by) || null : null,
      confirmedLevel: Math.max(0, Math.min(5, Math.round(Number(r.confirmed_level) || 0))),
      createdAt: r.created_at || ''
    });
  }

  const orders = orderRows.map(mapOrderRow);
  const ordersByUser = new Map();
  for (const o of orders) {
    if (!ordersByUser.has(o.tgId)) ordersByUser.set(o.tgId, []);
    ordersByUser.get(o.tgId).push(o);
  }

  const childrenByParent = new Map();
  for (const u of usersById.values()) {
    if (u.referredBy && u.referredBy !== u.tgId) {
      if (!childrenByParent.has(u.referredBy)) childrenByParent.set(u.referredBy, []);
      childrenByParent.get(u.referredBy).push(u);
    }
  }

  const parentIds = new Set([...childrenByParent.keys()]);
  for (const u of usersById.values()) {
    if (u.confirmedLevel > 0) parentIds.add(u.tgId);
  }

  const parents = [];
  for (const parentId of parentIds) {
    const parentUser = usersById.get(parentId) || {
      tgId: parentId,
      username: '',
      firstName: '',
      referredBy: null,
      confirmedLevel: 0,
      createdAt: ''
    };
    const rawChildren = childrenByParent.get(parentId) || [];

    let qualifiedOrdersCount = 0;
    let totalReferralRevenue = 0;
    let sameDayMultiOrderWarning = false;

    const children = rawChildren.map((child) => {
      const childOrders = ordersByUser.get(child.tgId) || [];
      const dayCounts = {};
      for (const ord of childOrders) {
        if (ord.status === 'completed' && ord.referralCounted) {
          qualifiedOrdersCount += 1;
          totalReferralRevenue += ord.totalAmount;
          const dayKey = String(ord.createdAt || '').slice(0, 10);
          if (dayKey) {
            dayCounts[dayKey] = (dayCounts[dayKey] || 0) + 1;
            if (dayCounts[dayKey] >= 2) sameDayMultiOrderWarning = true;
          }
        }
      }
      return {
        tgId: child.tgId,
        username: child.username,
        firstName: child.firstName,
        createdAt: child.createdAt,
        orders: childOrders
      };
    });

    const eligibleCfg = computeEligibleLevel(qualifiedOrdersCount);
    const confirmedCfg = getLevelConfig(parentUser.confirmedLevel);

    parents.push({
      tgId: parentId,
      username: parentUser.username,
      firstName: parentUser.firstName,
      confirmedLevel: confirmedCfg.level,
      confirmedDiscountPercent: confirmedCfg.discountPercent,
      eligibleLevel: eligibleCfg.level,
      eligibleDiscountPercent: eligibleCfg.discountPercent,
      needsApproval: eligibleCfg.level > confirmedCfg.level,
      qualifiedOrdersCount,
      totalReferralRevenue,
      sameDayMultiOrderWarning,
      invitedCount: children.length,
      children
    });
  }

  parents.sort((a, b) => {
    if (a.needsApproval !== b.needsApproval) return a.needsApproval ? -1 : 1;
    if (b.qualifiedOrdersCount !== a.qualifiedOrdersCount) {
      return b.qualifiedOrdersCount - a.qualifiedOrdersCount;
    }
    return b.confirmedLevel - a.confirmedLevel;
  });

  const enrichedOrders = orders.map((o) => {
    const refUser = o.referrerId ? usersById.get(o.referrerId) : null;
    return {
      ...o,
      referrerUsername: refUser?.username || ''
    };
  });

  return { orders: enrichedOrders, referralTree: parents };
}

async function fetchAdminOrdersPayload(db) {
  const [ordersRes, usersRes] = await Promise.all([
    db.execute(`SELECT * FROM orders ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 500`),
    db.execute(`SELECT * FROM users ORDER BY updated_at DESC LIMIT 1000`)
  ]);
  return buildReferralTree(usersRes.rows, ordersRes.rows);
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
  const ipRl = checkRateLimit(`orders:ip:${ipHash}`, { windowMs: 60000, max: 240 });
  if (!ipRl.allowed) {
    res.setHeader('Retry-After', String(Math.ceil(ipRl.retryAfterMs / 1000)));
    return res.status(429).json({ ok: false, error: 'Слишком много запросов. Попробуйте позже.' });
  }

  const auth = authenticateRequest(req, { maxAgeSec: getAdminInitDataMaxAgeSec() });
  if (!auth.ok) {
    return res.status(401).json({
      ok: false,
      error: 'Сессия Telegram недействительна — переоткройте мини-апп заново'
    });
  }

  const viewerId = Number(auth.user?.id) || 0;
  const isAdmin = auth.role === ROLES.ADMIN;
  const actorLabel = formatActorLabel(auth.user);

  try {
    const db = await getTursoDb();

    if (req.method === 'GET') {
      if (!isAdmin) {
        return res.status(403).json({ ok: false, error: 'Доступ только для администраторов' });
      }
      const data = await fetchAdminOrdersPayload(db);
      return res.status(200).json({ ok: true, ...data });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const { action, payload } = body;

    if (typeof action !== 'string') {
      return res.status(400).json({ ok: false, error: 'Missing action' });
    }

    // Buyer action: create_order
    if (action === 'create_order') {
      if (!viewerId) {
        return res.status(401).json({ ok: false, error: 'Откройте магазин внутри Telegram' });
      }
      if (!isPlainObject(payload) || !Array.isArray(payload.items) || payload.items.length === 0) {
        return res.status(400).json({ ok: false, error: 'Корзина пуста' });
      }
      if (payload.items.length > 30) {
        return res.status(400).json({ ok: false, error: 'Слишком много позиций в заказе' });
      }

      const refFromPayload = parseReferralStartParam(payload.referralId || '');
      const userRow = await upsertUserProfile(db, {
        tgId: viewerId,
        username: auth.user?.username || '',
        firstName: auth.user?.first_name || '',
        referredBy: refFromPayload
      });

      const confirmedLevel = Math.max(0, Math.min(5, Math.round(Number(userRow?.confirmed_level) || 0)));
      const levelCfg = getLevelConfig(confirmedLevel);
      const referrerId =
        userRow?.referred_by !== null && userRow?.referred_by !== undefined
          ? Number(userRow.referred_by) || null
          : null;

      const productsRes = await db.execute(
        `SELECT id, name, brand, category, availability, price, vip_price, cost_price, stock_qty, variants_json, unavailable_variants_json, variant_stock_json FROM products LIMIT 1000`
      );
      const productsById = new Map();
      for (const r of productsRes.rows) {
        const mapped = mapAccountingProductRow(r);
        const rawVip = r.vip_price !== null && r.vip_price !== undefined ? Number(r.vip_price) : null;
        mapped.vipPrice = rawVip && rawVip > 0 && rawVip < mapped.price ? rawVip : null;
        productsById.set(mapped.id, mapped);
      }

      const stockError = checkOrderStock(payload.items, productsById);
      if (stockError) return res.status(409).json({ ok: false, error: stockError });

      const orderItems = [];
      let subtotal = 0;
      let totalAmount = 0;

      for (const { productId, variant, quantity: qty } of payload.items) {
        const prod = productsById.get(productId);
        const baseUnitPrice = Math.max(0, Math.round(Number(prod.price) || 0));
        const { unitPrice: finalUnitPrice, isVipPrice } = computeProductEffectiveUnitPrice(
          prod,
          confirmedLevel
        );
        const baseLine = baseUnitPrice * qty;
        const finalLine = finalUnitPrice * qty;

        subtotal += baseLine;
        totalAmount += finalLine;
        orderItems.push({
          productId: prod.id,
          name: prod.name,
          brand: prod.brand || '',
          variant,
          quantity: qty,
          unitPrice: baseUnitPrice,
          finalUnitPrice,
          isVipPrice,
          lineTotal: finalLine
        });
      }

      if (orderItems.length === 0) {
        return res.status(400).json({ ok: false, error: 'Не найдены выбранные товары' });
      }

      const discountAmount = Math.max(0, subtotal - totalAmount);
      const comment = typeof payload.comment === 'string' ? payload.comment.trim().slice(0, 300) : '';
      const shortNum = Math.floor(1000 + Math.random() * 9000);
      const orderId = `OX-${shortNum}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
      const createdAt = new Date().toISOString();

      await db.execute({
        sql: `INSERT INTO orders (
          id, tg_id, username, first_name, referrer_id, items_json,
          subtotal, discount_percent, discount_amount, total_amount, applied_level,
          comment, status, referral_counted, accounting_recorded, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?)`,
        args: [
          orderId,
          viewerId,
          String(auth.user?.username || '').trim().replace(/^@+/, '').slice(0, 64),
          String(auth.user?.first_name || '').trim().slice(0, 80),
          referrerId,
          JSON.stringify(orderItems),
          subtotal,
          levelCfg.discountPercent,
          discountAmount,
          totalAmount,
          confirmedLevel,
          comment,
          createdAt
        ]
      });

      const settings = await readSettings(db);
      const chatId = resolveAccountingChatId(settings);
      if (chatId) {
        const buyerName = auth.user?.username
          ? `@${auth.user.username}`
          : `${auth.user?.first_name || 'Покупатель'} (ID ${viewerId})`;
        const lines = [
          `🛍 <b>Новый заказ #${escapeHtml(orderId)}</b>`,
          `• Покупатель: <b>${escapeHtml(buyerName)}</b> (<code>${viewerId}</code>)`,
          ...orderItems.map(
            (i) =>
              `• ${escapeHtml(i.name)} (${escapeHtml(i.variant)}) × ${i.quantity} = ${escapeHtml(
                i.lineTotal > 0 ? formatRub(i.lineTotal) : 'по запросу'
              )}`
          ),
          `• Итого: <b>${escapeHtml(totalAmount > 0 ? formatRub(totalAmount) : 'по запросу')}</b>` +
            (discountAmount > 0 ? ` (скидка LVL ${confirmedLevel}: -${escapeHtml(formatRub(discountAmount))})` : '')
        ];
        if (comment) lines.push(`• Комментарий: <i>${escapeHtml(comment)}</i>`);
        await notifyGroup(chatId, lines.join('\n'));
      }

      const [, viewerProfile] = await Promise.all([
        bumpStaffVersion(db),
        readViewerProfile(db, viewerId)
      ]);
      return res.status(200).json({
        ok: true,
        order: {
          id: orderId,
          tgId: viewerId,
          items: orderItems,
          subtotal,
          discountPercent: levelCfg.discountPercent,
          discountAmount,
          totalAmount,
          appliedLevel: confirmedLevel,
          status: 'pending',
          createdAt
        },
        viewerProfile
      });
    }

    // All remaining actions are Admin-only
    if (!isAdmin) {
      return res.status(403).json({ ok: false, error: 'Недостаточно прав' });
    }

    const actor = {
      id: viewerId,
      username: String(auth.user?.username || ''),
      role: auth.role
    };

    switch (action) {
      case 'confirm_order': {
        const orderId = typeof payload?.orderId === 'string' ? payload.orderId.trim() : '';
        if (!orderId) {
          return res.status(400).json({ ok: false, error: 'Не указан ID заказа' });
        }

        const orderRes = await db.execute({
          sql: `SELECT * FROM orders WHERE id = ? LIMIT 1`,
          args: [orderId]
        });
        if (!orderRes.rows[0]) {
          return res.status(404).json({ ok: false, error: 'Заказ не найден' });
        }
        const order = mapOrderRow(orderRes.rows[0]);
        if (order.status === 'completed') {
          return res.status(400).json({ ok: false, error: 'Заказ уже подтверждён' });
        }

        const paymentMethod = ALLOWED_PAYMENT_METHODS.includes(payload?.paymentMethod)
          ? payload.paymentMethod
          : 'cash';
        const holder =
          typeof payload?.holder === 'string' && payload.holder.trim()
            ? payload.holder.trim().slice(0, 80)
            : actorLabel;
        const overrideAmount = Number(payload?.actualTotalAmount);
        const effectiveTotal =
          Number.isFinite(overrideAmount) && overrideAmount > 0
            ? Math.round(overrideAmount)
            : order.totalAmount;

        // Safeguard #1: referral counts ONLY if referrerId exists AND order amount >= MIN_REFERRAL_ORDER_AMOUNT (500)
        const referralCounted =
          order.referrerId && effectiveTotal >= MIN_REFERRAL_ORDER_AMOUNT ? 1 : 0;
        const resolvedAt = new Date().toISOString();

        const stmts = [
          {
            sql: `UPDATE orders
                  SET status = 'completed',
                      total_amount = ?,
                      referral_counted = ?,
                      accounting_recorded = 1,
                      resolved_at = ?,
                      resolved_by = ?
                  WHERE id = ?`,
            args: [effectiveTotal, referralCounted, resolvedAt, actorLabel, orderId]
          }
        ];

        // Record sale per item in accounting_entries & decrement variantStock
        const prodRowsRes = await db.execute(
          `SELECT id, name, brand, availability, price, cost_price, stock_qty, variants_json, unavailable_variants_json, variant_stock_json FROM products LIMIT 1000`
        );
        const prodById = new Map();
        for (const r of prodRowsRes.rows) {
          prodById.set(r.id, mapAccountingProductRow(r));
        }

        const stockError = checkOrderStock(order.items, prodById);
        if (stockError) return res.status(409).json({ ok: false, error: stockError });

        const buyerTag = order.username ? `@${order.username}` : `ID ${order.tgId}`;
        const rawItemsTotal = order.items.reduce((s, it) => s + Math.max(0, Number(it.lineTotal) || 0), 0);
        let allocatedSoFar = 0;

        for (let i = 0; i < order.items.length; i += 1) {
          const item = order.items[i];
          const prod = prodById.get(item.productId);
          const qty = Math.max(1, Math.round(Number(item.quantity) || 1));

          let itemAmount = 0;
          if (i === order.items.length - 1) {
            itemAmount = Math.max(0, effectiveTotal - allocatedSoFar);
          } else if (rawItemsTotal > 0) {
            itemAmount = Math.round((Math.max(0, Number(item.lineTotal) || 0) / rawItemsTotal) * effectiveTotal);
          }
          allocatedSoFar += itemAmount;

          let unitCost = 0;
          if (prod) {
            const prevVStock = sanitizeVariantStockMap(prod.variantStock);
            const prevStockQty = prod.stockQty || 0;
            const vStock = sanitizeVariantStockMap(prevVStock);
            const hasVarMap = Object.keys(vStock).length > 0;
            const vCost = item.variant && vStock[item.variant]?.cost ? vStock[item.variant].cost : 0;
            unitCost = vCost > 0 ? vCost : prod.costPrice || 0;

            let nextStockQty = prevStockQty;
            if (item.variant && (hasVarMap || vStock[item.variant] !== undefined)) {
              const cur = vStock[item.variant] || { qty: 0, cost: unitCost };
              vStock[item.variant] = { qty: Math.max(0, (cur.qty || 0) - qty), cost: cur.cost || 0 };
              nextStockQty = sumVariantStockQty(vStock);
            } else {
              nextStockQty = Math.max(0, nextStockQty - qty);
            }
            const nextUnavailable = syncUnavailableVariantsWithStock({
              variants: prod.variants,
              unavailableVariants: prod.unavailableVariants,
              prevVariantStock: prevVStock,
              nextVariantStock: vStock,
              prevStockQty,
              nextStockQty
            });
            prod.variantStock = vStock;
            prod.stockQty = nextStockQty;
            prod.unavailableVariants = nextUnavailable;

            stmts.push({
              sql: `UPDATE products SET stock_qty = ?, variant_stock_json = ?, unavailable_variants_json = ? WHERE id = ?`,
              args: [nextStockQty, JSON.stringify(vStock), JSON.stringify(nextUnavailable), prod.id]
            });
          }

          if (itemAmount > 0) {
            stmts.push(
              buildAccountingStatement({
                id: `acc-${orderId}-${i + 1}`,
                entryType: 'sale',
                amount: itemAmount,
                quantity: qty,
                unitPrice: Math.round(itemAmount / qty),
                unitCost,
                productId: item.productId || '',
                productName: prod
                  ? `${prod.brand ? `${prod.brand} · ` : ''}${prod.name}`
                  : item.name || '',
                variant: item.variant || '',
                paymentMethod,
                holder,
                note: `Заказ #${orderId} (${buyerTag})`,
                actorId: actor.id,
                actorUsername: actorLabel,
                createdAt: resolvedAt
              })
            );
          }
        }

        await db.batch(stmts, 'write');

        const [adminData, settings] = await Promise.all([
          fetchAdminOrdersPayload(db),
          readSettings(db),
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'confirm_order',
            targetId: orderId,
            details: { effectiveTotal, referralCounted, paymentMethod, holder }
          })
        ]);

        const chatId = resolveAccountingChatId(settings);
        if (chatId) {
          const refNote = referralCounted
            ? ` · ✅ Засчитан в рефку (от ${MIN_REFERRAL_ORDER_AMOUNT} ₽)`
            : order.referrerId
              ? ` · ℹ️ Ниже ${MIN_REFERRAL_ORDER_AMOUNT} ₽ (в рефку не идёт)`
              : '';
          await notifyGroup(
            chatId,
            `✅ <b>Заказ #${escapeHtml(orderId)} выдан: +${escapeHtml(formatRub(effectiveTotal))}</b>\n` +
              `• Покупатель: <b>${escapeHtml(buyerTag)}</b> · Принял: <b>${escapeHtml(holder)}</b>${refNote}`
          );
        }

        return res.status(200).json({ ok: true, ...adminData });
      }

      case 'cancel_order': {
        const orderId = typeof payload?.orderId === 'string' ? payload.orderId.trim() : '';
        if (!orderId) {
          return res.status(400).json({ ok: false, error: 'Не указан ID заказа' });
        }
        const resolvedAt = new Date().toISOString();
        await db.execute({
          sql: `UPDATE orders SET status = 'cancelled', resolved_at = ?, resolved_by = ? WHERE id = ? AND status = 'pending'`,
          args: [resolvedAt, actorLabel, orderId]
        });
        const [adminData] = await Promise.all([
          fetchAdminOrdersPayload(db),
          bumpStaffVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'cancel_order',
            targetId: orderId
          })
        ]);
        return res.status(200).json({ ok: true, ...adminData });
      }

      case 'approve_referral_level': {
        const targetTgId = Number(payload?.tgId);
        const level = Math.max(0, Math.min(5, Math.round(Number(payload?.level) || 0)));
        if (!Number.isSafeInteger(targetTgId) || targetTgId <= 0) {
          return res.status(400).json({ ok: false, error: 'Некорректный ID пользователя' });
        }

        await db.execute({
          sql: `UPDATE users SET confirmed_level = ?, updated_at = ? WHERE tg_id = ?`,
          args: [level, new Date().toISOString(), targetTgId]
        });

        const [adminData] = await Promise.all([
          fetchAdminOrdersPayload(db),
          bumpCatalogVersion(db),
          recordAuditLog(db, {
            actor,
            action: 'approve_referral_level',
            targetId: String(targetTgId),
            details: { level }
          })
        ]);
        return res.status(200).json({ ok: true, ...adminData });
      }

      default:
        return res.status(400).json({ ok: false, error: `Unknown orders action: ${action}` });
    }
  } catch (err) {
    console.error('OXID Orders API error:', err);
    return res.status(500).json({ ok: false, error: formatTursoError(err) });
  }
}
