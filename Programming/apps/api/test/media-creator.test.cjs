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

// The registry is a runtime boundary too: TS unions do not guard JS/deserialized callers.
test('FM-INVALID unknown and prototype category keys are rejected with InvalidInputException', () => {
  const { InvalidInputException } = require('../dist/exceptions/aims.exceptions');
  for (const category of ['UNKNOWN', 'toString', '__proto__', '', null, undefined]) {
    assert.throws(() => m.mediaCreatorFor(category), error => error instanceof InvalidInputException);
  }
});
test('FM-DELEGATE validate forwards the original input to the created Product', () => {
  const input = { category: 'BOOK' }; const calls = [];
  class Creator extends m.MediaProductCreator {
    createHandler() { return { validate(value) { calls.push(value); }, async insertDetails() {} }; }
  }
  new Creator().validate(input); assert.equal(calls.length, 1); assert.equal(calls[0], input);
});
test('FM-TRANSACTION save forwards the caller transaction, id and input unchanged', async () => {
  const tx = { query() { throw new Error('Creator must not issue its own SQL'); } }; const input = {}; let calls = 0;
  class Creator extends m.MediaProductCreator {
    createHandler() { return { validate() {}, async insertDetails(client, id, value) { calls++; assert.equal(client,tx); assert.equal(id,42); assert.equal(value,input); } }; }
  }
  await new Creator().save(tx,42,input); assert.equal(calls,1);
});
test('FM-FAILURE persistence failure propagates to the transaction owner', async () => {
  const failure = new Error('database rejected subtype');
  class Creator extends m.MediaProductCreator {
    createHandler() { return { validate() {}, async insertDetails() { throw failure; } }; }
  }
  await assert.rejects(() => new Creator().save({},42,{}), error => error === failure);
});
