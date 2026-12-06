const { test } = require('node:test');
const assert = require('node:assert/strict');
/*
 * Testing strategy (black-box: EP + BVA) - usdQuote
 * Partition quote: missing | valid and unexpired | expired. BVA on expiry: now == expiresAt is already expired.
 * Rates in fixtures are synthetic test data, never a recommended exchange rate.
 */
// UC10: a quote is explicit trusted configuration, never a fabricated exchange rate.
test('FX-01 usdQuote rejects a missing quote', () => {
  const { usdQuote } = require('../dist/payments/currency');
  assert.throws(() => usdQuote(225500, undefined, 1000), e => e.code === 'PAYMENT_CONFIG');
});
// Fixture rate 25,000 is synthetic test data, NOT a recommended/current market rate.
test('FX-02 usdQuote computes exact cents using the supplied quote', () => {
  const { usdQuote } = require('../dist/payments/currency');
  const result = usdQuote(225500, { vndPerUsd: '25000.00000000', source: 'SYNTHETIC_TEST_FIXTURE', quotedAt: 500, expiresAt: 2000 }, 1000);
  assert.equal(result.providerAmount, '9.02'); assert.equal(result.source, 'SYNTHETIC_TEST_FIXTURE');
});
// BVA at expiry: quote is no longer valid, so no provider request may be initiated.
test('FX-03 usdQuote rejects an expired quote', () => {
  const { usdQuote } = require('../dist/payments/currency');
  const { ExchangeQuoteExpiredException } = require('../dist/payments/payment.exceptions');
  assert.throws(() => usdQuote(100000, { vndPerUsd: '25000', source: 'TEST', quotedAt: 500, expiresAt: 1000 }, 1000),
    e => e instanceof ExchangeQuoteExpiredException && e.code === 'EXCHANGE_QUOTE_EXPIRED');
});
