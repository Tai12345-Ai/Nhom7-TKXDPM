const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP) - ProductDetailsReader, StockReservationService (dùng chung cho UC04, UC08, UC11).
 * reader.category: registered type | new type registered by configuration only | type without media details.
 * stock.available: exactly enough after held units | one unit short | product deactivated.
 */
const { ProductDetailsReader } = require('../dist/products/product-details.reader');
const { defaultMediaDetailsLoaders } = require('../dist/products/media-details.loader');
const { StockReservationService } = require('../dist/products/stock-reservation.service');
const { InsufficientStockException } = require('../dist/exceptions/aims.exceptions');

// UC04: chỉ truy vấn bảng của đúng loại, không đọc thừa bảng của loại khác.
test('PRD-01 ProductDetailsReader.describe reads only the tables of the product category', async () => {
  const tables = [], db = { query: async sql => { tables.push(sql); return { rows: [] }; } };
  await new ProductDetailsReader(db, defaultMediaDetailsLoaders()).describe({ productId: 1, category: 'DVD' });
  assert.equal(tables.length, 1); assert.match(tables[0], /FROM "DVD"/);
});
// Additional Requirements: AudioBook được thêm bằng một lớp mới và một dòng đăng ký, không sửa lớp đang có.
test('PRD-02 ProductDetailsReader.describe supports a new media type through registration only', async () => {
  class AudioBookDetailsLoader { async load(db, productId) { return { details: { language: 'English', accent: 'British', lengthInMinutes: 320, productId }, authors: ['Narrated Author'], artists: [], tracks: [], sections: [] }; } }
  const sut = new ProductDetailsReader({}, { ...defaultMediaDetailsLoaders(), AUDIOBOOK: new AudioBookDetailsLoader() });
  const result = await sut.describe({ productId: 9, category: 'AUDIOBOOK', title: 'Audio' });
  assert.equal(result.title, 'Audio'); assert.equal(result.details.accent, 'British'); assert.deepEqual(result.authors, ['Narrated Author']);
});
// Additional Requirements: sản phẩm không phải media chỉ có thông tin chung; tên trùng thuộc tính Object không gây lỗi.
test('PRD-03 ProductDetailsReader.describe returns common data for a non-media product', async () => {
  const sut = new ProductDetailsReader({}, defaultMediaDetailsLoaders());
  for (const category of ['STATIONERY', 'constructor']) assert.deepEqual(await sut.describe({ productId: 1, category }), { productId: 1, category, details: {}, authors: [], artists: [], tracks: [], sections: [] });
});
const stockClient = (product, held) => ({ query: async sql => ({ rows: sql.includes('"StockReservation"') ? [{ productId: 1, held }] : [product] }) });
// UC08 BVA: tồn 5, người khác giữ 3, còn mua được đúng 2.
test('PRD-04 StockReservationService.assertAvailable accepts exactly the remaining units and rejects one more', async () => {
  const sut = new StockReservationService(), client = stockClient({ productId: 1, status: 'AVAILABLE', stockQuantity: 5 }, 3);
  await sut.assertAvailable(client, [{ productId: 1, quantity: 2 }]);
  await assert.rejects(() => sut.assertAvailable(client, [{ productId: 1, quantity: 3 }]), InsufficientStockException);
});
test('PRD-05 StockReservationService.assertAvailable rejects a deactivated product', async () => {
  await assert.rejects(() => new StockReservationService().assertAvailable(stockClient({ productId: 1, status: 'DEACTIVATED', stockQuantity: 5 }, 0), [{ productId: 1, quantity: 1 }]), InsufficientStockException);
});
