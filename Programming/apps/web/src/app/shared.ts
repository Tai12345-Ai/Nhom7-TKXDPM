import { Component, Input, Pipe, PipeTransform } from '@angular/core';
import { Totals } from './api';
@Pipe({ name: 'vnd', standalone: true })
export class Vnd implements PipeTransform { transform(value: number | null | undefined) { return new Intl.NumberFormat('en-US').format(value ?? 0) + ' VND'; } }
@Component({ selector: 'aims-totals', standalone: true, imports: [Vnd], template: `
  <div class="totals">
    <div><span>Tiền hàng chưa VAT</span><strong>{{ totals.subtotalExVAT | vnd }}</strong></div>
    <div><span>VAT (10%)</span><strong>{{ totals.vatAmount | vnd }}</strong></div>
    <div><span>Tiền hàng đã VAT</span><strong>{{ totals.subtotalIncVAT | vnd }}</strong></div>
    <hr><div><span>Phí giao hàng gốc</span><strong>{{ totals.baseDeliveryFee | vnd }}</strong></div>
    @if (totals.shippingPromotion > 0) { <div class="positive"><span>Hỗ trợ giao hàng</span><strong>−{{ totals.shippingPromotion | vnd }}</strong></div> }
    <div><span>Phí giao hàng</span><strong>{{ totals.deliveryFee | vnd }}</strong></div>
    <div class="grand-total"><span>Tổng thanh toán</span><strong>{{ totals.totalAmount | vnd }}</strong></div>
    <p class="hint">Phí giao hàng không chịu VAT.</p>
  </div>` })
export class TotalsCard { @Input({ required: true }) totals!: Totals; }
