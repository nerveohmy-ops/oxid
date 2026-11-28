// OXID Store Configuration & Catalog Schema
// Табачка OXID: жидкости, одноразки, POD-системы, картриджи, табак для кальяна, паучи

export const CATEGORIES = [
  { id: 'all', name: 'Все' },
  { id: 'liquids', name: 'Жидкости' },
  { id: 'disposables', name: 'Одноразки' },
  { id: 'pods', name: 'POD-системы' },
  { id: 'cartridges', name: 'Картриджи / Испар.' },
  { id: 'hookah', name: 'Табак и угли' },
  { id: 'snus', name: 'Снюс / Паучи' }
];

export const AVAILABILITY_OPTIONS = [
  { id: 'all', name: 'Все' },
  { id: 'in_stock', name: 'В наличии' },
  { id: 'pre_order', name: 'Под заказ' }
];

export const DEFAULT_VARIANTS = [
  '20 мг',
  '20 мг HARD',
  '50 мг',
  '0 мг',
  '0.6 Ом',
  '0.8 Ом',
  '1.0 Ом',
  '25 г',
  '100 г',
  '250 г',
  '1 шт',
  'Стандарт'
];

export const getCategoryName = (categoryId) =>
  CATEGORIES.find((c) => c.id === categoryId)?.name || categoryId || '';
