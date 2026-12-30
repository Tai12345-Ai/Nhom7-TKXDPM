const { test } = require('node:test');
const assert = require('node:assert/strict');
const { InvalidInputException } = require('../dist/exceptions/aims.exceptions');
/*
 * Testing strategy (black-box: EP + BVA + Decision Table) - ProductManagementController addProduct/updateProduct/removeProducts/adjustStock/getProductHistory
 * category: BOOK | CD | DVD | NEWSPAPER (minimal valid fields each).  currentPrice vs originalValue=100000: 59999 | 60000 | 120000 | 120001.
 * invalid fields: blank description | impossible calendar date | empty authors | non-positive weight | array instead of one product.
 * delete: 1..10 products per request (10 ok, 11 rejected); daily quota 19+1 ok, 20+1 rejected; stock 0 -> delete, stock>0 -> deactivate.
 * stock adjustment: blank reason | would drop below held stock.  edit: valid single product; history survives deletion.
 */
const valid = (category = 'BOOK') => ({ title: 'Test', category, description: 'Test product', height: 20, width: 15, length: 2, weight: 0.5, barcode: 'TEST-001', originalValue: 100000, currentPrice: 100000, stockQuantity: 0, details: category === 'BOOK' ? { coverType: 'paperback', publisher: 'Publisher', publicationDate: '2026-01-01' } : category === 'CD' ? { recordLabel: 'Records', genre: 'Jazz' } : category === 'DVD' ? { discType: 'Blu-ray', director: 'Director', runtime: 90, studio: 'Studio', language: 'English', subtitles: 'Vietnamese' } : { editorInChief: 'Editor', publisher: 'Publisher', publicationDate: '2026-01-01' }, ...(category === 'BOOK' ? { authors: ['Author One', 'Author Two'] } : {}), ...(category === 'CD' ? { artists: ['Artist One', 'Artist Two'], tracks: [{ title: 'Track', length: 60 }] } : {}) });
function fixture({ products = [], used = 0, held = 0 } = {}) {
  const { ProductManagementController } = require('../dist/manager/product-management.controller');
  const { ProductDetailsReader } = require('../dist/products/product-details.reader');
  const { defaultMediaDetailsLoaders } = require('../dist/products/media-details.loader');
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
  const db = { transaction: work => work({ query }), query };
  return { sut: new ProductManagementController(db, new ProductDetailsReader(db, defaultMediaDetailsLoaders())), calls };
}
for (const category of ['BOOK', 'CD', 'DVD', 'NEWSPAPER']) {
  // UC11 / SRS Table 19: EP minimal required fields for each subtype; optional fields omitted.
  test(`CUD-${category} ProductManagementController.addProduct accepts minimal ${category} and records history`, async () => {
    const { sut, calls } = fixture();
    assert.equal((await sut.addProduct(1, valid(category))).productId, 100);
    assert.ok(calls.some(c => c.sql.includes('INSERT INTO "ProductHistory"')));
  });
}
for (const [id, price, pass] of [['P59', 59999, false], ['P60', 60000, true], ['P120', 120000, true], ['P121', 120001, false]]) {
  // UC11 / OTH-06: BVA just below/at 60% and at/just above 120% original value.
  test(`CUD-${id} ProductManagementController.addProduct price ${price} ${pass ? 'accepted' : 'rejected'}`, async () => {
    const { sut, calls } = fixture();
    if (pass) await sut.addProduct(1, { ...valid(), currentPrice: price });
    else { await assert.rejects(() => sut.addProduct(1, { ...valid(), currentPrice: price }), e => e instanceof InvalidInputException && /giá/i.test(e.message)); assert.equal(calls.length, 0); }
  });
}
for (const [id, patch] of [['MISSING', { description: '' }], ['DATE', { details: { coverType: 'paperback', publisher: 'P', publicationDate: '2026-02-30' } }], ['AUTHORS', { authors: [] }], ['WEIGHT', { weight: 0 }]]) {
  // EP missing required text/credits, invalid calendar date, nonpositive physical measure.
  test(`CUD-${id} ProductManagementController.addProduct rejects invalid product`, async () => {
    const { sut } = fixture(); await assert.rejects(() => sut.addProduct(1, { ...valid(), ...patch }), e => e instanceof InvalidInputException);
  });
}
// UC11: EP batch add forbidden; one product per operation.
test('CUD-BATCH ProductManagementController.addProduct rejects an array', async () => {
  const { sut } = fixture(); await assert.rejects(() => sut.addProduct(1, [valid()]), e => e instanceof InvalidInputException);
});
// UC11: decision table stock=0 -> physical deletion; stock>0 -> deactivation, both audited.
test('CUD-DEL ProductManagementController.removeProducts deletes zero stock and deactivates stocked product', async () => {
  const { sut, calls } = fixture({ products: [{ productId: 1, stockQuantity: 0 }, { productId: 2, stockQuantity: 2 }] });
  const result = await sut.removeProducts(1, [1, 2]);
  assert.deepEqual(result, { deleted: [1], deactivated: [2] });
  assert.ok(calls.some(c => c.sql.includes('DELETE FROM "MediaProduct"') && c.params[0] === 1));
  assert.equal(calls.filter(c => c.sql.includes('INSERT INTO "ProductHistory"')).length, 2);
});
// BVA 10 products/request allowed; 11 rejected before transaction.
test('CUD-L10 ProductManagementController.removeProducts accepts ten products', async () => {
  const products = Array.from({ length: 10 }, (_, i) => ({ productId: i + 1, stockQuantity: 0 }));
  const { sut } = fixture({ products }); assert.equal((await sut.removeProducts(1, products.map(p => p.productId))).deleted.length, 10);
});
// BVA request size=11, exceeding the source-mandated maximum.
test('CUD-L11 ProductManagementController.removeProducts rejects eleven products', async () => {
  const { sut, calls } = fixture(); await assert.rejects(() => sut.removeProducts(1, Array.from({ length: 11 }, (_, i) => i + 1)), e => e instanceof InvalidInputException); assert.equal(calls.length, 0);
});
// BVA daily count=19+1=20 accepted; isolated fixture per test.
test('CUD-D20 ProductManagementController.removeProducts permits the twentieth deletion', async () => {
  const { sut } = fixture({ used: 19, products: [{ productId: 1, stockQuantity: 0 }] }); await sut.removeProducts(1, [1]);
});
// BVA daily count=20+1=21 rejected; no deletion statement executed.
test('CUD-D21 ProductManagementController.removeProducts rejects the twenty-first deletion', async () => {
  const { sut, calls } = fixture({ used: 20, products: [{ productId: 1, stockQuantity: 0 }] });
  await assert.rejects(() => sut.removeProducts(1, [1]), /20/);
  assert.ok(!calls.some(c => c.sql.includes('DELETE FROM "MediaProduct"')));
});
// UC12: EP missing adjustment reason; reject without I/O.
test('CUD-STOCK ProductManagementController.adjustStock requires a reason', async () => {
  const { sut, calls } = fixture(); await assert.rejects(() => sut.adjustStock(1, 1, 2, ' '), e => e instanceof InvalidInputException && /lý do/i.test(e.message)); assert.equal(calls.length, 0);
});
// UC12/UC08 concurrency: manual stock adjustment cannot consume units held by an active payment.
test('CUD-HELD ProductManagementController.adjustStock preserves held stock', async () => {
  const { sut } = fixture({ products: [{ productId: 1, stockQuantity: 5 }], held: 4 });
  await assert.rejects(() => sut.adjustStock(1, 1, -2, 'Damaged'), /giữ chỗ/);
});
// Characterization; UC11: edit one existing product, preserving stock and recording before/after history.
test('CUD-EDIT ProductManagementController.updateProduct updates a valid single product and records history', async () => {
  const { sut, calls } = fixture({ products: [{ productId: 1, category: 'CD', stockQuantity: 0, title: 'Old title' }] });
  assert.deepEqual(await sut.updateProduct(1, 1, { ...valid(), title: 'New title' }), { productId: 1 });
  assert.ok(calls.some(c => c.sql.startsWith('UPDATE "MediaProduct"')));
  assert.ok(calls.some(c => c.sql.includes('INSERT INTO "ProductHistory"') && c.params[2] === 'EDIT'));
  // Đổi CD thành sách: chỉ dọn bảng riêng của loại cũ.
  assert.ok(calls.some(c => c.sql.includes('DELETE FROM "CD"'))); assert.ok(!calls.some(c => c.sql.includes('DELETE FROM "DVD"')));
});
// Characterization; UC13: history can be queried by immutable ID even after the live product is absent.
test('CUD-HISTORY ProductManagementController.getProductHistory queries the immutable product ID snapshot', async () => {
  const { ProductManagementController } = require('../dist/manager/product-management.controller');
  const history = [{ historyId: 2, productId: null, productIdSnapshot: 1, operationType: 'DELETE' }];
  const client = { query: async sql => ({ rows: sql.includes('"UserAccount"') ? [{ userId: 1, roleName: 'PRODUCT_MANAGER', status: 'ACTIVE' }] : history }) };
  assert.deepEqual(await new ProductManagementController({ transaction: work => work(client) }).getProductHistory(1, 1), history);
});
// UC11: chuẩn hóa khoảng trắng/hoa thường, giới hạn kích thước và thông báo bằng tiếng Việt.
test('CUD-NORMALIZE normalizeProduct trims identity fields and validateProduct explains errors in Vietnamese', () => {
  const { normalizeProduct, validateProduct } = require('../dist/manager/product-validation');
  const input = { title: ' T ', category: 'BOOK', description: 'D', height: 1, width: 1, length: 1, weight: 1, barcode: ' 123 ', originalValue: 1000, currentPrice: 1000, stockQuantity: 1, details: { coverType: 'Paperback', publisher: 'P', publicationDate: '2026-01-01' } };
  const clean = normalizeProduct(input); assert.equal(clean.barcode, '123'); assert.equal(clean.title, 'T'); assert.equal(clean.details.coverType, 'paperback');
  assert.doesNotThrow(() => validateProduct(clean));
  assert.throws(() => validateProduct({ ...clean, weight: 1e300 }), /Khối lượng tối đa/);
  assert.throws(() => validateProduct({ ...clean, details: { publisher: 'P', publicationDate: '2026-01-01' } }), /Thiếu loại bìa/);
  assert.throws(() => validateProduct({ ...clean, details: { ...clean.details, publicationDate: '0000-01-01' } }), /Ngày không hợp lệ/);
});
