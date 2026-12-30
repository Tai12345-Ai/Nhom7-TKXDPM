const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + BVA + Use Case) - ProductCatalogController.searchProducts / getProductDetails
 * list.query: blank/absent | ordinary text | text containing LIKE wildcards (% _) | no match.
 * list.category: absent | one supported category.   list.price: absent | min only | max only | min<max | min=max | min>max.
 * list.result: 20 items on a page | empty page.   details.product: missing | each subtype BOOK, CD, DVD, NEWSPAPER (with credits/sections).
 * Invalid price interval must fail with InvalidInputException before repository access; missing product -> ResourceNotFoundException.
 */
const { ProductCatalogController } = require('../dist/customer/product-catalog.controller');
const { CatalogQuery } = require('../dist/customer/customer.dto');
const { ProductDetailsReader } = require('../dist/products/product-details.reader');
const { defaultMediaDetailsLoaders } = require('../dist/products/media-details.loader');
const base = (category = 'BOOK') => ({ productId: 1, category, currentPrice: '100000', originalValue: '100000', title: 'A title' });
function fixture(rows) {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params: structuredClone(params) }); return { rows: typeof rows === 'function' ? rows(sql, params) : rows.shift() }; } };
  return { sut: new ProductCatalogController(db, new ProductDetailsReader(db, defaultMediaDetailsLoaders())), calls };
}
// UC01: EP initial query, 20 products, seeded random ordering; characterization. Not a distribution test.
test('CAT-01 ProductCatalogController.searchProducts returns 20 initial products and numeric money', async () => {
  const { sut, calls } = fixture([[{ total: 24 }], Array.from({ length: 20 }, () => base())]);
  const result = await sut.searchProducts(new CatalogQuery());
  assert.equal(result.items.length, 20); assert.equal(result.items[0].currentPrice, 100000);
  assert.equal(result.total, 24); assert.match(calls[1].sql, /LIMIT 20/);
});
// UC02/UC03: EP query+category+inclusive price interval; BVA min=max accepted.
test('CAT-02 ProductCatalogController.searchProducts combines title/category search and inclusive equal prices', async () => {
  const { sut, calls } = fixture([[{ total: 1 }], [base()]]);
  const result = await sut.searchProducts({ ...new CatalogQuery(), q: ' title ', category: 'BOOK', minPrice: 100000, maxPrice: 100000 });
  assert.equal(result.items.length, 1); assert.deepEqual(calls[0].params, ['%title%', 'BOOK', 100000, 100000]);
});
// UC03: BVA inverted price range; reject before I/O.
test('CAT-03 ProductCatalogController.searchProducts rejects inverted price bounds', async () => {
  const { sut, calls } = fixture([]);
  await assert.rejects(() => sut.searchProducts({ ...new CatalogQuery(), minPrice: 2, maxPrice: 1 }), /Khoảng giá/);
  assert.equal(calls.length, 0);
});
// UC02: EP no results; empty result is successful search.
test('CAT-04 ProductCatalogController.searchProducts returns an empty search result', async () => {
  const { sut } = fixture([[{ total: 0 }], []]);
  assert.deepEqual((await sut.searchProducts({ ...new CatalogQuery(), q: 'absent' })).items, []);
});
// UC04: EP missing/deactivated product (repository hides deactivated); characterization.
test('DET-01 ProductCatalogController.getProductDetails reports a missing product', async () => {
  const { sut } = fixture([[]]);
  await assert.rejects(() => sut.getProductDetails(999), /Không tìm thấy/);
});
for (const category of ['BOOK', 'CD', 'DVD', 'NEWSPAPER']) {
  // UC04: EP one test per supported media subtype; multiple credits preserved.
  test(`DET-${category} ProductCatalogController.getProductDetails returns subtype details and only its own credits`, async () => {
    const { sut } = fixture(sql => sql.includes('MediaProduct') ? [base(category)] : sql.includes('BookAuthor') ? [{ name: 'Author 1' }, { name: 'Author 2' }] : sql.includes('CDArtist') ? [{ name: 'Artist 1' }, { name: 'Artist 2' }] : sql.includes('"Track"') ? [{ title: 'Track', length: 60 }] : [{ publisher: 'Publisher' }]);
    const result = await sut.getProductDetails(1);
    assert.equal(result.category, category); assert.equal(result.currentPrice, 100000);
    assert.equal(result.details.publisher, 'Publisher');
    assert.deepEqual(result.authors, category === 'BOOK' ? ['Author 1', 'Author 2'] : []); assert.deepEqual(result.artists, category === 'CD' ? ['Artist 1', 'Artist 2'] : []);
    assert.deepEqual(result.tracks, category === 'CD' ? [{ title: 'Track', length: 60 }] : []);
  });
}
// UC04, SRS Table 19: optional newspaper sections, when present, are part of full product details.
test('DET-SEC ProductCatalogController.getProductDetails includes newspaper sections', async () => {
  const { sut } = fixture(sql => sql.includes('MediaProduct') ? [base('NEWSPAPER')] : sql.includes('NewspaperSection') ? [{ name: 'Culture' }, { name: 'Sports' }] : []);
  assert.deepEqual((await sut.getProductDetails(1)).sections, ['Culture', 'Sports']);
});
// UC02: EP literal wildcard characters in title search; user text is not a LIKE pattern.
test('CAT-05 ProductCatalogController.searchProducts escapes literal search wildcards', async () => {
  const { sut, calls } = fixture([[{ total: 0 }], []]);
  await sut.searchProducts({ ...new CatalogQuery(), q: '100%_done' });
  assert.equal(calls[0].params[0], '%100\\%\\_done%');
});
// UC02: từ tiếng Việt chỉ loại sản phẩm (có dấu, không dấu, hoa thường) tìm được theo category; từ khác không đổi tham số.
test('CAT-06 ProductCatalogController.categoriesFor maps Vietnamese category words', () => {
  const { sut } = fixture([]);
  assert.deepEqual(sut.categoriesFor(' Sách '), ['BOOK']); assert.deepEqual(sut.categoriesFor('bao'), ['NEWSPAPER']);
  assert.deepEqual(sut.categoriesFor('ĐĨA'), ['CD', 'DVD']); assert.deepEqual(sut.categoriesFor('đĩa  nhạc'), ['CD']);
  assert.deepEqual(sut.categoriesFor('constructor'), []); assert.deepEqual(sut.categoriesFor('clean code'), []);
});
