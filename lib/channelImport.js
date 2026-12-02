// Server-side Telegram public channel scraper & parser for @oxidvapeshop

const CHANNEL_SLUG = 'oxidvapeshop';
const MAX_PAGES = 5;
const MAX_IMAGE_BYTES = 1400000;

const KNOWN_BRANDS = [
  'Vaporesso',
  'MONSTER VAPOR',
  'Lost Mary',
  'PODONKI',
  'DABBLER',
  'ARQA',
  'Fizzy',
  'WAKA',
  'AAOK',
  'HQD',
  'Brusko',
  'DUALL'
];

function decodeHtml(str) {
  return String(str || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function cleanLine(str) {
  return String(str || '')
    .replace(/[⚡️🔥☄️🔞🌐🔽⬇️🤩👑❌]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeProductKey(name) {
  return cleanLine(name)
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '');
}

function detectCategory(text) {
  const hay = text.toLowerCase();
  if (/картридж|испар|\d+(\.\d+)?\s*(ом|om)\b/i.test(hay)) return 'cartridges';
  if (/\bxros\b|\bpod\b|под-систем|подик|mini\b/i.test(hay)) return 'pods';
  if (/тяг|затяж|\bwaka\b|\bfizzy\b|\baaok\b|\bhqd\b|lost\s*mary|однораз/i.test(hay)) return 'disposables';
  if (/снюс|пауч|жеват/i.test(hay)) return 'snus';
  return 'liquids';
}

function detectBrand(title) {
  const lower = title.toLowerCase();
  for (const brand of KNOWN_BRANDS) {
    if (lower.includes(brand.toLowerCase())) {
      return brand;
    }
  }
  return '';
}

const NON_PRODUCT_RE =
  /@oxidvape_bot|t\.me\/oxidvapeshop|наш бот каталог|наш telegram-магазин|мы сделали покупки|в нашем боте вы можете|твоя атмосфера|все в наличии\s*🔥?$|^Channel (created|photo updated)|pinned «/i;

const PROMO_OR_ANNOUNCEMENT_TITLE_RE =
  /^(✦.*✦$|объявлен|новост|важн|розыгрыш|конкурс|график|режим работы|отзывы|доставк|наш бот|oxid vape shop\b)/i;

const GIVEAWAY_OR_RULE_RE =
  /розыгрыш|конкурс|итоги\s+(?:розыгрыша|конкурса)|победител|подпиш(?:ись|итесь)|сдела(?:й|ть)\s+репост|репост\s+поста|условия\s+участия|призов(?:ое|ые)\s+мест/i;

export function parseChannelPost(post) {
  const rawText = String(post.text || '').trim();
  if (!rawText) return null;

  // Reject system messages, bot promos, greetings, and announcements
  if (NON_PRODUCT_RE.test(rawText)) {
    return null;
  }

  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const rawFirstLine = lines[0];
  const title = cleanLine(rawFirstLine).slice(0, 160);
  if (!title || title.length < 3) return null;
  if (PROMO_OR_ANNOUNCEMENT_TITLE_RE.test(rawFirstLine) || PROMO_OR_ANNOUNCEMENT_TITLE_RE.test(title)) {
    return null;
  }

  const category = detectCategory(rawText);
  const brand = detectBrand(title) || detectBrand(rawText);

  const variants = [];
  const unavailableVariants = [];
  const compatModels = [];
  let hasExplicitOptionHeader = false;
  let sectionMode = 'variants';

  for (const line of lines.slice(1)) {
    if (/подойдут\s+на/i.test(line)) {
      sectionMode = 'compat';
      hasExplicitOptionHeader = true;
      continue;
    }
    if (/вкусы|расцветки|линейк|аромат/i.test(line)) {
      sectionMode = 'variants';
      hasExplicitOptionHeader = true;
      continue;
    }

    const m = line.match(/^\d+\s*(?:[.,)]\s*|\s+)(.+)$/);
    if (m) {
      const rawItem = m[1];
      const isOut = /❌/.test(rawItem);
      const val = cleanLine(rawItem).slice(0, 40);
      if (!val) continue;

      if (sectionMode === 'compat') {
        compatModels.push(val);
      } else {
        if (!variants.includes(val)) variants.push(val);
        if (isOut && !unavailableVariants.includes(val)) {
          unavailableVariants.push(val);
        }
      }
    }
  }

  // Cartridge / hardware spec extraction when numbered lines are compatible devices
  let hasHardwareSpec = false;
  if (category === 'cartridges' && variants.length === 0) {
    const specMatch = title.match(/(\d+(?:[.,]\d+)?)\s*(?:om|ом)\s*[-–]?\s*(\d+\s*мл)?/i);
    if (specMatch) {
      const ohm = `${specMatch[1].replace(',', '.')} Ом`;
      const ml = specMatch[2] ? ` · ${specMatch[2].replace(/\s+/g, ' ')}` : '';
      variants.push(`${ohm}${ml}`);
      hasHardwareSpec = true;
    }
  }

  // Parse price if present ("Цена: 500₽")
  let price = 0;
  const priceMatch = rawText.match(/цена\s*[:\-–]?\s*(\d[\d\s]{0,7})\s*(?:₽|руб|р)?/i);
  if (priceMatch) {
    const parsed = Number(priceMatch[1].replace(/\s+/g, ''));
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1000000) {
      price = Math.round(parsed);
    }
  }

  const hasOptions = variants.length > 0 || compatModels.length > 0;
  if (GIVEAWAY_OR_RULE_RE.test(rawText) && !(hasExplicitOptionHeader && price > 0)) {
    return null;
  }

  // Require real product structure so news/announcements/promos are never imported
  const hasProductCue =
    hasExplicitOptionHeader ||
    hasHardwareSpec ||
    (price > 0 && (hasOptions || Boolean(brand) || /\b(\d+\s*(?:мл|мг|%|тяг|om|ом|mah|w|вт))\b/i.test(rawText))) ||
    (variants.length >= 2 && (Boolean(post.photos?.length) || Boolean(brand)));

  if (!hasOptions && price === 0) {
    return null;
  }
  if (!hasProductCue) {
    return null;
  }

  const descriptionLines = lines
    .slice(1)
    .filter(
      (l) =>
        !/^\d+\s*(?:[.,)]\s*|\s+)/.test(l) &&
        !/стоимость и наличие|наличие\s+(вкусов\s+)?уточняйте|уточняйте у администратора|@shaamaannn|^🔞?\s*цена\s*:/i.test(l) &&
        !/^(🔥\s*)?(вкусы|расцветки|подойдут на)\s*:?$/i.test(l)
    )
    .map((l) => cleanLine(l))
    .filter(Boolean);

  const details = [];
  if (brand) details.push(`Бренд: ${brand}`);
  if (compatModels.length > 0) details.push(`Совместимость: ${compatModels.join(', ')}`);
  if (variants.length > 1) details.push(`Вариантов: ${variants.length}`);

  return {
    id: `oxid-tg-${post.id}`,
    name: title,
    brand,
    category,
    availability: 'in_stock',
    price,
    oldPrice: null,
    variants: variants.length > 0 ? variants.slice(0, 30) : ['Стандарт'],
    unavailableVariants: unavailableVariants.slice(0, 30),
    badge: '',
    photoUrl: post.photos?.[0] || '',
    description: descriptionLines.join('\n').slice(0, 2000),
    details,
    createdAt:
      post.date && Number.isFinite(Date.parse(post.date))
        ? new Date(post.date).toISOString()
        : new Date().toISOString()
  };
}

