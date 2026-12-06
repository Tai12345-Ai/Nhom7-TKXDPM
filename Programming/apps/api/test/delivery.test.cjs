const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + BVA) - DeliveryInput / PlaceOrderController.calculateDeliveryFee, SRS UC08 Table 7
 * phoneNumber: valid = exactly 10 digits, leading 0, at most one separator kind (space, dot, hyphen) | invalid = empty,
 *   wrong prefix, 9 digits, 11 digits (BVA on length), mixed separators, unsupported separator (/), repeated separator, letters.
 * receiverName/address/email/province: valid | blank after trimming.   province: in published list | outside list.
 * shippingInstructions: present | omitted.   Service boundary: invalid delivery data fails before the cart is read.
 */
require('reflect-metadata');
const { plainToInstance } = require('class-transformer');
const { validate } = require('class-validator');
const { DeliveryInput } = require('../dist/customer/customer.dto');
const { PlaceOrderController } = require('../dist/customer/place-order.controller');
const valid = () => ({ receiverName: 'Nguyễn An', phoneNumber: '0987654321', province: 'Hà Nội', address: '1 Đại Cồ Việt', email: 'an@example.com' });

// UC08 Table 7: EP valid phones (plain, space, dot, hyphen), including a one-digit first group.
for (const [i, phone] of ['0987654321', '0987 654 321', '0987.654.321', '0987-654-321', '0 987 654 321'].entries()) {
  // Each generated method covers one valid separator partition; SRS permits groups of digits.
  test(`DEL-V${i + 1} DeliveryInput accepts ${phone}`, async () => {
    const dto = plainToInstance(DeliveryInput, { ...valid(), phoneNumber: phone });
    assert.deepEqual(await validate(dto), []);
  });
}
for (const [i, phone] of ['', '9876543210', '098765432', '09876543210', '0987.654-321', '0987/654/321', '0987--654321', '098765432x'].entries()) {
  // EP invalid: blank, wrong prefix, length 9/11 (BVA), mixed/unsupported/repeated separator, letters.
  test(`DEL-I${i + 1} DeliveryInput rejects ${JSON.stringify(phone)}`, async () => {
    const errors = await validate(plainToInstance(DeliveryInput, { ...valid(), phoneNumber: phone }));
    assert.ok(errors.some(e => e.property === 'phoneNumber'));
  });
}
for (const field of ['receiverName', 'address', 'email', 'province']) {
  // EP required blank after trimming; input limits are implementation assumptions, not Lab 10 sample rules.
  test(`DEL-R-${field} DeliveryInput rejects blank ${field}`, async () => {
    const errors = await validate(plainToInstance(DeliveryInput, { ...valid(), [field]: '  ' }));
    assert.ok(errors.some(e => e.property === field));
  });
}
// EP optional instructions absent; characterization of the existing DTO.
test('DEL-O1 DeliveryInput permits omitted shipping instructions', async () => {
  assert.deepEqual(await validate(plainToInstance(DeliveryInput, valid())), []);
});
// Use case UC08 A02: service boundary must reject mixed separators even when invoked outside HTTP validation.
test('DEL-S1 PlaceOrderController.calculateDeliveryFee rejects mixed separators before reading cart', async () => {
  let calls = 0;
  const checkout = new PlaceOrderController({}, { readLines: async () => { calls++; return [{ currentPrice: 100000, quantity: 1, weight: 1, available: true }]; }, checkStock: lines => lines.every(l => l.available) });
  await assert.rejects(() => checkout.calculateDeliveryFee('session', { ...valid(), phoneNumber: '0987.654-321' }), /điện thoại/);
  assert.equal(calls, 0);
});
// UC08 Table 7: province must be selected from AIMS's published delivery-location list.
test('DEL-LOC DeliveryInput rejects an unsupported location', async () => {
  const errors = await validate(plainToInstance(DeliveryInput, { ...valid(), province: 'Singapore' }));
  assert.ok(errors.some(e => e.property === 'province'));
});
