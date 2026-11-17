const { test } = require('node:test');
const assert = require('node:assert/strict');
const { BadRequestException } = require('@nestjs/common');
/*
 * Testing strategy (black-box: EP + BVA + Decision Table) - ProductManager create/edit/deleteMany/adjustStock/historyOf
 * category: BOOK | CD | DVD | NEWSPAPER (minimal valid fields each).  currentPrice vs originalValue=100000: 59999 | 60000 | 120000 | 120001.
 * invalid fields: blank description | impossible calendar date | empty authors | non-positive weight | array instead of one product.
 * delete: 1..10 products per request (10 ok, 11 rejected); daily quota 19+1 ok, 20+1 rejected; stock 0 -> delete, stock>0 -> deactivate.
 * stock adjustment: blank reason | would drop below held stock.  edit: valid single product; history survives deletion.
 */
const valid = (category = 'BOOK') => ({ title: 'Test', category, description: 'Test product', height: 20, width: 15, length: 2, weight: 0.5, barcode: 'TEST-001', originalValue: 100000, currentPrice: 100000, stockQuantity: 0, details: category === 'BOOK' ? { coverType: 'paperback', publisher: 'Publisher', publicationDate: '2026-01-01' } : category === 'CD' ? { recordLabel: 'Records', genre: 'Jazz' } : category === 'DVD' ? { discType: 'Blu-ray', director: 'Director', runtime: 90, studio: 'Studio', language: 'English', subtitles: 'Vietnamese' } : { editorInChief: 'Editor', publisher: 'Publisher', publicationDate: '2026-01-01' }, ...(category === 'BOOK' ? { authors: ['Author One', 'Author Two'] } : {}), ...(category === 'CD' ? { artists: ['Artist One', 'Artist Two'], tracks: [{ title: 'Track', length: 60 }] } : {}) });
function fixture({ products = [], used = 0, held = 0 } = {}) {
  const { ProductManager } = require('../dist/product-manager/products');
  const calls = [];
  const query = async (sql, params) => {
    calls.push({ sql, params: structuredClone(params) });
    if (sql.includes('"UserAccount"')) return { rows: [{ userId: 1, roleName: 'PRODUCT_MANAGER', status: 'ACTIVE' }], rowCount: 1 };
    if (sql.includes('SELECT') && sql.includes('"MediaProduct"')) return { rows: structuredClone(products), rowCount: products.length };
    if (sql.includes('"ProductDeletionQuota"') && sql.includes('SELECT')) return { rows: [{ deletedCount: used }], rowCount: 1 };
    if (sql.includes('"StockReservation"') && sql.includes('SELECT')) return { rows: [{ held }], rowCount: 1 };
    if (sql.includes('INSERT INTO "MediaProduct"')) return { rows: [{ productId: 100 }], rowCount: 1 };
    if (sql.includes('INSERT INTO "Author"')) return { rows: [{ authorId: 1 }], rowCount: 1 };
    if (sql.includes('INSERT INTO "Artist"')) return { rows: [{ artistId: 1 }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  };
  return { sut: new ProductManager({ transaction: work => work({ query }), pool: { query } }), calls };
}
for (const category of ['BOOK', 'CD', 'DVD', 'NEWSPAPER']) {
  // UC11 / SRS Table 19: EP minimal required fields for each subtype; optional fields omitted.
  test(`CUD-${category} ProductManager.create accepts minimal ${category} and records history`, async () => {
    const { sut, calls } = fixture();
    assert.equal((await sut.create(1, valid(category))).productId, 100);
    assert.ok(calls.some(c => c.sql.includes('INSERT INTO "ProductHistory"')));
  });
}
for (const [id, price, pass] of [['P59', 59999, false], ['P60', 60000, true], ['P120', 120000, true], ['P121', 120001, false]]) {
  // UC11 / OTH-06: BVA just below/at 60% and at/just above 120% original value.
  test(`CUD-${id} ProductManager.create price ${price} ${pass ? 'accepted' : 'rejected'}`, async () => {
    const { sut, calls } = fixture();
    if (pass) await sut.create(1, { ...valid(), currentPrice: price });
    else { await assert.rejects(() => sut.create(1, { ...valid(), currentPrice: price }), e => e instanceof BadRequestException && /giá/i.test(e.message)); assert.equal(calls.length, 0); }
  });
}
for (const [id, patch] of [['MISSING', { description: '' }], ['DATE', { details: { coverType: 'paperback', publisher: 'P', publicationDate: '2026-02-30' } }], ['AUTHORS', { authors: [] }], ['WEIGHT', { weight: 0 }]]) {
  // EP missing required text/credits, invalid calendar date, nonpositive physical measure.
  test(`CUD-${id} ProductManager.create rejects invalid product`, async () => {
    const { sut } = fixture(); await assert.rejects(() => sut.create(1, { ...valid(), ...patch }), e => e instanceof BadRequestException);
  });
}
// UC11: EP batch add forbidden; one product per operation.
test('CUD-BATCH ProductManager.create rejects an array', async () => {
  const { sut } = fixture(); await assert.rejects(() => sut.create(1, [valid()]), e => e instanceof BadRequestException);
});
// UC11: decision table stock=0 -> physical deletion; stock>0 -> deactivation, both audited.
test('CUD-DEL ProductManager.deleteMany deletes zero stock and deactivates stocked product', async () => {
  const { sut, calls } = fixture({ products: [{ productId: 1, stockQuantity: 0 }, { productId: 2, stockQuantity: 2 }] });
  const result = await sut.deleteMany(1, [1, 2]);
  assert.deepEqual(result, { deleted: [1], deactivated: [2] });
  assert.ok(calls.some(c => c.sql.includes('DELETE FROM "MediaProduct"') && c.params[0] === 1));
  assert.equal(calls.filter(c => c.sql.includes('INSERT INTO "ProductHistory"')).length, 2);
});
// BVA 10 products/request allowed; 11 rejected before transaction.
test('CUD-L10 ProductManager.deleteMany accepts ten products', async () => {
  const products = Array.from({ length: 10 }, (_, i) => ({ productId: i + 1, stockQuantity: 0 }));
  const { sut } = fixture({ products }); assert.equal((await sut.deleteMany(1, products.map(p => p.productId))).deleted.length, 10);
});
// BVA request size=11, exceeding the source-mandated maximum.
test('CUD-L11 ProductManager.deleteMany rejects eleven products', async () => {
  const { sut, calls } = fixture(); await assert.rejects(() => sut.deleteMany(1, Array.from({ length: 11 }, (_, i) => i + 1)), e => e instanceof BadRequestException); assert.equal(calls.length, 0);
});
// BVA daily count=19+1=20 accepted; isolated fixture per test.
test('CUD-D20 ProductManager.deleteMany permits the twentieth deletion', async () => {
  const { sut } = fixture({ used: 19, products: [{ productId: 1, stockQuantity: 0 }] }); await sut.deleteMany(1, [1]);
});
// BVA daily count=20+1=21 rejected; no deletion statement executed.
test('CUD-D21 ProductManager.deleteMany rejects the twenty-first deletion', async () => {
  const { sut, calls } = fixture({ used: 20, products: [{ productId: 1, stockQuantity: 0 }] });
  await assert.rejects(() => sut.deleteMany(1, [1]), /20/);
  assert.ok(!calls.some(c => c.sql.includes('DELETE FROM "MediaProduct"')));
});
// UC12: EP missing adjustment reason; reject without I/O.
test('CUD-STOCK ProductManager.adjustStock requires a reason', async () => {
  const { sut, calls } = fixture(); await assert.rejects(() => sut.adjustStock(1, 1, 2, ' '), e => e instanceof BadRequestException && /lý do/i.test(e.message)); assert.equal(calls.length, 0);
});
// UC12/UC08 concurrency: manual stock adjustment cannot consume units held by an active payment.
test('CUD-HELD ProductManager.adjustStock preserves held stock', async () => {
  const { sut } = fixture({ products: [{ productId: 1, stockQuantity: 5 }], held: 4 });
  await assert.rejects(() => sut.adjustStock(1, 1, -2, 'Damaged'), /giữ chỗ/);
});
// Characterization; UC11: edit one existing product, preserving stock and recording before/after history.
test('CUD-EDIT ProductManager.edit updates a valid single product and records history', async () => {
  const { sut, calls } = fixture({ products: [{ productId: 1, stockQuantity: 0, title: 'Old title' }] });
  assert.deepEqual(await sut.edit(1, 1, { ...valid(), title: 'New title' }), { productId: 1 });
  assert.ok(calls.some(c => c.sql.startsWith('UPDATE "MediaProduct"')));
  assert.ok(calls.some(c => c.sql.includes('INSERT INTO "ProductHistory"') && c.params[2] === 'EDIT'));
});
// Characterization; UC13: history can be queried by immutable ID even after the live product is absent.
test('CUD-HISTORY ProductManager.historyOf queries the immutable product ID snapshot', async () => {
  const { ProductManager } = require('../dist/product-manager/products');
  const history = [{ historyId: 2, productId: null, productIdSnapshot: 1, operationType: 'DELETE' }];
  const client = { query: async sql => ({ rows: sql.includes('"UserAccount"') ? [{ userId: 1, roleName: 'PRODUCT_MANAGER', status: 'ACTIVE' }] : history }) };
  assert.deepEqual(await new ProductManager({ transaction: work => work(client) }).historyOf(1, 1), history);
});
