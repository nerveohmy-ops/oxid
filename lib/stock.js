// Public products carry only availability flags. Warehouse rows also carry exact limits.
export function isAvailable(product, variant) {
  if (!product || product.availability !== 'in_stock' ||
      !product.variants?.includes(variant) || product.unavailableVariants?.includes(variant)) {
    return false;
  }
  if (product.stockQty !== undefined && !(product.stockQty > 0)) return false;
  const stock = product.variantStock;
  return !stock || !Object.keys(stock).length || stock[variant]?.qty > 0;
}

export function firstAvailableVariant(product) {
  return product?.variants?.find((variant) => isAvailable(product, variant));
}

// Validate against warehouse rows only. Count repeated lines and shared stock across flavors.
export function checkOrderStock(items, products) {
  const totals = new Map();
  for (const item of items) {
    const product = products.get(item?.productId);
    if (!product) return 'Товар больше не доступен. Обновите корзину.';
    const { variant, quantity } = item;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return 'Укажите количество от 1 до 99.';
    }
    const label = product.name + ' (' + variant + ')';
    if (!isAvailable(product, variant)) return label + ' — нет в наличии.';
    if (!totals.has(product.id)) totals.set(product.id, { total: 0, variants: new Map() });
    const usage = totals.get(product.id);
    usage.total += quantity;
    const count = (usage.variants.get(variant) || 0) + quantity;
    usage.variants.set(variant, count);
    if (!(usage.total <= product.stockQty) || count > product.variantStock?.[variant]?.qty) {
      return label + ' — недостаточно на складе. Уменьшите количество.';
    }
  }
  return null;
}
