const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Design Pattern - Factory Method: mediaCreatorFor chọn ConcreteCreator theo category; mỗi creator tạo đúng
 * handler (Product) và Creator.save chỉ gọi qua interface MediaTypeHandler.
 */
const m = require('../dist/manager/media/media-product-creator');
const h = require('../dist/manager/media/media-type-handlers');
test('FM-REGISTRY mediaCreatorFor returns the concrete creator of every category', () => {
  for (const [category, type] of [['BOOK', m.BookCreator], ['CD', m.CDCreator], ['DVD', m.DVDCreator], ['NEWSPAPER', m.NewspaperCreator]]) {
    assert.ok(m.mediaCreatorFor(category) instanceof type, category);
  }
});
test('FM-EXTEND a new creator subclass reuses save() with its own handler', async () => {
  const calls = [];
  class FakeHandler { validate() {} async insertDetails(tx, id) { calls.push(id); } }
  class FakeCreator extends m.MediaProductCreator { createHandler() { return new FakeHandler(); } }
  await new FakeCreator().save({}, 42, {});
  assert.deepEqual(calls, [42]);
  assert.ok(new m.DVDCreator().createHandler() instanceof h.DVDHandler);
});
