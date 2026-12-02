// Shared referral level rules and discount helpers (server & client safe)

export const MIN_REFERRAL_ORDER_AMOUNT = 500;

export const REFERRAL_LEVELS = [
  { level: 0, minOrders: 0, discountPercent: 0, title: 'BASE' },
  { level: 1, minOrders: 1, discountPercent: 1, title: 'LVL 1' },
  { level: 2, minOrders: 3, discountPercent: 3, title: 'LVL 2' },
  { level: 3, minOrders: 7, discountPercent: 5, title: 'LVL 3' },
  { level: 4, minOrders: 10, discountPercent: 7, title: 'LVL 4' },
  { level: 5, minOrders: 15, discountPercent: 10, title: 'LVL 5 VIP' }
];

export function getLevelConfig(level) {
  const num = Math.max(0, Math.min(5, Math.round(Number(level) || 0)));
  return REFERRAL_LEVELS.find((l) => l.level === num) || REFERRAL_LEVELS[0];
}

export function computeEligibleLevel(qualifiedOrdersCount) {
  const count = Math.max(0, Math.floor(Number(qualifiedOrdersCount) || 0));
  let matched = REFERRAL_LEVELS[0];
  for (const cfg of REFERRAL_LEVELS) {
    if (count >= cfg.minOrders) matched = cfg;
  }
  return matched;
}

export function getNextLevelConfig(currentLevel) {
  const num = Math.max(0, Math.min(5, Math.round(Number(currentLevel) || 0)));
  return REFERRAL_LEVELS.find((l) => l.level === num + 1) || null;
}

export function computeProductEffectiveUnitPrice(product, confirmedLevel = 0) {
  const basePrice = Math.max(0, Math.round(Number(product?.price) || 0));
  if (basePrice <= 0) return { unitPrice: 0, isVipPrice: false, discountPercent: 0 };

  const lvlCfg = getLevelConfig(confirmedLevel);
  const discountedByLevel =
    lvlCfg.discountPercent > 0
      ? Math.max(1, Math.round(basePrice * (1 - lvlCfg.discountPercent / 100)))
      : basePrice;

  const vipPrice = Math.max(0, Math.round(Number(product?.vipPrice) || 0));
  if (confirmedLevel >= 5 && vipPrice > 0 && vipPrice < basePrice) {
    if (vipPrice <= discountedByLevel) {
      return {
        unitPrice: vipPrice,
        isVipPrice: true,
        discountPercent: Math.round(((basePrice - vipPrice) / basePrice) * 100)
      };
    }
  }

  return {
    unitPrice: discountedByLevel,
    isVipPrice: false,
    discountPercent: lvlCfg.discountPercent
  };
}

export function parseReferralStartParam(rawParam) {
  const str = String(rawParam || '').trim();
  const match = str.match(/^ref_(\d{4,15})$/i) || str.match(/^(\d{4,15})$/);
  if (!match) return 0;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}
