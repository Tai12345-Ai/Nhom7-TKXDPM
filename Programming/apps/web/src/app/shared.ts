import { Component, Input, Pipe, PipeTransform } from '@angular/core';
import { Totals } from './api';
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Data. CatalogPage, CartPage, DeliveryPage, InvoicePage, StaffPage và TotalsCard truyền giá trị
 *   số cần định dạng.
 * - External. Triển khai Angular PipeTransform và dùng Intl.NumberFormat.
 *
 * Cohesion - Functional. Chuyển một giá trị tiền thành chuỗi hiển thị VND.
 */
@Pipe({ name: 'vnd', standalone: true })
export class Vnd implements PipeTransform { transform(value: number | null | undefined) { return new Intl.NumberFormat('en-US').format(value ?? 0) + ' VND'; } }
/**
 * Lab 11 - Coupling và Cohesion
 *
 * Coupling
 * - Stamp. DeliveryPage và InvoicePage truyền Totals. Mẫu hiển thị dùng tiền hàng, VAT và phí, bỏ
 *   qua weight.
 * - Data. Vnd nhận từng giá trị tiền.
 * - External. Angular Input và template nhận dữ liệu từ component cha.
 *
 * Cohesion - Functional. Hiển thị các dòng thành tiền của báo phí hoặc hóa đơn.
 */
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
