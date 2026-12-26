import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOrderStock, firstAvailableVariant, isAvailable } from '../lib/stock.js';
import { mapAccountingProductRow } from '../lib/turso.js';
import { reconcileCartWithProducts } from '../src/utils/store.js';

const row = { id: 'p', name: 'Test', availability: 'in_stock', stock_qty: 3,
  variants_json: '["A","B","C"]', unavailable_variants_json: '["C"]' };
const product = mapAccountingProductRow(row);
const line = (variant, quantity = 1) => ({ productId: 'p', variant, quantity });
const check = (p, ...lines) => checkOrderStock(lines, new Map([[p.id, p]]));

test('rejects unavailable, unknown, pre-order and empty products', () => {
  for (const variant of ['C', 'unknown', '', undefined]) {
    assert.ok(check(product, line('A'), line(variant)));
  }
  assert.ok(check(product, { ...line('A'), productId: 'deleted' }));
  assert.ok(check({ ...product, stockQty: 0 }, line('A')));
  assert.ok(check({ ...product, availability: 'pre_order' }, line('A')));
});

test('sums repeated lines and shared stock across variants', () => {
  assert.equal(check(product, line('A', 2), line('B')), null);
  assert.ok(check(product, line('A', 2), line('B', 2)));
  assert.ok(check(product, line('A', 2), line('A', 2)));
  for (const qty of [0, -1, 1.5, '2', null, 100]) assert.ok(check(product, line('A', qty)));
});

test('variant stock takes priority, including missing entries and manual exclusions', () => {
  const p = mapAccountingProductRow({ ...row, variant_stock_json: '{"A":0,"B":2,"C":3}' });
  assert.equal(firstAvailableVariant(p), 'B');
  assert.equal(check(p, line('B', 2)), null);
  assert.ok(check(p, line('B', 2), line('B')));
  assert.ok(check(p, line('A')));
  assert.ok(check(p, line('C')));
  assert.ok(check({ ...p, variantStock: { A: { qty: 5 } } }, line('B')));
});

test('public flags reconcile stale cart without exposing stock counts', () => {
  const fresh = { id: 'p', name: 'Test', availability: 'in_stock', price: 0,
    variants: ['A', 'B'], unavailableVariants: ['A'] };
  const cart = ['A', 'B', 'C'].map(variant => ({ product, variant, quantity: 1 }));
  assert.equal(isAvailable(fresh, 'B'), true);
  assert.deepEqual(reconcileCartWithProducts(cart, [fresh]).nextCart.map(i => i.variant), ['B']);
});
