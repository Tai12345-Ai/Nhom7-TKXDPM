import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { VndPipe } from '../../core/format';
import { Invoice, InvoiceTotals } from '../../core/models';

export type CheckoutStep = 'cart' | 'delivery' | 'review' | 'payment' | 'complete';
const STEPS: { key: CheckoutStep; label: string }[] = [
  { key: 'cart', label: 'Giỏ hàng' },
  { key: 'delivery', label: 'Giao hàng' },
  { key: 'review', label: 'Xem hóa đơn' },
  { key: 'payment', label: 'Thanh toán' },
  { key: 'complete', label: 'Hoàn tất' },
];

/**
 * Thanh tiến trình 5 bước của checkout (ScreenStandardization §3 "Checkout progress").
 * Lab 11 - Cohesion Functional; Coupling Data (chỉ nhận bước hiện tại).
 */
@Component({
  selector: 'aims-checkout-steps',
  template: `
    <ol class="steps" aria-label="Tiến trình đặt hàng">
      @for (step of steps; track step.key; let i = $index) {
        <li class="steps__item" [class.is-done]="i < index()" [class.is-current]="i === index()"
            [attr.aria-current]="i === index() ? 'step' : null">
          <span class="steps__dot">{{ i < index() ? '✓' : i + 1 }}</span>
          <span class="steps__label">{{ step.label }}</span>
        </li>
      }
    </ol>`,
})
export class CheckoutSteps {
  readonly current = input.required<CheckoutStep>();
  protected readonly steps = STEPS;
  protected readonly index = computed(() => STEPS.findIndex(s => s.key === this.current()));
}

/**
 * Bảng tổng tiền của báo phí hoặc hóa đơn: tiền hàng chưa VAT, VAT 10%, phí giao hàng gốc,
 * hỗ trợ phí giao hàng và tổng thanh toán (OTH-08..13). Phí giao hàng không chịu VAT.
 * Lab 11 - Cohesion Functional; Coupling Stamp có chủ đích: nhận InvoiceTotals vì hiển thị gần như toàn bộ trường.
 */
@Component({
  selector: 'aims-totals',
  imports: [VndPipe, DecimalPipe],
  template: `
    <dl class="totals">
      <div><dt>Tiền hàng (chưa VAT)</dt><dd>{{ totals().subtotalExVAT | vnd }}</dd></div>
      <div><dt>VAT (10%)</dt><dd>{{ totals().vatAmount | vnd }}</dd></div>
      <div class="totals__sub"><dt>Tiền hàng (đã VAT)</dt><dd>{{ totals().subtotalIncVAT | vnd }}</dd></div>
      <div><dt>Phí giao hàng gốc <small>({{ totals().weight | number: '1.0-3' }} kg)</small></dt><dd>{{ totals().baseDeliveryFee | vnd }}</dd></div>
      @if (totals().shippingPromotion > 0) {
        <div class="totals__promo"><dt>Hỗ trợ phí giao hàng</dt><dd>−{{ totals().shippingPromotion | vnd }}</dd></div>
      }
      <div><dt>Phí giao hàng</dt><dd>{{ totals().deliveryFee | vnd }}</dd></div>
      <div class="totals__grand"><dt>Tổng thanh toán</dt><dd>{{ totals().totalAmount | vnd }}</dd></div>
    </dl>
    <p class="caption">Phí giao hàng không chịu VAT. Đơn trên 200,000 VND (chưa VAT) được hỗ trợ tối đa 25,000 VND phí giao hàng.</p>`,
})
export class TotalsCard {
  readonly totals = input.required<InvoiceTotals>();
}

/**
 * Bảng tóm tắt hóa đơn bên phải (ScreenStandardization §3 "Summary panel") dùng chung cho S05/S06/S07.
 * Lab 11 - Cohesion Functional; Coupling Stamp có chủ đích: cần cả danh sách dòng và tổng tiền của Invoice.
 */
@Component({
  selector: 'aims-invoice-summary',
  imports: [VndPipe, TotalsCard],
  template: `
    <aside class="card summary" aria-label="Tổng hóa đơn">
      <h2>{{ heading() }}</h2>
      <ul class="mini-lines">
        @for (item of invoice().items; track item.productId) {
          <li><span>{{ item.title }} <small>× {{ item.quantity }}</small></span><strong>{{ item.lineAmount | vnd }}</strong></li>
        }
      </ul>
      <aims-totals [totals]="invoice().totals" />
    </aside>`,
})
export class InvoiceSummaryCard {
  readonly invoice = input.required<Invoice>();
  readonly heading = input('Tổng hóa đơn');
}
