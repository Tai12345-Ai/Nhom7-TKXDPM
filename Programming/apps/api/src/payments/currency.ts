import { ExchangeQuoteExpiredException, PaymentConfigurationException } from './payment.exceptions';
export interface CurrencyQuote { vndPerUsd: string; source: string; quotedAt: number; expiresAt: number }
/** Exact integer arithmetic; conversion/rounding is disclosed and its quote persisted before payment. */
export function usdQuote(amountVnd: number, quote: CurrencyQuote | undefined, now = Date.now()) {
  if (!quote || !Number.isSafeInteger(amountVnd) || amountVnd <= 0 || !/^\d{1,12}(\.\d{1,8})?$/.test(quote.vndPerUsd)
    || !quote.source?.trim() || quote.source.length > 100 || !Number.isFinite(quote.quotedAt) || !Number.isFinite(quote.expiresAt)
    || quote.quotedAt > now || quote.expiresAt <= quote.quotedAt) throw new PaymentConfigurationException();
  if (quote.expiresAt <= now) throw new ExchangeQuoteExpiredException();
  const [whole, fraction = ''] = quote.vndPerUsd.split('.');
  const rate = BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, '0'));
  if (rate <= 0n) throw new PaymentConfigurationException();
  const numerator = BigInt(amountVnd) * 100n * 100000000n;
  const cents = (2n * numerator + rate) / (2n * rate); // HALF_UP, USD cents.
  if (cents <= 0n || cents > 99999999999999n) throw new PaymentConfigurationException();
  return { providerAmount: `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`, vndPerUnit: quote.vndPerUsd, source: quote.source, quotedAt: new Date(quote.quotedAt).toISOString(), expiresAt: new Date(quote.expiresAt).toISOString() };
}