async function fetchImageAsDataUrl(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('https://')) return '';
  try {
    const res = await fetch(url, {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined
    });
    if (!res.ok) return '';
    const ct = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(ct)) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return '';
    return `data:${ct};base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

export async function fetchChannelProductsToImport(existingProducts = []) {
  const existingById = new Map(existingProducts.map((p) => [String(p.id), p]));
  const existingNames = new Set(existingProducts.map((p) => normalizeProductKey(p.name)));

  const postsById = new Map();
  let before = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = before
      ? `https://t.me/s/${CHANNEL_SLUG}?before=${before}`
      : `https://t.me/s/${CHANNEL_SLUG}`;
    const res = await fetch(url, {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined
    });
    if (!res.ok) break;
    const html = await res.text();
    const blocks = html.split('<div class="tgme_widget_message_wrap').slice(1);
    if (blocks.length === 0) break;

    let minId = Infinity;
    let added = 0;
    for (const block of blocks) {
      const idMatch = block.match(/data-post="oxidvapeshop\/(\d+)"/i);
      if (!idMatch) continue;
      const id = Number(idMatch[1]);
      if (id < minId) minId = id;

      const dateMatch = block.match(/datetime="([^"]+)"/);
      const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
      const text = textMatch ? decodeHtml(textMatch[1]) : '';

      const photos = [];
      const photoMatches = block.matchAll(
        /tgme_widget_message_photo_wrap[^>]*style="[^"]*background-image:url\('([^']+)'\)/g
      );
      for (const pm of photoMatches) photos.push(pm[1]);

      if (!postsById.has(id)) {
        postsById.set(id, { id, date: dateMatch?.[1] || '', text, photos });
        added++;
      }
    }

    if (!Number.isFinite(minId) || minId <= 1 || added === 0) break;
    before = minId;
  }

  const imported = [];
  const updated = [];
  let skippedCount = 0;

  const sortedPosts = Array.from(postsById.values()).sort((a, b) => a.id - b.id);
  for (const post of sortedPosts) {
    const parsed = parseChannelPost(post);
    if (!parsed) continue;

    const normName = normalizeProductKey(parsed.name);
    const existingMatch = existingById.get(parsed.id);

    if (existingMatch) {
      // Sync updated price, variants, unavailableVariants from edited channel post while preserving existing images/badge/createdAt
      const { photoUrl: _ignored, ...syncProduct } = parsed;
      syncProduct.images = Array.isArray(existingMatch.images) ? existingMatch.images : [];
      syncProduct.badge = existingMatch.badge || '';
      syncProduct.availability = existingMatch.availability || 'in_stock';
      syncProduct.vipPrice = existingMatch.vipPrice ?? null;
      syncProduct.costPrice = Math.max(0, Math.round(Number(existingMatch.costPrice) || 0));
      syncProduct.stockQty = Math.max(0, Math.round(Number(existingMatch.stockQty) || 0));
      syncProduct.variantStock =
        existingMatch.variantStock && typeof existingMatch.variantStock === 'object'
          ? existingMatch.variantStock
          : {};
      syncProduct.createdAt = existingMatch.createdAt || parsed.createdAt;
      if (syncProduct.images.length === 0 && parsed.photoUrl) {
        const dataUrl = await fetchImageAsDataUrl(parsed.photoUrl);
        if (dataUrl) syncProduct.images = [dataUrl];
      }
      updated.push(syncProduct);
      continue;
    }

    if (normName && existingNames.has(normName)) {
      skippedCount += 1;
      continue;
    }

    const dataUrl = parsed.photoUrl ? await fetchImageAsDataUrl(parsed.photoUrl) : '';
    const { photoUrl: _ignored, ...cleanProduct } = parsed;
    cleanProduct.images = dataUrl ? [dataUrl] : [];
    cleanProduct.badge = 'new';

    existingById.set(cleanProduct.id, cleanProduct);
    if (normName) existingNames.add(normName);
    imported.push(cleanProduct);
  }

  return { imported, updated, skippedCount };
}
