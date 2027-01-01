import { randomBytes } from 'node:crypto';
import { money } from '../entities/money';
import { PendingPaymentRequest } from './aims-payment.service';
import { usdQuote } from './currency';
import { ExchangeQuoteExpiredException, PaymentConfigurationException } from './payment.exceptions';
import { PaymentSettings } from './payment.ports';
import { digest } from './reconciliation-recorder';
import { CardPaymentRequest, CardPaymentSession, Gateway, ICardPayment, IPaymentQRCode, QRCode } from './payment.types';

type ProviderAttempt = { paymentReference: string; amountVnd: number | string; providerAmount: number | string; createRequestId: string; invoiceId: number };
type Availability = { enabled: boolean; state: string; bankCode?: string; accountName?: string };

// Strategy: each method supplies availability and a prepared provider call.
// The controller owns the attempt lifecycle and calls start only for a new attempt.
export interface PaymentMethodStrategy {
  readonly gateway: Gateway;
  availability(): Availability;
  prepare(sessionId: string, invoiceId: number): {
    request: PendingPaymentRequest;
    start(attempt: ProviderAttempt): Promise<QRCode | CardPaymentSession>;
  };
}

export function cardRequest(attempt: ProviderAttempt, returnState = ''): CardPaymentRequest {
  return {
    paymentReference: attempt.paymentReference,
    amount: { value: Number(attempt.providerAmount).toFixed(2), currency: 'USD' },
    requestId: attempt.createRequestId, returnState, invoiceId: attempt.invoiceId,
  };
}

export class VietQRPaymentMethod implements PaymentMethodStrategy {
  readonly gateway = 'VIETQR';
  constructor(private readonly qr: IPaymentQRCode, private readonly settings: PaymentSettings) {}

  availability(): Availability {
    if (!this.settings.qrEnabled) return { enabled: false, state: 'MISSING_CONFIGURATION' };
    return { enabled: true, state: 'CONFIGURED_UNVERIFIED', bankCode: this.settings.bankCode, accountName: this.settings.accountName };
  }

  prepare(sessionId: string, invoiceId: number): ReturnType<PaymentMethodStrategy['prepare']> {
    if (!this.settings.qrEnabled) throw new PaymentConfigurationException();
    return {
      request: {
        sessionId, invoiceId, gateway: this.gateway, merchantAccount: this.settings.bankAccount,
        currency: 'VND', returnStateHash: null,
        quote: amountVnd => ({ providerAmount: String(amountVnd), vndPerUnit: '1', source: 'VND_IDENTITY', quotedAt: new Date().toISOString(), expiresAt: null }),
      },
      start: attempt => this.qr.generateQRCode({
        paymentReference: attempt.paymentReference,
        amountVnd: money(attempt.amountVnd),
        content: 'AIMS' + attempt.paymentReference,
      }),
    };
  }
}

export class PayPalPaymentMethod implements PaymentMethodStrategy {
  readonly gateway = 'PAYPAL';
  constructor(private readonly card: ICardPayment, private readonly settings: PaymentSettings) {}

  availability(): Availability {
    if (!this.settings.cardEnabled) return { enabled: false, state: 'MISSING_CONFIGURATION' };
    try {
      usdQuote(100000, this.settings.quote);
      return { enabled: true, state: 'CONFIGURED_UNVERIFIED' };
    } catch (error) {
      return { enabled: false, state: error instanceof ExchangeQuoteExpiredException ? 'EXPIRED_CURRENCY_QUOTE' : 'MISSING_CURRENCY_QUOTE' };
    }
  }

  prepare(sessionId: string, invoiceId: number): ReturnType<PaymentMethodStrategy['prepare']> {
    if (!this.settings.cardEnabled) throw new PaymentConfigurationException();
    const returnState = randomBytes(32).toString('hex');
    return {
      request: {
        sessionId, invoiceId, gateway: this.gateway, merchantAccount: this.settings.merchantId,
        currency: 'USD', returnStateHash: digest(returnState),
        quote: amountVnd => usdQuote(amountVnd, this.settings.quote),
      },
      start: attempt => this.card.createOrder(cardRequest(attempt, returnState)),
    };
  }
}
